# ONES 新建工作项：demo688 环境完整调试实录

## 背景

DCP 评审中心 v2 (709xehle) 在 demo688.ones.pro (v3.14.0) 上实现"新建工作项"功能的完整迭代过程。该环境缺少 `loadingManage` 模块，导致 Open API v2 不可用。

## 核心发现

### 1. OPFetch 沙箱限制（关键）

ONES 插件后端运行在容器沙箱中，`OPFetch` **无法调用绝大多数 ONES 内部 API 端点**。以下端点已验证为 OPFetch 不可用：

| 端点 | OPFetch | 浏览器 fetch |
|------|---------|------------|
| `/project/api/ones-project/team/{t}/projects/exchange/{id}` | ❌ 静默失败 | ✅ |
| `/project/api/project/team/{t}/items/graphql?t=issueTypes` | ❌ | ✅ |
| `/project/api/project/team/{t}/tasks/add3` | ❌ | ✅ |
| `/project/api/project/team/{t}/project/{p}/stamps/data?t=...` | ❌ | ✅ |
| `/project/api/project/team/{t}/projects/{p}/work_item_types` | ❌ | ✅（但 404） |

**结论**：所有需要从浏览器端发起的 ONES 内部调用，必须用 `fetch` + `credentials: 'include'`，不能走 backend OPFetch。

### 2. 新发现可用的 ONES 内部端点

以下端点来自用户提供的 ONES 原生创建页面 HAR（"新建工作项5.har"）参考：

#### 创建工作项
```
POST /project/api/project/team/{team}/tasks/add3
Body: {
  "tasks": [{
    "uuid": "<generated-uuid>",
    "project_uuid": "<real-project-uuid>",
    "issue_type_uuid": "<project-level-issue-type-uuid>",
    "field_values": [
      {"field_uuid": "field001", "value": "<title>"},
      {"field_uuid": "field006", "value": "<project_uuid>"},
      {"field_uuid": "field007", "value": "<issue_type_uuid>"}
    ]
  }]
}
Response: {"tasks": [{"uuid": "...", "display_id": "LIXM-4224", ...}]}
```

⚠️ `field_values` 中的三个字段缺一不可，否则返回 `NotFound.IssueTypeScope` (404)。

#### 获取团队级工作项类型
```
POST /project/api/project/team/{team}/items/graphql?t=issueTypes
Body: {"query": "{ issueTypes(orderBy: { namePinyin: ASC }) { uuid name } }", "variables": {}}
Response: {"data": {"issueTypes": [{"uuid": "...", "name": "..."}]}}
```

⚠️ 返回的是**团队全局**类型 UUID，可能与项目内启用的类型 UUID 不同。

#### 获取项目级配置（⚠️ 需要正确 body 格式）
```
POST /project/api/project/team/{team}/project/{puid}/stamps/data?t=issue_type_config
Body: {"issue_type_config": <cache_busting_timestamp>}
Response: {"issue_type_config": [...] | null}
```

⚠️ **body 必须包含对应 stamp_type 的 key，值为缓存时间戳整数**（参考 ONES 原生页面格式 `{"issue_type_config": 1781246190295415}`）。空 body 会返回 `400 Malformed.JSON`。此端点返回 `null` 表示项目无自定义类型配置（使用团队默认）。

#### 检查创建权限（⚠️ 需要 body）
```
POST /project/api/ones-project/team/{team}/tasks/check_create_permission
Body: {"project_uuid": "<puid>", "issue_type_uuid": "<type_uuid>"}
```

⚠️ **body 必须包含 `project_uuid` 和 `issue_type_uuid`**。空 body 返回 `400 Malformed.JSON`。

### 3. 完整三级回退架构（最终版本 v1.7.20）

```
前端 reviewer-workspace 组件:

1. 加载工作项类型（三级回退）:
   ① browser fetch → stamps/data?t=issue_type_config  (body: {"issue_type_config": Date.now()})
                     → 项目级自定义类型配置
   ② browser fetch → items/graphql 项目级查询
                     (query: { project(uuid: "..") { issueTypes { uuid name } } })
                     → 项目范围内的类型 UUID
   ③ browser fetch → items/graphql?t=issueTypes
                     (query: { issueTypes { uuid name } })
                     → 团队级类型（仅展示，标记为非项目级）

2. 创建工作项（按类型来源分流）:
   IF typesAreProjectLevel → browser fetch tasks/add3 (+ check_create_permission)
                           → 失败 → /tasks, /items 备选路径
                           → 失败 → backend createIssue 多路径级联
   ELSE (团队级类型) → 跳过 tasks/add3，直接 backend createIssue
                     → 失败 → fallback_url 跳转按钮
```

### 4. Exchange API 响应格式陷阱

```
GET /project/api/ones-project/team/{t}/projects/exchange/{id}
→ {"project_uuid": "RXbUNSu86bTEQQtA", "identifier": "LIXM"}
```

⚠️ 无 `.data` 包裹。后端需同时检查 `res?.data?.project_uuid || res?.project_uuid`。

### 5. 搜索型下拉组件（SearchableTypePicker）

当类型列表超过 10 项时，应使用搜索型下拉替代 `<select>`：

```tsx
// 交互模式：
// 关闭态：显示已选类型名 + ▼，点击展开
// 打开态：搜索输入框 + 过滤下拉列表（最多 30 条）
// 选中：onMouseDown 防 onBlur 先触发

const SearchableTypePicker: React.FC<{
  types: { uuid: string; name: string }[]
  value: string
  onChange: (uuid: string) => void
}> = ({ types, value, onChange }) => {
  const [kw, setKw] = useState('')
  const [open, setOpen] = useState(false)
  // ...
}
```

关键实现细节：
- `onMouseDown` 而非 `onClick`（防 `onBlur` 先触发）
- 300ms 防抖过滤
- 已选底色高亮 `#e6f4ff`
- 过滤后最多显示 30 条

## 版本迭代轨迹

| 版本 | 修改 | 结果 |
|------|------|------|
| v1.7.10 | 原始版本 | create-issue 500 "loadingManage" |
| v1.7.11 | backend 返回 fallback_url | 前端仍只显示错误文本 |
| v1.7.12 | 前端 callApi 解析错误body + fallback 按钮 | redirect 生效但 LIXM 未解析 |
| v1.7.13 | backend exchange 兼容无.data | OPFetch 仍调不通 |
| v1.7.14 | 前端 fetch 调 exchange | LIXM→RXbUN 成功 |
| v1.7.15 | backend 加 tasks/add3 + GraphQL | OPFetch 仍调不通 |
| v1.7.16 | 前端 fetch 直调 GraphQL + tasks/add3 | GraphQL 成功但 add3 NotFound |
| v1.7.17 | field_values 补全 + SearchableTypePicker | 仍 NotFound.IssueTypeScope |
| v1.7.18 | stamps/data 替代 REST 端点 | 项目 REST 全部 404 |
| v1.7.19 | stamps/data + check_create_permission | **空 body → 两项均 400** |
| v1.7.20 | stamps/data 补 body、新增项目级 GraphQL 查询、团队级类型跳过 tasks/add3 | 三级回退 + 智能路由 |
| v1.7.21 | 修复 stamps/data 嵌套格式解析、project GraphQL 用 key 非 uuid | 仍失败：提取了 issue_type_uuid 而非 scope_uuid |
| v1.7.22 | 改用 scope_uuid（IssueTypeScope.uuid），前端不再直调 ONES API | **方向错误** — scope UUID 导致 NotFound.IssueTypeScope |
| v1.7.23 | 后端 OPFetch 补 teamUUID + lastError 数组 | OPFetch 全部 5 条路径仍 404 |
| v1.7.24 | 回退前端直调 tasks/add3（用 scope_uuid）+ 后端 errors[] | 仍 NotFound.IssueTypeScope — scope_uuid 是错的 |
| v1.7.25 | **对照成功 HAR，改为全局 issue_type_uuid** | 400 InvalidParameter.Task.UUID.InvalidLength |
| **v1.7.26** | **task uuid 改为 16 位随机字母数字** | ✅ **创建成功！** |

## 终极结论

`tasks/add3` 的正确 payload：
- `issue_type_uuid`: **全局工作项类型 UUID**（如 `16h1FRVi`），不是 IssueTypeScope UUID（`EwcApDyq`）
- `field007`: 同 `issue_type_uuid`
- `uuid`: 必须正好 **16 位字母数字**
- `field_values`: 三个字段缺一不可（field001 标题、field006 项目UUID、field007 类型UUID）
- 必须用**前端浏览器 fetch**（`credentials: 'include'`），后端 OPFetch 无法触达此端点
