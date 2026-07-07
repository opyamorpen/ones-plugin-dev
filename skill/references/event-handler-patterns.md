# ONES 1.0 事件 Handler 实现模式

## 事件 Payload 结构

每个事件 payload 包含以下字段：

```typescript
interface EventPayload {
  eventID: string          // 事件唯一标识（用于幂等）
  eventType: string        // 事件类型
  timestamp: number        // 事件时间戳
  eventContext: {          // 事件上下文
    teamUUID: string
    projectUUID: string
    userUUID: string       // 操作人
  }
  eventSubscriber: any
  eventData: any           // 事件数据（因事件类型而异）
}
```

## 事件注册（plugin.yaml）

```yaml
events:
  - eventType: ones:project:issue:created
    function: onIssueCreated
  - eventType: ones:project:issue:updated
    function: onIssueUpdated
```

## 通用 Handler 模式

```typescript
import { Logger } from '@ones-op/node-logger'
import { storage } from '@ones-op/sdk/node'
import { OPFetch } from '@ones-op/fetch'

const opLog = storage.entity('op_log')

// 解析事件上下文
function parseEventContext(eventContext: any) {
  return {
    teamUUID: eventContext?.teamUUID || eventContext?.team_uuid || '',
    projectUUID: eventContext?.projectUUID || eventContext?.project_uuid || eventContext?.projectID || '',
    userUUID: eventContext?.userUUID || eventContext?.user_uuid || eventContext?.userID || '',
  }
}

// 幂等写入
async function writeLog(params: { eventId, teamUUID, projectUUID, ... }) {
  // 幂等检查：用 qAll + filter 而非 .where()（某些版本不支持）
  const existing = await qAll(opLog, (d: any) => d.event_id === params.eventId)
  if (existing.length > 0) { Logger.info(`重复事件跳过: ${params.eventId}`); return }
  // 写入...
}

// 通过 OPFetch 解析用户姓名
async function resolveUserName(teamUUID: string, userUUID: string): Promise<string> {
  if (!userUUID) return '系统'
  try {
    const resp = await OPFetch({
      url: `/project/api/project/team/${teamUUID}/members?limit=200`,
      method: 'GET',
    })
    const members = (resp as any)?.members || (resp as any)?.data || []
    const found = members.find((m: any) => m.uuid === userUUID)
    return found?.name || found?.email || userUUID.substring(0, 8)
  } catch { return userUUID.substring(0, 8) }
}

// Handler 实现
export async function onIssueCreated(payload: any) {
  const ctx = parseEventContext(payload?.eventContext)
  const data = payload?.eventData || {}
  const eventId = payload?.eventID || ''
  const userName = await resolveUserName(ctx.teamUUID, ctx.userUUID)
  await writeLog({
    eventId, teamUUID: ctx.teamUUID, projectUUID: ctx.projectUUID,
    eventType: 'ones:project:issue:created',
    operatorUUID: ctx.userUUID, operatorName: userName,
    operationCategory: '工作项', operationType: '创建',
    targetId: data.issueID || '', targetName: data.issueTitle || '',
    description: `创建工作项 ${data.issueTitle || data.issueID || ''}`,
    timestamp: Date.now(),
  })
}
```

## 关键规则

1. **幂等处理**：用 `eventID` 做去重，重复事件不重复写入
2. **异步不阻断**：事件 handler 中的异常不影响 ONES 原有业务操作
3. **用户名解析**：后端无法自动获取操作人姓名，需通过 OPFetch 查 members API
4. **eventContext 字段名兼容**：不同事件类型的字段名可能不同（camelCase/snake_case/ID 后缀），需多重 fallback

## 可用事件清单（截至 ONES v3.14）

### 工作项
- `ones:project:issue:created` — 创建工作项
- `ones:project:issue:updated` — 更新工作项（含 basicInfoChanges: creator/assignee/createTime, properties, relations）
- `ones:project:issue:status-changed` — 变更工作项状态

### 项目成员
- `ones:project:project-member:added` — 新增项目成员
- `ones:project:project-member:deleted` — 删除项目成员

### 项目角色
- `ones:project:project-role:added` — 新增项目角色
- `ones:project:project-role:deleted` — 删除项目角色

### 项目信息
- `ones:project:project:created` — 创建项目
- `ones:project:project:updated` — 更新项目

### 里程碑（PPM）
- `ones:project:ppm:milestone:created` — 创建里程碑
- `ones:project:ppm:milestone:updated` — 更新里程碑
- `ones:project:ppm:milestone:deleted` — 删除里程碑

### 迭代
- `ones:project:sprint:created` — 创建迭代
- `ones:project:sprint:deleted` — 删除迭代
- `ones:project:sprint:updated` — 更新迭代
- `ones:project:sprint:stage-changed` — 变更迭代阶段

### 平台未暴露的事件类型

以下操作 ONES 开放平台**未提供事件**，插件无法捕获：
- 快照（新增/更新/删除）
- 前后置依赖关系（新增/更新/删除）
- 交付物（新增/更新/删除）
- 登记工时（新增/修改/删除）
- 剩余工时（修改/新增/删除）
- 工作项类型变更、版本发布

## 从 URL 提取参数（external API handler）

external API handler 的 `req` 对象不暴露 `params`/`query`/`path`，需从 `req.url` 手动解析：

```typescript
function extractProjectUUID(req: PluginRequest): string {
  try {
    const url: string = req.url || ''
    const m = url.match(/\/op-log\/([A-Za-z0-9]+)/)
    return m ? m[1] : ''
  } catch { return '' }
}

// query 参数解析
const params = new URLSearchParams(request.url?.split('?')[1] || '')
const page = parseInt(params.get('page') || '1')
```

注意：`req.url` 包含完整 URL（含 query string），需先 `split('?')[0]` 剥离 query 再做路径匹配。
