# 材料状态门控模式（Material State Gating）

> 相关模式：`references/config-freezing-pattern.md`（配置固化——决议规则/模板属性创建时快照）。
> 本模式解决的是另一个问题：评审材料在流转中的可变性控制，而非配置固化。

## 1. 什么时候用这个模式

当评审材料是"决议依据"（如 IPD 过点评审），需要保证：
- 评审人在 `reviewing` 状态看到的材料 = 决议人发布决议时依据的材料
- 整改期间上传修改版后，原版不丢失，复审人能看到新旧两个版本
- 评审完成后可批量下载"最终版"材料

**不要做完整的版本管理系统**——用评审单已有的状态机控制材料可变性，远比新增版本实体简单有效。

## 2. 状态门控规则

| 状态 | 上传 | 删除 | 替换 |
|------|------|------|------|
| `draft` / `ready` | ✅ 覆盖式 | ✅ | ✅ |
| `reviewing` ~ `resolution_published` | ❌ 锁死 | ❌ | ❌ |
| `remediation_pending` | ✅ 追加 | ❌ | ❌ |
| `re_reviewing` ~ `archived` | ❌ 锁死 | ❌ | ❌ |

核心原则：**发起评审（`reviewing`）即锁材料**。整改期间只能追加不能覆盖。

## 3. 前端 vs 后端状态门不对齐（Pitfall）

DCP 项目 v1.25.1 时发现：前端 `isEditable = rv.status === 'draft' || effState === 'canceled'` 已经只在草稿态显示上传/删除按钮，但后端 `canUpload` 还允许 `reviewing`（第1轮）和 `remediation_pending`——**后端比前端松，直接调 API 可绕过**。

**必须以后端状态门为准**，前端只是 UX 层。后端 `uploadMaterialFile` / `removeMaterialFile` 的状态校验必须收紧到与业务规则一致，不能依赖前端隐藏按钮。

### 3.1 前端三态可编辑性：`isRemediation` 独立 prop

当材料有 3 种可编辑性状态时（全编辑 / 只追加 / 只读），不能只用 `editable` 布尔值。需要额外传 `isRemediation` prop：

```tsx
// 父组件
const isEditable = rv.status === 'draft' || effState === 'canceled'
const isRemediation = effState === 'remediation_pending'
// ...
<MaterialsPanel data={data} editable={isEditable} isRemediation={isRemediation} ... />

// MaterialsPanel 渲染逻辑
{editable ? (
  // 全编辑：上传 + 删除 + 清除
) : isRemediation ? (
  // 只追加：橙色"上传修改版"按钮，无删除按钮，历史附件展示
) : hasFile ? (
  // 只读：预览 + 下载
) : (
  // 空材料项：—
)}
```

整改状态下的上传按钮文案改为"上传修改版"（已有文件时）或"选择文件"（空材料项），按钮颜色用橙色（`#fa8c16`）与草稿态蓝色区分。

## 4. attachments_json 整改追加模式

不新增实体，只在 `dcp_review_material` 上加一个 `attachments_json`（text 65535，默认 `'[]'`）字段，存被替换下来的历史文件。

### 4.1 数据结构

```json
[
  {
    "file_name": "材料1_初版.pdf",
    "file_data": "dcp_files-R001-mat1-123",
    "file_size": 102400,
    "uploaded_by": "user1",
    "uploaded_at": 1234567890,
    "round_no": 1,
    "replaced_at": 1234567899,
    "replaced_in_round": 2
  }
]
```

当前文件仍在 `file_name` / `file_data` / `file_size`——**前端展示逻辑不用改**，当前版始终是这三个字段。

### 4.2 上传逻辑（整改追加）

```typescript
const canUpload = effState === 'draft' || effState === 'ready' || effState === 'remediation_pending'

let attachments = jsonArr(ex.attachments_json || '[]')
if (effState === 'remediation_pending' && ex.file_data) {
  // 旧当前文件推入 attachments_json
  attachments.push({
    file_name: ex.file_name, file_data: ex.file_data, file_size: ex.file_size,
    uploaded_by: ex.updated_by, uploaded_at: ex.uploaded_at,
    round_no: ex.round_no, replaced_at: now, replaced_in_round: currentRoundNo,
  })
}
// 新文件写入 file_name/file_data（成为当前版）
await matItem.set(key, { ..., file_name, file_data: object_key, attachments_json: JSON.stringify(attachments) })
```

草稿阶段（`draft`/`ready`）不推入历史——直接覆盖，旧文件丢弃。

### 4.3 删除逻辑

只允许 `draft` / `ready` 删除。删除时清空当前文件字段 + `attachments_json: '[]'`（草稿阶段历史也清掉）。

### 4.4 旧数据兼容

`attachments_json` 默认 `'[]'`，旧材料项读取为空数组，行为不变。无需迁移。

**注意**：旧材料项的 `attachments_json` 字段读取为 `null`，`entity.set()` 写入时如果展开旧记录（`{ ...ex, ...newFields }`），`null` 值会触发 `EntityDataValueEmpty` 错误。必须用 `cleanForSet()` 包裹所有 `matItem.set()` 调用。详见 `references/entity-storage-pitfalls.md` 的 cleanForSet 模式。

## 5. 历史附件下载/预览接口

现有 `getMaterialDownloadUrl` / `getMaterialPreview` 按 `template_id` 读当前 `file_data`。历史文件需要按对象存储 key 直接获取，新增 2 个接口：

```
GET /team/:teamUUID/dcp/review/:review_uuid/material-attachment/download-url?object_key=xxx
GET /team/:teamUUID/dcp/review/:review_uuid/material-attachment/preview?object_key=xxx&file_name=yyy
```

后端实现复用 `storage.object.download(objKey)` + `OPFetch(internalUrl, {responseType: 'arraybuffer'})` + base64 编码，与现有 `getMaterialPreview` 逻辑相同，只是入参从 `template_id`（查实体）变为 `object_key`（直接传）。

### 5.1 ⚠️ 下载接口必须返回 file_name（v1.27.3 修复）

**症状**：用户点击材料下载，保存的文件名和后缀与源文件不一致（变成对象存储的随机 key）。

**根因**：后端 `getMaterialDownloadUrl` / `getAttachmentDownloadUrl` 只返回 `{ url }`，前端 `a.download = ''`（空字符串）。浏览器对跨域 URL 忽略空 `download` 属性，用 URL 中的 object_key 作文件名。

**修复**：
- 后端返回 `{ url, file_name }`：材料从实体 `ex.file_name` 取；附件从 `attachments_json` 中按 `object_key` 查找 `file_name`
- 前端 `a.download = r.file_name || ''`

**覆盖范围**：3 处下载入口都要改（详情页材料下载、详情页附件下载、评审人工作台下载）。

⚠️ 跨域 URL 时浏览器可能仍忽略 `download` 属性——`file_name` 由服务端 `Content-Disposition` 决定。如果设了 `a.download` 仍不生效，需改用后端代理下载流（base64 → Blob → `URL.createObjectURL`）。

## 6. 前端展示

### 6.1 已整改标识

材料项有 `attachments_json` 非空时，名称旁显示橙色"已整改"标签：

```tsx
const attachments = (m.attachments_json ? (typeof m.attachments_json === 'string' ? JSON.parse(m.attachments_json) : m.attachments_json) : []) as any[]
const isRemediated = attachments.length > 0
```

### 6.2 历史附件列表

当前文件下方，用左侧橙色竖线缩进展示历史附件：

```tsx
{isRemediated && (
  <div style={{ marginTop: 4, paddingLeft: 12, borderLeft: '2px solid #fa8c16' }}>
    {attachments.map((att, ai) => (
      <div key={ai}>
        <span style={{ color: '#fa8c16' }}>原版:</span>
        <span onClick={() => previewAttachment(att.file_data, att.file_name)}>{att.file_name}</span>
        <button onClick={() => downloadAttachment(att.file_data)}>下载</button>
      </div>
    ))}
  </div>
)}
```

### 6.3 三处渲染点都要改

DCP 项目有 3 个组件渲染材料列表，都要同步改：
1. `MaterialsPanel`（详情页编辑视图）——有上传/删除/预览/下载
2. `ResolutionDetailPanel`（详情页只读视图）——只有预览/下载
3. `ReviewerWorkspace`（评审人工作台）——只有预览/下载，复审时看新旧版本

**Pitfall**：容易只改 MaterialsPanel 忘了另外两个只读视图。评审人工作台是复审场景的核心——复审人必须看到"已整改"标识和原版文件。

## 7. 批量下载

### 7.1 当前实现（逐个触发，体验差）

ONES 插件后端无 zip 打包能力（无 jszip/archiver 依赖，对象存储不支持服务端打包）。批量下载只能前端逐个触发：

```typescript
function batchDownloadMaterials() {
  const files = mats.filter(m => !!m.file_data)
  files.forEach((m, idx) => {
    setTimeout(() => downloadMaterial(m.template_id), idx * 800)
  })
}
```

800ms 间隔避免浏览器拦截多文件下载。**问题**：每个跨域 `<a download>` 点击都弹出一次保存对话框，N 个文件弹 N 次。用户反馈体验不好。

### 7.2 ZIP 打包可行性分析（v1.27.3 验证）

**PluginResponse 类型约束**（从 `@ones-op/rc-kilo` SDK 源码验证）：

```typescript
export interface PluginResponse {
    statusCode?: number;
    body?: string | Record<string, any>;  // ← 不支持 raw binary
    headers?: Record<string, string | string[]>;
}
```

`body` 类型是 `string | Record<string, any>`——**不能直接返回 binary stream**。但可以返回 base64 string，前端解码为 Blob 下载。

**可行方案：后端 ZIP → base64 → 前端 Blob**

1. 后端新增 `batchDownloadMaterials` 接口
2. 用 `OPFetch(internalUrl, {responseType: 'arraybuffer'})` 逐个获取材料文件内容（已有 `getMaterialPreview` 验证可行）
3. 用 Node 原生实现无压缩 ZIP（STORE 方法，评审材料多为 docx/pdf 已压缩，ZIP 压缩意义不大；避免引入 archiver 依赖）
4. `buffer.toString('base64')` 放入 `body.content` 返回
5. 前端 `atob` → `Uint8Array` → `new Blob([bytes], {type: 'application/zip'})` → `URL.createObjectURL` → `<a download="xxx.zip">`

**限制**：
- 内存：所有文件 base64 同时在内存（10 个 × 2MB ≈ 20MB base64），评审材料场景可接受
- 超时：OPFetch 有 30s 超时，多文件需并行 + 合理超时
- ZIP 库：Node 标准库无 ZIP，需手写 STORE 模式 ZIP（格式简单）或引入 `archiver`（~50KB）

**尚未实现**——用户确认方案后动手。

## 8. 决议快照增加 materials

`publishResolution` 的 `based_on_votes` 增加 `materials`，记录当前材料快照：

```typescript
const snapshotMaterials = snapMaterials.map(m => ({
  template_id: m.template_id, material_name: m.material_name,
  required: m.required, responsible_role: m.responsible_role,
  file_name: m.file_name, file_data: m.file_data, file_size: m.file_size,
  uploaded_at: m.uploaded_at, round_no: m.round_no,
  attachment_count: jsonArr(m.attachments_json || '[]').length,
}))
```

决议后上传新材料不影响历史决议——快照已锁定。

## 9. 决策记录：为什么不做版本管理

用户最初收到一份完整的"材料版本管理方案"（新增 `dcp_review_material_version` 实体 + 6 字段 + 版本号递增 + 状态机 + 懒迁移）。审查后发现：

1. 方案的 `version_status` 单字段表达不了"被替换 + 被锁定"组合状态
2. `is_current` + `version_status` + `deleted` 三字段冗余需同步
3. 用户实际目标不是"记录材料版本"，而是"控制评审时和评审后材料唯一"

用户提出更简单的思路："发起评审后材料就不允许编辑"。状态门控方案用已有状态机控制材料可变性，改动量约为版本管理方案的 1/10，且不引入新实体。

**教训**：收到方案文档时先审查平台限制和实际需求，再给替代建议。用户重视独立工程判断，不希望盲目执行文档。
