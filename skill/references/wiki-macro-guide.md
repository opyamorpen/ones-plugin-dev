# Wiki 简易宏 (ones:wiki:editor:embed) 开发指南

> Source: `https://developer.ones.cn/zh-CN/docs/abilities/business/wiki/wiz-editor/wiki-macro/`
> Crawled: 2026-06-07

## Capability Summary

- **能力类型**: 业务能力 (Business Ability)，不是 Slot
- **模块路径**: 知识库管理 / 页面组 / Wiki 协同页面 / 块元素
- **ONES 要求**: v3.11.30+
- **协同编辑**: v3.13.36+ (`enableCollaborative: true`)
- **个数限制**: 每个插件最多 10 个，系统最多 100 个
- **适用环境**: SaaS + 私有部署

## plugin.yaml 配置

```yaml
modules:
  - id: ones-wiki-editor-embed-<unique>
    title: 宏名称
    moduleType: ones:wiki:editor:embed
    macroShortcut: shortcut         # /shortcut 触发
    description: 描述文字
    icon: icon.svg                  # 宏菜单图标
    enableCollaborative: false      # v3.13.36+, 允许多人同时编辑
    modules:
      - id: <sub-render-id>
        title: 展示
        scene: render               # 渲染展示界面
        entry: modules/<parent-id>/<sub-render-id>/index.html
      - id: <sub-toolbar-id>
        title: 编辑
        icon: edit.svg              # toolbar 按钮图标 (必填)
        scene: toolbar              # 编辑界面
        preload: true               # 必填
        manual: true                # 必填
        entry: modules/<parent-id>/<sub-toolbar-id>/index.html
```

### 配置字段

| 字段 | 说明 |
|------|------|
| `macroShortcut` | 用户在编辑器中输入 `/shortcut` 即可插入 |
| `scene: render` | 展示界面。**不应包含 Input 等编辑控件**（渲染区会拦截事件） |
| `scene: toolbar` | 编辑界面。需要 `preload:true` + `manual:true` |
| `enableCollaborative` | v3.13.36+，允许多人同时编辑同一宏块 |

## 上下文数据

```ts
import { useDocumentInfo } from '@ones-op/store'
const doc = useDocumentInfo<SavedData, ToolbarCustomData>()
```

### ⚠️ 关键 API 说明

**`useDocumentInfo` 返回的 `PluginState` 没有 `savedData` 属性！** 这是 ONES 中文文档与类型定义不一致的地方。实际类型定义在 `@ones-op/store/dist/types/hooks/wiz-document-info-type.d.ts`：

```ts
export interface PluginState<DocumentCustomData, Toolbar> {
    isTriggerByUser: boolean | undefined;
    editable: boolean | undefined;
    toolbarState: ToolbarState<Toolbar> | undefined;
    saveData: (data: DocumentCustomData, config: { exportSpec: ExportSpec[] }) => void;
    goToState: (state: ToolbarState<Toolbar>) => void;
    destroy: () => void;
    data: DocumentCustomData | undefined;    // ← 用户保存的数据在这里！
    id: string;
    exportSpec: ExportSpec[] | undefined;
    uploadResource: ((file: File, onProgress: …) => Promise<string>) | undefined;
    status: EmbedPluginRuntimeStatus | undefined;
    setStatus: (status: EmbedPluginRuntimeStatus) => void;
}
```

**同时**，较新版本可能有 `WizDocumentInfo` 嵌套结构：
```ts
export interface WizDocumentInfo<DocumentCustomData, ToolbarCustomData> {
    wizDocument: {
        isTriggeredUser: boolean;
        toolbarState: ToolbarState<ToolbarCustomData>;
        data: DocumentData<DocumentCustomData>;       // customData 在这里
        uploadResource: …;
    };
}
```

**读取数据的兼容写法**：
```ts
function getUserData(doc: any): any {
  if (doc.data != null) return doc.data
  if (doc.wizDocument?.data?.customData != null) return doc.wizDocument.data.customData
  return null
}
```

### 属性和方法速查

| 属性/方法 | 说明 |
|-----------|------|
| `doc.data` | ⚠️ 用户保存的数据（**不是 `savedData`！**） |
| `doc.isTriggerByUser` | 用户是否刚插入了宏（首次为 true） |
| `doc.toolbarState` | toolbar 状态，含 `customData` 字段 |
| `doc.toolbarState.customData` | 为 `true` 时表示从 render 主动触发（首次插入），否则是用户点击 toolbar |
| `doc.goToState(opts)` | 跳转状态 |
| `doc.saveData(data, opts)` | 保存数据 + 导出配置 |
| `doc.destroy()` | 删除宏块（仅当 `toolbarState.customData` 为 true 时可用） |
| `doc.uploadResource(file)` | 上传资源文件（与文档绑定），返回 resourceId |

> **为什么文档写 `savedData` 但实际是 `data`？**  
> ONES 中文文档示例中使用了 `document.savedData`，但 TypeScript 类型定义 (`PluginState.data`) 和运行时实现都使用 `data`。使用 `savedData` 会导致读取到 `undefined`，进而 toolbar 数据恢复失败。始终以类型定义为权威来源。

## 首次插入自动弹出编辑

在 render 模块中：

```tsx
const hasOpenedEditor = useRef(false)

useEffect(() => {
  if (document.isTriggerByUser && !hasOpenedEditor.current) {
    hasOpenedEditor.current = true
    document.goToState({
      builtIn: false,
      value: { id: TOOLBAR_MODULE_ID, title: '编辑' },
      customData: true,
    })
  }
}, [document.isTriggerByUser])
```

## 关闭 / 取消编辑

在 toolbar 模块中。**⚠️ 不要用 `goToState({builtIn:true, value:'init'})` 关闭 toolbar！** 文档示例使用 `lifecycle.destroy()`：

```tsx
import { lifecycle } from '@ones-op/bridge'

const handleClose = useCallback(() => {
  if (document.toolbarState?.customData) {
    // 首次插入（render 自动触发）→ 删除宏块
    document.destroy()
  } else {
    // 用户手动点击编辑图标 → 用 lifecycle.destroy() 关闭 toolbar
    lifecycle.destroy()
  }
}, [document])
```

## 导出支持 (PDF/Word)

保存数据时通过 `exportSpec` 指定导出格式。根据 TypeScript 类型定义 (`ExportSpec`) 支持三种类型：

```ts
// 类型定义来源: @ones-op/store/dist/types/hooks/wiz-document-info-type.d.ts
interface ExportText  { type: 'text';  data: string }
interface ExportLink  { type: 'link';  data: { url: string; title: string } }
interface ExportImage { type: 'image'; data: string }  // resourceId 字符串
export type ExportSpec = ExportImage | ExportLink | ExportText
```

### ⚠️ 图片导出格式（与文档示例不同）

类型定义规定 `ExportImage.data` 是一个 **字符串**（resourceId），**不是** `{resourceId, width, height}` 对象：

```ts
// ✅ 正确（匹配类型定义）
const resourceId = await document.uploadResource(imageFile)
document.saveData(jsonData, {
  exportSpec: [{ type: 'image', data: resourceId }]
})

// ❌ 错误（文档示例中的格式，但类型定义不支持）
// { type: 'image', imageData: { resourceId, width, height } }
```

> **ON.ES 中文文档的 `imageData` 格式与实际 TypeScript 类型定义不一致。** 始终以 `@ones-op/store` 包中的 `.d.ts` 为权威来源。

## WaveDrom 加载 (CDN 方案)

**⚠️ 重要**：wavedrom.com CDN 的方法名可能随版本变化——旧版 `renderWaveForm`（camelCase），新版 `RenderWaveForm`（PascalCase）。必须用 API 探测模式加载，不能硬编码方法名。

### 通用 API 探测 + 统一包装器

```ts
// 探测 window.WaveDrom 的正确 API 形状
function _resolveWD(): any {
  const wd = (window as any).WaveDrom
  if (!wd) return null
  // PascalCase (current CDN: ProcessAll, RenderWaveForm, EditorRefresh, eva, version)
  if (typeof wd.RenderWaveForm === 'function') return wd
  // camelCase (legacy CDN)
  if (typeof wd.renderWaveForm === 'function') return wd
  // ES module .default wrapper
  if (wd.default?.RenderWaveForm) return wd.default
  if (wd.default?.renderWaveForm) return wd.default
  console.warn('[WaveDrom] Unknown API keys:', Object.keys(wd).slice(0, 10))
  return null
}

// 统一渲染包装 — 自动选择正确的方法
function renderWaveDrom(wd: any, signal: any, container: HTMLElement) {
  const fn = wd.RenderWaveForm || wd.renderWaveForm
  if (!fn) throw new Error('No RenderWaveForm/renderWaveForm on WaveDrom')
  fn.call(wd, 0, signal, container)
}

function loadWaveDrom(): Promise<any> {
  const win = window as any
  if (win._wd) return Promise.resolve(win._wd)

  const existing = _resolveWD()
  if (existing) { win._wd = existing; return Promise.resolve(existing) }

  return new Promise((resolve, reject) => {
    const skin = document.createElement('script')
    skin.src = 'https://wavedrom.com/skins/default.js'
    skin.onload = () => {
      const wd = document.createElement('script')
      wd.src = 'https://wavedrom.com/wavedrom.min.js'
      wd.onload = () => {
        setTimeout(() => {
          const resolved = _resolveWD()
          if (resolved) { win._wd = resolved; resolve(resolved) }
          else reject(new Error('WaveDrom 已加载但找不到 RenderWaveForm/renderWaveForm'))
        }, 50)
      }
      wd.onerror = () => reject(new Error('wavedrom.js 加载失败'))
      document.head.appendChild(wd)
    }
    skin.onerror = () => reject(new Error('skin.js 加载失败'))
    document.head.appendChild(skin)
  })
}

// 使用（永远通过 renderWaveDrom，不直接调 WD.renderWaveForm）
const WD = await loadWaveDrom()
renderWaveDrom(WD, signal, containerElement)
```

### 预加载模式

组件挂载时立即调用 `loadWaveDrom()` 并设 `wdReady` 状态，避免渲染时等待：

```ts
const [wdReady, setWdReady] = useState(false)

useEffect(() => {
  loadWaveDrom().then(() => setWdReady(true)).catch(setError)
}, [])
```

**注意**: CDN 方案需要 ONES 环境能访问 `wavedrom.com`。

### WaveDrom 加载 (自包含方案 — 推荐)

当插件需要零外部依赖（私有部署/内网环境），或 CDN 不可用时，将 vendor JS 作为 **webpack 模块 import** 打包进 bundle。

**⚠️ 关键**：ONES wiki editor embed 的 render 代码通过 `eval()` 在主页面上下文执行（不是 iframe）。动态 `<script>` 标签的相对路径按页面 URL 解析，不是插件 dist URL。唯一可靠的方案是用 webpack import。

**步骤**：

1. 下载 vendor JS 到 `web/src/modules/<parent>/<render>/vendor/`：
```bash
mkdir -p web/src/modules/.../vendor/
curl -sL -o web/src/modules/.../vendor/default.js 'https://wavedrom.com/skins/default.js'
curl -sL -o web/src/modules/.../vendor/wavedrom.min.js 'https://wavedrom.com/wavedrom.min.js'
```

2. 在 render 模块中 import：
```tsx
import './vendor/default.js'       // 设置 window.WaveSkin
import './vendor/wavedrom.min.js'  // 设置 window.WaveDrom
```

3. 简化 `loadWaveDrom()`（不再需要创建 `<script>` 标签）：
```tsx
function loadWaveDrom(): Promise<any> {
  const win = window as any
  if (win._wd) return Promise.resolve(win._wd)
  const existing = _resolveWD()
  if (existing) { win._wd = existing; return Promise.resolve(existing) }
  return new Promise((resolve, reject) => {
    setTimeout(() => {
      const resolved = _resolveWD()
      if (resolved) { win._wd = resolved; resolve(resolved) }
      else reject(new Error('WaveDrom not on window — import may have failed'))
    }, 50)
  })
}
```

**原理**：webpack 处理 `import './vendor/wavedrom.min.js'` 时，会解析 Browserify bundle 内部的 `require()` 调用并作为 webpack 模块图的一部分。`window.WaveDrom` / `window.WaveSkin` 在模块顶层 IIFE 执行时设置。之后 `loadWaveDrom()` 只需检查 `window` 上的引用即可。

**对比**：

| 方案 | opk 大小 | 外部依赖 | 适用场景 |
|------|:--:|:--:|------|
| CDN 加载 | 小 (~50KB) | 需要访问 wavedrom.com | 公网 SaaS |
| webpack import | 较大 (~140KB) | **零**外部依赖 | 私有部署、内网、离线 |

## SVG → PNG 转换（用于导出）

### ⚠️ 致命陷阱：外部 CSS 在 `<img>` 沙箱中丢失

SVG 通过 `XMLSerializer` → Blob URL → `<img>` 这条路径渲染时，`<img>` 运行在沙箱环境中**无法访问父页面的样式表**。如果 SVG 使用了外部 CSS class（如 WaveDrom 的 `.h1` ~ `.h6`、`.s0` ~ `.s9`、`.muted` 等），这些样式会全部丢失——文本变成默认大小/颜色、图像渲染为空或完全失败。

**任何通过 `<img>` 加载的 SVG 必须是完全自包含的**——所有样式必须内联。

### ✅ 推荐方案：`getComputedStyle()` 内联（不依赖样式表） {#computed-style-inline}

遍历 SVG 每个元素，读取浏览器**已解析的实际样式**，直接写入 inline style。不依赖 `document.styleSheets`，不受跨域限制，100% 可靠：

```ts
function inlineSVGStyles(svg: SVGElement) {
  const walk = (el: Element) => {
    const computed = window.getComputedStyle(el)
    const props = ['fill','stroke','font-family','font-size','font-weight','font-style',
      'text-anchor','text-decoration','opacity','stroke-width','stroke-dasharray',
      'stroke-linecap','stroke-linejoin','dominant-baseline']
    const styles: string[] = []
    props.forEach(p => {
      const v = computed.getPropertyValue(p)
      if (v && v !== 'normal' && v !== 'auto' && v !== 'rgba(0, 0, 0, 0)' && v !== 'none')
        styles.push(p + ':' + v)
    })
    const existing = el.getAttribute('style') || ''
    if (styles.length) el.setAttribute('style', styles.join(';') + ';' + existing)
    for (let i = 0; i < el.children.length; i++) walk(el.children[i])
  }
  walk(svg)
}

// 在 clone SVG 之后、serialize 之前调用：
const clone = svg.cloneNode(true) as SVGElement
inlineSVGStyles(clone)  // ← 关键步骤
const svgStr = new XMLSerializer().serializeToString(clone)
```

### ❌ 方案 B（备选）：extractAllCSSRules() — 在 ONES iframe 中可能静默失败

遍历 `document.styleSheets` 收集 CSS 规则再注入 `<style>`。ONS iframe 中大量样式表是 **cross-origin**，`sheet.cssRules` 访问抛异常时被 try-catch 吞掉，最终提取到空字符串，白费功夫。**不推荐在 ONES 环境中使用**。

```ts
// 仅供备选场景参考 — ONES iframe 中大概率返回空
function extractAllCSSRules(): string {
  const rules: string[] = []
  try {
    for (const sheet of Array.from(document.styleSheets)) {
      try {
        for (const rule of Array.from(sheet.cssRules || [])) {
          if (rule instanceof CSSStyleRule) rules.push(rule.cssText)
        }
      } catch (_) { /* cross-origin — 静默跳过 */ }
    }
  } catch (_) {}
  return rules.join('\n')
}
```

### 完整流程：SVG → 内联样式 → PNG Blob

```ts
async function svgToPngBlob(svg: SVGElement): Promise<Blob> {
  const clone = svg.cloneNode(true) as SVGElement

  // 1. 确保尺寸属性
  const vb = clone.getAttribute('viewBox')
  let w = 800, h = 300
  if (vb) {
    const p = vb.split(/\s+/)
    if (p.length === 4) { w = Math.ceil(parseFloat(p[2])); h = Math.ceil(parseFloat(p[3])) }
  }
  clone.setAttribute('width', String(w))
  clone.setAttribute('height', String(h))

  // 2. 内联 computed styles（关键步骤 — 不依赖外部 CSS）
  inlineSVGStyles(clone)

  // 3. 序列化 → Blob URL → <img> → Canvas
  const svgStr = new XMLSerializer().serializeToString(clone)
  const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' })
  const url = URL.createObjectURL(blob)

  const canvas = document.createElement('canvas')
  canvas.width = w; canvas.height = h
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, w, h)

  await new Promise<void>((res, rej) => {
    const img = new Image()
    img.onload = () => { ctx.drawImage(img, 0, 0, w, h); URL.revokeObjectURL(url); res() }
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('SVG image load failed')) }
    img.src = url
  })

  return new Promise((res, rej) => {
    canvas.toBlob(b => b ? res(b) : rej(new Error('toBlob returned null')), 'image/png')
  })
}
```

### 上传到 ONES

```ts
const pngBlob = await svgToPngBlob(svgElement)
const resourceId = await document.uploadResource(
  new File([pngBlob], 'diagram.png', { type: 'image/png' })
)
document.saveData(jsonData, {
  exportSpec: [{ type: 'image', data: resourceId }]
})
```

### 调试日志

在 SVG→PNG 全链路加日志可以快速定位失败环节：

```ts
console.log('[WaveDrom] SVG found, CSS rules:', css.length, 'chars')
console.log('[WaveDrom] SVG size:', w, 'x', h)
console.log('[WaveDrom] PNG blob size:', pngBlob.size)
console.log('[WaveDrom] Uploaded, resourceId:', resourceId)
```

搜索关键词定位：`SVG found` → `CSS rules` → `SVG size` → `PNG blob` → `Uploaded`。哪一步日志没出现，就是那一步挂了。

## Debugging: toolbar 点击无反应

当 toolbar 模块"点击编辑没反应"时，**层级排查顺序**：

### 阶段 0：确认 toolbar iframe 是否被加载

看浏览器 F12 控制台是否有 toolbar 模块的 `console.log` 输出。如果完全没有任何 toolbar 日志 → ONES 根本没加载 toolbar iframe，问题在 plugin.yaml 配置。如果有日志但 UI 不可见 → 跳到阶段 2。

### 阶段 1：极简诊断版（React.createElement + 内联样式 + ErrorBoundary）

**关键原则**：诊断版必须不和最终代码共享任何可能导致静默失败的依赖——**用 `React.createElement` 代替 JSX、用内联样式代替 CSS import、不加载任何外部库（WaveDrom 等）**。

代码模板见 `templates/wiki-macro-toolbar-diag.tsx`。

1. 诊断版能正常显示 → 之前的业务代码有问题，跳到阶段 2
2. 诊断版也白屏/无日志 → ONES 平台侧问题：查 `scene: toolbar`、`preload: true`、`manual: true`、`entry` 路径

### 阶段 2：JSX 和 CSS 导致的静默失败（最高频根因）

当一个包含 JSX + CSS import + 业务逻辑的 toolbar 版本"点击无反应"、但极简诊断版能正常工作时，根因几乎总是以下之一：

| 根因 | 症状 | 修复 |
|------|------|------|
| **JSX 编译产物在 ONES iframe 中初始化崩溃** | toolbar JS 加载但无任何日志输出，连 ErrorBoundary 都不触发 | 改用 `React.createElement` 编写整个组件 |
| **`import './index.css'` 导致 bundle init 阶段失败** | 同上，且移除 CSS import 后问题消失 | 移除 CSS import，改用纯内联样式 |
| **CSS `height: 100%` 导致 toolbar 高度为 0** | toolbar 能渲染但不可见（有日志无 UI） | 改用 `min-height: 400px` 或固定像素值 |
| **`useDocumentInfo` 返回值属性名不匹配** | `document.data` vs `document.savedData`，参考上文 "⚠️ 关键 API 说明" | 使用 `getUserData()` 兼容函数 |

**实战验证过的可靠方案**：全部使用 `React.createElement` + 内联样式对象，不 import 任何 CSS 文件。参见 `templates/wiki-macro-toolbar-full.tsx`。

### 阶段 3：业务逻辑排查

在 `React.createElement` + 内联样式骨架确认可用后，逐步加回：
- `useState` / `useEffect` / `useRef` — React 17 标准 hooks，安全
- 外部库加载（CDN script 动态注入）— 用 `useEffect` + cleanup，避免阻塞初始化
- `exportSpec` 格式 — 确保使用 `{type:'image', data: resourceId}`（参见上文）

**关键检查点**：
- `useDocumentInfo` 返回 `null` → ONES 运行时未正常注入上下文
- `doc.data` 而非 `doc.savedData` → 确认属性名
- `doc.toolbarState` 为 `undefined` → toolbar 未被正常触发
- 控制台无 toolbar 日志但 render 日志正常 → JS bundle 初始化阶段崩溃，改用 React.createElement

### 阶段 4：`preload: true` 导致的二次激活失败

**症状**：首次插入 → 自动弹出编辑 → 保存成功。但之后点击编辑图标（或再次点击 diagram）时，toolbar 不再弹出，控制台也没有新的 toolbar `load` 日志。

**根因**：
1. `preload: true` 使得 toolbar iframe 在页面加载时创建一次后就持久存在
2. 首次编辑关闭时，`lifecycle.onDestroy` 触发 → `ReactDOM.unmountComponentAtNode` 卸载了 React 组件树
3. iframe 仍然存活（因为 `preload: true` 禁止销毁），但 `#ones-mf-root` 已空
4. 用户再次点击"编辑"时，ONES 平台试图激活这个 preloaded iframe，但 React 已死，无法重新渲染

**验证**：看控制台 — 如果首次编辑后有 toolbar 日志，但再次点击没有新的 `[Toolbar] load` 日志，就是这个问题。

**修复方案（二选一）**：

| 方案 | 做法 | 副作用 |
|------|------|--------|
| **A: 移除 `preload: true`** | 从 toolbar 子模块配置中删除 `preload: true`，保留 `manual: true`。ONES 每次打开编辑都会新建 iframe 并重新执行 JS。 | 每次点击编辑有几百ms延迟（加载 JS bundle） |
| **B: render 组件添加 click-to-edit** | 在 render 组件的图表容器上添加 `onClick` → `document.goToState({builtIn:false, value:{id:TOOLBAR_ID,title:'编辑'}, customData:true})`，完全绕过 ONES 平台 toolbar 按钮机制 | 如果方案A已生效，render组件会提供双入口（ONES toolbar按钮 + 直接点击图表） |

**推荐**：方案 A + 方案 B 组合使用。移除 `preload: true` 确保 toolbar 每次新鲜初始化，同时 render 组件 click-to-edit 作为兜底入口（用户可以直接点击图表编辑，不依赖 ONES toolbar 按钮是否出现）。

**render click-to-edit 模板**：见 `templates/wiki-macro-render-click-edit.tsx`。

### 阶段 5：`goToState` / scene 切换根本不可靠（推荐内嵌编辑器）

**症状**：阶段 4 的修复（移除 `preload: true` + render click-to-edit）实施后，控制台显示：
- `goToState` 被调用（`[Render] 手动触发编辑`）
- toolbar 模块在新 VM 中加载并渲染（`[Toolbar] load` / `[Toolbar] render`）
- 但用户**仍然看不到 toolbar 界面**

**根因**：ONES 平台的 `scene: toolbar` 切换机制本身不可靠。`goToState` 确实触发了 toolbar 模块的加载和执行（console 可见），但 ONES **不显示 toolbar iframe**，模块在后台渲染而用户不可见。无论 `preload: true/false`、ON.ES toolbar 按钮还是手动 `goToState`，都会遇到此问题。

**推荐方案：完全内嵌编辑器**（最终验证方案，WaveDrom v1.0.7）：

1. **删除 toolbar 子模块**：从 `plugin.yaml` 中移除整个 `scene: toolbar` 配置块。toolbar 子模块是可选的，只保留 `scene: render`。
2. **编辑器作为 overlay**：在 render 模块内用 `position: absolute` 的 `<div>` 覆盖整个 render 区域，实现编辑 UI。
3. **处理点击冒泡**：overlay 内用 `e.stopPropagation()` 防止点击 overlay 本身意外关闭编辑器。
4. **为 overlay 预留空间**：render 模块 wrapper 设 `minHeight: 520px; position: relative`。
5. **root 元素高度**：CSS 中 `#ones-mf-root { min-height: 520px; height: 100%; }`。

**模板**：见 `templates/wiki-macro-inline-editor.tsx`。

**⚠️ Textarea 焦点问题**：ONES render iframe 中 `autoFocus` 属性可能不生效，导致编辑器弹出后 textarea 无法输入（光标不可见）。必须添加 `useRef` + `useEffect` 50ms 延迟 `focus()` 作为兜底（参见 SKILL.md § 内嵌编辑器 Textarea 光标无法定位）。

**对比**：

| 方案 | 首次编辑 | 二次编辑 | 稳定性 |
|------|:--:|:--:|:--:|
| toolbar + goToState | ✅ | ❌ | 不可靠 |
| 内嵌 overlay | ✅ | ✅ | 不依赖 ONES scene 切换 |

**plugin.yaml 最简配置**（无 toolbar）：
```yaml
modules:
  - id: ones-wiki-editor-embed-<unique>
    title: 宏名称
    moduleType: ones:wiki:editor:embed
    macroShortcut: shortcut
    description: 描述
    icon: icon.svg
    modules:
      - id: <sub-render-id>
        title: 展示
        scene: render
        entry: modules/<parent-id>/<sub-render-id>/index.html
```

### 阶段 6：inline overlay 编辑器「保存后无法再次点击编辑」

**症状**：数据已保存，图表正常渲染显示，但点击图表区域无反应——编辑器不弹出。

**已尝试的失败方案**：

| 方案 | 做法 | 为什么失败 |
|------|------|-----------|
| 透明绝对定位覆盖层 | `position:absolute` 透明 div 盖在 SVG 上 | `saveData` 重渲染后定位/层级失效 |
| `pointer-events: none` + wrapper onClick | SVG 容器 pointer-events:none，wrapper 捕获点击 | ONES iframe 事件系统干扰，穿透不可靠 |

**✅ 最终方案：可见「✏️ 编辑」按钮**（v1.0.14+ 验证可用）

在图表上方放置真实的 HTML `<button>` 元素：

```tsx
{!editing && (
  <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '0 0 8px 0' }}>
    <button type="button" onClick={openEdit}
      style={{
        display: 'inline-flex', alignItems: 'center', gap: 4,
        padding: '4px 12px', borderRadius: 6, fontSize: 12, cursor: 'pointer',
        border: '1px solid #d9d9d9', background: '#fff', color: '#1677ff',
        transition: 'all 0.2s'
      }}
      onMouseEnter={e => { e.currentTarget.style.background = '#e6f4ff'; e.currentTarget.style.borderColor = '#1677ff' }}
      onMouseLeave={e => { e.currentTarget.style.background = '#fff'; e.currentTarget.style.borderColor = '#d9d9d9' }}
    >
      ✏️ 编辑
    </button>
  </div>
)}
```

**为什么只有按钮方案可靠**：ONES render iframe 的 sandbox 事件系统不会劫持真实 DOM 按钮的 `onClick`。SVG 点击冒泡和 CSS 定位覆盖层在 ONES 环境都不靠谱——只有 `<button>` 是硬道理。

`.opk` 是 **gzip 压缩的 tar 包**，不是 zip。解压检查用：

```bash
tar xzf plugin.opk     # ✅
# unzip plugin.opk      # ❌ 不可用
```

> **注意**：部分新版本的 ONES 打包工具可能输出 ZIP 格式的 `.opk`。如果 `tar xzf` 报 "has more than one entry"，改用 `unzip` 解压。
