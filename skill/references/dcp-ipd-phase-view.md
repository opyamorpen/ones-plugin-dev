# DCP IPD 阶段视图 — 设计决策（v1.11.34 讨论确定，待实现）

## 需求

每个项目下的 DCP 阶段评审按"每阶段只通过一次"为前提。在项目内 DCP 评审 tab 列表页顶部展示 IPD 阶段流程图，直观展示当前项目处于哪个阶段。

## 阶段判定逻辑

```
对每个阶段（按 sort_order 排序），看该项目下该阶段的所有评审单：
  - 有 completed 且 final_conclusion ∈ {pass, conditional_pass} → 该阶段"已通过"
  - 有 draft 或 reviewing → 该阶段"进行中"
  - 全部 rejected → 该阶段"未通过待重发"

项目当前阶段 = 第一个非"已通过"的阶段
```

**关键规则**：
- `conditional_pass` 算"通过"（用户明确确认）
- 同一阶段多条评审单（如第一轮 rejected，第二轮 pass）→ 该阶段存在 pass 即算通过
- rejected 评审单不算推进阶段

## 视觉设计 — IPD 漏斗模型

**核心原则**：前 2 个阶段是"筛选漏斗"（创意/方案收敛），第 3 个起是"执行管道"（方向已定）。

- **前 2 个阶段**（sort_order 0, 1）：梯形，逐渐收窄（CSS `clip-path: polygon()`）
- **第 3 个阶段起**：等宽矩形（与第 2 阶段底部同宽）

```
 ┌──────────────────────────────────┐
 │  DCP1 概念决策       ✅ 已通过    │   ← 最宽（梯形）
 └────────────────────────────────┘
   ┌──────────────────────────────┐
   │  DCP2 计划决策   ✅ 已通过     │   ← 收窄（梯形）
   └────────────────────────────┘
     ┌──────────────────────────┐
     │  DCP3 原型评审 🔵 评审中   │   ← 等宽矩形
     └──────────────────────────┘
     ┌──────────────────────────┐
     │  DCP4 量产评审 ⬜ 待启动    │   ← 等宽矩形
     └──────────────────────────┘
```

**状态颜色**：
- 已通过（含 conditional_pass）→ 绿色
- 当前进行中（draft/reviewing）→ 蓝色高亮
- 未启动（无评审单）→ 灰色
- 全部驳回 → 红色

**收窄规则**：按 `sort_order` 位置决定形状，不绑 phase_code 名称。前 2 个梯形，第 3 个起矩形。阶段数量可变（3-6+）。

**交互**：点击阶段可跳转对应评审单详情。

## 重新发起评审（recreateReview）

决议未通过（rejected）的评审单，可"重新发起"创建新评审单。

### 方案选择：创建新评审单（方案 A）

- 旧 rejected 评审单保留为历史记录
- 新评审单：新 UUID、新编号、同 phase_code、同 project_uuid
- **从被驳回评审单复制**：材料（含文件附件 file_data）、指标、评审人配置
- 新评审单状态为 `draft`，完全可编辑
- 阶段判定逻辑自然兼容：该阶段有 pass 的评审单就算通过

### 复制范围

- 材料模板配置 ✅
- 材料文件附件（file_data）✅ — 沿用原附件
- 指标数据 ✅
- 评审人配置 ✅
- 提交状态重置为 pending / 0

### 前端提示文案

重新发起时提示用户确认附件是否需要更新：
```
已沿用上次评审的材料附件，请确认是否需要更新
```

### 后端接口

```
POST /dcp/review/{review_uuid}/recreate
Body: { creator_uuid: string }
Response: { review_uuid: string, review_number: string }
```

后端逻辑：
1. 读取源评审单（校验 status === 'rejected'）
2. createReview 创建新评审单（同 phase_code, project_uuid, project_identifier）
3. 复制材料（含 file_data/file_name）、指标、评审人到新评审单
4. 返回新评审单 UUID

## 展示位置

IPD 阶段流程图放在 `dcp-review-tab` 列表页顶部（评审列表上方）。用已有 `loadList` 返回的评审单数据 + 阶段模板配置，前端计算阶段状态，不需要改后端 API。

## 阶段模板配置来源

阶段定义在配置页（`dcp-config-page`）的 `PhaseTemplates` 中配置，存储在 `dcp_phase_template` 实体。字段：`phase_code`, `phase_name`, `sort_order`。

前端获取阶段列表：调 `getPluginConfig` API（返回 `{ config, phases, materials, indicators, roles }`）。
