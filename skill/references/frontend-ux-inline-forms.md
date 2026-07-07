# Frontend UX: Inline Forms vs Browser Dialogs

## Principle

For plugin-internal interactions in ONES, **never use browser native dialogs** (`prompt()`, `alert()`, `confirm()`). These are poor UX inside iframe-sandboxed plugins. Always use inline React-based forms/components.

## Common Replacement Patterns

### prompt() → Inline Form

```tsx
// ❌ Browser popup — missing condition_notes, missing publisher_uuid
async function handleGenerateResolution() {
  const result = prompt('请输入决议结果：', '通过')
  if (!result) return
  await api.publishResolution(rid, { final_conclusion: result, condition_notes: '' })
}

// ✅ Inline form with toggle state — all params included
const [showForm, setShowForm] = useState(false)
const [form, setForm] = useState({ final_conclusion: 'pass', condition_notes: '' })
const [currentUser, setCurrentUser] = useState({ uuid: '', name: '' })

useEffect(() => {
  fetch('/project/api/project/users/me', { credentials: 'include' })
    .then(r => r.ok ? r.json() : null)
    .then(me => { if (me) setCurrentUser({ uuid: me.uuid, name: me.name }) })
    .catch(() => {})
}, [])

async function handleSubmit() {
  await api.publishResolution(rid, {
    final_conclusion: form.final_conclusion,
    condition_notes: form.condition_notes,
    publisher_uuid: currentUser.uuid || '',   // ← CRITICAL: don't forget!
    publisher_name: currentUser.name || '',
  })
  setShowForm(false)
  onRefresh()
}

return (
  <>
    <button onClick={() => setShowForm(!showForm)}>
      {showForm ? '✕ 取消' : '📄 生成决议'}
    </button>
    {showForm && (
      <div style={{ ...card, background: '#fff7e6', borderLeft: '4px solid #faad14' }}>
        <h4>📄 发布决议</h4>
        {/* Voting indicator */}
        {/* Conclusion dropdown */}
        {/* Condition notes textarea */}
        {/* Review opinions table */}
        <button onClick={handleSubmit}>📢 发布决议</button>
        <button onClick={() => setShowForm(false)}>取消</button>
      </div>
    )}
  </>
)
```

**⚠️ Pitfall**: When migrating from `prompt()` to inline form, verify ALL required API parameters are still sent. The `prompt()` version may have been missing optional fields like `publisher_uuid` that a newer backend now requires. Missing `publisher_uuid` → backend `!puuid` is true → 403 even when the user IS Chair.

### alert() → Inline Error Banner

```tsx
// ❌ Browser popup blocks interaction
alert('保存失败: ' + e.message)

// ✅ Inline error state
const [msg, setMsg] = useState('')
// ...
{msg && <div style={{ background: '#fff2f0', color: '#cf1322', padding: 8 }}>
  {msg}
</div>}
```

## Form Pattern Template

The inline form should always include:
1. **State toggle** — `showForm` boolean, toggle button text changes
2. **Form state** — controlled inputs with `useState`
3. **Loading state** — `submitting` boolean disables buttons
4. **Error display** — inline message banner, not alert
5. **Cancel** — resets state and closes form
6. **Auto-close on success** — `setShowForm(false)` + `onRefresh()`
