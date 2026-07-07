# ONESQL OpenAPI Frontend Integration — Complete Debugging Journey

## Context

BI Dashboard plugin (app_id: `8SHK4cQv`, demo688 v7.15) needed ONESQL for data aggregation.
The `@ones-op/fetch` package provides multiple HTTP methods, but ONESQL's OpenAPI gateway
is distinct from ONES internal APIs. This file documents what works and what doesn't.

## API Endpoint (verified from official docs)

```
POST /openapi/v3alpha/onesql/query?teamID={teamUUID}
```

Source: https://developer.ones.cn/zh-CN/docs/abilities/openapi/api/execute-onesql/

Key details:
- Base URL path: `/openapi/v3alpha/` (NOT `/openapi/v2/` — v2 returns 404)
- Query param: `teamID` (camelCase)
- Auth: `Authorization: Bearer ***. The access_token is shown once at creation, no expiry for org credentials.
- Verify: `GET /oauth2/introspect` with Bearer token → `{"active": true/false}`

## Backend Approaches — ALL FAILED (exhaustive test matrix)

Tested in demo688 v7.15 with BI Dashboard plugin (v0.2.0 through v0.2.9):

| # | Approach | Error | Root Cause |
|---|---|---|---|
| 1 | `getOpenApiToken({teamID})` | `loadingManage not found` | SDK internal dependency missing in plugin runtime |
| 2 | `OPFetch` full URL `https://host/openapi/v3alpha/...` | `getaddrinfo ENOTFOUND openapi` | OPFetch parses URL path as hostname — doesn't support absolute URLs |
| 3 | `OPFetch` relative path `/openapi/v3alpha/...` | `Request failed with status code 404` | OPFetch routes through internal router, not OpenAPI gateway |
| 4 | Native `fetch()` | `fetch is not defined` | Plugin sandbox has no global `fetch` |
| 5 | `import('https')` dynamic | Build error: `require() is prohibited` | Plugin build system rejects `require()`/dynamic imports |
| 6 | `FetchAsUser` from `@ones-op/fetch` in backend | 500 ServerError | Unknown — likely sandbox limitation |
| 7 | `OPFetch` object syntax `{path, method, root:true}` | 500 ServerError | Same crash pattern as #6 |

**Conclusion**: Backend ONESQL calls are unreliable in plugin sandbox (at least in demo688 v7.15).
All approaches either crash the handler (500) or fail to route to the OpenAPI gateway.

## Working Solution — Frontend `FetchAsUser`

### Step 1: Install `@ones-op/fetch` in web directory

```bash
cd web && npm install @ones-op/fetch@1.70.34
```

The package must be installed in BOTH `backend/` (for OPFetch) and `web/` (for FetchAsUser).
Many projects only have it in `backend/`.

### Step 2: Frontend ONESQL query function

```typescript
// web/src/api.ts
import { FetchAsUser } from '@ones-op/fetch'

export async function executeOnesql(query: string): Promise<any[]> {
  const teamUUID = getTeamUUID()
  if (!teamUUID) throw new Error('未获取到团队 UUID')

  const res = await FetchAsUser('/openapi/v3alpha/onesql/query', {
    method: 'POST',
    params: { teamID: teamUUID },
    data: { query },
  }) as any

  // ONESQL response: { data: [{ type: 'item', item: { ... } }], page_info: {...} }
  const rows = res?.data || res?.body?.data || []
  return Array.isArray(rows) ? rows : []
}
```

`FetchAsUser` in the browser context:
- Automatically obtains and refreshes the OAuth token
- Routes through the OpenAPI gateway (not internal router)
- No manual token management needed
- Documented at: https://developer.ones.cn/zh-CN/docs/reference/packages/fetch/

### Step 3: ONESQL syntax (NOT standard SQL)

```sql
-- Field access: uid(fieldUUID), not column names
select uid(uuid, field001 as summary, field007.uuid, field007.name)
from issue
where uid(field004) IN (currentUser())
limit 0, 50

-- Aggregation with GROUP BY
select uid(field007.uuid) as assignee_uuid, uid(field007.name) as assignee_name,
       count(*) as issue_count
from issue
group by uid(field007.uuid), uid(field007.name)
```

Key syntax rules:
- `uid(fieldUUID)` — field reference (NOT bare names like `title` or `assignee`)
- `uid('constant_uuid')` — constant UUID values must also be wrapped
- `currentUser()` — current user function
- `DepartmentOf()`, `RolesOf()`, `GroupOf()` — member set functions
- `now(-1d)`, `StartOfWeek(-1)`, `EndOfMonth(+15d)` — time functions
- `==`, `!=`, `IN`, `NOT IN`, `IS EMPTY`, `IS NOT EMPTY`, `~`, `!~` — operators
- `LIMIT offset, size` — pagination
- `v$cursor > ''` — cursor-based paging for large result sets

## `FetchAsUser` vs `FetchAsAdmin` vs `OPFetch` — Decision Matrix

| Method | Context | Routes through | Auto token | Use case |
|---|---|---|---|---|
| `FetchAsUser` | Frontend ✅ / Backend ❌ | OpenAPI gateway | Yes (browser) | ONESQL, OpenAPI v2/v3 calls from frontend |
| `FetchAsAdmin` | Backend only | OpenAPI gateway | Yes (auto) | OpenAPI calls as org admin (no user token needed) — untested in demo688 |
| `OPFetch` (string URL) | Frontend + Backend | Internal router | No | Plugin's own API, ONES page APIs (from frontend) |
| `OPFetch` (object {path, root}) | Backend | Internal router | No (root=true uses superuser) | ONES internal APIs as superuser |

**For ONESQL specifically**: Frontend `FetchAsUser` is the only verified working approach.
Backend `FetchAsAdmin` may work in some environments but crashed in demo688 v7.15.

## Official Documentation References

- ONESQL API: https://developer.ones.cn/zh-CN/docs/abilities/openapi/api/execute-onesql/
- OAuth authorization: https://developer.ones.cn/zh-CN/docs/abilities/openapi/authorization/
- `@ones-op/fetch` package: https://developer.ones.cn/zh-CN/docs/reference/packages/fetch/
- ONES API access (OPFetch): https://developer.ones.cn/zh-CN/docs/abilities/basic/ones-api/access/
- Interface request guide: https://developer.ones.cn/zh-CN/docs/guide/advanced/interface-request/

## User Correction

User explicitly said "不要用内部api，就继续调试onesql" (Don't use internal API, continue debugging ONESQL).
This means: don't fall back to internal ONES APIs as a workaround — solve the ONESQL integration directly.
The frontend `FetchAsUser` approach satisfies this requirement.
