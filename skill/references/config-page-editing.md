# Config Page Editing Mode Toggle

Plugin config pages often show all fields as editable by default. A better UX is:
1. Default: read-only view + "⚙️ 配置" button
2. Click "⚙️ 配置" → fields become editable, save bar appears
3. Save → auto-exit edit mode. Cancel → reload and exit.

## Pattern

```tsx
const [editing, setEditing] = useState(false)

// In render:
// - Pass `editing` prop to all child components
// - Child inputs: `disabled={!editing}`
// - Add/Delete buttons: `{editing && <button>+ 添加</button>}`
// - PhaseSelector: `disabled={!editing}` → gray out, hide dropdown
// - Save bar: `{editing && <SaveBar />}`
// - After save: `setEditing(false)`

// Nav area: add toggle button in content area (NOT in side nav)
{!editing && (
  <div style={{ marginBottom: 16, display: 'flex', justifyContent: 'flex-end' }}>
    <button onClick={() => { setEditing(true); setMessage('') }}>⚙️ 配置</button>
  </div>
)}
```

## Pitfall: Do NOT Break Layout

Do NOT change the layout structure (e.g., side nav `S.nav`). The "⚙️ 配置" button should be placed in the content area, not in the nav sidebar which has fixed width/flex rules. Overriding `S.nav` with `display: flex` will completely break the page grid (nav is a 160px vertical sidebar).

## Child Component Signatures

```tsx
// Before (no editing mode)
const PhaseTemplates: React.FC<{ phases: any[]; onChange: (v: any[]) => void }>

// After (with editing mode)
const PhaseTemplates: React.FC<{ phases: any[]; onChange: (v: any[]) => void; editing: boolean }>
```

Each child component must add `disabled={!editing}` to all inputs, selects, checkboxes, and textareas. Add/delete buttons should be conditionally rendered with `{editing && <button>...</button>}`.

## PhaseSelector Disabled State

```tsx
const PhaseSelector: React.FC<{ selected: string[]; onChange: (v: string[]) => void; disabled?: boolean }>
```

When disabled: gray background (`#f5f5f5`), cursor `default`, dropdown hidden, click handlers blocked, `useEffect` cleanup respects `disabled`.
