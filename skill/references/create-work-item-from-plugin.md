# 创建工作项（从插件调用 ONES 内部 API）

## ONES 工作项类型的双 UUID 体系

ONES 有两种工作项类型 UUID，**极易混淆**：

| 名称 | 来源 | 示例 | 用途 |
|------|------|------|------|
| **IssueTypeScope UUID** | `stamps/data?t=issue_type_config` 的 `uuid` 字段 | `EwcApDyq` / `WPBVZyun` | 项目内类型作用域配置行 ID，**不能**用于 `tasks/add3` |
| **全局 issue_type_uuid** | stamps 的 `issue_type_uuid` 字段 或 GraphQL 的 `uuid` | `16h1FRVi` / `M8xCqyY4` | 团队级全局类型 ID，**这才是** `tasks/add3` 需要的 |

**⚠️ 关键规则（成功 HAR 证实）**: `tasks/add3` 的 `issue_type_uuid` 和 `field007` **必须填全局 `issue_type_uuid`**。

- ✅ 全局 UUID `"16h1FRVi"` → `tasks/add3` 200，创建成功
- ❌ Scope UUID `"WPBVZyun"` → `tasks/add3` 404，`NotFound.IssueTypeScope`

此前文档方向错误（说要用 scope_uuid），已被 v1.7.25 成功 HAR 纠正。

## 获取项目级工作项类型

### 方式一：stamps/data（推荐，返回 IssueTypeScope UUID）

```
POST /project/api/project/team/{teamUUID}/project/{projectUUID}/stamps/data?t=issue_type_config
Body: {"issue_type_config": <Date.now()>}
```

**响应格式**（注意嵌套对象，不是数组）：

```json
{
  "issue_type_config": {
    "issue_type_configs": [
      {
        "uuid": "EwcApDyq",           // ← IssueTypeScope UUID（创建时用这个）
        "issue_type_uuid": "16h1FRVi", // 全局类型 UUID
        "name": "问题",
        "project_uuid": "RXbUNSu86bTEQQtA"
      }
    ]
  }
}
```

**解析代码**（必须同时处理数组和嵌套对象两种格式）：

```ts
const cfg = stampRaw.issue_type_config
let typesRaw: any[] = []
if (Array.isArray(cfg)) {
  typesRaw = cfg
} else if (cfg && Array.isArray(cfg.issue_type_configs)) {
  typesRaw = cfg.issue_type_configs
}
const types = typesRaw.map(t => ({
  scope_uuid: t.uuid,           // IssueTypeScope UUID
  issue_type_uuid: t.issue_type_uuid,  // 全局 UUID
  name: t.name,
}))
```

**注意**: 如果项目没有自定义类型配置，`issue_type_config` 返回 `null`，需回退到 GraphQL。

### 方式二：items/graphql 项目级查询

```
POST /project/api/project/team/{teamUUID}/items/graphql
Body: {"query": "{ project(key: \"project-{projectUUID}\") { issueTypes { uuid name } } }"}
```

**注意**: 必须使用 `key` 参数（格式 `project-{uuid}`），不能用 `uuid`。

### 方式三：团队级 GraphQL（兜底，仅用于展示）

```
POST /project/api/project/team/{teamUUID}/items/graphql?t=issueTypes
Body: {"query": "{ issueTypes(orderBy: { namePinyin: ASC }) { uuid name } }"}
```

返回的是团队级全局 UUID，**不能**直接用于创建工作项，但可用于下拉列表展示。

## 创建工作项

### 推荐方案：前端浏览器 fetch → tasks/add3

**后端 OPFetch 无法访问 ONES 内部页面 API**（`tasks/add3`、`tasks`、`items` 等全部返回 404）。必须从前端浏览器 fetch 调用，利用浏览器会话上下文。

```
POST /project/api/project/team/{teamUUID}/tasks/add3
Body: {
  "tasks": [{
    "uuid": "{16位随机字母数字}",           // ← ONES 要求 16 位，过长会 400 InvalidLength
    "project_uuid": "{projectUUID}",
    "issue_type_uuid": "{全局 issue_type_uuid}",  // ← 全局 UUID，如 "16h1FRVi"
    "field_values": [
      {"field_uuid": "field001", "value": "标题"},
      {"field_uuid": "field006", "value": "{projectUUID}"},
      {"field_uuid": "field007", "value": "{全局 issue_type_uuid}"}  // ← 同样填全局 UUID
    ]
  }]
}
```

### 创建成功后关联评审单

前端拿到 `tasks[0].uuid` 后，调用插件后端 link-issue API：

```
POST /project/api/project/team/{teamUUID}/dcp/review/{reviewUUID}/link-issue
Body: {
  "issue_uuid": "{task.uuid}",
  "issue_number": "{task.display_id}",
  "issue_title": "标题",
  "issue_type": "{typeName}",
  "issue_status": "open",
  "linked_by": "{userUUID}"
}
```

### 失败回退

如果前端 `tasks/add3` 失败，可尝试后端 `create-issue` API（内部会尝试多条路径），最终返回 `fallback_url` 跳转原生 ONES 创建页。

## 常见错误

### NotFound.IssueTypeScope

```
{"code":404,"errcode":"NotFound.IssueTypeScope"}
```

**原因**: `tasks/add3` 的 `issue_type_uuid` 填了 IssueTypeScope UUID（如 `WPBVZyun`）。**修复**: 使用全局 `issue_type_uuid`（如 `16h1FRVi`），即 stamps/data 的 `issue_type_uuid` 字段或 GraphQL 的 `uuid` 字段。

### InvalidParameter.Task.UUID.InvalidLength

```
{"code":400,"errcode":"InvalidParameter.Task.UUID.InvalidLength"}
```

**原因**: `tasks/add3` 的 `uuid` 字段长度不符合 ONES 要求（必须精确 16 位字母数字）。**修复**: 生成 16 位随机字母数字字符串：
```ts
const taskUuid = Array.from({length: 16}, () =>
  '0123456789abcdefghijklmnopqrstuvwxyz'[Math.floor(Math.random() * 36)]
).join('')
```

### Malformed.JSON

```
{"code":400,"errcode":"Malformed.JSON","desc":"unexpected end of JSON input"}
```

**原因**: POST 请求没有 body。ONES 内部 API 的 POST 必须带 body（至少 `{}`）。stamps/data 的 body 需要 `{"issue_type_config": <timestamp>}` 格式。

### loadingManage not found

**原因**: 后端 `getOpenApiToken()` 在插件 1.0 沙箱中无法使用。**不要**在后端调用 OpenAPI 相关函数，改用前端浏览器 fetch。

### 8 位 UUID 被误过滤

ONES UUID 经常是 8 位字符串（如 `EwcApDyq`、`16h1FRVi`）。**绝对不能**按长度或是否包含 `-` 来过滤 UUID：

```ts
// ❌ 错误：会把合法 ONES UUID 当成假值
const isDummy = uuid && !uuid.includes('-') && uuid.length < 20

// ✅ 正确：直接使用，不做过滤
const typeUuid = issue_type_uuid || scope_uuid || ''
```

### items/graphql project 查询报错

```
{"errcode":"Malformed.GraphQL","desc":"argument 'key' is required for get query"}
```

**原因**: 使用了 `uuid` 参数。**修复**: 改为 `key: "project-{uuid}"`。

## 完整创建流程

```
用户点击"新建工作项"
  ↓
① 前端 fetch POST /tasks/add3
  body: { issue_type_uuid: "M8xCqyY4", field007: "M8xCqyY4" }  ← 全局 UUID
  ↓ 200
② 前端 callApi POST /dcp/review/.../link-issue (关联到评审单)
  ↓
③ onRefresh() → 列表刷新
  ↓ ① 失败
④ callApi POST /dcp/review/.../create-issue (后端级联尝试)
  ↓ 仍失败
⑤ 展示 fallback_url → 用户跳转原生创建页
```
