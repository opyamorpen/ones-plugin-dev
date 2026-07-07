# Project UUID Normalization — Full-Chain Pattern

## Problem Class

ONES project pages expose a **short identifier** (e.g. `RFV`) in the URL hash, but entity storage and event payloads use the **real project UUID** (e.g. `FjgzgkEG6WBntbZ9`). If the frontend passes the short identifier to backend queries but events write the real UUID, queries return empty results even though data exists.

## Symptom

- Log/audit list page loads but shows zero records
- HAR shows `GET /op-log/RFV?page=1` returning `{items: [], total: 0}`
- Debug endpoint shows data exists with `project_uuid: "FjgzgkEG6WBntbZ9"`
- Same mismatch affects any plugin that stores data keyed by project UUID

## Three-Layer Fix

### Layer 1: Frontend — Resolve short identifier to real UUID before querying

```ts
// Short identifier → real UUID via ONES exchange API (browser fetch, not OPFetch)
async function resolveRealProjectUUID(teamUUID: string, projectKey: string): Promise<string> {
  if (!projectKey) return ''
  if (projectKey.length >= 16) return projectKey  // already a real UUID
  try {
    const resp = await fetch(
      `/project/api/ones-project/team/${teamUUID}/projects/exchange/${projectKey}`,
      { credentials: 'include' }
    )
    if (!resp.ok) return projectKey
    const json = await resp.json()
    const data = json?.data || json || {}
    return data.project_uuid || data.uuid || data.id || projectKey
  } catch {
    return projectKey  // fallback to short identifier
  }
}

// Multi-path project key extraction, then resolve to real UUID
async function getProjectUUID(): Promise<string> {
  const teamUUID = getTeamUUID()
  let projectKey = ''
  // Path 1: ONES runtime env
  try {
    const env = (window as any).__ONES_MF_ENV__ || (window as any).parent?.__ONES_MF_ENV__
    if (env?.projectUUID) projectKey = env.projectUUID
    else if (env?.project_uuid) projectKey = env.project_uuid
  } catch {}
  // Path 2: parent page query param
  if (!projectKey) {
    try { projectKey = new URLSearchParams(window.parent.location.search).get('projectUUID') || '' } catch {}
  }
  // Path 3: parent page hash /project/{key}
  if (!projectKey) {
    try { const m = window.parent.location.hash.match(/\/project\/([A-Za-z0-9]+)/); if (m) projectKey = m[1] } catch {}
  }
  if (!projectKey) return ''
  return await resolveRealProjectUUID(teamUUID, projectKey)
}
```

The `useEffect` that sets `projectUuid` must be **async** (was sync before — just regex on hash, no exchange call).

### Layer 2: Backend — Query with candidate key set (compatibility)

Backend may have historical data stored with either format. Build a candidate set and use `Set.has()`:

```ts
async function buildProjectKeys(teamUUID: string, rawProject: string): Promise<Set<string>> {
  const keys = new Set<string>()
  if (rawProject) keys.add(rawProject)
  const resolved = await resolveProjectUUID(teamUUID, rawProject)  // OPFetch exchange (may fail)
  if (resolved && resolved !== rawProject) keys.add(resolved)
  return keys
}

// Query: use Set.has() instead of ===
const projectKeys = await buildProjectKeys(teamUUID, rawProject)
const all = await qAll(opLog, (d: any) => projectKeys.has(d.project_uuid))
```

Apply to ALL query endpoints: list, filters, export.

### Layer 3: Backend — Event handler normalization + skip empty

**Unified normalization function** — all event handlers call this, never use `data.projectID` directly:

```ts
async function normalizeProjectUUID(data: any, ctx: any, raw: any): Promise<string> {
  // 1. Multi-path extraction (relations / properties.field006 / eventContext / eventData / raw)
  const extracted = extractProjectUUIDMulti(data, ctx, raw)
  if (extracted) return extracted
  // 2. Issue→project reverse lookup (cache + OPFetch fallback)
  const issueID = data?.issueID || data?.issueUUID || ''
  const teamUUID = ctx?.teamID || ctx?.teamUUID || ''
  if (issueID && teamUUID) {
    const resolved = await resolveProjectFromIssue(teamUUID, issueID)
    if (resolved) return resolved
  }
  // 3. Fallback: data.projectID (may be short identifier, but better than empty)
  return data?.projectID || data?.projectUUID || ''
}
```

**`properties.field006` extraction path** (NEW — not in original multi-path):

```ts
// IssueUpdated properties may carry project association in field006
const f006 = data?.properties?.field006
if (f006) {
  const candidates = [
    f006?.newValue?.entityValue?.uuid,
    f006?.newValue?.entityValue?.id,
    f006?.newValue?.uuid,
    f006?.oldValue?.entityValue?.uuid,
    f006?.oldValue?.entityValue?.id,
    f006?.oldValue?.uuid,
  ]
  for (const v of candidates) {
    if (v && typeof v === 'string' && v.length >= 12) return v
  }
}
```

**Skip empty project_uuid in writeLog** — prevents dirty data that can never be queried:

```ts
async function writeLog(params: { ... }) {
  if (!params.projectUUID) {
    Logger.info(`[OpLog] skip write: missing project_uuid, eventID=${params.eventId}`)
    return
  }
  // ... proceed with idempotency check + write ...
}
```

## APP_ID Dynamic Resolution (related)

Hardcoded `APP_ID` breaks when plugin is installed with `dev_` prefix. Resolve dynamically:

```ts
function getAppId(): string {
  try {
    const env = (window as any).__ONES_MF_ENV__ || (window as any).parent?.__ONES_MF_ENV__
    if (env?.pluginID) return env.pluginID
    if (env?.appID) return env.appID
  } catch {}
  try {
    const m = window.location.pathname.match(/\/plugin\/[^/]+\/[^/]+\/([^/]+)\//)
    if (m) return m[1]
  } catch {}
  return '853h6opy'  // fallback to known app_id
}
```

Use `getAppId()` in ALL `Ones-Plugin-Id` header assignments, not a constant.

## Verification Flow

1. Check debug endpoint: `GET /op-log-debug` → look at `distribution` (which project_uuids are stored) and `raw_events` (did events arrive?)
2. Check browser network: log query URL should contain real UUID, not short identifier
3. Trigger events (create/update/delete issue) and verify records appear in list

## OPFetch Reverse Lookup — issue→project when cache is empty (v1.1.8)

**Problem**: `issue:updated`/`issue:status-changed`/`issue:deleted` events only carry `issueID` — no `projectID`, no `relations`. The entity storage cache (`issueMap`) is populated on `issue:created`, but for issues that existed before plugin installation, no `issue:created` fires, so the cache is empty (`issue_map_count: 0`). All events for those issues get `project_uuid: ""` → skipped by writeLog's empty guard → page shows zero records.

**Fix**: `resolveProjectFromIssue` tries cache first, then falls back to OPFetch:

```ts
async function resolveProjectFromIssue(teamUUID: string, issueID: string): Promise<string> {
  // 1. Cache lookup (O(1), no network)
  const cached = await lookupIssueProject(issueID)
  if (cached) return cached

  // 2. OPFetch reverse lookup
  if (teamUUID && issueID) {
    try {
      const resp: any = await OPFetch(
        `/project/api/ones-project/team/${teamUUID}/tasks/${issueID}`,
        { method: 'GET', teamUUID }
      )
      // Multi-path extraction from response
      const candidates = [
        resp?.project_uuid, resp?.projectUUID, resp?.project_id,
        resp?.project, resp?.issue?.project_uuid, resp?.issue?.projectUUID,
        resp?.data?.project_uuid,
      ]
      for (const v of candidates) {
        if (v && typeof v === 'string' && v.length >= 12) {
          await cacheIssueProject(issueID, v)  // cache for future events
          return v
        }
      }
    } catch (e: any) {
      Logger.error(`[OpLog] OPFetch resolveIssue ${issueID} failed: ${e?.message || e}`)
    }
  }
  return ''
}
```

**⚠️ Unverified in event handler context**: Previous findings (see `opk-build-pitfalls.md` "OPFetch Limitations") showed OPFetch silently fails in event handler context in some environments (demo688 v3.14.0). This OPFetch fallback may not work everywhere. The cache-first design means: if OPFetch fails, the function returns `''` and writeLog skips the record (no dirty data). When OPFetch works, it caches the result so subsequent events for the same issue hit the cache.

**Diagnostic interpretation** — after deploying, check `GET /op-log-debug`:
- `raw_events` has entries but `total` stays 0 and `distribution` shows `"(empty)": 0` → OPFetch fallback is working (empty records are being skipped, not written)
- `raw_events` has entries, `total` grows, `distribution` shows real project UUIDs → OPFetch fallback is working AND writing successfully
- `raw_events` has entries but `total` stays 0 and no new real-UUID entries appear → OPFetch failing in event handler context (check Logger.error for "OPFetch resolveIssue failed")

## Dirty Data Cleanup — when empty project_uuid records accumulate (v1.1.8)

When a bug causes thousands of records with `project_uuid: ""` (pre-fix data), they can never be queried and pollute the entity store. Add a cleanup endpoint:

```ts
export async function cleanupEmptyRecords(request: PluginRequest): Promise<PluginResponse> {
  const all = await qAll(opLog)
  const emptyRecords = all.filter((d: any) => !d.project_uuid)
  let deleted = 0
  for (const d of emptyRecords) {
    try { await opLog.delete(d._key); deleted++ } catch {}
  }
  const remaining = await qAll(opLog)
  return { body: { success: true, deleted, remaining: remaining.length } }
}
```

Expose via frontend diagnostic panel as a "清理空记录" button with a confirm dialog. Run cleanup once after deploying the fix, then verify `op-log-debug` shows `total` matching only real-UUID records.

**Root cause diagnostic flow** — how to interpret the three-stage diagnostic results to pinpoint the issue:

| op-log-test | op-log-simulate | op-log-debug raw_events | op-log-debug total | Conclusion |
|-------------|-----------------|------------------------|--------------------|------------|
| ✅ | ✅ | has entries | > 0 | Storage + handler + events all working. If page still empty → query/filter issue |
| ✅ | ❌ 500 | has entries | 0 | Handler code bug (check simulate error response for stack trace) |
| ✅ | ✅ | has entries | 0 but distribution shows "(empty)": N | project_uuid extraction failing → see OPFetch Reverse Lookup above |
| ✅ | ✅ | empty | 0 | Events not reaching handler → subscription not registered, try uninstall+reinstall |
| ❌ | - | - | - | Entity storage or API header issue |

**Key insight (v1.1.7→v1.1.8)**: The diagnostic pipeline revealed that events DO reach the handler (`raw_events` had 5 entries), but `distribution: {"(empty)": 19993}` showed project_uuid was empty for all records. The root cause was NOT event subscription or handler code — it was that `issue:updated` eventData lacks projectID, the issueMap cache was empty (no prior `issue:created` events), and there was no OPFetch fallback. Without the three-stage diagnostics, this would have been misdiagnosed as "events not reaching plugin."
