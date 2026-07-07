# File Upload via Base64 to Entity Storage

## Pattern Overview

ONES plugins can record file attachment metadata by sending file names from the browser to entity storage. This avoids the need for external file hosting or ONES attachment APIs.

## ⚠️ CRITICAL: Base64 Storage Is NOT Viable for NEW fields

**Do NOT add new entity text fields with large `length` for base64 storage.** Two separate failure modes:

1. **Text field length limits**: Setting `length: 10485760` (~10MB) in a new entity text attribute causes **upgrade failure** — ONES rejects the entity schema during plugin upgrade. ONES runtime limits text fields to much smaller values (likely ~64KB). Use `length: 256` or similar.

2. **EntityAttrDeletedForbidden**: Once an entity attribute is created (even in a failed upgrade), it **cannot be deleted** from later plugin.yaml versions. ONES will reject any version that removes an existing attribute. The only option is to keep the field.

**BUT**: If a `file_data` field **already exists** in the schema from a prior version (e.g., was added with large length before the limit was understood), you CAN store base64 content in it. ONES won't reject the existing field — it only blocks new fields with excessive lengths. The `length` value in the schema is a maximum, not a requirement. See the next section.

## Viable Pattern (v1.1.20 — metadata only)

### Entity Schema (plugin.yaml)

```yaml
- name: dcp_review_material
  attributes:
    # ... existing fields ...
    file_name:
      type: text
      length: 256
      default: ''
    file_data:              # ← MUST keep this field if previously created!
      type: text             #    Can't delete entity attributes (EntityAttrDeletedForbidden).
      length: 256            #    Reduce length to a normal value instead.
      default: ''
    file_size:
      type: integer
      length: 16
      default: 0
    uploaded_at:
      type: integer
      length: 16
      default: 0
```

### Backend Endpoint (metadata only, no base64)

```typescript
export async function uploadMaterialFile(req: any): Promise<PluginResponse> {
  const rid = getParam(req, 'review_uuid')
  const { template_id, file_name } = (req.body || {}) as any
  if (!rid || !template_id || !file_name) {
    return { body: { error: '缺少必要字段' }, statusCode: 400 }
  }
  const key = `${rid}_mat_${template_id}`
  const ex = (await matItem.get(key)) as any
  if (!ex) return { body: { error: '材料项不存在' }, statusCode: 404 }
  await matItem.set(key, {
    ...ex,
    file_name, file_size: 0,
    uploaded_at: Date.now(),
  })
  return { body: { ok: true, file_name } }
}
```

### Frontend (no FileReader, no base64)

```typescript
function handleFileSelect(templateId: string, file: File) {
  if (file.size > 20 * 1024 * 1024) {
    setUploadMsg({ ...uploadMsg, [templateId]: '文件不能超过 20MB' })
    return
  }
  setUploadMsg({ ...uploadMsg, [templateId]: '上传中…' })
  api.uploadMaterialFile(reviewUuid, {
    template_id: templateId,
    file_name: file.name,
  }).then(() => {
    setUploadMsg({ ...uploadMsg, [templateId]: '' })
    onRefresh()
  }).catch((e: any) => {
    setUploadMsg({ ...uploadMsg, [templateId]: `上传失败: ${e.message}` })
  })
}
```

### UI Display (file name only, no download link)

```tsx
{hasFile ? (
  <span style={{ fontSize: 11, color: '#1677ff' }}>
    📎 {m.file_name}
  </span>
) : <span style={{ color: '#999', fontSize: 11 }}>—</span>}
```

## Storage Write-Read Consistency Delay

**Symptom**: After calling `entity.set()` and getting a success response, the frontend immediately refreshes (calls detail API which does `qAll`) but the new data is NOT visible. A second refresh moments later shows the correct data.

**Root cause**: ONES entity storage has eventual consistency — writes propagate asynchronously and may not be visible to subsequent reads for a brief period (observed ~500ms).

**Fix**: Add a delay before the frontend refresh:

```typescript
await api.uploadMaterialFile(uuid, data)
setTimeout(() => onRefresh(), 500)  // wait for storage propagation
```

---

## Full Base64 Upload with Preview/Download (when `file_data` field already exists)

If your entity already has a `file_data` text attribute (from a prior version), you can implement real file storage with preview and download.

### Backend: Accept base64 + add GET retrieval endpoint

```typescript
// upload — accept file_data (base64, without data:...;base64, prefix)
export async function uploadMaterialFile(req: any): Promise<PluginResponse> {
  const rid = getParam(req, 'review_uuid')
  const b = (req.body || {}) as any
  const { template_id, file_name, file_data } = b
  // ... validation ...
  const ex = (await matItem.get(key)) as any
  // Auto-set submit_status: uploading IS submitting
  await matItem.set(key, {
    review_uuid: rid, template_id,
    submit_status: ex.submit_status === 'approved' ? 'approved' : 'submitted',
    notes: ex.notes ?? '',
    updated_by: b.updated_by || '', updated_at: Date.now(),
    file_name, file_data: file_data || '', file_size: file_data ? Math.round(file_data.length * 0.75) : 0,
    uploaded_at: Date.now(),
  })
  return { body: { ok: true, file_name } }
}

// GET — retrieve file for preview/download
export async function getMaterialFile(req: any): Promise<PluginResponse> {
  const rid = getParam(req, 'review_uuid')
  const tid = getParam(req, 'template_id')
  const key = `${rid}_mat_${tid}`
  const ex = (await matItem.get(key)) as any
  const fileData = ex.file_data || ''
  if (!fileData) return { body: { error: '该材料未上传文件' }, statusCode: 404 }
  const fileName = ex.file_name || 'file'
  const ext = fileName.split('.').pop()?.toLowerCase() || ''
  const mimeMap: Record<string, string> = {
    pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    txt: 'text/plain', csv: 'text/csv', zip: 'application/zip',
    // ... add more as needed
  }
  const mime = mimeMap[ext] || 'application/octet-stream'
  return { body: { file_name: fileName, file_data: fileData, mime_type: mime, size: ex.file_size || 0 } }
}
```

### plugin.yaml — register GET endpoint

```yaml
  - type: external
    methods:
      - GET
    url: /team/:teamUUID/dcp/review/:review_uuid/material/:template_id/file
    function: getMaterialFile
```

### Frontend: FileReader base64 upload

```typescript
function handleFileSelect(templateId: string, file: File) {
  if (file.size > 7 * 1024 * 1024) {  // ~10MB after base64 encoding
    setUploadMsg({ ...uploadMsg, [templateId]: '文件不能超过 7MB' })
    return
  }
  const reader = new FileReader()
  reader.onload = () => {
    const base64 = (reader.result as string).split(',')[1]  // strip data:...;base64, prefix
    api.uploadMaterialFile(reviewUuid, {
      template_id: templateId,
      file_name: file.name,
      file_data: base64,
    }).then(() => { onRefresh() }).catch(...)
  }
  reader.readAsDataURL(file)
}
```

### Frontend: Preview/Download buttons

```tsx
function downloadMaterial(templateId: string) {
  api.getMaterialFile(reviewUuid, templateId).then(f => {
    const link = document.createElement('a')
    link.href = `data:${f.mime_type};base64,${f.file_data}`
    link.download = f.file_name
    document.body.appendChild(link); link.click(); document.body.removeChild(link)
  })
}

function previewMaterial(templateId: string) {
  api.getMaterialFile(reviewUuid, templateId).then(f => {
    const url = `data:${f.mime_type};base64,${f.file_data}`
    if (f.mime_type.startsWith('image/')) {
      const w = window.open('', '_blank', 'width=900,height=700')!
      w.document.write(`<img src="${url}" style="max-width:100%;max-height:100%" />`)
    } else if (f.mime_type === 'application/pdf') {
      const w = window.open('', '_blank', 'width=900,height=700')!
      w.document.write(`<iframe src="${url}" width="100%" height="100%" style="border:none"></iframe>`)
    } else {
      window.open(url, '_blank')  // browser native handling
    }
  })
}
```

### ⚠️ Pitfall: Upload ≠ Submitted

When `uploadMaterialFile` stores file content, it should **auto-set `submit_status` to `'submitted'`** (unless already `'approved'`). Otherwise, validation logic that checks for "submitted" status will fail even though the user just uploaded a file.

```typescript
// ✅ Correct — upload auto-promotes status
submit_status: ex.submit_status === 'approved' ? 'approved' : 'submitted',

// ❌ Wrong — upload leaves status as 'pending', blocks startReview
submit_status: ex.submit_status ?? 'pending',
```

### UX Preference: Click Filename to Preview

Put preview on the filename itself (clickable, underlined), not a separate button. Only download gets a dedicated button:

```tsx
{hasFile && (
  <>
    {/* Preview: click filename */}
    <span style={{ cursor: 'pointer', textDecoration: 'underline' }}
          onClick={() => previewMaterial(m.template_id)}>
      📎 {m.file_name}
    </span>
    {/* Download: separate button */}
    <button onClick={() => downloadMaterial(m.template_id)}>下载</button>
  </>
)}
```

### Validate by file_data, not submit_status

When checking if a material is "ready" (for startReview or progress counters), check `!!m.file_data` (actual file content exists) rather than `m.submit_status === 'submitted'`. This avoids the situation where status says "submitted" but no file was ever attached.

```typescript
// ✅ Correct — check actual data
const matSubmitted = reviewsMats.filter((m: any) => !!m.file_data).length
const unsubmitted = requiredMats.filter((m: any) => !m.file_data)

// ❌ Wrong — check metadata that may not correlate with reality
const matSubmitted = reviewsMats.filter((m: any) => m.submit_status === 'submitted').length
```

## Critical Pitfall: Entity.set() Overwrites All Fields

When an entity is updated from multiple endpoints (e.g., `material-status` changes status, `material-upload` uploads a file), each `set()` call must preserve fields set by OTHER endpoints:

```typescript
// ❌ Wrong — updateMaterialStatus loses file_name, file_size, uploaded_at
await matItem.set(key, {
  review_uuid: rid, template_id, submit_status,
  notes, updated_by, updated_at: Date.now(),
})

// ✅ Correct — reads existing, preserves all fields
const ex = await matItem.get(key)
await matItem.set(key, {
  ...ex,
  submit_status,
  notes: notes ?? ex.notes ?? '',
  updated_by, updated_at: Date.now(),
})
```

## Entity Attribute Lifecycle Rules

1. **Never set `length` larger than other text fields** in the same or similar entities. If the largest existing text field is 32768, new fields should be ≤ 256 unless you've verified larger values work in your ONES deployment.
2. **Once created, never delete an attribute.** If a field was mistakenly added with wrong parameters, keep it with corrected values (e.g., reduce length). `EntityAttrDeletedForbidden` is a hard error.
3. **Entity schema changes are migration barriers.** Each upgrade validates entity schemas against the installed version. Incompatible changes (deleting fields, changing types, changing lengths, excessive initial lengths) cause upgrade failure.
4. **Once created, never change an attribute's `length`.** Like deletion, length modification is rejected by ONES. If you accidentally set `length: 10485760`, all future versions must use exactly `length: 10485760` for that attribute. The code can store shorter values — the schema length is a maximum, not a requirement.
5. **Test entity changes in isolation.** If you're adding new entity fields, do it in a version with minimal other changes so you can isolate upgrade failures.
