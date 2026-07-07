# 评审生命周期锁定模式

> 相关模式：`references/material-state-gating-pattern.md`（材料状态门控——发起评审后材料锁定，整改期间追加式上传）。
> 本模式覆盖的是 checklist/整改项的操作锁定，材料文件的可变性控制见上述引用。

## 问题场景

评审人提交评审意见后，其评审结论已"封存"。此时 checklist 勾选和整改工作项创建应被冻结，防止修改评审依据。

## 完整锁定规则

| 操作 | 锁定条件 | 豁免角色 |
|------|----------|----------|
| checklist 勾选/取消 | 评审人已提交意见（当前轮次 `submitted_at > 0`） | 决议发布角色（不提交普通评审意见） |
| 整改工作项创建/关联 | 同上 | 决议发布角色（conditional_pass/rework 决议要求整改项存在） |
| 提交评审意见 | checklist 未全部完成勾选 | 无（所有非决议评审人都必须先完成 checklist） |

## 后端实现要点

### 1. submitOpinion — 前置校验 checklist 全部完成

提交评审意见前，从 `checklist_json` 读取当前角色对应的检查项，验证全部 `status !== 'unchecked'`（pass/fail 都算完成）。错误信息列出未勾选项的名称，方便用户定位。

```typescript
// submitOpinion 中，在 conditional_pass 校验后、写入前
const cl = jsonArr((rv as any).checklist_json || '[]')
const myChecklistItems = cl.filter((c: any) => c.role_name === role_name)
if (myChecklistItems.length > 0) {
  const uncheckedItems = myChecklistItems.filter((c: any) => !c.status || c.status === 'unchecked')
  if (uncheckedItems.length > 0) {
    const names = uncheckedItems.map((c: any) => c.item_text || c.template_id).join('、')
    return { body: { error: `请先完成所有 Checklist 勾选后再提交评审意见，未勾选项：${names}` }, statusCode: 400 }
  }
}
```

### 2. checkChecklist — 已提交后拒绝勾选

```typescript
// checkChecklist 中，权限校验后、更新前
if (myReviewer.submitted_at > 0 && (myReviewer.round_no || 1) === currentRoundNo) {
  return { body: { error: '已提交评审意见，checklist 不可再修改' }, statusCode: 400 }
}
```

### 3. linkIssue / createIssue — 已提交后拒绝创建整改项（决议人豁免）

抽出一个可复用的 `isPublisherRole(rv, userUuid)` 辅助函数，在 `linkIssue` 和 `createIssue` 中共用：

```typescript
// 判断某个 user_uuid 是否是本评审的决议发布角色
async function isPublisherRole(rv: any, userUuid: string): Promise<boolean> {
  const _rvType = (rv as any).review_type || 'dcp'
  const _rule = await getResolutionRuleByType(_rvType)
  const _pubRole = getPublisherRole(_rule)
  if (!_pubRole) return false
  const rid = (rv as any).review_uuid
  let allRvrs = await qAll(rvReviewer, (v: any) => v.review_uuid === rid)
  if (allRvrs.length === 0) allRvrs = jsonArr((rv as any).reviewers_json || '[]')
  const me = allRvrs.find((r: any) => r.reviewer_uuid === userUuid)
  return !!(me && me.role_name === _pubRole)
}

// linkIssue 中（linkType === 'remediation' 时校验）：
if (linkType === 'remediation' && rv && linked_by) {
  if (!await isPublisherRole(rv, linked_by)) {
    const me = allRvrs.find(r => r.reviewer_uuid === linked_by)
    if (me && me.submitted_at > 0 && (me.round_no || 1) === currentRoundNo) {
      return { body: { error: '已提交评审意见，不可再关联整改工作项' }, statusCode: 400 }
    }
  }
}

// createIssue 中（title 校验后）：
const linkedBy = b.linked_by || assignee_uuid || rv.creator_uuid || ''
if (linkedBy && !await isPublisherRole(rv, linkedBy)) {
  const me = allRvrs.find(r => r.reviewer_uuid === linkedBy)
  if (me && me.submitted_at > 0 && (me.round_no || 1) === currentRoundNo) {
    return { body: { error: '已提交评审意见，不可再创建整改工作项' }, statusCode: 400 }
  }
}
```

**注意**：前端 `handleCreateIssue` 回退路径调用后端 `createIssue` 时，必须传 `linked_by: currentUser.uuid` 和 `linked_by_name: currentUser.name`，否则后端校验拿不到创建者身份。

## 前端实现要点

### ChecklistPanel — 传入 alreadySubmitted 控制只读

```typescript
// ChecklistPanel props 增加 alreadySubmitted: boolean
const isReadOnly = isDone || alreadySubmitted  // 已提交 = 只读
// 标题加提示：{alreadySubmitted && <span>（已提交评审意见，不可修改）</span>}
// onClick 用 isReadOnly 替代 isDone 判断
```

### 整改项创建区域 — 已提交时隐藏表单

```typescript
{alreadySubmitted ? (
  <div style={{ padding: 12, textAlign: 'center', fontSize: 13, color: '#999' }}>
    已提交评审意见，不可再创建整改项
  </div>
) : (
  <>
    {/* 创建整改项表单 */}
  </>
)}
```

### submitOpinion 前端预检

```typescript
const myChecklistItems = (data.checklist || []).filter((c: any) => c.role_name === myRole)
if (myChecklistItems.length > 0) {
  const unchecked = myChecklistItems.filter((c: any) => !c.status || c.status === 'unchecked')
  if (unchecked.length > 0) {
    const names = unchecked.map((c: any) => c.item_text || c.template_id).join('、')
    setOpinionMsg(`请先完成所有 Checklist 勾选后再提交，未勾选：${names}`)
    return
  }
}
```

## 边界情况

- **撤回（recall）**：撤回后所有评审人 `submitted_at` 归零，限制自动解除，不需要额外处理。
- **复审（re_reviewing）**：`round_no` 递增，新轮次 `submitted_at` 初始为 0，评审人可重新操作。
- **决议人不需要提交普通评审意见**：所有校验都豁免决议发布角色（`_pubRole`）。
