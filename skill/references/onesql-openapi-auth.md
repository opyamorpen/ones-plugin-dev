# ONESQL OpenAPI Authentication & Fetch Debugging Matrix

Complete findings from BI Dashboard v0.2.x→v0.4.1 debugging sessions on demo688 (ONES v7.15).

## ✅ Working Solution: FetchAsAdmin + Top-Level OAuth Config (v0.4.1, VERIFIED)

`FetchAsAdmin` from `@ones-op/fetch` DOES work for ONESQL in plugin 1.0 — but only when `oauth` is configured correctly in `plugin.yaml`.

### Two Critical Configuration Rules

**Rule 1: `oauth` MUST be a top-level key in `plugin.yaml`, NOT nested under `service:`**

```yaml
# ✅ CORRECT — oauth at top level (same indentation as service/modules)
service:
  app_id: 8SHK4cQv
  name: BI仪表盘
  version: 0.4.1
  # ... other service fields ...

oauth:
  type:
    - admin
  scope:
    - read:project:issue

modules:
  - id: bi-dashboard-app
    # ...
```

```yaml
# ❌ WRONG — oauth nested under service (platform silently ignores it)
service:
  app_id: 8SHK4cQv
  oauth:
    type:
      - admin
    scope:
      - read:project:issue
```

When `oauth` is nested under `service`, the platform does NOT recognize the plugin as supporting admin OAuth. `FetchAsAdmin` then fails with:
```
OauthType.NotSupport
```

**Rule 2: `read:onesql:query` is NOT a valid scope — do NOT declare it**

The ONES scope list (https://developer.ones.cn/zh-CN/docs/abilities/openapi/scope) does NOT include any ONESQL-specific scope. Declaring `read:onesql:query` causes `upload_opk` to fail:
```json
{"code":400,"errcode":"error.Platform..OAuth 信息无效。 <InvalidParameter> Unsupported oauth.scope: read:onesql:query"}
```

Valid scopes for ONESQL queries against `issue` data:
- `read:project:issue` — get work item info (sufficient for `FROM issue` queries)

See the full scope list at: https://developer.ones.cn/zh-CN/docs/abilities/openapi/scope

### Backend Implementation Pattern

```typescript
import { FetchAsAdmin } from '@ones-op/fetch'

async function executeOnesql(teamUUID: string, query: string, variables: unknown[] = []) {
  const res = await FetchAsAdmin('/onesql/query', {
    method: 'POST',
    params: {
      teamID: teamUUID,
    },
    data: {
      query,
      variables,
    },
  })
  return res?.data
}
```

**Key points**:
- Path is `/onesql/query` (NOT `/openapi/v3alpha/onesql/query` — `FetchAsAdmin` handles the prefix internally)
- Do NOT manually construct `https://${host}/openapi/...` URLs
- Do NOT use `getOpenApiToken` — `FetchAsAdmin` manages OAuth token acquisition automatically
- Do NOT use `/project/api/project/team/${teamUUID}/onesql/execute` — this internal path returns 404

### ONESQL LIMIT Syntax

ONESQL uses `LIMIT offset, size` (NOT `LIMIT size` or `LIMIT size OFFSET offset`):

```typescript
// ✅ Correct ONESQL pagination
const limitClause = `LIMIT 0, ${size}`           // biQuery
const onesql = `SELECT ... FROM issue ... LIMIT ${offset}, ${pageSize}`  // biDetail

// ❌ Wrong — standard SQL syntax, ONESQL may not parse correctly
const limitClause = `LIMIT ${size}`
const onesql = `SELECT ... LIMIT ${pageSize} OFFSET ${offset}`
```

### Post-Deploy: OAuth Authorization May Need Refresh

After adding or changing `oauth` scope in `plugin.yaml`:
1. Rebuild and deploy (`npx op packup --bump no-modify` → `deploy.sh`)
2. The `upgrade` API call succeeds, but the OAuth authorization may not refresh automatically
3. If `OauthType.NotSupport` persists after deploy, try **uninstall + reinstall** the plugin to force OAuth re-authorization
4. Verify the plugin's authorization includes `admin` type and the declared scopes

### Error Handling — Don't Swallow ONESQL Errors

```typescript
// ✅ Return detailed error info for debugging
catch (e: any) {
  Logger.error('[BI] biQuery error:', e?.response?.data || e?.message || e)
  return {
    body: {
      error: 'ONESQL 查询失败',
      message: e?.message || String(e),
      detail: e?.response?.data || null,
    },
    statusCode: 500,
  }
}

// ❌ Don't swallow errors — makes debugging impossible
catch (e) {
  return { rows: [], total: 0 }  // hides 401/403/scope/SQL errors
}
```

This lets you distinguish:
- `OauthType.NotSupport` → oauth config issue (position or type)
- `401 Unauthorized` → token missing or invalid
- `403 Forbidden` → scope insufficient
- SQL syntax error → ONESQL statement problem

## Key Distinction: Session Token vs OAuth Token

**Ones-Auth-Token** (user session JWT, ~1016 chars, `eyJhbG...` prefix):
- Automatically injected by ONES gateway into plugin API request headers
- Used for plugin's own external API calls (`/project/api/project/team/...`)
- **CANNOT** be used as `Authorization: Bearer` for OpenAPI calls
- OpenAPI returns `401 NotActive` when used as Bearer token

**OAuth access_token** (`CN-` prefix, from organization credential):
- Required for direct OpenAPI calls (without FetchAsAdmin)
- Created in ONES management backend: 配置中心 → 团队配置 → 凭据管理 → type=组织
- Shown **once** at creation time, no expiry for org credentials
- Verify with `GET /oauth2/introspect` → `{"active": true/false}`
- If `active: false`, the token is dead — must re-create credential

**FetchAsAdmin** eliminates the need for manual token management — it obtains the admin token automatically based on the plugin's `oauth` config.

## Direct OpenAPI Call (without FetchAsAdmin) — for testing/debugging

When you need to test ONESQL outside the plugin runtime (e.g., from a script):

```
POST /openapi/v3alpha/onesql/query?teamID={teamUUID}
Headers:
  Authorization: Bearer {CN-xxx-access-token}
  Content-Type: application/json
Body:
  { "query": "select uid(uuid) from issue limit 0, 3" }
```

**NOT** `/openapi/v2/onesql/query` — v2 returns 404 on demo688 v7.15.

## Historical Debugging Matrix (v0.2.x–v0.3.x, all superseded by FetchAsAdmin)

These methods were attempted before discovering the `FetchAsAdmin` + top-level `oauth` solution. They are documented for historical context but should NOT be used — `FetchAsAdmin` is the correct approach.

| Method | Error | Root Cause |
|--------|-------|------------|
| `getOpenApiToken({ teamID })` | `loadingManage not found` | SDK internal function broken in this environment |
| `OPFetch` with full URL (`https://host/openapi/...`) | `getaddrinfo ENOTFOUND openapi` | OPFetch doesn't support absolute URLs — parses path as hostname |
| `OPFetch` with relative path (`/openapi/v3alpha/...`) | `404 Request failed` | OPFetch routes internally (to `/project/api/project/...`), doesn't recognize `/openapi/` paths |
| `FetchAsUser` from backend | `500 ServerError` | Crashes the handler at module level |
| `fetch()` (native) | `fetch is not defined` | Plugin runtime sandbox has no native `fetch` |
| `import('https')` | `500 ServerError` | Dynamic import of Node modules prohibited in sandbox |
| `require('https')` | Build error | `require()` prohibited in plugin source code by op packup |

**Why FetchAsAdmin works where others don't**: `FetchAsAdmin` is a platform-provided SDK function that handles OAuth token acquisition and OpenAPI routing internally. It doesn't try to construct absolute URLs or use native fetch — it uses the plugin's `oauth` config to get an admin token and routes through the platform's internal OpenAPI gateway.

## ONESQL Syntax Reference

ONESQL is NOT standard SQL. Key differences:

```sql
-- Field access: uid(fieldUUID), not bare column names
select uid(uuid, field001 as summary, field007.uuid, field007.name) from issue

-- WHERE with uid()
where uid(field004) IN (currentUser()) AND uid(field_status) != uid('status_done_uuid')

-- Pagination: limit offset, size (NOT LIMIT N, NOT LIMIT N OFFSET M)
limit 0, 50

-- Constants wrapped in uid()
uid(field004) == uid('user_uuid')
```

Operators: `==`, `!=`, `IN`, `NOT IN`, `IS EMPTY`, `IS NOT EMPTY`, `~` (contains), `!~`
Functions: `currentUser()`, `DepartmentOf()`, `RolesOf()`, `now(-1d)`, `StartOfWeek(-1)`, `EndOfMonth(+15d)`

**Field UUIDs** (like `field004`, `field013`) must be discovered via OpenAPI field list or GraphQL before constructing queries.

**Common virtual fields** (v$ prefix): `v$path`, `v$sub_workitem_count`, `v$cursor` (for cursor-based pagination), `v$progress_editable`, `v$issue_path`.

## Fallback: GraphQL via Frontend Browser Fetch

When ONESQL/OAuth is unavailable (e.g., oauth config not yet set up, or environment doesn't support FetchAsAdmin), GraphQL via browser `fetch` (with cookies) is the proven fallback:

```typescript
// Frontend — browser fetch carries user cookies, can access all ONES page APIs
const res = await fetch(`/project/api/project/team/${teamUUID}/items/graphql?t=issueTypes`, {
  method: 'POST',
  credentials: 'include',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    query: '{ buckets(groupBy: { projects: {} }) { projects { uuid name } } }'
  })
})
```

GraphQL supports `buckets` aggregation for BI-style queries. This is the DCP-verified working pattern — no OAuth token needed, uses user session cookies.

## Reference Documentation

- ONESQL API: https://developer.ones.cn/zh-CN/docs/abilities/openapi/api/execute-onesql/
- OAuth authorization: https://developer.ones.cn/zh-CN/docs/abilities/openapi/authorization
- OAuth scope list: https://developer.ones.cn/zh-CN/docs/abilities/openapi/scope
- @ones-op/fetch package: https://developer.ones.cn/zh-CN/docs/reference/packages/fetch/
- ONES API access (OPFetch): https://developer.ones.cn/zh-CN/docs/abilities/basic/ones-api/access/
