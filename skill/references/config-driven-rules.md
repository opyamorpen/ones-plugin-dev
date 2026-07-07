# Config-Driven Rule Patterns (JSON in base_config)

When a plugin needs configurable business rules (e.g., who can publish a resolution, what pass criteria apply, which conclusion options are allowed), store them as a JSON string in the `dcp_base_config` (or any KV) entity instead of adding new entity tables or hardcoding logic.

## When to use

- Rules differ by a discriminator field on the runtime entity (e.g., `review_type: 'dcp' | 'tr'`)
- Rules may change at runtime via a config page without redeployment
- Backward compatibility requires keeping old behavior as the default

## Core pattern

### 1. Default rules constant

Define defaults that reproduce the **current hardcoded behavior** exactly. This ensures zero-impact upgrades.

```typescript
const DEFAULT_RULES: any = {
  dcp: {
    publisher: { mode: 'role', roles: ['Chair'] },
    passRule: { mode: 'min_approval_count', excludeRoles: ['Chair'], minCount: 3 },
    allowedConclusions: ['pass', 'conditional_pass', 'reject'],
  },
  tr: {
    publisher: { mode: 'role', roles: [] },  // empty = block until configured
    passRule: { mode: 'all_required_submitted' },
    allowedConclusions: ['pass', 'conditional_pass', 'fail', 'rework'],
  },
}
```

### 2. Deep merge saved config over defaults

Saved configs from older versions may be missing newly-added fields. A shallow merge leaves them `undefined` → runtime crashes. **Always deep-merge**:

```typescript
function deepMergeRule(defaultR: any, savedR: any): any {
  if (!savedR || typeof savedR !== 'object' || Array.isArray(savedR)) return defaultR
  const result: any = {}
  for (const k of Object.keys(defaultR)) {
    const dv = defaultR[k], sv = savedR[k]
    if (dv && typeof dv === 'object' && !Array.isArray(dv)) {
      result[k] = deepMergeRule(dv, sv)        // recurse for nested objects
    } else if (Array.isArray(dv)) {
      result[k] = Array.isArray(sv) ? sv : dv   // arrays: replace wholesale
    } else {
      result[k] = sv !== undefined ? sv : dv    // scalars: take saved if present
    }
  }
  // preserve extra keys from savedR (forward compat)
  for (const k of Object.keys(savedR)) {
    if (result[k] === undefined) result[k] = savedR[k]
  }
  return result
}
```

### 3. Read/save in getPluginConfig / savePluginConfig

```typescript
// getPluginConfig — return merged rules
async function getResolutionRuleConfig(): Promise<any> {
  try {
    const row = await baseCfg.get('resolution_rule_config')
    if (row && row.value) {
      const saved = JSON.parse(row.value)
      return {
        dcp: deepMergeRule(DEFAULT_RULES.dcp, saved.dcp),
        tr: deepMergeRule(DEFAULT_RULES.tr, saved.tr),
      }
    }
  } catch { /* use defaults */ }
  return JSON.parse(JSON.stringify(DEFAULT_RULES))
}
```

```typescript
// savePluginConfig — accept string or object
if (b.resolution_rule_config) {
  const val = typeof b.resolution_rule_config === 'string'
    ? b.resolution_rule_config
    : JSON.stringify(b.resolution_rule_config)
  await baseCfg.set('resolution_rule_config', { key: 'resolution_rule_config', value: val })
}
```

## Runtime filtering by discriminator — the review_type pattern

When entities carry a discriminator field (e.g., `review_type: 'dcp' | 'tr'`), **every runtime read must filter by it**. Config-layer filtering (frontend tabs) is not enough — backend handlers that read role templates, checklist items, etc. will mix types if they don't filter.

**Common pitfall**: The config page already filters by `review_type` in the UI, but backend functions like `startReview`, `publishResolution`, `updateReviewers` still call `qAll(roleTpl)` without filtering — TR reviews get DCP roles and vice versa.

**Fix**: Centralize the filter in a helper and use it everywhere:

```typescript
function filterRolesByType(roleTemplates: any[], reviewType: string): any[] {
  return roleTemplates.filter((rt: any) => (rt.review_type || 'dcp') === reviewType)
}
```

Apply to **all** read sites:
- `startReview` must-vote validation
- `startReview` checklist initialization (`checkItem` filter must include `&& (v.review_type || 'dcp') === reviewType`)
- `updateReviewers` role name validation
- `publishResolution` submit-requirement check
- `publishResolution` pass-rule validation
- `listMyReviews` resolution_pending flag
- `checkChecklistItem` permission check

## Replacing hardcoded role checks with config-driven checks

### Before (hardcoded)

```typescript
const chair = allRvrs.find(r => r.role_name === 'Chair')
if (!chair) return error('未找到 Chair 角色')
if (chair.reviewer_uuid !== puuid) return error('只有 Chair 可以发布决议')
```

### After (config-driven)

```typescript
const rule = await getResolutionRuleByType(reviewType)
const publisher = allRvrs.find(r => r.reviewer_uuid === puuid)
if (!publisher) return error('当前用户不是该评审单的评审人')
if (!rule.publisher.roles || rule.publisher.roles.length === 0) {
  return error(`${reviewType.toUpperCase()} 决议发布角色未配置，请先在插件配置中设置`)
}
if (!rule.publisher.roles.includes(publisher.role_name)) {
  return error(`当前角色「${publisher.role_name}」无权发布 ${reviewType.toUpperCase()} 决议`)
}
```

**Key rule**: After this refactor, the string `'Chair'` should only appear in the `DEFAULT_RULES` constant — never in runtime logic. Search the codebase for `'Chair'` after refactoring to verify.

## Pass-rule validation as a swappable function

Extract pass-rule logic into a function that takes the rule config, not hardcoded values. Support multiple modes so DCP and TR can use different rules:

```typescript
function validatePassRule(passRule, allRvrs, roleTemplates, fc): { ok, error? } {
  const mode = passRule.mode || 'min_approval_count'
  // Veto check (only for pass)
  if (passRule.rejectOnAnyVeto && fc === 'pass') {
    const vetoNames = roleTemplates.filter(rt => rt.has_veto).map(rt => rt.role_name)
    const vetoRejects = allRvrs.filter(r => vetoNames.includes(r.role_name)
      && r.submitted_at > 0 && !approvalConclusions.includes(r.conclusion))
    if (vetoRejects.length) return { ok: false, error: '...' }
  }
  if (fc !== 'pass') return { ok: true }  // only validate pass conclusions
  if (mode === 'min_approval_count') { /* count approvals, check minCount */ }
  if (mode === 'all_required_approved') { /* check must_vote roles all approved */ }
  // all_required_submitted: no pass-count check
  return { ok: true }
}
```

**Modes supported**: `min_approval_count` (DCP default: exclude Chair, ≥3 approvals), `all_required_approved` (all must-vote roles approved), `all_required_submitted` (TR default: just require submission, no vote-count gate).

## Frontend: loading rules and replacing isChair

The frontend must load the rule config for the current review's `review_type` and compute a `canPublish` boolean instead of checking `role_name === 'Chair'`:

```typescript
const [resolutionRule, setResolutionRule] = useState(null)
const reviewType = rv.review_type || 'dcp'
useEffect(() => {
  api.getPluginConfig().then(c => {
    setResolutionRule((c.resolution_rule_config || {})[reviewType] || null)
  })
}, [reviewType])
const canPublish = !!resolutionRule && (data.reviewers || []).some(r =>
  r.reviewer_uuid === currentUser.uuid &&
  (resolutionRule.publisher?.roles || []).includes(r.role_name)
)
```

Replace all `isChair` usages: publish button visibility (`canPublish`), checklist panel view toggle (`isPublisher` prop), vote-status indicator (read from `rule.passRule`), conclusion dropdown (map `rule.allowedConclusions`).

## Config page: visual rule editor

Add a nav tab (e.g., "⚖️ 决议规则") with a `ResolutionRuleConfig` component that edits the rule object for each `reviewType`. Key UI elements:
- Publisher roles: multi-select chips from `roles.filter(r => r.review_type === reviewType)`
- Submit requirement: dropdown (`must_vote_roles` / `all_reviewers` / `publisher_only`)
- Pass rule: dropdown (`min_approval_count` / `all_required_approved` / `all_required_submitted`) + conditional minCount input + excludeRoles chips + rejectOnAnyVeto checkbox
- Allowed conclusions: chips from a fixed list (`pass/conditional_pass/reject/fail/rework`)

The component does `JSON.parse(JSON.stringify(rule))` before mutating to avoid stale state, then calls `onChange({...rules, [reviewType]: newRule})`.

## Audit checklist after refactoring

1. **Backend**: grep for the old hardcoded role name (e.g., `'Chair'`). It should only appear in `DEFAULT_RULES`, nowhere in runtime logic.
2. **Frontend**: grep for `isChair`. Should be zero hits except comments.
3. **Default behavior**: with no saved config, DCP must behave identically to before (Chair publishes, ≥3 non-Chair approvals).
4. **TR unconfigured**: TR with empty `publisher.roles` must **block** publishing with a clear error, not fall back to Chair.
5. **Deep merge**: load a config saved before a new field was added → the new field gets its default value, no crash.
6. **All read sites filtered**: every `qAll(roleTpl)` and `qAll(checkItem)` in handlers that operate on a specific review must filter by `review_type`.
