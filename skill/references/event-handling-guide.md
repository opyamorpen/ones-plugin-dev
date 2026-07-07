# ONES 1.0 事件处理指南

基于项目操作日志插件 v1.0.0→v1.0.1 实战经验整理。

## 验证事件类型是否存在

SDK 事件类型定义在：
```
node_modules/@ones-op/rc-kilo/dist/types/packages/node-types/index.d.ts
```
查 `interface EventData` 映射表，列出了所有合法事件类型名。

## 事件类型名陷阱

packup 的 `Check event` 步骤**只验证 handler 函数存在，不验证事件类型是否真实存在**。以下错误不会在打包时报错，只在运行时静默不触发：

| 错误写法 | 正确写法 | 说明 |
|----------|----------|------|
| `ones:project:issue:status-changed` | `ones:project:issue-status:changed` | 连字符，不是冒号分隔 |
| `ones:project:sprint:stage-changed` | `ones:project:sprint-stage:changed` | 同上 |
| `ones:project:ppm:milestone:*` | （不存在） | SDK 无里程碑事件 |

## eventContext 结构

SDK `Event<T>` 的 `eventContext` 只有 3 个字段：

```typescript
eventContext: {
  triggerUserID: string   // 操作者用户 ID
  teamID: string          // 团队 ID
  organizationID: string  // 组织 ID
}
```

**没有** `projectUUID`、`teamUUID`、`userUUID` 字段。需要 projectUUID 时从 `eventData` 中取（大部分事件有 `projectID`），issue 事件无 `projectID` 需调 API 反查。

## 事件 payload 字段映射表

每个事件的 `eventData` 字段名与直觉不同，必须查对应 `.d.ts` 类型定义。以下是实战中确认的字段映射：

### 工作项事件

| 事件类型 | payload 关键字段 |
|----------|-----------------|
| `issue:created` | `issueID`, `statusID`, `scopeID`(=projectID), `basicInfoChanges`, `properties`, `relations` |
| `issue:updated` | `issueID`, `basicInfoChanges.{creator,assignee}`, `properties[key].{oldValue,newValue}` |
| `issue-status:changed` | `issueID`, `oldStatus.{id,name}`, `newStatus.{id,name}` |
| `issue:deleted` | `issueID`, `name`, `userID`, `teamID`, `orgID` |

**注意**：issue 事件**没有** `issueTitle`/`issueName` 字段，只有 `issueID`。`scopeID` 在 created 事件中可用作 projectID。

### 项目成员事件

| 事件类型 | payload 关键字段 |
|----------|-----------------|
| `project-member:added` | `projectID`, `roleID`, `members[].memberID`（数组） |
| `project-member:deleted` | `projectID`, `roleID`, `members[].memberID`（数组） |

**注意**：没有 `memberUUID` 单字段，是 `members` 数组，每个元素有 `memberID`。

### 项目角色事件

| 事件类型 | payload 关键字段 |
|----------|-----------------|
| `project-role:added` | `projectID`, `roles[].roleID`（数组） |
| `project-role:deleted` | `projectID`, `roles[].roleID`（数组） |

**注意**：没有 `roleName`，只有 `roleID`。

### 项目信息事件

| 事件类型 | payload 关键字段 |
|----------|-----------------|
| `project:created` | `projectID`, `name`, `trigger`, `triggerID` |
| `project:updated` | `projectID`, `updateField[].{fieldID,fieldType,from,to}` |

**注意**：`project:created` 用 `name` 不是 `projectName`；操作者是 `triggerID` 不是 eventContext.triggerUserID（虽然通常一样）。`project:updated` 的变更列表是 `updateField` 数组，不是 `changes` 对象。

### 迭代事件

| 事件类型 | payload 关键字段 |
|----------|-----------------|
| `sprint:created` | `id`, `projectID`, `basicInfoChanges.title.newValue` |
| `sprint:deleted` | `id`, `projectID` |
| `sprint:updated` | `id`, `projectID`, `basicInfoChanges.title.newValue` |
| `sprint-stage:changed` | `sprintID`, `projectID`, `fromStage.{id,category}`, `toStage.{id,category}` |

**注意**：sprint 事件用 `id` 不是 `sprintID`（除了 sprint-stage:changed 用 `sprintID`）。迭代名称从 `basicInfoChanges.title.newValue` 取，没有直接的 `sprintName` 字段。

## issue 事件反查 projectUUID

issue 事件的 `eventData` 不含 `projectID`（除了 `issue:created` 有 `scopeID`）。需要通过 API 反查：

```typescript
async function resolveProjectFromIssue(teamUUID: string, issueID: string): Promise<string> {
  if (!issueID) return ''
  try {
    const resp = await OPFetch({
      url: `/project/api/project/team/${teamUUID}/issues/${issueID}`,
      method: 'GET',
    })
    return (resp as any)?.project || (resp as any)?.projectUUID || (resp as any)?.data?.project || ''
  } catch {
    return ''
  }
}
```

## 工作项状态类型（category）判断

`issue-status:changed` 事件的 `newStatus` 只有 `{ id, name }`，**没有 category 字段**。

ONES 工作项状态有 `category` 概念：`0`=未开始、`1`=进行中、`2`=已完成。不同项目可配置不同状态名（"已完成"/"已关闭"/"Done"/"已交付"），但归属同一 category。

**判断状态是否属于"已完成类型"的推荐方式**（双重兜底）：

```typescript
async function checkStatusIsDone(teamUUID: string, statusID: string, statusName: string): Promise<boolean> {
  // 方式一：GraphQL 反查 category
  try {
    const res = await OPFetch(
      `/project/api/project/team/${teamUUID}/items/graphql?t=statusCategory`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        data: { query: `{ issueStatus(uuid: "${statusID}") { uuid name category } }` },
      }
    ) as any
    const category = res?.data?.issueStatus?.category
    if (category !== undefined && category !== null) {
      return category === 2  // 2 = 已完成
    }
  } catch {}

  // 方式二：兜底 — 状态名关键词匹配
  const doneKeywords = ['完成', '关闭', '已关闭', 'done', 'complete', 'closed', '已交付', 'resolved']
  return doneKeywords.some(k => statusName.toLowerCase().includes(k.toLowerCase()))
}
```

⚠️ GraphQL `issueStatus(uuid:)` 查询的 schema 可能因 ONES 版本不同而路径不同。关键词匹配兜底不完美但在实际部署中可靠。如果 GraphQL 路径不可用，应优先使用关键词匹配而非反复尝试不同 GraphQL schema。

## 事件驱动业务逻辑模式

事件 handler 不仅能做日志记录，还可驱动插件业务流程。典型模式：

```
1. 收到事件 → 检查是否与插件实体相关（如 issueID 是否在 linkedIssue 中）
2. 如果相关 → 更新插件实体快照（如 issue_status 字段）
3. 检查业务条件（如所有关联项是否都已完成）
4. 条件满足 → 通知相关用户（不自动流转状态，留给人工确认）
```

**关键设计原则**：事件触发后只做"更新快照 + 通知"，**不自动改变业务状态**。因为"工作项状态=已完成"不等于"业务质量达标"——最终判断应由责任人人工确认。

**handler 中的 set() 限制**：事件 handler 同样受 ONES handler 持久化 2 次 set() 限制。如果需要更新多条实体记录：
- 优先用 `e.batchSet([{ key, value }])` 批量写入（一次操作）
- 如果 batchSet 不可用，检查是否真的需要更新多条——通常同一 issueID 只有一条关联记录
- 实在需要多次写入时，考虑只更新最关键的一条，其余留给下次事件或 API 调用

## handler 函数签名与 payload.body 提取

⚠️ **事件数据在 `payload.body` 中，不是 `payload` 直接属性**。ONES 事件 handler 参数类型是 `PluginRequest<Event<T>>`，`payload.eventContext` / `payload.eventData` / `payload.eventID` 全部返回 `undefined`。

```typescript
// ✅ 正确 — 从 payload.body 提取事件数据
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

export async function onIssueCreated(payload: any) {
  const evt = parseEvent(payload)
  const data = evt.data          // ← 从 evt.data 取，不是 payload.eventData
  const eventId = evt.eventID    // ← 从 evt.eventID 取
  // ...
}

// ❌ 错误 — payload.eventContext/eventData 是 undefined
export async function onIssueCreated(payload: any) {
  const ctx = payload?.eventContext    // undefined!
  const data = payload?.eventData      // undefined!
}
```

详见 `references/event-handler-guide.md` 获取完整字段映射和标准模板。

## plugin.yaml 事件注册

```yaml
events:
  - eventType: ones:project:issue:created
    function: onIssueCreated
  - eventType: ones:project:issue-status:changed   # 注意连字符
    function: onIssueStatusChanged
```

handler 函数必须从 `backend/src/index.ts` 导出（`export async function`）。

## 幂等写入模式

事件可能重复投递，写入前用 `eventID` 做幂等检查：

```typescript
async function writeLog(params: { eventId: string, ... }) {
  // 幂等：检查 event_id 是否已存在
  const existing = await qAll(opLog, (d: any) => d.event_id === params.eventId)
  if (existing.length > 0) return  // 跳过重复事件

  const key = `${params.projectUUID}_${params.timestamp}_${Math.random().toString(36).slice(2, 8)}`
  await opLog.set(key, { event_id: params.eventId, ... })
}
```

## 完整可用事件列表

从 `interface EventData` 映射表提取的全部合法事件类型：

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
ones:project:sprint:created
ones:project:sprint:deleted
ones:project:sprint:updated
ones:project:sprint-stage:changed
ones:project:sprint:sprint-stage:updated
ones:project:sprint-field:created
ones:project:sprint-field:deleted
ones:project:sprint-field:updated
ones:project:sprint-stage:created
ones:project:sprint-stage:deleted
ones:project:sprint-stage:updated
ones:setting:issue-field:created
ones:setting:issue-field:updated
ones:setting:issue-field:deleted
ones:setting:issue-layout:updated
ones:project:project-field:added
ones:project:project-field:removed
ones:setting:project-field:created
ones:setting:project-field:updated
ones:setting:project-field:deleted
ones:project:csv-import-issues-job:done
ones:wiki:page:changed
```

## 排查清单：事件不触发

1. 检查 `plugin.yaml` 中的 `eventType` 是否与 `EventData` 映射表精确匹配（连字符 vs 冒号）
2. 检查 handler 函数名与 `function:` 声明一致，且已 `export`
3. 检查 `eventContext` 字段用的是 `teamID`/`triggerUserID`（不是 `teamUUID`/`userUUID`）
4. 检查 `eventData` 字段名是否与 `.d.ts` 类型定义一致
5. 确认插件已安装并启用（mode:org 插件需在团队级启用）
