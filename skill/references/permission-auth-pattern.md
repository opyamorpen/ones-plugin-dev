# ONES 1.0 Plugin Permission & Authorization Patterns

## Architecture Reality

### What ONES Built-in Provides

1. **Custom permission points** (`plugin.yaml` → `service.permission[]`): Define permission fields (`name`/`field`/`desc`). These appear in the plugin's permission config page in ONES admin. They **only control frontend module entry visibility** via the `permission:` field on sidebar/module entries.

2. **Frontend `batch_check` API**: Call `/project/api/project/plugin/permissionrule/batch_check` with `Ones-Plugin-Id: built_in_apis` header to check if current user has a given permission field. Requires `organization_uuid`, `team_uuid`, `instance_id`, `permission_field`.

3. **Request headers auto-injected**: When a user accesses plugin pages through ONES UI, the runtime **automatically attaches** `Ones-User-Id` and `Ones-Auth-Token` headers to all requests to plugin external APIs. The backend can read `req.headers['ones-user-id']` to get the **real authenticated user UUID**.

### What ONES Does NOT Provide

- **No built-in middleware for external API authorization.** External APIs (`type: external` in `plugin.yaml`) are callable by any authenticated ONES user. The plugin must self-implement permission checks.
- **Custom permission points do NOT intercept backend API calls.** Official docs: "自定义权限点只能配合前端插槽使用" (custom permission points only work with frontend slots).
- **No instance-level (per-record) permission model.** Permission fields are team-level coarse-grained. "Only the creator can delete this review" must be implemented as business logic, not as a permission field.

## Common Anti-Pattern (Found in DCP v1.28.x)

**Trusting `req.body.operator_uuid` for identity:**

```typescript
// WRONG — client can send any UUID
export async function deleteReview(req: any) {
  const { operator_uuid } = req.body
  if (operator_uuid === rv.creator_uuid) { ... }
}
```

The frontend fetches current user via `/project/api/project/users/me` and passes the UUID in the request body. But this is **client-supplied and forgeable**. Any authenticated user can impersonate anyone by sending another user's UUID.

**Impact**: audit logs untrustworthy, authorization bypass on all write operations (delete/publish/submit/modify).

## Recommended Pattern

### 1. Backend Identity Verification (Priority: Critical)

```typescript
// Utility: get real user from ONES-injected header
function getOperator(req: any): string {
  // ONES runtime auto-injects this header for authenticated UI requests
  const h = req.headers || {}
  return h['ones-user-id'] || h['Ones-User-Id'] || h['ONES-USER-ID'] || ''
}

export async function deleteReview(req: any) {
  const operatorUuid = getOperator(req)  // NOT req.body.operator_uuid
  if (!operatorUuid) return { body: { error: '未识别到操作者身份' }, statusCode: 401 }
  // ... use operatorUuid for auth check and audit log
}
```

All write operations should use `getOperator(req)` instead of `req.body.operator_uuid`. Frontend continues to send `operator_uuid` in body as a compatibility fallback, but the backend prefers the header.

### 2. Backend Business Authorization (Priority: High)

After getting the real identity, check business rules:

| Operation | Check |
|---|---|
| Delete/Edit/Start/Recall review | `getOperator(req) === rv.creator_uuid` |
| Submit opinion | `getOperator(req)` is in reviewer list AND matches the claimed `reviewer_uuid` |
| Publish resolution | `getOperator(req)` has the configured publisher role |
| Save global config | `getOperator(req)` has `dcp_admin` permission (requires backend → ONES API check) |

For `dcp_admin`-type checks in backend, call ONES `batch_check` via OPFetch (the same endpoint the frontend uses), passing the operator UUID.

### 3. Frontend Permission Checks (Keep for UX, Don't Rely for Security)

```typescript
// Frontend: hide/show buttons based on permission — UX only
const canCreate = await checkPermission('dcp_create_review')
const isCreator = currentUser.uuid === rv.creator_uuid
const canPublish = reviewers.some(r =>
  r.reviewer_uuid === currentUser.uuid &&
  resolutionRule.publisher?.role === r.role_name
)
```

These remain for good UX (hide inaccessible buttons) but **must not be the only gate**. The backend enforces the real rule.

## Frontend `batch_check` Implementation Pattern

```typescript
export async function checkPermission(permField: string): Promise<boolean> {
  const res = await fetch('/project/api/project/plugin/permissionrule/batch_check', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'Ones-Plugin-Id': 'built_in_apis',  // REQUIRED — not the plugin's own app_id
    },
    body: JSON.stringify({
      permission_rules: [{
        organization_uuid: orgUuid,
        team_uuid: teamUuid,
        instance_id: instanceId,  // plugin instance ID (e.g. 'gieJW9p2' for app_id '709xehle')
        permission_field: permField,
        context: {},
      }],
    }),
  })
  const j = await res.json()
  return j?.data?.[0]?.is_permission === true
}
```

Key details:
- Header `Ones-Plugin-Id: built_in_apis` is mandatory — using the plugin's own app_id will fail.
- `instance_id` differs from `app_id`. For `mode: org` plugins, `plugin/list` endpoint may not return the plugin (especially ProjectCustomComponent type). Hardcode known mappings or fetch from plugin list.
- Response: `j.data` is an array matching `permission_rules` order, each with `is_permission: boolean`.

## Permission Point Design Guide

### Team-Level (use `plugin.yaml` permission fields)

- `dcp_admin` — manage global templates/config
- `dcp_create_review` — create new reviews in projects
- `dcp_view_review` — view team-wide review overview

These are assignable per-user/per-role in ONES admin → plugin permission config.

### Instance-Level (use backend business logic)

- Only creator can delete/edit their draft review
- Only assigned reviewers can submit opinions
- Only the configured resolution publisher role can publish
- Only creator can start/recall a review

These **cannot** be permission fields — they depend on the specific review record and the user's relationship to it.

## Pitfalls

- **`plugin/list` doesn't return `mode: org` + `ProjectCustomComponent` plugins.** If you need `instance_id` dynamically, this endpoint will silently return nothing. Maintain a hardcoded known-mapping as fallback.
- **Frontend user-fetch paths are inconsistent.** Different modules may use `/project/api/project/users/me` vs `/project/api/project/team/{tu}/../../users/me`. Both work but normalize the result shape (`{ uuid, name }`).
- **Don't use ONES interface interception (劫持/拦截) for auth.** These are 🔒 locked abilities that may be unavailable in private deployments. Self-implement checks in your own API handlers instead.
