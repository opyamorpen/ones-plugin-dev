# 从插件页面创建 ONES 工作项（tasks/add3）

## 关键发现（2026-06-16，7 个版本迭代验证）

### 工作项类型 UUID 双 UUID 模型

ONES `stamps/data?t=issue_type_config` 返回的每个类型有两个 UUID：

| 字段 | 示例 | 含义 |
|------|------|------|
| `uuid` | `EwcApDyq` / `WPBVZyun` | IssueTypeScope UUID（项目内类型作用域） |
| `issue_type_uuid` | `16h1FRVi` / `M8xCqyY4` | 全局工作项类型 UUID |

**`tasks/add3` 必须使用全局 `issue_type_uuid`**（通过成功 HAR 对照证实），不是 IssueTypeScope UUID。

### stamps/data 调用格式

```
POST /project/api/project/team/{tuid}/project/{puid}/stamps/data?t=issue_type_config
Body: {"issue_type_config": <timestamp>}
```

- 必须带 JSON body（空 body 返回 `400 Malformed.JSON`）
- body 格式为 `{stamp_type: timestamp}`，timestamp 用于缓存控制
- 响应格式为 `{issue_type_config: {issue_type_configs: [{uuid, name, issue_type_uuid, ...}]}}`
- 代码需同时处理 `issue_type_configs` 嵌套数组和直接数组两种格式
- 如果项目无自定义类型配置，`issue_type_config` 返回 `null`

### tasks/add3 正确 payload

成功 HAR 对照后的正确 payload：

```json
{
  "tasks": [{
    "uuid": "<16-char-alphanumeric>",
    "project_uuid": "RXbUNSu86bTEQQtA",
    "issue_type_uuid": "16h1FRVi",
    "field_values": [
      {"field_uuid": "field001", "value": "问题1"},
      {"field_uuid": "field006", "value": "RXbUNSu86bTEQQtA"},
      {"field_uuid": "field007", "value": "16h1FRVi"}
    ]
  }]
}
```

关键点：
- `issue_type_uuid` 和 `field007` 都使用**全局**工作项类型 UUID
- task UUID 必须是 16 位字母数字字符串（ONES 标准 UUID 长度）
- 过长 UUID 返回 `InvalidParameter.Task.UUID.InvalidLength`

常见错误码：
- `NotFound.IssueTypeScope` — 类型 UUID 不是项目内有效的（用了 scope UUID 或团队级 UUID）
- `InvalidParameter.Task.UUID.InvalidLength` — task UUID 长度不是 16 位

### 前端 vs 后端创建

**后端 OPFetch 无法调用 ONES 内部 API**：
- 插件后端通过 `OPFetch` 调用 `/tasks/add3`、`/tasks`、`/items`、`/task` 全部返回 404
- 即使添加 `teamUUID: tuid` 参数也无效
- 前端浏览器 `fetch()` 可以正常访问这些端点（有浏览器 session cookie）

**正确架构**：
1. 前端 `fetch()` 直调 `tasks/add3` 创建工作项
2. 前端拿到响应中的 `uuid` 和 `display_id` 后
3. 调插件后端 `link-issue` API 关联到评审单
4. 后端仅负责数据关联写入，不负责创建 ONES 工作项

### 项目级 GraphQL 查询格式

```graphql
# 正确 — 需要 key 参数
{ project(key: "project-RXbUNSu86bTEQQtA") { issueTypes { uuid name } } }

# 错误 — uuid 参数不被接受
{ project(uuid: "RXbUNSu86bTEQQtA") { issueTypes { uuid name } } }
```

`key` 格式为 `"project-{project_uuid}"`。

### 类型加载三级回退策略

```
① stamps/data (项目级 stamp) → 提取 {scope_uuid, issue_type_uuid, name}
② items/graphql 项目级查询 (key: "project-{uuid}") → scope_uuid = issue_type_uuid
③ items/graphql 团队级查询 → scope_uuid = issue_type_uuid（兜底）
```

类型对象统一格式：
```typescript
{ scope_uuid: string, issue_type_uuid: string, name: string }
```

- `scope_uuid` — 仅用于调试展示，不参与 tasks/add3
- `issue_type_uuid` — 用于 tasks/add3 创建参数

### 完整创建流程

```
1. 加载类型列表 (stamps/data → 项目 GraphQL → 团队 GraphQL)
2. 用户选择类型、输入标题
3. 前端 fetch POST /tasks/add3 (用 issue_type_uuid)
4. tasks/add3 返回 {tasks: [{uuid, display_id, issue_type_name}]}
5. 前端 callApi POST /dcp/review/:id/link-issue (后端关联)
6. onRefresh() 刷新列表
7. 失败 → callApi POST /dcp/review/:id/create-issue (后端多路径级联，大概率失败)
8. 仍失败 → 展示 fallback_url 跳转原生页面链接
```

## 禁止的 8 位 UUID 过滤

ONES UUID 是 8 位字母数字（如 `16h1FRVi`、`M8xCqyY4`），不能用以下逻辑过滤：

```js
// ❌ 错误 — 会把合法 ONES UUID 清空
const isDummy = id && !id.includes('-') && id.length < 20
```
