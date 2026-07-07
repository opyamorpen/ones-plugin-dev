# ONES Entity Storage Limits

## Write Limit Per Handler

**ONES entity storage has a write limit of ~2 `set()` calls per API handler request.**

All patterns tried and failed with 6 writes:
- Sequential `await` in a loop → only 2 persisted
- `Promise.all` / `Promise.allSettled` → only 2 persisted  
- Sequential + 50ms delay → only 2 persisted
- Append mode with timestamp keys across multiple HTTP requests → only 2 persisted

## Workaround: Parent Entity JSON Snapshot

The only reliable pattern for saving >2 entities per request is to **store the data as a JSON field on the parent entity**, not as separate child entities.

For the DCP reviewer case:

1. Add a `reviewers_json` text field to the parent `dcp_review` entity
2. On save: write `dcp_review.reviewers_json` with the full array as JSON, AND write individual `dcp_review_reviewer` entities as best-effort
3. On read: prefer `reviewers_json` snapshot, fall back to `qAll()` on the child entity

```yaml
# plugin.yaml
- name: dcp_review
  attributes:
    reviewers_json:
      type: text
      length: 32768
      default: '[]'
```

```ts
// Backend save: write snapshot + individual entities
const savedPayload: any[] = []
for (let i = 0; i < ordered.length; i++) {
  await rvReviewer.set(`${rid}_rvr_${i}`, value)
  savedPayload.push({ _key: key, ...value })
}
// Write snapshot to parent entity (RELIABLE)
await review.set(rid, { ...rv, reviewers_json: JSON.stringify(savedPayload) })

// Return the payload we just set — DON'T qAll() re-read
return { body: { ok: true, saved_count: savedPayload.length, reviewers: savedPayload } }
```

```ts
// Backend read: prefer snapshot
const snapReviewers = jsonArr(rv.reviewers_json || '[]')
const reviewers = snapReviewers.length > 0 ? snapReviewers
  : await qAll(rvReviewer, (v) => v.review_uuid === rid)
```

**ALL endpoints that query `rvReviewer` entities must use this fallback**, not just `startReview` and `listMyReviews`. This includes:

- `listMyReviews` (my pending/done list)
- `startReview` (validate reviewers before starting)
- `submitOpinion` (find the reviewer record to update)
- `saveReviewers` (check existing reviewers)
- Any future endpoint that does `qAll(rvReviewer, ...)`

### ⚠️ Critical: Mutations must update the snapshot

When an endpoint **mutates** child entity data (e.g., `submitOpinion` updates a reviewer's `conclusion`/`submitted_at`), it MUST also update the parent's `reviewers_json` snapshot. Otherwise:

1. `rvReviewer.set(key, newData)` succeeds → API returns `{"ok": true}` (200)
2. `getReviewDetail` reads `reviewers_json` snapshot → sees stale data (all `conclusion: ""`, `submitted_at: 0`)
3. `submitOpinion` again → snapshot still shows `submitted_at: 0` → allows duplicate submission (409 guard bypassed)
4. `listMyReviews` → `my_submitted: false` even after successful submission

**Correct mutation pattern:**

```ts
// submitOpinion — update entity AND snapshot
const newData = { review_uuid: rid, reviewer_uuid, role_name,
  conclusion, risk_level, opinion_summary, submitted_at: Date.now() }

// 1. Update child entity (may fail silently)
await rvReviewer.set(target._key, newData)

// 2. ★ MUST update parent snapshot ★
const curSnap = jsonArr((rv as any).reviewers_json || '[]')
const updatedSnap = curSnap.map((s) =>
  (s.reviewer_uuid === reviewer_uuid && s.role_name === role_name)
    ? { ...s, ...newData, _key: s._key || target._key }
    : s
)
await review.set(rid, { ...rv, reviewers_json: JSON.stringify(updatedSnap), updated_at: ts })
```

```ts
// Frontend: delayed validation (not immediate)
const res = await saveReviewers(...)
if (!res.ok) throw new Error('保存失败')

// Wait for storage propagation, then re-read
await new Promise(r => setTimeout(r, 800))
const detail = await getReviewDetail(reviewUuid)
const savedRoles = new Set(detail.reviewers.map(r => r.role_name))
const missing = payload.filter(r => !savedRoles.has(r.role_name))
if (missing.length > 0) {
  alert(`评审人保存后校验异常，缺失角色：${missing.join('、')}`)
}
```

## Debug Endpoint Pattern

When entity storage behavior is uncertain, add a temporary debug endpoint that uses `entity.get(key)` (direct key read) alongside `query().getMany()`:

```ts
async function debugStorage(req) {
  const rid = getParam(req, 'review_uuid')
  const all = await qAll(rvReviewer)
  const matched = all.filter(v => v.review_uuid === rid)
  const direct = []
  for (let i = 0; i < 10; i++) {
    const key = `${rid}_rvr_${i}`
    direct.push({ key, value: await rvReviewer.get(key) })
  }
  return { body: { rid, total_count: all.length, matched_count: matched.length, matched, direct } }
}
```

If `direct` returns data but `matched` is empty, `query().getMany()` has visibility issues and should be replaced with direct key reads or snapshot fields.

### Variant: Diagnose list filtering issues

When a list endpoint (`listMyReviews`, `listTeamReviews`) doesn't return expected items, add a diagnostic endpoint that dumps the raw entity data before filtering:

```ts
export async function debugMyReviews(req: any): Promise<PluginResponse> {
  const reviewerUuid = parseQueryParam(req, 'reviewer_uuid')
  const allRvs = await qAll(review)
  const diag: any[] = []
  for (const r of allRvs) {
    const rvrs = await qAll(rvReviewer, (v: any) => v.review_uuid === r.review_uuid)
    const my = rvrs.find((v: any) => v.reviewer_uuid === reviewerUuid)
    diag.push({
      review_uuid: r.review_uuid,
      status: r.status,
      total_rvrs: rvrs.length,
      rvr_uuids: rvrs.map((v: any) => v.reviewer_uuid),
      matched: !!my,
      my_submitted: my ? !!(my.submitted_at > 0) : null,
    })
  }
  const passedFilter = diag.filter(d => {
    const r = allRvs.find((v: any) => v.review_uuid === d.review_uuid)
    return r && (r.status === 'reviewing' || r.status === 'completed' || r.status === 'rejected')
  })
  return { body: { reviewer_uuid: reviewerUuid, all_reviews: diag, passed_filter: passedFilter } }
}
```

This reveals whether items are missing because:
- The review entity's `status` isn't in the filter set
- The reviewer entities don't exist (`total_rvrs === 0`)
- The reviewer UUID doesn't match (`matched === false`)
- The item is categorized as `done` instead of `pending` (`my_submitted === true`)

Register as:
```yaml
- type: external
  methods:
    - GET
  url: /team/:teamUUID/dcp/debug/my-reviews
  function: debugMyReviews
```

## Entity Deletion (Cascade Cleanup)

When deleting a parent entity that has multiple child entities, ALL child entities must be deleted first. ONES entity storage has no foreign-key cascade — clean up manually.

### Backend pattern
```ts
export async function deleteReview(req: any): Promise<PluginResponse> {
  const rid = getParam(req, 'review_uuid')
  const b = (req.body || {}) as any
  const { operator_uuid } = b

  // 1. Validate
  const rv = await review.get(rid)
  if (!rv) return { body: { error: '评审单不存在' }, statusCode: 404 }
  if (rv.status !== 'draft') return { body: { error: '仅草稿可删除' }, statusCode: 403 }
  if (operator_uuid && rv.creator_uuid && operator_uuid !== rv.creator_uuid) {
    return { body: { error: '仅创建者可删除' }, statusCode: 403 }
  }

  // 2. Query ALL child entities
  const [mats, inds, chkResults, linkedIssues, auditLogs] = await Promise.all([
    qAll(matItem, (v: any) => v.review_uuid === rid),
    qAll(indData, (v: any) => v.review_uuid === rid),
    qAll(checkResult, (v: any) => v.review_uuid === rid),
    qAll(linkedIssue, (v: any) => v.review_uuid === rid),
    qAll(auditLog, (v: any) => v.review_uuid === rid),
  ])

  // 3. Delete children first
  for (const m of mats) await matItem.delete((m as any)._key)
  for (const i of inds) await indData.delete((i as any)._key)
  for (const c of chkResults) await checkResult.delete((c as any)._key)
  for (const l of linkedIssues) await linkedIssue.delete((l as any)._key)
  for (const a of auditLogs) await auditLog.delete((a as any)._key)

  // 4. Delete parent last
  await review.delete(rid)

  return { body: { ok: true } }
}
```

### Plugin.yaml: DELETE method
```yaml
- type: external
  methods:
    - DELETE
  url: /team/:teamUUID/dcp/review/:review_uuid
  function: deleteReview
```

### Frontend: confirm + delete + refresh
```tsx
{/* Only show for draft, only show for creator */}
{r.status === 'draft' && currentUser.uuid && r.creator_uuid === currentUser.uuid && (
  <button
    onClick={async () => {
      if (!confirm(`确定删除？此操作不可恢复。`)) return
      try {
        await api.deleteReview(r.review_uuid, { operator_uuid: currentUser.uuid })
        loadList(projectUuid)
      } catch (e: any) { alert('删除失败: ' + e.message) }
    }}
    style={{ color: '#ff4d4f', borderColor: '#ff4d4f' }}
  >🗑 删除</button>
)}
```

### Key points
1. **Delete children first, parent last** — parent may be used as reference in filters
2. **Use `Promise.all` for queries** — all child entity queries are independent
3. **Sequential deletes are fine** — individual `delete()` calls are fast and don't need batching
4. **Guard by status** — only allow deletion when entity is in draft/pending state
5. **Guard by creator** — compare `operator_uuid` with stored `creator_uuid`
6. **Audit trail** — audit log entries get deleted too (nature of child cleanup), so no post-delete audit is needed

## Do NOT Validate with Post-Write qAll + 500

```ts
// ❌ DANGEROUS: post-write qAll may not see the writes in the same invocation,
// ❌ and returning 500 may cause the platform to ROLLBACK all the writes.
const saved = await qAll(rvReviewer, (v) => v.review_uuid === rid)
if (saved.length !== ordered.length) {
  return { body: { error: '...' }, statusCode: 500 }  // ← Writes rolled back!
}
```

Instead: trust `await set()` not throwing = success. Validate from a SEPARATE request (frontend re-fetch after delay).

## ⛔ Entity Attribute Deletion Is FORBIDDEN on Upgrade

**When you remove an entity attribute from `plugin.yaml`, ONES treats it as a deletion attempt during upgrade. Entity attribute deletion is FORBIDDEN and throws `EntityAttrDeletedForbidden`.**

This is a silent schema mismatch — the upgrade will fail with no useful error message except the entity and attribute name.

### Root Cause

ONES compares the old plugin schema (installed version) with the new schema (upgrading version). If an attribute existed in the old schema but is missing in the new one, ONES tries to `DELETE` the column. Entity attributes are immutable once created — deletion is permanently blocked.

### Symptoms

```
EntityAttrDeletedForbidden: entity name: dcp_resolution attr: resolution_result is forbidden to be deleted
```

This happens even for attributes that are:
- No longer used in frontend code
- Replaced by a newer field
- "cleaned up" as part of a refactor

### Prevention

1. **Never remove entity attributes from `plugin.yaml`** — even if the field is "unused"
2. When replacing a field, keep the old one AND add the new one
3. Before each release, diff `plugin.yaml` entity schemas against the last deployed version
4. All "deprecated" fields must stay in the schema forever

### Recovery

If this error hits during an upgrade attempt:
1. Add the missing attribute back to `plugin.yaml` (same name, type, length as original)
2. Bump version
3. Rebuild and try upgrade again

The ONES platform does NOT support attribute deletion — there is no workaround.

## Resetting Entity Fields (Clear Uploaded Files)

### Pattern

When an entity has file fields (`file_name`, `file_data`, `file_size`) that were populated during draft editing, provide a **dedicated clear/reset endpoint** so users can undo mistaken uploads before finalization.

### Backend: Reset fields to empty defaults

```ts
export async function removeMaterialFile(req: any): Promise<PluginResponse> {
  const rid = getParam(req, 'review_uuid')
  const b = (req.body || {}) as any
  const { template_id } = b
  if (!rid || !template_id) {
    return { body: { error: '缺少必要字段' }, statusCode: 400 }
  }
  const rv = await review.get(rid)
  if (!rv) return { body: { error: '评审单不存在' }, statusCode: 404 }
  // ★ Only allow clear during editable state (draft)
  if (rv.status !== 'draft') {
    return { body: { error: '仅草稿状态可清除文件' }, statusCode: 403 }
  }
  const key = `${rid}_mat_${template_id}`
  const ex = (await matItem.get(key)) as any
  if (!ex) return { body: { error: '材料项不存在' }, statusCode: 404 }
  // Overwrite with empty defaults
  await matItem.set(key, {
    review_uuid: rid, template_id,
    submit_status: 'draft',
    notes: ex.notes ?? '',
    updated_by: b.updated_by || '', updated_at: Date.now(),
    file_name: '', file_data: '', file_size: 0,
    uploaded_at: 0,
  })
  return { body: { ok: true } }
}
```

### Plugin.yaml: Route it as a POST

```yaml
- type: external
  methods:
    - POST
  url: /team/:teamUUID/dcp/review/:review_uuid/material-remove
  function: removeMaterialFile
```

### Frontend: Clear button in editable UI (confirm → call → refresh)

```tsx
{hasFile && (
  <button
    style={{ color: '#ff4d4f', borderColor: '#ff4d4f' }}
    onClick={async () => {
      if (!confirm(`确定清除 ${m.file_name}？`)) return
      try {
        await api.removeMaterialFile(data.review.review_uuid, { template_id: m.template_id })
        onRefresh()
      } catch (e: any) { alert('清除失败: ' + e.message) }
    }}
  >🗑 清除</button>
)}
```

### Key Points

1. **Guard by status** — backend only allows clear when entity is in editable state (e.g., `draft`)
2. **Reset all file fields** — `file_name: ''`, `file_data: ''`, `file_size: 0`, `uploaded_at: 0`
3. **Confirm before action** — frontend uses `confirm()` to prevent accidental clears
4. **Hide after finalization** — frontend UI only shows clear button when `editable` (status === 'draft')
5. **Audit trail** — write an audit log entry so the clear action is traceable

## getMany() Cursor Pagination (v3.14.0+)

**ONES v3.14.0** hard-caps `getMany({ limit: N })` at **10 records per page**, ignoring the `limit` parameter. Must paginate with `.cursor()` chained method. Full details: `references/getmany-cursor-pagination.md`.

### Quick Reference

```ts
// ❌ limit ignored → only 10 records
await e.query().getMany({ limit: 200 })

// ❌ cursor as option causes 500
await e.query().getMany({ cursor: "token" })

// ✅ Correct — query builder chain
const q = e.query().limit(200)
if (cursor) q.cursor(cursor)
await q.getMany()
```

### getMany() Default Limit (legacy)

Pre-v3.14: `entity.query().getMany()` **defaults to a small limit (~2 records)**. Always pass explicit `limit`:

```ts
// ❌ Don't do this — only returns ~2 records
const all = await e.query().getMany()

// ✅ Always pass limit
const all = await e.query().getMany({ limit: 200 })
```

This affects ALL entity listing: reviewers, materials, indicators, linked issues, etc. The fix is a one-line change to the shared `qAll` utility.

## Entity Key Restrictions

- Keys must be **pure ASCII** — Chinese/non-ASCII characters cause writes to silently fail
- Example: `${rid}_rvr_研发VP` ✗, `${rid}_rvr_0` ✓
- Use numeric indices or ASCII-safe role slugs

## Logger API

- `Logger.warn` does **not exist** in `@ones-op/node-logger`
- Use `Logger.info` or `Logger.error` instead
- Build will fail with TS2339 if `Logger.warn` is used
