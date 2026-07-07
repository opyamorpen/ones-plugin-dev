# External API Handler 开发指南

## External API 返回格式

ONES external API 对 handler 返回的 `{body: X}` 会再包一层：前端收到 `{data: X}`。

### 返回格式规则

```typescript
// handler 返回:
return { body: { items: [], total: 0 } }

// 前端收到:
{ data: { items: [], total: 0 } }

// 前端解析（兼容三种格式）:
const result = json.body || json.data || json
```

### ⚠️ 不要多包 data 层

```typescript
// ❌ 错误 — 多了一层 data，前端收到 {data: {data: {items}}}
return { body: { data: { items: [], total: 0 } } }

// ✅ 正确 — 直接放业务字段
return { body: { items: [], total: 0 } }
```

参考 DCP 评审项目：`return { body: { reviews: enriched } }`，没有额外 data 包裹。

## 500 ServerError 排查

当 external API 返回：
```json
{"code":500,"errcode":"ServerError","plugin_payload":{"call_func":"getOpLogs"}}
```

说明 handler 内部抛了未捕获的异常。ONES 框架不会暴露具体错误信息。

### 排查方法

1. **加 try-catch** — 包裹整个 handler，异常时返回空结果 + Logger.error
2. **加 Logger.info** — 在关键步骤打印参数值，确认代码执行到了哪里
3. **检查 req.url** — external API 的 `req.url` 可能是 undefined 或不含 query string

### 标准 try-catch 模式

```typescript
export async function getOpLogs(request: PluginRequest): Promise<PluginResponse> {
  try {
    const projectUUID = extractProjectUUID(request)
    // ... 业务逻辑 ...
    return { body: { items, total, page, page_size: pageSize } }
  } catch (e: any) {
    Logger.error(`[OpLog] getOpLogs error: ${e?.message || e}`)
    return { body: { items: [], total: 0, error: e?.message || 'internal error' } }
  }
}
```

## req.url 解析

External API 的 `PluginRequest` 不暴露 `params`/`query`/`path`。路径参数和查询参数都只能从 `req.url` 中正则提取。

### ⚠️ 先剥离 query string

```typescript
// ✅ 正确 — 先 split('?') 去掉 query string
function extractProjectUUID(req: PluginRequest): string {
  const url = (req.url || '').split('?')[0]
  const m = url.match(/\/op-log\/([A-Za-z0-9]+)/)
  return m ? m[1] : ''
}

// ❌ 危险 — 正则可能把 ? 后的内容匹配进参数值
const m = url.match(/\/op-log\/([A-Za-z0-9]+)/)  // ? 不在字符集里，但不剥离仍有风险
```

### ⚠️⚠️ query string 解析 — Node.js 16 无全局 URLSearchParams

**`URLSearchParams` 在 Node.js 16 运行时中不是全局对象**。`plugin.yaml` 中 `language_version: 16.13.0` 的插件在 backend handler 中使用 `new URLSearchParams()` 会抛 `URLSearchParams is not defined`，被 try-catch 捕获后返回带 error 字段的空结果。

**HAR 证据**：
```json
{"data":{"items":[],"total":0,"error":"URLSearchParams is not defined"}}
```

**❌ 错误 — Node.js 16 会报 ReferenceError**：
```typescript
const rawQuery = (request.url || '').split('?')[1] || ''
const params = new URLSearchParams(rawQuery)  // ← URLSearchParams is not defined
const page = parseInt(params.get('page') || '1', 10)
```

**✅ 正确 — 手动解析 query string**：
```typescript
function parseQuery(url: string): Record<string, string> {
  const result: Record<string, string> = {}
  try {
    const qs = (url || '').split('?')[1] || ''
    if (!qs) return result
    for (const pair of qs.split('&')) {
      const idx = pair.indexOf('=')
      if (idx > 0) {
        result[pair.substring(0, idx)] = decodeURIComponent(pair.substring(idx + 1))
      }
    }
  } catch {}
  return result
}

// 使用
const params = parseQuery(request.url || '')
const page = safeInt(params.page, 1)
const keyword = params.keyword || ''
```

### safeInt 防止 NaN

```typescript
function safeInt(v: string | null | undefined, def: number): number {
  const n = parseInt(v || '', 10)
  return isNaN(n) ? def : n
}
```

`parseInt` 不传 radix 在某些环境下对 `''` 返回 NaN，传播到 `slice(NaN, NaN)` 可能引发异常。

## ⚠️⚠️ 项目短标识 vs 完整 UUID 不匹配

前端从 URL hash 提取的是**项目短标识**（如 `RFV`、`LIXM`），而事件 handler 存储日志时用的是**完整 UUID**（如 `FjgzgkEG6WBntbZ9`）。如果 API handler 直接用前端传来的短标识查询实体存储，永远匹配不到数据。

**HAR 证据**：前端请求 `/op-log/RFV?page=1`，后端用 `RFV` 查 `d.project_uuid === 'RFV'`，但存储的值是 `FjgzgkEG6WBntbZ9` → `items: []`, `total: 0`。

### 解决方案：API handler 中 exchange

```typescript
// 从 URL 同时提取 teamUUID 和 projectUUID
function extractFromUrl(req: PluginRequest): { projectUUID: string; teamUUID: string } {
  const url = (req.url || '').split('?')[0]
  const pm = url.match(/\/op-log\/([A-Za-z0-9]+)/)
  const tm = url.match(/\/team\/([A-Za-z0-9]+)/)
  return { projectUUID: pm ? pm[1] : '', teamUUID: tm ? tm[1] : '' }
}

// 短标识 → 完整 UUID
async function resolveProjectUUID(teamUUID: string, projectKey: string): Promise<string> {
  if (!projectKey) return ''
  if (projectKey.length >= 16) return projectKey  // 已是长 UUID
  if (!teamUUID) return projectKey
  try {
    const resp: any = await OPFetch(
      `/project/api/ones-project/team/${teamUUID}/projects/exchange/${projectKey}`,
      { method: 'GET', teamUUID }
    )
    return resp?.uuid || resp?.id || resp?.project_uuid || resp?.data?.uuid || projectKey
  } catch { return projectKey }
}

// 在 handler 中使用
const { projectUUID: rawProject, teamUUID } = extractFromUrl(request)
const projectUUID = await resolveProjectUUID(teamUUID, rawProject)
const all = await qAll(opLog, (d: any) => d.project_uuid === projectUUID)
```

### 何时需要 exchange

| 场景 | 前端传来 | 存储的值 | 需要 exchange？ |
|------|---------|---------|---------------|
| 事件 handler 写入 | 完整 UUID（从 eventData） | 完整 UUID | 否 |
| API handler 查询 | 短标识（从 URL hash） | 完整 UUID | **是** |
| API handler 查询 | 完整 UUID（已 exchange 过） | 完整 UUID | 否（length >= 16 跳过） |

## 诊断端点模式

当 API 返回空结果但不确定是数据没写入还是查询条件不匹配时，加一个无过滤的诊断端点：

```yaml
# plugin.yaml
apis:
  - type: external
    methods: [GET]
    url: /team/:teamUUID/op-log-debug
    function: debugOpLogs
```

```typescript
export async function debugOpLogs(request: PluginRequest): Promise<PluginResponse> {
  try {
    const all = await qAll(opLog)  // 无过滤，返回全部
    const dist: Record<string, number> = {}
    for (const d of all) {
      const pu = d.project_uuid || '(empty)'
      dist[pu] = (dist[pu] || 0) + 1
    }
    return {
      body: {
        total: all.length,
        distribution: dist,          // 看 project_uuid 分布
        samples: all.slice(0, 5),    // 前5条样本
      }
    }
  } catch (e: any) {
    return { body: { error: e?.message || String(e) } }
  }
}
```

前端浏览器控制台调用：
```javascript
fetch('/project/api/project/team/Mz3VDjhU/op-log-debug', {
  headers: { 'Ones-Plugin-Id': '853h6opy' }
}).then(r => r.json()).then(console.log)
```

- `total: 0` → 事件 handler 没写入（查 payload.body 提取、事件类型名、handler 是否注册）
- `total > 0` 但 distribution 中的 key 与前端传来的 projectUUID 不同 → 短标识/完整 UUID 不匹配

## plugin.yaml mode 和 scope

```yaml
service:
  mode: team    # team=团队级(单团队), org=组织级(全组织)
  scope: 1      # 1=team 级, 2=org 级
```

| mode | scope | 说明 |
|------|-------|------|
| `team` | `1` | 团队级插件，只在安装的团队内生效 |
| `org` | `2` | 组织级插件，全组织生效 |

切换 mode/scope 不需要改其他配置（事件、API、实体都不受影响）。
