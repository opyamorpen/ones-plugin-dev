# 对象存储 — 文件上传/下载

## 原因

ONES 实体 `text` 字段有长度上限（声明 10MB 也会导致 Entity breakage），**不能用于存储 base64 文件内容**。

## 方案

用 ONES 内置对象存储 SDK（`storage.object`）：

```ts
import { storage } from '@ones-op/sdk/node'
const { object } = storage
```

SDK 版本要求：`@ones-op/sdk >= v1.50.0`（项目用 v1.70.34 满足）。

## 上传流程（两步）

### 1. 后端 — 获取预签名上传 URL

```ts
export async function getMaterialUploadUrl(req: any): Promise<PluginResponse> {
  const objKey = `dcp_files-${reviewUuid}-${templateId}-${Date.now()}`  // 不支持 / 分隔符
  const result = await object.upload(objKey) as any
  if (result?.code) return { body: { error: result.message }, statusCode: 500 }
  return { body: {
    url: result.getWebUrl(),      // 浏览器直传 URL
    fields: result.getFields(),   // FormData 参数
    object_key: objKey,           // 后续下载用的 key
  }}
}
```

### 2. 前端 — 直传 + 记录元数据

```ts
// 获取预签名 URL
const presign = await api.getMaterialUploadUrl(rid, tid)
// FormData 直传对象存储
const form = new FormData()
Object.keys(presign.fields).forEach(k => form.append(k, presign.fields[k]))
form.append('file', file)
const res = await fetch(presign.url, { method: 'POST', body: form })
// 201 = 成功，记录 object_key 到实体
if (res.status === 201) {
  await api.uploadMaterialFile(rid, {
    template_id: tid,
    file_name: file.name,
    file_size: file.size,
    object_key: presign.object_key,
  })
}
```

### 3. 后端 — 记录元数据

`uploadMaterialFile` 将 `object_key` 存入实体 `file_data` 字段（不是文件内容，只是小文本 key）。该字段原有 10MB 声明但实际用于存储 key（几十字节）。

## 下载流程

### 后端 — 获取预签名下载 URL（须返回 file_name）

```ts
export async function getMaterialDownloadUrl(req: any): Promise<PluginResponse> {
  const objKey = material.file_data  // 存储的 object_key
  const result = await object.download(objKey) as any
  // ★必须返回 file_name，前端 a.download 需要它指定文件名
  return { body: { url: result.getWebUrl(), file_name: material.file_name || '' }}
}
```

⚠️ **必须返回 `file_name`**。对象存储 URL 路径中是随机 key（如 `dcp_files-xxx-xxx-12345`），不是原始文件名。如果后端不返回 `file_name`，前端 `a.download` 为空，浏览器用 URL 路径作文件名，导致下载文件名和后缀都不对。

### 前端 — 单文件下载（当前窗口，不开新标签）

```ts
api.getMaterialDownloadUrl(rid, tid).then(r => {
  if (!r.url) return
  const a = document.createElement('a')
  a.href = r.url
  a.download = r.file_name || ''  // ★指定原始文件名
  a.style.display = 'none'
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
})
```

❌ `a.download = ''` 不指定文件名 → 浏览器用 URL 中的随机 key 作文件名。

### 前端 — 批量下载（fetch → Blob → 下载，一次点击无需多次确认）

❌ 旧方案 `files.forEach((m, idx) => setTimeout(() => downloadMaterial(m.template_id), idx * 800))` 逐个触发 `<a>` 点击，N 个文件弹 N 次保存对话框。

✅ 新方案：同域 URL 可直接 `fetch`，用 Blob URL 下载，`download` 属性对 Blob URL 一定生效，不弹保存框：

```ts
async function batchDownloadMaterials() {
  const files = mats.filter(m => !!m.file_data)
  for (let i = 0; i < files.length; i++) {
    const m = files[i]
    setBatchProgress({ current: i + 1, total: files.length, name: m.file_name })
    try {
      const r = await api.getMaterialDownloadUrl(rid, m.template_id)
      const resp = await fetch(r.url)        // 同域签名 URL，无需鉴权头
      const blob = await resp.blob()
      const blobUrl = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = blobUrl
      a.download = r.file_name || m.file_name  // Blob URL → download 属性一定生效
      a.click()
      setTimeout(() => URL.revokeObjectURL(blobUrl), 1000)
    } catch { errors.push(m.file_name) }
  }
}
```

**为什么可行**（v1.27.4 验证）：`getWebUrl()` 返回的 URL 在 ONES 同域（如 `https://demo688.ones.pro/ones-private-files/...`），带 AWS S3 签名参数（`X-Amz-Signature`），无需 cookie/token 鉴权，`fetch` 不会被 CORS 拦截。Blob URL（`blob:...`）是浏览器本地协议，`<a download>` 对它一定生效。

**大文件安全**：不经过后端中转文件内容，浏览器串行下载内存峰值只有一个文件大小。下载完后 `revokeObjectURL` 释放内存。

## 实体字段规划

| 字段 | 用途 | 内容 |
|------|------|------|
| `file_name` | 文件显示名 | 原始文件名 |
| `file_data` | 对象存储 key | `dcp_files-{rid}-{tid}-{ts}` |
| `file_size` | 字节数 | 上传文件大小 |
| `submit_status` | 已弃用（UI移除） | 保留但不展示 |

## 已上传判定

检查 `!!m.file_data`（有 object_key = 已上传），不再依赖 `submit_status`。

## 预览流程（直接 iframe 加载预签名 URL）

ONES PluginResponse 只能返回 JSON（`body: string | Record<string,any>`），无法 pipe 二进制流。

⚠️ **域名行为可能因环境/版本而异**：
- **demo688 环境（ONES v7）实测**：`getWebUrl()` 返回同域 URL（`https://demo688.ones.pro/ones-private-files/...`），响应**无 `Content-Disposition` 头**，`Content-Type: application/octet-stream`，`fetch` 不被 CORS 拦截。
- **早期环境（v1.11.x）记录**：`getWebUrl()` 返回对象存储域名（与 ONES 不同域），`fetch` 被 CORS 拦截，且响应带 `Content-Disposition: attachment` 强制下载。

**如果同域且无 Content-Disposition**（新环境）：可直接 `fetch → blob → createObjectURL → iframe` 预览。
**如果跨域或有 Content-Disposition**（旧环境）：用下方后端代理方案。

### 前端 — iframe 直接加载（v1.11.26 方案，仅适用于同域无 Content-Disposition 的环境）

```ts
async function previewMaterial(templateId: string, fileName: string) {
  setPreviewLoading(true)
  try {
    const r: any = await api.getMaterialDownloadUrl(rid, tid)
    if (!r.url) return
    // ★直接用预签名 URL，不 fetch（CORS 会拦截）
    setPreview({ url: r.url, name: fileName })
  } catch { /* ignore */ }
  finally { setPreviewLoading(false) }
}
```

❌ 旧方案 `fetch(r.url) → blob → URL.createObjectURL → iframe` 会因 CORS 失败（跨域环境），fallback 到 `window.open` 变成下载而非预览。预签名 URL 是对象存储域名，与 ONES 不同域，fetch 被拦截。

❌ 不需要 `URL.revokeObjectURL`（因为不是 blob URL，是预签名 URL 直接放 iframe）。

⚠️ **v1.11.26→v1.11.27 重大修正**：`getWebUrl()` 返回的预签名 URL **自带 `Content-Disposition: attachment` 响应头**（旧环境），浏览器对所有文件类型强制下载。把该 URL 放入 `<iframe src>` 的方案**也失败**——iframe 加载时浏览器弹出下载框，预览框空白。三种前端方案全部失败：① `fetch→blob→createObjectURL` 被 CORS 拦截；② `iframe src=预签名URL` 触发强制下载；③ `window.open` 也是下载。

⚠️ **v1.27.x 补充**：在 demo688 环境（ONES v7）实测发现 `getWebUrl()` 返回同域 URL 且无 `Content-Disposition` 头。如果在新环境中遇到预览问题，先检查 URL 域名和响应头再决定方案。

## 预览流程（v1.11.27 后端代理方案 — 唯一可用方案）

`PluginResponse.body` 只支持 `string | Record<string,any>`，无法直接 pipe 二进制流。但后端可用 `OPFetch` 请求 `getUrl()` 返回的 **internal URL**（后端内部网络地址，不受 CORS 限制、无 Content-Disposition），获取文件内容后 base64 编码，通过 JSON 返回给前端。前端拼接 `data:` URL 放 iframe。

### 后端 — 代理预览接口

```ts
import { OPFetch } from '@ones-op/fetch'

export async function getMaterialPreview(req: any): Promise<PluginResponse> {
  const rid = getParam(req, 'review_uuid'); const tid = getParam(req, 'template_id')
  // ... 查实体拿 objKey、fileName ...
  const result = await object.download(objKey) as any
  const internalUrl = result.getUrl()  // ★ getUrl() 不是 getWebUrl()！internal 地址后端可访问
  const fetchRes = await OPFetch(internalUrl, { responseType: 'arraybuffer', timeout: 30000 } as any)
  const base64 = Buffer.from(fetchRes.data as ArrayBuffer).toString('base64')
  const mime = mimeMap[ext] || 'application/octet-stream'  // 按文件扩展名推断
  return { body: { content: base64, mime, file_name: fileName } }
}
```

`object.download()` 返回 `ObjectStoreDownloadResult`，有 `getUrl()` 和 `getWebUrl()` 两方法：
- `getUrl()` → `{ internal, outbound }` 对象，`internal` 是后端内部地址（无 CORS、无 Content-Disposition）
- `getWebUrl()` → `outbound` 字符串（浏览器可访问，但带 `Content-Disposition: attachment` 强制下载）

### 前端 — data URL 放 iframe

```ts
async function previewMaterial(templateId: string, fileName: string) {
  setPreviewLoading(true)
  try {
    const r: any = await api.getMaterialPreview(rv.review_uuid, templateId)
    if (r.content) {
      const dataUrl = `data:${r.mime};base64,${r.content}`
      setPreview({ url: dataUrl, name: fileName })
    }
  } catch { /* ignore */ }
  finally { setPreviewLoading(false) }
}
```

`data:` URL 没有 `Content-Disposition`，iframe 直接渲染文件内容。

⚠️ **v1.11.29 重大补充：Office 文件仍无法预览**。即使使用 data URL 绕过了 `Content-Disposition`，浏览器 iframe **只能原生渲染** PDF、图片、纯文本/CSV。**Office 文件（docx/xlsx/pptx）的 data URL 放入 iframe 仍会触发下载**，预览框空白后弹下载框。必须在前端按 MIME 类型分支：可预览类型（pdf/image/text）用 data URL 放 iframe；不可预览类型（office/zip 等）显示「该文件格式不支持在线预览」提示，不触发下载。详见 `references/dcp-ui-patterns.md` 的材料预览 section。

### MIME 推断表

按文件扩展名映射：pdf→application/pdf、png/jpg/gif→image/*、txt→text/plain、docx/xlsx/pptx→对应 office MIME、zip/rar/7z→压缩包 MIME。

### 大文件风险

base64 编码使体积膨胀约 33%。大文件（>5MB）走代理接口会导致响应体过大、前端卡顿。生产环境应考虑分片或限制预览文件大小。

## 注意事项

- `getWebUrl()` 返回的下载 URL **域名行为因环境而异**：
  - 新环境（ONES v7, demo688）：同域（`xxx.ones.pro/ones-private-files/...`），无 `Content-Disposition`，`fetch` 可用
  - 旧环境（v1.11.x）：对象存储域名（跨域），带 `Content-Disposition: attachment`，`fetch` 被 CORS 拦截
  - 遇到下载/预览问题时，先用 `curl -sk -D - -o /dev/null <url>` 检查响应头，确认域名和 Content-Disposition
- URL 自带 AWS S3 签名参数（`X-Amz-Signature` 等），无需 cookie/token 鉴权
- `getUrl().internal` 是后端内部地址，**仅后端可访问**，前端直接请求无效
- 预签名 URL 有有效期，每次下载/预览需重新获取
- 上传的 `fields` 必须逐一透传，不可修改
- **对象存储 key 不支持 `/` 路径分隔符**，必须用 `-` 或 `_` 替代。使用 `/` 会返回 `ObjectKeyInvalid`（500）
- `PluginResponse.body` 类型为 `string | Record<string, any>`，**不支持直接返回 binary stream**。如需返回文件内容，用 base64 编码后放入 JSON
- 下载接口必须返回 `file_name`，前端 `a.download` 需要它指定原始文件名（URL 路径中是随机 key）
