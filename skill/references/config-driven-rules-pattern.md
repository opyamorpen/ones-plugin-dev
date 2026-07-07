# 配置化规则改造模式（Config-Driven Rules）

当把硬编码业务逻辑（如"只有 Chair 能发布决议"、"非 Chair 至少 3 票通过"）改为可配置规则时，需同时改造后端校验和前端展示。常见 pitfall：后端按配置校验正确，但前端提示信息仍是旧硬编码文案。

## 1. 配置存储 — JSON 字符串存 base_config

复杂配置（如 DCP/TR 分别有不同决议规则）存为 JSON 字符串放入 `dcp_base_config` KV 实体，不新增实体表：

```typescript
// 后端读取 — 深度合并默认值
const DEFAULT_RULES: any = {
  dcp: { publisher: { mode: 'role', roles: ['Chair'] }, ... },
  tr:  { publisher: { mode: 'role', roles: [] }, ... },
}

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

async function getResolutionRuleConfig(): Promise<any> {
  try {
    const row = await baseCfg.get('resolution_rule_config')
    if (row && row.value) {
      const saved = JSON.parse(row.value)
      return { dcp: deepMergeRule(DEFAULT_RULES.dcp, saved.dcp),
               tr:  deepMergeRule(DEFAULT_RULES.tr,  saved.tr) }
    }
  } catch { /* 使用默认值 */ }
  return JSON.parse(JSON.stringify(DEFAULT_RULES))
}
```

**要点**：深度合并确保历史配置缺字段时不报错。保存时兼容字符串/对象两种传入格式。

## 2. review_type 运行时过滤 — 不止配置页

配置页按 `review_type` 过滤显示只是第一步。**所有运行时读取**也必须按 `review_type` 过滤，否则 TR 评审会混入 DCP 角色：

| 函数 | 需过滤的读取 |
|------|-------------|
| `startReview` 必投校验 | `filterRolesByType(await qAll(roleTpl), reviewType)` |
| `startReview` Checklist 初始化 | `qAll(checkItem, v => v.phase_code === ... && (v.review_type\|\|'dcp') === reviewType)` |
| `updateReviewers` 角色校验 | 按 review_type 过滤合法角色名 |
| `publishResolution` 必投校验 | 按 review_type 过滤角色模板 |
| 通知接收人 | 按 `rule.publisher.roles` 而非硬编码角色名 |

```typescript
// 通用过滤函数
function filterRolesByType(roleTemplates: any[], reviewType: string): any[] {
  return roleTemplates.filter((rt: any) => (rt.review_type || 'dcp') === reviewType)
}
```

## 3. 前端展示必须同步配置 — 常见 pitfall

**问题模式**：后端 `publishResolution` 已按 `submitRequirement.mode` 校验（`must_vote_roles` / `all_reviewers` / `publisher_only`），但前端发布决议表单的提示信息仍写死"全部提交后即可发布决议"，与配置不匹配。

**规则**：将硬编码逻辑配置化后，必须排查**所有展示该逻辑结果的位置**：
- 发布决议按钮显示条件（`isChair` → `canPublish`，按 `rule.publisher.roles` 判断）
- 决议选项下拉（写死 5 选 → `rule.allowedConclusions` 动态渲染）
- 投票状态指示器（写死 ≥3 票 → 按 `rule.passRule.mode` 展示）
- 提交进度提示（写死"全部提交" → 按 `submitRequirement.mode` 展示）
- 通知文案（"通知 Chair" → "通知决议发布人"）

**前端加载配置 + 角色列表**（需角色列表来判断必投角色）：

```typescript
const [resolutionRule, setResolutionRule] = useState<any>(null)
const [configRoles, setConfigRoles] = useState<any[]>([])

useEffect(() => {
  api.getPluginConfig().then(c => {
    const rules = c.resolution_rule_config || {}
    setResolutionRule(rules[rvReviewType] || null)
    setConfigRoles((c.roles || []).filter((r: any) =>
      (r.review_type || 'dcp') === rvReviewType))
  }).catch(() => {})
}, [rvReviewType])
```

**按 submitRequirement.mode 展示提交进度**：

```typescript
const submitMode = resolutionRule?.submitRequirement?.mode || 'must_vote_roles'
if (submitMode === 'publisher_only') return '可直接发布决议'
if (submitMode === 'must_vote_roles') {
  const mustVoteNames = configRoles.filter(r => r.must_vote).map(r => r.role_name)
  const mustRvrs = reviewers.filter(r => mustVoteNames.includes(r.role_name))
  const mustDone = mustRvrs.filter(r => r.submitted_at > 0).length
  return `必投角色 ${mustDone}/${mustRvrs.length} 已提交（必投角色全部提交后即可发布决议）`
}
// all_reviewers
const done = reviewers.filter(r => r.submitted_at > 0).length
return `评审进度: ${done}/${reviewers.length} 已提交（全部提交后即可发布决议）`
```

## 4. 默认值兼容 — DCP 保持原行为

配置化改造时，DCP 默认规则必须与改造前硬编码行为完全一致，确保已有评审单不受影响：

```json
{
  "dcp": {
    "publisher": { "mode": "role", "roles": ["Chair"] },
    "passRule": { "mode": "min_approval_count", "excludeRoles": ["Chair"], "minCount": 3 },
    "allowedConclusions": ["pass", "conditional_pass", "reject"]
  }
}
```

TR 默认不套用 Chair，`publisher.roles` 为空数组。未配置时后端阻止发布并提示"请先配置发布角色"，不回退到 Chair。

## 5. 去硬编码角色名检查

改造完成后，全局搜索代码中残留的角色名硬编码（如 `'Chair'`），确认只在默认配置定义中出现，不在运行时判断逻辑中出现：

```bash
grep -rn "'Chair'" backend/src/ web/src/modules/
# 应只出现在 DEFAULT_RULES 和 Enable() 初始化中
```
