# Resolution Flow — Config-Driven Publish Rules (v1.13.4+)

## Evolution

| Version | Flow |
|---------|------|
| ≤ v1.13.3 | Chair-only hardcoded: `role_name === 'Chair'`, non-Chair ≥3 votes |
| v1.13.4+ | Config-driven: `resolution_rule_config` per review_type (dcp/tr) |

## resolution_rule_config

Stored in `dcp_base_config` as JSON string, key=`resolution_rule_config`. DCP and TR each have independent rules. No new entity needed — reuses existing KV store.

```typescript
const DEFAULT_RESOLUTION_RULES = {
  dcp: {
    publisher: { mode: 'role', roles: ['Chair'] },           // DCP default = old behavior
    submitRequirement: { mode: 'must_vote_roles' },
    passRule: { mode: 'min_approval_count', excludeRoles: ['Chair'], minCount: 3,
                approvalConclusions: ['pass', 'conditional_pass'] },
    allowedConclusions: ['pass', 'conditional_pass', 'reject'],
  },
  tr: {
    publisher: { mode: 'role', roles: [] },                   // TR: empty = block until configured
    submitRequirement: { mode: 'must_vote_roles' },
    passRule: { mode: 'all_required_submitted',
                approvalConclusions: ['pass', 'conditional_pass'],
                rejectConclusions: ['fail', 'rework', 'reject'], rejectOnAnyVeto: true },
    allowedConclusions: ['pass', 'conditional_pass', 'fail', 'rework'],
  },
}
```

### Deep merge for backward compat

`deepMergeRule(defaultR, savedR)` — saved config missing fields auto-filled from defaults. Prevents upgrade breakage when new fields added.

```typescript
function deepMergeRule(defaultR: any, savedR: any): any {
  if (!savedR || typeof savedR !== 'object' || Array.isArray(savedR)) return defaultR
  const result: any = {}
  for (const k of Object.keys(defaultR)) {
    const dv = defaultR[k], sv = savedR[k]
    if (dv && typeof dv === 'object' && !Array.isArray(dv)) result[k] = deepMergeRule(dv, sv)
    else if (Array.isArray(dv)) result[k] = Array.isArray(sv) ? sv : dv
    else result[k] = sv !== undefined ? sv : dv
  }
  return result
}
```

## Backend: publishResolution (v1.13.4+)

All Chair hardcoding removed. Validation chain:

1. **Get rule by review_type**: `getResolutionRuleByType(rv.review_type || 'dcp')`
2. **Validate conclusion**: `rule.allowedConclusions.includes(fc)` — reject if type doesn't support it
3. **Publisher check**: `rule.publisher.roles.includes(publisherReviewer.role_name)` — not `=== 'Chair'`
   - Empty `publisher.roles` → 400 with "请先配置" message (TR default)
4. **Submit requirement**: by `rule.submitRequirement.mode`
   - `must_vote_roles` | `all_reviewers` | `publisher_only`
5. **Pass rule**: `validatePassRule(rule.passRule, allRvrs, roleTemplates, fc)`
   - `min_approval_count` | `all_required_approved` | `all_required_submitted`
   - Veto check: if `rejectOnAnyVeto && fc === 'pass'`, veto roles with non-approval votes block pass

### Role isolation (critical companion change)

ALL runtime role reads must filter by `review_type`:

```typescript
// Helper
function filterRolesByType(roleTemplates: any[], reviewType: string): any[] {
  return roleTemplates.filter((rt: any) => (rt.review_type || 'dcp') === reviewType)
}

// In startReview, publishResolution, updateReviewers:
const roleTemplates = filterRolesByType(await qAll(roleTpl), reviewType)

// Checklist init in startReview:
const phaseItems = await qAll(checkItem,
  (v: any) => v.phase_code === rv.phase_code && (v.review_type || 'dcp') === reviewType)
```

Without this, TR reviews load DCP roles (Chair, 研发VP...) and fail validation.

## Frontend

### canPublish replaces isChair

```tsx
// Load rule for current review type
const [resolutionRule, setResolutionRule] = useState<any>(null)
useEffect(() => {
  api.getPluginConfig().then(c => {
    setResolutionRule((c.resolution_rule_config || {})[rvReviewType] || null)
  })
}, [rvReviewType])

// Permission check — no more role_name === 'Chair'
const canPublish = !!resolutionRule && (resolutionRule.publisher?.role || '') === myRole

// ★v1.16.1: canPublishResolution — 前端复用后端 isResolutionReady 逻辑
// 必须与 listMyReviews 的 resolution_pending 判断一致，否则列表显示待决议但详情页不展示发布表单
const resolutionReady = (() => {
  if (!resolutionRule) return false
  const publisherRole = resolutionRule.publisher?.role || ''
  const frontReviewers = publisherRole ? reviewers.filter(r => r.role_name !== publisherRole) : reviewers
  const submitMode = resolutionRule?.submitRequirement?.mode || 'must_vote_roles'
  if (submitMode === 'publisher_only') return true
  if (submitMode === 'all_reviewers') return frontReviewers.length > 0 && frontReviewers.every(r => r.submitted_at > 0)
  if (submitMode === 'vote_scope_roles') { /* 解析 voteScope + 检查 scopeReviewers 全部提交 */ }
  const mustVoteNames = configRoles.filter(r => r.must_vote || r.has_veto).map(r => r.role_name)
  const mustReviewers = frontReviewers.filter(r => mustVoteNames.includes(r.role_name))
  return mustReviewers.length > 0 && mustReviewers.every(r => r.submitted_at > 0)
})()
const canPublishResolution = canPublish && rv.status === 'reviewing' && resolutionReady && !data.resolution

// Button visibility — use canPublishResolution, not canPublish && allSubmitted
{isReviewing && !data.resolution && canPublishResolution && <button>生成决议</button>}
```

⚠️ **不要用 `allSubmitted = reviewers.every(r => r.submitted_at > 0)`** 代替 `resolutionReady`。决议人也在 reviewers 中但不参与前置评审提交，用 `allSubmitted` 会导致决议人未提交时永远 `false`。详见 `references/config-schema-migration.md` 的 `isResolutionReady` 章节和 `references/reviewer-workspace-pattern.md` 的 detailMode 章节。

### Conclusion options from config

```tsx
{(resolutionRule?.allowedConclusions || ['pass', 'conditional_pass', 'reject']).map((c: string) => {
  const labels: any = { pass: '✅ 通过', conditional_pass: '⚠️ 有条件通过',
    reject: '❌ 驳回', fail: '❌ 不通过', rework: '🔧 返工' }
  return <option key={c} value={c}>{labels[c] || c}</option>
})}
```

### Config page: ResolutionRuleConfig component

New nav tab `resolution` in dcp-config-page. DCP/TR switchable. Configures:
- Publisher roles (multi-select chips from current type's roles)
- Submit requirement mode (dropdown)
- Pass rule mode + minCount + excludeRoles + rejectOnAnyVeto
- Allowed conclusions (chip multi-select)

## Notification de-Chair-ing

| Location | Old | New |
|----------|-----|-----|
| submitOpinion notify target | `has_veto` roles | `rule.publisher.roles` |
| listMyReviews `resolution_pending` | `isChair` | `canPublish` (preloaded rules) |
| checkChecklistItem permission | `role_name === 'Chair'` | `rule.publisher.roles.includes(...)` |
| Notification text | "通知 Chair" | "通知决议发布人" |

## Key pitfalls

| Pitfall | Fix |
|---------|-----|
| TR review loads DCP roles | `filterRolesByType()` everywhere |
| TR has no Chair → "未找到 Chair 角色" | Config-driven: empty `publisher.roles` → "请先配置" |
| Old config missing new fields after upgrade | `deepMergeRule()` deep merge |
| listMyReviews queries rule per-review (slow) | Preload `resRules` before loop |
| Frontend shows DCP conclusions for TR | `allowedConclusions` from rule, not hardcoded |
