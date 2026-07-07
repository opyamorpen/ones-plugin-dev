# ReviewerWorkspace Pattern — 评审人独立工作台

## 场景

在 ONES 插件中，区分**提交人（submitter）**和**评审人（reviewer）**两种角色视角：
- 提交人需要管理视图：编辑材料、指标、评审人、生成决议
- 评审人需要专用工作台：查看材料/指标（只读）+ 提交意见 + 关联工作项

## 实现方案：条件 Tab + 默认首页签

在同一个 `ReviewDetail` 组件中，通过条件渲染实现双模式：

```tsx
const TABS: { key: TabKey; label: string; badge?: number }[] = [
  // 管理视图 tabs（所有状态可见）
  { key: 'materials', label: '📋 评审资料' },
  { key: 'reviewers', label: '👥 评审人与意见' },
  { key: 'issues', label: '🔗 关联工作项' },
  { key: 'resolution', label: '📄 决议快照' },
  { key: 'audit', label: '📝 审计日志' },
]

// 评审中状态：评审工作台作为首页签
if (isReviewing) {
  TABS.unshift({ key: 'workspace', label: '📝 评审工作台' })
}

// 默认 Tab：评审中 → 工作台，否则 → 管理视图
const [activeTab, setActiveTab] = useState<TabKey>(
  rv.status === 'reviewing' ? 'workspace' : 'materials'
)
```

## ReviewerWorkspace 组件结构

一屏到底的评审人工作区，整合四个区块：

```
┌─ 📋 评审资料（只读表格）─────────────────┐
│  材料名称 │ 责任角色 │ 必交 │ 状态 │ 附件 │
├─ 📊 关键指标（只读 + 风险着色）─────────┤
│  指标 │ 单位 │ 黄 │ 红 │ 当前值 │ 风险  │
├─ ✍️ 我的评审意见 ────────────────────────┤
│  UserPicker(用户) │ 角色选择(标注已提交) │
│  结论下拉 │ 风险等级下拉                │
│  意见摘要 textarea                     │
│  [提交评审意见]                         │
├─ 🔗 关联工作项 ─────────────────────────┤
│  已关联列表                             │
│  [+ 新建工作项（跳转 ONES）]             │
│  手工关联表单（UUID + 编号 + 标题 + 类型）│
└─────────────────────────────────────────┘
```

## 关键设计决策

### 1. UserPicker 用于评审人自识别
不依赖 ONES 自动识别当前用户 — 评审人通过 UserPicker 搜索并选择自己。

### 2. 角色选择标注已提交状态
```tsx
<select>
  {reviewers.map(r => (
    <option value={r.role_name}>
      {r.role_name}{r.submitted_at > 0 ? ' (已提交)' : ''}
    </option>
  ))}
</select>
```

### 3. 工作项创建保留跳转 + 手工录入双通道
- 「新建工作项」→ `window.parent.location.href` 跳转到 ONES 原生创建页
- 手工关联 → UUID/编号/标题/类型 表单字段

### 4. onRefresh 刷新整页数据
提交意见或关联工作项后调用 `onRefresh()`，重新拉取 `getReviewDetail`，表格和提交状态自动更新。

## 管理视图 vs 评审工作台

| | 管理视图（提交人） | 评审工作台 |
|---|---|---|
| 可见状态 | draft / reviewing / completed | reviewing only |
| 材料 | 可编辑状态 + 上传文件 | 只读 |
| 指标 | 可编辑值 | 只读 + 风险着色 |
| 评审意见 | 所有人意见清单 | 本人提交表单 |
| 工作项 | 管理关联 | 查看 + 新建/关联 |
| 决议/审计 | 完整访问 | 不可见（管理 Tab 里） |

## ★ 详情打开模式 detailMode（v1.16.1）

评审工作台有三个 Tab：待我评审、待我决议、已办。从不同 Tab 进入详情页时，页面应展示不同的首屏内容：

| 入口 Tab | detailMode | 详情页行为 |
|---|---|---|
| 待我评审 | `'review'` | 展示"我的评审意见"填写表单 |
| 待我决议 | `'resolution'` | **隐藏**"我的评审意见"，直接展示"发布决议"表单 |
| 已办 | `'readonly'` | 只读模式 |

### 实现要点

1. **父组件维护 detailMode 状态**，`openReview(rv, mode)` 传入模式：
```tsx
const [detailMode, setDetailMode] = useState<'review' | 'resolution' | 'readonly'>('review')

async function openReview(rv: any, mode?: 'review' | 'resolution' | 'readonly') {
  const data = await callApi(`/dcp/review/${rv.review_uuid}`)
  setSelected(data)
  if (mode) setDetailMode(mode)
}
```

2. **列表行点击按 Tab 自动传 mode**：
```tsx
<tr onClick={() => openReview(r, myTab === 'pending' ? 'review' : myTab === 'resolution' ? 'resolution' : 'readonly')}>
```

3. **"去发布决议"按钮显式传 `'resolution'`**：
```tsx
<button onClick={(e) => { e.stopPropagation(); openReview(r, 'resolution') }}>去发布决议</button>
```

4. **返回列表时重置 mode**：`onBack={() => { setSelected(null); setDetailMode('review'); init() }}`

5. **详情组件接收 mode prop**，条件渲染：
```tsx
const isResolutionMode = mode === 'resolution'

// 决议模式下隐藏评审意见表单
{!isResolutionMode && (
  <div style={cardStyle}>我的评审意见表单...</div>
)}
```

### ★ 前端 resolutionReady 必须与后端 isResolutionReady 一致

**问题**：列表页 `resolution_pending` 用后端 `isResolutionReady` 判断，但详情页如果自己写一套 `allSubmitted = reviewers.every(r => r.submitted_at > 0)` 判断，两边逻辑会分叉——列表显示"待决议"但详情页不展示发布表单。

**解决**：前端复用后端 `isResolutionReady` 的完整逻辑（排除决议角色 + 按 `submitRequirement.mode` 判断）：

```tsx
const resolutionReady = (() => {
  if (!resolutionRule) return false
  const publisherRole = resolutionRule.publisher?.role || ''
  const frontReviewers = publisherRole ? reviewers.filter(r => r.role_name !== publisherRole) : reviewers
  const submitMode = resolutionRule?.submitRequirement?.mode || 'must_vote_roles'
  if (submitMode === 'publisher_only') return true
  if (submitMode === 'all_reviewers') {
    return frontReviewers.length > 0 && frontReviewers.every(r => r.submitted_at > 0)
  }
  if (submitMode === 'vote_scope_roles') {
    // 解析 voteScope role names，检查 scopeReviewers 全部提交
  }
  // must_vote_roles（含 must_vote || has_veto）
  const mustVoteNames = configRoles.filter(r => r.must_vote || r.has_veto).map(r => r.role_name)
  const mustReviewers = frontReviewers.filter(r => mustVoteNames.includes(r.role_name))
  return mustReviewers.length > 0 && mustReviewers.every(r => r.submitted_at > 0)
})()

const canPublishResolution = canPublish && rv.status === 'reviewing' && resolutionReady && !data.resolution
```

**规则**：详情页的 `canPublishResolution` 判断条件必须与列表页 `resolution_pending` 完全一致。不要用简化的 `allSubmitted`——决议人不参与前置评审提交，用 `allSubmitted` 会导致决议人未提交时永远 `false`。详见 `references/config-schema-migration.md` 的 `isResolutionReady` 章节。
