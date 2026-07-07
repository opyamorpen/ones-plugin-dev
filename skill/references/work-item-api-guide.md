# ONES 工作项 API 指南

## ⚠️ tasks/{uuid} REST API 在 demo688 返回 404

`GET /project/api/project/team/{tuid}/tasks/{uuid}` 在 demo688 v3.14.0 返回 **404**。这不是权限问题——浏览器带 cookie 的 fetch 同样 404。

**HAR 证据**（2026-07-02）：
```
GET /project/api/project/team/7xrUyuCf/tasks/7zyc6imnk7hsk6wt → 404
GET /project/api/project/team/7xrUyuCf/tasks/vaqwkxdchtmf3z5x → 404
```

### ✅ 替代方案 — items/graphql 批量查询

`POST /project/api/project/team/{tuid}/items/graphql` 返回 200，可查询工作项状态：

```typescript
// 前端浏览器 fetch（带 cookie）
const gqlRes = await fetch(`/project/api/project/team/${tuid}/items/graphql`, {
  method: 'POST',
  credentials: 'include',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    query: `query findTasks($filter: TasksFilter) { tasks(filter: $filter) { uuid status { uuid name category } } }`,
    variables: { filter: { uuid_in: uuids } },
  }),
})
```

**关键点**：
- 过滤器字段名是 `uuid_in`（不是 `in`），放在 `variables.filter` 中
- `status.category` 是**字符串**类型：`"to_do"` / `"in_progress"` / `"done"` / `"closed"`
- 不是数字（batch_query API 返回的 category 也是字符串）

### category 值对照

| category 字符串 | 含义 |
|---|---|
| `to_do` | 未开始 |
| `in_progress` | 进行中 |
| `done` | 已完成 |
| `closed` | 已关闭 |

### 判断工作项是否已完成

```typescript
// category 是字符串
const isDone = typeof category === 'string'
  ? category === 'done' || category === 'closed'
  : typeof category === 'number'
    ? category === 2  // 兼容旧版数字类型
    : false
```

### 后端关键词兜底（不依赖 category）

当无法获取 category 时（如 OPFetch 不可达），用状态名关键词匹配：

```typescript
const DONE_KEYWORDS = ['完成', '关闭', '已关闭', 'done', 'complete', 'closed', '已交付', 'resolved', '已解决']
function isIssueStatusDone(status: string): boolean {
  return DONE_KEYWORDS.some(k => (status || '').toLowerCase().includes(k.toLowerCase()))
}
```

## ⚠️ OPFetch 从插件后端调 ONES 内部 API 完全不可达

demo688 v3.14.0 环境下，`OPFetch` 从插件后端沙箱发出的请求到 ONES 内部 API 全部返回 404。这不是代码 bug，是平台限制。

**已验证全部 404 的路径**：
- `/project/api/project/team/{tuid}/tasks/{uuid}`
- `/project/api/project/team/{tuid}/items/graphql`
- `/project/api/project/team/{tuid}/members`
- `/project/api/ones-project/team/{tuid}/...`

**绕过方案**：前端浏览器 fetch（带 cookie）→ 后端 sync API 更新实体存储。前端浏览器能通是因为走浏览器网络栈携带用户 cookie。

## ⚠️ batchSet 需要 as any 类型转换

`entity.batchSet()` 在运行时存在（SDK 内部实现），但 TypeScript 类型定义（`ones.d.ts`）中不包含此方法。直接调用会编译报错。

```typescript
// ❌ 编译报错: Property 'batchSet' does not exist on type
await rvReviewer.batchSet(items)

// ✅ as any 绕过类型检查
await (rvReviewer as any).batchSet(items)
```

**参数格式**：
```typescript
const items = reviewers.map((r: any) => ({
  key: r._key,
  value: { ...rest }  // 注意：value 中不要包含 _key
}))
await (entity as any).batchSet(items)
```

## ⚠️ 存储和展示状态值用原始名称，不要归一化

**规则**：工作项状态应存储 ONES 返回的原始状态名（如"已完成"），不要替换为 `'done'` 等归一化值。

**❌ 错误 — 替换为 done**：
```typescript
const newStatus = isDone ? 'done' : statusName  // ← 存了 'done' 而非 '已完成'
await linkedIssue.set(key, { ...rest, issue_status: newStatus })
// 前端展示侧显示 'done' 而非用户可读的状态名
```

**✅ 正确 — 存原始名称**：
```typescript
const newStatus = statusName  // ← 存 '已完成'
await linkedIssue.set(key, { ...rest, issue_status: newStatus })
// 判断是否完成时用 isIssueStatusDone(newStatus) 关键词匹配
```

**影响面**：
- 所有展示 `issue_status` 的地方直接显示原始值，无需映射表
- 判断"是否已完成"统一用 `isIssueStatusDone()` 函数，不依赖 `=== 'done'`
- 决议快照中记录的状态也是原始名称，用户可读

## 工作项状态流转 API

### 查询可用流转

```
GET /project/api/ones-project/team/{tuid}/issue/{uuid}/v2/transitions
```

返回 `transitions` 数组，每个含 `uuid`、`name`、`start_status_uuid`、`end_status_uuid`。

### 执行流转

```
POST /project/api/project/team/{tuid}/task/{uuid}/new_transit
Body: { "transition_uuid": "xxx" }
```

### 查询状态详情（含 category）

```
POST /project/api/ones-project/team/{tuid}/v2/field/reference_object/batch_query
Body: [{ "field_uuid": "field005", "uuids": ["status_uuid_1", "status_uuid_2"], "include_fields": ["uuid", "name", "category"] }]
```

返回每个状态 UUID 对应的 `{ name, category }`，category 为字符串类型。

### 更新工作项字段

```
POST /project/api/project/team/{tuid}/tasks/update3
Body: { "tasks": [{ "uuid": "xxx", "field_values": [{ "field_uuid": "field004", "value": "user_uuid" }] }] }
```

**注意**：`field004` 是负责人字段。`update3` 和 `new_transit` 可能返回 500（ServerError），需 try-catch。

### 创建工作项

```
POST /project/api/project/team/{tuid}/tasks/add3
Body: { "tasks": [{ "uuid": "16位随机", "project_uuid": "xxx", "issue_type_uuid": "xxx", "field_values": [...] }] }
```

**必须检查 `bad_tasks`**：返回 200 但 `tasks` 为空时，检查 `bad_tasks` 数组中的权限错误（如 `PermissionDenied.CreateTasks`）。

## GraphQL 查询工作项列表

```graphql
query findTasks($filter: TasksFilter) {
  tasks(filter: $filter) {
    uuid
    name
    key
    issueType { uuid name }
    project { uuid name }
    issueTypeScope { uuid name issueType { uuid name } }
    status { uuid name category }
  }
}
```

变量格式：`{ "filter": { "uuid_in": ["uuid1", "uuid2"] } }`
