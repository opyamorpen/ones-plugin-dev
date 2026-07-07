# TaskEventHandler 能力 — 工作项属性拦截

## 概述

`TaskEventHandler` 是 ONES 1.0 的业务能力，能在工作项属性/状态变更**生效前**调用插件前置处理函数，插件可以拒绝、接受或修改变更。

官方文档：https://developer.ones.cn/zh-CN/docs/abilities/business/project/task-event-handler/

要求：ONES v3.7.54+

## plugin.yaml 注册

```yaml
abilities:
  - id: dcp-task-event-handler
    name: 整改工作项锁定
    version: 1.0.0          # ← 必须是 1.0.0，与 ability_version.json 匹配
    abilityType: TaskEventHandler
    function:
      taskPreActionFunc: taskPreAction      # 前置处理（变更前）
      taskActionDoneFunc: taskActionDone    # 后置处理（变更后）
    config:
      - fieldType: Input
        key: issueTypeScope
        show: true
        label: '工作项类型（留空=全部）'
        value: ''
      - fieldType: Input
        key: field
        show: true
        label: '工作项属性（留空=全部）'
        value: ''
```

**注意**：handler 函数必须在 `backend/src/` 下导出。可以用单独文件 `backend/src/task-event-handler.ts`，也可以在 `index.ts` 中导出。

### ⚠️⚠️⚠️ 单独文件必须从 index.ts re-export — 否则函数不会打包进 dist/index.js

`npx op packup` 以 `backend/src/index.ts` 为**唯一入口**打包。如果 `taskPreAction`/`taskActionDone` 定义在单独的 `task-event-handler.ts` 中，但 `index.ts` 没有 re-export 它们，这些函数**不会出现在 `dist/index.js` 中**。ONES 运行时找不到 handler 函数，**所有工作项变更（不只是锁定的）都会返回 500**。

**实际案例（v1.22.0 修复）**：插件安装后，所有工作项的属性修改（`tasks/update3`）和状态流转（`task/.../new_transit`）都返回 500。用户确认"插件停用后工作项就可以编辑了"。根因是 `task-event-handler.ts` 导出了函数但 `index.ts` 没有 re-export。

**修复**：在 `index.ts` 顶部添加 re-export：

```typescript
// backend/src/index.ts
// TaskEventHandler 函数必须在入口文件 re-export，否则 npx op packup 不会打包进 dist/index.js
export { taskPreAction, taskActionDone } from './task-event-handler'
```

**验证方法**（构建后检查）：

```bash
# 如果返回 0，说明函数没有被打包 — 必须修复
grep -c "taskPreAction\|taskActionDone" backend/dist/index.js
# 修复后应返回 >0（通常 5+，因为函数名在多处出现）
```

**通用规则**：ONES 1.0 插件的 `backend/src/` 下任何**被 plugin.yaml 引用的函数**（ability handler、event handler、API handler），如果定义在非 `index.ts` 的文件中，都必须从 `index.ts` re-export。否则 `npx op packup` 不会将其包含在打包产物中。

## ability config 配置项要点

### fieldType 支持的类型

`fieldType` 仅支持三种：`Input`（文本输入框）、`TextArea`（多行文本）、`Switch`（布尔开关）。**没有 Select/下拉选择器类型** — 如果需要从系统工作项类型/属性中选择，无法在 ability config 层实现，只能在插件自定义配置页（settings module）中做。

### issueTypeScope / field 的值用名称不是 UUID

官方文档明确：这两个配置项的值用工作项类型/属性的**名称**（如 `需求,缺陷`），多个以逗号分隔。不是 UUID。

### show: false 隐藏不需要的配置项

当插件的 `taskPreAction` 不依赖 `issueTypeScope`/`field` 的值（例如通过实体存储自行判断是否拦截），应设置 `show: false` 隐藏这两个配置项，避免用户在插件管理页看到无意义的输入框：

```yaml
config:
  - fieldType: Input
    key: issueTypeScope
    show: false          # ← 隐藏，不显示在插件管理页
    label: '工作项类型（留空=全部）'
    value: ''
  - fieldType: Input
    key: field
    show: false
    label: '工作项属性（留空=全部）'
    value: ''
```

留空值 + `show: false` = 平台不过滤事件（所有工作项变更都传给插件），用户也看不到配置项，插件内部自行判断拦截逻辑。

## 前置处理 taskPreAction

```typescript
export async function taskPreAction(request: any): Promise<any> {
  const body = request?.body as any
  const events = body?.task_events || []

  for (const evt of events) {
    const issueID = evt?.task_uuid
    // 检查这个工作项是否需要被拦截
    const items = await qAll(linkedIssue,
      (v: any) => v.issue_uuid === issueID && v.locked === 'locked')
    if (items.length > 0) {
      // 拒绝修改
      return {
        statusCode: 200,
        body: {
          code: 200,
          body: {
            is_follow: true,
            is_reject: true,
            reject_reason: '该工作项已被锁定，不可修改。',
            task_events: events,   // ← 必须返回原始 events
          },
        },
      }
    }
  }

  // 未锁定，正常放行
  return {
    statusCode: 200,
    body: {
      code: 200,
      body: {
        is_follow: false,
        is_reject: false,
        reject_reason: '',
        task_events: events,
      },
    },
  }
}
```

### 返回值策略

| 策略 | is_follow | is_reject | 说明 |
|------|-----------|-----------|------|
| 忽略 | false | - | 插件不处理，正常执行 |
| 拒绝 | true | true | 不执行此次变更 |
| 接受 | true | false | 接受变更，仅后置通知 |
| 修改 | true | false + task_events 修改 | 接受变更但修改内容 |

⚠️ **即使不修改，也必须返回原始 `task_events`**，否则变更可能失败。

⚠️ **出错时放行**：catch 中返回 `is_follow: false`，避免影响正常工作项操作。

## 后置处理 taskActionDone

```typescript
export async function taskActionDone(request: any): Promise<any> {
  // 变更生效后的后置处理（如发通知、更新缓存）
  return { statusCode: 200, body: { code: 200 } }
}
```

## TaskEvent 结构

```typescript
interface TaskEvent {
  task_uuid: string               // 工作项 UUID
  action: string                  // update | transit | change_issue_type | publish_version | add
  issue_type_scope_uuid: string   // 项目内工作项类型 UUID
  issue_type_scope_name: string
  task_fields: TaskEventField[]   // 变更属性列表
}

interface TaskEventField {
  field_uuid?: string
  field_type?: string
  field_name?: string             // 属性名称 key
  field_name_map?: { [lang: string]: string }  // 多语言名称
  field_value_type?: string       // 0=any, 1=int, 2=string, 3=[]string
  value?: any
}
```

## 拦截范围

### 已覆盖
- 工作项属性变化（标题、负责人、截止日期等）
- 脚本属性变化
- 状态变化（工作流流转）
- 标品前端操作 + 直接接口调用
- 批量修改、批量变更类型

### 未覆盖
- 评论（addComment）
- 上传/删除附件
- 计算属性（停留次数、间隔时间）
- 后置动作触发的变动
- 工时处理
- 非正常流程修改状态

## 性能考虑

TaskEventHandler 是**全局拦截**：配置了关注的工作项类型后，**所有项目**中该类型工作项的每次修改都会经过 `taskPreAction`。

**推荐做法**：
- `issueTypeScope` 和 `field` 留空（拦截所有），在函数内部用 `qAll(linkedIssue, locked='locked')` 快速过滤
- 非锁定项直接返回 `is_follow: false`，性能开销仅为一次实体查询
- 实体数据量不大（每个评审单最多几个关联工作项），实际影响可控

## 整改工作项锁定模式

### 场景
决议人确认整改完成后，关联的整改工作项需要被锁定，防止后续修改。

### 实现
1. `dcp_linked_issue` 实体加 `locked`/`locked_at`/`locked_by` 字段
2. `confirmRemediation` 函数中设置 `locked: 'locked'`
3. `taskPreAction` 检查 `locked === 'locked'` → 拒绝修改

### 关键设计
- 锁定的是工作项**属性和状态**，不是附件和评论
- 正式整改交付物应存在插件的评审材料实体中（插件完全控制），不依赖工作项附件
- 工作项附件定位为辅助说明，不作为正式交付物

### 与 issue-status:changed 事件配合
```
工作项状态变更 → issue-status:changed 事件 → 更新 linkedIssue.issue_status
→ 所有整改项完成 → 通知决议人
→ 决议人确认 → confirmRemediation → 锁定工作项 + 评审状态流转
→ 后续修改工作项 → taskPreAction 拦截 → 拒绝
```

## 新增 ability 导致安装流程

⚠️ 新增 `TaskEventHandler` ability 类型后，ONES 平台可能要求重新走**安装流程**而非升级流程（因为新增了需要授权的能力类型）。这不影响数据（app_id 不变，实体数据保留），但用户需要重新确认授权。

**数据不会丢失**——实体存储按 app_id 隔离，app_id 没变，已有数据都还在。

## 相关参考

- `references/state-management-pitfalls.md` — effective_state vs status 一致性问题、静默错误吞没模式、round_no 多轮评审感知。状态检查务必用 `getEffectiveState(rv)`，不要直接用 `rv.status`。
- `references/config-page-searchable-dropdown.md` — 配置页可搜索下拉选择器（用团队级 GraphQL 加载工作项类型）、全局 vs 按类型设置 tab 切换。
- `references/remediation-loop-pattern.md` — 有条件通过/返工的完整整改闭环设计：校验链、统一工作项 tab、confirmRemediation 状态流转。
