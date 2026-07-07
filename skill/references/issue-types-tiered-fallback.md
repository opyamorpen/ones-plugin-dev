# ONES 工作项类型获取 + 创建：级联回退模式

## 问题

ONES Open API v2/v1 的 `GET /openapi/v2/project/issueTypes` 和 `POST /openapi/v2/project/issues` 端点在某些 ONES 部署上不可用（`loadingManage not found` 错误）。根因是该部署缺少 `loadingManage` 模块（如 demo 环境）。

`loadingManage not found` 意味着 **该 ONES 部署根本不支持 Open API 的项目管理端点**。创建工项也受同样影响。

## 解决方案：多级联回退

### A. 获取工作项类型（listIssueTypes）：GraphQL 优先 + 8 路径级联 + Open API

**优先级：GraphQL > 8条 REST > Open API v2 > Open API v1**

#### A1. 三级回退策略（v1.7.22 终版）

`tasks/add3` 要求**项目级 IssueTypeScope.uuid**（团队级 UUID 会返回 `NotFound.IssueTypeScope`）。类型加载三级回退：

```
① stamps/data?t=issue_type_config  (body: {"issue_type_config": Date.now()})
   → 返回 {issue_type_config: {issue_type_configs: [{uuid, issue_type_uuid, name}]}}
   → uuid = IssueTypeScope.uuid（项目级），issue_type_uuid = 全局类型 UUID
   → 如果返回 null（无自定义配置），fall through

② items/graphql 项目级查询
   query { project(key: "project-<puid>") { issueTypes { uuid name } } }
   ⚠️ 注意：ONES GraphQL 的 project 查询需要 key 参数（不是 uuid）
   → key 格式: "project-" + 真实 UUID

③ items/graphql 团队级查询（兜底）
   query { issueTypes(orderBy: { namePinyin: ASC }) { uuid name } }
   → scope_uuid 和 issue_type_uuid 相同（团队级）
```

**关键类型映射（所有三级统一产出 `{scope_uuid, issue_type_uuid, name}`）**：

```typescript
// ① stamps/data：uuid 是 scope，issue_type_uuid 是全局
{ scope_uuid: t.uuid, issue_type_uuid: t.issue_type_uuid || t.uuid, name: t.name }

// ②③ GraphQL：只有 uuid，既是 scope 也是 issue_type
{ scope_uuid: t.uuid, issue_type_uuid: t.uuid, name: t.name }
```

#### A2. GraphQL 端点（HAR 验证 demo688 可用，最优先）

```
POST /project/api/project/team/{team_uuid}/items/graphql?t=issueTypes
Body: {"query":"{ issueTypes(orderBy: { namePinyin: ASC }) { uuid name } }","variables":{}}
Response: {"data":{"issueTypes":[{"uuid":"VQ5WHNrb","name":"Android缺陷"},...]}}
```

```typescript
// GraphQL 优先（demo688 唯一可用的类型获取方式）
try {
  const gqlRes = await OPFetch(
    `/project/api/project/team/${tuid}/items/graphql?t=issueTypes`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' },
      data: { query: '{ issueTypes(orderBy: { namePinyin: ASC }) { uuid name } }', variables: {} } }
  ) as any
  const raw = gqlRes?.data?.issueTypes || []
  if (Array.isArray(raw) && raw.length > 0) {
    types = raw.map((t: any) => ({ uuid: t.uuid || '', name: t.name || '' })).filter((t: any) => t.name)
  }
} catch {}
```

#### A2. 传统 REST 8 路径级联（GraphQL 失败后的回退）

```typescript
if (types.length === 0) {
  const internalPaths = [
    `/project/api/project/team/${tuid}/projects/${projectID}/work_item_types`,
    `/project/api/project/team/${tuid}/projects/${projectID}/task_types`,
    `/project/api/project/team/${tuid}/projects/${projectID}/types`,
    `/project/api/project/team/${tuid}/projects/${projectID}/setting/task_types`,
    `/project/api/project/team/${tuid}/projects/${projectID}/field-config/types`,
    `/project/api/project/team/${tuid}/work_item_types`,
    `/project/api/project/team/${tuid}/task_types`,
    `/project/api/project/team/${tuid}/items/types`,
  ]
  for (const path of internalPaths) {
    if (types.length > 0) break
    try {
      const res = await OPFetch(path) as any
      const data = res?.data || res || {}
      const raw = data.work_item_types || data.task_types || data.types
        || data.items || data.list || data.results || data.data || data || []
      if (Array.isArray(raw) && raw.length > 0) {
        types = raw.map((t: any) => ({
          uuid: t.uuid || t.issue_type_uuid || t.id || '',
          name: t.name || t.issue_type_name || t.type_name || t.display_name || '',
        })).filter((t: any) => t.name)
        if (types.length > 0) break
      }
    } catch {}
  }
}
```

#### A3. Open API v2/v1 回退

```typescript
if (types.length === 0 && ones_origin) {
  const token = await getOpenApiToken({ teamID: tuid })
  for (const apiVer of ['v2', 'v1']) {
    if (types.length > 0) break
    try {
      res = await OPFetch(`${origin}/openapi/${apiVer}/project/issueTypes?teamID=${tuid}`, {
        headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      }) as any
      if (res?.data?.issue_types?.length) // ...
    } catch {}
  }
}
```

### B. 创建工作项（createIssue）：`tasks/add3` 优先 + 4路径 + v2/v1 Open API

**优先级：`tasks/add3` > 4条 REST > Open API v2 > Open API v1 > fallback_url 跳转**

#### B1. `tasks/add3` 端点（HAR 验证 demo688 可用，最优先）

```
POST /project/api/project/team/{team_uuid}/tasks/add3
Body: {"tasks":[{"uuid":"<generated>","project_uuid":"...","issue_type_uuid":"...","field_values":[
  {"field_uuid":"field001","value":"标题"},
  {"field_uuid":"field006","value":"<project_uuid>"},
  {"field_uuid":"field007","value":"<issue_type_uuid>"}
]}]}
Response: {"tasks":[{"uuid":"...","display_id":"LIXM-4224",...}]}
```

⚠️ **`field_values` 必须包含三个字段**（HAR 验证）：
| field_uuid | 含义 | 示例 |
|---|---|---|
| `field001` | 工作项标题 | `"任务"` |
| `field006` | 所属项目 UUID | `"RXbUNSu86bTEQQtA"` |
| `field007` | 工作项类型 UUID | `"M8xCqyY4"` |

缺少 `field006`/`field007` 会返回 **404 `NotFound.IssueTypeScope`**。

```typescript
const internalPaths = [
  `/project/api/project/team/${tuid}/tasks/add3`,  // 排第一
  `/project/api/project/team/${tuid}/tasks`,
  `/project/api/project/team/${tuid}/items`,
  `/project/api/project/team/${tuid}/task`,
  `/project/api/ones-project/team/${tuid}/tasks`,
]
for (const path of internalPaths) {
  if (res?.data?.uuid || res?.data?.tasks?.[0]?.uuid) break  // 兼容 add3 响应
  try {
    const isAdd3 = path.endsWith('/add3')
    const body = isAdd3 ? {
      tasks: [{
        uuid: `${rid}_${Date.now().toString(36)}`,
        project_uuid: projectID,
        issue_type_uuid: realTypeId || undefined,
        field_values: [
          { field_uuid: 'field001', value: title },
          { field_uuid: 'field006', value: projectID },
          { field_uuid: 'field007', value: realTypeId || '' },
        ],
      }],
    } : bodyData
    res = await OPFetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, data: body }) as any
    // 统一 add3 响应格式
    if (isAdd3 && res?.data?.tasks?.[0]?.uuid) {
      const t = res.data.tasks[0]
      res.data = { uuid: t.uuid, display_id: t.display_id, issue_number: t.display_id }
    }
  } catch {}
}
```

#### B2. Open API 回退（同前）

### C. ⚠️ ONES UUID 模型：tasks/add3 用全局 issue_type_uuid

通过对照成功 HAR（ONES 原生页面创建工作项）确认：`tasks/add3` 的 `issue_type_uuid` 和 `field007` 应填**全局工作项类型 UUID**（如 `16h1FRVi`），不是 IssueTypeScope UUID（如 `EwcApDyq`）。

| 字段 | 含义 | 来源 | tasks/add3 用？ |
|------|------|------|:---:|
| `uuid` (stamps) | IssueTypeScope.uuid — 项目内类型作用域 UUID | `stamps/data` | ❌ 会导致 `NotFound.IssueTypeScope` |
| `issue_type_uuid` (stamps) | **全局**工作项类型 UUID | `stamps/data` 或 GraphQL | ✅ 这就是 tasks/add3 要的 |

**成功 payload（与 ONES 原生页面对齐）**：

```json
{
  "tasks": [{
    "uuid": "16位随机字母数字",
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

**⚠️ task UUID 必须正好 16 位**：`uuid` 长度超出会返回 `400 InvalidParameter.Task.UUID.InvalidLength`。使用 16 位随机字母数字生成：

```typescript
const taskUuid = Array.from({length: 16}, () =>
  '0123456789abcdefghijklmnopqrstuvwxyz'[Math.floor(Math.random() * 36)]
).join('')
```

**致命陷阱：ONES UUID 是 8 位字符串，不要过滤！**

```typescript
// ❌ 错误：会把合法的 ONES UUID（如 "16h1FRVi"、"EwcApDyq"）当成假 UUID 清空
const isDummyType = issue_type_id && !issue_type_id.includes('-') && issue_type_id.length < 20

// ✅ 正确：ONES UUID 就是 8 位字符串，永远不要按长度过滤
const typeUuid = issue_type_uuid || ''
```

**前端类型映射**（保留两个 UUID 用于调试，创建时只用全局 UUID）：

```typescript
// stamps/data: {uuid: "EwcApDyq", issue_type_uuid: "16h1FRVi", name: "问题"}
{
  scope_uuid: t.uuid,              // IssueTypeScope.uuid — 仅用于调试/显示
  issue_type_uuid: t.issue_type_uuid,  // 全局 UUID — 用于 tasks/add3
  name: t.name,
}

// 创建时：tasks/add3 用 issue_type_uuid（全局）
body: {
  tasks: [{
    issue_type_uuid: createIssueForm.issue_type_id,   // "16h1FRVi"
    field_values: [
      { field_uuid: 'field007', value: createIssueForm.issue_type_id },  // "16h1FRVi"
    ]
  }]
}
```

### D. 前端：始终显示名称下拉框

**致命陷阱**：兜底选项如果全部 `uuid: ''`，则所有选项 value 相同，选中后 `<select>` 会回到第一个默认项——选中状态丢失。

✅ 正确做法：兜底选项使用**唯一的非空 UUID**：

```tsx
{(issueTypes.length > 0 ? issueTypes : [
  { uuid: 'task', name: '任务' },
  { uuid: 'requirement', name: '需求' },
  { uuid: 'bug', name: '缺陷' },
  { uuid: 'sub_task', name: '子任务' },
]).map((t: any) => <option key={t.uuid || t.name} value={t.uuid}>{t.name}</option>)}
```

### E. `fallback_url` 前后端协同模式

当后端全部 API 路径失败时，返回 `fallback_url` 供前端跳转到 ONES 原生创建页面。

**后端**：
```typescript
const fallbackUrl = `#/team/${tuid}/project/${projectID}/task/create`
return { body: { error: '...', fallback_url: fallbackUrl }, statusCode: 500 }
```

**前端 callApi** — 非 2xx 时必须解析 body 提取 fallback_url：
```typescript
if (!res.ok) {
  let errBody: any = {}
  try { errBody = await res.json() } catch {}
  const data = errBody.body || errBody.data || errBody
  const err = new Error(data?.error || `${res.status}`) as any
  if (data?.fallback_url) err.fallback_url = data.fallback_url  // 挂到 Error 对象
  throw err
}
```

**前端 catch**：
```typescript
catch (e: any) {
  if (e.fallback_url) {
    setFallback(e.fallback_url)
    setMsg('ONES API 不可用，请使用下方链接跳转创建')
  } else { setMsg(e.message || '创建失败') }
}
```

**陷阱**：`throw new Error('${res.status}')` 会丢失 body。

### F. 项目短标识符解析（exchange API）

#### F1. 响应格式陷阱

exchange API 返回**无 `.data` 包裹的扁平 JSON**：
```json
{"project_uuid": "RXbUNSu86bTEQQtA", "identifier": "LIXM"}
```

❌ `exchRes?.data?.project_uuid` — 始终 `undefined`
✅ `exchRes?.data?.project_uuid || exchRes?.project_uuid`

#### F2. 后端 OPFetch 无法调用 exchange API

插件后端的 `OPFetch` 在沙箱中调用 exchange API 会**静默失败**（空 catch）。必须改由**前端用浏览器 `fetch`** 解析短标识符为真实 UUID：

```typescript
useEffect(() => {
  if (!rv.project_uuid) return
  ;(async () => {
    let puid = rv.project_uuid || ''
    try {
      const exchRes = await fetch(
        `/project/api/ones-project/team/${tu()}/projects/exchange/${puid}`,
        { credentials: 'include' }
      )
      if (exchRes.ok) {
        const exch = await exchRes.json()
        const resolved = exch.project_uuid || exch.data?.project_uuid || ''
        if (resolved) {
          puid = resolved
          setCreateIssueForm(f => ({ ...f, project_uuid: resolved }))
        }
      }
    } catch {}
    // 用解析后的真实 UUID 获取工作项类型
    callApi(`/dcp/project/${puid}/issue-types`, 'POST', { ones_origin: window.location.origin })
  })()
}, [rv.project_uuid])
```

**关键**：必须用 `fetch` 而非 `callApi`（exchange 是 ONES 内部端点）。

### G. 创建工作项最终架构（v1.7.26 终版）

**前端 browser fetch 直调 tasks/add3 + 后端只做关联**。后端 OPFetch 无法触达任何 ONES 内部 API（5 条路径全部 404），因此创建必须走前端浏览器会话。

```
前端 handleCreateIssue:
  1. browser fetch → POST /tasks/add3  (issue_type_uuid="16h1FRVi", uuid=16位随机)
  2. 200 + task.uuid → callApi POST /dcp/review/:id/link-issue (关联评审单)
  3. 失败 → callApi POST /dcp/review/:id/create-issue (后端多路径兜底)
          → 后端全部失败 → 返回 errors[] + fallback_url → 展示跳转链接

后端 createIssue:
  1. typeUuid = issue_type_uuid (全局 UUID)
  2. OPFetch → tasks/add3 (用全局 UUID + teamUUID)
  3. OPFetch → /tasks, /items, /task, /ones-project/tasks (备选)
  4. 全部失败 → errors[] 收集所有路径的真正错误
  5. 返回 { error, detail: { issue_type_uuid, issue_type_scope_uuid, errors }, fallback_url }
```

**为什么前端调 tasks/add3**：
- 后端 OPFetch 沙箱限制，5 条内部 API 路径全部 404 不可达
- 前端 browser fetch 有完整的 Cookie/会话上下文，可正常调用 tasks/add3
- 后端保留作为兜底（万一某些部署支持 OPFetch）
- 关联评审单（写插件实体）仍走后端，保持数据一致性

### H. 搜索型下拉选择器（SearchableTypePicker）

当工作项类型列表超过数十项时，`<select>` 体验极差。使用文本输入 + 关键词过滤 + 下拉列表模式。

**类型定义（v1.7.26+）**：使用 `{scope_uuid, issue_type_uuid, name}`。`value` 用 `scope_uuid`（保持唯一性），`onChange` 同时传两个 UUID。创建时使用 `issue_type_uuid`（全局）。

```tsx
const SearchableTypePicker: React.FC<{
  types: { scope_uuid: string; issue_type_uuid: string; name: string }[]
  value: string
  onChange: (scope_uuid: string, issue_type_uuid: string) => void
}> = ({ types, value, onChange }) => {
```

**交互**：点击显示已选类型名 + ▼ → 展开搜索框 → 输入关键词实时过滤（最多30条）→ `onMouseDown` 选中关闭。

**关键细节**：
- 用 `onMouseDown` 选而非 `onClick`（`onBlur` 先于 `onClick` 触发，导致选中失效）
- 200ms 防抖过滤
- `onChange(t.scope_uuid, t.issue_type_uuid)` — 同时设置两个 UUID
- 选中匹配用 `t.scope_uuid === value`
- 创建时只使用 `issue_type_uuid`（全局 UUID）用于 tasks/add3
  const [kw, setKw] = useState('')
  const [open, setOpen] = useState(false)
  const timerRef = useRef<any>(null)
  const selected = types.find(t => t.uuid === value)
  const filtered = kw.trim()
    ? types.filter(t => t.name.toLowerCase().includes(kw.trim().toLowerCase())).slice(0, 30)
    : types.slice(0, 30)

  return (
    <div style={{ position: 'relative' }}>
      {selected && !open ? (
        <div onClick={() => setOpen(true)} style={{ cursor:'pointer', padding:'6px 10px', border:'1px solid #d9d9d9', borderRadius:4 }}>
          {selected.name} <span style={{color:'#999'}}>▼</span>
        </div>
      ) : (
        <>
          <input value={kw} autoFocus placeholder={selected?.name || '搜索...'}
            onChange={e => { setKw(e.target.value); timerRef.current = setTimeout(() => setOpen(true), 200) }}
            onFocus={() => { setKw(''); setOpen(true) }}
            onBlur={() => setTimeout(() => setOpen(false), 200)}
          />
          {open && filtered.length > 0 && (
            <div style={{ position:'absolute', top:'100%', left:0, zIndex:1000, maxHeight:240, overflowY:'auto', background:'#fff', border:'1px solid #d9d9d9', borderRadius:4, boxShadow:'0 2px 8px rgba(0,0,0,0.1)', minWidth:200 }}>
              {filtered.map(t => (
                <div key={t.uuid} onMouseDown={e => { e.preventDefault(); onChange(t.uuid); setKw(''); setOpen(false) }}
                  style={{ padding:'6px 10px', cursor:'pointer', background: t.uuid===value ? '#e6f4ff' : '#fff', borderBottom:'1px solid #f0f0f0' }}>
                  {t.name}
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  )
}
## UX 原则

### I. ⚠️ `getOpenApiToken` 在 demo688 v3.14 不可用

```typescript
const token = await getOpenApiToken({ teamID: tuid })
// → 抛出: "loadingManage not found"
```

该 ONES 部署缺少 `loadingManage` 模块，**后端不应使用 `getOpenApiToken` 或 Open API v2/v1 作为创建/查询工作项的兜底路径**。

- ❌ 在 `createIssue` 中作为最后兜底 → 返回误导性的 "loadingManage not found" 错误
- ✅ 所有内部 API 失败后直接返回 `fallback_url`，引导用户跳转原生页面



- **从未显示 UUID 给用户**。下拉框始终显示名称。
- API 成功时用真实名称，失败时用硬编码常用名称。
- 兜底选项必须有**不同的 value**（唯一非空字符串），否则 `<select>` 选中状态丢失。
- 后端透明检测假 UUID 并过滤，用户无感知。
- 如果全部 API 路径都失败（部署不支持 `loadingManage`），唯一可靠方案是 **URL 跳转到 ONES 原生创建页面**：`#/team/{tuid}/project/{project_uuid}/task/create`

## ⚠️ 关键发现：OPFetch 沙箱限制 + 浏览器 fetch 替代

ONES 插件后端运行在容器沙箱中，`OPFetch` **无法调用大多数 ONES 内部 API 端点**（`/project/api/project/...`、`/project/api/ones-project/...`等路径全部静默失败）。这些端点只能从浏览器端通过 `fetch` + `credentials: 'include'` 调用。

**受影响的端点**（已验证全部不可用）：
- `/project/api/ones-project/team/{t}/projects/exchange/{id}` → 改用浏览器 fetch
- `/project/api/project/team/{t}/items/graphql?t=issueTypes` → 改用浏览器 fetch
- `/project/api/project/team/{t}/tasks/add3` → 改用浏览器 fetch
- 所有 `/project/api/project/team/{t}/projects/{p}/...` REST 端点 → 改用浏览器 fetch

**架构决策**：需要在浏览器端完成的操作（类型获取、交换解析、权限检查、任务创建）应使用 `fetch` 直接从插件 iframe 发起，不经过 backend API。

**新建可用的 ONES 内部端点**（从原生页面 HAR 参考中发现）：
- `POST .../tasks/add3` — 创建工作项（需三个 field_values：field001/006/007，缺一返回 `NotFound.IssueTypeScope`）
- `POST .../items/graphql?t=issueTypes` — 团队级类型（UUID 可能与项目级不匹配）
- `POST .../project/{puid}/stamps/data?t=issue_type_config` — 项目级配置，**body 必须为 `{"issue_type_config": <timestamp>}` 格式**（空 body → 400 Malformed.JSON）
- `POST .../tasks/check_create_permission` — 创建权限前置检查，**body 必须为 `{"project_uuid": "...", "issue_type_uuid": "..."}`**（空 body → 400 Malformed.JSON）
- `POST .../items/graphql` 项目级查询 `{ project(uuid: "..") { issueTypes { uuid name } } }` — 尝试获取项目范围内的类型 UUID

完整调试实录：`references/create-issue-demo688-debug.md`
- `fallback_url` 通过 Error 对象从 callApi 传到 catch 块，前端渲染跳转按钮。
