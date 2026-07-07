# Sidebar 模块 API 最终解决方案（v1.1.9→v1.1.13）

## 问题演进

| 版本 | 问题 | 修复 |
|---|---|---|
| v1.1.9 | teamUUID 仍为空（eval 沙箱中所有方法失败） | 动态调用 `getTeamUUID()`，不缓存 |
| v1.1.9 | `getTeamUUID()` 提取成功，但 404 | `dev_709xehle` 前缀问题 |
| v1.1.10 | URL 正确但 404 | `addition` API 不支持团队级路径 |
| v1.1.11 | 切换到 `external` API，`dcp/dcp` 重复 | 去掉 buildUrl 中多余的 `/dcp` |
| v1.1.12 | 配置保存成功 ✅ | — |
| v1.1.13 | 评审单创建成功但跳转取 `review_uuid` 失败 | `external` 响应是 `{data:{...}}` 不是 `{body:{...}}` |

## 最终架构

### plugin.yaml — external API

```yaml
apis:
  - type: external
    methods: [GET]
    url: /team/:teamUUID/dcp/config
    function: getDcpConfig
  - type: external
    methods: [POST]
    url: /team/:teamUUID/dcp/review
    function: createReview
  # ... 所有 API 统一 external + /team/:teamUUID/ 前缀
```

### 前端 buildUrl

```ts
function buildUrl(endpoint: string): string {
  const tu = getTeamUUID()
  if (!tu) throw new DcpApiError('未获取到团队 UUID', 0)
  return `/project/api/project/team/${tu}${endpoint}`
  // endpoint 已是 '/dcp/config' 格式，不要再加 /dcp 前缀
}
```

### 响应解析

```ts
// addition API: { body: {...} }
// external API: { data: {...} }
const json = JSON.parse(xhr.responseText)
resolve(json.body || json.data || json)
```

### 升级失败

改成 `app_id` 或 API 类型后直接升级大概率"未知错误"。
**方案：卸载现有实例 → 重装新版本 OPK。**
