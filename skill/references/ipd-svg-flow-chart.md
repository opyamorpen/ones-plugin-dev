# v1.13.0 IPD 流程图 SVG 改造

## 背景

v1.11.46 的 IPD 流程图用 CSS clip-path 透视漏斗实现，把 DCP 节点直接渲染成主阶段卡片。用户提供了详细改造方案，要求改为三层 SVG 结构：中间灰色主阶段带 + 上方 DCP 菱形 + 下方 TR 三角。

## 核心架构变化

### 从 CSS clip-path 到 SVG

★**v1.13.0 关键方向转变**：之前 dcp-ui-patterns.md 中"CSS 优先，能用 CSS 不用 SVG"的偏好**在复杂多层流程图场景下被推翻**。用户改造方案明确要求"主图建议用 SVG 实现，避免 HTML clip-path 和 border 在缩放下错位"。

**适用范围**：
- 简单单层形状（卡片、标签、按钮）→ 仍用 CSS
- 多层流程图（主阶段带 + 里程碑节点 + 连接线）→ 用 SVG

### 三层结构

```
IPD 主阶段带（中间灰色带）
  ├─ 上方 DCP 菂形节点（红色菱形）
  └─ 下方 TR 三角节点（红色三角）
```

主阶段：概念 → 计划 → 开发 → 确认 → 发布
上方：CDCP、PDCP、流片DCP、EDCP、ADCP（菱形）
下方：TR1-TR6（三角）

## ipd_flow_layout 配置

### 存储方式

复用 `dcp_base_config` 实体，key = `ipd_flow_layout`，value = JSON 字符串。**不新建实体**。

```typescript
// 后端 getPluginConfig 读取
let ipdFlowLayout = DEFAULT_IPD_FLOW_LAYOUT
try {
  const fl = await baseCfg.get('ipd_flow_layout')
  if (fl && fl.value) ipdFlowLayout = JSON.parse(fl.value)
} catch { /* 用默认值 */ }

// 后端 savePluginConfig 保存
if (b.ipd_flow_layout) await baseCfg.set('ipd_flow_layout',
  { key: 'ipd_flow_layout', value: typeof b.ipd_flow_layout === 'string' ? b.ipd_flow_layout : JSON.stringify(b.ipd_flow_layout) })
```

### 数据结构

```json
{
  "stages": [
    { "code": "concept", "name": "概念", "shape": "taper", "widthRatio": 1.1 },
    { "code": "plan", "name": "计划", "shape": "taper", "widthRatio": 1.5 },
    { "code": "develop", "name": "开发", "shape": "rect", "widthRatio": 2.8 },
    { "code": "confirm", "name": "确认", "shape": "rect", "widthRatio": 1.5 },
    { "code": "release", "name": "发布", "shape": "rect", "widthRatio": 1.4 }
  ],
  "markers": [
    { "phaseCode": "DCP1", "reviewType": "dcp", "stage": "concept", "position": 1, "side": "top", "shape": "diamond" },
    { "phaseCode": "TR1", "reviewType": "tr", "stage": "concept", "position": 1, "side": "bottom", "shape": "triangle" }
  ]
}
```

### 字段含义

**stages**（主阶段带）：
- `code`: 主阶段唯一标识
- `name`: 展示名称
- `shape`: `taper`（左宽右窄收窄段）或 `rect`（矩形段）。★v1.13.2 修正：taper 不是"右侧斜切"，而是上下边倾斜、左右边竖直的收窄段。配置页文案显示为"收窄段"/"矩形段"
- `widthRatio`: 宽度比例，用于计算横向占比

**markers**（里程碑节点）：
- `phaseCode`: 对应节点模板的 `phase_code`（必须来自已有节点模板）
- `reviewType`: `dcp` 或 `tr`
- `stage`: 挂在哪个主阶段上
- `position`: 在该主阶段中的相对位置，0 到 1
- `side`: `top`（上方）或 `bottom`（下方）
- `shape`: `diamond`（DCP 菱形）或 `triangle`（TR 三角）

★**ipd_flow_layout 只用于绘图定位**，不参与评审创建、依赖校验、决议流程。业务依赖仍由 `dependencies` 字段控制。

## SVG 渲染要点

### 坐标计算

```typescript
const VIEWBOX_W = 1000
const STAGE_H = 60
const STAGE_Y = 120  // 主阶段带 Y 坐标
const STAGE_GAP = 4

// 按 widthRatio 计算每个阶段宽度
const totalRatio = stages.reduce((s, st) => s + st.widthRatio, 0)
const stageWidths = stages.map(st => (st.widthRatio / totalRatio) * availW)

// marker 绝对 X 坐标 = 阶段起点 + 阶段宽度 × position
function markerX(m) {
  const idx = stages.findIndex(s => s.code === m.stage)
  return stageXs[idx] + stageWidths[idx] * m.position
}
```

### 梯形路径（前两个阶段）— v1.13.2 重写

★v1.13.2 重大修正：taper 不再是"右侧斜切"，而是"左宽右窄、上下边倾斜"的收窄段。

旧版（v1.13.0，已废弃）用 `x + width - TAPER` 做右侧斜切，导致形状像被裁掉一角。

新版（v1.13.2）根据每段左右高度生成 polygon path：

```typescript
const bandCenterY = 150
const HEIGHTS = [74, 62, 52]  // concept左, concept右=plan左, plan右=矩形

function stagePath(idx) {
  const x = stageXs[idx], w = stageWidths[idx]
  const shape = stages[idx].shape
  let leftH, rightH
  if (shape === 'taper' && idx === 0) { leftH = HEIGHTS[0]; rightH = HEIGHTS[1] }
  else if (shape === 'taper' && idx === 1) { leftH = HEIGHTS[1]; rightH = HEIGHTS[2] }
  else { leftH = HEIGHTS[2]; rightH = HEIGHTS[2] }
  const lt = bandCenterY - leftH / 2
  const lb = bandCenterY + leftH / 2
  const rt = bandCenterY - rightH / 2
  const rb = bandCenterY + rightH / 2
  return `M ${x} ${lt} L ${x + w} ${rt} L ${x + w} ${rb} L ${x} ${lb} Z`
}
```

效果：concept 左侧最高(74) → 右侧收窄(62) = plan 左侧 → 右侧继续收窄(52) = 后续矩形高度。相邻边界高度连续，视觉上像一条从左到右逐渐收窄后稳定的流程带。

### 菱形和三角

```typescript
function diamondPoints(cx, cy, size) {
  return `${cx},${cy - size} ${cx + size},${cy} ${cx},${cy + size} ${cx - size},${cy}`
}
// ★v1.13.2 修正：TR 三角顶点朝上（指向主阶段带），不是倒三角
// 正确：apex在上，base在下
const TR_APEX_Y = 184, TR_BASE_Y = 204
const triPoints = `${x},${TR_APEX_Y} ${x - TRI_S},${TR_BASE_Y} ${x + TRI_S},${TR_BASE_Y}`
```

★**v1.13.2 方向纠正**：之前 TR 三角是倒三角（顶点朝下），用户明确指出"三角形方向反了"。正确方向是顶点朝上，指向主阶段带，表达"从下方向主流程带打点/指向"的关系。

### 节点状态颜色 — v1.13.2 统一规则

★v1.13.2 重大修正：pending 不再用红色，改为灰色。去掉所有状态文字标签。

```typescript
// 统一状态颜色（v1.13.2）
const MARKER_COLOR = {
  passed: '#25B864',   // 绿
  active: '#2B6FD6',   // 蓝
  pending: '#B8C0CC',  // 灰（★不再用红色 #E0454B 兜底）
  rejected: '#E0454B', // 红
}
```

★**v1.13.2 去掉状态文字**：图中不显示"已通过/进行中/待启动/未通过"等文字。DCP/TR 节点只显示节点名称和图形，状态只通过颜色体现。

### 主阶段带颜色 — v1.13.2 新增

主阶段带也跟随状态，但比 marker 更浅：

```typescript
const STAGE_STYLE = {
  passed:   { fill: '#E8F5ED', stroke: '#25B864', text: '#25613E' },
  active:   { fill: '#EAF2FF', stroke: '#8CB8FF', text: '#2B5CA8' },
  pending:  { fill: '#F0F1F3', stroke: '#D9DEE7', text: '#4A5260' },
  rejected: { fill: '#FFE9E6', stroke: '#E0454B', text: '#B42318' },
}
```

阶段状态优先级：active > passed > rejected > pending（一个阶段只要有节点进行中，阶段就显示为进行中；所有节点完成后才显示为已完成）。

### DCP 竖线 — v1.13.2 所有 DCP 节点都有

★v1.13.2 改动：所有上方 DCP 节点都画竖线连接主阶段带（不只是 passed 状态）。

```jsx
// 竖线颜色跟随节点状态
<line x1={x} y1={DCP_DIAMOND_Y + DIAMOND_S} x2={x} y2={topY}
  stroke={color} strokeWidth="1.5"
  strokeDasharray={status === 'pending' ? '3,3' : 'none'}
  opacity={status === 'pending' ? 0.35 : 0.65} />
```

- 已完成：绿色实线
- 进行中：蓝色实线
- 待启动：灰色虚线

TR 节点不需要竖线。

## 前端数据加载变化

### 阶段图使用全量数据

★**v1.13.0 重要变化**：阶段图不再跟随当前 tab 过滤数据。

- `loadList` 一次加载全部评审（不传 `review_type`），存入 `allReviews`
- DCP/TR tab 切换改为**客户端过滤**（`allReviews.filter(r => r.review_type === t)`），不再重复调 API
- 阶段图组件 `IPDFlowChart` 接收 `allReviews` 全量数据

### TR tab 不显示阶段图

用户明确要求：TR 评审 tab 下无需展示 IPD 阶段进度图。

```tsx
{view === 'list' && reviewType === 'dcp' && phases.length > 0 && (
  <IPDFlowChart layout={ipdFlowLayout} phases={phases} reviews={allReviews} onPhaseClick={loadDetail} />
)}
```

## 配置页 IPD 流程图配置

配置页新增「📐 IPD流程图」导航项（`ipdflow`），可编辑：
- 主阶段列表（code/名称/形状/宽度比例）
- 节点挂载关系（phaseCode 下拉从已有节点模板选择/所属阶段/上方下方/位置比例）

★**phaseCode 必须来自已有节点模板**，不允许手填不存在的 phaseCode。下拉选项从 `phases` state 生成。

## 文案调整

v1.13.0 用户要求改名（纯文案，不影响逻辑）：
- "阶段模板" → "节点模板"
- "DCP/TR 阶段配置" → "DCP/TR 节点配置"
- "添加阶段" → "添加节点"
- "暂无阶段配置" → "暂无节点配置"

## 降级处理

- 配置缺失（`ipd_flow_layout` 为 null）→ 组件返回 null，不渲染
- marker 找不到对应 phaseCode → 显示 phaseCode 作为标签（不崩溃）
- stages 为空 → 返回 null

## 组件替换注意事项

旧组件名 `IpdPhaseFlow` → 新组件名 `IPDFlowChart`。替换时需同步修改：
1. 组件定义（文件末尾）
2. 组件调用处（`<IpdPhaseFlow ...>` → `<IPDFlowChart ...>`)
3. props 接口（新增 `layout` 参数，`phases` 传全量不再 filter）
