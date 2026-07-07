# ONES 插件前端 UI 布局规范

## 核心问题：tab 内容区缺少统一白色容器

ONES 插件详情页通常用 tab 切换多个 Panel 组件。如果 tab 入口直接渲染 `<Panel />` 而 Panel 内部又是裸 `<div>` + `<table>`，当数据量增大（评审人多、关联工作项多、Checklist 展开后）时，会出现"白色卡片背景没有包含住所有内容"——因为没有任何元素提供稳定的白色背景包裹。

## 标准样式定义

在模块共享样式对象 `S`（`const S: Record<string, any> = {...}`）中补充：

```tsx
tabPanel: {
  background: '#fff',
  border: '1px solid #e8e8e8',
  borderRadius: 8,
  padding: 16,
  marginBottom: 12,
  boxSizing: 'border-box' as any,
},
tableWrap: {
  width: '100%',
  overflowX: 'auto' as any,
  overflowY: 'visible' as any,
},
```

## 应用规则

### 1. tab 入口层统一包 tabPanel

```tsx
// ✅ 正确：入口层包 tabPanel，子组件只负责内部内容
{activeTab === 'reviewers' && (
  <div style={S.tabPanel}>
    <ReviewersPanel data={data} ... />
  </div>
)}

// ❌ 错误：Panel 裸渲染，无白色容器
{activeTab === 'reviewers' && <ReviewersPanel data={data} ... />}
```

**注意**：如果 Panel 内部已经包了 `tabPanel`，入口层不要再包，避免卡片套卡片。推荐由入口统一包，子组件只负责内容。

### 2. 所有 table 套 tableWrap

```tsx
// ✅ 正确：表格套 tableWrap，横向溢出时表格内部滚动
<div style={S.tableWrap}>
  <table style={S.table}>...</table>
</div>

// ❌ 错误：表格直接渲染，列多/长文本时横向撑破容器
<table style={S.table}>...</table>
```

### 3. 列表页容器 overflow 调整

列表页已有的 `background:'#fff' + overflow:'hidden'` 容器，把 `overflow:'hidden'` 改为 `overflowX:'auto', overflowY:'visible'`——保留圆角裁切能力但不阻断纵向内容溢出。

### 4. AuditPanel 等冗余白底容器

AuditPanel 原本有内层 `<div style={{ background:'#fff', borderRadius:8, border:'1px solid #f0f0f0', overflow:'hidden' }}>` 包裹表格。直接换成 `<div style={S.tableWrap}>`，避免 tabPanel 内再嵌一层白底（视觉冗余）。

## 反面案例

只给 `<table>` 加 `background:'#fff'` 是不够的——标题、提示信息、空态、按钮区仍游离在白底外。整个 tab 内容（含标题和按钮）都要在 `tabPanel` 内。

## 全局治理清单（v1.16.3 实际执行）

需要套 `tabPanel` 的 tab（6 个）：
- 评审资料 / 评审人与意见 / 关联工作项 / Checklist / 决议快照 / 审计日志

需要套 `tableWrap` 的表格（按模块）：
- dcp-review-tab：ReviewersPanel 编辑态+只读态、MaterialsPanel 交付物+指标、LinkedIssuesPanel、AuditPanel、发布决议评审意见汇总、ReviewerWorkspace 评审资料+指标+关联工作项
- dcp-reviewer-workspace：列表表格（同时加 card 包裹）、2 处评审意见汇总

## 验证用例

1. **TR/DCP 评审详情 → 评审人与意见 tab**：8+ 评审人 → 白底完整覆盖最后一行
2. **关联工作项**：10+ 条 → 完整位于白色容器内，长标题不撑破
3. **Checklist 全展开**：内容在白色容器内，页面滚动正常
4. **评审工作台列表有数据时**：表格在白色容器内
5. **横向空间不足**：表格内部横向滚动，不撑破外层

## 配置页条件隐藏 DCP/TR 类型 tab

### 问题

模板配置页（`dcp-config-page`）顶部 DCP/TR tab 是全局渲染的。但 `IPD流程图` 配置对应全局字段 `ipd_flow_layout`，不按 `review_type` 区分——页面显示 DCP/TR 切换会误导用户以为各有独立流程图。

### 修复

用当前菜单 key 条件渲染 tab bar：

```tsx
{nav !== 'ipdflow' && (
  <div style={{ display: 'flex', gap: 0, marginBottom: 16, borderBottom: '1px solid #e8e8e8' }}>
    {(['dcp', 'tr'] as const).map(t => (
      <button key={t} onClick={() => setReviewType(t)} ...>
        {t === 'dcp' ? 'DCP 决策评审' : 'TR 技术评审'}
      </button>
    ))}
  </div>
)}
```

### 注意

- **不要删除 `reviewType` 状态**——其他菜单（节点模板/材料模板/指标模板/评审角色/Checklist/决议规则）仍依赖它
- **不要把 `ipd_flow_layout` 拆成 `{ dcp: ..., tr: ... }`**——这会把单张流程图拆成两套配置，与产品预期相反
- `IpdFlowLayoutConfig` 组件的 props 和保存逻辑保持不变

## 禁止使用浏览器 confirm() — 改为页面内展开式确认

用户明确反馈：浏览器原生 `confirm()` 弹窗与插件页面交互割裂，体验差。所有需要二次确认的操作（如"开始复审"、"撤回评审"、"删除评审"、"重新发起"）必须改为**页面内展开式确认**。

**❌ 禁止**：
```typescript
if (!confirm('确认开始复审？评审人提交状态将重置')) return
```

**✅ 正确 — 页面内展开式确认**：
```typescript
const [showConfirm, setShowConfirm] = useState(false)

// 按钮：点击后展开确认区，不直接执行
{!showConfirm && (
  <button onClick={() => setShowConfirm(true)}>开始复审</button>
)}

// 确认区：提示文字 + 确认/取消按钮
{showConfirm && (
  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8,
    background: '#fff7e6', padding: '4px 12px', borderRadius: 6, border: '1px solid #faad14' }}>
    <span style={{ fontSize: 12, color: '#fa8c16' }}>确认开始复审？评审人提交状态将重置</span>
    <button onClick={handleConfirm} disabled={loading}>{loading ? '处理中…' : '确认'}</button>
    <button onClick={() => setShowConfirm(false)}>取消</button>
  </span>
)}
```

**设计要求**：
1. 确认区用带颜色的行内区块（橙色边框+浅橙背景表示警告）
2. 包含提示文字说明操作后果
3. "确认"按钮有 loading 状态
4. "取消"按钮收起确认区
5. 成功后自动收起确认区（`setShowConfirm(false)` 在 `finally` 或成功分支中调用）

**同样适用于**：撤回评审（已有 `showRecallForm` 展开式确认，符合规范）、删除评审、重新发起、清除文件等操作。

## 相关参考

- `references/svg-techniques.md` — SVG path 圆角技术（roundedPoly 函数），用于 IPD 流程图阶段块圆角
