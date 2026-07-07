# DCP 评审中心 v2 — PRD 对齐架构参考

按产品方案 PRD 从零构建的完整 ONES 1.0 插件实现。核心改进：去除 issue_uuid 绑定、简化状态机、统一评审人模型。

## 架构

| 文件 | 内容 | 行数 |
|------|------|------|
| `config/plugin.yaml` | 13 entities, 16 APIs, 3 modules, 1 ability | ~350 |
| `backend/src/index.ts` | 16 API handlers + 生命周期 + 审计日志 | ~400 |
| `web/.../dcp-review-tab/index.tsx` | 项目评审工作台（列表+创建+5面板）+ 内嵌 ReviewerWorkspace | ~1050 |
| `web/.../dcp-reviewer-workspace/index.tsx` | 独立评审工作台（待办+评审意见+新建工作项+材料预览） | ~850 |
| `web/.../dcp-review-tab/api.ts` | 项目组件 API 层（XHR + /api/plugin/ 路径） | ~90 |
| `web/.../dcp-config-page/index.tsx` | 模板配置页（4 导航） | ~380 |
| `web/.../dcp-config-page/api.ts` | settings 模块 API 层（fetch + 团队级路径） | ~60 |
| `web/.../dcp-team-overview/index.tsx` | 团队评审总览（统计卡片+列表+详情） | ~300 |

## 模块策略

| 模块 | moduleType | 用途 |
|------|-----------|------|
| `dcp-review-tab` | `ones:project:component:new` | 项目内评审工作台，需 ProjectCustomComponent 能力 |
| `dcp-config-page` | `settings` | 插件管理后台：DCP 阶段/材料/指标/角色模板配置 |
| `dcp-team-overview` | `settings` | 插件管理后台：跨项目评审列表+统计+详情 |
| `dcp-reviewer-workspace` | `ones:app:new` | 独立评审工作台：待办/已办列表 + 评审意见 + 材料预览下载 + 新建工作项 |

## API 路径策略

**项目组件**（dcp-review-tab）：使用标准 `/api/plugin/{APP_ID}/...` + XHR + `Ones-Plugin-Id` 头。

**settings 模块**（dcp-config-page, dcp-team-overview）：必须使用团队级路径：
```
/project/api/project/team/{team_uuid}/plugin/{app_id}/api/{path}
```
team_uuid 从 `window.location.hash` 用正则 `\/team\/([A-Za-z0-9]+)` 提取。
两个 settings 模块共享同一个 `dcp-config-page/api.ts` 避免重复。

## 状态机（简化）

```
draft → reviewing → completed
                 → rejected (否决)
```

- **draft**: 可编辑材料、指标、评审人
- **draft → reviewing**: 三重校验（v1.7.34+）：
  1. **评审人校验**：所有 `must_vote` 角色都已指定评审人
  2. **材料校验**：所有 `required=true` 的交付物必须有 `file_data`（即 object_key，表示已真实上传文件到对象存储）
  3. **指标校验**：所有指标 `risk_color !== 'red'`（不超出红线阈值）
  任一校验失败返回具体缺失项名称。调用 startReview()
- **reviewing**: 评审人提交意见（仅限评审工作台，项目内详情页不提供意见提交入口）
- **reviewing → completed/rejected**: 全部评审人提交后，调用 generateResolution()
- 决议生成后不可覆盖，仅允许追加 supplement/rectification

## Entity 设计（13 个）

**全局模板（4）**：`dcp_base_config`(key/value), `dcp_phase_template`(DCP1-4), `dcp_material_template`, `dcp_indicator_template`

**评审角色（1）**：`dcp_reviewer_role` — 6 个固定角色在 Enable() 中初始化

**运行时（8）**：`dcp_review`(评审单), `dcp_review_material`, `dcp_review_indicator`, `dcp_review_reviewer`(统一评审人+意见), `dcp_linked_issue`(关联工作项), `dcp_resolution`(决议快照), `dcp_supplement`(补充/纠偏), `dcp_audit_log`

## 前端组件设计

### 评审工作台（dcp-review-tab）
- 主视图：项目评审列表 + "发起评审"按钮
- 创建表单：阶段(DCP1-4)、标题、会议时间、发起人
- 详情视图（5 个面板）：
  - 评审资料：交付物状态下拉 + 指标值编辑 + 风险色
  - 评审人与意见：评审人表格 + 编辑模式（草稿状态）。**v1.7.27 起移除意见提交表单**——意见仅在评审工作台中由评审人本人填写。
  - 关联工作项：只读汇总（各评审人在评审工作台新建的工作项自动关联），标题可点击跳转到 ONES 工作项详情。**v1.7.46 起移除手工创建/关联表单**。
  - 决议快照：不可覆盖卡片 + 补充/纠偏说明列表 + 追加表单
  - 审计日志：时间线表格

### 配置页（dcp-config-page）
左导航 + 右内容 + 底部固定保存栏：
- 阶段模板：DCP1-4 切换、决议选项（逗号分隔）、决议模板文本
- 材料模板：名称、适用阶段（多选）、必交、责任角色
- 指标模板：名称、适用阶段、单位、阈值类型、黄/红值
- 评审角色：必投/一票否决 勾选

### 团队总览（dcp-team-overview）
- 4 个统计卡片：全部/评审中/已完成/关联工作项
- 可排序评审列表（阶段、标题、项目、状态、评审人进度、工作项数）
- 点击查看详情：基本信息 + 评审人表格 + 决议 + 审计日志

## 构建记录

```bash
npx op format config/plugin.yaml  # 通过
printf 'no-modify\n' | npx op packup  # 后端 14s, 前端 17s, 总 ~31s
```
产物：DCP评审中心-v1.0.0.opk (328KB)，含 3 个 JS bundle。

## 关键模式

### ⚠️ 双工作台同步陷阱

项目组件 `dcp-review-tab/index.tsx` 中的 `ReviewerWorkspace` 组件和独立模块 `dcp-reviewer-workspace/index.tsx` 中的 `ReviewerWorkspace` 是**两个独立代码库**，各自维护材料和意见 UI。任何涉及评审资料预览/下载、评审意见表单的修改，**必须同时更新两处**。

曾多次出现只改一处导致另一处缺功能（如独立版材料无预览/下载按钮，v1.7.47 修复）。

### 文件存储：对象存储替代实体存储
实体 `text` 字段声明 10MB 但实际会断裂——**不能存 base64**。用 ONES `storage.object.upload/download` 获取预签名 URL，浏览器直传。

详见 `references/object-storage-files.md`。

### 材料预览：fetch→Blob→iframe
ONES PluginResponse 只支持 JSON，无法 proxy 二进制流。利用对象存储 URL 与 ONES 同域无 CORS，前端 fetch→Blob→object URL→新窗口 iframe。

详见 `references/material-review-ui.md`。

### 关联工作项：创建在评审工作台，汇总在评审详情
`dcp_linked_issue` 实体含 `linked_by_name`（v1.7.46+）。工作项标题用 `taskUrl()` 生成 ONES 详情链接。评审详情页只读展示。

详见 `references/linked-issues-pattern.md`。

### reviewers_json 快照兜底
`listMyReviews` 优先从 `dcp_review_reviewer` 实体查询评审人，若查询为空则从 review 实体的 `reviewers_json` JSON 字段解析兜底。`startReview` 已有相同模式。防御 ONES 实体分页查询（limit 200）可能遗漏的边界情况。

### ⚠️ 多轮复审通知完整性

进入复审有**两条路径**：`transitionReview`（发起人手动"开始复审"）和 `confirmRemediation`（决议人"发起复审"）。只有 `startReview`（第一轮发起评审）通知了评审人。复审路径最初**没有通知评审人**，导致评审人不知道复审已开始。

**修复模式**：在两个函数中，当 `target_state === 're_reviewing'` 时都添加通知逻辑：
```typescript
if (target_state === 're_reviewing') {
  const notCfg = await getNotifyConfig()
  if (notCfg.enabled && notCfg.on_review_start) {
    // 查询评审人（排除决议角色），发送复审通知
  }
}
```

**通用规则**：当新增状态流转路径时，检查原始路径（如 `startReview`）上的所有副作用（通知、审计、状态重置），确保新路径复制了必要的副作用。

### ⚠️ 多路径校验一致性

`confirmRemediation` 有整改项完成校验（实时查询 ONES API 同步状态 + 检查全部 done），但 `transitionReview` 最初**没有**校验，可以直接从 `remediation_pending` 流转到 `re_reviewing`，绕过整改完成检查。

**修复模式**：在 `transitionReview` 中，当 `target_state === 're_reviewing'` 时复制 `confirmRemediation` 的校验逻辑：
1. 查询所有 `link_type === 'remediation'` 的关联工作项
2. 实时从 ONES API 同步工作项状态
3. 检查是否全部 `issue_status === 'done'`
4. 未全部完成则返回 400 并列出未完成项

**通用规则**：当多个函数可以触发同一状态流转时，校验逻辑必须在所有路径上一致。

### 决议快照在复审轮次的展示

进入复审后 `round_no` 递增，当前轮次没有决议，`data.resolution`（单数）= null，`data.resolutions`（复数）含所有轮次决议。

- **评审单详情**（`dcp-review-tab ResolutionPanel`）：`res` 为 null 时展示历史轮次决议快照，用户需要看到完整脉络
- **评审工作台**（`dcp-reviewer-workspace`）：只用 `data.resolution`（当前轮次），**不回退**到上一轮。工作台是做新决议的地方，展示历史决议会造成混淆

### 快照字段名一致性

决议快照中的 Checklist 渲染曾用 `item.title || item.content` 取检查项文本，实际字段是 `item.item_text`；状态判断用 `'checked'`，实际值是 `'pass'`/`'fail'`/`'unchecked'`。

**通用规则**：快照渲染代码的字段名必须与快照生成代码（`publishResolution` 中的 `based_on_votes` JSON 构建逻辑）一致。修改快照结构时，同步检查渲染端。
