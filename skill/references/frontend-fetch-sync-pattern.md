# Frontend Fetch → Backend Sync API 模式

## 适用场景

当插件后端需要读取/写入 ONES 内部数据（工作项状态、项目信息、用户信息等），但 `OPFetch` 从插件沙箱不可达时（demo688 v3.14.0 已确认所有路径 404），使用此模式绕过。

## 核心思路

```
浏览器 fetch（携带用户 cookie，走浏览器网络栈）
  → 查询 ONES 内部 API 获取实时数据
  → 调用插件后端 sync API 将数据写入实体存储
  → 后端从实体存储读取（不再依赖 OPFetch）
```

**为什么有效**：浏览器 fetch 走的是浏览器网络栈，携带用户 session cookie，能访问所有 ONES 页面 API。插件后端 `OPFetch` 从 Node.js 沙箱发出，到不了 ONES 内部 API。

## 实现模式

### 1. 后端新增 sync API

接收前端传来的实时数据，更新实体存储：

```typescript
// POST /review/:review_uuid/remediation/sync
export async function syncRemediationStatus(req: any): Promise<PluginResponse> {
  const rid = getParam(req, 'review_uuid')
  const tuid = getParam(req, 'team_uuid')
  const b = (req.body || {}) as any
  const items: Array<{ issue_uuid: string; status_name: string; is_done?: boolean }> = b.items || []

  // 读取当前实体
  const allLinked = await qAll(linkedIssue,
    (v: any) => v.review_uuid === rid && v.link_type === 'remediation')

  for (const item of items) {
    const linked = allLinked.find((l: any) => l.issue_uuid === item.issue_uuid)
    if (!linked) continue

    // 前端传 is_done 优先（因为后端 OPFetch 查 category 也不可达）
    let isDone = false
    if (typeof item.is_done === 'boolean') {
      isDone = item.is_done
    } else {
      // 兜底：关键词匹配
      const doneKeywords = ['完成', '关闭', 'done', 'complete', 'closed', 'resolved']
      isDone = doneKeywords.some(k => (item.status_name || '').toLowerCase().includes(k.toLowerCase()))
    }

    // ★ 存原始状态名，不要替换为 'done'（v1.23.4-v1.23.7 修复的根因）
    const newStatus = item.status_name || ''
    if (linked.issue_status !== newStatus) {
      // 剥离 _key（EntityDataValueAttrNotFound 陷阱）
      const { _key, ...rest } = linked
      await linkedIssue.set(linked._key, { ...rest, issue_status: newStatus })
    }
  }

  // 返回更新后的数据
  const updated = await qAll(linkedIssue, /* same filter */)
  return { body: { ok: true, items: updated, all_done: /* ... */ } }
}
```

### 2. 前端浏览器 fetch + 调 sync API

```typescript
async function syncRemediationFromBrowser(): Promise<boolean> {
  const remediationIssues = (data.remediation_issues || data.linked_issues || [])
    .filter((iss: any) => iss.link_type === 'remediation')
  if (remediationIssues.length === 0) return false
  const tuid = getTeamUUID()
  if (!tuid) return false

  const uuids = remediationIssues.map((iss: any) => iss.issue_uuid).filter(Boolean)
  if (uuids.length === 0) return false

  // ★ GraphQL 批量查询（tasks/{uuid} 返回 404，HAR 验证 items/graphql 可用）
  const syncItems: any[] = []
  try {
    const gqlRes = await fetch(`/project/api/project/team/${tuid}/items/graphql`, {
      method: 'POST', credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: `query findTasks($filter: TasksFilter) { tasks(filter: $filter) { uuid status { uuid name category } } }`,
        variables: { filter: { uuid_in: uuids } },
      }),
    })
    if (gqlRes.ok) {
      const gqlData = await gqlRes.json()
      const tasks = gqlData?.data?.tasks || []
      for (const task of tasks) {
        const statusName = task?.status?.name || ''
        const statusId = task?.status?.uuid || ''
        const category = task?.status?.category
        // category: "done"/"closed" (string) 或 2 (number)
        const isDone = typeof category === 'string'
          ? category === 'done' || category === 'closed'
          : typeof category === 'number' ? category === 2 : undefined
        if (statusName) syncItems.push({ issue_uuid: task.uuid, status_name: statusName, status_id: statusId, is_done: isDone })
      }
    }
  } catch {}

  if (syncItems.length === 0) return false
  await api.syncRemediationStatus(rv.review_uuid, syncItems)
  return true
}
```

### 3. 触发时机

**★ 评审单加载时自动同步（最重要）** — `useEffect(() => {...}, [rv.review_uuid])`。用户进入评审单后直接看决议区域，不会主动点"工作项"tab。如果不自动同步，实体里的 `issue_status` 就是初始空值或过时值。

| 时机 | 实现 | 版本 |
|------|------|------|
| **评审单加载时** | `useEffect` 监听 `rv.review_uuid`，有整改项则自动同步 + `onRefresh()` | v1.23.7 |
| 进入相关 tab 时 | tab onClick 调 `syncFromBrowser().then(...)` | — |
| 手动刷新按钮 | 同上，加 loading 状态 | — |
| 生成快照/决议前 | `handlePublishResolution` 中先 `await syncRemediationFromBrowser()` 再调 publish API | — |
| 关联/创建整改项后 | `linkIssue` 成功回调中调 `syncFromBrowser().then(() => onRefresh())` | v1.23.6 |
| `checkStatusIsDone` 不可达时 | 前端传 `is_done` 布尔值（从 `status.category` 判断），后端不再用 OPFetch + GraphQL | — |

**auto-sync useEffect 模式**（两个前端模块都要加）：
```typescript
// ReviewDetail 组件内
useEffect(() => {
  const remediationIssues = (data.remediation_issues || data.linked_issues || [])
    .filter((iss: any) => iss.link_type === 'remediation')
  if (remediationIssues.length > 0) {
    syncRemediationFromBrowser().then((synced) => { if (synced) onRefresh() }).catch(() => {})
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
}, [rv.review_uuid])
```

## 后端 checkStatusIsDone 的 OPFetch 依赖

`checkStatusIsDone` 内部用 `OPFetch` 调 GraphQL 查 status category，同样不可达。解决方案：

- **前端传 `is_done`**：前端从 `tasks/{uuid}` 响应中提取 `status.category`（2=已完成），作为布尔值传给后端
- **后端兜底**：当 `is_done` 未传时，用关键词匹配（`完成`、`关闭`、`done` 等）
- **不再依赖 GraphQL**：`checkStatusIsDone` 中的 OPFetch + GraphQL 路径在 demo688 环境完全失效

## 与事件 handler 的关系

原有的 `onIssueStatusChanged` 事件 handler 也依赖 `OPFetch` 做 `checkStatusIsDone`，同样失效。此模式下：
- 事件 handler 仍注册（如果未来 OPFix 修复，可恢复被动同步）
- 但**主要同步路径**改为前端主动 fetch + sync API
- 后端 sync API 中可额外触发通知（如全部完成通知决议人），替代事件 handler 的通知功能

## 通用规则

当插件后端需要任何 ONES 实时数据（工作项状态、用户信息、项目信息等），且 `OPFetch` 不可达时：
1. **前端浏览器 fetch 查询** → 获取实时数据
2. **后端 sync API 接收** → 写入实体存储
3. **后端读取实体存储** → 不再直接调 ONES API

这比修复 `OPFetch` 更可靠——`OPFetch` 不可达是平台沙箱限制，不是代码 bug。
