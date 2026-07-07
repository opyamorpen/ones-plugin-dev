# ONES 插件前端运行时陷阱

## 模块 import 方式错误 → 白屏 "Cannot read properties of undefined"

**症状**：点击某个 Tab 后页面白屏，控制台报：
```
TypeError: Cannot read properties of undefined (reading 'getReviewRounds')
```

**根因**：ONES 插件前端 `api.ts` 使用命名导出（`export const getReviewRounds = ...`），新组件文件错误使用了具名导入 `import { api }`，试图导入一个名为 `api` 的导出，但该导出不存在。

```tsx
// ❌ 错误 — api.ts 没有 `export const api`，`api` 为 undefined
import { api } from './api'
// → api.getReviewRounds() → Cannot read properties of undefined

// ✅ 正确 — 命名空间导入
import * as api from './api'
// → api.getReviewRounds() 正常工作

// ✅ 也可以 — 具名导入具体函数
import { getReviewRounds } from './api'
```

**规则**：新建前端组件文件时，检查主文件（如 `index.tsx`）的 import 方式并保持一致。DCP 项目的约定是 `import * as api from './api'`。

**为什么编译不报错**：TypeScript/Babel 编译时不会检查具名导出是否存在（取决于 tsconfig 和构建配置）。运行时 `api` 为 `undefined`，首次调用 `api.xxx()` 时才崩溃。

## 文件下载文件名不正确 — 对象存储 URL 返回随机 key

**症状**：下载评审材料时，文件名和后缀与原始文件不一致（变成一串随机字符或无后缀）。

**根因**：ONES 对象存储 `object.download(objKey).getWebUrl()` 返回的 URL 中，文件名部分是 object_key（随机字符串），不是原始文件名。前端 `<a>` 标签的 `download` 属性为空字符串时，浏览器使用 URL 中的文件名。

**修复 — 后端返回 file_name，前端设置 a.download**：

```typescript
// 后端 — getMaterialDownloadUrl
export async function getMaterialDownloadUrl(req: any): Promise<PluginResponse> {
  // ... 获取 ex (材料实体) ...
  const result = await object.download(objKey) as any
  // ✅ 返回 file_name
  return { body: { url: result.getWebUrl(), file_name: ex.file_name || '' }}
}

// 后端 — getAttachmentDownloadUrl（附件从 attachments_json 查找文件名）
export async function getAttachmentDownloadUrl(req: any): Promise<PluginResponse> {
  // ... 获取 objKey ...
  let fileName = ''
  const allMats = await qAll(matItem, (v: any) => v.review_uuid === rid)
  for (const m of allMats) {
    const atts = jsonArr(m.attachments_json || '[]')
    const found = atts.find((a: any) => a.object_key === objKey || a.key === objKey)
    if (found) { fileName = found.file_name || found.name || ''; break }
  }
  const result = await object.download(objKey) as any
  return { body: { url: result.getWebUrl(), file_name: fileName }}
}
```

```tsx
// 前端 — 所有下载入口设置 a.download
function downloadMaterial(templateId: string) {
  api.getMaterialDownloadUrl(reviewUuid, templateId).then((r: any) => {
    if (!r.url) return
    const a = document.createElement('a')
    a.href = r.url
    a.download = r.file_name || ''  // ✅ 指定原始文件名
    a.style.display = 'none'
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
  })
}
```

**需覆盖的下载入口**（DCP 项目有 3 处）：
1. 详情页 `dcp-review-tab/index.tsx` — `downloadMaterial` + `downloadAttachment`
2. 工作台 `dcp-reviewer-workspace/index.tsx` — `downloadMaterial` + `downloadAttachment`

**跨域注意**：如果对象存储 URL 跨域，浏览器可能忽略 `download` 属性，文件名仍由服务端 `Content-Disposition` 决定。如遇到此问题，需改用后端代理下载流的方式（后端 fetch 文件内容，设置 `Content-Disposition: attachment; filename="原始文件名"` 返回给前端）。
