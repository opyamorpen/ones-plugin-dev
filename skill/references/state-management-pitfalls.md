# 状态管理陷阱 — effective_state vs status

## 问题

DCP评审v2 有三个状态字段：

| 字段 | 来源 | 精度 | 说明 |
|------|------|------|------|
| `review_state` | 写入时设置 | 精确 | `draft`/`reviewing`/`awaiting_resolution`/`resolution_published`/`remediation_pending`/`re_reviewing`/`completed`/`rejected`/`canceled`/`archived` |
| `status` | `stateToStatus()` 映射 | 粗粒度 | legacy 兼容字段，多个 review_state 映射到同一值 |
| `effective_state` | `getEffectiveState(rv)` | 精确 | 优先读 `review_state`，为空时从 `status` 反推 |

### status 映射表（致命陷阱）

```
draft / ready / canceled          → status = 'draft'
reviewing / awaiting_resolution
  / re_reviewing / remediation_pending → status = 'reviewing'  ← 4个不同状态共享同一 status！
completed / archived              → status = 'completed'
rejected                          → status = 'rejected'
```

## 典型 bug

### v1.19.3 Checklist 勾选失败

**根因**：后端 `checkChecklist` 用 `rv.status !== 'reviewing'` 判断是否可操作。

当评审进入 `re_reviewing`（复审）状态时，`status` 仍然是 `'reviewing'`，但前端传的 status 也是 `'reviewing'`...实际上问题更微妙——`getEffectiveState` 返回的 `review_state` 可能因为数据迁移不一致而不等于 `'reviewing'`，此时 `status` 判断通过但 `effective_state` 判断不通过，或反过来。

**修复**：
- 后端：`getEffectiveState(rv)` 精确判断 `reviewing` 或 `re_reviewing`
- 前端：传 `rv.effective_state || rv.review_state || rv.status` 给组件，不直接传 `rv.status`

### 规则

**所有状态检查（能否操作、能否流转、权限校验）必须用 `getEffectiveState(rv)`**，永远不要直接用 `rv.status`。`status` 字段仅用于向后兼容的数据迁移，不用于业务逻辑判断。

## 静默错误吞没陷阱

### 问题模式

```typescript
// ❌ 危险 — 用户看不到任何反馈，以为功能坏了
} catch (e: any) { /* silently ignore toggle errors */ }
```

用户点击 Checklist 勾选 → API 返回 403/400 → catch 吞掉错误 → 用户看到 checkbox 没反应 → 报告"无法勾选"。

### 修复模式

```typescript
// ✅ 显示错误信息
const [errMsg, setErrMsg] = useState('')
async function toggleCheck(...) {
  setErrMsg('')
  try { ... } 
  catch (e: any) { setErrMsg(e.message || '操作失败') }
}
// 在 UI 中显示 errMsg
```

**规则**：用户交互触发的 API 调用，错误必须可见。只有后台非关键操作（如通知发送）才可静默忽略。

## 多轮评审 round_no 感知

### 问题

复审（re_reviewing）时 `round_no` 递增，评审人实体重置 `submitted_at=0` 并写入新 `round_no`。但 `listMyReviews` 如果只检查 `submitted_at > 0`，旧轮次的提交记录（`round_no=1, submitted_at=xxx`）仍会被视为"已提交"——评审人在复审中看不到待办。

### 修复模式

```typescript
// listMyReviews 中按 round_no 判断是否已提交当前轮次
const reviewRoundNo = (r as any).round_no || 1
const myRoundNo = (my as any).round_no || 1
const mySubmittedCurrentRound = my.submitted_at > 0 && myRoundNo === reviewRoundNo
// 用 mySubmittedCurrentRound 替代 my.submitted_at > 0
```

**规则**：多轮评审中，任何"是否已提交/已完成"的判断都必须比较评审人记录的 `round_no` 与评审单当前的 `round_no`。旧轮次的提交不算当前轮次的提交。

### 关联：重置时必须写入 round_no

`transitionReview` 和 `confirmRemediation` 进入 `re_reviewing` 时，重置 `rvReviewer` 实体必须同时写入 `round_no: newRoundNo`，否则 `listMyReviews` 的 round_no 比较无法生效。详见 `references/state-machine-pattern.md` 中 transitionReview 章节。

### 前端决议快照显示：resolution vs resolutions

后端 `getReviewDetail` 返回两个决议字段：
- `resolution`（单数）— 当前轮次的决议（`round_no === 当前轮次`），复审轮次中为 `null`
- `resolutions`（复数）— 所有轮次的决议数组

**陷阱**：前端用 `data.resolution` 判断是否显示决议快照。复审轮次（round_no=2+）中 `resolution=null`，前端显示"尚未发布决议"，即使上一轮已有决议。用户报告"决议快照看不到了"。

**修复（按视图区分）**：

⚠️ **评审工作台**（`dcp-reviewer-workspace`）**不回退**——决议人每次进入工作台都是做当前轮次的新决议，展示上一轮决议会造成混淆。`const res = data.resolution`，为 null 时不显示已发布决议区块（只显示发布表单或不显示）。

```tsx
// dcp-reviewer-workspace — 不回退，只用当前轮次决议
const res = data.resolution  // 为 null 时不显示已发布区块
```

```tsx
// dcp-review-tab ResolutionPanel — res 为 null 时展示历史轮次决议
const prevResolutions = (data.resolutions || [])
  .filter(r => (r.round_no || 1) < _rNo)
  .sort((a, b) => (b.round_no || 1) - (a.round_no || 1))
if (!res && prevResolutions.length > 0) {
  // 展示"当前轮次尚未发布决议" + 历史决议列表
}
```

**规则**：多轮评审中，**查看类页面**（评审单详情）应展示历史轮次决议；**操作类页面**（评审工作台）只看当前轮次，不回退。这个区分由用户明确要求——"评审工作台的决议无需展示上一轮次决议结果，每次在工作台中做决议时，都是一次新的决议"。

## 多路径状态流转校验一致性

### 问题

当同一个目标状态可以通过多个 API 路径到达时，每条路径必须独立执行完整的校验链。只在一个路径校验、另一个路径放行，会导致规则被绕过。

### 实际案例（v1.22.0 修复）

进入 `re_reviewing`（发起复审）有两条路径：

| 路径 | API | 校验整改项完成？ |
|------|-----|:---:|
| `confirmRemediation`（RemediationPanel"发起复审"按钮） | POST `/remediation/confirm` | ✅ |
| `transitionReview`（评审单详情顶部"开始复审"按钮） | POST `/transition` | ❌ |

用户通过 `transitionReview` 在整改项未完成时直接发起了复审，绕过了 `confirmRemediation` 的校验。

### 修复

在 `transitionReview` 中，当 `target_state === 're_reviewing'` 时，添加与 `confirmRemediation` 相同的校验：查询关联整改项 → 实时同步 ONES 工作项状态 → 检查全部完成 → 未完成则返回 400。

### 规则

**任何状态流转函数都必须独立执行完整的业务校验**，不能假设"另一个函数已经校验过了"。特别是当存在多个入口（按钮/API）到达同一状态时，每个入口的校验逻辑必须一致。校验逻辑应提取为共享函数避免重复维护。

## 快照渲染字段名一致性

### 问题

决议快照中渲染 Checklist 时，用了错误的字段名和状态值，导致显示为空白/乱码。

### 实际案例（v1.22.3 修复）

| 字段 | 快照渲染（错误） | 实际数据 |
|------|:---:|:---:|
| 检查项文本 | `item.title \|\| item.content` | `item.item_text` |
| 状态判断 | `status === 'checked'` | `status === 'pass' \| 'fail' \| 'unchecked'` |

用户看到所有 Checklist 行的检查项列为 `-`，状态列全是 `☐`。

### 修复

渲染快照数据时，字段名必须与后端 `based_on_votes` JSON 中存储的实际字段名一致。Checklist 状态值用 `pass`/`fail`/`unchecked`（不是 `checked`/`unchecked`），文本字段用 `item_text`（不是 `title`/`content`）。

### 规则

**快照渲染组件不能凭猜测用字段名**。快照数据来自 `based_on_votes` JSON 字符串，其结构由 `publishResolution` 写入时决定。新增快照渲染时，先用 `JSON.parse` 检查实际存储的字段名，再编写渲染代码。快照数据结构与实时数据结构可能不同（实时 Checklist 来自 `checklist_json`，快照 Checklist 来自 `based_on_votes.checklist`），两者的字段名需要分别确认。
