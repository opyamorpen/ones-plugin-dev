# ONES Plugin Permission Check — Ones-Plugin-Id Header

## Critical Header: `Ones-Plugin-Id: built_in_apis`

When calling ONES internal plugin APIs from **frontend** code (browser `fetch`), the endpoint
`POST /project/api/project/plugin/permissionrule/batch_check` **requires** the request header:

```
Ones-Plugin-Id: built_in_apis
```

Without this header, the endpoint returns **404 Not Found** — the ONES platform does not route
the request to the internal plugin API handler.

### Correct frontend permission check

```typescript
export async function checkPermission(permField: string): Promise<boolean> {
  const res = await fetch(
    `/project/api/project/plugin/permissionrule/batch_check`,
    {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'Ones-Plugin-Id': 'built_in_apis',  // ← CRITICAL
      },
      body: JSON.stringify({
        permission_rules: [{
          organization_uuid: ou,
          team_uuid: tu,
          instance_id: iid,
          permission_field: permField,
          context: {},
        }],
      }),
    }
  )
  if (!res.ok) return false
  const j = await res.json()
  return j?.data?.[0]?.is_permission === true
}
```

### All ONES internal APIs requiring this header

The following endpoints need `Ones-Plugin-Id: built_in_apis` when called from plugin frontend:

| Endpoint | Purpose |
|---|---|
| `POST /plugin/permissionrule/batch_check` | Batch permission check |
| `POST /team/:tu/plugin/list` | List installed plugins |
| `POST /team/:tu/plugin/permissioninfo/list` | List permission rules |

### HAR debugging pattern

When debugging permission issues from HAR files:

1. **Find ONES system calls** to the same endpoint — ONES's own UI makes the same API calls
2. **Compare headers**: system calls always have `Ones-Plugin-Id: built_in_apis` — your plugin calls must too
3. **Compare body**: ensure `organization_uuid`, `team_uuid`, `instance_id` match between your call and ONES system calls
4. **Don't chase single-difference hypotheses**: if both header and body differ between working/failing calls, focus on the header first — it's usually the root cause

### Obtaining instance_id

`plugin/list` endpoints (org-level or team-level) do NOT return `mode: org` + `ProjectCustomComponent` plugins.
The instance_id can be hardcoded as a known mapping:

```typescript
const KNOWN_INSTANCES: Record<string, string> = {
  '709xehle': 'gieJW9p2',
}
```

The instance_id is stable per installation and only changes if the plugin is reinstalled.
