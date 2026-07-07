# OpenAPI Authentication — Organization Credential & Application Delegation

Source: https://open.ones.cn/zh-CN/docs/abilities/openapi/authorization/

## Three Auth Methods

| Method | Token acquisition | Identity | User interaction | Typical scenario |
|---|---|---|---|---|
| Personal API keys | Direct create → API key | User identity | No | Scripts, local tools, lightweight automation |
| Credential management | Personal: 3-legged OAuth code flow; Org: direct access_token | User or org identity | Personal: yes; Org: no | OAuth integrations, service-to-service, background tasks |
| Application delegation | JWT Assertion; or auth code flow if redirect_url declared | App or user identity | Usually no | ONES App runtime calls |

## Organization Credential (most common for plugin backend)

**Creation**: ONES management backend → `配置中心 > 团队配置 > 凭据管理` (single-team) or `组织配置 > 组织管理 > 凭据管理` (multi-team).

**Key facts**:
- Type: 组织 (organization)
- After creation: directly get an `access_token` (shown **once only** — save it immediately)
- No expiry for org credentials ("组织类型的 access_token 暂无过期时间")
- Token represents a virtual admin with selected scopes
- Supported ONES version: v6.2.18+

**Usage**:
```bash
curl 'https://your-domain/openapi/v2/xxx' \
  -H "Authorization: Bearer ***"
```

**Token verification**:
```bash
curl 'https://your-domain/oauth2/introspect' \
  -H "Authorization: Bearer ***"
# Returns: {"active": true} or {"active": false}
```

**Troubleshooting `NotActive`**:
1. Introspect returns `{"active": false}` → token is invalid
2. Common cause: the provided string is the credential ID from the management list, not the access_token. The access_token is only shown at creation time.
3. Fix: Re-create the organization credential and copy the access_token shown at creation
4. Scope changes: "修改凭据 Scope 后，已签发 token 会自动更新吗？不会。通常需要重新授权或重新申请 token"

**FAQ from docs**:
- Deleting a credential invalidates all associated tokens immediately
- Sufficient scope ≠ guaranteed API success — internal business permission (Permission) checks still apply
- Debugging order: (1) introspect token validity → (2) check scope coverage → (3) check business permission

## Application Delegation (for ONES App / Open Platform 2.0)

**⚠️ This is Open Platform 2.0 only** — uses `opkx.json` `app.oauth` configuration, NOT applicable to 1.0 `.opk` plugins.

Configuration in `opkx.json`:
```json
{
  "app": {
    "oauth": {
      "scope": ["read:account:teams"],
      "type": ["user", "app"],
      "redirect_url": "/oauth/callback"
    }
  }
}
```

- `type: "app"` → support app-identity token (JWT Assertion)
- `type: "user"` → support user-identity token
- `redirect_url` → support authorization code flow

**For 1.0 plugins**: use organization credential or `getOpenApiToken()` from `@ones-op/fetch`.

## Scopes

Common scopes for BI/analytics plugins:
- `read:project:issue` — work items
- `read:project:project` — projects
- `read:project:issueType` — issue types
- `read:project:issueStatus` — issue statuses
- `read:project:issueField` — issue fields
- `read:account:user` — users
- `read:account:department` — departments
- `read:account:department-member` — department members

**Scope selection principle**: Follow least-privilege. Only request what the plugin actually needs.

## getOpenApiToken() in plugin backend

```typescript
import { getOpenApiToken } from '@ones-op/fetch'

const token = await getOpenApiToken({ teamID: teamUUID })
// Returns a Bearer token string, or may throw if OAuth is not configured
```

**How it works internally**: Calls `/oauth2/introspect` to validate the current token, refreshes if inactive. Depends on `global.onesEnv.openapiServiceAddress` being set in the plugin runtime.

**Caveat**: If `plugin.yaml` has `auth: null` (no OAuth configured), `getOpenApiToken()` may fail silently. Test with a diagnostic endpoint before relying on it in production code.
