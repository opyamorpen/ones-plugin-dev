# getParam — ONES URL 参数提取

## 问题

ONES external API 将路由参数（如 `:review_uuid`, `:template_id`）注入到 URL 中，但参数名不出现在实际 URL 路径里。例如：

```yaml
# plugin.yaml 声明
url: /team/:teamUUID/dcp/review/:review_uuid/material/:template_id/file
```

实际请求 URL：
```
/project/api/project/team/7xrUyuCf/dcp/review/mqgd695y_8bekvghm/material/mat_0/file
```

`review_uuid` 对应的值是 `mqgd695y_8bekvghm`，`template_id` 对应 `mat_0`。但 URL 中没有 `/template_id/mat_0` 这样的模式，通用正则 `/${name}/([^/]+)` 无法匹配。

## 解决方案

为每个参数名编写专门的 URL 模式匹配：

```typescript
function getParam(req: any, name: string): string {
  if (req.params?.[name]) return req.params[name]
  const url = req.url || req.path || ''

  // 通用匹配：/参数名/参数值 （当 URL 中确实包含参数名时可用）
  const named = url.match(new RegExp(`/${name}/([^/]+)`))
  if (named) return named[1]

  // === 特殊处理：参数名不在 URL 中的情况 ===

  // review_uuid → /dcp/review/{uuid}
  if (name === 'review_uuid') {
    const rv = url.match(/\/dcp\/review\/([^/]+)/)
    if (rv) return rv[1]
  }

  // project_uuid → /by-project/{uuid}
  if (name === 'project_uuid') {
    const pj = url.match(new RegExp('/by-project/([^/]+)'))
    if (pj) return pj[1]
  }

  // template_id → /material/{value}/file
  if (name === 'template_id') {
    const tid = url.match(new RegExp('/material/([^/]+)'))
    if (tid) return tid[1]
  }

  // team_uuid → /team/{uuid}
  if (name === 'team_uuid') {
    const tm = url.match(/\/team\/([^/]+)/)
    if (tm) return tm[1]
  }

  return ''
}
```

## 关键规则

1. **`req.params` 可能为空** — ONES external API 不一定填充 `req.params`
2. **参数名≠URL 路径段** — `template_id` 在 URL 中表现为 `/material/mat_0/file`，而非 `/template_id/mat_0`
3. **优先用 `new RegExp()` 而非正则字面量** — 避免转义问题（`/\\/dcp\\/review\\//` 不总是可靠）
4. **添加新参数时**：先检查 URL 实际格式（从浏览器 Network 面板或 HAR），再编写对应的模式匹配

## ⚠️ 致命陷阱：`getParam` 在 ONES 运行时可能静默失败

`getParam(req, 'team_uuid')` 即使内置了 `/team/([^/]+)` 正则兜底，在 ONES 插件运行时仍可能返回空字符串。**不要只依赖 `getParam`** — 在 handler 入口处添加多层兜底提取。

### team_uuid 提取的防御模式

```typescript
// ❌ 不可靠 — getParam 可能静默返回空
const tuid = getParam(req, 'team_uuid') || getParam(req, 'teamUUID') || ''

// ✅ 可靠 — 多层兜底
let tuid = getParam(req, 'team_uuid') || getParam(req, 'teamUUID') || ''
if (!tuid) {
  // 兜底 1：直接从完整 URL 正则提取
  const fullUrl = req.url || req.path || req.originalUrl || ''
  const m = fullUrl.match(/\/team\/([A-Za-z0-9_-]+)/)
  if (m) tuid = m[1]
}
if (!tuid) {
  // 兜底 2：查询参数
  tuid = (req.query || {}).team_uuid || (req.query || {}).teamUUID || ''
}
```

### 诊断日志（临时添加，定位 ONES 传参方式）

当提取失败时，打日志输出 `req` 的关键字段，帮助确认 ONES 实际的传参位置：

```typescript
if (!tuid) {
  Logger.info('[handler] team_uuid 提取失败', {
    url: req.url,
    path: req.path,
    params: JSON.stringify(req.params || {}),
    query: JSON.stringify(req.query || {}),
  })
}
```

成功后可通过下次 HAR 中的日志确认修复效果，随后移除诊断日志。

### 为什么 getParam 的正则兜底会失败

ONES 给 handler 的 `req.url` 可能不是浏览器端的完整 URL。HAR 中看到的请求是：

```
GET https://demo688.ones.pro/project/api/project/team/7xrUyuCf/dcp/reviews/team
```

但 ONES 传给 handler 的 `req.url` 可能是转换后的格式（如 `/dcp/reviews/team` 或其他变体）。**ONES 外部 API handler 不保证把 `:teamUUID` 路径参数注入到 `req.params`、`req.url` 或 `req.path` 中**。不同 ONES 版本、不同部署环境的传参格式可能不同。

### ❌ query parameter 也不可靠（v1.11.13 HAR 验证）

经过 HAR 验证（v1.11.13），前端已在 URL 追加 `?team_uuid=7xrUyuCf`：

```
GET .../dcp/reviews/team?team_uuid=7xrUyuCf
```

但后端仍然**未执行 `resolveProjectMeta`**（HAR 中无 exchange/GraphQL/stamps 调用），说明 **`req.query` 同样为空**。ONES 外部 API handler 不暴露 URL 路径参数、查询参数、请求 URL——`req` 对象中这些字段全部不可用。

### ✅ 真正可靠的方案

**对于 GET 请求**：ONES 不提供任何方式让 backend handler 获取 `team_uuid`。必须通过以下方式之一：

1. **存储 `team_uuid` 到实体中**：在创建实体时（POST 请求可以拿到 `req.body`），将 `team_uuid` 写入实体字段。后续 GET 请求从实体数据中读取。
2. **前端 POST 替代 GET**：如果业务允许，用 POST 代替 GET，`team_uuid` 放在 `req.body` 中传递。
3. **前端浏览器 fetch 兜底**：后端 GET handler 返回未解析的数据（`project_name = project_identifier`），前端检测到后用浏览器 `fetch`（带 cookie）直接调 ONES API 补全。详见 `ones-plugin-api-patterns/references/frontend-browser-fetch-fallback.md`。

### 前端 query param 代码（保留用于 POST 兼容）

虽然 query param 对 GET 无效，但 `buildUrl()` 追加 query param 的代码仍可保留（对 POST 请求的 `req.body` 解析无影响）：

```typescript
// web/src/api.ts — buildUrl()
function buildUrl(endpoint: string): string {
  const tu = getTeamUUID()
  if (!tu) throw new DcpApiError('未获取到团队 UUID', 0)
  const [path, qs] = endpoint.split('?')
  const sep = qs ? '&' : '?'
  return `/project/api/project/team/${tu}${path}${sep}team_uuid=${tu}${qs ? '&' + qs : ''}`
}
```

后端在 handler 中读取：

```typescript
// 优先从 query 参数读取（最可靠）
let tuid = (req.query || {}).team_uuid || (req.query || {}).teamUUID || ''
// 兜底：getParam + URL 正则（可能失败）
if (!tuid) {
  tuid = getParam(req, 'team_uuid') || getParam(req, 'teamUUID') || ''
}
if (!tuid) {
  const fullUrl = req.url || req.path || req.originalUrl || ''
  const m = fullUrl.match(/\/team\/([A-Za-z0-9_-]+)/)
  if (m) tuid = m[1]
}
```

### HAR 诊断信号

如果 `team_uuid` 提取失败（`resolveProjectMeta` 未执行），HAR 中**不会出现**以下任何调用：
- `projects/exchange/`
- `items/graphql`（带 `dcp_project_meta` 或 `buckets` 查询）
- `stamps/data?t=project`

这意味着 `tuid` 为空，`if (tuid && projectKeys.length > 0)` 守卫阻止了所有元数据解析。
