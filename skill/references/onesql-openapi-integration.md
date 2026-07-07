# ONESQL OpenAPI Integration

When a plugin needs to call ONESQL (ONES Query Language) via OpenAPI, follow this pattern.

## ⚠️⚠️⚠️ FetchAsAdmin + oauth.type:admin — TESTED AND FAILED (v0.4.0, 2026-07-07)

A fix document suggested adding `oauth` config to `plugin.yaml` and using `FetchAsAdmin`:

```yaml
# config/plugin.yaml — DOES NOT WORK, causes OauthType.NotSupport
oauth:
  type:
    - admin
  scope:
    - read:onesql:query
    - read:project:issue
```

```ts
// backend — DOES NOT WORK
import { FetchAsAdmin } from '@ones-op/fetch'
const res = await FetchAsAdmin('/onesql/query', { method: 'POST', params: { teamID }, data: { query } })
```

**Result**: `POST /bi/query` → 500:
```
查询失败: ...Oauth2AdminTokenReq.Validate:76: <OauthType.NotSupport>
```

**Root causes**:
1. `oauth.type: admin` is **not a valid value** for ONES plugin 1.0 `.opk`. The platform's OAuth2 admin token validation rejects it.
2. `read:onesql:query` is **NOT in the official ONES scope list** (https://developer.ones.cn/zh-CN/docs/abilities/openapi/scope). Available scopes: `read:project:issue`, `read:project:project`, `read:project:issueType`, `read:project:issueStatus`, `read:project:issueField`, etc. There is no ONESQL-specific scope.
3. The `oauth` config format (`type: [admin]`, `scope: [...]`) appears to be Open Platform 2.0 (`.opkx`) syntax, not plugin 1.0.

**Do NOT use this approach for plugin 1.0 `.opk` projects.** Remove `oauth` config from `plugin.yaml` if added — it causes runtime errors even for non-ONESQL API calls.

## What Actually Works (verified)

A valid **organization credential access_token** (`CN-` prefix) passed directly as `Authorization: Bearer` header:

```
POST /openapi/v3alpha/onesql/query?teamID={teamUUID}
Headers:
  Authorization: Bearer {CN-xxx-org-credential-access-token}
  Content-Type: application/json
Body:
  { "query": "select uid(uuid) from issue limit 0, 3" }
```

**Organization credential** creation:
1. ONES admin backend: 配置中心 → 团队配置 → 凭据管理 → type=组织
2. Select scopes: `read:project:issue` (for issue data)
3. access_token shown **once** at creation time (`CN-` prefix, no expiry for org credentials)
4. Verify: `GET /oauth2/introspect` with `Authorization: Bearer {token}` → `{"active": true}`
5. If `active: false`, token is dead — re-create credential

**For plugin backend**: Store the token in plugin config or backend code (hardcoded for PoC). Use `OPFetch` with the full origin URL + manual Authorization header — but note that `OPFetch` with absolute URLs fails with `ENOTFOUND` (see pitfalls below). The working approach is to use the token from frontend or a backend proxy.

## Pitfalls (from real debugging)

| Wrong approach | Result | Root cause |
|---|---|---|
| `oauth.type: admin` in plugin.yaml + `FetchAsAdmin` | `OauthType.NotSupport` (500) | `admin` not valid oauth type for plugin 1.0; `read:onesql:query` not a valid scope |
| `getOpenApiToken({ teamID })` | `loadingManage not found` crash | SDK function broken in some environments |
| `OPFetch` with full URL `https://host/openapi/...` | `ENOTFOUND openapi` | OPFetch doesn't support full URLs — parses path as hostname |
| `OPFetch` with relative `/openapi/v3alpha/...` | 404 | OPFetch routes internally (to `/project/api/project/...`), doesn't know OpenAPI paths |
| `fetch()` native | `fetch is not defined` | Plugin sandbox has no native fetch |
| `require('https')` | Build error | `require()` prohibited in source; `import('https')` crashes sandbox |
| `FetchAsUser` in backend | 500 ServerError | Sandbox limitation |
| `FetchAsUser` in frontend | "服务器繁忙" | Uses user session token, NOT OAuth token → 401 NotActive |
| User's `Ones-Auth-Token` as Bearer | 401 NotActive | Session token ≠ OAuth access_token |

## Key distinction

- **`OPFetch`**: routes to internal ONES API (`/project/api/project/team/...`). Does NOT reach OpenAPI paths.
- **`FetchAsAdmin`**: supposed to use `global.onesEnv.openapiServiceAddress` as base URL and auto-manage OAuth token — **but requires valid `oauth` config in plugin.yaml, which doesn't work for plugin 1.0** (`OauthType.NotSupport`). NOT a working solution.
- **`FetchAsUser`**: uses user's session token, NOT OAuth token. Works for internal APIs but fails for OpenAPI endpoints requiring OAuth.
- **Organization credential token**: the ONLY verified working auth method for ONESQL OpenAPI. Must be obtained out-of-band and passed as `Authorization: Bearer CN-xxx`.

## ONESQL syntax (not standard SQL)

- Fields: `uid(fieldUUID)` not field names
- Pagination: `limit offset, size` not `LIMIT N OFFSET M`
- Example: `select uid(uuid) from issue limit 0, 3`
- Constants: `uid(field004) == uid('user_uuid')` — wrap in `uid()`
- Functions: `currentUser()`, `DepartmentOf()`, `RolesOf()`, `now(-1d)`, `StartOfWeek(-1)`, `EndOfMonth(+15d)`

## Error handling

Do NOT swallow ONESQL errors into empty arrays. Return the real error so auth/scope/SQL issues are visible:
```ts
catch (e: any) {
  return { body: { error: `ONESQL 查询失败: ${e?.message}`, detail: e?.response?.data }, statusCode: 500 }
}
```

## Fallback: GraphQL via Frontend Browser Fetch

When ONESQL/OAuth is unavailable, GraphQL via browser `fetch` (with cookies) is the proven fallback:
```typescript
const res = await fetch(`/project/api/project/team/${teamUUID}/items/graphql?t=issueTypes`, {
  method: 'POST', credentials: 'include',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ query: '{ buckets(groupBy: { projects: {} }) { projects { uuid name } } }' })
})
```
GraphQL supports `buckets` aggregation for BI-style queries. No OAuth token needed — uses user session cookies.

## Reference docs

- Authorization: https://developer.ones.cn/zh-CN/docs/abilities/openapi/authorization
- ONESQL API: https://developer.ones.cn/zh-CN/docs/abilities/openapi/api/execute-onesql
- Scope list: https://developer.ones.cn/zh-CN/docs/abilities/openapi/scope
- Fetch package: https://developer.ones.cn/zh-CN/docs/reference/packages/fetch/
- ONES API access: https://developer.ones.cn/zh-CN/docs/abilities/basic/ones-api/access/
