# PRD-Driven ONES Plugin Full Build Methodology

## When to Use This Reference

When a user provides a comprehensive product requirements document (PRD) and wants a complete ONES 1.0 plugin built from it. This reference covers the methodology of mapping PRD sections to plugin artifacts, using the **DCP 评审中心 (DCP Review Center)** PRD as a worked example.

## Decision: Fresh Scaffold vs Refactor Existing

**When the PRD represents a fundamental architectural shift from existing code, start fresh.** In this case, the old v1.1.2 DCP plugin bound reviews 1:1 to native ONES work items (`issue_uuid` as primary key), had a 9-state flow (draft → pre_review → decision_ready → voting → resolution_ready → pending_archive → pending_writeback → completed/rejected), and included wiki archiving and status writeback capabilities. The new PRD explicitly rejected all of these. Rather than surgically extracting and rebuilding, scaffold a brand-new project and write all code fresh.

**When the PRD is incremental**, patch the existing project.

## Implementation Sequence

Always follow this order to minimize rework:

1. **Scaffold**: `mkdir project-dir && cd project-dir && npx ones create -d plugin-name`
2. **plugin.yaml**: Write entire config first. All modules, abilities, APIs, events, and storage entities must be declared before backend/frontend code can reference them.
3. **Validate**: `npx op format config/plugin.yaml` immediately. Fix iteratively until it passes. This generates `ones.d.ts` entity types that backend code depends on.
4. **Backend**: Write `backend/src/index.ts` with all API handlers, lifecycle hooks, and ability functions.
5. **Frontend API layer**: Write `web/src/modules/<id>/api.ts` with the correct URL strategy per module type.
6. **Frontend components**: Write `web/src/modules/<id>/index.tsx` as self-mounting React components.
7. **Build**: `npm install` (if needed) → `printf 'no-modify\n' | npm run packup`

## PRD-to-plugin.yaml Mapping

### Module Design

Map each PRD section that describes a distinct UI surface to a module:

| PRD Section | Module Type | Rationale |
|-------------|------------|-----------|
| 2.2 项目内评审工作台 | `ones:project:component:new` + `ProjectCustomComponent` | Per-project opt-in, doesn't affect all projects |
| 2.3 团队评审总览 | `settings` | Admin-only, appears in plugin management tabs |
| 2.7 模板配置 | `settings` | Admin-only, appears in plugin management tabs |

**Key rule**: Never use `ones:project` for optional features — it appears in every project. Always prefer `ones:project:component:new` + `ProjectCustomComponent`.

### Entity Design

For each PRD-described data object, create a storage entity. Use the PRD's field descriptions to determine attribute types and lengths:

| PRD Concept | Entity | Key Design |
|-------------|--------|------------|
| Plugin config | `dcp_base_config` | KV store: `{key, value}` |
| DCP phase templates | `dcp_phase_template` | `phase_{n}` keys |
| Material templates | `dcp_material_template` | `mat_{n}` keys |
| Indicator templates | `dcp_indicator_template` | `ind_{n}` keys |
| Reviewer roles | `dcp_reviewer_role` | `role_{n}` keys |
| Review records | `dcp_review` | `review_uuid` as key (NOT issue_uuid) |
| Review materials | `dcp_review_material` | `{review_uuid}_mat_{template_id}` |
| Review indicators | `dcp_review_indicator` | `{review_uuid}_ind_{template_id}` |
| Reviewer assignments | `dcp_review_reviewer` | `{review_uuid}_rvr_{n}` |
| Linked work items | `dcp_linked_issue` | `{review_uuid}_li_{issue_uuid}` |
| Resolution snapshots | `dcp_resolution` | `review_uuid` as key (1:1) |
| Supplements | `dcp_supplement` | `{review_uuid}_supp_{timestamp}` |
| Audit logs | `dcp_audit_log` | `{review_uuid}_{timestamp}_{random}` |

**Design principles for key patterns**:
- Use composite keys when there's a 1:N relationship (review → materials)
- Use the parent entity UUID directly as key for 1:1 relationships (review → resolution)
- Never use ONES native object UUIDs as primary keys unless the PRD explicitly requires binding

### API Design

Map each PRD-described user action to an API endpoint:

| PRD Action | API Method + Path | Backend Function |
|------------|-------------------|-----------------|
| View config | GET `/dcp/config` | `getPluginConfig` |
| Save config | POST `/dcp/config` | `savePluginConfig` |
| Create review | POST `/dcp/review` | `createReview` |
| View review detail | GET `/dcp/review/:review_uuid` | `getReviewDetail` |
| List project reviews | GET `/dcp/reviews/by-project/:project_uuid` | `listReviewsByProject` |
| List team reviews | GET `/dcp/reviews/team` | `listTeamReviews` |
| Start review | POST `/dcp/review/:review_uuid/start` | `startReview` |
| Update materials | POST `/dcp/review/:review_uuid/material-status` | `updateMaterialStatus` |
| Update indicators | POST `/dcp/review/:review_uuid/indicators` | `updateIndicators` |
| Manage reviewers | POST `/dcp/review/:review_uuid/reviewers` | `updateReviewers` |
| Submit opinion | POST `/dcp/review/:review_uuid/opinion` | `submitOpinion` |
| Link work item | POST `/dcp/review/:review_uuid/link-issue` | `linkIssue` |
| List linked issues | GET `/dcp/review/:review_uuid/linked-issues` | `getLinkedIssues` |
| Generate resolution | POST `/dcp/review/:review_uuid/generate-resolution` | `generateResolution` |
| Add supplement | POST `/dcp/review/:review_uuid/supplement` | `addSupplement` |
| View audit log | GET `/dcp/review/:review_uuid/audit-log` | `getAuditLog` |

### State Machine Design

Extract the state machine from the PRD's flow descriptions, NOT from existing code:

**PRD-described flow**: Create review → maintain materials/indicators/reviewers → initiate review → reviewers submit opinions → all done → generate resolution (frozen) → optionally add supplements.

**Resulting states**: `draft` → `reviewing` → `completed` | `rejected`

**State transition rules**:
- `draft → reviewing`: Requires at least one reviewer assigned. Backend validates in `startReview`.
- `reviewing → completed/rejected`: Requires ALL reviewers have submitted opinions. Backend validates in `generateResolution`. "否决" result → `rejected`, otherwise → `completed`.
- Once `completed`/`rejected`: Materials, indicators, reviewers, and resolution are immutable. Only supplements and audit log can be appended.

### Frontend Module Structure

Each module needs two files:
```
web/src/modules/<module-id>/
  api.ts      — API layer with correct URL strategy for the module type
  index.tsx   — React component, self-mounting via ReactDOM.render
```

**API URL strategies by module type**:

| Module Type | API Base URL | Transport |
|-------------|-------------|-----------|
| `ones:project:component:new` | `/api/plugin/{APP_ID}` | XHR (XMLHttpRequest) |
| `settings` | `/project/api/project/team/{team}/plugin/{app_id}/api` | fetch() |

The `settings` module path is critical: it runs in ONES's eval() sandbox where `/api/plugin/{APP_ID}/...` returns 302. Use `window.location.hash` with regex `/\/team\/([A-Za-z0-9]+)/` to extract team UUID, then construct the ONES-native API path.

**Module entry pattern**: Every module `index.tsx` must end with:
```tsx
ReactDOM.render(<App />, document.getElementById('ones-mf-root'))
```
Never `export default App` — ONES's micro-frontend loader doesn't call exported components.

### Frontend State Management

For the project custom component (`ones:project:component:new`):
- Extract project UUID from parent window URL (three-tier fallback: parent.location.search, parent.location.pathname regex, document.referrer)
- Use React `useState` for view switching (list → create → detail)
- Keep all styles inline (no CSS imports) to avoid ONES sandbox issues
- Don't import `@ones-op/bridge` or `@ones-design/core` — they can cause webpack build hangs

## This Session's Implementation: DCP 评审中心 v2.0

**Plugin**: `dcp-review-v2`, app_id `709xehle`
**Status**: Backend complete, frontend review-tab complete, config-page and team-overview pending, build not yet verified.

**Key architectural decisions**:
1. Reviews are standalone entities (generated UUID, not bound to ONES issues)
2. Work items are loosely linked via `dcp_linked_issue` with manual entry
3. Reviewer roles are template-level config, assigned per-review
4. Single unified opinion model (not separate expert + committee phases)
5. Resolution is a one-time immutable snapshot, append-only supplements
6. No wiki archiving, no native status writeback — plugin owns its flow entirely
7. Simplified 3-state flow (draft → reviewing → completed/rejected)

**Entities**: 13 total (see mapping above)
**APIs**: 16 total (see mapping above)
**Modules**: 3 (review-tab, config-page, team-overview)
