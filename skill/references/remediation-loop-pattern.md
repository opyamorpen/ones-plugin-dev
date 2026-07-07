# 整改闭环模式 — 有条件通过/返工的完整生命周期

## 场景

评审结论为「有条件通过」(conditional_pass) 或「返工」(rework) 时，需要创建整改工作项来追踪整改过程。整改完成后由决议人确认，选择"评审通过"或"发起复审"。

## 完整流程

```
评审人选 conditional_pass → 必须创建整改项 → 提交评审意见
→ 决议人看到整改项 → 发布 conditional_pass/rework 决议（校验已有整改项）
→ 进入 remediation_pending → 责任人完成整改工作项（ONES 原生状态流转）
→ 决议人确认 → confirmRemediation
  → next_action='complete' → completed（评审通过）
  → next_action='re_review' → re_reviewing（复审，round_no+1，重置评审人）
```

## 数据模型

复用 `dcp_linked_issue` 实体，用 `link_type` 区分：
- `link_type: 'remediation'` — 整改项（有生命周期，阻塞闭环）
- `link_type: 'general'` — 评审问题（纯记录，不影响流程）

整改项额外字段：`locked`/`locked_at`/`locked_by`（确认后锁定）。

## 前端统一工作项 tab

**不要分两个 tab**（"关联工作项" + "整改项"）。合并为一个「工作项」tab，列表用 badge 区分类型：

```
| 编号 | 标题 | 类型 | 状态 | 分类 | 锁定 |
| ...  | ...  | 任务 | 已完成 | [整改项] 橙色 | 🔒 |
| ...  | ...  | 需求 | 待处理 | [评审问题] 蓝色 | — |
```

创建/关联工作项的入口在 reviewing / awaiting_resolution / remediation_pending 三个状态都可用。

## 后端校验链

### submitOpinion — 评审人 conditional_pass 校验

```typescript
if (conclusion === 'conditional_pass') {
  const remediationItems = await qAll(linkedIssue,
    v => v.review_uuid === rid && v.link_type === 'remediation' && v.linked_by === reviewer_uuid)
  if (remediationItems.length === 0) {
    return { body: { error: '选择「有条件通过」时，必须先创建至少 1 个整改工作项' }, statusCode: 400 }
  }
}
```

**关键**：按 `linked_by === reviewer_uuid` 过滤——只看当前评审人自己创建的整改项，不算别人的。

### publishResolution — 决议人 conditional_pass/rework 校验

```typescript
if (normalizedFc === 'conditional_pass' || normalizedFc === 'rework') {
  const remediationItems = await qAll(linkedIssue,
    v => v.review_uuid === rid && v.link_type === 'remediation')
  if (remediationItems.length === 0) {
    return { body: { error: '有条件通过/返工必须至少创建一个整改工作项' }, statusCode: 400 }
  }
}
```

**关键**：这里不看 `linked_by`——评审人创建的整改项也算，决议人不需要重复创建。

### confirmRemediation — 整改确认

校验：所有整改项 `issue_status === 'done'` → 允许 `next_action: 'complete' | 're_review'`。

```typescript
// 锁定工作项
for (const item of items) {
  await linkedIssue.set(item._key, { ...item, locked: 'locked', locked_at: now, locked_by: publisher_uuid })
}
// 状态流转
const targetState = next_action === 're_review' ? 're_reviewing' : 'completed'
// 复审时 round_no+1 + 重置 rvReviewer 实体 + 重置 checklist（见 state-machine-pattern.md）
```

## 评审工作台整合

评审人工作台（reviewer-workspace）的"新建工作项"改为创建整改项（`link_type: 'remediation'`）。

评审人选 conditional_pass 时，意见表单下方显示橙色提醒：
> 选择「有条件通过」时，必须先在下方创建至少 1 个整改项后再提交。
> 已创建整改项 / 当前无整改项，请先创建。

## 工作项状态同步

### ⚠️ OPFetch 不可达 — 改用前端 fetch + 后端 sync API

`OPFetch` 从插件后端调 ONES 内部 API 在 demo688 v3.14.0 **完全不可达**（所有路径 404）。原有的两种同步方式均失效：
- `onIssueStatusChanged` 事件 handler 用 `OPFetch` + GraphQL 查 status category → 不可达
- `refreshRemediationStatus` API 用 `OPFetch` 逐个查 `tasks/{uuid}` → 不可达

**替代方案（v1.23.0+）**：前端浏览器 fetch 查工作项实时状态 → 调后端 `syncRemediationStatus` API 更新实体存储。详见 `references/frontend-fetch-sync-pattern.md`。

触发时机：
- 进入工作项 tab 时**自动同步**（tab onClick 触发，无需手动刷新）
- 手动刷新按钮（走同一路径）
- `publishResolution` 生成快照**前**先同步，确保快照状态准确
- 后端 sync API 中全部完成时触发通知（替代事件 handler 的通知功能）

### category 判断

`checkStatusIsDone` 中的 GraphQL 查询也走 OPFetch，同样不可达。改为前端从 `tasks/{uuid}` 响应中提取 `status.category`（2=已完成），作为 `is_done` 布尔值传给后端。后端兜底用关键词匹配。

## ⚠️ 多条状态流转路径必须共享校验

当有多个 API 函数都能触发相同的状态流转时，校验逻辑必须在**每条路径**中都执行。不能只在一个函数中校验，指望另一个函数兜底。

**实际案例（v1.22.0 修复）**：`confirmRemediation` 校验了"所有整改项必须已完成"，但 `transitionReview`（另一个 API，也能从 `remediation_pending` 流转到 `re_reviewing`）没有校验。用户通过 `transitionReview` 的"开始复审"按钮绕过了校验，在整改项未完成时就发起了复审。

**修复**：在 `transitionReview` 中，当 `target_state === 're_reviewing'` 时，添加与 `confirmRemediation` 相同的校验逻辑（查询整改项 → 实时同步状态 → 检查全部完成 → 未完成返回 400）。

**通用规则**：审查状态机的每一条流转路径，确保相同的前置条件在所有路径中都被检查。常见的多路径场景：
- `confirmRemediation(next_action='re_review')` 和 `transitionReview(target_state='re_reviewing')` — 都进入复审
- `publishResolution` 和 `transitionReview(target_state='awaiting_resolution')` — 都进入待决议

## ⚠️ 多轮复审通知必须覆盖所有发起路径

进入 `re_reviewing`（发起复审）有两条路径，每条都必须通知评审人重新提交意见：

| 路径 | API | 原有通知？ |
|------|-----|:---:|
| `confirmRemediation(next_action='re_review')` | POST `/remediation/confirm` | ❌ 只通知整改负责人 |
| `transitionReview(target_state='re_reviewing')` | POST `/transition` | ❌ 无通知 |

**实际案例（v1.22.4 修复）**：只有 `startReview`（第一轮发起评审）通知评审人。复审发起后评审人不知道需要重新提交，决议人不知道评审已完成。

**修复**：在两个函数中，当进入 `re_reviewing` 时，查询评审人列表（排除决议人角色），发送复审通知：

```typescript
if (target_state === 're_reviewing') {
  const notCfg = await getNotifyConfig()
  if (notCfg.enabled && notCfg.on_review_start) {
    const _rvType = (rv as any).review_type || 'dcp'
    const _rule = await getResolutionRuleByType(_rvType)
    const _pubRole = getPublisherRole(_rule)
    const _entityRvrs = await qAll(rvReviewer, (v: any) => v.review_uuid === rid)
    const _snapRvrs = jsonArr((rv as any).reviewers_json || '[]')
    const _allRvrs = _entityRvrs.length > 0 ? _entityRvrs : _snapRvrs
    const reviewerUuids = _allRvrs
      .filter((r: any) => r.role_name !== _pubRole)
      .map((r: any) => r.reviewer_uuid)
      .filter(Boolean)
    if (reviewerUuids.length > 0) {
      sendNotification(
        `复审通知 — ${phaseName}`,
        `「${phaseName} ${reviewTitle}」已进入第${newRoundNo}轮复审，请前往评审工作台重新提交评审意见。`,
        projectUrl, reviewerUuids,
      )
    }
  }
}
```

**规则**：多轮评审中，每条进入复审的路径都必须通知评审人。`startReview` 通知第一轮，`transitionReview`/`confirmRemediation` 通知后续轮次。通知逻辑与多路径校验一致——不能只在一个路径中通知。

### 其他通知场景的多轮兼容性

以下通知逻辑在多轮场景中**无需修改**（逻辑本身不依赖轮次）：
- `submitOpinion` 通知决议人：基于 `updatedSnap` 快照计算 `_ready`，复审轮次快照已重置，评审人重新提交后 `_ready` 能正确触发
- `publishResolution` 通知评审人+创建者：从 `allRvrs` 获取所有评审人，不依赖轮次
- `onIssueStatusChanged` 通知整改完成：检查所有整改项状态，不依赖轮次

## ⚠️ tasks/add3 返回 200 + bad_tasks 陷阱

ONES `tasks/add3` API 在权限不足时返回 **HTTP 200**，但 body 中 `tasks` 为空数组，错误信息在 `bad_tasks` 字段：

```json
{
  "tasks": [],
  "bad_tasks": [{
    "code": 403,
    "errcode": "PermissionDenied.CreateTasks",
    "permission": "CreateTasks",
    "uuid": "xxx"
  }]
}
```

**陷阱**：
1. 前端只检查 `data.tasks[0]?.uuid`，为空时继续走 `add3Res.text()`——但 body 已被 `.json()` 消费，抛异常
2. 异常被 catch 后走后端 `createIssue` 回退（`OPFetch` 从后端调内部 API 全部 404），真实权限错误被吞掉
3. 用户只看到"ONES 内部 API 不可用"，不知道是权限问题

**修复**：`tasks` 为空时检查 `data.bad_tasks`，直接展示真实错误，不走后端回退：

```typescript
const data = await add3Res.json()
const task = data?.tasks?.[0]
if (task?.uuid) { /* 成功 */ }
// HTTP 200 但 tasks 为空 → 检查 bad_tasks
if (data?.bad_tasks?.length > 0) {
  const bt = data.bad_tasks[0]
  setCreateIssueMsg(`创建失败: ${bt.errcode || bt.type}（${bt.permission}）`)
  return  // 不走后端回退
}
```

**规则**：ONES API 的"软失败"（HTTP 200 + 错误在 body 字段中）比 HTTP 4xx/5xx 更常见。前端调用 ONES 原生 API 后，必须检查 response body 中的错误字段（`bad_tasks`、`errcode`、`type` 等），不能只靠 HTTP status 判断。同时注意 `Response.json()` 和 `Response.text()` 不能同时调用——body 只能消费一次。

## 统一工作项设计原则

**不要为评审问题和整改项分别建实体或分别建 tab**。它们底层都是工作项关联，只是 `link_type` 不同。统一展示让用户清楚看到全部关联工作项，整改项有额外的生命周期标记（状态/锁定/确认区）。

## ⚠️ 决议快照渲染字段名匹配

快照中存储的 Checklist 项使用 ONES 实体字段名，渲染时必须匹配：

| 字段 | 快照中实际值 | 错误取法 | 正确取法 |
|------|-------------|---------|---------|
| 检查项文本 | `item.item_text` | `item.title \|\| item.content` | `item.item_text` |
| 状态 | `'pass'` / `'fail'` / `'unchecked'` | `'checked'` / `'unchecked'` | 与勾选组件一致的 `pass`/`fail`/`unchecked` |

**实际案例（v1.22.3 修复）**：决议快照中 Checklist 全部显示 `☐ - - -`（空白行），因为渲染代码用 `item.title` 取文本（不存在→`-`），用 `'checked'` 判断状态（不匹配→全部显示 ☐）。

**规则**：快照数据从 `based_on_votes` JSON 中解析，字段名继承自实体存储。渲染前检查 JSON 中实际的字段名，不要凭记忆猜测。
