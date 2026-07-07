# ONES 1.0 插件状态机实现模式

## 核心原则

扩展现有实体字段，不新建实体表。ONES 实体 `getMany()` 硬限 10 条/页，跨实体 join 在应用层完成，新建实体表会导致查询性能地狱。

## 字段设计

在主实体（如 `dcp_review`）上新增：

```yaml
# plugin.yaml storage.entities → dcp_review
review_state:
  type: text
  length: 32
  default: ''
round_no:
  type: integer
  length: 4
  default: 1
round_state:
  type: text
  length: 32
  default: ''
state_history_json:
  type: text
  length: 32768
  default: '[]'
```

同时更新 `backend/src/ones.d.ts` 类型定义（packup 会自动生成，但开发时需要手动加）。

## 状态流转表

```typescript
const VALID_TRANSITIONS: Record<string, string[]> = {
  draft:               ['ready', 'reviewing', 'canceled'],
  ready:               ['reviewing', 'draft', 'canceled'],
  reviewing:           ['awaiting_resolution', 'remediation_pending', 'draft', 'canceled'],
  awaiting_resolution: ['resolution_published', 'remediation_pending', 'reviewing', 'canceled'],
  resolution_published:['completed', 'rejected', 'remediation_pending'],
  remediation_pending: ['re_reviewing', 'canceled'],
  re_reviewing:        ['awaiting_resolution', 'canceled'],
  completed:           ['archived'],
  rejected:            ['draft', 'archived'],
  canceled:            ['archived', 'draft', 'reviewing'],
  archived:            [],
}
```

## 兼容映射函数

```typescript
// review_state → 旧 status 兼容
function stateToStatus(reviewState: string): string {
  switch (reviewState) {
    case 'draft': case 'ready': case 'canceled': return 'draft'
    case 'reviewing': case 'awaiting_resolution':
    case 're_reviewing': case 'remediation_pending': return 'reviewing'
    case 'completed': case 'archived': return 'completed'
    case 'rejected': return 'rejected'
    default: return 'draft'
  }
}

// 旧数据兼容：review_state 为空时从 status 推导
function getEffectiveState(rv: any): string {
  if (rv.review_state) return rv.review_state
  const s = rv.status || 'draft'
  if (s === 'draft') return 'draft'
  if (s === 'reviewing') return 'reviewing'
  if (s === 'completed') return 'completed'
  if (s === 'rejected') return 'rejected'
  return 'draft'
}
```

## buildStateTransition — 合并到已有 set 调用

**关键**：不单独 `review.set()`，返回字段对象让调用方合并，避免超出 handler ≤2 set() 限制。

```typescript
function buildStateTransition(rv: any, newState: string, by: string, reason: string, extra?: Record<string, any>) {
  const historyJson = appendStateHistory(rv, newState, by, reason)
  const newStatus = stateToStatus(newState)
  const newRoundState = stateToRoundState(newState)
  let newRoundNo = Number(rv.round_no || 1)
  // 进入 re_reviewing 时开启新轮次
  if (newState === 're_reviewing' && getEffectiveState(rv) === 'remediation_pending') {
    newRoundNo = newRoundNo + 1
  }
  return {
    ...extra,
    review_state: newState,
    status: newStatus,           // 兼容旧字段
    round_no: newRoundNo,
    round_state: newRoundState,
    state_history_json: historyJson,
    updated_at: Date.now(),
  }
}

// 使用方式 — 合并到已有 set
const stateFields = buildStateTransition(rv, 'reviewing', opUuid, '发起评审', { checklist_json })
await review.set(rid, { ...rv, ...stateFields })
```

## 状态历史记录

```typescript
function appendStateHistory(rv: any, newState: string, by: string, reason: string): string {
  const history = jsonArr(rv.state_history_json || '[]')
  history.push({
    state: newState,
    at: Date.now(),
    by: by || '',
    reason: reason || '',
    round_no: Number(rv.round_no || 1),
    from_state: getEffectiveState(rv),
  })
  // 保留最近 100 条，防止 32KB 溢出
  if (history.length > 100) history.splice(0, history.length - 100)
  return JSON.stringify(history)
}
```

## 迁移逻辑 — Enable()

```typescript
export async function Enable() {
  // 迁移：旧数据回填 review_state
  const allReviews = await qAll(review)
  for (const rv of allReviews) {
    if (rv.review_state) continue  // 已迁移
    const derivedState = getEffectiveState(rv)
    await review.set(rv.review_uuid, {
      ...rv,
      review_state: derivedState,
      round_no: 1,
      round_state: stateToRoundState(derivedState),
      state_history_json: JSON.stringify([{
        state: derivedState, at: Date.now(), by: 'system',
        reason: '迁移：从旧 status 回填', round_no: 1, from_state: '',
      }]),
    })
  }
  // ... 其他初始化
}
```

## submitOpinion 中合并状态流转

`submitOpinion` 需要同时更新快照 + 检查决议条件 + 可能的状态流转。全部合并到一次 `review.set`：

```typescript
// 1. 更新 rvReviewer 实体
await rvReviewer.set(target._key, newData)

// 2. 构建快照更新
const updatedSnap = curSnap.map(s => s.reviewer_uuid === reviewer_uuid ? { ...s, ...newData } : s)

// 3. 检查决议条件
const _ready = isResolutionReady(rule, updatedSnap, roleTemplates)

// 4. 合并到一次 review.set
let reviewUpdate = { ...rv, reviewers_json: JSON.stringify(updatedSnap), updated_at: ts }
if (_ready) {
  const stateFields = buildStateTransition(rv, 'awaiting_resolution', reviewer_uuid, '前置评审完成')
  reviewUpdate = { ...reviewUpdate, ...stateFields }
}
await review.set(rid, reviewUpdate)  // 一次 set 完成
```

## publishResolution 中按结论分流

```typescript
let targetState: string
if (normalizedFc === 'pass') {
  targetState = 'completed'
} else if (normalizedFc === 'conditional_pass' || normalizedFc === 'rework') {
  targetState = 'remediation_pending'  // 进入整改闭环
} else {
  targetState = 'rejected'
}
const stateFields = buildStateTransition(rv, targetState, puuid, `决议：${fcLabel}`)
await review.set(rid, { ...rv, ...stateFields })
```

## ⚠️⚠️ 多轮决议快照 — 按 round_no 使用不同 entity key

决议快照**不会被覆盖**——每轮使用不同的 entity key，历史快照永久保留。

```typescript
// publishResolution 中 — 按当前轮次生成 key
const currentRoundNo = (rv as any).round_no || 1
const resKey = currentRoundNo > 1 ? `${rid}_r${currentRoundNo}` : rid
await resolution.set(resKey, {
  review_uuid: rid,
  final_conclusion: normalizedFc,
  // ...
  round_no: currentRoundNo,
  snapshot_number: `DCP-RES-R${currentRoundNo}-${now.toString(36).toUpperCase()}`,
})

// 防覆盖校验 — 同一轮次不可重复发布
const existing = await qAll(resolution,
  (v: any) => v.review_uuid === rid && (v.round_no || 1) === currentRoundNo)
if (existing.length > 0) {
  return { body: { error: `第${currentRoundNo}轮决议已发布，不可覆盖` }, statusCode: 409 }
}
```

**Round 1**: key = `rid`，快照 `DCP-RES-R1-xxx`（如 conditional_pass）
**Round 2**: key = `rid_r2`，快照 `DCP-RES-R2-xxx`（如 pass）

两份快照独立存储，互不覆盖。`getReviewDetail` 返回 `resolutions` 数组（按 round_no 排序）供历史查看。

### ⚠️⚠️ getReviewDetail 必须返回当前轮次的决议

**Bug 模式**：`getReviewDetail` 返回 `resolution: resList[0]`，但 `resList` 按插入顺序排列，`resList[0]` 是**第一轮**的决议。前端用 `!data.resolution` 判断是否可发布新决议——第一轮决议已存在，所以 `!data.resolution = false`，决议表单被隐藏。复审时决议人看不到发布入口。

**❌ 错误做法**：
```typescript
resolution: resList[0] || null,  // ← 总是返回第一轮，复审时挡住新决议
```

**✅ 正确做法 — 按 round_no 过滤当前轮次的决议**：
```typescript
const currentRoundNo = (rv as any).round_no || 1
const currentResolution = resList.find(
  (v: any) => (v.round_no || 1) === currentRoundNo
) || null
return { body: {
  // ...
  resolution: currentResolution,        // ← 当前轮次的决议（复审时为 null）
  resolutions: resList.sort((a: any, b: any) => (a.round_no || 1) - (b.round_no || 1)),
}}
```

**影响面**：前端 `canPublishResolution = canPublish && rv.status === 'reviewing' && resolutionReady && !data.resolution`。如果 `data.resolution` 是上一轮的，`!data.resolution` 永远为 false，决议人无法发布新一轮决议。

### ⚠️⚠️ listMyReviews 的 hasResolution 也必须按轮次过滤

**同一类 bug 的兄弟**：`getReviewDetail` 修了但 `listMyReviews` 没修，决议人在工作台列表中仍然看不到"待我决议"。

**❌ 错误做法**：
```typescript
const hasResolution = (await qAll(resolution, v => v.review_uuid === r.review_uuid)).length > 0
// ← 任何轮次有决议就返回 true，复审轮次被判定为"已有决议"→ isResolutionPending = false
```

**✅ 正确做法**：
```typescript
const reviewRoundNo = (r as any).round_no || 1
const allResolutions = await qAll(resolution, v => v.review_uuid === r.review_uuid)
const hasResolution = allResolutions.some((res: any) => (res.round_no || 1) === reviewRoundNo)
```

**规则**：凡是判断"当前轮次是否已有决议"的地方，都必须按 `round_no` 过滤。已知需要检查的位置（v1.20.6 全面审计后，v1.29.1 补充 `getReviewRounds`）：
- `getReviewDetail` — 返回 `resolution` 字段（前端用 `!data.resolution` 判断可否发布）✅
- `listMyReviews` — 计算 `hasResolution`（决定是否出现在"待我决议"列表）✅
- `publishResolution` — 防覆盖校验（已有按轮次，正确）✅
- `listReviewsByProject` — 决议展示字段 `resolution_status`/`resolution_label`/`final_conclusion`（评审列表"决议"列）✅ v1.20.6 修
- `listReviewsByProject` — passedPhases 计算（依赖检查用，取 `final_conclusion` 判断 pass/conditional_pass）✅ v1.20.6 修
- `startReview` — 前置依赖检查（同上 passedPhases 逻辑）✅ v1.20.6 修
- `recallReview` — `hasResolution` 检查（旧轮次决议不应阻止撤回）✅ v1.20.6 修
- `updateReviewBasicInfo` — `hasResolution` 检查（同 recallReview）✅ v1.20.6 修
- `getReviewRounds` — 轮次对比数据匹配决议快照 ✅ v1.29.1 修

### ⚠️⚠️ getReviewRounds 决议匹配 — 用 round_no，不要用时间区间

**Bug 模式**：轮次对比 tab 没有对比数据（indicators 和 materials 全空）。`getReviewRounds` 用时间区间匹配决议到轮次：

```typescript
// ❌ 脆弱 — 时间区间匹配
resolutions.find(res => {
  const publishedAt = Number(res.published_at || 0)
  return publishedAt >= r.started_at && (!r.ended_at || publishedAt <= r.ended_at)
})
```

`started_at`/`ended_at` 来自 `state_history.at`（状态流转时 `Date.now()`），`published_at` 来自发布决议时的另一个 `Date.now()` 调用。两者毫秒级偏差即可导致 `published_at > ended_at` → 匹配失败 → `resolution` 为 null → 前端 `parseVotes(null)` 返回空 indicators/materials。

**✅ 正确做法 — 用决议实体已存储的 `round_no` 字段**：

```typescript
resolutions.find(res => Number(res.round_no || 1) === r.round_no) || null
```

决议实体在 `publishResolution` 时已写入 `round_no: currentRoundNo`，直接匹配即可。旧数据无 `round_no` 时默认为 1，兼容第一轮。

**通用规则**：跨 KV 实体 join 时，优先用已存储的直接标识符（如 `round_no`），不要用时间区间。时间区间脆弱因为：不同 `Date.now()` 调用有毫秒偏差、`ended_at` 对当前轮次可能为 0/缺失、状态历史和实体写入是分离的异步操作。

### ⚠️⚠️ `resolutions[0]` 反模式 — 永远取第一条而非最新轮次

**Bug 模式**：多处代码用 `resolutions[0]` 或 `res[0]` 取决议，但 `qAll` 返回顺序不保证按 `round_no` 排列。多轮复审时 `resolutions[0]` 是第一轮决议，不是当前轮次。评审列表"决议"列显示第一次决议而非最后一次。

**❌ 错误做法**：
```typescript
const resolutions = await qAll(resolution, v => v.review_uuid === r.review_uuid)
const res = resolutions[0] || null  // ← 第一轮决议！
const fc = res[0]?.final_conclusion || ''
```

**✅ 正确做法 — 用 `getLatestResolution()` 公共 helper**：
```typescript
function getLatestResolution(resolutions: any[], roundNo: number): any | null {
  const current = resolutions.filter((r: any) => (r.round_no || 1) === roundNo)
  if (current.length === 0) return null
  current.sort((a: any, b: any) => (b.published_at || 0) - (a.published_at || 0))
  return current[0]
}

// 调用
const res = getLatestResolution(resolutions, (r as any).round_no || 1)
const fc = getLatestResolution(res, (r as any).round_no || 1)?.final_conclusion || ''
```

helper 做了两件事：按 `round_no` 过滤当前轮次 + 按 `published_at` 降序取最新（同轮次多条时取最后发布的）。

**⚠️ 列表视图用 `getLatestResolutionOverall`，不用 `getLatestResolution`**：v1.24.0 发现——评审列表"决议"列应展示**最后一次决议**（跨所有轮次），而非当前轮次的决议。`getLatestResolution` 按 `round_no` 过滤，如果当前处于复审轮次但评审人还没提交、决议人还没发布新决议，列表就显示"无决议"——而实际上第一轮已有决议。用户反馈"还是展示的第一次决议的结果"正是因为此问题。

新增 `getLatestResolutionOverall` 取所有轮次中 `published_at` 最新的一条：
```typescript
function getLatestResolutionOverall(resolutions: any[]): any | null {
  if (resolutions.length === 0) return null
  return [...resolutions].sort((a, b) => (b.published_at || 0) - (a.published_at || 0))[0]
}
```

**使用场景区分**：
- `getReviewDetail` → 用 `getLatestResolution`（按当前轮次，控制发布表单可见性）
- `listMyReviews` → 用 `hasResolution` 按 `round_no` 过滤（控制待办列表分类）
- `listReviewsByProject` → 用 `getLatestResolutionOverall`（★列表"决议"列展示最后一次决议★）
- `startReview` 依赖检查 → 用 `getLatestResolutionOverall`（任何轮次通过都算通过）

**v1.20.7 补充**：首次审计（v1.20.6）遗漏了 `listReviewsByProject` 和 `startReview` 中的 `res[0]` 用法——它们不在决议展示主路径上，而是在依赖检查（passedPhases）中。症状是评审列表"决议"列仍显示第一次决议。教训：审计时要搜索所有 `qAll(resolution` 调用点，不只是决议展示函数。

### ⚠️⚠️ publishResolution 必须允许 re_reviewing 状态

**Bug 模式**：`publishResolution` 的状态校验只允许 `reviewing` 和 `awaiting_resolution`，不包含 `re_reviewing`。在 `publisher_only` 模式下，复审进入 `re_reviewing` 后决议人可以直接发布决议（不需要等评审人提交），但状态校验拦截了 `re_reviewing`，导致 400 错误。

**❌ 错误做法**：
```typescript
if (effState !== 'reviewing' && effState !== 'awaiting_resolution') {
  return { body: { error: '当前状态不可发布决议' }, statusCode: 400 }
}
```

**✅ 正确做法**：
```typescript
if (effState !== 'reviewing' && effState !== 'awaiting_resolution' && effState !== 're_reviewing') {
  return { body: { error: '当前状态不可发布决议' }, statusCode: 400 }
}
```

**根因**：`re_reviewing` 语义上等同于新一轮的 `reviewing`，但状态校验没有同步更新。任何允许 `reviewing` 的操作（发布决议、催办等），都应该同时允许 `re_reviewing`。

**检查清单**：以下函数的状态校验都应包含 `re_reviewing`：
- `publishResolution` — 发布决议
- `submitOpinion` — 提交评审意见（已正确）
- `remind` — 催办（已正确）

### ⚠️⚠️ 决议快照增强 — 冻结完整评审全貌（不只是评审人意见）

**需求**：多轮复审时，历史轮次的决议快照只有 `based_on_votes`（评审人意见）远远不够。用户需要看到每轮决策时刻的完整全貌——评审人意见、指标、Checklist、整改工作项——才能追溯"哪轮谁投了不通过，经过整改后又通过了"。

**设计决策（用户确认）**：评审人 Tab 只展示当前轮次意见，历史追溯全部收敛到决议快照。职责清晰，改动更小，语义更正确——快照记录"决策时刻的完整全貌"。

**⚠️ 实现教训 — 不要新增实体字段，复用已有大字段存 JSON**：

v1.21.0 尝试给 `dcp_resolution` 新增 `snapshot_indicators`/`snapshot_checklist`/`snapshot_issues` 三个 text 字段。`resolution.set()` 写入返回成功，但运行时读取这三个字段全部为空——ONES 平台升级后运行时未识别新声明的字段，数据被静默丢弃。前端快照详情显示「指标 0 · Checklist 0 · 整改项 0」。

**✅ 正确实现 — 合并到已有 `based_on_votes` 字段（65535 字节）**：

`based_on_votes` 原来是纯数组（评审人意见），改为 JSON 对象，包含全部 4 类快照数据：

```typescript
await resolution.set(resKey, {
  // ... 其他字段不变 ...
  based_on_votes: JSON.stringify({
    votes: allRvrs.map((r: any) => ({
      reviewer_uuid: r.reviewer_uuid,
      role_name: r.role_name,
      conclusion: r.conclusion || '',
      risk_level: r.risk_level || 'medium',
      opinion_summary: r.opinion_summary || '',
      submitted_at: r.submitted_at || 0,
    })),
    indicators: snapIndicators.map((ind: any) => ({
      indicator_name: tpl?.indicator_name || '',
      current_value: ind.current_value || 0,
      risk_color: ind.risk_color || 'green',
      notes: ind.notes || '',
    })),
    checklist: jsonArr(rv.checklist_json || '[]'),
    issues: snapIssues.map((iss: any) => ({
      issue_number: iss.issue_number || '',
      issue_title: iss.issue_title || '',
      issue_status: iss.issue_status || '',
      linked_by_name: iss.linked_by_name || '',
      locked: iss.locked || '',
    })),
  }),
  // 不新增任何实体字段！
})
```

**前端解析兼容新旧格式**：
```typescript
const raw = JSON.parse(res.based_on_votes)
let votes, indicators, checklist, issues
if (Array.isArray(raw)) {
  // 旧格式：纯数组 = 只有投票数据（旧决议兼容）
  votes = raw; indicators = []; checklist = []; issues = []
} else if (raw && typeof raw === 'object') {
  // 新格式：对象 = { votes, indicators, checklist, issues }
  votes = raw.votes || []; indicators = raw.indicators || []
  checklist = raw.checklist || []; issues = raw.issues || []
}
```

**前端展示 — 共用 SnapshotSections 组件**：

当前轮次快照默认展开，历史轮次快照默认折叠。两者共用同一个 `SnapshotSections` 组件，解析 `based_on_votes` 渲染 4 个表格。

**快照字段设计原则**：
- 材料不快照（跨轮共享，不随轮次变化）
- 整改工作项只快照"决议时刻的状态"（不是"这轮新建了什么"——整改项跨轮复用）
- 指标快照关联模板名称（模板可能被修改，快照需要自包含）
- Checklist 直接存原始 JSON（结构简单，无需精简）
- ★优先复用已有大字段存 JSON 对象，不新增实体字段★（详见 entity-storage-guide.md）

## ⚠️ getReviewDetail 数据源优先级

读取评审人数据时**必须优先查 rvReviewer 实体**，快照仅作兜底。详见 entity-storage-guide.md 中"实体数据 vs JSON 快照"章节。

```typescript
// ✅ 正确
const entityReviewers = await qAll(rvReviewer, v => v.review_uuid === rid)
const snapReviewers = jsonArr(rv.reviewers_json || '[]')
const reviewers = entityReviewers.length > 0 ? entityReviewers : snapReviewers
```

### ⚠️⚠️ 读取侧投影 — 实体未更新时的防御性模式

**根因链**（v1.20.3 实战修复）：`confirmRemediation`/`transitionReview` 进入 `re_reviewing` 时，调用 `qAll(rvReviewer)` 获取实体来重置，但 **`qAll` 可能返回空**（实体尚未可见、10条/页限制等已知问题）。`for` 循环不执行，实体保持旧轮次数据。但快照 `reviewers_json` 已更新（`round_no=newRoundNo, submitted_at=0`）。

```
confirmRemediation → qAll(rvReviewer) 返回空 → for 循环不执行
→ rvReviewer 实体保持 round_no=1, submitted_at=旧值
→ 快照 reviewers_json 已更新为 round_no=2, submitted_at=0
→ getReviewDetail 优先读实体 → 返回旧轮次数据
→ submitOpinion 按 round_no 过滤找不到 reviewer → 404
→ 前端 alreadySubmitted=true → 显示只读旧意见，无法编辑
```

**修复模式 — 读取侧投影**：在所有读取 reviewer 数据的函数中，如果 reviewer 的 `round_no` 不匹配当前轮次，将其 `submitted_at/conclusion/risk_level/opinion_summary` 归零，视为"未提交当前轮次"：

```typescript
// 通用投影函数
function projectReviewersToCurrentRound(reviewers: any[], currentRoundNo: number): any[] {
  return reviewers.map((r: any) => {
    if ((r.round_no || 1) !== currentRoundNo) {
      return {
        ...r,
        submitted_at: 0,
        conclusion: '',
        risk_level: '',
        opinion_summary: '',
        round_no: currentRoundNo,  // 投影到当前轮次
      }
    }
    return r
  })
}
```

**需要投影的 4 个函数**（v1.20.3 验证）：

| 函数 | 位置 | 不投影的后果 |
|---|---|---|
| `getReviewDetail` | 返回 reviewer 数据前 | 前端显示旧轮次意见（只读），无法编辑 |
| `submitOpinion` | 查找 target reviewer 时 | 按 `round_no === currentRoundNo` 过滤 → 404 |
| `publishResolution` | 校验提交要求时 | 旧轮次 submitted_at>0 → 误判"已全部提交" → 决议人看到错误的"待决议" |
| `listMyReviews` | 计算 `isResolutionReady` 时 | 同上，决议人在列表中看不到待决议项 |

**submitOpinion 的特殊处理**：不能按 `round_no` 过滤查找 target reviewer（实体可能还是旧轮次），改为按 `uuid+role` 查找，仅在提交状态检查时考虑 `round_no`：

```typescript
// ❌ 危险 — 实体 round_no 可能还是旧值
const target = all.find(r =>
  r.reviewer_uuid === reviewer_uuid && r.role_name === role_name &&
  (r.round_no || 1) === currentRoundNo  // ← 找不到！
)

// ✅ 正确 — 按 uuid+role 查找，提交检查才考虑 round_no
const target = all.find(r =>
  r.reviewer_uuid === reviewer_uuid && r.role_name === role_name
)
if (target.submitted_at > 0 && (target.round_no || 1) === currentRoundNo) {
  return { error: '该评审人在当前轮次已提交过意见' }
}
// 提交时写入 currentRoundNo，实体自愈
const newData = { ...target, submitted_at: ts, round_no: currentRoundNo, ... }
await rvReviewer.set(target._key, newData)
```

**核心原则**：实体的 `round_no` 不可靠（可能因 `qAll` 返回空而未被重置），不能作为查找条件。读取侧投影 + 写入侧自愈是完整的防御策略。

## ⚠️ transitionReview 中逐个 set 评审人实体 → 500 ServerError

`transitionReview` 进入 `re_reviewing` 状态时需要重置所有评审人的提交状态。**不能**循环 `rvReviewer.set()` 逐个重置——N 个评审人 = N 次 set，加上 `review.set` 和 `writeAudit`（内部 `auditLog.set`），**超出 ONES handler 持久化 ≤2 次 set() 限制**，返回 500 ServerError。

**❌ 危险做法 — 逐个 set 实体**：
```typescript
if (target_state === 're_reviewing') {
  const allReviewers = await qAll(rvReviewer, v => v.review_uuid === rid)
  for (const r of allReviewers) {
    const reset = { ...r, conclusion: '', submitted_at: 0, ... }
    await rvReviewer.set(r._key, reset)  // ← N 次 set！超出 handler 限制 → 500
  }
  extra.reviewers_json = JSON.stringify(resetReviewers)
}
```

**✅ 正确做法 — 只更新快照 JSON（合并到一次 review.set）**：
```typescript
if (target_state === 're_reviewing') {
  const snapRvrs = jsonArr(rv.reviewers_json || '[]')
  const entityRvrs = await qAll(rvReviewer, v => v.review_uuid === rid)
  const allReviewers = entityRvrs.length > 0 ? entityRvrs : snapRvrs
  // 只更新快照 JSON，不逐个 set 实体
  const resetReviewers = allReviewers.map(r => ({
    ...r, conclusion: '', risk_level: 'medium', opinion_summary: '', submitted_at: 0,
  }))
  extra.reviewers_json = JSON.stringify(resetReviewers)
  // checklist 同理：只改 JSON，不逐个 set
  let cl = jsonArr(rv.checklist_json || '[]')
  for (const item of cl) { item.status = 'unchecked'; item.checked_by = ''; item.checked_at = 0 }
  extra.checklist_json = JSON.stringify(cl)
}
// 最终只有一次 review.set + 一次 writeAudit = 2 次 set，在限制内
const stateFields = buildStateTransition(rv, target_state, operator_uuid, reason, extra)
await review.set(rid, { ...rv, ...stateFields })
await writeAudit(rid, operator_uuid, '状态流转', target_state, ...)
```

**⚠️ 必须同时重置实体和快照**：`transitionReview` 和 `confirmRemediation` 进入 `re_reviewing` 时，**不能只更新快照**。`submitOpinion`、`listMyReviews`、`getReviewDetail` 都优先查 `rvReviewer` 实体，只更新快照会导致评审人提交状态未被重置 → 复审后评审人看不到待办、无法重新提交。

**v1.20.0 实战验证的正确做法** — 逐个 `rvReviewer.set()` + 更新快照 + 写入 `round_no`：

```typescript
if (target_state === 're_reviewing') {
  const newRoundNo = ((rv as any).round_no || 1) + 1
  const snapRvrs = jsonArr((rv as any).reviewers_json || '[]')
  const entityRvrs = await qAll(rvReviewer, v => v.review_uuid === rid)
  // 1. 更新快照 JSON（含 round_no）
  const resetReviewers = (entityRvrs.length > 0 ? entityRvrs : snapRvrs).map(r => ({
    ...r, round_no: newRoundNo, conclusion: '', risk_level: '', opinion_summary: '', submitted_at: 0,
  }))
  extra.reviewers_json = JSON.stringify(resetReviewers)
  // 2. 逐个重置 rvReviewer 实体（含 round_no！）
  for (const r of entityRvrs) {
    const { _key, ...rest } = r  // ← 必须剥离 _key，否则 EntityDataValueAttrNotFound
    await rvReviewer.set(r._key, {
      ...rest, round_no: newRoundNo, submitted_at: 0, conclusion: '', risk_level: '', opinion_summary: '',
    })
  }
  // 3. 重置 checklist（JSON 字段，合并到 review.set）
  let cl = jsonArr((rv as any).checklist_json || '[]')
  for (const item of cl) { item.status = 'unchecked'; item.checked_by = ''; item.checked_at = 0 }
  extra.checklist_json = JSON.stringify(cl)
}
```

**关于 handler set() 限制**：之前文档说 handler ≤2 次 set()，但 v1.20.0 实测中 4 个评审人逐个 `rvReviewer.set()` + 1 次 `review.set` + 1 次 `writeAudit`（auditLog.set）= 6 次 set 没有报 500。可能限制只对同一实体生效，或限制更高。如果评审人很多（>20）仍建议用 `batchSet`。

### ⚠️⚠️ batchSet 需要 `as any` 类型断言 + recallReview 同样受影响

**v1.24.0 实战发现**：`batchSet` 方法**不在 `ones.d.ts` 类型定义中**。直接调用 `entity.batchSet(items)` 会 TypeScript 编译报错 `Property 'batchSet does not exist`。必须用 `as any` 断言：

```typescript
// ❌ 编译报错 — ones.d.ts 没有 batchSet 类型定义
await rvReviewer.batchSet(batchItems)

// ✅ 正确 — as any 绕过类型检查
await (rvReviewer as any).batchSet(batchItems)
```

**batchSet 参数格式**：`{ key: string, value: Record<string, any> }[]`，与 `set(key, value)` 拆分为数组元素。

**v1.24.0 确认受影响的 3 个函数**（全部从循环 `set()` 改为 `batchSet`）：
- `recallReview` — 撤回评审时重置评审人提交状态（★v1.24.0 新增★，之前文档只提了 transitionReview/confirmRemediation）
- `transitionReview` — 进入 re_reviewing 时重置评审人
- `confirmRemediation` — 整改确认发起复审时重置评审人

**recallReview 500 根因**：撤回时循环 `rvReviewer.set()` + `review.set` + `writeAudit`，评审人多时超出 handler 限制 → `{"code":500,"errcode":"ServerError"}`。改为 `batchSet` 后一次批量写入，不再触发限制。

**正确模板**（三个函数共用）：
```typescript
const entityRvrs = await qAll(rvReviewer, (v: any) => v.review_uuid === rid)
const batchItems = entityRvrs.map((r: any) => {
  const { _key, ...rest } = r  // ← 必须剥离 _key
  return {
    key: r._key,
    value: { ...rest, /* 重置字段 */ submitted_at: 0, conclusion: '', ... }
  }
})
if (batchItems.length > 0) {
  await (rvReviewer as any).batchSet(batchItems)
}
```

## ⚠️⚠️ 复审（re_reviewing）前端 useState 陈旧数据陷阱

**Bug 模式**：评审单进入 `re_reviewing` 后，后端已重置评审人的 `submitted_at=0`、`conclusion=''`。但前端 `ReviewerWorkspace` 组件用 `useState` 初始化 `opinionForm`，只在组件**首次挂载**时读取 `myReviewer` 数据。如果 React 复用组件实例（用户从列表点入详情页，组件没有卸载重建），`useState` 保留上一轮的旧值。

**症状**：复审后评审人看到上一轮的评审意见（只读展示），无法编辑，无法重新提交。

**❌ 问题代码**：
```tsx
const myReviewer = reviewers.find((r: any) => r.reviewer_uuid === currentUser.uuid)
const alreadySubmitted = !!(myReviewer?.submitted_at > 0)
const [opinionForm, setOpinionForm] = useState({
  conclusion: myReviewer?.conclusion || '',    // ← 只在首次挂载时读取
  opinion_summary: myReviewer?.opinion_summary || '',
})
```

**✅ 修复方案 1 — key 强制重建组件**（推荐）：
```tsx
// 父组件渲染时，用 review_uuid + round_no 作为 key
<ReviewerWorkspace
  key={`${data.review.review_uuid}_r${data.review.round_no || 1}`}
  data={data}
  // ...
/>
```
轮次变化时 key 改变 → React 销毁旧组件、创建新组件 → `useState` 重新初始化。

**✅ 修复方案 2 — useEffect 同步**：
```tsx
useEffect(() => {
  setOpinionForm({
    conclusion: myReviewer?.conclusion || '',
    risk_level: myReviewer?.risk_level || 'medium',
    opinion_summary: myReviewer?.opinion_summary || '',
  })
}, [myReviewer?.submitted_at, myReviewer?.round_no])
```

**注意**：方案 1 更可靠——方案 2 依赖 `useEffect` 依赖数组正确触发，如果 `myReviewer` 对象引用未变（同一实体但字段被重置），`useEffect` 可能不触发。

**同时修复 `alreadySubmitted` 判断**：
```tsx
// 必须按当前轮次判断是否已提交
const currentRoundNo = rv.round_no || 1
const myRoundNo = myReviewer?.round_no || 1
const alreadySubmitted = !!(myReviewer?.submitted_at > 0 && myRoundNo === currentRoundNo)
```

如果不加 `myRoundNo === currentRoundNo` 判断，复审后 `submitted_at` 虽然被重置为 0，但如果实体查询返回了旧轮次的数据（或时序问题），`alreadySubmitted` 可能为 true，导致只读展示。

## 复审设计决策 — 全员复审 vs 选择性复审

**场景**：整改完成后发起复审，谁需要重新提交评审意见？

| | 全员复审 | 选择性复审 |
|---|---|---|
| 谁重新提交 | 所有评审人 | 只有创建整改项的评审人 |
| 决议人 | 重新发布决议 | 重新发布决议 |
| 优点 | 简单、完整、符合IPD规范 | 轻量，减少不必要工作 |
| 缺点 | 投"通过"的人也要再投 | 逻辑复杂，边界模糊 |

**推荐：全员复审**。理由：
1. 整改改的是被评审对象本身，可能影响整体结论，所有评审人都应确认
2. IPD/DCP 实践中复审就是一轮新评审，所有利益相关方重新评估
3. 逻辑简单可靠——"所有人都重新提交"比"部分人重新提交"不易出错
4. 决议人同样需要重新决议——看到所有复审意见后综合判断

**完整闭环**：
```
Round 1: 评审人A（有条件通过→创建整改项）, 评审人B（通过）
  → 决议人：有条件通过（快照R1永久保留）
  → 整改中 → 整改项全部完成 → 决议人确认

Round 2（复审）:
  评审人A：看到整改项已完成 → 重新提交（通过）
  评审人B：看到整改内容 → 重新提交（通过）
  决议人：看到所有复审意见 → 发布新决议（通过）（快照R2）
  → 评审完成
```

## ⚠️⚠️ 提交评审意见后冻结 Checklist 和整改项（post-submission freeze）

评审人提交意见后，其评审结论已"封存"，Checklist 和整改项作为评审依据应同步冻结。决议人（publisher 角色）不受冻结限制——决议人需要能创建整改项（conditional_pass/rework 决议需要）。

### 后端校验（3 处）

**checkChecklist** — 已提交意见的评审人不可再操作 checklist：
```typescript
const myReviewer = snapReviewers.find(r => r.reviewer_uuid === reviewer_uuid)
if (!myReviewer) return 403
// 已提交评审意见的评审人不可再操作 checklist
const _chkRoundNo = (rv as any).round_no || 1
if (myReviewer.submitted_at > 0 && (myReviewer.round_no || 1) === _chkRoundNo) {
  return { body: { error: '已提交评审意见，不可再修改 Checklist' }, statusCode: 400 }
}
```

**linkIssue** — 整改项关联：已提交意见的非决议人不可再关联：
```typescript
if (linkType === 'remediation' && rv && linked_by) {
  const isPublisher = await isPublisherRole(rv, linked_by)
  if (!isPublisher) {
    let allRvrs = await qAll(rvReviewer, v => v.review_uuid === rid)
    if (allRvrs.length === 0) allRvrs = jsonArr(rv.reviewers_json || '[]')
    const me = allRvrs.find(r => r.reviewer_uuid === linked_by)
    if (me && me.submitted_at > 0 && (me.round_no || 1) === currentRoundNo) {
      return { body: { error: '已提交评审意见，不可再关联整改工作项' }, statusCode: 400 }
    }
  }
}
```

**createIssue** — 同上校验，用 `linked_by` 字段判断创建者身份。

### isPublisherRole() 辅助函数

判断某个 user_uuid 是否是本评审的决议发布角色，用于冻结豁免：
```typescript
async function isPublisherRole(rv: any, userUuid: string): Promise<boolean> {
  const _rvType = rv.review_type || 'dcp'
  const _rule = await getResolutionRuleByType(_rvType)
  const _pubRole = getPublisherRole(_rule)
  if (!_pubRole) return false
  const rid = rv.review_uuid
  let allRvrs = await qAll(rvReviewer, v => v.review_uuid === rid)
  if (allRvrs.length === 0) allRvrs = jsonArr(rv.reviewers_json || '[]')
  const me = allRvrs.find(r => r.reviewer_uuid === userUuid)
  return !!(me && me.role_name === _pubRole)
}
```

### 前端控制

**ChecklistPanel** — 增加 `alreadySubmitted` prop，控制只读：
```tsx
const isReadOnly = isDone || alreadySubmitted
// cursor: isReadOnly ? 'default' : 'pointer'
// onClick: if (!isReadOnly) toggleCheck(...)
```

**整改项创建区域** — 已提交时隐藏创建表单，显示提示（决议人除外）：
```tsx
{alreadySubmitted && !canPublish ? (
  <div>已提交评审意见，不可再创建整改项</div>
) : (
  <> {/* 创建表单 */} </>
)}
```

### Checklist 全部完成才能提交意见

`submitOpinion` 后端 + 前端预检：**所有** checklist 项必须已勾选（pass/fail），不能有 unchecked。★v1.24.0 变更：从"当前用户角色"改为"所有项"——checklist 是全局评审清单，需全员完成所有项后才可提交意见★：
```typescript
// 后端 submitOpinion
const cl = jsonArr(rv.checklist_json || '[]')
if (cl.length > 0 && cl.some(c => !c.status || c.status === 'unchecked')) {
  const names = cl.filter(c => !c.status || c.status === 'unchecked')
    .map(c => `${c.role_name}: ${c.item_text}`).join('、')
  return { body: { error: `请先完成所有 Checklist 勾选后再提交评审意见，未勾选项：${names}` }, statusCode: 400 }
}
```

### 边界处理

- **撤回后解冻**：撤回到 draft 状态时 `submitted_at` 归零，限制自然解除
- **多轮复审**：按 `round_no` 判断当前轮次是否已提交，新轮次重新可操作
- **决议人创建整改项**：决议人发布 conditional_pass/rework 决议时，整改项非必填（评审人已创建的可能足够），按需追加

### ⚠️⚠️ 决议人视角展示全部整改项 — 异步 canPublish 渲染问题

**Bug 模式**：决议人进入决议工作台后看不到全部整改项（只看到自己创建的），因为整改项列表过滤用了 `canPublish`，而 `canPublish` 依赖 `resolutionRule` state（异步从 API 加载）。首次渲染时 `resolutionRule` 为 null → `canPublish = false` → 列表只显示自己的。

**❌ 第一方案 — 同步兜底失败**：尝试用 `data.resolution_rule`（后端未返回）+ 硬编码 fallback 角色名（`IPMT代表`/`技术负责人`）做同步判断。如果用户配置的角色名与硬编码不同，判断错误。

**❌ 更隐蔽的问题 — `_isPublisherSync` 命名冲突**：为避免与异步 `canPublish` 重复声明，用了不同变量名 `_isPublisherSync`，但 `issues` 变量在组件顶部一次性计算，后续不再更新。即使 `canPublish` 异步变 true，`issues` 已经用 false 过滤过了。

**✅ 正确做法 — 渲染时动态选择**：不在组件顶部预计算 `issues`，而是在渲染处用 `canPublish` 动态选择数组：
```tsx
// 组件顶部只定义基础数组
const allIssues = data.linked_issues || []
const myIssues = allIssues.filter((iss: any) => iss.linked_by === currentUser.uuid)

// 渲染处动态选择 — React 重渲染时 canPublish 已更新
const displayIssues = canPublish ? allIssues : myIssues
<h4>{canPublish ? '整改项' : '我的整改项'}（{displayIssues.length}个）</h4>
{displayIssues.map((iss: any) => ...)}
```

**核心原则**：依赖异步 state（`canPublish`、`resolutionRule`）的渲染逻辑，不能在组件顶部用 `useState` 或 `const` 预计算后\"固化\"。必须在 JSX 渲染处动态引用，让 React 重渲染时自动更新。`resolutionRule` 通常在组件挂载后几百毫秒内加载完成，用户几乎无感知。

### ⚠️⚠️ UI 布局重排 — 评审意见汇总提取 + 发布决议移至底部

用户反馈评审意见汇总嵌在发布决议交互框内不便于参考。调整布局结构：

**调整前**：材料 → 指标 → Checklist → 评审意见表单 → [决议区块(含评审意见汇总+发布决议)] → 整改项

**调整后**：材料 → 指标 → Checklist → 评审意见汇总(独立card) → 评审意见表单 → 整改项 → [决议区块(发布决议/决议状态)]

**实现要点**：
1. 评审意见汇总提取为独立 `<div style={S.card}>`，与材料/指标/Checklist 同级
2. 决议区块（IIFE `{(() => { ... })()}`）整体从评审意见表单后移到整改项之后
3. 决议区块内删除重复的评审意见汇总（已有独立 card），保留已发布决议快照中的投票快照展示（历史数据，不是实时汇总）
4. 大规模 JSX 块移动用 `execute_code` + `sed -n` 提取 + `write_file` 重组，不用 `patch`（大块替换容易丢行/转义腐蚀）

## ⚠️ 通知对象 — 合并所有利益相关方（去重）

状态流转通知常遗漏部分利益相关方。**规则**：通知对象应包含所有与当前状态变更相关的角色，用 `Set` 去重。

**典型场景 — 整改项全部完成**：

```typescript
// ❌ 只通知决议人，发起人不知道整改已完成
const publisherUUID = resolutions[0]?.published_by || (rv as any).creator_uuid || ''
sendNotification(..., [publisherUUID])

// ✅ 通知决议人 + 评审发起人（去重）
const publisherUUID = resolutions[0]?.published_by || ''
const creatorUUID = (rv as any).creator_uuid || ''
const notifyTargets = [...new Set([publisherUUID, creatorUUID].filter(Boolean))] as string[]
if (notifyTargets.length > 0) {
  sendNotification(..., notifyTargets)
}
```

**注意**：不要用 `||` fallback 模式（`publisherUUID || creatorUUID`）——当 `publisherUUID` 存在时 `creatorUUID` 被跳过。必须用数组合并 + `Set` 去重，确保所有相关方都收到通知。

**已知需要通知多方的场景**：
- 整改项全部完成 → 通知决议人 + 评审发起人
- 决议发布 → 通知创建者 + 所有评审人（排除发布人自己）
- 整改确认（工作项锁定）→ 通知整改项负责人

## ⚠️⚠️ confirmRemediation 必须实时查询工作项状态，不能依赖快照

**Bug 模式**：`confirmRemediation` 校验整改项是否完成时，检查的是 `issue_status !== 'done'`——这是 `onIssueStatusChanged` 事件 handler 写入的**快照标记值**，不是实时状态。如果事件没触发（handler 未配置、插件升级期间状态变更、事件丢失等），即使工作项实际已完成，`issue_status` 仍然是 `'open'`，校验失败。

**用户反馈**："未完成检查的是状态类型而不是状态吧？"——状态名是可变的（不同项目可能自定义状态名），应该检查状态**类型/分类**（category=2 表示已完成），而非比较状态名字符串。

**❌ 错误做法 — 只看快照字段**：
```typescript
const notDone = items.filter((v: any) => v.issue_status !== 'done')
```

**✅ 正确做法 — 校验前实时同步每个工作项的状态**：
```typescript
// 1. 实时查询每个工作项的状态
if (tuid) {
  for (const item of items) {
    try {
      const res = await OPFetch(
        `/project/api/project/team/${tuid}/tasks/${item.issue_uuid}`,
        { method: 'GET', teamUUID: tuid }
      ) as any
      const statusName = res?.status?.name || res?.data?.status?.name || ''
      const statusID = res?.status?.id || res?.data?.status?.id || ''
      if (statusName) {
        // checkStatusIsDone 查 GraphQL status.category===2，兜底关键词匹配
        const isDone = await checkStatusIsDone(tuid, statusID, statusName)
        if (item.issue_status !== (isDone ? 'done' : statusName)) {
          await linkedIssue.set(item._key, { ...item, issue_status: isDone ? 'done' : statusName })
        }
      }
    } catch {}
  }
}

// 2. 重新读取同步后的数据
const syncedItems = await qAll(linkedIssue, v => v.review_uuid === rid && v.link_type === 'remediation')

// 3. 校验
const notDone = syncedItems.filter((v: any) => v.issue_status !== 'done')
```

**核心原则**：任何依赖工作项状态做业务决策的地方（confirmRemediation、refreshRemediationStatus），都必须先通过 `OPFetch` 实时查询，用 `checkStatusIsDone` 判断状态类型。快照字段（`issue_status`）只是缓存，不能作为校验依据。

**已知需要实时查询的场景**：
- `confirmRemediation` — 确认整改完成前校验
- `refreshRemediationStatus` — 手动刷新按钮（已正确实现）
- `onIssueStatusChanged` — 事件 handler（是写入快照的源头，不需要实时查）

### ⚠️⚠️ OPFetch 从插件后端完全不可达 — 改用前端浏览器 sync 模式

**v1.23.0–v1.24.0 实战确认**（demo688 v3.14.0）：`OPFetch` 从插件后端调 ONES 内部 API **所有路径全部返回 404**（`project`、`ones-project`、`items`、`tasks`、`graphql` 等）。这不是代码 bug，是平台限制——插件沙箱发出的网络请求到不了 ONES 内部 API。前端浏览器 `fetch` 能通是因为携带用户 cookie 走浏览器网络栈。

**影响**：`confirmRemediation`/`transitionReview` 中的 OPFetch 实时查询全部失败（catch 吞错误），整改项状态校验依赖过期的实体快照。

**✅ 正确做法 — 前端浏览器 sync → 后端 API 更新实体**：

1. **新增后端 API** `POST /review/:review_uuid/remediation/sync`：接收前端传来的 `[{issue_uuid, status_name, status_id, is_done}]`，更新 `linkedIssue` 实体。全部完成时通知决议人+创建者。
2. **前端浏览器 GraphQL 查询**（详见 `references/work-item-api-guide.md`）：用 `items/graphql` 批量查工作项状态（含 `status.category`），调 sync API。★v1.23.1 确认：必须用 variables 格式（`{ query, variables: { filter: { uuid_in: [...] } } }`），category 是字符串 `"done"` 不是数值 2★。
3. **触发时机**：进入工作项 tab 自动同步、手动刷新、发起复审前、确认整改前、发布决议前。

**★v1.23.1 实战教训 — 前端同步必须在所有依赖整改项状态的操作前调用**：

v1.23.0 只在进入 tab 和手动刷新时同步，但 `handleStartReReview`/`handleConfirmRemediation`/`handlePublishResolution` 没有前置同步——用户直接点"发起复审"时实体还是旧状态，后端校验失败返回"仍有 N 个整改项未完成"。v1.23.1 在这三个函数的 `try` 块开头都加了 `await syncRemediationFromBrowser()`。

**后端 confirmRemediation/transitionReview 中的 OPFetch 保留但 catch 兜底**——由于前端 sync 在前，实体已有最新状态，后端 OPFetch 失败不影响逻辑（catch 中跳过，用已同步的实体数据校验）。

## ⚠️ patch replace_all=true 跨函数污染

使用 `patch` 工具的 `replace_all=true` 时，如果替换的字符串（如 `items`）在文件中多处出现，会**跨函数替换**，导致不相关函数中的变量名被改掉。

**实际案例**：`confirmRemediation` 中把 `items` 改为 `syncedItems`，用 `replace_all=true` 导致 `onIssueStatusChanged` 函数中的 `for (const item of items)` 也被替换为 `syncedItems`，但该函数没有 `syncedItems` 变量 → 编译错误 `TS2448: Block-scoped variable 'syncedItems' used before its declaration`。

**规则**：替换通用变量名（`items`、`data`、`result` 等）时，**不要用 `replace_all=true`**。用带上下文的唯一匹配逐个替换，或用 `replace_all=false` + 足够的上下文行确保唯一性。

## ⚠️⚠️ ONES 工作项 field_uuid 映射 — field004 是负责人

创建工作项（`tasks/add3`）时**负责人字段是 `field004`**，不是 `field008`。用错会导致工作项创建成功但后续 ONES 原生操作返回 500。详见 `references/work-item-api-guide.md`。

## ⚠️ JSX IIFE 条件渲染 — 在 IIFE 内部 return null，不要用 && 包裹

条件渲染 JSX IIFE `{(() => { ... })()}` 时，不能 `{(cond) && ({(() => {...})()})}`（Babel 报 `Unexpected token`）。正确做法是 IIFE 内部 `return null`。

```tsx
// ❌ 错误 — Babel 解析失败
{(canPublish || isResolutionMode) && (
  {(() => { ... })()}
)}

// ✅ 正确 — IIFE 内部 return null
{(() => {
  if (!canPublish && !isResolutionMode) return null
  // ... 正常逻辑
})()}
```

移除条件包裹时，末尾多出的 `)}` 闭合括号必须一并删除，否则编译报 `Unexpected token`。

## ⚠️ 重构删除代码块时检查变量引用

删除代码块时，必须检查该块中定义的变量是否被块外引用。用 `search_files` 搜索每个 `const`/`let` 变量名确认无块外引用。

**事故案例**：删除 `_isPublisherSync` 同步判断块时误删了同区域的 `_rvReviewType` 变量定义，但该变量在 `useEffect` 中被引用 → 运行时 `ReferenceError: _rvReviewType is not defined` → 白屏。用户提供了 HAR 和控制台错误才快速定位。

## API 设计

```yaml
# plugin.yaml
- type: external
  methods: [POST]
  url: /team/:teamUUID/dcp/review/:review_uuid/transition
  function: transitionReview
- type: external
  methods: [GET]
  url: /team/:teamUUID/dcp/review/:review_uuid/state
  function: getReviewState
- type: external
  methods: [GET]
  url: /team/:teamUUID/dcp/review/:review_uuid/rounds
  function: getReviewRounds
```

`getReviewDetail` 返回中增加 `effective_state`、`state_history`、`available_transitions`，前端可直接用于时间线渲染和流转按钮控制。
