# 多轮复审数据快照设计

## 问题背景

多轮复审（conditional_pass → 整改 → re_reviewing → 新一轮决议）时，旧轮次的评审人意见会被覆盖丢失。决议快照只存 `based_on_votes`（评审人意见 JSON），信息不足以做决策追溯。

## 当前数据行为（v1.20.7 代码审计）

### 评审材料
- **跨轮共享**，不做轮次隔离。材料实体 `dcp_review_material` 无 `round_no` 字段。
- 复审期间可继续修改材料。进入复审时不重置材料。
- 合理：材料是评审输入，不随轮次变化。

### 评审人及意见
- **原地覆盖**——rvReviewer 实体每轮被重置（`confirmRemediation` 中 `submitted_at=0, conclusion=''`），旧轮次意见只残留在决议快照 `based_on_votes` 中。
- 如果某轮没走到"发布决议"就被撤回/重置，那轮意见彻底丢失。
- `linkedIssue`（整改工作项）无 `round_no` 字段，无法区分某整改项是哪一轮创建的——整改项是跨轮复用的（Round 1 创建 → 整改 → Round 2 检查完成）。

### 决议快照
- 每轮一条 `dcp_resolution` 记录，key 为 `{rid}` (R1) 或 `{rid}_r{n}` (Rn+)。
- 当前快照字段：`final_conclusion`, `condition_notes`, `based_on_votes`, `snapshot_number`, `published_by`, `published_at`, `round_no`。
- `based_on_votes` 是评审人意见 JSON 快照（reviewer_uuid, role_name, conclusion, risk_level, opinion_summary, submitted_at）。
- 历史轮次快照只在前端展示结论+条件说明，不展示意见快照（前端代码 `prevResolutions` 没解析 `based_on_votes`）。

## 设计缺口

1. **评审人意见历史轮次丢失**：rvReviewer 原地覆盖，非决议时刻的意见无快照。
2. **决议快照信息太少**：缺指标、checklist、整改工作项状态。
3. **整改项无轮次归属**：无法追溯"哪个角色之前不通过，经过整改后又通过了"。

## 方案选择

**此文档的每轮快照方案已被更简单的"配置固化"方案替代。** 详见 `references/config-freezing-pattern.md`。

核心差异：
- 每轮快照方案：新建快照实体，每轮生成完整规则快照，支持历史追溯 — 复杂
- 配置固化方案（已采纳）：创建评审单时把决议规则 + 角色展开结果一次性写入 `dcp_review.resolution_rule_json`，后续所有流程读固化数据 — 简单，不新增实体

复审沿用评审单创建时的固化规则（不使用复审开始时的新配置），满足"配置变更不影响已创建评审单"的核心诉求。

以下快照增强方案仍保留参考，若后续需要完整追溯能力时可重新评估。

## 计划方案（待实现）

### 需求1：评审人意见轮次快照
- 每轮结束时（`confirmRemediation` 进入复审时），把当前轮次的评审人意见做快照存到独立存储。
- `getReviewDetail` 按轮次返回历史意见。
- 前端评审人 Tab 下方增加"历史评审意见"折叠区，每轮一个卡片。

### 需求2：决议快照增强
- `publishResolution` 时，快照增加：评审人意见（已有）、指标情况、checklist 完成情况、整改工作项及状态。
- 用独立字段分别存储（避免单个 JSON 超 65535 字节限制），或新建快照实体 `dcp_review_snapshot`。
- 前端决议 Tab 当前快照和历史快照都展示完整全貌（折叠面板）。

### 前端展示方案
- 评审人 Tab：当前轮次表格 + 下方历史轮次折叠卡片（默认展开），表格列增加"整改项"列。
- 决议 Tab：当前快照默认展开（评审意见+指标+checklist+整改项），历史快照折叠展示同样结构。

## 关键约束
- ONES text 字段上限 65535 字节——完整快照在评审人和整改项较多时可能接近上限。
- 快照时机仅在 `publishResolution`（决议是对该轮评审的最终结论）。
- 整改工作项是跨轮复用，快照记录的是"决议发布时的状态"而非"这轮新建的"。
