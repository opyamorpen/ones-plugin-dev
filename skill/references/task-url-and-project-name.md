# ONES Work Item / Task URL Construction

## Correct URL Format

ONES work item detail URLs use this hash-based pattern:

```
/project/#/team/{teamUUID}/project/{projectKey}/component/{compUUID}/view/{viewUUID}/issue/{displayId}
```

Example:
```
https://demo688.ones.pro/project/#/team/7xrUyuCf/project/LIXM/component/2c9b97xd/view/73tyditL/issue/LIXM-4228
```

### Key: `issue_number` NOT `issue_uuid`

The URL uses the **display ID** (`issue_number`, e.g., `LIXM-4228`), NOT the internal UUID (`issue_uuid`).

```tsx
// ❌ Wrong — uses internal UUID
<a href={taskUrl(iss.issue_uuid)}>...

// ✅ Correct — uses display ID, falls back to UUID
<a href={taskUrl(iss.issue_number || iss.issue_uuid)}>...
```

### Key: `projectKey` NOT `project_uuid`

The URL requires the **short project identifier** (e.g., `LIXM`), not the long UUID (e.g., `RXbUNSu86bTEQQtA`). The stored `project_uuid` in reviews may be the short key.

### Extracting component/view UUIDs

When running inside a ProjectCustomComponent in the ONES project tab, extract `componentUuid` and `viewUuid` from the parent page's hash:

```typescript
try {
  const hash = window.parent.location.hash
  const ck = hash.match(/\/project\/([A-Za-z0-9]+)/)
  if (ck) setProjectKey(ck[1])
  const cm = hash.match(/\/component\/([A-Za-z0-9]+)/)
  if (cm) setComponentUuid(cm[1])
  const vm = hash.match(/\/view\/([A-Za-z0-9]+)/)
  if (vm) setViewUuid(vm[1])
} catch {}
```

### taskUrl function with fallbacks

```typescript
function taskUrl(issueDisplayId: string) {
  const teamUUID = getTeamUUID()
  const pkey = projectKey || projectUuid
  if (componentUuid && viewUuid) {
    // Full URL inside project component
    return `/project/#/team/${teamUUID}/project/${pkey}/component/${componentUuid}/view/${viewUuid}/issue/${issueDisplayId}`
  }
  // Fallback: workspace context (no component info)
  return `/project/#/team/${teamUUID}/project/${pkey}/issue/${issueDisplayId}`
}
```

### URL format rules

| Segment | Source | Example |
|---|---|---|
| `teamUUID` | `getTeamUUID()` | `7xrUyuCf` |
| `projectKey` | Short project identifier from parent hash or exchange API | `LIXM` |
| `compUUID` | Parent hash `component/{id}` | `2c9b97xd` |
| `viewUUID` | Parent hash `view/{id}` | `73tyditL` |
| `displayId` | `issue_number` field | `LIXM-4228` |

### Pitfalls

1. **Do NOT use `window.parent.location.origin`** — may throw SecurityError in ONES sandbox. Use relative URLs (`/project/#/...`).
2. **Do NOT use `task/detail/{uuid}`** — this is NOT the correct ONES route format.
3. **Do NOT pass `issue_uuid`** — use `issue_number || issue_uuid` as fallback.
4. **Reviewer workspace has no component context** — use the simplified fallback URL format.
5. **Create task URL** is slightly different — append `/issue/create` or use `/tasks/add3`.

## Project Name Fetching

### Recommended: Backend-side resolution (GraphQL `buckets`) + Frontend fallback

Backend `reviews/team` handler should return `project_name`, `project_identifier`, and `project_real_uuid` for every review. **But backend OPFetch may fail silently in sandbox** — when it does, frontend must fall back to browser-side fetch.

**Detection**: if `project_name === project_identifier === project_uuid`, backend resolution failed and frontend should hydrate.

Backend implementation uses a three-step `resolveProjectMeta()`:

```typescript
// Step 1: exchange API → resolve short key to real UUID
const exchRes = await OPFetch(
  `/project/api/ones-project/team/${teamUUID}/projects/exchange/${projectKey}`,
  { teamUUID }
)
const exchData = exchRes?.data || exchRes
const realUUID = exchData?.project_uuid || projectKey
const identifier = exchData?.identifier || projectKey

// Step 2: GraphQL buckets query → get project name (PRIMARY, most reliable)
async function findProjectByGraphQL(teamUUID, realUUID, identifier) {
  const gqlRes = await OPFetch(
    `/project/api/project/team/${teamUUID}/items/graphql?t=dcp_project_meta`,
    {
      method: 'POST',
      teamUUID,
      headers: { 'Content-Type': 'application/json' },
      data: {
        query: `{
          buckets(
            groupBy: { projects: {} },
            pagination: { limit: 100, after: "", preciseCount: true }
          ) {
            projects(
              limit: 10000,
              filterGroup: [
                { visibleInProject_equal: true, isArchive_equal: false }
              ]
            ) { uuid identifier name key }
          }
        }`,
        variables: {},
      },
    }
  )
  const buckets = gqlRes?.data?.data?.buckets ||
                  gqlRes?.data?.buckets ||
                  gqlRes?.buckets || []
  const projects = buckets.flatMap(b => b.projects || [])
  return projects.find(p => p.uuid === realUUID || p.identifier === identifier) || null
}

// Step 3: stamps/data?t=project (FALLBACK only — unreliable)
async function findProjectByStamp(teamUUID, realUUID) {
  const stampRes = await OPFetch(
    `/project/api/project/team/${teamUUID}/project/${realUUID}/stamps/data?t=project`,
    { method: 'POST', teamUUID,
      headers: { 'Content-Type': 'application/json' },
      data: { project: 0 } }
  )
  const stampData = stampRes?.data || stampRes
  return stampData?.project?.projects?.[0] || null
}
```

Then in `listTeamReviews`:

```typescript
const projectMetaMap = {}
await Promise.all(
  projectKeys.map(async (key) => {
    projectMetaMap[key] = await resolveProjectMeta(tuid, key)
  })
)

return {
  ...review,
  project_name: meta.project_name,           // display name
  project_identifier: meta.project_identifier, // short key (e.g., "LIXM")
  project_real_uuid: meta.project_real_uuid,   // long UUID
}
```

### ⚠️ stamps/data?t=project is UNRELIABLE

The stamps endpoint often returns empty project data in the plugin backend context. **Do NOT use it as the primary source for project names.** Use GraphQL `buckets` query instead.

### ⚠️ `team_uuid` extraction may fail silently — prevents ALL project meta resolution

If `getParam(req, 'team_uuid')` returns empty, the entire `resolveProjectMeta()` block is skipped (guarded by `if (tuid && projectKeys.length > 0)`). The result: all reviews get `project_name: projectKey` (the short identifier), and the frontend shows `LIXM` instead of the real project name.

**HAR diagnosis**: No calls to `projects/exchange`, `items/graphql?t=dcp_project_meta`, or `stamps/data?t=project` appear in the HAR → `resolveProjectMeta` was never invoked → `team_uuid` extraction failed.

**Fix**: Use the multi-layer `team_uuid` extraction pattern from `references/getparam-url-routing.md` in the handler, NOT just `getParam()`.

### Frontend: just read the fields

```typescript
// ✅ Simple — backend already resolved everything
const groupKey = review.project_real_uuid || review.project_identifier || 'unknown'
const groupTitle = review.project_name || review.project_identifier || '未知项目'
```

### Exchange API (limited)

`GET /project/api/ones-project/team/{tu}/projects/exchange/{projectKey}` returns `identifier` (project key), NOT the display name:

```json
{"project_uuid": "RXbUNSu86bTEQQtA", "identifier": "LIXM"}
```

### GraphQL (full name)

To get the actual project display name, use ONES GraphQL:

```typescript
const res = await fetch('/project/api/project/items/graphql', {
  method: 'POST',
  credentials: 'include',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    query: `{ project(key: "project-${longUuid}") { name } }`,
    variables: {},
  }),
})
const json = await res.json()
const name = json?.data?.project?.name || ''
```

Note: `key` requires the format `project-{long_uuid}` (e.g., `project-RXbUNSu86bTEQQtA`), NOT the short key. If you only have the short key, use the exchange API first to resolve it to the long UUID.

### Combined approach for team overview

```typescript
async function fetchProjectNames(reviews: any[]) {
  const pids = [...new Set(reviews.map(r => r.project_uuid).filter(Boolean))]
  const names: Record<string, string> = {}
  
  await Promise.all(pids.map(async (pid) => {
    // 1. Try exchange API to get long UUID
    let longUuid = pid
    try {
      const r = await fetch(`/project/api/ones-project/team/${tu}/projects/exchange/${pid}`)
      if (r.ok) {
        const j = await r.json()
        longUuid = j.project_uuid || pid  // use long UUID for GraphQL
      }
    } catch {}
    
    // 2. GraphQL for display name
    try {
      const r = await fetch('/project/api/project/items/graphql', {
        method: 'POST',
        body: JSON.stringify({ query: `{ project(key: "project-${longUuid}") { name } }` }),
        // ...
      })
      if (r.ok) {
        const j = await r.json()
        const name = j?.data?.project?.name
        if (name) { names[pid] = name; return }
      }
    } catch {}
    
    // 3. Fallback to identifier
    names[pid] = pid
  }))
  
  setProjectNames(names)
}
```
