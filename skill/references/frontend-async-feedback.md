# ONES 插件前端异步操作交互反馈

## 问题 1：异步操作无 loading/toast → 用户误以为卡顿

所有异步操作（提交意见、发布决议、撤回、状态流转等）**必须**有即时反馈。

### 常见遗漏

1. 点击按钮后**不禁用按钮**（用户可重复点击）
2. 操作进行中**无 loading 文字**
3. 操作成功后**无 toast/提示**
4. `onRefresh()` 刷新数据有空窗期（旧 UI 停留 1-2 秒）

### 标准模式

```tsx
const [submitting, setSubmitting] = useState(false)
const [toast, setToast] = useState('')

async function handleSubmit() {
  setSubmitting(true); setMsg('')
  try {
    await api.submitOpinion(rid, formData)
    setToast('✅ 评审意见已提交')
    setTimeout(() => setToast(''), 3000)
    onRefresh()
  } catch (e: any) { setMsg(e.message || '提交失败') }
  finally { setSubmitting(false) }
}

<button onClick={handleSubmit} disabled={submitting}>
  {submitting ? '提交中…' : '提交评审意见'}
</button>
{toast && <div style={{ /* green toast styles */ }}>{toast}</div>}
```

### 关键要素

- `disabled={submitting}` — 防重复点击
- 按钮文字随状态变化
- 成功后短暂 toast（3 秒自动消失）
- `finally` 中重置 loading 状态

### 反面案例（v1.18.0 工作台 submitOpinion）

```tsx
// ❌ 无 loading、无 toast、不禁用按钮
async function submitOpinion() {
  setOpinionMsg('')
  try {
    await callApi(`/dcp/review/${rv.review_uuid}/opinion`, 'POST', opinionForm)
    onRefresh()  // ← 用户看不到任何反馈
  } catch (e: any) { setOpinionMsg(e.message) }
}
```

## 问题 2：IIFE 条件渲染返回 undefined → 空白页

用 IIFE `{(() => { if (cond) return <JSX/> })()}` 渲染时，条件 false 返回 `undefined` → 页面空白。

### 典型场景

决议面板用 `if (canPublishResolution)` 渲染表单，但 `canPublishResolution` 依赖异步加载的 `resolutionRule`，配置未加载时为 null → 条件 false → 空白。

### 修复

IIFE 必须有兜底 return：

```tsx
{(() => {
  if (!resolutionRule) return <div style={{ padding: 16, color: '#999' }}>加载配置中…</div>
  if (res) return <PublishedResolution res={res} />
  if (canPublishResolution) return <PublishForm />
  return <div style={{ padding: 16, color: '#999' }}>当前不可发布决议</div>  // ← 兜底
})()}
```

### 规则

IIFE 条件渲染**必须有 else 分支或兜底 return**。不能让任何路径走到隐式 `undefined`。

## 问题 3：工作台看不到其他评审人已提交的意见

评审工作台 `ReviewerWorkspace` 组件只展示当前用户的评审意见表单（"我的评审意见"区域），**没有展示其他评审人的提交结果**。

### 根因

- `reviewers` 数组中有所有评审人的数据（包括 `conclusion`、`submitted_at`、`opinion_summary`）
- 但 UI 只渲染了 `myReviewer`（当前用户）的意见
- 其他评审人的意见需要单独渲染一个"评审意见汇总"表格

### 修复

在"我的评审意见"区域下方，增加其他评审人意见汇总（非决议模式才展示）：

```tsx
{!isResolutionMode && reviewers.filter(r => r.submitted_at > 0).length > 0 && (
  <div style={S.card}>
    <h4 style={S.sectionTitle}>评审意见汇总</h4>
    <table style={S.table}>
      <thead><tr>
        <th style={S.th}>角色</th><th style={S.th}>结论</th>
        <th style={S.th}>风险</th><th style={S.th}>意见</th>
      </tr></thead>
      <tbody>
        {reviewers.filter(r => r.submitted_at > 0).map((r, i) => (
          <tr key={i}>
            <td style={S.td}>{r.role_name}</td>
            <td style={S.td}>{conclusionLabel(r.conclusion)}</td>
            <td style={S.td}>{r.risk_level}</td>
            <td style={S.td}>{r.opinion_summary || '—'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
)}
```

**注意**：决议人看到的"评审意见汇总（投票快照）"来自 `data.resolution.based_on_votes`（决议发布时的快照），不是实时评审人数据。在决议发布前，决议人需要看到实时提交状态。
