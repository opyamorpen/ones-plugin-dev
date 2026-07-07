# DCP Review Center — Full Implementation Reference

Built from scratch in a single session using the ONES 1.0 CLI scaffold pattern.

## Architecture

| Component | File | Lines | Role |
|-----------|------|-------|------|
| plugin.yaml | `config/plugin.yaml` | 256 | 14 entities, 22 APIs, 2 modules, 1 event, 2 service endpoints |
| Backend | `backend/src/index.ts` | 508 | State machine, audit log, wiki archiving, veto logic, supplement notes |
| Config page | `web/.../dcp-config-page/index.tsx` | ~400 | 6-tab config: base, phases, materials, indicators, seats, mappings |
| Review console | `web/.../dcp-review-tab/index.tsx` | ~700 | 6-tab console + project list + create form |
| API layer | `web/.../dcp-review-tab/api.ts` | ~80 | 22 API client functions |

## Module Strategy

- **Config page**: `settings` — plugin management backend config tab (配置中心→插件管理→插件详情→自定义tab)。从 `ones:workspace` 迁移而来。settings 模块在 ONES eval() 沙箱中执行，API 调用需要特殊处理（见 `dev-ones-plugin-1` skill 的 `settings` 模块 API 路由 pitfall）
- **Review tab**: `ones:project:component:new` + `ProjectCustomComponent` — project-level review list + detail console, opt-in per project

**Global config (6):**
- `dcp_base_config` — key/value store for issue_type_uuid, wiki_page_group_uuid, title_prefix
- `dcp_phase_config` — DCP1-4 templates (resolution_options, pre_check_rules as JSON strings)
- `dcp_material_template` — material checklist with applicable_phases (JSON), review_requirement
- `dcp_indicator_template` — metrics with threshold_type, yellow/red thresholds
- `dcp_seat_config` — 6 fixed seats (Chair/VP/Finance/Quality/Supply Chain)
- `dcp_status_mapping` — phase × resolution_result → native_status_uuid

**Runtime (8):**
- `dcp_review` — review instance with status, material_locked flag
- `dcp_review_material` — per-review material items with submit_status
- `dcp_review_indicator` — per-review indicator values with risk_color
- `dcp_expert_review` — expert submissions with conclusion, risk_level
- `dcp_committee_vote` — per-seat votes with veto_triggered flag
- `dcp_resolution` — snapshot with archive_status, writeback_status
- `dcp_supplement` — supplement/rectification notes
- `dcp_audit_log` — timestamped action records

## State Machine

```
draft → pre_review → decision_ready → voting → resolution_ready → pending_archive → pending_writeback → completed
                                   ↓ (veto)                                   ↓ (archive fail)    ↓ (writeback fail)
                               rejected                              retry via /retry       retry via /retry
```

Key rules:
- **pre_review → decision_ready**: requires material_locked + all required materials approved
- **voting → resolution_ready**: requires all must_vote seats cast; veto (Finance/Quality reject) → rejected
- **resolution_ready → pending_archive**: requires generateResolution() called first (409 if already exists)
- **pending_archive → pending_writeback**: requires archiveResolution() success (status: 'archived')
- **pending_writeback → completed**: requires retryAction('writeback') with matching status_mapping

## Frontend Component Design

### Config Page (6 nav sections)
Left sidebar nav + right content area + fixed save bar at bottom.
Each section manages its own state slice, saved atomically via `savePluginConfig()`.

### Review Console (project entry + detail)
- **Primary view**: `ReviewList` — project-level table of all DCP reviews with status badges
- **Creation flow**: `CreateForm` — appears when issue has no review; 5 fields with validation
- **Detail view**: 6 tabs (materials, indicators, expert, vote, resolution, audit)
- Dynamic action buttons based on current state (lock, advance, generate resolution, archive, retry)

## Build & Verification

```bash
# From scratch
rm -rf project && mkdir project && cd project
npx ones create --plugin-type team --policy standard -d

# Write all source files...

# Build
printf 'no-modify\n' | npm run packup
# Output: ProjectName.opk
```

## Key Pitfalls Encountered
## Key Pitfalls Encountered

1. **`ones:issue` not valid** — use `ones:project` or `ones:project:component:new` + `ProjectCustomComponent`
2. **`ones:plugin:configuration` not valid** — use `settings` module type for plugin management config pages
3. **`settings` module API routing** — `OPFetch` unavailable in plugin management iframe; API calls return 302 if base URL is `/api/plugin`. Fix: embed app_id in path: `/api/plugin/{app_id}/...`
4. **`baseCfg.set(k, v)` needs entity shape** — `{ key, value }`, not raw string
5. **`Object.entries()` needs `as string` cast** in strict TS
6. **`op packup` prompts for version** — pipe `printf 'no-modify\n'` or `echo ""`
7. **`npx op add module/event/ability` requires login** — hand-write plugin.yaml when offline
