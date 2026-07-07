# 评审资料模块 — 用户偏好与模式

## UI 规则

1. **不展示材料状态列**：表格中移除原 `submit_status`（待提交/已提交/已通过/需修改），只用附件是否上传来判断。
2. **附件按钮**：每条材料行显示 `📎 文件名` + 「预览」按钮 + 「下载」按钮。
   - 预览：fetch 对象存储 URL → Blob → `URL.createObjectURL` → 新窗口 iframe（绕过 `Content-Disposition: attachment`）
   - 下载：`getMaterialDownloadUrl` → `window.open(url, '_blank')`
3. **进度展示格式**：`已上传 X/Y`（X = 有 `file_data` 即 object_key 的材料数，Y = 总材料数）。
4. **评审人显示姓名**：调用团队 members API 构建 UUID→name 映射，替换 UUID 显示。
5. **评审资料 Tab badge**：显示已上传数（`!!m.file_data`），不显示总数。

## 评审发起校验

后端 `startReview` 三关校验：
1. 所有 `must_vote` 角色已指定评审人
2. 所有 `required` 材料有 `file_data`（已真实上传）
3. 无 `risk_color === 'red'` 指标

## 材料上传

**上传即视为提交**：`uploadMaterialFile` 自动将 `submit_status` 设为 `'submitted'`（保留 `'approved'`/`'rejected'` 不改）。

**两步上传流程**（对象存储方案）：
1. `GET upload-url` → 获取 `{url, fields, object_key}`
2. `POST url` + FormData → 直传对象存储
3. `POST uploadMaterialFile` → 记录 `object_key` 到 `file_data`

## 审计日志中文化

审计日志中记录的 action 必须使用**中文名称**，不使用英文。

后端 `writeAudit()` 调用时直接传中文 action：

```typescript
await writeAudit(rvUuid, creator_uuid || '', '创建评审', rvUuid, `创建DCP评审单: ${phase_code}`)
await writeAudit(rid, operator_uuid || '', '删除评审', rid, `删除DCP评审单: ${phase_code}`)
await writeAudit(rid, b.updated_by || '', '上传材料', template_id, `上传材料文件: ${file_name}`)
await writeAudit(rid, reviewer_uuid, '提交评审意见', role_name, `评审意见: ${conclusion}`)
await writeAudit(rid, puuid, '发布决议', rid, `决议已发布: ${fc}`)
// etc.
```

前端必须同时维护 `ACTION_LABELS` 映射表，兼容旧版英文 action 数据：

```typescript
const ACTION_LABELS: Record<string, string> = {
  create_review: '创建评审', delete_review: '删除评审', start_review: '启动评审',
  upload_material: '上传材料', remove_material: '删除材料', update_reviewers: '更新评审人',
  submit_opinion: '提交评审意见', link_issue: '关联工作项', create_issue: '创建工作项',
  publish_resolution: '发布决议', add_supplement: '添加补充说明', add_correction: '添加纠偏说明',
}
// 显示时：ACTION_LABELS[l.action] || l.action
```

## 项目字段只读 + 显示项目名

所有表单中的"项目"字段必须为**只读**（disabled input，灰色背景），显示项目名称而非 UUID/标识符。

### 创建评审表单

```tsx
<div style={S.formGroup}>
  <label style={S.label}>所属项目</label>
  <input style={{ ...S.input, background: '#f5f5f5', color: '#666' }}
    value={projectKey || projectUuid || ''} disabled placeholder="当前项目" />
</div>
```

默认值取自当前项目上下文（`projectKey` 从父窗口 hash 提取），用户不可编辑。

### 评审工作台 — 新建工作项

项目字段同样只读，需通过 exchange → stamps API 解析项目名称后显示：

```tsx
const [projectDisplayName, setProjectDisplayName] = useState(rv.project_uuid || '')

// useEffect 中解析项目名
const exchRes = await fetch(`/project/api/ones-project/team/${tuid}/projects/exchange/${puid}`, { credentials: 'include' })
const exch = await exchRes.json()
const resolved = exch.project_uuid || exch.data?.project_uuid || ''
if (resolved) {
  const stampRes = await fetch(`/project/api/project/team/${tuid}/project/${resolved}/stamps/data?t=project`, { ... })
  const sdata = await stampRes.json()
  const proj = sdata?.data?.project?.projects?.[0]
  if (proj?.name) setProjectDisplayName(proj.name)
}

// 渲染
<input style={{ ...S.input, background: '#f5f5f5', color: '#666' }} value={projectDisplayName} disabled />
```

工作台头部信息也应显示项目名：`项目: {projectDisplayName}` 而非 `项目: {rv.project_uuid}`。

## 列表行整行可点击

所有评审列表（项目内评审列表、评审工作台待办/已办、评审总览）的表格行必须**整行可点击**进入详情，不使用单独的「进入评审」/「查看」按钮列。

```tsx
// ✅ 正确 — 整行 onClick + cursor pointer + 标题蓝色下划线
<tr key={i} style={{ cursor: 'pointer' }} onClick={() => loadDetail(r.review_uuid)}>
  <td style={{ ...S.td, fontFamily: 'monospace', color: '#1677ff', fontWeight: 600 }}>{r.review_number || '-'}</td>
  <td style={{ ...S.td, fontWeight: 600 }}>{r.phase_name || r.phase_code}</td>
  <td style={{ ...S.td, color: '#1677ff', textDecoration: 'underline' }}>{r.review_title || r.review_uuid}</td>
  {/* ...其他列... */}
  {/* ❌ 不要 <td><button>进入评审</button></td> */}
</tr>
```

要点：
- `<tr>` 加 `style={{ cursor: 'pointer' }}` + `onClick={handler}`
- 标题列加 `color: '#1677ff', textDecoration: 'underline'` 提示可点击
- 同步删除 `<thead>` 中的「操作」列
- 评审总览同样适用（`openDetail` 替代 `loadDetail`）

## risk_level 中文显示

评审人意见面板中的风险等级必须显示中文（低/中/高），不显示英文原始值：

```tsx
// ✅ 正确
<td>{r.risk_level === 'low' ? '低' : r.risk_level === 'medium' ? '中' : r.risk_level === 'high' ? '高' : r.submitted_at > 0 ? (r.risk_level || '中') : '—'}</td>

// ❌ 错误 — 显示英文
<td>{r.risk_level || '-'}</td>
```

评审工作台模块（dcp-reviewer-workspace）已实现此规则，项目内评审详情（dcp-review-tab）也需同步。

## 评审唯一编号显示

`review_number`（格式：`{项目标识}{YYYYMMDD}{两位序号}`，如 `LIXM2026061701`）需在所有列表和详情中清晰展示：

| 位置 | 展示方式 |
|---|---|
| 列表 | 「编号」列，蓝色等宽字体 `fontFamily: 'monospace', color: '#1677ff', fontWeight: 600`，**可点击复制编号+链接**（v1.11.24） |
| 详情头部 | 标题前以 `<span>` 显示编号，**可点击复制**（加 📋 图标） |

```tsx
// 列表列（v1.11.24 — 编号可点击复制，stopPropagation 防止触发行点击）
<td style={{ ...S.td, fontFamily: 'monospace', fontSize: 12, color: '#1677ff', fontWeight: 600 }}>
  <span style={{ cursor: 'pointer' }} title="点击复制编号和链接"
        onClick={(e) => { e.stopPropagation(); copyReviewLink(r.review_number || r.review_uuid, r.review_uuid) }}>
    {r.review_number || '-'}
  </span>
</td>

// 详情头部（v1.11.24 — 加 📋 图标提示可点击）
<span style={{ fontFamily: 'monospace', fontSize: 13, color: '#1677ff', fontWeight: 600, marginRight: 8, cursor: 'pointer' }}
      title="点击复制编号和链接"
      onClick={() => copyReviewLink(rv.review_number, rv.review_uuid)}>
  📋 {rv.review_number || ''}
</span>
```

复制逻辑和分享链接方案详见 `references/dcp-ui-patterns.md` 的「评审单分享链接」章节。

## 计数器基准

所有「已上传」计数统一用 `!!m.file_data`（后端 list 接口 + 前端 filter），不再使用 `submit_status` 或 `file_name`。

## 文件预览（v1.11.26 最终方案 — 当前页面内 modal）

ONES PluginResponse 只能返回 JSON，无法 pipe 二进制流。对象存储预签名 URL 在对象存储域名（与 ONES 不同域），**fetch 会被 CORS 拦截**。方案：**直接把预签名 URL 放入 `<iframe src="...">`**，浏览器原生渲染（PDF/图片/文本等），不需要 fetch→blob。

**v1.11.26 最终变更**：
- 点击**附件文件名**（`m.file_name`）触发预览，不是材料模板名称
- 预签名 URL 直接放 iframe src，不 fetch（避免 CORS）
- 关闭时不需要 `URL.revokeObjectURL`（因为不是 blob URL）
- 下载用隐藏 `<a download>` 在当前窗口完成，不开新标签

```tsx
// 预览 state + 函数
const [preview, setPreview] = useState<{ url: string; name: string } | null>(null)
const [previewLoading, setPreviewLoading] = useState(false)

async function previewMaterial(templateId: string, fileName: string) {
  setPreviewLoading(true)
  try {
    const r: any = await api.getMaterialDownloadUrl(reviewUuid, templateId)
    if (!r.url) return
    // ★直接用预签名 URL，不 fetch（CORS 会拦截）
    setPreview({ url: r.url, name: fileName })
  } catch { /* ignore */ }
  finally { setPreviewLoading(false) }
}

// 下载 — 隐藏 <a download>，当前窗口触发，不开新标签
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

// Modal overlay（组件 return JSX 末尾）— 不需要 revokeObjectURL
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

### 附件列渲染 — 文件名可点击预览，材料名称纯文本

```tsx
// 材料名称列：纯文本（不可点击）
<td style={S.td}>{m.template?.material_name || m.template_id}</td>

// 附件列：📎 文件名 可点击预览 + 下载按钮
<td style={S.td}>
  {hasFile ? (
    <span style={{ fontSize: 11, color: '#1677ff' }}>
      📎 <span style={{ cursor: 'pointer', textDecoration: 'underline' }}
              onClick={() => previewMaterial(m.template_id, m.file_name)}>{m.file_name}</span>
      <button onClick={() => downloadMaterial(m.template_id)}>下载</button>
    </span>
  ) : <span style={{ color: '#999', fontSize: 11 }}>—</span>}
</td>
```
