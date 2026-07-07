# DCP 评审中心 UI 设计规范

用户多次反馈积累的 UI 偏好。每次修改 DCP 评审相关前端代码时必须遵循。

## 通用视觉偏好（v1.11.49 总结）

- **先讨论再动手**：复杂 UI 需求（如阶段流程图）先讨论方案、确认细节后再实现
- **不接受"差不多"**：形状、方向、间距、圆角等细节需要精确匹配需求描述
- **迭代到通过为止**：用户会反复纠正直到视觉完全符合预期，每次纠正都要认真执行
- **横向优先**：进度图/流程图默认从左到右横向排列，不要纵向堆叠
- **自适应宽度**：横向布局用 grid `repeat(N, minmax(0, 1fr))` 平均分配，不要写死绝对宽度
- **CSS 优先**：能用 CSS（clip-path、border-radius、grid）实现的形状不要用 SVG，CSS 更轻量且可直接用 border
- ★**v1.13.0 补充：复杂多层流程图用 SVG**：当图表包含主阶段带 + 里程碑节点 + 连接线等多层结构时，用 SVG 而非 CSS clip-path。CSS clip-path 在缩放下 border 错位、多层定位困难。用户改造方案明确要求"主图建议用 SVG 实现，避免 HTML clip-path 和 border 在缩放下错位"。详见 `references/ipd-svg-flow-chart.md`
- **clip-path 注意**：`clip-path: polygon()` 会裁掉元素自身的 `border`。解决办法是**两层结构**（外层 clip-path + `background=边框色`，内层 `inset=borderW` + `background=背景色`），详见 IPD 阶段流程图章节
- **用户会给详细 spec**：当用户提供结构化需求描述（如伪代码或编号列表），严格按描述实现，不要自行发挥
- ★**v1.13.0 术语改名**：用户要求"阶段模版"改为"节点模版"，"DCP/TR 阶段配置"改为"DCP/TR 节点配置"。DCP/TR 在 IPD 语境中是评审节点而非阶段，"阶段"留给 IPD 主阶段（概念/计划/开发/确认/发布）。配置页导航和文案中的"阶段"统一改为"节点"
- ★**v1.13.2 流程图视觉偏好**：用户提供了详细调整方案，核心偏好：(1) 图中不显示状态文字（"已通过/进行中/待启动"），状态只用颜色体现；(2) 待启动必须是灰色 `#B8C0CC`，不能用红色（红色会误解为异常）；(3) TR 三角形顶点朝上指向主阶段带，不用倒三角；(4) 所有 DCP 节点都有竖线连接主阶段带（不只是已通过的）；(5) taper 形状是"左宽右窄收窄段"（上下边倾斜、左右边竖直），不是"右侧斜切"；详见 `references/ipd-svg-flow-chart.md`
- **★方向纠偏要彻底**：当用户说"当前方向是错的，请停止X方案"，必须完全放弃原方向，不要在原方案上微调。v1.11.42 用户明确否决"右侧斜切"后仍需完全切换到"上下边倾斜"才通过
- **★视觉比例要服务语义**：IPD 漏斗模型中，前阶段是"筛选"（收窄），后阶段是"执行管道"（等宽）。不等高等宽是有意的，不要为了"整齐"改回等高卡片
- **★小容器文字溢出（v1.11.45 修复）**：当卡片高度降到 56-64px 时，默认行高 1.5 会导致两行文字（标题+状态）总高超过容器，文字溢出遮挡。必须显式设 `lineHeight: 1.2`，标题降到 15px、状态降到 12px，padding 上下从 10px 降到 6px。计算：15×1.2 + 2 + 12×1.2 = 34.4px + padding 12px = 46.4px < 56px 才安全
- **★底色对比度（v1.11.45 纠正）**：浅色底（如 #F1FBF5、#F7F8FA）在白色页面背景上几乎看不出。底色要加深到能明显区分的程度（如 #DCF5E8 绿、#F7F8FA→#EDF0F4 灰）。不要让用户反馈"颜色太浅跟白色背景看不清"才改

## 评审人显示

- 显示**姓名**（通过 `/project/api/project/team/{team}/members` 解析 UUID → name），不显示原始 UUID
- 评审人表格列：角色 | 评审人(姓名) | 结论 | 风险 | 意见 | 状态

## 材料表（交付物清单）

- **移除「状态」列**（submit_status 不在表格中展示）
- ★**移除「必交」列**（v1.11.29）——用户明确要求不单独增加一列属性，而是在材料名称前加红色 `*` 号标记必交
- 列：材料名称 | 责任角色 | 附件
- 材料名称：必交项前加 `<span style={{ color: '#ff4d4f', marginRight: 4 }}>*</span>`，非必交项无标记

★**多表格一致性陷阱（v1.11.30 修复）**：`dcp-review-tab/index.tsx` 中有**两个**材料表格——可编辑「交付物清单」（~L755）和只读「评审资料」（~L1300）。修改列结构时必须**同步两处**，否则会漂移：
- v1.11.29 只改了只读表，可编辑表仍保留旧 ●/○「必交」列
- 只读表 header 有 4 个 `<th>`（含「必交」）但 body 只有 3 个 `<td>`，列错位
- 空状态行 `colSpan` 也需同步更新（4→3）

**改表列检查清单**（每次增/删表格列必做）：
1. `<thead>` 中的 `<th>` 数量
2. 每一行 `<tr>` 中的 `<td>` 数量（含条件渲染分支）
3. 空状态行的 `colSpan={N}` 值（N = 列数）
4. 同文件中**所有**渲染相同数据的表格（可编辑 vs 只读、列表 vs 详情）
- 进度格式：`已上传 X/Y`（在标题中展示，如「交付物清单（已上传 2/6）」）
- 附件列：`📎 文件名` + 下载按钮（有文件时）；`—`（无文件时）
- editable 模式下额外显示：文件选择按钮 + 清除按钮
- ★**文件选择按钮样式（v1.11.31）**：原生 `<input type="file">` 无法设底色，用 `<label>` 包裹隐藏 input 实现：
  ```tsx
  <label style={{ display: 'inline-block', padding: '4px 12px', borderRadius: 4,
                  background: '#1677ff', color: '#fff', cursor: 'pointer',
                  fontSize: 11, whiteSpace: 'nowrap' as any }}>
    选择文件
    <input type="file" style={{ display: 'none' }} onChange={...} />
  </label>
  ```
  底色 `#1677ff` 与「发起评审」等主操作按钮一致（`S.btn(true)` 的 background）
- ★**清除按钮去图标（v1.11.31）**：清除按钮只保留文字「清除」，不加 🗑 图标
- ★**附件列宽度（v1.11.31）**：宽度 200 太窄，上传附件后换行。改为 360

## ★ 材料预览（v1.11.27 最终方案 — 后端代理 + data URL）

**点击附件文件名即可在当前页面预览**，不需要单独的预览按钮。

★**用户修正（v1.11.25）**：可点击的应该是**用户上传的附件文件名**（`m.file_name`），不是材料模板名称（`m.template.material_name`）。v1.11.23 误把材料名称做成可点击链接，用户明确纠正。

★**预览方案演进（v1.11.23→v1.11.27）**：
- v1.11.23：`fetch→blob→createObjectURL` → CORS 拦截失败
- v1.11.26：`iframe src=预签名URL` → 对象存储自带 `Content-Disposition: attachment`，iframe 仍触发下载，预览框空白后弹下载框
- v1.11.27：**后端代理 + base64 + data URL** → ✅ 唯一可用方案

预签名 URL 的 `getWebUrl()` 返回值带 `Content-Disposition: attachment`，三种前端方案（fetch→blob、iframe src、window.open）全部失败。必须用后端代理：`OPFetch` 请求 `getUrl().internal`（无 CORS、无 Content-Disposition）→ base64 → `data:` URL 放 iframe。

- 有文件时：附件列的 `📎 文件名` 显示为蓝色可点击，`onClick` 调用 `previewMaterial`
- 无文件时：`—`
- 预览方式：**当前页面内 modal overlay**（半透明遮罩 + iframe），不是新窗口
- modal 结构：顶部标题栏（📄 文件名 + ✕ 关闭）+ iframe 填充剩余空间
- 关闭方式：点击遮罩空白处 或 点击 ✕ 按钮
- ★不需要 `URL.revokeObjectURL`（v1.11.27 用的是 data URL，不是 blob URL）
- 预览加载中：显示「加载预览中…」遮罩
- ★**Office 文件预览限制（v1.11.29 确认）**：浏览器 iframe **只能直接渲染** PDF、图片（png/jpg/gif/bmp/webp/svg）、纯文本/CSV。**Office 文件（docx/xlsx/pptx）即使使用 data URL 也无法在 iframe 中渲染**——浏览器会弹出下载框而非显示内容。必须按 MIME 类型分支处理：

```tsx
async function previewMaterial(templateId: string, fileName: string) {
  setPreviewLoading(true)
  try {
    const r: any = await api.getMaterialPreview(reviewUuid, templateId)
    if (r.content) {
      const previewable = ['application/pdf', 'image/png', 'image/jpeg', 'image/gif',
                           'image/bmp', 'image/webp', 'image/svg+xml', 'text/plain', 'text/csv']
      if (previewable.includes(r.mime)) {
        const dataUrl = `data:${r.mime};base64,${r.content}`
        setPreview({ url: dataUrl, name: fileName })
      } else {
        // Office 文件等不支持 iframe 预览，显示提示而非触发下载
        setPreview({ url: '__unsupported__', name: fileName })
      }
    }
  } catch { /* ignore */ }
  finally { setPreviewLoading(false) }
}

// Modal 中条件渲染：
{preview.url === '__unsupported__' ? (
  <div style={{ flex: 1, display: 'flex', flexDirection: 'column',
                alignItems: 'center', justifyContent: 'center', color: '#999' }}>
    <div style={{ fontSize: 48, marginBottom: 16 }}>📄</div>
    <div style={{ fontSize: 14, marginBottom: 8 }}>该文件格式不支持在线预览</div>
    <div style={{ fontSize: 12, color: '#ccc' }}>{preview.name}</div>
  </div>
) : (
  <iframe src={preview.url} style={{ flex: 1, border: 'none', width: '100%' }} />
)}
```

```tsx
function downloadMaterial(templateId: string) {
  api.getMaterialDownloadUrl(reviewUuid, templateId).then((r: any) => {
    if (!r.url) return
    const a = document.createElement('a')
    a.href = r.url
    a.download = ''
    a.style.display = 'none'
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
  }).catch(() => {})
}
```

- ★**预览 CORS 陷阱（v1.11.26 确认，v1.11.27 最终修复）**：`getWebUrl()` 返回的预签名 URL 自带 `Content-Disposition: attachment`，iframe 加载也触发强制下载。三种前端方案（fetch→blob、iframe src、window.open）全部失败。**正确方案**：后端用 `OPFetch` 请求 `getUrl().internal`（无 CORS、无 Content-Disposition）获取文件内容，base64 编码返回 JSON，前端拼 `data:{mime};base64,{content}` 放 iframe。详见 `references/object-storage-files.md`。
- **移除**单独的「预览」按钮

```tsx
// 预览 state
const [preview, setPreview] = useState<{ url: string; name: string } | null>(null)
const [previewLoading, setPreviewLoading] = useState(false)

// 预览函数 — v1.11.27 后端代理 + data URL
async function previewMaterial(templateId: string, fileName: string) {
  setPreviewLoading(true)
  try {
    const r: any = await api.getMaterialPreview(reviewUuid, templateId)  // 后端代理接口
    if (r.content) {
      const dataUrl = `data:${r.mime};base64,${r.content}`
      setPreview({ url: dataUrl, name: fileName })
    }
  } catch { /* ignore */ }
  finally { setPreviewLoading(false) }
}

// 附件列——📎 文件名 可点击预览
<td style={S.td}>
  {hasFile ? (
    <span style={{ color: '#1677ff', cursor: 'pointer', textDecoration: 'underline' }}
          onClick={() => previewMaterial(m.template_id, m.file_name)}>
      📎 {m.file_name}
    </span>
  ) : <span style={{ color: '#999', fontSize: 11 }}>—</span>}
</td>

// Modal overlay（放在组件 return JSX 末尾）
{preview && (
  <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)',
                display: 'flex', flexDirection: 'column', zIndex: 9999 }}
       onClick={() => setPreview(null)}>
    <div style={{ background: '#fff', margin: '24px', borderRadius: 8, flex: 1,
                  display: 'flex', flexDirection: 'column', overflow: 'hidden' }}
         onClick={e => e.stopPropagation()}>
      <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 16px',
                    borderBottom: '1px solid #f0f0f0' }}>
        <strong>📄 {preview.name}</strong>
        <button onClick={() => setPreview(null)}>✕</button>
      </div>
      <iframe src={preview.url} style={{ flex: 1, border: 'none', width: '100%' }} />
    </div>
  </div>
)}
```

## ★ React 组件作用域陷阱（v1.11.28 修复 — 跨组件复制 JSX 必读）

ONES 插件前端常在一个 `.tsx` 文件中放十几个兄弟组件（dcp-review-tab 有 13+ 个：App、ReviewDetail、MaterialsPanel、ReviewerWorkspace 等）。**复制 modal/overlay/toast JSX 到另一个组件时，必须确认引用的 state hook 声明在同一个组件内**，否则运行时报 `ReferenceError: xxx is not defined`，组件渲染崩溃。

**v1.11.28 实际案例**：把 preview modal JSX（引用 `previewLoading`/`preview`/`setPreview`）粘到 `ReviewDetail` 组件的 return 末尾，但这些 state 声明在 `ReviewerWorkspace` 组件中（不同的函数作用域）。结果打开评审详情页即崩溃：

```
ReferenceError: previewLoading is not defined
    at $ (ReviewDetail render)
```

**根因**：React 函数组件的 `useState` 返回值只在声明它的那个组件函数作用域内可见。兄弟组件之间不共享 state，JSX 中引用的变量必须来自当前组件的 hook 声明或 props。

**检查清单**（复制 modal/overlay JSX 前必做）：
1. 确认 `const [xxx, setXxx] = useState(...)` 在**当前组件**函数体顶部声明，不是在另一个兄弟组件中
2. 用 IDE「Go to Definition」跳转确认 `xxx` 的声明位置在同一个 `const Comp: React.FC = (...) => {` 块内
3. 如果目标组件没有对应 state，要么(a)在目标组件中新增 `useState` 声明，要么(b)把 modal 抽成独立子组件通过 props 传递

**防御性做法**：每个需要 preview 的组件（MaterialsPanel、ReviewerWorkspace）各自声明自己的 `preview`/`previewLoading` state 和各自渲染 modal JSX，不依赖共享。不要把一个组件的 modal JSX 复制到另一个组件却忘了复制 state 声明。

## ★ 跨模块组件复用（v1.11.32 — 评审总览复用项目内 ReviewDetail）

ONES 插件多个前端模块（`web/src/modules/*/index.tsx`）共享同一个源码树，**可以直接 import 彼此的组件**，不必为每个模块重复实现 UI。

**v1.11.32 实际案例**：评审总览（`dcp-team-overview`）之前有独立的简化版详情页（只有评审人/决议/审计），用户要求与项目内打开评审单一模一样。解决方案：导出 `dcp-review-tab` 中的 `ReviewDetail` 组件，在 `dcp-team-overview` 中导入复用。

### 步骤

1. **源模块导出组件**：
   ```tsx
   // dcp-review-tab/index.tsx
   // 改 const ReviewDetail → export const ReviewDetail
   export const ReviewDetail: React.FC<{ projectUuid: string; ... }> = ({ ... }) => { ... }
   ```

2. **目标模块导入组件 + API 层**：
   ```tsx
   // dcp-team-overview/index.tsx
   import { ReviewDetail } from '../dcp-review-tab'
   import * as reviewApi from '../dcp-review-tab/api'
   ```

3. **传入 props（非项目上下文用空字符串/默认值）**：
   ```tsx
   <ReviewDetail
     projectUuid={rv.project_uuid || ''}
     projectKey={rv.project_identifier || rv.project_uuid || ''}
     componentUuid=""   // 评审总览不在项目组件内，无 component/view
     viewUuid=""
     data={detail}
     onBack={() => { setView('list'); setDetail(null); loadReviews() }}
     onRefresh={refreshDetail}
     onStart={handleStart}
     msg={msg}
     setMsg={setMsg}
   />
   ```

4. **目标模块需自备 `refreshDetail` / `handleStart` 回调**：
   ```tsx
   async function refreshDetail() {
     if (!detail?.review?.review_uuid) return
     const data = await reviewApi.getReviewDetail(detail.review.review_uuid)
     // 保留之前补查的项目名称
     if (detail.review.project_name) {
       data.review = { ...data.review, project_name: detail.review.project_name, ... }
     }
     setDetail(data)
   }
   async function handleStart(rid: string) {
     await reviewApi.startReview(rid)
     refreshDetail()
   }
   ```

### 注意事项

- **LinkedIssuesPanel 的 taskUrl**：`componentUuid`/`viewUuid` 为空时，`taskUrl` 降级为 `/project/#/team/${teamUUID}/project/${pkey}/issue/${num}`（不含 component/view 路径段），仍可正常跳转工作项
- **项目名称补查**：评审总览的 `openDetail` 仍需用 `exchangeProject` + `fetchProjectByStamp` 补查项目名称（后端不返回）
- **避免重复 state 声明**：向已有组件文件添加 state 时，先搜索 `const [xxx` 确认变量不存在再添加。v1.11.32 因在已有 `msg` state 的文件中重复声明 `const [msg, setMsg] = useState('')` 导致 babel 编译失败

## ★ 评审人选择区标识决议角色 + 必选规则（v1.16.0 已实现）

草稿态评审人选择区（`ReviewersPanel` 组件）需展示角色属性标签，并区分必选/可选：

### 角色属性标签

| 标签 | 颜色 | 条件 |
|---|---|---|
| 决议人 | 蓝色 `#1677ff` | `publisherRole === role.role_name` |
| 必投 | 橙色 `#faad14` | `role.must_vote` |
| 否决 | 红色 `#ff4d4f` | `role.has_veto` |
| - | 灰色 `#999` | 无任何属性 |

角色名称前加红色 `*` 号标识必选（`isRequired || isPublisher`）：
```tsx
<td style={S.td}>
  {(isRequired || isPublisher) && <span style={{ color: '#ff4d4f', marginRight: 2 }}>*</span>}
  {role.role_name}
</td>
```

### 必选规则

只有 `must_vote || has_veto` 角色和决议角色（publisher）需要必选评审人，其他角色可不选：

- **前端 saveReviewers 校验**：只检查 `(role.must_vote || role.has_veto) && !selected[role.role_name]`
- **前端 placeholder 区分**：必选角色显示"搜索评审人…（必选）"，其他显示"搜索评审人…（可不选）"
- **后端 startReview 校验**：`requiredRoles = roleTemplates.filter(rt => rt.must_vote || rt.has_veto)`，只检查这些角色是否已指定
- **后端 updateReviewers 校验**：同上
- **保存时过滤空值**：`Object.entries(selected).filter(([, uid]) => uid.trim())` — 可选角色不选则不写入

### 决议角色未配置/未指定提示

- 未配置决议角色：蓝色提示框"当前{type}未配置决议角色，请先在「决议规则」中选择一个决议角色。"
- 决议角色未指定人员：红色提示"决议角色必须指定 1 名人员"
- 已配置：蓝色提示"💡 决议人不参与前置评审；当前置评审满足提交要求后，系统会为决议人生成'待我决议'。"

### ★ 验证现有实现 — 不要假设需求未实现

v1.16.1 收到"草稿态必选评审人加红色星号"的需求时，经检查发现 v1.16.0 已完整实现。**收到新需求时，先搜索代码确认是否已存在**，避免重复实现。用 `search_files` 搜索关键词（如 `must_vote`、`必选`、`*`）确认现有实现覆盖了需求的所有点。

## ★ 评审结论不填充默认值（v1.11.33）

评审人工作台（`dcp-reviewer-workspace`）提交评审意见时，**结论（conclusion）必填但不填充默认值**，需评审人手动选择。

**改动点**：
1. `opinionForm` 初始值：`conclusion: myReviewer?.conclusion || ''`（不是 `'pass'`）
2. 下拉框新增空占位项：`<option value="" disabled>请选择</option>`
3. 提交校验已有：`if (!opinionForm.conclusion)` → 提示「请完善评审信息」

```tsx
const [opinionForm, setOpinionForm] = useState({
  conclusion: myReviewer?.conclusion || '',  // 不填默认值
  ...
})

<select value={opinionForm.conclusion} onChange={...}>
  <option value="" disabled>请选择</option>
  <option value="pass">✅ 通过</option>
  <option value="conditional_pass">⚠️ 有条件通过</option>
  <option value="fail">❌ 不通过</option>
</select>
```

## ★ 新增权限点（v1.11.32）

在 `plugin.yaml` 中新增权限点并绑定到侧边栏子模块：

```yaml
permission:
  - name: 查看 DCP 评审总览      # 新增
    field: dcp_view_review
    desc: 允许查看团队DCP评审总览页面

modules:
  - id: dcp-sidebar
    modules:
      - id: dcp-review-overview
        title: 评审总览
        entry: modules/dcp-sidebar/dcp-review-overview/index.html
        permission: dcp_view_review    # 绑定权限点
```

安装后管理员需在**团队权限配置**中给对应角色分配该权限，用户才能看到侧边栏入口。

## ★ 评审详情页 Tab 结构（v1.27.5 更新）

评审单详情页（`dcp-review-tab/index.tsx` 的 `ReviewDetail` 组件）使用自定义 tab 按钮切换面板，不用 antd Tabs。Tab 顺序和内容：

| 顺序 | key | 标签 | badge | 条件 |
|------|-----|------|-------|------|
| 1 | `materials` | 评审资料 | 有附件的材料数 | 始终显示 |
| 2 | `reviewers` | 评审人与意见 | 已提交评审人数 | 始终显示 |
| 3 | `remediation` | 工作项 | 关联工作项数 | 始终显示 |
| 4 | `checklist` | Checklist | checklist 条目数 | 始终显示 |
| 5 | `resolution` | 决议快照 | — | 始终显示 |
| 6 | `compare` | 轮次对比 | — | ≥2轮时显示 |
| 7 | `timeline` | 状态轨迹 | — | 始终显示 |
| 8 | `audit` | 审计日志 | — | 始终显示（v1.27.2 移到最后） |

★**轮次对比 Tab 条件显示**（v1.27.0 新增）：`totalRounds >= 2 || (rv.round_no || 1) >= 2`。TABS 数组构建后用 `.filter()` 过滤掉不满足条件的 compare tab。单轮评审不显示该 Tab。

★**审计日志移到最后**（v1.27.2）：用户要求审计日志放在最后，状态轨迹在审计日志之前。

★**装饰性 emoji 已移除**：Tab 标签不再带 📋👥🔗✅📄📝 等 emoji（用户 UI 规范：去掉装饰性图标，保留状态/结论类图标）。

★**Checklist 作为独立 Tab（v1.11.34 改动）**：之前 `ChecklistReadOnly`（概览）显示在 tabs **上方**（浮在所有 tab 之上），`ChecklistInlineTab`（可展开详情）在发布决议表单内。用户要求 Checklist 与其他 tab 平级。

改动要点：
1. `TabKey` 类型加 `'checklist'`
2. TABS 数组加 `{ key: 'checklist', label: '✅ Checklist', badge: data.checklist?.length }`，放在 `issues` 之后、`resolution` 之前
3. 移除 tabs 上方的 `<ChecklistReadOnly />`
4. checklist tab 内容区：概览（`ChecklistReadOnly`）+ 可展开详情（`ChecklistInlineTab`），空数据时显示"本评审单暂无 Checklist 配置"
5. 发布决议表单内的 `ChecklistInlineTab` **保留不动**（发布时的查看用途）

```tsx
{activeTab === 'checklist' && (
  <div>
    {(data.checklist || []).length === 0 ? (
      <div style={{ color: '#999', padding: 40, textAlign: 'center' }}>本评审单暂无 Checklist 配置。</div>
    ) : (
      <>
        <ChecklistReadOnly checklist={data.checklist} />
        <ChecklistInlineTab checklist={data.checklist} />
      </>
    )}
  </div>
)}
```

**注意**：`dcp-reviewer-workspace`（评审工作台）的 Checklist 是可交互勾选面板（`ChecklistPanel`），不在 tabs 上方，不需要改。

## ★ 工作项列表表头规范（v1.27.5 更新）

工作项 Tab 下的工作项列表（两处：RemediationPanel 和 ReviewersPanel）统一表头：

| 列名 | 说明 |
|------|------|
| ID | 工作项编号，渲染为超链接（`<a href={taskUrl(iss)} target="_blank">`），点击跳转工作项详情。等宽字体 `fontFamily: 'monospace'` |
| 标题 | 工作项标题，也是超链接 |
| 工作项类型 | issue_type，宽度 80px（v1.27.5 从"类型"改为"工作项类型"） |
| 状态 | issue_status |
| 创建者 | linked_by_name |
| 记录时间 | linked_at（仅 RemediationPanel 有此列） |

★**"编号"改为"ID"**（v1.27.5）：用户要求工作项编号列标题从"编号"改为"ID"，并渲染为超链接直接定位到工作项详情 URL。

★**"类型"改为"工作项类型"**（v1.27.5）：避免与评审类型（DCP/TR）混淆。

★**多表格一致性**：文件中有两处工作项列表（RemediationPanel ~L1897 和 ReviewersPanel ~L2475），修改表头时必须同步两处。

- 列表行**整行可点击**（无单独按钮列），点击进入详情
- 评审工作台 tab 从项目内详情移除（只在侧边栏入口）
- ★**表格容器背景（v1.11.49 修复）**：表格和分页器必须包裹在白色背景卡片容器内，否则表格行会溢出到页面灰色背景上。容器样式：`background: #fff, borderRadius: 8, border: '1px solid #f0f0f0', overflow: 'hidden'`。容器高度随内容自动撑开，不写死固定高度。表格 `marginBottom` 设为 0（分页器自身有 padding）。

## 数据格式

- `risk_level` 显示中文：低/中/高（low/medium/high）
- 审计日志 `action` 用中文（如「创建评审」「上传材料」）
- `review_number` 用蓝色等宽字体展示（`fontFamily: 'monospace', color: '#1677ff'`）

## 项目名称解析（v1.11.23 确定方案）

后端 external API handler 无法调页面 API 解析项目名称。前端 `openDetail` 拿到 review 数据后，用 `exchangeProject` + `fetchProjectByStamp` 补查项目真实名称：

```tsx
const projKey = data.review?.project_uuid || ''
if (projKey) {
  const tuid = getTeamUUID()
  if (tuid) {
    try {
      const exchanged = await exchangeProject(tuid, projKey)
      const project = exchanged?.uuid ? await fetchProjectByStamp(tuid, exchanged.uuid) : null
      if (project?.name) {
        setDetail(prev => prev ? {
          ...prev,
          review: { ...prev.review, project_name: project.name,
                    project_identifier: project.identifier || exchanged?.identifier || projKey },
        } : prev)
      }
    } catch { /* 静默失败，保持显示 identifier */ }
  }
}
```

详情页显示：`项目: {rv.project_name || rv.project_identifier || rv.project_uuid}`

## ★ 评审单分享链接（v1.11.24 方案，v1.11.25 修复链接生成，v1.11.48 改为仅复制编号）

★**v1.11.48 重要变更**：用户要求"点击编号时只复制编号，不需要再带上链接"。之前复制"编号\n链接"两行文本，现在**只复制编号文本**。`copyReviewLink` 函数体简化为 `const text = reviewNumber`，删除了 `buildReviewLink`/script src 提取逻辑。title 提示从"点击复制编号和链接"改为"点击复制编号"，toast 从"已复制编号和链接"改为"已复制编号"。三模块（dcp-review-tab、dcp-reviewer-workspace、dcp-team-overview）同步修改。

**点击评审编号 → 复制编号到剪贴板**。

★**跨模块完整性（v1.11.25 踩坑）**：项目内评审列表（dcp-review-tab）的列表和详情页最初遗漏了编号点击复制功能，用户反馈后才补上。添加跨模块功能时，必须检查所有三个模块：dcp-review-tab（项目内）、dcp-reviewer-workspace（评审工作台）、dcp-team-overview（评审总览）。

### 链接形式

```
https://demo688.ones.pro/plugin/{org}/{team}/dev_{app_id}/{version}/modules/dcp-sidebar/dcp-review-overview/index.html?review_uuid=xxx
```

★**链接目标模块（v1.11.27 确定）**：指向 **dcp-review-overview**（评审总览），不是 dcp-reviewer-workspace。原因：dcp-review-overview 是 `ones:app:new` 类型侧边栏应用，URL 是 `/plugin/.../modules/dcp-sidebar/dcp-review-overview/index.html`，可被正则匹配；而 dcp-reviewer-workspace 是 `ones:workspace:new` 类型工作台，URL 不含插件路径前缀。

★**必须生成插件模块直链**（`/plugin/.../modules/dcp-sidebar/dcp-review-overview/index.html?review_uuid=xxx`），**不能**用 `window.location.origin + window.location.pathname`。

**v1.11.24 踩坑**：用 `window.location.pathname` 在评审总览模块中生成的链接是 `/project/?review_uuid=xxx`，ONES 主界面不会把 query 参数传给插件 iframe，导致链接无法定位评审单。

**v1.11.25 修复**：用正则从当前 URL 提取插件基础路径。但在 dcp-review-tab（项目内组件）和 dcp-reviewer-workspace（工作台）中，`window.location.pathname` 不是 `/plugin/...`，正则匹配失败，降级生成 `/project/?review_uuid=`。

**v1.11.27 最终修复**：dcp-review-tab 运行在 `/project/` 页面内，`window.location.pathname` 是 `/project/`，正则匹配失败。**正确做法**：从页面中已加载的 `<script src="...dev_709xehle...">` 标签 src 中提取插件路径：

```tsx
const APP_ID = '709xehle'
let baseUrl = ''
try {
  const scripts = document.querySelectorAll('script[src*="dev_' + APP_ID + '"]')
  for (let i = 0; i < scripts.length; i++) {
    const src = (scripts[i] as HTMLScriptElement).src
    const m = src.match(/^(https?:\/\/[^/]+\/plugin\/[^/]+\/[^/]+\/dev_[^/]+\/[^/]+)\//)
    if (m) { baseUrl = `${m[1]}/modules/dcp-sidebar/dcp-review-overview/index.html`; break }
  }
} catch {}
// 降级：硬编码已知常量（版本号可能不准）
if (!baseUrl) baseUrl = `https://demo688.ones.pro/plugin/MVUtevnf/7xrUyuCf/dev_${APP_ID}/modules/dcp-sidebar/dcp-review-overview/index.html`
const link = `${baseUrl}?review_uuid=${reviewUuid}`
```

★**模块类型与 URL 结构对照**：

| 模块类型 | 模块 | `window.location.pathname` | 可正则提取插件路径？ |
|----------|------|---------------------------|-------------------|
| `ones:app:new`（侧边栏应用） | dcp-review-overview | `/plugin/.../modules/dcp-sidebar/dcp-review-overview/index.html` | ✅ 是 |
| `ones:workspace:new`（工作台） | dcp-reviewer-workspace | 非 `/plugin/...`（ONES 工作台页面） | ❌ 否，用 script src |
| `ones:project:component:new`（项目内组件） | dcp-review-tab | `/project/` | ❌ 否，用 script src |

dcp-review-tab 和 dcp-reviewer-workspace 必须用 **script 标签 src 提取法**；dcp-review-overview 可以直接用 `window.location.pathname`。

### 复制函数（两个模块共用逻辑，各自内联）

```tsx
const [copyToast, setCopyToast] = useState('')

async function copyReviewLink(reviewNumber: string, reviewUuid: string) {
  // v1.11.27: 从 script 标签 src 提取插件路径（dcp-review-tab/workspace 的 window.location 不可用）
  const APP_ID = '709xehle'
  let baseUrl = ''
  try {
    const scripts = document.querySelectorAll('script[src*="dev_' + APP_ID + '"]')
    for (let i = 0; i < scripts.length; i++) {
      const src = (scripts[i] as HTMLScriptElement).src
      const m = src.match(/^(https?:\/\/[^/]+\/plugin\/[^/]+\/[^/]+\/dev_[^/]+\/[^/]+)\//)
      if (m) { baseUrl = `${m[1]}/modules/dcp-sidebar/dcp-review-overview/index.html`; break }
    }
  } catch {}
  if (!baseUrl) baseUrl = `https://demo688.ones.pro/plugin/MVUtevnf/7xrUyuCf/dev_${APP_ID}/modules/dcp-sidebar/dcp-review-overview/index.html`
  const link = `${baseUrl}?review_uuid=${reviewUuid}`
  const text = `${reviewNumber}\n${link}`
  try {
    await navigator.clipboard.writeText(text)
    setCopyToast('已复制编号和链接')
  } catch {
    // 降级方案
    const ta = document.createElement('textarea')
    ta.value = text
    document.body.appendChild(ta)
    ta.select()
    try { document.execCommand('copy'); setCopyToast('已复制编号和链接') } catch {}
    document.body.removeChild(ta)
  }
  setTimeout(() => setCopyToast(''), 2000)
}
```

### 编号可点击（列表 + 详情页）

列表中编号点击需 `stopPropagation` 防止触发行点击：

```tsx
// 列表行
<tr onClick={() => openDetail(r.review_uuid)}>
  <td style={{ ...S.td, fontFamily: 'monospace', color: '#1677ff', fontWeight: 600 }}>
    <span style={{ cursor: 'pointer' }} title="点击复制编号和链接"
          onClick={(e) => { e.stopPropagation(); copyReviewLink(r.review_number || r.review_uuid, r.review_uuid) }}>
      {r.review_number || '-'}
    </span>
  </td>
</tr>

// 详情头部（加 📋 图标提示可点击）
<span style={{ fontFamily: 'monospace', color: '#1677ff', cursor: 'pointer' }}
      title="点击复制编号和链接"
      onClick={() => copyReviewLink(rv.review_number, rv.review_uuid)}>
  📋 {rv.review_number}
</span>
```

### URL 参数自动定位 + 返回 ONES 按钮

模块加载时检查 `?review_uuid=` 参数，有则自动打开详情：

```tsx
const [directLink, setDirectLink] = useState(false)

// init / loadReviews 末尾
try {
  const params = new URLSearchParams(window.location.search)
  const rid = params.get('review_uuid')
  if (rid) { setDirectLink(true); openDetail(rid) }  // 或 openReview
} catch {}
```

通过链接进入详情时，显示「← 返回 ONES 主界面」按钮：

```tsx
<div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
  <button onClick={onBack}>← 返回列表</button>
  {directLink && (
    <button style={{ borderColor: '#1677ff', color: '#1677ff' }}
            onClick={() => { window.parent.location.href = '/project/' }}>
      ← 返回 ONES 主界面
    </button>
  )}
</div>
```

### 限制

- 链接打开的是插件 iframe 独立页面，**不带 ONES 顶部导航栏和左侧菜单**
- 有 ONES 鉴权（cookie 共享，未登录跳登录页）
- 用「返回 ONES 主界面」按钮跳回 `/project/`

### Toast 提示

底部居中弹出，2 秒后消失：

```tsx
{copyToast && (
  <div style={{ position: 'fixed', bottom: 24, left: '50%', transform: 'translateX(-50%)',
                background: 'rgba(0,0,0,0.75)', color: '#fff', padding: '8px 20px',
                borderRadius: 6, fontSize: 13, zIndex: 9999 }}>{copyToast}</div>
)}
```

## ★ 列表筛选功能（v1.11.47 — 评审列表 + 评审工作台）

评审列表（`dcp-review-tab`）和评审工作台（`dcp-reviewer-workspace`）均支持筛选。两个模块的筛选模式略有不同，但实现套路一致。

### 通用筛选模式

```tsx
// 1. 声明 filter state（每个筛选项一个）
const [filterNumber, setFilterNumber] = useState('')
const [filterPhase, setFilterPhase] = useState('')
const [filterTitle, setFilterTitle] = useState('')

// 2. 计算 filteredReviews（在 render 前计算，不是 useEffect）
const filteredReviews = reviews.filter(r => {
  if (filterNumber && !(r.review_number || '').toLowerCase().includes(filterNumber.trim().toLowerCase())) return false
  if (filterPhase && r.phase_code !== filterPhase) return false
  if (filterTitle && !(r.review_title || '').toLowerCase().includes(filterTitle.trim().toLowerCase())) return false
  return true
})

// 3. 筛选栏 UI（在表格上方，仅在 reviews.length > 0 时显示）
<div style={{ display: 'flex', gap: 8, marginBottom: 12, alignItems: 'center', flexWrap: 'wrap' }}>
  <input style={{ ...S.input, width: 'auto' }} placeholder="筛选编号" value={filterNumber} onChange={e => { setFilterNumber(e.target.value); setPage(1) }} />
  <select style={{ ...S.select, width: 'auto' }} value={filterPhase} onChange={e => { setFilterPhase(e.target.value); setPage(1) }}>
    <option value="">全部阶段</option>
    {phases.map(p => <option key={p.phase_code} value={p.phase_code}>{p.phase_code} {p.phase_name}</option>)}
  </select>
  ...
</div>

// 4. 表格数据源从 reviews 改为 filteredReviews
{filteredReviews.slice((page - 1) * pageSize, page * pageSize).map(...)}
// 5. 分页 total 从 reviews.length 改为 filteredReviews.length
<Pagination total={filteredReviews.length} ... />
// 6. 筛选结果为空时显示提示（区别于原始空状态）
{filteredReviews.length === 0 ? <div>无匹配结果</div> : <table>...</table>}
```

★**关键要点**：
- 筛选条件为空时跳过该条件（`if (filterX && ...)` — 空值 = 不过滤）
- 文本框用 `toLowerCase().includes()` 模糊匹配，下拉框用 `===` 精确匹配
- 每次 onChange 后 `setPage(1)` 重置到第一页（分页列表必需）
- 阶段下拉选项来源：评审列表用已加载的 `phases` 配置；工作台从当前列表数据动态提取 `[...new Set(displayReviews.map(r => r.phase_code))]`
- 两种空状态分开处理：原始无数据（"暂无评审单"）vs 筛选无结果（"无匹配结果，请调整筛选条件"）

### 评审列表筛选（dcp-review-tab）

筛选项：编号（文本）、阶段（下拉，来自 phases）、标题（文本）、状态（下拉，来自 STATUS_LABELS）

### 评审工作台筛选（dcp-reviewer-workspace）

筛选项：编号（文本）、阶段（下拉，动态提取）、标题（文本）、项目（下拉，动态提取 project_name）

★**工作台筛选注意**：待办和已办 tab 共用同一组 filter state，切换 tab 时筛选条件保持。`displayReviews` 取当前 tab 数据，`filteredReviews` 基于 `displayReviews` 计算。

## ★ 批量项目名称解析（v1.11.47 — 评审工作台列表）

### 问题

评审工作台列表的「项目」列显示项目标识符（如 `RFV`）而非项目名称。根因：后端 `/dcp/reviews/my` 的 `resolveProjectMeta` 依赖 OPFetch，当 OPFetch 不可用时 `project_name` 回退到 identifier。

### 解决方案：前端批量解析

在 `init()` 获取评审数据后，客户端批量解析所有项目的真实名称：

```tsx
async function resolveProjectNames(reviews: any[]): Promise<Record<string, string>> {
  const tuid = tu()
  const projectUuids = [...new Set(reviews.map(r => r.project_uuid).filter(Boolean))]
  const nameMap: Record<string, string> = {}
  await Promise.all(projectUuids.map(async (puuid) => {
    try {
      // Step 1: exchange API — 短标识 → 真实 UUID + identifier
      const exchRes = await fetch(`/project/api/ones-project/team/${tuid}/projects/exchange/${puuid}`, { credentials: 'include' })
      if (!exchRes.ok) return
      const exch = await exchRes.json()
      const exchData = exch?.data || exch || {}
      const realUuid = exchData.project_uuid || ''
      const identifier = exchData.identifier || ''
      // Step 2: stamps API — 真实 UUID → 项目名称
      if (realUuid) {
        const stampRes = await fetch(`/project/api/project/team/${tuid}/project/${realUuid}/stamps/data?t=project`, {
          method: 'POST', credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ project: 0 }),
        })
        if (stampRes.ok) {
          const sdata = await stampRes.json()
          const proj = sdata?.data?.project?.projects?.[0] || sdata?.project?.projects?.[0]
          if (proj?.name) { nameMap[puuid] = proj.name; return }
        }
      }
      // 兜底：有 identifier 但没 name
      if (identifier) nameMap[puuid] = identifier
    } catch {}
  }))
  return nameMap
}

// 在 init() 中：
const allReviews = [...(data.pending || []), ...(data.done || [])]
const projectNameMap = await resolveProjectNames(allReviews)
const enrich = (arr: any[]) => arr.map(r => ({
  ...r,
  project_name: projectNameMap[r.project_uuid] || r.project_name || r.project_uuid
}))
setPendingReviews(enrich(data.pending || []))
setDoneReviews(enrich(data.done || []))
```

★**与详情页解析的区别**：详情页（v1.11.23 方案）是单条解析；工作台列表是**批量解析**（Promise.all 并行），一次性 enrich 所有评审单的 project_name。两处都走 exchange → stamps 两步，但列表场景需要批量。

★**前端 fetch vs 后端 OPFetch**：此方案用浏览器 `fetch` + 用户 cookie，不依赖后端 OPFetch。当后端 OPFetch 不可用时（如 demo688 环境），前端直接调页面 API 更可靠。

## ★ IPD 阶段流程图（v1.11.46 最终方案 — 透视漏斗 + 三色层级）

★**v1.13.0 重大改造**：IPD 流程图已从 CSS clip-path 透视漏斗改为 SVG 三层结构（主阶段带 + 上方DCP菱形 + 下方TR三角）。详见 `references/ipd-svg-flow-chart.md`。下方 v1.11.46 的 CSS 方案保留作为历史参考，但新代码应使用 SVG 方案。

项目内评审列表顶部展示 IPD 阶段进度，直观显示项目当前处于哪个阶段。

★**横向布局（v1.11.35 用户纠正）**：初版误用纵向（`flexDirection: 'column'`），用户明确要求"得是横向的"。流程图/进度图默认用**从左到右横向排列**，不要纵向堆叠。

★**形状要求（v1.11.39→v1.11.42 用户详细纠正，迭代 7 版才定稿）**：用户对视觉要求很高，前几版分别因以下问题被拒：
- v1.11.35：纵向排列 → "丑死了"
- v1.11.36-37：横向但用 SVG 箭头形（尖角）→ "梯形怎么没了？"
- v1.11.38：梯形形状不对 → "怎么这么丑"
- v1.11.39：clip-path 用了 `100% 50%` 仍产生箭头尖角（右侧中间凸出）
- v1.11.40：clip-path 改 4 点右斜切梯形（去掉 `100% 50%`）→ 通过一轮
- v1.11.41：右斜切量调小（clamp 10px/4%/18px）+ 内层背景层模拟 border → 仍被拒：**"斜切过大，像被裁掉一角；与矩形割裂；第二个梯形像半透明白块"**
- v1.11.42：★**彻底放弃右侧斜切方向**★，改为**上下边倾斜的平行四边形** → 部分通过
- v1.11.43：★**从等宽等高改为透视漏斗**★ — DCP1左84→右74，DCP2左74→右64，矩形64。相邻边界高度连续。用户认可方向
- v1.11.44：微调比例 — DCP1左86→右70，DCP2左70→右56，矩形56。收窄更明显，矩形更扁像流程条 → ✅ 定稿

★★**最重要的方向纠正（v1.11.42）**：用户明确说"请停止使用右侧斜切的方案。当前方向是错的"。**右斜切梯形是被否决的方向，不要再走**。用户要的形态是：
- 前 2 阶段：**左右边保持竖直**，**顶边和底边轻微倾斜**（平行四边形），不是右边被裁的梯形
- 不是箭头，不是 chevron，不是右侧斜边，不是被切坏的右边
- 倾斜幅度控制在高度的 12%~18%

★**三种 clip-path 形态对照（务必区分）**：
- ❌ **箭头/chevron**（5 点）：`polygon(0 0, calc(100% - X) 0, 100% 50%, calc(100% - X) 100%, 0 100%)` — 右侧中间凸尖角
- ❌ **右斜切梯形**（4 点，被否决）：`polygon(0 0, calc(100% - X) 0, 100% 100%, 0 100%)` — 右边是斜线，像被裁掉一角
- ✅ **上下倾斜平行四边形**（4 点，v1.11.42 定稿）：`polygon(0 0, 100% 18%, 100% 82%, 0 100%)` — 左右边竖直，顶边从左上到右 18% 处下倾，底边从左 82% 处到右下角上倾

**最终视觉规则（v1.11.44 透视漏斗）**：
1. 前 2 个阶段：**上下边倾斜的透视梯形**（左右边竖直），逐级收窄。DCP1 左侧最高(86px)→右侧70px，DCP2 左侧70px→右侧56px
2. 第 3 个起：**普通圆角矩形**（border-radius: 6px），高度 = DCP2 右侧高度(56px)
3. ★**相邻边界高度连续**：DCP1右侧=DCP2左侧=70px，DCP2右侧=矩形高度=56px。视觉上像一条从左到右逐渐收窄后稳定的流程带
4. ★**不要等高等宽**：DCP1最大，DCP2次之，DCP3-5统一最矮。高度关系：DCP1左 > DCP1右=DCP2左 > DCP2右=DCP3-5
5. 布局用 **grid**：`grid-template-columns: repeat(N, minmax(0, 1fr))`，`gap: 12px`，`alignItems: 'center'`（矩形在容器中垂直居中）
6. 内边距 `6px 22px`（紧凑，v1.11.45 从 10px 降下），字号：标题 15px 加粗 `lineHeight: 1.2`，状态行 12px `lineHeight: 1.2`。★小容器必须设 lineHeight 否则文字溢出
7. 不用 opacity 弱化，改用配色区分状态
8. 不用阴影，企业级风格

### 阶段判定逻辑

```
对每个阶段（按 sort_order 排序），看该项目下该阶段的所有评审单：
  - 有 completed 且 final_conclusion ∈ {pass, conditional_pass} → 已通过 (passed)
  - 有 draft 或 reviewing → 进行中 (active)
  - 全部 rejected → 未通过 (rejected)
  - 无评审单 → 待启动 (pending)

项目当前阶段 = 第一个非"已通过"的阶段
```

### 后端：listReviewsByProject 需返回 final_conclusion

前端计算阶段状态需要每条评审单的决议结果。`listReviewsByProject` 需额外查询 resolution 实体：

```typescript
const enriched = await Promise.all(rvs.map(async (r: any) => {
  // ... existing enrichment ...
  const resolutions = await qAll(resolution, (v: any) => v.review_uuid === r.review_uuid)
  const final_conclusion = resolutions[0]?.final_conclusion || ''
  return { ...r, /* ... existing fields ... */, final_conclusion }
}))
```

### 视觉：CSS clip-path 平行四边形 + 圆角矩形

IPD 漏斗模型：概念/计划阶段是"筛选漏斗"（上下倾斜平行四边形），开发及以后是"执行管道"（等宽矩形）。

★★**clip-path + border 冲突的解决办法（v1.11.43 定型）**：`clip-path` 会把元素自身的 `border` 一起裁掉。**解决办法**：外层 div 做 `clip-path` 裁形状 + `background = 边框色`，内层用**绝对定位 div（`inset: borderW`）携带 `background = 背景色`**，内容放在内层。外层裁剪后留出 borderW 宽度的边框色环。比 v1.11.42 的三层结构更简洁（两层即可）。

★**v1.11.44 定稿实现**（透视漏斗，逐级收窄 + 边界连续）：

```tsx
// 透视漏斗：DCP1左86→右70，DCP2左70→右56，矩形56。相邻边界高度连续。
const RECT_H = 56
const CONTAINER_H = 86

// DCP1: 左全高86, 右70 → 上下各裁 (86-70)/2 = 8px
// DCP2: 左70, 右56 → 上裁8px; 右侧裁(86-56)/2=15px
const TRAP_SHAPES = [
  { h: CONTAINER_H, clip: `polygon(0 0, 100% 8px, 100% 78px, 0 ${CONTAINER_H}px)` },
  { h: CONTAINER_H, clip: `polygon(0 8px, 100% 15px, 100% 71px, 0 78px)` },
]

<div style={{ display: 'grid', gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))`, gap: 12, alignItems: 'center' }}>
  {phaseStatuses.map((ps, idx) => {
    const isTrap = idx < 2
    const eff = st  // v1.11.46: 已删除 MID_STYLE，直接用状态色
    return isTrap ? (
      // 透视梯形：外层 clip-path + background=边框色，内层 inset=borderW + background=背景色
      <div key={...} style={{
        position: 'relative', height: TRAP_SHAPES[idx].h,
        clipPath: TRAP_SHAPES[idx].clip,
        background: eff.border,  // 外层背景 = 边框色
        cursor: ps.clickableReview ? 'pointer' : 'default',
        zIndex: isCurrent ? 2 : 1,
      }} onClick={...}>
        {/* 内层：inset = borderW，露出外层边框色作为边框 */}
        <div style={{
          position: 'absolute', inset: `${eff.borderW}px`,
          background: eff.bg,
          borderRadius: 6,  // v1.11.46: 梯形也带圆角，与矩形一致
          display: 'flex', flexDirection: 'column', justifyContent: 'center',
          padding: '6px 22px', textAlign: 'left',
        }}>
          <div style={{ fontSize: 15, fontWeight: 700, lineHeight: 1.2, color: eff.titleColor }}>...</div>
          <div style={{ fontSize: 12, lineHeight: 1.2, color: eff.subColor, marginTop: 2 }}>...</div>
        </div>
      </div>
    ) : (
      // 矩形：高度 = DCP2 右侧高度，普通 div + border
      <div key={...} style={{
        position: 'relative', height: RECT_H,
        background: eff.bg, border: `${eff.borderW}px solid ${eff.border}`, borderRadius: 6,
        display: 'flex', flexDirection: 'column', justifyContent: 'center',
        padding: '6px 22px', textAlign: 'left',
      }} onClick={...}>
        <div style={{ fontSize: 15, fontWeight: 700, lineHeight: 1.2, color: eff.titleColor }}>...</div>
        <div style={{ fontSize: 12, lineHeight: 1.2, color: eff.subColor, marginTop: 2 }}>...</div>
      </div>
    )
  })}
</div>
```

★★**两层结构要点**（clip-path 形状带 border 的通用模式，v1.11.43 简化）：
1. 外层 div：`clip-path` 裁形状 + `background = 边框色` + `position: relative` + `height`，不放 CSS border
2. 内层 div：`position: absolute; inset: borderW px`，携带 `background = 背景色` + `borderRadius: 6`（v1.11.46: 梯形也带圆角） + 内容，被外层裁剪后留出 borderW 宽度的边框色环
3. 无需第三层——内容直接放在内层 div 中
4. 比 v1.11.42 的三层结构（外层+背景层+内容层）更简洁，少一层 div

★**不要用 minHeight，用固定 height**：grid 布局下用固定 `height` 保证严格对齐。透视漏斗中梯形用 `CONTAINER_H`(86px)，矩形用 `RECT_H`(56px)，grid `alignItems: 'center'` 让矩形在容器中垂直居中。

★**透视漏斗比例计算方法**：
- 确定三组高度：矩形高度(base)、DCP2左侧(=DCP1右侧)、DCP1左侧(最高)
- 推荐：base=56, mid=70, top=86（每级差 10-16px）
- DCP1 clip-path: `polygon(0 0, 100% Xpx, 100% Ypx, 0 CONTAINER_H)`，其中 X=(H-top差)/2, Y=CONTAINER_H-X
- DCP2 clip-path: `polygon(0 Xpx, 100% Ypx, 100% Zpx, 0 Wpx)`，左侧裁量=DCP1右侧裁量，右侧裁量=(CONTAINER_H-base)/2
- 关键：DCP1右侧垂直高度 = DCP2左侧垂直高度，DCP2右侧垂直高度 = 矩形高度

### 状态颜色映射（v1.11.46 三色层级）

| 状态 | bg | border | borderW | titleColor | subColor | icon | label | accent |
|------|-----|--------|---------|------|------|------|-------|--------|
| passed | #DCF5E8 | #25B864 | 1.5px | #128A4A | #16A05A | ✅ | 已通过 | #25B864 |
| active | #F3F8FF | #B8D6FF | 1px | #2B6FD6 | #4B83D8 | 🔵 | 进行中 | — |
| rejected | #FFE5E0 | #FF4D4F | 1.5px | #CF1322 | #FF4D4F | ❌ | 未通过 | #FF4D4F |
| pending | #F7F8FA | #E3E8EF | 1px | #7E8792 | #AAB2BD | ⬜ | 待启动 | — |

★**三状态三色层级（v1.11.46 确定）**：已通过=绿，进行中=蓝，待启动=灰。**进行中不要用绿色**（v1.11.46 用户明确要求区分），改用浅蓝 #F3F8FF + 蓝边框 #B8D6FF。

★**已删除中间态（MID_STYLE）**：v1.11.46 去掉了 v1.11.42 的 MID_STYLE 中间态逻辑。进行中阶段直接用 active 蓝色样式，不再需要 `{ ...st, ...MID_STYLE }` 合并覆盖。`eff` 直接等于 `st`。

★**底色加深（v1.11.45）**：v1.11.42 的底色（#F1FBF5 绿、#F7F8FA 灰）太浅，与白色背景对比度不够。v1.11.45 加深为 #DCF5E8（绿）、#EDF0F4→#F7F8FA（灰，v1.11.46 微调）。每个状态的底色都要有足够对比度，不要淡到看不清。

★**配色要点**：
- 不用 opacity 弱化，改用配色本身区分层级
- 未激活（pending）文字 #7E8792 不能太浅，要清晰可读；副标题 #AAB2BD
- 已通过用浅绿背景 #DCF5E8 + 绿色边框 #25B864（1.5px）+ 左侧 3px 绿色 accent bar
- 当前阶段边框 1.5px（passed/rejected），进行中/待激活边框 1px，形成层级
- 不用「▼ 当前」文字标记，靠 accent bar + borderW + z-index 区分

### 点击跳转

点击有评审单的阶段，跳转该阶段最新一条评审单详情（列表已按 `created_at` 降序，取 `phaseReviews[0]`）。

## ★ v1.12.0 DCP + TR 双类型评审架构

### 背景

IPD 流程中 DCP（决策检查点）和 TR（技术评审）流程几乎相同（创建→材料→多人评审→决议快照→审计），但配置不同（阶段、材料模板、角色、结论选项）。**不需要新建实体**，在现有实体上加 `review_type` 字段区分即可。

### 核心设计：review_type 字段贯穿

**6 个实体增加 `review_type` 字段**（plugin.yaml `storage.entities`，text, length 8, default 'dcp'）：
- `dcp_phase_template` / `dcp_material_template` / `dcp_indicator_template` / `dcp_reviewer_role` / `dcp_checklist_item` / `dcp_review`

★**ONES 实体属性只能新增不能删除**（详见 entity-storage-guide.md），所以加字段是安全的不可逆操作。旧数据自动归为 'dcp'（default 值兜底）。

**所有读取 review_type 的地方用 `(x.review_type || 'dcp')` 兜底**，处理旧数据。

### 后端改动点

```typescript
// createReview: 从 body 提取 review_type，存入实体
const { review_type } = b
const reviewType = review_type || 'dcp'
// 编号前缀：TR 加 'TR-' 前缀
reviewNumber = reviewType === 'tr' ? `TR-${projectIdentifier}${dateStr}${seq}` : `${projectIdentifier}${dateStr}${seq}`
// 模板过滤加 review_type 条件
const mats = await qAll(matTpl, (v: any) => jsonArr(v.applicable_phases).includes(phase_code) && (v.review_type || 'dcp') === reviewType)

// listReviewsByProject: 支持可选 ?review_type= 查询参数
const rvType = getParam(req, 'review_type') || ''
let rvs = await qAll(review, (v: any) => v.project_uuid === puid && (!rvType || (v.review_type || 'dcp') === rvType))

// publishResolution: 扩展结论选项
const VALID_CONCLUSIONS = ['pass', 'conditional_pass', 'reject', 'fail', 'rework']
// fail/rework → rejected 状态
const newStatus = (fc === 'reject' || fc === 'fail' || fc === 'rework') ? 'rejected' : 'completed'
```

### 前端改动点

**配置页**（dcp-config-page）：顶部加 DCP/TR 类型切换 tab，所有模板组件按 reviewType 过滤。onChange 时合并当前类型数据 + 其他类型数据后 setPhases/setMaterials 等：
```tsx
{nav === 'phases' && <PhaseTemplates
  phases={phases.filter((p: any) => (p.review_type || 'dcp') === reviewType)}
  onChange={(v) => {
    const other = phases.filter((p: any) => (p.review_type || 'dcp') !== reviewType)
    setPhases([...other, ...v.map((x: any) => ({ ...x, review_type: reviewType }))])
  }}
  editing={editing} reviewType={reviewType} />}
```
★新增阶段时默认编码根据类型自动用 TR1 或 DCP1 前缀。

**评审列表页**（dcp-review-tab）：顶部加 DCP/TR tab 切换，切换时重新加载对应类型数据。loadList 传 reviewType 参数。IpdPhaseFlow 和 CreateReviewForm 按 reviewType 过滤 phases。

**创建表单**：传入 `review_type: reviewType`，表单文案动态显示。

**详情页**：标题栏图标（📋 DCP / 🔬 TR）；发布决议表单 TR 类型额外显示「不通过」和「返工」选项；决议快照支持 fail/rework 标签；评审人意见表单 TR 类型额外显示「返工」选项。

**工作台/总览**：阶段列增加 DCP/TR 类型标签（蓝底 DCP / 紫底 TR）：
```tsx
<span style={{ display: 'inline-block', marginLeft: 4, padding: '0 4px', borderRadius: 3, fontSize: 10, fontWeight: 600,
  background: (r.review_type || 'dcp') === 'tr' ? '#f9f0ff' : '#e6f4ff',
  color: (r.review_type || 'dcp') === 'tr' ? '#722ed1' : '#1677ff' }}>
  {(r.review_type || 'dcp') === 'tr' ? 'TR' : 'DCP'}
</span>
```

### DCP vs TR 差异对照

| 维度 | DCP | TR |
|------|-----|-----|
| 编号前缀 | 项目标识+日期+序号 | TR-项目标识+日期+序号 |
| 结论选项 | 通过/有条件通过/驳回 | 通过/有条件通过/不通过/返工/驳回 |
| 配置隔离 | 独立阶段/材料/指标/角色/检查项 | 独立阶段/材料/指标/角色/检查项 |
| 决议机制 | 快照+不可覆盖 | 快照+不可覆盖（相同） |

### 使用方式

升级后先到配置页切换到 TR tab，配置 TR 的阶段（如 TR1~TR6）、材料模板、角色等，然后在项目内评审列表切换到 TR tab 即可发起 TR 评审。

★**关键决策**：TR 决议也走快照+不可覆盖机制（与 DCP 相同），不走可修改结论的轻量模式。

### ★ v1.12.2 阶段依赖关系（跨类型可配置）

阶段可配置前置依赖——发起评审前检查依赖阶段是否已通过。支持跨类型依赖（如 DCP2 依赖 TR1-3）。

**plugin.yaml**：`dcp_phase_template` 新增 `dependencies` 字段（text, 1024, default `'[]'`），存 JSON 数组如 `["TR1","TR2","TR3"]`。

**后端 startReview 依赖检查**（★v1.12.6 修正：从 createReview 移到 startReview）：
```typescript
const phaseTplRow = await qAll(phaseTpl, (v: any) => v.phase_code === phase_code && (v.review_type || 'dcp') === reviewType)
const deps = jsonArr(phaseTplRow[0]?.dependencies || '[]')
if (deps.length) {
  // ★v1.12.4 修正：必须查 resolution 的 final_conclusion，不能只看 status === 'completed'
  const projReviews = await qAll(review, (v: any) => v.project_uuid === project_uuid)
  const passedPhases = new Set<string>()
  for (const r of projReviews) {
    if (!deps.includes(r.phase_code)) continue
    const res = await qAll(resolution, (v: any) => v.review_uuid === r.review_uuid)
    const fc = res[0]?.final_conclusion || ''
    if (fc === 'pass' || fc === 'conditional_pass') passedPhases.add(r.phase_code)
  }
  const unmet = deps.filter((d: string) => !passedPhases.has(d))
  if (unmet.length) return { body: { error: `前置阶段未通过决议，需先通过（决议为"通过"或"有条件通过"）: ${unmet.join(', ')}` }, statusCode: 400 }
}
```

★**跨类型依赖**：`passedPhases` 查询该项目**所有**评审（不限 review_type），所以 DCP 阶段可以依赖 TR 阶段，反之亦然。

**后端 listReviewsByProject 返回 passedPhases**：供前端实时检查
```typescript
// ★v1.12.4 修正：passedPhases 也要查 resolution 的 final_conclusion
const allProjReviews = await qAll(review, (v: any) => v.project_uuid === puid)
const passedPhases: string[] = []
for (const r of allProjReviews) {
  const res = await qAll(resolution, (v: any) => v.review_uuid === r.review_uuid)
  const fc = res[0]?.final_conclusion || ''
  if (fc === 'pass' || fc === 'conditional_pass') passedPhases.push(r.phase_code)
}
return { body: { reviews: enriched, passedPhases: [...new Set(passedPhases)] } }
```

**配置页 PhaseTemplates 依赖选择器**：每个阶段卡片增加"前置依赖"行，chip 式多选。传入 `allPhases`（跨类型所有阶段）以支持跨类型依赖选择：
```tsx
const PhaseTemplates: React.FC<{ phases: any[]; allPhases: any[]; ... }> = ({ phases, allPhases, ... }) => {
  // chip 点击切换选中
  allPhases.filter(ap => ap.phase_code !== p.phase_code).map(ap => {
    const deps = jsonArr(p.dependencies || '[]')
    const selected = deps.includes(ap.phase_code)
    const typeTag = (ap.review_type || 'dcp') === 'tr' ? '🔬' : '📋'
    return <span onClick={() => {
      const newDeps = selected ? deps.filter(d => d !== ap.phase_code) : [...deps, ap.phase_code]
      update(i, 'dependencies', JSON.stringify(newDeps))
    }} style={{ ...selected ? 蓝底 : 灰底 }}>{typeTag} {ap.phase_code} {ap.phase_name}</span>
  })
}
```

**评审列表 CreateReviewForm 前端提示**（★v1.12.6 修正：不再禁用创建按钮）：选择阶段时实时检查依赖，未满足显示黄色警告提示，但**不禁用创建按钮**（允许创建草稿，只是无法正式发起评审）：
```tsx
const selectedPhaseObj = pkases.find(p => p.phase_code === phase)
let deps: string[] = []
try { deps = JSON.parse(selectedPhaseObj?.dependencies || '[]') } catch { deps = [] }
const passedSet = new Set(passedPhases)
const unmetDeps = deps.filter(d => !passedSet.has(d))
const blocked = unmetDeps.length > 0
// ★v1.12.6: blocked 时显示警告条但不禁用创建按钮（允许创建草稿）
// 警告文案："创建草稿后仍无法正式发起评审"
```

★**双重拦截**：前端 UI 拦截（用户体验）+ 后端 startReview 拦截（安全兜底）。即使前端绕过，后端也会返回 400。

### ★ v1.12.6 区分「创建草稿」与「发起评审」（用户明确纠正）

用户反馈："配置了前置依赖后，新建评审单都无法新建了。我的期望是可以新建，但是前置依赖条件不满足时，无法正式发起评审。"

★**核心设计原则**：gate/dependency 检查应放在**状态流转动作**（startReview: draft → reviewing），不是**创建动作**（createReview）。创建草稿应始终允许——用户可以先准备材料、配置评审人，等前置依赖满足后再正式发起。

| 动作 | 之前 (v1.12.2-1.12.5) | 之后 (v1.12.6) |
|------|------|------|
| createReview | 依赖不满足 → 400 拦截 | 允许创建，不受依赖限制 |
| startReview | 不检查依赖 | 依赖不满足 → 400 拦截 |

**后端改动**：
- `createReview`：移除依赖检查，任何阶段都可以创建草稿
- `startReview`：在评审人/材料/指标校验**之前**加依赖检查（校验 0）

**前端改动**：
- CreateReviewForm 去掉 `blocked` 禁用状态，创建按钮始终可用
- 按钮文案：「创建评审单」→「创建评审草稿」
- 标题：「发起 XX 评审」→「创建 XX 评审草稿」
- 列表页按钮：「+ 发起评审」→「+ 创建评审」
- 依赖警告提示从"无法发起评审"改为"创建草稿后仍无法正式发起评审"
- 详情页「▶ 发起评审」按钮不变——点击时后端 startReview 做依赖检查，错误信息显示在详情页顶部

★**callApi 错误信息提取改进**（v1.12.6）：之前 `callApi` reject 时返回 `new Error('400 {raw responseText}')`，用户看到的是原始 JSON。改为从响应体提取 `error` 字段：
```typescript
xhr.onload = () => {
  if (xhr.status >= 200 && xhr.status < 300) { ... }
  else {
    let msg = `${xhr.status}`
    try {
      const json = JSON.parse(xhr.responseText)
      msg = json.body?.error || json.data?.error || json.error || xhr.responseText.substring(0, 200)
    } catch { msg = xhr.responseText.substring(0, 200) }
    reject(new Error(msg))
  }
}
```
这样后端返回的 `{ body: { error: "前置阶段未通过决议..." } }` 会被正确提取，用户看到的是有意义的错误信息而非原始 JSON。

### ★ v1.12.5 评审标题默认值

创建评审草稿时，标题自动填入 `项目名称 阶段名称`（如"飞腾2 CDCP"）。切换阶段时标题跟随更新，用户手动编辑后不再覆盖。

```tsx
const defaultPhaseName = pkases.find(p => p.phase_code === defaultPhase)?.phase_name || ''
const [title, setTitle] = useState((projectName && defaultPhaseName) ? `${projectName} ${defaultPhaseName}` : '')
const titleEdited = React.useRef(false)

// 阶段切换时更新标题（仅当用户未手动编辑过）
<select onChange={e => {
  setPhase(e.target.value)
  if (!titleEdited.current) {
    const pn = pkases.find(p => p.phase_code === e.target.value)?.phase_name || ''
    setTitle((projectName && pn) ? `${projectName} ${pn}` : '')
  }
}}>

// 标题输入框
<input value={title} onChange={e => { titleEdited.current = true; setTitle(e.target.value) }} />
```

### ★ v1.12.3 配置页交互改进

**隐藏内部编码（phase_code）**：用户明确要求"编码这个属性没有必要，可以去掉"。`phase_code` 仍作为内部标识符存储和使用（材料关联、Checklist 关联、依赖检查），但**用户不可见、不可编辑**。

- 配置页 PhaseTemplates 移除编码输入框，`phase_code` 自动生成（DCP1/DCP2/.../TR1/TR2...）
- ★**删除中间阶段后重新添加不会编码重复**：用 max+1 而非 length+1
```tsx
let maxNum = 0
phases.forEach(p => {
  const m = (p.phase_code || '').match(new RegExp(`^${prefix}(\\d+)$`))
  if (m) maxNum = Math.max(maxNum, parseInt(m[1], 10))
})
const nextCode = `${prefix}${maxNum + 1}`
```
- 材料模板 PhaseSelector、Checklist 阶段 tab、评审列表筛选下拉、流程图标题——**全部显示 phase_name 而非 phase_code**

**chip 式多选交互**：用户要求"决议选项做成多选属性"、"前置依赖都做成多选选项类型的属性交互"。数组类型的配置字段统一用 chip 点击切换，不用文本输入框或下拉多选框。

```tsx
// 统一 chip 样式
function chipStyle(selected: boolean): React.CSSProperties {
  return {
    padding: '3px 10px', borderRadius: 4, fontSize: 12, userSelect: 'none',
    cursor: editing ? 'pointer' : 'default',
    background: selected ? '#e6f4ff' : '#f5f5f5',
    color: selected ? '#1677ff' : '#999',
    border: selected ? '1px solid #91caff' : '1px solid #e8e8e8',
  }
}

// 决议选项：预设 chip 多选（DCP: 通过/有条件通过/否决/重新评审; TR: 通过/有条件通过/不通过/返工/否决）
// 前置依赖：跨类型阶段 chip 多选（显示 phase_name + 类型标记 🔬/📋）
// 通用 toggle 函数
function toggleArrayItem(idx: number, key: string, item: string) {
  const arr = jsonArr(phases[idx][key] || '[]')
  const next = arr.includes(item) ? arr.filter(x => x !== item) : [...arr, item]
  update(idx, key, JSON.stringify(next))
}
```

★**PhaseSelector 也改为显示阶段名称**：从 `phases: string[]` 改为 `phases: { code: string; name: string }[]`，选中项展示名称而非编码，下拉选项也显示名称。

★**旧数据兼容**：加载时自动拆分逗号分隔的 `resolution_options`（旧格式可能是 `["通过，有条件通过，否决"]` 单元素数组），默认 `dependencies: '[]'`：
```tsx
const normPhase = (p: any) => {
  const ro = jsonArr(p.resolution_options || '[]')
  const needsSplit = ro.some((x: string) => typeof x === 'string' && (x.includes(',') || x.includes('，')))
  const fixedRo = needsSplit ? ro.flatMap((x: string) => x.split(/[,，]/).map(s => s.trim()).filter(Boolean)) : ro
  return { ...p, review_type: p.review_type || 'dcp', dependencies: p.dependencies || '[]', resolution_options: JSON.stringify(fixedRo) }
}
```

### ★ v1.12.1 新增字段迁移陷阱

给已有实体新增字段后，旧数据无该字段 → 前端 `undefined` → JSON `null` → ONES `set()` 500。详见 `references/entity-storage-guide.md` 的"新增字段 + 旧数据 = null → 500"章节。修复需四层兜底（后端读、后端写、前端加载、前端提交）。

### ★ v1.12.4 跨实体字段污染陷阱

★**ONES 实体 API 拒绝写入未定义字段 → 500**。给某个实体新增字段后（如给 `dcp_phase_template` 加 `dependencies`），如果前端 `norm` 函数**统一**对所有实体数组加该字段，其他实体（materials/roles/checklistItems）没有这个字段定义 → `store.set()` 传了未知字段 → ONES 返回 500。

**根因**：前端 `handleSave` 用一个通用 `norm` 函数处理所有实体：
```tsx
// ❌ 危险：dependencies 被加到所有实体上
const norm = (arr: any[]) => arr.map(x => ({ ...x, review_type: x.review_type || 'dcp', dependencies: x.dependencies || '[]' }))
const body = {
  phases: norm(phases),
  materials: norm(materials),    // ← materials 实体没有 dependencies 字段！
  roles: norm(roles),            // ← roles 实体没有 dependencies 字段！
  checklistItems: norm(checklistItems),  // ← 同上
}
```

**修复 — 前端按实体拆分 norm 函数**：
```tsx
const normPhase = (arr: any[]) => arr.map(x => ({ ...x, review_type: x.review_type || 'dcp', dependencies: x.dependencies || '[]' }))
const normType = (arr: any[]) => arr.map(x => ({ ...x, review_type: x.review_type || 'dcp' }))
const body = {
  phases: normPhase(phases.filter(p => p.phase_name)),
  materials: normType(materials), indicators: normType(indicators), roles: normType(roles),
  checklistItems: normType(checklistItems),
}
```

**修复 — 后端 replace 函数加 allowedExtra 白名单**（双保险，防止前端漏改）：
```typescript
const replace = async (store: any, items: any[], prefix: string, allowedExtra: string[] = []) => {
  // ...
  for (let i = 0; i < items.length; i++) {
    const { _key, dependencies, ...clean } = items[i]
    // 只对 allowedExtra 包含 'dependencies' 的实体保留该字段
    const withDeps = allowedExtra.includes('dependencies') ? { ...clean, dependencies: dependencies || '[]' } : clean
    await store.set(key, { ...withDeps, review_type: rt, sort_order: ... })
  }
}
if (b.phases) await replace(phaseTpl, b.phases, 'phase', ['dependencies'])  // 只有 phase 允许
if (b.materials) await replace(matTpl, b.materials, 'mat')  // 不传 allowedExtra
```

★**核心规则**：ONES 实体 `set()` 只接受 plugin.yaml 中已声明的属性。新增字段时，**只对该实体类型的数据添加该字段**，不要用通用函数统一处理所有实体。后端 `replace` 函数也应做白名单过滤。

### ★ v1.12.4 依赖检查改为校验决议结论

v1.12.2 初版依赖检查只看 `status === 'completed'`，但 `completed` 状态可能包含 `reject` 被改写后的情况（实际上 reject/fail/rework 会设为 `rejected`，但语义上应该以决议结论为准）。**正确做法是查询 `dcp_resolution` 实体的 `final_conclusion`**，只有 `pass` 或 `conditional_pass` 才算"通过"。

详见上方 v1.12.2 章节中已更新的代码示例（标注 ★v1.12.4 修正）。

**设计决策**：前置依赖的最终决议必须是"通过"或"有条件通过"。配置页也要在依赖选择器下方加说明文字：`前置阶段的最终决议须为"通过"或"有条件通过"才能发起当前阶段评审`。

### ★ 中文逗号解析陷阱（配置页）

用户在配置页输入逗号分隔值时（如决议选项），可能输入中文逗号 `，` 而非 ASCII 逗号 `,`。split 只认 ASCII 逗号会导致整个字符串变成单个元素。

```tsx
// ❌ 只认 ASCII 逗号 — 用户输入"通过，有条件通过"会变成单元素数组
update(idx, 'resolution_options', JSON.stringify(value.split(',').map(s => s.trim()).filter(Boolean)))

// ✅ 同时认中文逗号
update(idx, 'resolution_options', JSON.stringify(value.split(/[,，]/).map(s => s.trim()).filter(Boolean)))
```

### ★ v1.12.7 评审角色改为可增删配置项

之前 RoleRules 组件只显示静态角色名 + 必投 checkbox（角色名称只读，不能增删）。用户要求"把评审角色做成用户在页面可手动增删的配置项"。

**改动**：
- 角色名称从只读 `<span>` 改为可编辑 `<input>`
- 新增「+ 添加角色」按钮，新角色默认 `must_vote: true, has_veto: false`
- 每行增加删除按钮「✕」
- **首次暴露 `has_veto` checkbox**（之前只有「必投」，「否决权」隐藏在后端默认值中）
- 说明文字更新：明确「必投」和「否决权」的含义

```tsx
const RoleRules: React.FC<{ items: any[]; onChange: (v: any[]) => void; editing: boolean }> = ({ items, onChange, editing }) => {
  function add() {
    onChange([...items, { role_name: '', must_vote: true, has_veto: false, sort_order: items.length }])
  }
  function remove(idx: number) { onChange(items.filter((_, i) => i !== idx)) }
  // ...update, render with input + checkboxes + delete button
}
```

★**自动联动**：详情页评审人编辑区域（`api.getPluginConfig().then(c => setRoles(c.roles))`）和 Checklist 配置页角色下拉都从配置 API 读取 roles，配置页保存后这些位置自动反映新增/删除的角色，无需额外改动。

★**通用模式 — 将只读配置项改为可增删**：DCP 评审插件中 PhaseTemplates/MaterialTemplates/IndicatorTemplates 一直可增删，RoleRules 是最后一个改为可增删的配置项。模式统一为：`add()` 创建带默认值的新项 + `remove(idx)` 删除 + 可编辑 input + `sort_order` 自动递增。

## ★ 重新发起评审（v1.11.35）

已驳回（rejected）的评审单可重新发起，创建一条新的 draft 评审单。

### 后端 recreateReview 接口

```yaml
# plugin.yaml
apis:
  - type: external
    methods: [POST]
    url: /team/:teamUUID/dcp/review/:review_uuid/recreate
    function: recreateReview
```

核心逻辑：
1. **校验**：仅 `rejected` 状态可重新发起
2. **创建新评审单**：新 UUID、新编号，同 `phase_code`、同 `project_uuid`、同 `review_title`
3. **复制材料（含文件附件）**：从源评审单的 `matItem` 实体复制，`file_data` 一并复制；有文件的 `submit_status` 设为 `submitted`，无文件的设为 `pending`
4. **复制指标**：从源评审单的 `indData` 实体复制
5. **复制评审人**：从 `reviewers_json` 快照（或 `rvReviewer` 实体）复制，重置 `submitted_at=0`、`conclusion=''`、`risk_level=''`、`opinion_summary=''`
6. **审计**：新评审单和源评审单各写一条审计日志

### 前端按钮 + 确认提醒

```tsx
// 仅 rejected 状态 + 创建者可见
{rv.status === 'rejected' && currentUser.uuid && rv.creator_uuid === currentUser.uuid && (
  <button style={{ ...S.btn(true), background: '#722ed1', borderColor: '#722ed1' }}
          onClick={handleRecreate}>🔄 重新发起</button>
)}

async function handleRecreate() {
  const hasFiles = (data.materials || []).some((m: any) => m.file_data)
  const hint = hasFiles ? '已沿用上次评审的材料附件，请确认是否需要更新。' : ''
  if (!confirm(`确定重新发起此评审？\n${hint}`)) return
  onRecreate(rv.review_uuid)
}
```

### 重新发起后的导航

父组件 `handleRecreate` 调 API → 刷新列表 → 加载新评审单详情：

```tsx
async function handleRecreate(rid: string) {
  const res = await api.recreateReview(rid, { operator_uuid: currentUser.uuid, project_identifier: projectKey })
  await loadList(projectUuid)  // 刷新列表（阶段流程图也会更新）
  await loadDetail(res.review_uuid)  // 跳转新评审单详情
}
```
