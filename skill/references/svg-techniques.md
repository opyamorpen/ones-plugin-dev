# SVG Path 技巧

## 圆角多边形 path（roundedPoly）

ONES 插件中 IPD 流程图等 SVG 图形用 `<path>` 绘制阶段块，不是 `<rect>`。当阶段块是收窄梯形（左宽右窄斜边）时，不能直接用 `<rect rx={1}>` 加圆角——会丢失斜边形态。

### 解决方案

用二次贝塞尔曲线（Q 命令）在每个顶点处做圆角：保留原顶点坐标，只把每个角拆成"入边结束点 → 1px 贝塞尔拐角 → 出边起点"。

```tsx
type Point = { x: number; y: number }

function pointOnSeg(from: Point, to: Point, dist: number): Point {
  const dx = to.x - from.x, dy = to.y - from.y
  const len = Math.sqrt(dx * dx + dy * dy)
  if (!len) return { x: to.x, y: to.y }
  const r = Math.min(dist, len / 2) / len
  return { x: from.x + dx * r, y: from.y + dy * r }
}

function roundedPoly(pts: Point[], radius = 1): string {
  if (pts.length < 3) return ''
  const segs: string[] = []
  pts.forEach((corner, i) => {
    const prev = pts[(i - 1 + pts.length) % pts.length]
    const next = pts[(i + 1) % pts.length]
    const before = pointOnSeg(corner, prev, radius)
    const after = pointOnSeg(corner, next, radius)
    if (i === 0) segs.push(`M ${after.x} ${after.y}`)
    else { segs.push(`L ${before.x} ${before.y}`); segs.push(`Q ${corner.x} ${corner.y} ${after.x} ${after.y}`) }
  })
  const first = pts[0], last = pts[pts.length - 1]
  const bf = pointOnSeg(first, last, radius)
  const af = pointOnSeg(first, pts[1], radius)
  segs.push(`L ${bf.x} ${bf.y}`)
  segs.push(`Q ${first.x} ${first.y} ${af.x} ${af.y}`)
  segs.push('Z')
  return segs.join(' ')
}
```

### 使用示例

```tsx
// 阶段块 path 生成：4 个顶点 + radius=1
function stagePath(idx: number): string {
  const x = stageXs[idx]
  const w = stageWidths[idx]
  // ... 计算 leftH, rightH ...
  const lt = bandCenterY - leftH / 2
  const lb = bandCenterY + leftH / 2
  const rt = bandCenterY - rightH / 2
  const rb = bandCenterY + rightH / 2
  return roundedPoly([
    { x, y: lt },
    { x: x + w, y: rt },
    { x: x + w, y: rb },
    { x, y: lb },
  ], 1)
}
```

### 注意事项

- **radius 固定 1px**——不要做成配置项，不要扩大到 2 以上。收窄段的斜边在 radius 过大时会被明显削弱
- **只改阶段块 path**——不要改 DCP 菱形 `<polygon>` 和 TR 三角 `<polygon>`，那些用 polygon points 直接渲染
- **不改变顶点坐标**——roundedPoly 保留原始 4 个顶点位置，只在拐角处插入贝塞尔控制点，阶段块整体位置/宽度/高度/收窄形态不变

### 为什么不用 rx/ry

阶段块不是 `<rect>` 而是 `<path>`，且前两个阶段是收窄形态（斜边）。改成 `<rect rx={1}>` 会丢失斜边效果。继续用 `<path>` + 贝塞尔圆角是唯一正确方案。

## IPD 流程图组件结构（DCP评审中心）

IPD 流程图 (`IPDFlowChart` 组件) 位于 `dcp-review-tab/index.tsx`，是 SVG 三层结构：

1. **主阶段带**（`<path d={stagePath(idx)}>`）——5 个阶段，前 2 个是 taper（左宽右窄收窄段），后 3 个是 rect（矩形段）
2. **上方 DCP 菱形节点**（`<polygon points={diamondPoints(...)}>`）——里程碑标记
3. **下方 TR 三角节点**（`<polygon points={...}>`）——顶点朝上的三角形

状态颜色统一：passed=绿(#25B864)、active=蓝(#2B6FD6)、pending=灰(#B8C0CC)、rejected=红(#E0454B)。

主阶段底色只看 DCP 节点（不看 TR），优先级：rejected > active > all passed > partial passed > pending。
