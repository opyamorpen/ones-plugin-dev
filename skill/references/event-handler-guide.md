# ONES 事件 Handler 开发指南

## 事件类型验证

### 查 SDK EventData 映射

`plugin.yaml` 中 `events[].eventType` 必须精确匹配 SDK `EventData` 映射的 key。

```bash
grep -A60 "interface EventData" \
  node_modules/@ones-op/rc-kilo/dist/types/packages/node-types/index.d.ts
```

### 常见事件类型名错误

| ❌ 错误 | ✅ 正确 | 说明 |
|---------|---------|------|
| `ones:project:issue:status-changed` | `ones:project:issue-status:changed` | 冒号在 issue 和 status 之间 |
| `ones:project:sprint:stage-changed` | `ones:project:sprint-stage:changed` | 冒号在 sprint 和 stage 之间 |
| `ones:project:ppm:milestone:*` | （不存在） | SDK 无里程碑事件 |

### 完整可用事件列表（截至 SDK v1.70.x）

```
ones:project:issue:created
ones:project:issue:updated
ones:project:issue-status:changed
ones:project:issue:deleted
ones:project:project:created
ones:project:project:updated
ones:project:project-member:added
ones:project:project-member:deleted
ones:project:project-role:added
ones:project:project-role:deleted
ones:project:project-field:added
ones:project:project-field:removed
ones:project:sprint:created
ones:project:sprint:deleted
ones:project:sprint:updated
ones:project:sprint-stage:changed
ones:project:sprint-stage:created
ones:project:sprint-stage:updated
ones:project:sprint-stage:deleted
ones:project:sprint:sprint-stage:updated
ones:project:sprint-field:created
ones:project:sprint-field:deleted
ones:project:sprint-field:updated
ones:project:csv-import-issues-job:done
ones:setting:issue-field:created
ones:setting:issue-field:updated
ones:setting:issue-field:deleted
ones:setting:issue-layout:updated
ones:setting:project-field:created
ones:setting:project-field:updated
ones:setting:project-field:deleted
ones:wiki:page:changed
```

CLI 交互式 `op packup` 只显示 25 个事件，但源码中有更多。用 `grep -roh "ones:project:[a-z:-]*" node_modules/@ones-op/rc-kilo/dist/ | sort -u` 查全部。

## Event 结构

```typescript
interface Event<T extends keyof EventData> {
  eventID: string
  eventType: T
  timestamp: number
  eventContext: {
    triggerUserID: string   // ← 操作者 UUID
    teamID: string          // ← 团队 UUID
    organizationID: string  // ← 组织 UUID
  }
  eventData: EventData[T]   // ← 类型化 payload
  eventSubscriber: { subscriberID: string; clientID: string }
}
```

### ⚠️ eventContext 只有 3 个字段

`eventContext` **没有** `projectUUID`/`teamUUID`/`userUUID`。只有：
- `triggerUserID` — 操作者
- `teamID` — 团队
- `organizationID` — 组织

### ⚠️⚠️ 事件数据在 payload.body 中（非 payload 直接属性）

ONES 事件 handler 参数类型是 `PluginRequest<Event<T>>`。事件数据在 **`payload.body`** 中，不是直接在 `payload` 上。`payload.eventContext` / `payload.eventData` / `payload.eventID` 全部返回 `undefined`。

CLI 模板签名（权威）：
```typescript
export const handler = async (request: PluginRequest<Event<"ones:project:issue:created">>): Promise<PluginResponse> => {
  console.log(request.body) // ← 事件数据在这里
}
```

**正确解析**（兼容 payload.body 和直接 payload 两种格式）：
```typescript
function parseEvent(payload: any) {
  const evt = payload?.body?.eventID ? payload.body : (payload?.eventID ? payload : {})
  const ctx = evt?.eventContext || {}
  return {
    eventID: evt?.eventID || '',
    teamUUID: ctx?.teamID || '',
    userUUID: ctx?.triggerUserID || '',
    timestamp: evt?.timestamp || Date.now(),
    data: evt?.eventData || {},
  }
}
```

## 各事件 payload 字段映射（SDK 类型定义）

### Issue 事件

**IssueCreated**: `{ issueID, statusID, scopeID, basicInfoChanges?, properties, relations }`
- `scopeID` 是 projectUUID（部分版本）
- 无 `issueTitle` 字段

**IssueUpdated**: `{ issueID, basicInfoChanges?, properties, relations }`
- `properties` 的值有 `oldValue`/`newValue`（不是 `from`/`to`）
- `oldValue/newValue` 有 `stringValue`/`numberValue`/`entityValue?.name`

**IssueStatusChanged**: `{ issueID, trigger, oldStatus: {id,name}, newStatus: {id,name} }`
- 无 `fromStatusName`/`toStatusName`（用 `oldStatus.name`/`newStatus.name`）

**IssueDeleted**: `{ issueID, orgID, teamID, name, userID }`
- `name` 是工作项标题
- `userID` 是操作者（eventContext 可能没有 triggerUserID）

### Project 事件

**ProjectCreated**: `{ projectID, name, trigger, triggerID, relationMappingFileURL? }`
- `name` 是项目名（不是 `projectName`）
- `triggerID` 是操作者 UUID

**ProjectUpdated**: `{ projectID, updateField: [{fieldID, fieldType, from, to}] }`
- `updateField` 是数组（不是 `changes` 对象）

### Member 事件

**ProjectMemberAdded/Deleted**: `{ projectID, roleID, members: [{memberID}] }`
- `members` 是数组，每个元素有 `memberID`
- 无 `memberUUID`/`userID`

### Role 事件

**ProjectRoleAdded/Deleted**: `{ projectID, roles: [{roleID}] }`
- `roles` 是数组
- 无 `roleName`/`roleUUID`

### Sprint 事件

**SprintCreated**: `{ id, projectID, trigger, basicInfoChanges?: {title?: {oldValue,newValue}} }`
- 标题从 `basicInfoChanges.title.newValue` 取
- 无 `sprintName`/`sprintID`/`sprintUUID`

**SprintDeleted**: `{ id, projectID }`
- 无 `sprintName`

**SprintUpdated**: `{ id, projectID, basicInfoChanges?, properties? }`

**SprintStageChanged**: `{ sprintID, projectID, fromStage: {id,category,...}, toStage: {id,category,...} }`
- 阶段名从 `fromStage.category`/`toStage.category` 取

## issue 事件反查 projectUUID

issue 事件的 `eventData` 不含 projectID（IssueCreated 的 `scopeID` 不可靠）。需要 OPFetch 反查：

```typescript
async function resolveProjectFromIssue(teamUUID: string, issueID: string): Promise<string> {
  if (!issueID || !teamUUID) return ''
  try {
    const resp: any = await OPFetch(
      `/project/api/project/team/${teamUUID}/issues/${issueID}`,
      { method: 'GET', teamUUID }
    )
    return resp?.project || resp?.projectUUID || resp?.data?.project || ''
  } catch { return '' }
}
```

### OPFetch 调用格式

正确签名：`OPFetch(url: string, options: { method?, teamUUID?, headers?, ... })`

```typescript
// ✅ 正确
const resp = await OPFetch('/project/api/project/team/xxx/issues/yyy', { method: 'GET', teamUUID })

// ❌ 错误 — OPFetch 不接受 {url, method} 对象
const resp = await OPFetch({ url: '/path', method: 'GET' })
```

`teamUUID` 选项让 OPFetch 自动注入团队上下文鉴权。

## ⚠️⚠️ 事件 handler 必须返回 PluginResponse

ONES 框架要求事件 handler 返回 `Promise<PluginResponse>`。**不 return 的 handler 可能不被框架调用**——表现为事件触发但 handler 完全不执行（日志无记录、entity storage 无写入）。

```typescript
// ❌ 错误 — 没有 return，handler 不被调用
export async function onIssueCreated(payload: any) {
  await writeLog({ ... })
}

// ✅ 正确 — 必须返回 { body: {} }
export async function onIssueCreated(payload: any) {
  await writeLog({ ... })
  return { body: {} }
}
```

CLI 模板签名明确标注了返回类型：
```typescript
export const handler = async (request: PluginRequest<Event<T>>): Promise<PluginResponse> => {
  console.log(request.body)
  return { body: {} }  // ← 必须返回
}
```

**排查方法**：如果事件触发后 entity storage 完全无数据（debug 端点返回 total: 0），但手动测试写入端点能成功，首先检查 handler 是否有 return 语句。

## ⚠️⚠️ Node.js 16 无全局 URLSearchParams

`plugin.yaml` 中 `language_version: 16.13.0` 对应 Node.js 16 运行时。**`URLSearchParams` 在 Node.js 16 中不是全局对象**，直接使用 `new URLSearchParams()` 会抛 `URLSearchParams is not defined`。

```typescript
// ❌ Node.js 16 中报错
const params = new URLSearchParams(request.url?.split('?')[1] || '')
const page = params.get('page')

// ✅ 手动解析 query string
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
const params = parseQuery(request.url || '')
const page = params.page  // 直接用属性访问，不用 .get()
```

**症状**：external API handler 返回 200 但带 error 字段：`{"error":"URLSearchParams is not defined"}`。被 try-catch 捕获后返回空结果，不报 500。

## ⚠️ parseEvent 须兼容 JSON string / Uint8Array body

`payload.body` 可能是对象、JSON 字符串、或 Uint8Array（取决于 ONES 版本和序列化方式）。简单检查 `payload.body.eventID` 在 body 是字符串时会失败：

```typescript
function parseEvent(payload: any) {
  let evt: any = null
  if (payload?.body) {
    if (typeof payload.body === 'string') {
      try { evt = JSON.parse(payload.body) } catch { evt = null }
    } else if (payload.body instanceof Uint8Array) {
      try { evt = JSON.parse(Buffer.from(payload.body).toString()) } catch { evt = null }
    } else {
      evt = payload.body
    }
  }
  if (!evt?.eventID && payload?.eventID) evt = payload  // 兜底
  const ctx = evt?.eventContext || {}
  return {
    eventID: evt?.eventID || '',
    teamUUID: ctx?.teamID || '',
    userUUID: ctx?.triggerUserID || '',
    timestamp: evt?.timestamp || Date.now(),
    data: evt?.eventData || {},
  }
}
```

## ⚠️ Project UUID 短标识 vs 完整 UUID

前端从 URL hash 提取的是**项目短标识**（如 `RFV`，3 字符），事件 handler 存储时用的是**完整 UUID**（如 `FjgzgkEG6WBntbZ9`，16 字符）。查询时 `d.project_uuid === 'RFV'` 永远匹配不到 `FjgzgkEG6WBntbZ9`。

**修复**：external API handler 中先调 ONES exchange API 转换短标识为完整 UUID：

```typescript
async function resolveProjectUUID(teamUUID: string, projectKey: string): Promise<string> {
  if (!projectKey) return ''
  if (projectKey.length >= 16) return projectKey  // 已是完整 UUID
  if (!teamUUID) return projectKey
  try {
    const resp: any = await OPFetch(
      `/project/api/ones-project/team/${teamUUID}/projects/exchange/${projectKey}`,
      { method: 'GET', teamUUID }
    )
    return resp?.uuid || resp?.id || resp?.project_uuid || resp?.data?.uuid || projectKey
  } catch { return projectKey }
}
```

同时从 URL 同时提取 teamUUID 和 projectUUID：
```typescript
function extractFromUrl(req: PluginRequest): { projectUUID: string; teamUUID: string } {
  const url = (req.url || '').split('?')[0]
  const pm = url.match(/\/op-log\/([A-Za-z0-9]+)/)
  const tm = url.match(/\/team\/([A-Za-z0-9]+)/)
  return { projectUUID: pm ? pm[1] : '', teamUUID: tm ? tm[1] : '' }
}
```

## ⚠️ External API 返回格式 — 不要多包 data 层

ONES external API 会自动把 `{body: X}` 包装成 `{data: X}` 返回给前端。如果 handler 返回 `{body: {data: {...}}}`，前端拿到 `{data: {data: {...}}}` — 双重 data 包装。

```typescript
// ❌ 多余的 data 层 — 前端拿到 {data: {data: {items, total}}}
return { body: { data: { items, total, page } } }

// ✅ 直接放业务数据 — 前端拿到 {data: {items, total, page}}
return { body: { items, total, page, page_size: pageSize } }
```

前端解析用 `json.body || json.data || json` 兼容两种格式。

## ⚠️ extractProjectUUID 正则须先剥离 query string

external API 的 `req.url` 可能含 query string（如 `/op-log/RFV?page=1`）。正则 `\/op-log\/([A-Za-z0-9]+)` 不会匹配 `?`（不在字符集中），但最好先 `split('?')[0]` 剥离，防止边界问题：

```typescript
const url = (req.url || '').split('?')[0]
const m = url.match(/\/op-log\/([A-Za-z0-9]+)/)
```

## 诊断端点模式

当事件不记录时，加两个诊断端点快速定位问题：

1. **debug 端点** — 返回所有存储数据（无过滤），看 distribution 和 samples
2. **test-write 端点** — 手动写入一条测试日志，验证 entity storage 是否工作

```yaml
# plugin.yaml
  - type: external
    methods: [GET]
    url: /team/:teamUUID/op-log-debug
    function: debugOpLogs
  - type: external
    methods: [GET]
    url: /team/:teamUUID/op-log-test
    function: testWriteOpLog
```

前端控制台调用：
```javascript
// 测试写入
fetch('/project/api/project/team/Mz3VDjhU/op-log-test', {
  headers: { 'Ones-Plugin-Id': '853h6opy' }
}).then(r => r.json()).then(console.log)

// 查看存储状态
fetch('/project/api/project/team/Mz3VDjhU/op-log-debug', {
  headers: { 'Ones-Plugin-Id': '853h6opy' }
}).then(r => r.json()).then(console.log)
```

**排查逻辑**：
- test-write 失败 → entity storage 配置问题
- test-write 成功但 debug 无事件数据 → 事件 handler 未被调用（检查 return 语句）
- debug 有数据但列表查不到 → projectUUID 不匹配（检查 exchange）

## 标准 handler 模板

```typescript
export async function onIssueCreated(payload: any) {
  const evt = parseEvent(payload)
  const data = evt.data
  const eventId = evt.eventID
  const userName = await resolveUserName(evt.teamUUID, evt.userUUID)
  const projectUUID = data.scopeID || await resolveProjectFromIssue(evt.teamUUID, data.issueID)
  await writeLog({
    eventId, teamUUID: evt.teamUUID, projectUUID,
    eventType: 'ones:project:issue:created',
    operatorUUID: evt.userUUID, operatorName: userName,
    operationCategory: '工作项', operationType: '创建',
    targetId: data.issueID || '', targetName: data.issueID || '',
    description: `创建工作项 ${data.issueID || ''}`,
    timestamp: evt.timestamp,
  })
  return { body: {} }  // ← 必须返回！
}
```

要点：
- **事件数据在 `payload.body` 中** — 用 `parseEvent(payload)` 统一提取，不要直接访问 `payload.eventData`
- **必须 `return { body: {} }`** — 不 return 的 handler 不被 ONES 框架调用
- `evt.timestamp` 优先于 `Date.now()`（事件发生时间 vs handler 执行时间）
- `data` 可能 undefined，`parseEvent` 内部已用 `|| {}` 兜底
- `eventId` 用 `evt.eventID` 做幂等
- `userName` 需 OPFetch 查 `/project/api/project/team/${team}/members` 解析

## plugin.yaml events 声明

```yaml
events:
  - eventType: ones:project:issue:created
    function: onIssueCreated
  - eventType: ones:project:issue:updated
    function: onIssueUpdated
```

`function` 名对应 `backend/src/index.ts` 中的 `export async function` 名。

## packup 验证

`npx op packup` 的 "Check event" 步骤会验证 eventType 是否合法。如果事件类型名写错，packup 在此步骤失败。但如果事件类型是 SDK 支持的但 CLI 交互式列表未显示（如 `project-field:added`），packup 仍可通过。

## 事件 handler 调试排查清单

当事件触发但日志没记录时，按此顺序排查：

1. **handler 没有 return** — 事件 handler 必须返回 `{ body: {} }`，不 return 的 handler 可能不被框架调用。这是最常见的"事件不记录"根因。
2. **payload.body 提取** — 事件数据在 `payload.body` 中，不是 `payload` 直接属性。用 `parseEvent(payload)` 统一提取。body 可能是 JSON string 或 Uint8Array，parseEvent 须兼容。
3. **URLSearchParams is not defined** — Node.js 16 运行时中 URLSearchParams 不是全局对象。external API handler 中不能用 `new URLSearchParams()`，必须手动解析 query string。
4. **teamUUID 为空** — `eventContext.teamID` 是唯一来源，如果 parseEvent 没从 body 取，teamUUID 为空 → OPFetch 鉴权失败 → userName 为空 → 日志可能写入但数据不完整。
5. **OPFetch 签名错误** — `OPFetch({url, method})` 静默失败（不抛异常但返回 undefined）。正确：`OPFetch(url, {method, teamUUID})`。
6. **eventId 为空** — 幂等检查 `qAll(filter: d.event_id === '')` 可能匹配到空 eventId 的旧记录，导致新事件被跳过。
7. **projectUUID 不匹配** — 前端传短标识（如 RFV），事件存储用完整 UUID（如 FjgzgkEG6WBntbZ9）。external API handler 中必须先 exchange 短标识为完整 UUID。
8. **返回格式双重 data** — `{body: {data: {...}}}` 被 ONES 包装成 `{data: {data: {...}}}`。直接用 `{body: {items, ...}}` 不加 data 层。
9. **加 Logger 诊断** — 在 parseEvent 中打印 eventID/teamID/triggerUserID/bodyType，在 writeLog 中打印写入结果。
10. **加诊断端点** — debug 端点看存储状态，test-write 端点验证 entity storage 是否工作。
