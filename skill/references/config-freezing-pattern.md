# 配置固化模式（Config Freezing at Entity Creation）

> 配套文件：`references/config-freezing-audit.md` 记录审计方法论 + v1.24.0 实测状态矩阵（材料/指标/角色/Checklist 的固化缺口与严重度）。
> 相关模式：`references/material-state-gating-pattern.md`（材料状态门控——用状态机锁材料而非做版本管理，含 attachments_json 整改追加模式）。

当插件配置（决议规则、角色模板等）可能在评审流转期间被管理员修改，而业务要求"配置变更不影响已创建评审单"时，在实体创建时把配置一次性固化到实体自身。

## 1. 核心思路

**不做每轮快照**（见 `multi-round-snapshot-design.md` 的方案被此方案替代），而是在 `createReview` 时把当前决议规则 + 依赖角色模板的展开结果一次性写入 `dcp_review.resolution_rule_json`。后续所有流程读取固化数据，不再读实时配置。

**不新增实体**——材料/指标/评审人/Checklist 已在创建或发起时带出到子实体或 JSON 字段，唯一缺口是决议规则。

## 2. _frozen 子对象模式（关键）

决议规则对象本身不依赖角色模板，但 `resolveVoteScopeRoleNames`、`validatePassRule`、`isResolutionReady` 等函数需要 `roleTemplates`（另一个实体）来展开计票范围、必投角色等。**只冻结 rule 不冻结角色展开结果，配置变更仍会污染。**

解决：在固化时把展开结果存入 `rule._frozen` 子对象：

```typescript
async function buildFrozenRule(reviewType: string): Promise<any> {
  const rule = await getResolutionRuleByType(reviewType)
  const roleTemplates = filterRolesByType(await qAll(roleTpl), reviewType)
  return {
    ...rule,
    _frozen: {
      publisherRole: getPublisherRole(rule),
      voteScopeRoleNames: resolveVoteScopeRoleNames(rule, roleTemplates),
      mustVoteRoleNames: roleTemplates.filter(r => r.must_vote).map(r => r.role_name),
      mustVoteOrVetoNames: roleTemplates.filter(r => r.must_vote || r.has_veto).map(r => r.role_name),
      vetoRoleNames: roleTemplates.filter(r => r.has_veto).map(r => r.role_name),
    },
  }
}
```

## 3. 读取函数 — 旧数据抛错不兜底

```typescript
async function getResolutionRuleForReview(rv: any): Promise<any> {
  const raw = rv.resolution_rule_json
  if (raw) {
    try {
      const rule = JSON.parse(raw)
      if (rule && Array.isArray(rule.allowedConclusions)) return rule
    } catch {}
  }
  throw new Error('当前评审单缺少固化决议规则，请重新创建评审单或联系管理员处理')
}
```

**不自动兜底实时配置**——否则重新引入"配置变更污染历史评审单"问题。

## 4. 消费函数适配 — frozen 优先 + 实时回退

所有使用 `_frozen` 数据的函数，参数签名加 `frozen?: any`，优先用冻结值，无 `_frozen` 时回退到实时 `roleTemplates`（向后兼容旧数据）：

```typescript
function validatePassRule(passRule, allRvrs, roleTemplates, fc, frozen?) {
  const vetoRoleNames = frozen?.vetoRoleNames || roleTemplates.filter(rt => rt.has_veto).map(rt => rt.role_name)
  const scopeNames = frozen?.voteScopeRoleNames || resolveVoteScopeRoleNames({ passRule }, roleTemplates)
  const mustVoteNames = frozen?.mustVoteRoleNames || roleTemplates.filter(rt => rt.must_vote).map(rt => rt.role_name)
  // ...
}
```

`isResolutionReady` 同理：`frozen?.publisherRole || getPublisherRole(rule)`。

## 5. 调用点替换 — 必须全量审计

技术方案文档可能只列出部分调用点。**必须全局搜索 `getResolutionRuleByType` 确认所有消费点**，逐个替换为 `getResolutionRuleForReview(rv)`。

DCP 项目实际调用点（v1.23.7 基线）：

| 函数 | 替换策略 |
|------|---------|
| `isPublisherRole` | try/catch 返回 false（被 linkIssue/createIssue 调用） |
| `startReview` | try/catch 返回 400 |
| `updateReviewers` | try/catch 返回 400 |
| `submitOpinion` | try/catch 跳过自动流转（不阻塞提交） |
| `publishResolution` | try/catch 返回 400 + 传 `rule._frozen` 给 validatePassRule |
| `checkChecklist` | try/catch 返回 400 |
| `remindReview` | try/catch 返回 400 |
| `transitionReview` 通知 | try/catch 设 null（通知不阻塞主流程） |
| `confirmRemediation` 通知 | try/catch 设 null（同上） |
| **列表页** `listReviewsByProject`/`listMyReviews` | **保持实时配置**（仅影响标签展示，不影响决策；改固化需逐条查询，代价过大） |

## 6. recreateReview 的特殊处理

从 rejected 评审单"重新发起"时，使用**当前最新配置**固化（调 `buildFrozenRule`），而非复制源单旧规则。语义上"重新发起"= 使用最新配置重新创建。

## 7. plugin.yaml + ones.d.ts 同步

新增字段后必须同时更新 `config/plugin.yaml`（实体定义）和 `backend/src/ones.d.ts`（TypeScript 类型），否则 `review.set()` 类型检查报错。

```yaml
# plugin.yaml
resolution_rule_json:
  type: text
  length: 65535
  default: ''
config_frozen_at:
  type: integer
  length: 16
  default: 0
config_version_note:
  type: text
  length: 256
  default: ''
```

## 8. 前端提示

- 配置页保存成功：「配置已保存，仅对后续新建评审单生效，已创建评审单不受影响。」
- 评审详情页（`config_frozen_at > 0` 时）：「本评审单按创建时配置执行，后续插件配置变更不影响本评审单。」

## 9. 历史数据兼容

| 状态 | 处理 |
|------|------|
| 已完成/已驳回 | 只读，不补规则 |
| 草稿 | 删除重建，或进入编辑时补写 |
| 评审中/待决议/整改中/复审中 | 返回缺少固化规则错误，建议重新创建 |

`submitOpinion` 对旧数据特殊处理：try/catch 跳过自动流转但不阻塞提交（避免旧评审单完全不可用）。

---

## 10. v1.25.0 扩展：四类模板属性固化

v1.24.0 只固化了决议规则。v1.25.0 把材料模板、指标模板、角色模板、Checklist 模板也固化到评审单自身，真正闭合"配置变更不影响已创建评审单"。

### 10.1 两种固化策略的取舍

| 策略 | 适用场景 | 旧数据处理 | 代表函数 |
|------|---------|-----------|---------|
| **抛错不兜底** | 决议规则——逻辑必须精确，不能用"大概正确"的实时配置 | 抛错，建议重建 | `getResolutionRuleForReview` |
| **固化优先+实时兜底** | 材料/指标/角色/Checklist——展示和校验，旧数据用实时模板"足够正确" | 自动回退实时模板 | `getRoleTemplatesForReview`、`getMaterialRequired` 等 |

选择依据：旧数据用实时模板兜底是否会导致**错误的业务决策**。决议规则会（计票结果变），材料展示不会（最多名称对不上）。

### 10.2 兜底读取函数模式

每类模板封装一个 `getXxxForReview(rv)` 或 `getXxx(entity)` 函数，检查固化字段是否有值，有则用固化值，无则回退实时模板：

```typescript
// 评审单级固化（JSON 字段存整个数组）
async function getRoleTemplatesForReview(rv: any): Promise<any[]> {
  const raw = rv.role_templates_json
  if (raw) {
    try {
      const arr = JSON.parse(raw)
      if (Array.isArray(arr) && arr.length > 0) return arr
    } catch {}
  }
  return filterRolesByType(await qAll(roleTpl), rv.review_type || 'dcp')
}

// 实体级固化（字段直接存在子实体上）
async function getMaterialRequired(mat: any): Promise<number> {
  if (mat.required !== undefined && mat.required !== null && mat.required !== '') {
    return Number(mat.required) || 0
  }
  const tpl = (await qAll(matTpl)).find(t => t._key === mat.template_id)
  return tpl?.required ? 1 : 0
}
```

**判断"有值"的技巧**：字符串字段用 `!== ''`，数值字段用 `!== undefined && !== null && !== ''`（KV 存储返回的空值可能是空字符串而非 undefined）。

### 10.3 固化字段清单

| 实体 | 新增字段 | 固化内容 |
|------|---------|---------|
| `dcp_review` | `role_templates_json` | role_name, must_vote, has_veto, sort_order, review_type |
| `dcp_review` | `checklist_templates_json` | template_id, phase_code, role_name, item_text, sort_order |
| `dcp_review_material` | `material_name`, `required`, `responsible_role`, `sort_order` | 材料模板属性冗余 |
| `dcp_review_indicator` | `indicator_name`, `threshold_type`, `yellow_threshold`, `red_threshold`, `sort_order` | 指标模板属性冗余 |

### 10.4 KV 实体字段保留陷阱（关键）

**KV 存储 `entity.set()` 是全量覆盖，不是增量更新。** 新增固化字段后，所有已存在的 `matItem.set()` / `indData.set()` 调用必须显式带上固化字段，否则会被覆盖为默认值。

受影响的写入点（v1.25.0 已修复）：
- `uploadMaterial` — 上传文件时保留 material_name/required/responsible_role/sort_order
- `removeMaterialFile` — 清除文件时同上
- `updateMaterialStatus` — 更新状态时同上
- `updateIndicators` — 更新指标值时保留 indicator_name/threshold_type/yellow_threshold/red_threshold/sort_order

**全局搜索 `entity.set(` 确认所有写入点都带上了新字段**，不能只改 createReview 和 recreateReview。

### 10.5 recreateReview 的模板策略

重新发起评审时，材料/指标以**新模板为准重新带出**，源单数据按 template_id 匹配保留：

```typescript
// 材料：新模板带出，源单文件按 template_id 匹配保留
const srcMatMap = new Map(srcMats.map(m => [m.template_id, m]))
const newMats = await qAll(matTpl, ...)  // 按当前模板
for (const m of newMats) {
  const src = srcMatMap.get(m._key)
  await matItem.set(..., {
    ...newTemplateFields,
    file_data: src?.file_data || '',  // 源单文件按匹配保留
  })
}
```

**不要直接复制源单 matItem**——如果模板增删了材料项，直接复制会产生指向已删除模板的孤立记录。

指标同理：新模板带出，源单 current_value 按 template_id 匹配保留，risk_color 用新模板阈值重新计算。

### 10.6 Checklist 固化时机

v1.24.0 在 `startReview` 时复制 Checklist 到 `checklist_json`。v1.25.0 在 `createReview` 时写入 `checklist_templates_json`，`startReview` 改为从固化模板读取初始化。

固化时机从 startReview 提前到 createReview 后，草稿态评审单也不受 Checklist 模板变更影响。

### 10.7 快照构建函数也要审计（v1.25.1 修复）

**Pitfall**：新增固化字段后，只审计了校验/展示路径，漏了快照构建路径。

`publishResolution` 的 `based_on_votes` 决议快照中，`indicator_name` 仍从实时 `indTpl` 读取：

```typescript
// v1.25.0 有 bug — 快照读实时模板
const allIndTpls = await qAll(indTpl)
const snapshotIndicators = snapIndicators.map((ind: any) => {
  const tpl = allIndTpls.find((t: any) => t._key === ind.template_id) as any
  return { indicator_name: tpl?.indicator_name || '', ... }  // ← 实时模板
})
```

v1.25.1 修复为优先读固化字段：

```typescript
const frozenName = ind.indicator_name || ''
const tpl = !frozenName ? allIndTpls.find(t => t._key === ind.template_id) as any : null
return { indicator_name: frozenName || tpl?.indicator_name || '', ... }
```

**审计清单**：全局搜索所有读取模板名称/属性的位置（`grep indicator_name|material_name|required|threshold`），确认每个都走"固化优先+实时兜底"模式。快照构建函数（`publishResolution` 的 `based_on_votes`）是最容易遗漏的，因为它不参与校验流程，只写不读，出 bug 不报错只产脏数据。
