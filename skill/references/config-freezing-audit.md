# 配置固化审计方法论（Config Freezing Audit）

`config-freezing-pattern.md` 记录的是决议规则固化的**实现模式**。本文件记录的是**如何审计"某类配置是否真的全部固化"**，以及 v1.24.0 时对其余 4 类模板（材料/指标/角色/Checklist）的实测状态。

## 1. 审计方法（可复用）

收到"X 是否已固化"的判断/方案文档时，**不要直接采信文档结论**，按下述步骤对照代码：

1. **找固化写入点**：搜实体创建函数（createReview / recreateReview）里对目标字段的 `.set()` 调用，确认写入的是值还是引用（template_id）。
2. **找实时读取点**：搜 `qAll(<模板实体>)` 的所有调用点，逐个判断它是否处于"流程中评审单"的路径上（校验/展示/计票）。
3. **区分"实例固化"与"属性固化"**：子实体（matItem/indData）存 `template_id` 不等于属性固化——若后续校验/展示仍回查模板实体取 name/required/threshold，则属性未固化。
4. **区分"决议路径"与"维护路径"**：同一模板可能决议计票已固化（走 `_frozen`）但草稿态维护校验仍读实时模板。
5. **区分"创建时固化"与"发起时固化"**：固化时机在 startReview 而非 createReview，意味着草稿态评审单仍受模板变更影响。

## 2. 状态矩阵

### v1.24.0（决议规则已固化，其余 4 类未固化）

| 模板类别 | 实例固化 | 属性固化 | 仍读实时模板的路径 | 严重度 |
|---------|---------|---------|------------------|--------|
| 决议规则 | ✅ resolution_rule_json | ✅ 含 _frozen 角色展开 | 无（列表页保持实时，仅影响标签） | 完成 |
| 材料模板 | ✅ createReview 带出 matItem | ❌ 只存 template_id | startReview 必填校验、getReviewDetail 展示 | 高 |
| 指标模板 | ✅ createReview 带出 indData | ❌ 只存 template_id | saveIndicator 实时算 risk_color、startReview 红线校验 | 高 |
| 角色模板 | 决议部分 ✅(_frozen) | 维护部分 ❌ | startReview 必投校验、updateReviewers、listMyReviews 决议就绪 | 中 |
| Checklist | startReview 时复制到 checklist_json | — | 仅草稿态发起前读实时 checkItem | 低 |

### v1.25.0（全部固化完成）

| 模板类别 | 固化方式 | 读取函数 | 状态 |
|---------|---------|---------|------|
| 决议规则 | `resolution_rule_json` + `_frozen` | `getResolutionRuleForReview`（抛错不兜底） | ✅ v1.24.0 |
| 材料模板 | `dcp_review_material` 冗余 material_name/required/responsible_role/sort_order | `getMaterialRequired`/`getMaterialName`（固化优先+实时兜底） | ✅ v1.25.0 |
| 指标模板 | `dcp_review_indicator` 冗余 indicator_name/threshold_type/yellow_threshold/red_threshold/sort_order | `getIndicatorThreshold`/`calcRiskColor`（同上） | ✅ v1.25.0 |
| 角色模板 | `dcp_review.role_templates_json` | `getRoleTemplatesForReview`（同上） | ✅ v1.25.0 |
| Checklist | `dcp_review.checklist_templates_json`（createReview 时写入） | `getChecklistTemplatesForReview`（同上） | ✅ v1.25.0 |

## 3. 关键代码定位（v1.24.0 行号）

- 固化写入：`createReview` L974-976、`recreateReview` L1111-1113
- 固化读取函数：`getResolutionRuleForReview` L550（旧数据抛错不兜底）
- `_frozen` 构建：`buildFrozenRule` L534-541
- 材料实时回查：L1588(startReview)、L1192(detail)
- 指标阈值实时算：L2020-2035(saveIndicator)、L1604-1612(startReview红线)
- 角色模板实时读：L1545(startReview)、L2063(updateReviewers)、L1455(listMyReviews)
- Checklist 复制时机：L1617-1630（在 startReview，非 createReview）

## 4. v1.25.0 已实现的固化方案（替代下方历史建议）

v1.25.0 已按以下方式实现全部 4 类模板固化，详见 `config-freezing-pattern.md` 第 10 节：

- **材料/指标**：子实体冗余模板属性字段（material_name/required、threshold_type/red_threshold 等），读取函数固化优先+实时兜底
- **角色模板**：`dcp_review.role_templates_json` 存完整角色数组（含 must_vote/has_veto），`getRoleTemplatesForReview` 读取
- **Checklist**：`dcp_review.checklist_templates_json` 在 createReview 时写入，startReview 从固化模板初始化

### 历史建议（v1.24.0 时的推荐方向，已实现）

用户已认可"最小变更、不重构存储模型"原则。推荐方案：

**材料/指标（属性未固化）**：在 createReview 带出实例时，把模板关键属性冗余写入子实体字段（material_name/required、threshold_type/red_threshold/yellow_threshold）。校验和展示侧改为"优先读实例自身字段，缺失时回退实时模板"兼容旧数据。不另建冻结 JSON 字段，改动面小。

**角色模板（维护部分未固化）**：startReview/updateReviewers 的校验改读 `rule._frozen.mustVoteOrVetoNames`（已固化），不再回查实时 roleTpl。`_frozen` 已含所需展开结果，无需新增存储。

**Checklist（固化时机偏晚）**：把复制时机从 startReview 提前到 createReview，写入 `review.checklist_json`。草稿态评审单创建后即不受模板变更影响。

## 5. 审计时的常见误判

- **"实例已带出 = 已固化"**：错。带出的是 template_id 引用，属性仍实时查。
- **"决议规则固化了 = 角色模板全部固化"**：错。`_frozen` 只固化决议计票依赖的角色展开，维护校验仍读实时。
- **"Checklist 在评审中不受影响 = 已固化"**：部分对。仅在 startReview 后不受影响，草稿态发起前仍受影响。
- **把列表页实时读当作缺陷**：列表页保持实时是设计决策（逐条查固化规则代价过大），不算缺口。
