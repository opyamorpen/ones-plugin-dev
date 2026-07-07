# 整改项联动 ONES 原生工作项模式

DCP 评审中心 v1.19.0 设计的整改闭环架构：用 ONES 原生工作项追踪整改过程，而非在插件中自建整改实体。

## 设计原则

**在轮子上不再造轮子**——ONES 本身就是工作项管理工具（分配、状态流转、评论、附件、看板、甘特图），在插件中重新造一个整改追踪系统等于重复造轮子。

## 架构对比

| 维度 | 自定义整改实体 | ONES 原生工作项联动 |
|------|---------------|-------------------|
| 整改过程追踪 | 插件内自建状态机 | ONES 原生工作项流 |
| 通知 | 需自建通知逻辑 | ONES 工作项分配/变更自带通知 |
| 附件 | 需自建附件存储 | ONES 原生附件 |
| 评论 | 需自建评论实体 | ONES 原生评论 |
| 工作台 | 需在插件内建"待我整改" | ONES 项目工作项列表天然可见 |
| 新实体 | 2-3 个 | **0 个** |
| 新 API | 7 个 | **2 个** |

## 数据层（零新实体）

### dcp_linked_issue 新增字段

```yaml
link_type:
  type: text
  length: 32
  default: 'general'    # general | remediation
round_no:
  type: integer
  length: 16
  default: 1
locked:
  type: text
  length: 16
  default: ''           # 'locked' = 已锁定
locked_at:
  type: integer
  length: 16
  default: 0
locked_by:
  type: text
  length: 64
  default: ''
```

### dcp_resolution 新增字段

```yaml
round_no:
  type: integer
  length: 16
  default: 1
```

### dcp_review_reviewer 新增字段

```yaml
round_no:
  type: integer
  length: 16
  default: 1
```

## 完整闭环流程

```
决议人发布 conditional_pass
  → review_state → remediation_pending
  → condition_notes 必填

决议人在评审详情页"整改项"区域：
  → 创建整改工作项（复用 createIssue，带 link_type=remediation）
  → 或关联已有工作项（复用 linkIssue，带 link_type=remediation）

责任人收到 ONES 工作项通知 → 在 ONES 中正常处理 → 完成时标记"已完成"
  ↓
事件驱动（ones:project:issue-status:changed）
  → onIssueStatusChanged handler
  → 检查 issueID 是否是整改关联工作项
  → 判断 newStatus 的 category 是否为"已完成类型"(category=2)
  → 更新 linkedIssue.issue_status 快照
  → 所有整改项完成 → 通知决议人

决议人收到通知 → 回到评审详情页
  → 整改项区域已自动更新（事件 handler 已更新快照）
  → [确认整改完成] 按钮亮起
  → 点击 → 选择"直接完成"或"发起复审"
  → confirmRemediation：
     - 给每个工作项发评论（OpenAPI: POST /issue/{uuid}/comment）
     - 锁定工作项（linkedIssue.locked = 'locked'）
     - 评审单流转到 completed 或 re_reviewing
  → 此后工作项修改被 TaskEventHandler 拦截
```

## 事件驱动 vs 手动刷新

**用户要求**：不要让决议人主动点击刷新页面获取状态。

**实现方式**：订阅 `ones:project:issue-status:changed` 事件。工作项状态变更时 ONES 自动调用插件 handler，handler 更新快照并通知决议人。决议人收到 ONES 通知后打开评审页，数据已是最新。

**关键设计**：事件触发后只做"更新快照 + 通知"，**不自动改变评审状态**。因为"工作项=已完成"不等于"整改质量达标"——最终判断由决议人人工确认。

## 工作项锁定（TaskEventHandler）

确认整改完成后，工作项被锁定，防止后续修改。

- 在 `confirmRemediation` 中设置 `linkedIssue.locked = 'locked'`
- `TaskEventHandler` 的 `taskPreAction` 函数检查 `locked` 字段
- 锁定后用户试图修改 → 被拒绝，显示"该工作项已被DCP评审锁定"

详见 `references/task-event-handler-guide.md`。

## 多轮决议

`dcp_resolution` 改 key 逻辑：
- 第一轮：key = `review_uuid`（旧数据，round_no 为空或 1）
- 第二轮：key = `review_uuid_r2`（round_no = 2）
- 查询：`qAll(resolution, v => v.review_uuid === rid)` → 按 round_no 排序

`dcp_review_reviewer` 加 `round_no`，`submitOpinion` 按 `review_uuid + reviewer_uuid + role_name + round_no` 去重。复审时不重置旧数据，新轮次评审人重新提交。

### ⚠ 复审重置必须同时更新快照和实体

进入 `re_reviewing` 时（`confirmRemediation` 或 `transitionReview`），**必须同时重置 `reviewers_json` 快照和 `rvReviewer` 实体**，只重置快照不够：

```typescript
// ❌ 错误：只更新快照 JSON
extra.reviewers_json = JSON.stringify(resetReviewers)

// ✅ 正确：快照 + 实体都重置
extra.reviewers_json = JSON.stringify(resetReviewers)
for (const r of entityRvrs) {
  await rvReviewer.set(r._key, {
    ...r,
    round_no: newRoundNo,
    submitted_at: 0,
    conclusion: '',
    risk_level: '',
    opinion_summary: '',
  })
}
```

**根因**：`submitOpinion`、`listMyReviews`、`getReviewDetail` 优先从 `rvReviewer` 实体查询数据，只在实体为空时才回退到 `reviewers_json` 快照。如果只重置快照，实体中旧轮次的 `submitted_at > 0` 仍然存在，导致：
- 评审工作台"待我评审"列表不显示该评审单（误判为已提交）
- `submitOpinion` 报"该评审人在当前轮次已提交过意见"（因为 `round_no` 未更新）

### listMyReviews 必须按 round_no 判断 my_submitted

```typescript
const reviewRoundNo = (r as any).round_no || 1
const myRoundNo = (my as any).round_no || 1
const mySubmittedCurrentRound = my.submitted_at > 0 && myRoundNo === reviewRoundNo
```

旧轮次的 `submitted_at > 0` 不代表当前轮次已提交。`my_submitted` 和 `my_conclusion` 都应基于 `mySubmittedCurrentRound`。

### checklist 也需重置

进入 re_reviewing 时同步重置 `checklist_json`（存 JSON，一次 set 即可）：
```typescript
let cl = jsonArr((rv as any).checklist_json || '[]')
for (const item of cl) { item.status = 'unchecked'; item.checked_by = ''; item.checked_at = 0 }
stateFields.checklist_json = JSON.stringify(cl)
```

## handler 2-set 限制处理

事件 handler 中更新多条 `linkedIssue` 记录时：
- 优先用 `batchSet([{ key, value }])` 批量写入
- 通常同一 issueID 只有一条 linkedIssue 记录（createIssue/linkIssue 有去重校验），单条 set 即可
- `taskPreAction` 只做 qAll 查询（只读），不触发 set 限制

## 新增 API（仅 2 个）

1. `POST /review/:uuid/correction` — 提交/更新整改状态（复用 createIssue/linkIssue + confirmRemediation）
2. `GET /review/:uuid/corrections` — 查询整改项列表（复用 getLinkedIssues + 过滤 link_type=remediation）

## 新增事件（1 个）

```yaml
events:
  - eventType: ones:project:issue-status:changed
    function: onIssueStatusChanged
```

## 后端核心函数

- `onIssueStatusChanged(payload)` — 事件 handler，更新快照 + 通知
- `checkStatusIsDone(teamUUID, statusID, statusName)` — 判断状态类型（GraphQL category + 关键词兜底）
- `confirmRemediation(req)` — 决议人确认，发评论 + 锁定 + 流转状态

## 整改工作项默认类型配置（可搜索下拉）

模板配置中心「整改设置」页的「整改工作项默认类型」使用可搜索下拉选择器，从系统加载所有工作项类型供选择：

- 组件挂载时通过团队级 GraphQL 加载类型列表：`POST /project/api/project/team/${tu}/items/graphql?t=issueTypes`，query 为 `{ issueTypes(orderBy: { namePinyin: ASC }) { uuid name } }`
- 输入关键字实时过滤匹配的类型
- 点击下拉项选中（存类型名称），也支持直接手动输入（向后兼容）
- 不需要 Open API token，与评审工作台创建工作项时的类型加载方式一致（详见 `references/create-work-item-from-plugin.md` 方式三）

## 未实现部分（第二期）

- 工作台新增"待我整改"/"待我复核"Tab（当前用详情页整改区域）
- `dcp_corrective_action` 独立实体（当前整改项存为 ONES 原生工作项）
- `dcp_corrective_comment` 评论实体（当前用 ONES 原生评论）

## conditional_pass / rework 发布前强制整改项（v1.20.0）

`publishResolution` 后端校验：当结论为 `conditional_pass` 或 `rework` 时，必须已存在至少 1 个 `link_type='remediation'` 的关联工作项，否则拒绝发布。

前端在决议表单中选择"有条件通过"或"返工"时，显示橙色提醒框告知必须先在「整改项」tab 创建整改项，并显示当前已创建数量。

整改项 tab（`RemediationPanel` 组件）在评审详情页中展示：
- 整改项列表（编号/标题/类型/状态/锁定）
- 创建/关联整改项表单
- 刷新状态按钮（手动同步工作项完成状态）
- 整改确认区（所有整改项完成后，决议人可选"确认完成"或"发起复审"）
