# Frontend Authorization Pitfalls

## Always Pass User Identity to Backend

When refactoring or creating frontend forms that call backend endpoints with authorization checks, **always include the current user's identity** (`publisher_uuid`, `operator_uuid`, etc.). The backend typically checks `puuid = publisher_uuid || b.operator_uuid || ''` and rejects with 403 if empty.

### Real Case: prompt() → inline form refactor

v1.7.61 changed `prompt()` to an inline form for resolution publishing. The new form forgot to pass `publisher_uuid`:

```ts
// ❌ After refactor — backend received puuid='' → 403
await api.publishResolution(rid, {
  final_conclusion: fc,
  condition_notes: notes,
})
// Response: {"data":{"error":"只有 Chair 角色可以发布决议"}}
// Even though the user IS the Chair — uuid just wasn't sent
```

```ts
// ✅ Fix — include user identity
await api.publishResolution(rid, {
  final_conclusion: fc,
  condition_notes: notes,
  publisher_uuid: currentUser.uuid || '',
  publisher_name: currentUser.name || '',
})
```

### Getting currentUser in ONES Plugin Context

```ts
const [currentUser, setCurrentUser] = useState({ uuid: '', name: '' })

useEffect(() => {
  fetch('/project/api/project/users/me', { credentials: 'include' })
    .then(r => r.ok ? r.json() : null)
    .then(me => { if (me) setCurrentUser({ uuid: me.uuid || '', name: me.name || '' }) })
    .catch(() => {})
}, [])
```

### Checking Role (e.g., isChair)

```ts
const isChair = (data.reviewers || []).some(
  (r: any) => r.reviewer_uuid === currentUser.uuid && r.role_name === 'Chair'
)
```

### Checklist When Refactoring Forms

- [ ] Does the backend check `publisher_uuid` or `operator_uuid`?
- [ ] Is `currentUser` available in the component?
- [ ] If not, add fetch `/project/api/project/users/me`
- [ ] Pass `publisher_uuid` and `publisher_name` in the API call body
- [ ] Test with the actual Chair user — don't rely on "botht roles see the button"

## Config Page Styling Pitfalls

### DO NOT override S.nav layout

The DCP config page (`dcp-config-page`) uses a flex row container with a 160px vertical sidebar (`S.nav`). **Never add `display: flex` or other layout overrides to `S.nav`** — it destroys the entire page grid.

```tsx
// ❌ BROKEN — turns 160px vertical sidebar into horizontal flex row
<div style={{ ...S.nav, display: 'flex', justifyContent: 'space-between' }}>

// ✅ Correct — keep nav as sidebar, place action buttons in S.content
<div style={S.nav}>
  {NAV.map(item => (...))}
</div>
<div style={S.content}>
  <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 16 }}>
    <button>⚙️ 配置</button>
  </div>
  {/* ... config forms ... */}
</div>
```

Layout structure:
```
S.container (display: flex; height: 100%)
├── S.nav    (width: 160; borderRight; flexShrink: 0) ← vertical sidebar
├── S.content (flex: 1; padding; overflow: auto)     ← main scrollable area
└── S.saveBar (position: fixed; bottom: 0; left: 160) ← conditionally shown
```

## Tab State Persistence During Refresh

**Problem**: When `onRefresh` calls `loadDetail` which sets `loading=true`, the React component unmounts (conditional render skips it for the loading spinner). On remount, all `useState` reset to initial values — `activeTab` always goes back to `'materials'` even after saving reviewers.

**Root cause**:
```tsx
const App = () => {
  const [loading, setLoading] = useState(true)

  async function loadDetail(rid: string) {
    setLoading(true)  // ← un-mounts ReviewDetail
    try { const data = await api.getReviewDetail(rid); setDetail(data) }
    finally { setLoading(false) }
  }

  // Render: loading=true → <div>加载中…</div> → ReviewDetail unmounted!
  if (loading) return <div>加载中…</div>
  if (view === 'detail' && detail) {
    return <ReviewDetail onRefresh={() => loadDetail(rid)} ... />
  }
}
```

**Fix**: Separate `refreshDetail` that skips `setLoading(true)`:
```tsx
async function refreshDetail(rid: string) {
  // ★ Don't set loading=true — keeps ReviewDetail mounted, preserves state
  try { const data = await api.getReviewDetail(rid); setDetail(data) }
  catch (e: any) { setMsg(`刷新失败: ${e.message}`) }
}

// Use refreshDetail for in-place refreshes
return <ReviewDetail onRefresh={() => refreshDetail(rid)} ... />
```

**When to apply**: Any time a parent component conditionally renders a child based on `loading` state, and the child needs to refresh data without losing its own internal state (activeTab, form inputs, expanded sections, etc.).

## Entity-Backed Dynamic Lists (Add/Delete Pattern)

When replacing hardcoded arrays (`const PHASES = ['DCP1','DCP2','DCP3','DCP4']`) with entity-backed dynamic lists:

1. **Backend**: Entity already exists (`dcp_phase_template`), `getPluginConfig`/`savePluginConfig` already loads/saves via `qAll`/`replace`.
2. **Config page**: Convert tab-based selector to a list with +add/🗑delete, each item is a card with editable fields.
3. **Frontend consumers**: Load phases from config (`api.getPluginConfig().then(c => setPhases(c.phases))`), bind `<select>` to `phase_code` key, display `phase_name` label.

### Config page component pattern
```tsx
const PhaseTemplates: React.FC<{ phases: any[]; onChange: (v: any[]) => void; editing: boolean }> = ({ phases, onChange, editing }) => {
  function add() {
    const nextCode = `DCP${phases.length + 1}`
    onChange([...phases, { phase_code: nextCode, phase_name: '', ...defaults, sort_order: phases.length }])
  }
  function remove(idx: number) { onChange(phases.filter((_, i) => i !== idx)) }
  function update(idx: number, key: string, value: any) {
    const items = [...phases]; items[idx] = { ...items[idx], [key]: value }; onChange(items)
  }

  return (
    <div>
      <div style={S.sectionTitle}>
        <span>阶段配置（{phases.length}个）</span>
        {editing && <button onClick={add}>+ 添加</button>}
      </div>
      {phases.map((p, i) => (
        <div key={i} style={{ ...S.card, marginBottom: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>阶段 {i + 1}</span>
            {editing && <button onClick={() => remove(i)}>🗑 删除</button>}
          </div>
          <input value={p.phase_code} onChange={e => update(i, 'phase_code', e.target.value)} disabled={!editing} />
          <input value={p.phase_name} onChange={e => update(i, 'phase_name', e.target.value)} disabled={!editing} />
        </div>
      ))}
    </div>
  )
}
```

### Consumer: show name not code
```tsx
// In select dropdown
{pkases.map((p: any) => (
  <option key={p.phase_code} value={p.phase_code}>{p.phase_name || p.phase_code}</option>
))}

// In list/detail headers
<strong>{rv.phase_name || rv.phase_code}</strong>
```

### Backend: enrich phase_name in list/detail responses
```ts
const allPhases = await qAll(phaseTpl)
const phMap = new Map(allPhases.map((p: any) => [p.phase_code, p.phase_name]))
// In each response item:
phase_name: phMap.get(r.phase_code) || ''
```

Apply to ALL endpoints that return phase-related data: `getReviewDetail`, `listReviewsByProject`, `listTeamReviews`, `listMyReviews`.

### Editing Mode Pattern

For config pages that should be read-only by default with an "edit" toggle:

```tsx
const [editing, setEditing] = useState(false)

// Save exits edit mode
async function handleSave() {
  // ... save logic ...
  setEditing(false)  // auto-exit after save
}

// Pass to children
{nav === 'materials' && <MaterialTemplates items={materials} onChange={setMaterials} editing={editing} />}

// In child component: disable all inputs
<input ... disabled={!editing} />
<select ... disabled={!editing} />
<checkbox ... disabled={!editing} />

// Hide add/remove buttons when not editing
{editing && <button onClick={add}>+ 添加</button>}
{editing && <button onClick={remove}>✕</button>}

// Save bar only shown when editing
{editing && (
  <div style={S.saveBar}>
    <button onClick={handleSave}>💾 保存</button>
    <button onClick={() => { setEditing(false); loadConfig() }}>取消</button>
  </div>
)}
```

## PhaseSelector Click-Outside Pattern

For dropdown multi-select components in config pages:

```tsx
const PhaseSelector: React.FC<{
  selected: string[]
  onChange: (v: string[]) => void
  disabled?: boolean
}> = ({ selected, onChange, disabled }) => {
  const [open, setOpen] = useState(false)
  const ref = React.useRef<HTMLDivElement>(null)

  function toggle(phase: string) {
    if (disabled) return
    if (selected.includes(phase)) onChange(selected.filter(p => p !== phase))
    else onChange([...selected, phase])
  }

  // Click outside to close
  useEffect(() => {
    if (!open || disabled) return
    function handleClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [open, disabled])

  return (
    <div ref={ref} style={{ position: 'relative', minWidth: 120 }}>
      <div onClick={() => { if (!disabled) setOpen(!open) }}
        style={{ cursor: disabled ? 'default' : 'pointer', background: disabled ? '#f5f5f5' : '#fff' }}>
        {selected.length > 0 ? selected.join(', ') : <span>选择阶段</span>}
      </div>
      {open && !disabled && (
        <div style={{ position: 'absolute', top: 32, left: 0, zIndex: 100, ... }}>
          {DCP_NODES.map(n => (
            <label><input type="checkbox" checked={selected.includes(n)} onChange={() => toggle(n)} />{n}</label>
          ))}
        </div>
      )}
    </div>
  )
}
```

Key points:
- Use `mousedown` (not `click`) for outside detection — ensures clicking another trigger closes current popup before opening new one
- Support `disabled` prop for editing mode toggle
- Gray out trigger when disabled (`background: '#f5f5f5'`, `cursor: 'default'`)

## ONES Sandbox URL Construction Pitfalls

### `window.parent.location.origin` is NOT safe

In the ONES plugin sandbox, `window.parent.location.origin` may throw `SecurityError` even in same-origin contexts (the iframe sandbox attribute can block access). **Never use it for constructing links.**

```tsx
// ❌ BROKEN — may throw SecurityError, URL becomes "undefined/project/..."
function taskUrl(issueUuid: string) {
  return `${window.parent.location.origin}/project/#/team/${teamUUID}/project/${projectUuid}/task/detail/${issueUuid}`
}

// ✅ Correct — use relative URLs
function taskUrl(issueUuid: string) {
  return `/project/#/team/${teamUUID}/project/${projectUuid}/task/detail/${issueUuid}`
}
```

Relative URLs resolve against the iframe's base URL (which is same-origin), so they work in `<a href>` tags and `window.open()` calls.

### Task detail URL format

ONES task detail hash route:
```
/project/#/team/{teamUUID}/project/{projectUUID}/task/detail/{taskUUID}
```

The `issueUuid` in the URL refers to the task's internal UUID (not `issue_number`/display ID).

### ONES internal API URL patterns

API endpoints relative to ONES root are accessible from plugin iframes via `fetch()` with `credentials: 'include'`:

| URL | Purpose |
|---|---|
| `/project/api/project/team/{tu}/members?limit=200` | Team member list |
| `/project/api/ones-project/team/{tu}/projects/exchange/{puid}` | Resolve project UUID → name |
| `/project/api/project/users/me` | Current user info |
| `/project/api/project/plugin/permissionrule/batch_check` | Permission check (needs `Ones-Plugin-Id: built_in_apis` header) |

### Project name resolution

To display project names instead of UUIDs in UI:

```ts
async function fetchProjectNames(projectUuids: string[], teamUUID: string) {
  const names: Record<string, string> = {}
  await Promise.all(projectUuids.map(async (pid) => {
    try {
      const res = await fetch(
        `/project/api/ones-project/team/${teamUUID}/projects/exchange/${pid}`,
        { credentials: 'include' }
      )
      if (res.ok) {
        const json = await res.json()
        const name = json?.data?.name || json?.name || ''
        if (name) names[pid] = name
      }
    } catch {}
  }))
  return names
}
```

The exchange API returns project metadata including `name`. Cache results in component state to avoid repeated calls.
