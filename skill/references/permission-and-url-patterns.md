# ONES Plugin Permission Check & Work Item URL Patterns

## Permission Check: `batch_check` Requires `Ones-Plugin-Id` Header

### The Finding (2026-06-17, v1.11.2→v1.11.6, 4 iterations)

The `POST /project/api/project/plugin/permissionrule/batch_check` endpoint returns **404** when called from plugin frontend code unless the request includes:

```http
Ones-Plugin-Id: built_in_apis
```

ONES system calls (sidebar menu permission checks) ALWAYS include this header → 200.
Plugin frontend `checkPermission()` calls WITHOUT it → 404.

### HAR Evidence

| Caller | Headers | Status |
|---|---|---|
| ONES system (sidebar) | `Ones-Plugin-Id: built_in_apis` | 200 ✅ |
| Plugin `checkPermission()` | (missing) | 404 ❌ |

### Correct Implementation

```ts
export async function checkPermission(permField: string): Promise<boolean> {
  if (!permField) return true
  const tu = getTeamUUID()
  const ou = getOrgUUID()
  if (!tu) return false
  try {
    const iid = await fetchRealInstanceId()
    const res = await fetch(
      `/project/api/project/plugin/permissionrule/batch_check`,
      {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'Ones-Plugin-Id': 'built_in_apis',  // ← REQUIRED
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
    if (!res.ok) {
      console.warn(`[DCP] Permission check failed: ${res.status}`)
      return false
    }
    const j = await res.json()
    return j?.data?.[0]?.is_permission === true
  } catch (err) {
    console.warn(`[DCP] Permission check error:`, err)
    return false
  }
}
```

### Pitfall: Confounding Variables

When debugging HAR entries, both conditions can appear simultaneously:
- `Ones-Plugin-Id` header missing
- `organization_uuid` being empty

Don't chase `organization_uuid` first — the 404 is caused by the missing header. ONES system calls always have both, making it easy to misattribute the failure.

---

## Instance ID for `mode: org` Plugins

### Problem

`POST /project/api/project/plugin/list` (org-level) and `POST /project/api/project/team/{tu}/plugin/list` (team-level) do NOT return `mode: org` plugins that use `ProjectCustomComponent` ability.

### Solution

Hardcode the known `app_id → instance_id` mapping:

```ts
const KNOWN_INSTANCES: Record<string, string> = {
  '709xehle': 'gieJW9p2',
}
```

The instance_id is stable as long as the plugin isn't reinstalled. If reinstalled, update this mapping.

---

## Organization UUID Extraction in ONES Sandbox

### Problem

All dynamic extraction methods fail in the ONES plugin iframe sandbox:
1. `__ONES_MF_ENV__.organizationUUID` — not populated
2. `window.parent.location.hash` — may not contain plugin path pattern
3. `document.scripts[i].src` — may be empty/different in sandbox
4. `window.location.href` / `pathname` — iframe location differs from plugin path

### Solution

Hardcode the org UUID as fallback. This value is stable for the installation:

```ts
function getOrgUUID(): string {
  // ... try all dynamic methods ...
  // Hardcoded fallback
  return 'MVUtevnf'
}
```

The org UUID is the organization's permanent identifier within the ONES instance.

---

## ONES Work Item URL Format

### Correct Format

```text
/project/#/team/{teamUUID}/project/{projectKey}/component/{componentUUID}/view/{viewUUID}/issue/{displayId}
```

Example:
```
/project/#/team/7xrUyuCf/project/LIXM/component/2c9b97xd/view/73tyditL/issue/LIXM-4228
```

### Key Rules

1. **Last segment MUST use `issue_number`** (display ID like `LIXM-4228`), NOT internal `issue_uuid`
2. **`projectKey` is the short identifier** (e.g., `LIXM`), not the project UUID
3. **`componentUUID` and `viewUUID`** come from the parent page hash
4. **Never use `/task/detail/{uuid}`** — this route is obsolete and won't resolve

### Extracting Component/View from Parent Hash

```ts
// From parent hash: #/team/{t}/project/{key}/component/{comp}/view/{view}
try {
  const hash = window.parent.location.hash
  const ck = hash.match(/\/project\/([A-Za-z0-9]+)/)   // projectKey
  const cm = hash.match(/\/component\/([A-Za-z0-9]+)/) // componentUuid
  const vm = hash.match(/\/view\/([A-Za-z0-9]+)/)      // viewUuid
} catch {}
```

### URL Generation

```ts
function taskUrl(issue: any) {
  const num = issue.issue_number || issue.issue_uuid
  if (componentUuid && viewUuid) {
    return `/project/#/team/${teamUUID}/project/${projectKey}/component/${componentUuid}/view/${viewUuid}/issue/${num}`
  }
  return `/project/#/team/${teamUUID}/project/${projectKey}/issue/${num}`
}
```

---

## Project Metadata Resolution (Backend)

### Use Case

Team review overview needs project display names, not UUIDs or identifiers.

### Backend Pattern

```ts
async function resolveProjectMeta(teamUUID: string, projectKey: string) {
  // Step 1: exchange API → real UUID + identifier
  const exchRes = await OPFetch(
    `/project/api/ones-project/team/${teamUUID}/projects/exchange/${projectKey}`,
    { teamUUID }
  )
  const data = exchRes?.data || exchRes
  const realUUID = data?.project_uuid || projectKey

  // Step 2: stamps API → project name
  const stampRes = await OPFetch(
    `/project/api/project/team/${teamUUID}/project/${realUUID}/stamps/data?t=project`,
    {
      method: 'POST',
      teamUUID,
      headers: { 'Content-Type': 'application/json' },
      data: { project: 0 },
    }
  )
  const stampData = stampRes?.data || stampRes
  const project = stampData?.project?.projects?.[0] || {}

  return {
    project_identifier: project.identifier || data?.identifier || projectKey,
    project_real_uuid: project.uuid || realUUID,
    project_name: project.name || project.identifier || projectKey,
  }
}
```

### Batch Usage in `listTeamReviews`

```ts
const projectKeys = [...new Set(rvs.map(r => r.project_uuid).filter(Boolean))]
const projectMetaMap = {}
await Promise.all(projectKeys.map(async key => {
  projectMetaMap[key] = await resolveProjectMeta(teamUUID, key)
}))

// Merge into response
return {
  ...r,
  project_name: projectMetaMap[r.project_uuid]?.project_name || r.project_uuid,
  project_identifier: projectMetaMap[r.project_uuid]?.project_identifier || r.project_uuid,
  project_real_uuid: projectMetaMap[r.project_uuid]?.project_real_uuid || '',
}
```

Frontend groups by `project_real_uuid`, displays `project_name`, sorts by `project_name.localeCompare()`.
