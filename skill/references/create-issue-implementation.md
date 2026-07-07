# ONES 插件「新建工作项」完整实现模式

## 适用场景

在 ONES 项目自定义组件（`ones:project:component:new`）中添加「新建工作项」功能，支持：
- 从 ONES 内部 API 获取工作项类型列表（下拉选择）
- 通过多级 API 回退创建工作项
- API 全部失败时提供 URL 跳转到 ONES 原生创建页面作为最终兜底

## 架构总览

```
前端 CreateIssueModal (React)
  ├── useEffect → getProjectIssueTypes(projectUuid)
  │     └── 后端: 8路径内部API级联 → Open API v2/v1 → 空数组
  ├── handleCreate → createIssue(reviewUuid, {title, type, assignee, project})
  │     └── 后端: 4路径内部API级联 → Open API v2/v1 → fallback_url
  └── 失败时: 显示 fallback_url → 跳转 ONES 原生创建页面
```

## 后端实现

### 1. 工具函数

```typescript
import { OPFetch, getOpenApiToken } from '@ones-op/fetch'

// team_uuid 提取 — 三层回退
function getTeamUUID(req: any): string {
  // 1. 从 params 提取
  if (req.params?.team_uuid) return req.params.team_uuid
  // 2. 从 URL 路径提取 /team/{uuid}/
  const url = req.url || req.path || ''
  const m = url.match(/\/team\/([A-Za-z0-9]+)/)
  if (m) return m[1]
  // 3. 从 env 获取（运行时注入，需 as any）
  try { const e = env as any; if (e?.teamUUID) return e.teamUUID as string } catch {}
  return ''
}
```

### 2. 获取工作项类型（getProjectIssueTypes）

8条内部 API 路径级联 → Open API v2/v1 回退 → 返回空数组兜底：

```typescript
export async function getProjectIssueTypes(req: any): Promise<PluginResponse> {
  const { project_uuid, ones_origin } = req.body || {}
  const tuid = getTeamUUID(req)
  if (!tuid || !project_uuid) return { body: { issue_types: [] } }

  let types: any[] = []

  // 内部 API 多路径级联
  const internalPaths = [
    `/project/api/project/team/${tuid}/projects/${project_uuid}/work_item_types`,
    `/project/api/project/team/${tuid}/projects/${project_uuid}/task_types`,
    `/project/api/project/team/${tuid}/projects/${project_uuid}/types`,
    `/project/api/project/team/${tuid}/projects/${project_uuid}/setting/task_types`,
    `/project/api/project/team/${tuid}/projects/${project_uuid}/field-config/types`,
    `/project/api/project/team/${tuid}/work_item_types`,
    `/project/api/project/team/${tuid}/task_types`,
    `/project/api/project/team/${tuid}/items/types`,
  ]
  for (const path of internalPaths) {
    try {
      const res = await OPFetch(path) as any
      const raw = res?.data?.work_item_types || res?.data?.task_types || res?.data?.types
        || res?.data?.items || res?.data?.list || res?.data?.results || res?.data?.data || res?.data || []
      if (Array.isArray(raw) && raw.length > 0) {
        types = raw.map((t: any) => ({
          uuid: t.uuid || t.issue_type_uuid || t.id || '',
          name: t.name || t.issue_type_name || t.type_name || t.display_name || '',
        })).filter((t: any) => t.name)
        if (types.length > 0) break
      }
    } catch {}
  }

  // Open API 回退（v2 → v1）
  if (types.length === 0 && ones_origin) {
    let token: string | undefined = ''  // ← 注意类型，getOpenApiToken 返回 string|undefined
    try { token = await getOpenApiToken({ teamID: tuid }) } catch {}
    for (const apiVer of ['v2', 'v1']) {
      if (types.length > 0) break
      try {
        const res = await OPFetch(`${ones_origin}/openapi/${apiVer}/project/issueTypes?teamID=${tuid}`, {
          headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        }) as any
        const raw = res?.data?.issue_types || res?.data || []
        if (Array.isArray(raw) && raw.length > 0) {
          types = raw.map((t: any) => ({
            uuid: t.uuid || t.issue_type_uuid || t.id || '',
            name: t.name || t.issue_type_name || t.type_name || '',
          })).filter((t: any) => t.name)
        }
      } catch {}
    }
  }

  return { body: { issue_types: types } }
}
```

### 3. 创建工作项（createIssue）

4条内部 API 路径级联 → Open API v2/v1 → fallback_url 兜底：

```typescript
export async function createIssue(req: any): Promise<PluginResponse> {
  const { title, issue_type_id, assignee_uuid, project_uuid, ones_origin } = req.body || {}
  const tuid = getTeamUUID(req)

  if (!title) return { body: { error: '缺少 title' }, statusCode: 400 }
  if (!project_uuid) return { body: { error: '缺少 project_uuid' }, statusCode: 400 }

  // 假 UUID 检测（前端兜底值如 'task', 'requirement'）
  const isDummyType = issue_type_id && !issue_type_id.includes('-') && issue_type_id.length < 20
  const realTypeId = isDummyType ? '' : issue_type_id

  let res: any = null
  const bodyData: any = { assignee: assignee_uuid || '', title, project_uuid }

  // 内部 API 多路径级联
  const internalPaths = [
    `/project/api/project/team/${tuid}/tasks`,
    `/project/api/project/team/${tuid}/items`,
    `/project/api/project/team/${tuid}/task`,
    `/project/api/ones-project/team/${tuid}/tasks`,
  ]
  for (const path of internalPaths) {
    if (res?.data?.uuid || res?.data?.issue_uuid) break
    try {
      res = await OPFetch(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        data: realTypeId ? { ...bodyData, issue_type_uuid: realTypeId } : bodyData,
      }) as any
    } catch {}
  }

  // Open API 回退（v2 → v1）
  if (!res?.data?.uuid && !res?.data?.issue_uuid && ones_origin) {
    let token: string | undefined = ''
    try { token = await getOpenApiToken({ teamID: tuid }) } catch {}
    for (const apiVer of ['v2', 'v1']) {
      if (res?.data?.uuid || res?.data?.issue_uuid) break
      try {
        res = await OPFetch(`${ones_origin}/openapi/${apiVer}/project/issues?teamID=${tuid}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          data: {
            assignee: assignee_uuid || '',
            title,
            projectID: project_uuid,
            ...(realTypeId ? { issueTypeID: realTypeId } : {}),
            fieldValues: [],
            watchers: [],
          },
          teamUUID: tuid,
        }) as any
      } catch {}
    }
  }

  const issueUuid = res?.data?.uuid || res?.data?.issue_uuid || ''
  if (issueUuid) {
    return { body: { issue_uuid: issueUuid, issue_number: res?.data?.display_id || res?.data?.issue_number || '', title } }
  }

  // 全部失败 → URL 跳转兜底
  return { body: {
    error: 'ONES API 调用失败: loadingManage not found',
    fallback_url: `#/team/${tuid}/project/${project_uuid}/task/create`,
  }}
}
```

## plugin.yaml 路由注册

```yaml
apis:
  - type: addition
    methods:
      - POST
    url: /dcp/project/:project_uuid/issue-types
    function: getProjectIssueTypes
  - type: addition
    methods:
      - POST
    url: /dcp/review/:review_uuid/create-issue
    function: createIssue
```

## 前端实现

### api.ts — API 封装

```typescript
export const getProjectIssueTypes = (projectUuid: string) =>
  callApi(`/dcp/project/${projectUuid}/issue-types`, {
    method: 'POST',
    body: JSON.stringify({ ones_origin: window.location.origin }),
  })

export const createIssue = (reviewUuid: string, data: {
  title: string; issue_type_id?: string; assignee_uuid?: string; project_uuid: string
}) =>
  callApi(`/dcp/review/${reviewUuid}/create-issue`, {
    method: 'POST',
    body: JSON.stringify({ ...data, ones_origin: window.location.origin }),
  })
```

### CreateIssueModal 组件

```tsx
const CreateIssueModal: React.FC<{
  projectUuid: string
  reviewUuid: string
  onClose: () => void
}> = ({ projectUuid, reviewUuid, onClose }) => {
  const [issueTypes, setIssueTypes] = useState<{ uuid: string; name: string }[]>([])
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [title, setTitle] = useState('')
  const [issueTypeId, setIssueTypeId] = useState('')
  const [assigneeId, setAssigneeId] = useState('')
  const [msg, setMsg] = useState('')
  const [fallbackUrl, setFallbackUrl] = useState('')

  useEffect(() => {
    (async () => {
      setLoading(true)
      try {
        const res: any = await api.getProjectIssueTypes(projectUuid)
        const types = res?.issue_types || []
        if (types.length > 0) { setIssueTypes(types); setIssueTypeId(types[0].uuid) }
      } catch {}
      setLoading(false)
    })()
  }, [projectUuid])

  async function handleCreate() {
    if (!title.trim()) { setMsg('请输入工作项标题'); return }
    setSubmitting(true); setMsg('')
    try {
      const res: any = await api.createIssue(reviewUuid, {
        title: title.trim(),
        issue_type_id: issueTypeId || undefined,
        assignee_uuid: assigneeId || undefined,
        project_uuid: projectUuid,
      })
      if (res?.issue_uuid) {
        setMsg(`✅ 工作项创建成功: ${res.issue_number || res.issue_uuid}`)
        setTimeout(() => onClose(), 1500)
      } else if (res?.fallback_url) {
        setFallbackUrl(res.fallback_url)
        setMsg('无法通过API创建工作项，请点击下方链接跳转到ONES原生创建页面')
      } else if (res?.error) {
        setMsg(`创建失败: ${res.error}`)
      }
    } catch (err: any) { setMsg(`创建失败: ${err.message}`) }
    finally { setSubmitting(false) }
  }

  // 兜底选项：API 返回空时使用硬编码名称（唯一 value 防止 select 选中丢失）
  const options = issueTypes.length > 0
    ? issueTypes
    : [
        { uuid: 'task', name: '任务' },
        { uuid: 'requirement', name: '需求' },
        { uuid: 'bug', name: '缺陷' },
        { uuid: 'sub_task', name: '子任务' },
      ]

  return (
    <div style={{
      position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
      background: 'rgba(0,0,0,0.3)', display: 'flex',
      alignItems: 'center', justifyContent: 'center', zIndex: 9999,
    }} onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div style={{ background: '#fff', borderRadius: 8, padding: 24, width: 440,
        maxHeight: '80vh', overflow: 'auto', boxShadow: '0 4px 24px rgba(0,0,0,0.15)' }}>
        <h3 style={{ fontSize: 16, marginBottom: 16, display: 'flex', justifyContent: 'space-between' }}>
          <span>➕ 新建工作项</span>
          <button onClick={onClose} style={{ border: 'none', background: 'transparent',
            cursor: 'pointer', fontSize: 18, color: '#999' }}>×</button>
        </h3>
        {loading ? (
          <div style={{ textAlign: 'center', color: '#999', padding: 20 }}>加载工作项类型…</div>
        ) : (
          <>
            <div><label>工作项类型</label>
              <select value={issueTypeId} onChange={e => setIssueTypeId(e.target.value)}>
                {options.map(t => <option key={t.uuid} value={t.uuid}>{t.name}</option>)}
              </select>
              {issueTypes.length === 0 && <div style={{ fontSize: 11, color: '#faad14', marginTop: 4 }}>
                ⚠️ 未获取到项目类型配置，使用默认选项</div>}
            </div>
            <div><label>标题 *</label>
              <input value={title} onChange={e => setTitle(e.target.value)}
                placeholder="输入工作项标题" autoFocus /></div>
            <div><label>负责人（UUID，可选）</label>
              <input value={assigneeId} onChange={e => setAssigneeId(e.target.value)}
                placeholder="留空则不指定" /></div>
            {msg && <div>{msg}
              {fallbackUrl && <div>
                <a href={fallbackUrl} onClick={() => {
                  try { window.parent.location.href =
                    window.parent.location.origin + '/' + fallbackUrl } catch {}
                }}>🔗 打开ONES原生创建页面</a>
              </div>}
            </div>}
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button onClick={onClose} disabled={submitting}>取消</button>
              <button disabled={submitting} onClick={handleCreate}>
                {submitting ? '创建中…' : '创建'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
```

### 集成到父组件

```tsx
// 状态
const [showCreateIssue, setShowCreateIssue] = useState(false)

// 项目UUID来源：评审数据优先，fallback到父窗口提取
const modalProjectUuid = rv.project_uuid || projectUuid

// 按钮（放在 action bar，仅评审未结束时显示）
{!isDone && <button onClick={() => setShowCreateIssue(true)}>➕ 新建工作项</button>}

// 弹窗渲染
{showCreateIssue && modalProjectUuid && (
  <CreateIssueModal
    projectUuid={modalProjectUuid}
    reviewUuid={rv.review_uuid}
    onClose={() => setShowCreateIssue(false)}
  />
)}
```

## 关键设计决策

| 决策 | 理由 |
|------|------|
| 后端 `getTeamUUID(req)` 从 URL 路径提取 | `env.teamUUID` 类型不可靠，URL 路径最可靠 |
| `getOpenApiToken` 返回 `string \| undefined` | 需显式声明 `let token: string \| undefined = ''` |
| 假 UUID 检测 `!id.includes('-') && id.length < 20` | 前端兜底值（task/requirement）不含 `-` 且短于真实 UUID |
| 兜底选项使用不同 uuid（非空） | 否则 `<select>` 选中状态丢失 |
| API 失败返回 `fallback_url` 而非直接 throw | 前端可展示跳转按钮而非只显示错误信息 |
| modal 使用 `position: fixed` overlay | 不依赖 ONES 事件系统，100% 可靠 |

## 相关参考

- `references/issue-types-tiered-fallback.md` — 多级回退策略的详细理论
- `references/har-driven-debug-workflow.md` — HAR 文件诊断方法
