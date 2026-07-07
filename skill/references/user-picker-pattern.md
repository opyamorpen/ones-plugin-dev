# UserPicker Component Pattern — ONES User Search

## Overview

Replace manual UUID entry fields with a searchable user picker. The component loads all team members once (cached), then filters client-side on each keystroke — no per-keystroke network calls needed.

## ONES User Search API (Official)

Per ONES Open Platform docs (`/docs/abilities/openapi/api/01-get-team-user-search-list`):

```
GET /openapi/v2/account/users/search?teamID={team_uuid}&keyword={q}&limit=20
```

Query parameters:
- `teamID` (REQUIRED): 团队 ID
- `keyword`: 用户名 / 邮箱 / 工号
- `limit`: ≤ 100, default 50
- `cursor`: pagination cursor

Response (wrapped in `{data: [...]}`):
```json
[{"uuid": "7Xe7e2dc", "name": "测试账号-68801", "email": "xibobey370@gopicta.com", "avatar": ""}]
```

**⚠️ This is an OAuth 2.0 endpoint** (requires `Authorization: Bearer <TOKEN>` per spec). **Verified on demo688.ones.pro (v7.10.0): returns 401 `{\"errorCode\":\"Unauthorized\",\"errorMsg\":\"Access token is invalid\"}` when called with `credentials: 'include'` (session cookie) from plugin iframe.** Do NOT use this endpoint from plugin frontend code — the Bearer token is not available.

**✅ Verified working endpoint**: `/project/api/project/team/{team_uuid}/members?limit=200` — ONES internal API, works with session cookies. Returns `{\"members\": [...]}` (NOT `{\"data\": [...]}`). Parse as `json.members || json.data` to handle both formats.

## Recommended Architecture: Load-Once, Filter-Client-Side

Instead of calling the search API on every keystroke, load all team members once and cache them. Subsequent searches filter in JavaScript:

```typescript
let _memberCache: { uuid: string; name: string; email: string; avatar: string }[] | null = null

async function fetchTeamMembers(tu: string) {
  // ✅ Primary: ONES 内部 members API（session cookie 验证可行）
  try {
    const res = await fetch(`/project/api/project/team/${tu}/members?limit=200`, { credentials: 'include' })
    if (res.ok) {
      const json = await res.json()
      // ⚠️ 关键：返回格式是 { members: [...] }，不是 { data: [...] }
      const list = json.members || json.data || json || []
      return (Array.isArray(list) ? list : []).map(u => ({
        uuid: u.uuid || '', name: u.name || u.email || u.uuid || '',
        email: u.email || '', avatar: u.avatar || '',
      }))
    }
  } catch {}

  return []
}

export async function searchUsers(keyword: string) {
  const tu = getTeamUUID()
  if (!tu) throw new Error('No team UUID')
  if (!_memberCache) _memberCache = await fetchTeamMembers(tu)
  if (!keyword?.trim()) return _memberCache.slice(0, 20)
  const kw = keyword.trim().toLowerCase()
  return _memberCache.filter(u =>
    u.name.toLowerCase().includes(kw) || u.email.toLowerCase().includes(kw)
  ).slice(0, 20)
}
```

**Benefits over per-keystroke search:**
- Instant filtering (no network latency)
- Works even if the search API doesn't exist on this ONES version
- No rate limiting concerns
- Shows initial results (first 20 members) when input receives focus with empty keyword

## UserPicker Component

```tsx
const UserPicker: React.FC<{
  value: string          // current UUID (empty if none selected)
  onChange: (user: { uuid: string; name: string }) => void
  placeholder?: string
}> = ({ value, onChange, placeholder = '搜索用户姓名或邮箱…' }) => {
  const [keyword, setKeyword] = useState('')
  const [results, setResults] = useState<{ uuid: string; name: string; email: string }[]>([])
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [selectedName, setSelectedName] = useState('')
  const timerRef = React.useRef<any>(null)

  function doSearch(kw: string) {
    if (kw.trim().length < 1) { setResults([]); setOpen(false); return }
    setLoading(true)
    searchUsers(kw.trim()).then(users => {
      setResults(users)
      setOpen(users.length > 0)
      setLoading(false)
    }).catch(() => { setResults([]); setOpen(false); setLoading(false) })
  }

  function handleInput(v: string) {
    if (!value) setKeyword(v)
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => doSearch(v), 300)
  }

  function handleSelect(u: { uuid: string; name: string; email: string }) {
    onChange({ uuid: u.uuid, name: u.name })
    setSelectedName(u.name)
    setKeyword(''); setResults([]); setOpen(false)
  }

  function handleClear() {
    onChange({ uuid: '', name: '' })
    setSelectedName(''); setKeyword(''); setResults([]); setOpen(false)
  }

  if (selectedName && value) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <span style={{ fontSize: 13, fontWeight: 500, background: '#e6f4ff', padding: '2px 10px', borderRadius: 4 }}>
          👤 {selectedName}
        </span>
        <button onClick={handleClear}
          style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: '#ff4d4f', fontSize: 16, padding: 0 }}
          title="清除">×</button>
      </div>
    )
  }

  return (
    <div style={{ position: 'relative' }}>
      <input style={inputStyle} value={keyword}
        onChange={e => handleInput(e.target.value)}
        onFocus={() => { if (results.length > 0 && keyword.trim().length > 0) setOpen(true) }}
        onBlur={() => setTimeout(() => setOpen(false), 200)}
        placeholder={placeholder} />
      {loading && <div style={{ position: 'absolute', right: 10, top: 6, fontSize: 12, color: '#999' }}>搜索中…</div>}
      {open && results.length > 0 && (
        <div style={{
          position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 1000,
          maxHeight: 200, overflowY: 'auto', background: '#fff',
          border: '1px solid #d9d9d9', borderRadius: 4, boxShadow: '0 2px 8px rgba(0,0,0,0.1)',
        }}>
          {results.map(u => (
            <div key={u.uuid}
              onMouseDown={e => { e.preventDefault(); handleSelect(u) }}
              style={{
                padding: '6px 10px', cursor: 'pointer', fontSize: 13,
                borderBottom: '1px solid #f0f0f0',
                display: 'flex', justifyContent: 'space-between',
              }}>
              <span>👤 {u.name}</span>
              <span style={{ fontSize: 11, color: '#999' }}>{u.email}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
```

## Displaying Names Instead of UUIDs (Read-Only Resolution)

When showing saved reviewer/user data that only has UUIDs, resolve names from the cached team members:

```typescript
// Cache UUID→name map once
let _nameMapCache: Record<string, string> | null = null

export async function resolveReviewerNames(uuids: string[]): Promise<Record<string, string>> {
  if (!_nameMapCache) {
    const members = await fetchTeamMembers(getTeamUUID())
    _nameMapCache = {}
    for (const m of members) _nameMapCache[m.uuid] = m.name
  }
  const result: Record<string, string> = {}
  for (const uid of uuids) {
    result[uid] = _nameMapCache[uid] || uid  // fallback to UUID if not found
  }
  return result
}
```

Usage in a component with reviewers:

```tsx
const [nameMap, setNameMap] = useState<Record<string, string>>({})

useEffect(() => {
  const uuids = reviewers.map((r: any) => r.reviewer_uuid).filter(Boolean)
  if (uuids.length > 0) resolveReviewerNames(uuids).then(setNameMap)
}, [reviewers])

// Then display: {nameMap[r.reviewer_uuid] || r.reviewer_uuid || '-'}
```

## Key Design Decisions

### `onMouseDown` instead of `onClick`
Prevents input's `onBlur` from firing before the selection, which would close the dropdown.

### Debounce (300ms)
Even though filtering is client-side (instant after cache), debounce prevents excessive React re-renders during rapid typing.

### Two visual states
- **Unselected**: Search input + dropdown
- **Selected**: User name tag + clear button

### Silent failure
If both APIs fail, silently return empty results — don't block the form.

## Form Integration

```tsx
// 1. Single user
const [creatorUuid, setCreatorUuid] = useState('')
<UserPicker value={creatorUuid} onChange={u => setCreatorUuid(u.uuid)} />

// 2. Role-to-user mapping
const [selected, setSelected] = useState<Record<string, string>>({})
<UserPicker value={selected[role] || ''} onChange={u => setSelected({...selected, [role]: u.uuid})} />

// 3. Form field
const [form, setForm] = useState({ reviewer_uuid: '', role_name: '' })
<UserPicker value={form.reviewer_uuid} onChange={u => setForm({...form, reviewer_uuid: u.uuid})} />
```

## Pitfalls

- **Open API v2 requires OAuth Bearer token** — verified 401 on demo688.ones.pro (v7.10.0). Do NOT use.
- **`/project/api/project/team/{tu}/members` is the working endpoint** — uses session cookies
- **Members API returns `{\"members\": [...]}`, NOT `{\"data\": [...]}`** — parse as `json.members || json.data`
- **Don't send `Ones-Plugin-Id` header** — this is a native ONES API, not a plugin endpoint
- **Use `fetch`, not XHR with plugin header** — the plugin header may cause routing issues
- **Selected name may be stale after page refresh** — initialize `selectedName` if pre-populating from saved data
- **The old `/{tu}/users/search` path does NOT exist** — it silently returns nothing
