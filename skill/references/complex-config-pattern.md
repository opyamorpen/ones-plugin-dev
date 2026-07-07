# Complex JSON Config in base_config Entity

When a plugin needs complex, structured configuration (nested objects, arrays, per-type rules) that doesn't fit the entity attribute model, store it as a JSON string in `dcp_base_config` (or any KV entity).

## Pattern: resolution_rule_config

DCP评审中心 v1.13.4+ stores DCP/TR resolution rules as a single JSON string in `dcp_base_config`:

```
key: resolution_rule_config
value: JSON.stringify({ dcp: {...}, tr: {...} })
```

### Read with deep merge (backward compat)

```typescript
const DEFAULT_RESOLUTION_RULES: any = {
  dcp: {
    publisher: { mode: 'role', roles: ['Chair'] },
    submitRequirement: { mode: 'vote_scope_roles' },
    passRule: {
      mode: 'min_approval_count', minCount: 3,
      approvalConclusions: ['pass', 'conditional_pass'],
      voteScope: { mode: 'must_vote_roles', selectedRoles: [], excludeRoles: ['Chair'] },
      rejectOnAnyVeto: true,
    },
    allowedConclusions: ['pass', 'conditional_pass', 'reject'],
  },
  tr: { /* ... */ },
}

// Deep merge: default as skeleton, saved values override
function deepMergeRule(defaultR: any, savedR: any): any {
  if (!savedR || typeof savedR !== 'object' || Array.isArray(savedR)) return defaultR
  const result: any = {}
  for (const k of Object.keys(defaultR)) {
    const dv = defaultR[k], sv = savedR[k]
    if (dv && typeof dv === 'object' && !Array.isArray(dv)) result[k] = deepMergeRule(dv, sv)
    else if (Array.isArray(dv)) result[k] = Array.isArray(sv) ? sv : dv
    else result[k] = sv !== undefined ? sv : dv
  }
  for (const k of Object.keys(savedR)) if (result[k] === undefined) result[k] = savedR[k]
  return result
}

async function getResolutionRuleConfig(): Promise<any> {
  try {
    const row = await baseCfg.get('resolution_rule_config')
    if (row && row.value) {
      const saved = JSON.parse(row.value)
      const migrated = migrateRuleConfig(saved)  // schema migration
      return {
        dcp: deepMergeRule(DEFAULT_RESOLUTION_RULES.dcp, migrated.dcp),
        tr: deepMergeRule(DEFAULT_RESOLUTION_RULES.tr, migrated.tr),
      }
    }
  } catch { /* use default */ }
  return JSON.parse(JSON.stringify(DEFAULT_RESOLUTION_RULES))
}
```

### Schema migration (when config structure changes)

When adding nested fields (e.g. `passRule.excludeRoles` → `passRule.voteScope.excludeRoles`), migrate old configs on read:

```typescript
function migrateRuleConfig(saved: any): any {
  if (!saved || typeof saved !== 'object') return saved
  const result = JSON.parse(JSON.stringify(saved))
  for (const rt of ['dcp', 'tr']) {
    const rule = result[rt]
    if (!rule || !rule.passRule) continue
    const pr = rule.passRule
    // Migrate old excludeRoles → voteScope.excludeRoles
    if (pr.excludeRoles && !pr.voteScope) {
      pr.voteScope = { mode: 'must_vote_roles', selectedRoles: [], excludeRoles: pr.excludeRoles }
      delete pr.excludeRoles
    }
    // Fill missing sub-fields
    if (pr.voteScope) {
      pr.voteScope.mode = pr.voteScope.mode || 'must_vote_roles'
      pr.voteScope.selectedRoles = pr.voteScope.selectedRoles || []
      pr.voteScope.excludeRoles = pr.voteScope.excludeRoles || []
    }
  }
  return result
}
```

### Save with validation

```typescript
// In savePluginConfig — validate before saving
if (b.resolution_rule_config) {
  const rawRule = typeof b.resolution_rule_config === 'string'
    ? JSON.parse(b.resolution_rule_config)
    : b.resolution_rule_config
  // Reachability validation per type
  const allRoles = await qAll(roleTpl)
  for (const rt of ['dcp', 'tr']) {
    const rule = rawRule[rt]
    if (!rule) continue
    const typeRoles = filterRolesByType(allRoles, rt)
    const err = validateResolutionRuleReachability(rule, typeRoles, rt)
    if (err) return { body: { error: err }, statusCode: 400 }
  }
  await baseCfg.set('resolution_rule_config', { key: 'resolution_rule_config', value: JSON.stringify(rawRule) })
}
```

## Pattern: Multi-layer validation

For business rules that depend on both templates and actual data, validate at three layers:

| Layer | When | Dimension | Example error |
|---|---|---|---|
| Config save | `savePluginConfig` | Role templates | "计票范围内最多 2 个角色可计票，不能要求至少 3 人通过" |
| Start review | `startReview` | Actual reviewers | "可计票评审人只有 2 人，规则要求至少 3 人通过" |
| Publish resolution | `publishResolution` | Actual votes | Distinguish "规则不可达" (red) vs "投票未达标" (orange) |

Each layer checks the same rule at a different abstraction level. The config-save layer prevents saving impossible rules; the start-review layer catches mismatches between templates and actual reviewer assignments; the publish layer is the final fallback.

### resolveVoteScopeRoleNames — reusable scope resolver

```typescript
function resolveVoteScopeRoleNames(rule: any, roleTemplates: any[]): string[] {
  const scope = rule.passRule?.voteScope || {}
  const mode = scope.mode || 'must_vote_roles'
  const excludeRoles = scope.excludeRoles || []
  const selectedRoles = scope.selectedRoles || []
  let roles: any[]
  if (mode === 'all_reviewers') roles = roleTemplates
  else if (mode === 'selected_roles') roles = roleTemplates.filter(rt => selectedRoles.includes(rt.role_name))
  else roles = roleTemplates.filter(rt => rt.must_vote)
  return roles.map(rt => rt.role_name).filter(n => !excludeRoles.includes(n))
}
```

## When to use this pattern

- Config has nested structures (objects within objects, per-type variants)
- Config schema evolves over versions (needs migration)
- Config needs cross-field validation (e.g. minCount ≤ available roles)
- Config is read frequently but written rarely (cache the parsed result)

Do NOT use for simple key-value config (use individual base_config keys directly).
