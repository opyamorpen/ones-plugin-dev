# ONES 插件配置 Schema 迁移模式

## 适用场景

当插件配置存储在 `dcp_base_config`（或类似 KV 实体）中作为 JSON 字符串，且需要修改配置结构（如字段重命名、数组改单值、新增嵌套层级）时，必须保证已部署的旧配置无缝升级。

## 核心模式：迁移函数 + 兼容访问器

### 1. `migrateRuleConfig(saved)` — 读取时迁移旧结构

在 `getResolutionRuleConfig()` 中，从实体存储读取 JSON 后、与默认值合并前，调用迁移函数：

```typescript
async function getResolutionRuleConfig(): Promise<any> {
  const row = await baseCfg.get('resolution_rule_config')
  if (row && row.value) {
    const saved = JSON.parse(row.value)
    const migrated = migrateRuleConfig(saved)  // ← 迁移
    return {
      dcp: deepMergeRule(DEFAULT_RESOLUTION_RULES.dcp, migrated.dcp),
      tr: deepMergeRule(DEFAULT_RESOLUTION_RULES.tr, migrated.tr),
    }
  }
  return JSON.parse(JSON.stringify(DEFAULT_RESOLUTION_RULES))
}
```

迁移函数要点：
- **深拷贝**输入，不修改原始对象
- **幂等**——多次调用结果相同（已迁移的配置再迁移不报错）
- 遍历所有类型（如 `['dcp', 'tr']`），逐个迁移
- 迁移完**删除旧字段**（`delete rule.publisher.roles`），避免残留

```typescript
function migrateRuleConfig(saved: any): any {
  if (!saved || typeof saved !== 'object') return saved
  const result = JSON.parse(JSON.stringify(saved))
  for (const rt of ['dcp', 'tr']) {
    const rule = result[rt]
    if (!rule) continue
    // publisher.roles 数组 → publisher.role 单值
    if (rule.publisher) {
      if (Array.isArray(rule.publisher.roles) && rule.publisher.roles.length > 0) {
        rule.publisher.role = rule.publisher.role || rule.publisher.roles[0]
      }
      rule.publisher.mode = 'single_role'
      delete rule.publisher.roles
    }
    // 其他迁移...
  }
  return result
}
```

### 2. `getPublisherRole(rule)` — 兼容访问器函数

即使迁移函数处理了已保存的配置，代码中仍可能有地方直接读取 `rule.publisher.roles`。用兼容访问器统一所有读取入口：

```typescript
function getPublisherRole(rule: any): string {
  if (!rule?.publisher) return ''
  if (rule.publisher.role) return rule.publisher.role       // 新格式
  if (Array.isArray(rule.publisher.roles) && rule.publisher.roles.length > 0)
    return rule.publisher.roles[0]                           // 旧格式兼容
  return ''
}
```

**规则**：代码中**禁止**直接读 `rule.publisher.roles` 或 `rule.publisher.role`，统一通过 `getPublisherRole(rule)` 获取。这样即使有未迁移的配置漏网，也不会报错。

### 3. `deepMergeRule()` — 默认值骨架合并

迁移后的配置可能缺字段（旧版本没有的新配置项）。用深度合并以默认值为骨架：

```typescript
function deepMergeRule(defaultR: any, savedR: any): any {
  if (!savedR || typeof savedR !== 'object' || Array.isArray(savedR)) return defaultR
  const result: any = {}
  for (const k of Object.keys(defaultR)) {
    const dv = defaultR[k]
    const sv = savedR[k]
    if (dv && typeof dv === 'object' && !Array.isArray(dv)) {
      result[k] = deepMergeRule(dv, sv)       // 嵌套对象递归合并
    } else if (Array.isArray(dv)) {
      result[k] = Array.isArray(sv) ? sv : dv  // 数组：saved 有就用 saved
    } else {
      result[k] = sv !== undefined ? sv : dv   // 标量：saved 有就用 saved
    }
  }
  // 保留 savedR 中的额外字段（向前兼容）
  for (const k of Object.keys(savedR)) {
    if (result[k] === undefined) result[k] = savedR[k]
  }
  return result
}
```

## 实际案例：publisher.roles → publisher.role（v1.15.0）

**旧配置**（存储在 `dcp_base_config` 实体中）：
```json
{ "publisher": { "mode": "role", "roles": ["Chair"] } }
```

**新配置**：
```json
{ "publisher": { "mode": "single_role", "role": "Chair" } }
```

**迁移路径**：
1. `migrateRuleConfig()` 把 `roles[0]` 赋给 `role`，改 `mode`，删 `roles`
2. `getPublisherRole()` 在所有代码中替代直接字段访问
3. `deepMergeRule()` 用新默认值骨架补齐可能缺失的 `publisher.role` 字段
4. 前端配置页从多选 chips 改为单选，写入 `publisher.role`
5. `savePluginConfig` 保存时 `validateResolutionRuleReachability` 用 `getPublisherRole()` 校验

**grep 验证**：迁移完成后，搜索代码中所有 `publisher.roles` 引用——只应出现在 `getPublisherRole()` 和 `migrateRuleConfig()` 内部，其他地方全部改用 `getPublisherRole(rule)`。

## 统一条件检查器模式

当同一个业务条件在多个后端端点中使用时（如 `listMyReviews`、`submitOpinion`、`publishResolution` 都需要判断"是否满足决议前置条件"），抽取为统一函数避免逻辑分叉：

```typescript
function isResolutionReady(rule: any, reviewers: any[], roleTemplates: any[]): boolean {
  const submitMode = rule?.submitRequirement?.mode || 'must_vote_roles'
  if (submitMode === 'publisher_only') return true
  if (submitMode === 'all_reviewers') {
    return reviewers.length > 0 && reviewers.every(r => r.submitted_at > 0)
  }
  if (submitMode === 'vote_scope_roles') {
    const scopeNames = resolveVoteScopeRoleNames(rule, roleTemplates)
    const scoped = reviewers.filter(r => scopeNames.includes(r.role_name))
    return scoped.length > 0 && scoped.every(r => r.submitted_at > 0)
  }
  // must_vote_roles
  const mustVoteNames = roleTemplates
    .filter(rt => rt.must_vote || rt.has_veto).map(rt => rt.role_name)
  const mustReviewers = reviewers.filter(r => mustVoteNames.includes(r.role_name))
  return mustReviewers.length > 0 && mustReviewers.every(r => r.submitted_at > 0)
}
```

**规则**：任何在 2+ 端点中重复的条件判断，必须抽取为独立函数。直接内联会导致修改时遗漏某个端点。

### ⚠️ `isResolutionReady` 必须排除决议角色

决议人不参与前置评审提交。如果 `isResolutionReady` 统计全部评审人的提交状态（包括决议人），决议人未提交会导致 `resolutionReady = false`，即使所有前置评审人都已提交。

**错误做法**：
```typescript
function isResolutionReady(rule, reviewers, roleTemplates) {
  // ❌ 包含决议人——决议人未提交时永远返回 false
  return reviewers.length > 0 && reviewers.every(r => r.submitted_at > 0)
}
```

**正确做法**：
```typescript
function isResolutionReady(rule, reviewers, roleTemplates) {
  const publisherRole = getPublisherRole(rule)
  const frontReviewers = publisherRole
    ? reviewers.filter(r => r.role_name !== publisherRole)
    : reviewers
  // ✅ 只检查前置评审人
  return frontReviewers.length > 0 && frontReviewers.every(r => r.submitted_at > 0)
}
```

### ⚠️ `listMyReviews` 分类逻辑——resolution_pending 只含可发布的

`resolution_pending` 列表的过滤条件必须是 `r.resolution_pending`（已经过 `isResolutionReady` 判断为 true），**不要**用 `r.is_publisher && !r.my_submitted`——后者会把"尚未满足决议条件"的评审也放入待办。

```typescript
// ❌ 决议人在前置评审未完成时也进入待我决议（看不到任何待办的 bug）
const resolution_pending = results.filter(r =>
  r.status === 'reviewing' && r.is_publisher && !r.my_submitted
)

// ✅ 只有真正满足决议条件的才进入待我决议
const resolution_pending = results.filter(r => r.resolution_pending)
```

**待办口径关系**：

| 评审单状态 | 待我评审 | 待我决议 | 说明 |
|---|---|---|---|
| reviewing，前置未完成 | 前置评审人可见 | ❌ | 决议人无待办 |
| reviewing，前置已完成 | ❌ | 决议人可见 | 可发布决议 |
| draft/completed/rejected | ❌ | ❌ | 不在待办 |

### ⚠️ 前端必须复制 `isResolutionReady` 逻辑

当详情页需要根据"是否满足决议条件"来决定显示"发布决议"表单还是"决议状态"提示时，前端**必须复制后端 `isResolutionReady` 的完整逻辑**，不能依赖后端返回的 `resolution_pending` 字段（详情接口 `getReviewDetail` 不返回该字段，只有列表接口 `listMyReviews` 返回）。

**症状**：工作台列表显示"待决议"（后端 `resolution_pending=true`），但点击进入详情页后只显示"决议状态"提示，不显示"发布决议"表单——因为详情页自己计算的 `allSubmitted`（所有评审人是否提交）与后端的 `isResolutionReady`（只看前置评审人）口径不一致。

**错误做法**——用 `allSubmitted` 代替 `resolutionReady`：
```typescript
// ❌ allSubmitted 包含决议人，决议人未提交时永远 false
const allSubmitted = reviewers.every(r => r.submitted_at > 0)
if (canPublish && allSubmitted && rv.status === 'reviewing') { /* 显示发布表单 */ }
```

**正确做法**——前端复制完整 `isResolutionReady` 逻辑：
```typescript
// ✅ 前端 IIFE 复制后端逻辑（排除决议角色，按 submitRequirement.mode 判断）
const resolutionReady = (() => {
  if (!resolutionRule) return false
  const publisherRole = resolutionRule.publisher?.role || ''
  const frontReviewers = publisherRole
    ? reviewers.filter(r => r.role_name !== publisherRole)
    : reviewers
  const submitMode = resolutionRule?.submitRequirement?.mode || 'must_vote_roles'
  if (submitMode === 'publisher_only') return true
  if (submitMode === 'all_reviewers')
    return frontReviewers.length > 0 && frontReviewers.every(r => r.submitted_at > 0)
  if (submitMode === 'vote_scope_roles') {
    // ... 复制 resolveVoteScopeRoleNames 逻辑 ...
    const scopeReviewers = frontReviewers.filter(r => scopeRoleNames.includes(r.role_name))
    return scopeReviewers.length > 0 && scopeReviewers.every(r => r.submitted_at > 0)
  }
  // must_vote_roles
  const mustVoteNames = configRoles.filter(r => r.must_vote || r.has_veto).map(r => r.role_name)
  const mustReviewers = frontReviewers.filter(r => mustVoteNames.includes(r.role_name))
  return mustReviewers.length > 0 && mustReviewers.every(r => r.submitted_at > 0)
})()

const canPublishResolution = canPublish && rv.status === 'reviewing' && resolutionReady && !data.resolution
```

**规则**：列表和详情页的决议可发布判断必须用同一套规则。如果详情接口不返回 `resolution_pending`，前端必须复制 `isResolutionReady` 逻辑，不能用简化版（如 `allSubmitted`）替代。
