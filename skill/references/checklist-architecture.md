# Checklist Architecture for ONES Plugins

When implementing a checklist/check-item system that needs per-review-instance state but cannot create many individual entities (>2 per handler), use the JSON snapshot pattern.

## Data Model

### Template Entity (config-time)
```yaml
- name: dcp_checklist_item
  attributes:
    phase_code:    # Which DCP phase (DCP1/DCP2/DCP3/DCP4)
      type: text
      length: 16
    role_name:     # Which reviewer role owns this item
      type: text
      length: 64
    item_text:     # The check item description
      type: text
      length: 256
    sort_order:
      type: integer
      length: 4
```

### Snapshot Field (runtime, on parent review entity)
```yaml
# Add to dcp_review entity:
checklist_json:
  type: text
  length: 32768
  default: '[]'
```

Snapshot JSON structure per item:
```json
{
  "template_id": "chk_0",
  "role_name": "研发VP",
  "item_text": "代码质量检查完成",
  "sort_order": 0,
  "status": "unchecked",    // unchecked | pass | fail
  "checked_by": "",
  "checked_at": 0
}
```

## Backend Endpoints

### Initialize in startReview
```ts
// Copy matching phase templates into snapshot (1 set() call)
const phaseItems = await qAll(checkItem, (v) => v.phase_code === rv.phase_code)
const initList = phaseItems.map(item => ({
  template_id: item._key,
  role_name: item.role_name,
  item_text: item.item_text,
  sort_order: item.sort_order,
  status: 'unchecked',
  checked_by: '',
  checked_at: 0,
}))
await review.set(rid, { ...rv, status: 'reviewing', checklist_json: JSON.stringify(initList) })
```

### Toggle Check (checkChecklist endpoint)
```ts
export async function checkChecklist(req: any): Promise<PluginResponse> {
  const { template_id, status, reviewer_uuid } = req.body
  // Validate: status in ['unchecked','pass','fail'], review exists, reviewing state
  // Permission: reviewer must own this role, Chair cannot toggle
  const cl = jsonArr(rv.checklist_json || '[]')
  const idx = cl.findIndex(c => c.template_id === template_id)
  const item = cl[idx]

  // Chair cannot operate
  if (myReviewer.role_name === 'Chair')
    return { body: { error: 'Chair 不可操作 checklist' }, statusCode: 403 }
  // Must be assigned to this role
  if (myReviewer.role_name !== item.role_name)
    return { body: { error: '该检查项不属于你的角色' }, statusCode: 403 }

  cl[idx] = { ...item, status, checked_by: reviewer_uuid, checked_at: Date.now() }
  await review.set(rid, { ...rv, checklist_json: JSON.stringify(cl) })
  return { body: { ok: true, item: cl[idx] } }
}
```

### Read in getReviewDetail
```ts
// No separate entity query — just parse the snapshot
checklist: jsonArr((rv as any).checklist_json || '[]')
```

## Frontend Components

### Reviewer's Own Checklist (click to toggle)
```tsx
// Three-state cycle: unchecked → pass → fail → unchecked
function nextStatus(current: string): string {
  if (current === 'pass') return 'fail'
  if (current === 'fail') return 'unchecked'
  return 'pass'
}
// Display: ☐ unchecked | ✅ pass | ❌ fail
// POST to /project/api/project/team/{tu}/dcp/review/{rid}/checklist
// Read-only if status !== 'reviewing'
```

### Chair's Aggregated View (collapsible groups)
```tsx
// Group by role_name, show pass/total ratio
// Expand/collapse per role to see individual items
// Read-only — Chair cannot toggle
```

### Config Page
- Tab: "📋 Checklist"
- Structure: Phase selector → Grouped by role → Check items
- Add: role dropdown + text input + Enter key
- Remove: ✕ button per item
- Limit: 20 items per phase

## Key Design Decisions

1. **Why JSON snapshot instead of individual entities?** — ONES limits 2 `set()` per handler. A checklist could have 20 items. JSON snapshot is 1 `set()`.
2. **Why `checklist_json` on parent entity?** — Same pattern as `reviewers_json`. Proven reliable, one read per detail fetch.
3. **Why Chair cannot toggle?** — Chair only reads. Each role checks their own items.
4. **Three-state vs two-state** — `unchecked` is the default initial state, distinct from explicit `fail`.
