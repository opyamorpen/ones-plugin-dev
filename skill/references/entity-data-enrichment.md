# Entity Data Enrichment Pattern

## Problem

Review entities store `phase_code` (e.g., "DCP1") but the UI needs to display `phase_name` (e.g., "概念决策评审"). The `phase_name` lives in a separate entity (`dcp_phase_template`).

## Solution: Enrich in Backend Responses

Add `phase_name` to ALL list and detail endpoints that return review data.

### Pattern

```ts
// Shared phase lookup — load once, map for O(1) lookups
const allPhases = await qAll(phaseTpl)
const phMap = new Map(allPhases.map((p: any) => [p.phase_code, p.phase_name]))

// Enrich each review
return {
    ...r,
    phase_name: phMap.get(r.phase_code) || '',
    // ... other fields
}
```

### Endpoints to Update

Every endpoint that returns review objects must be enriched:

| Endpoint | Function | Enrichment Location |
|---|---|---|
| `GET /review/{uuid}` | `getReviewDetail` | `rvWithPhase` before `return { body: { review: ... } }` |
| `GET /reviews/by-project/{puuid}` | `listReviewsByProject` | In the `enriched.map()` callback |
| `GET /reviews/team` | `listTeamReviews` | In the `enriched.map()` callback |
| `GET /my-reviews?reviewer_uuid=x` | `listMyReviews` | In the `results.push()` call |
| `GET /config` | `getPluginConfig` | Already returns `phases` as-is |

### Frontend Fallback

Always fall back to `phase_code` when `phase_name` is unavailable:

```tsx
// Display
{r.phase_name || r.phase_code}

// Dropdown options
{phases.map(p => (
  <option key={p.phase_code} value={p.phase_code}>
    {p.phase_name || p.phase_code}
  </option>
))}
```

### Caveats

- `qAll(phaseTpl)` is called per-request — for 4 phases this is trivial, but consider caching for larger datasets
- `Map.get()` returns `undefined` for missing keys — always `|| ''`
- New endpoints added later must follow the same pattern — add a lint rule or comment convention
