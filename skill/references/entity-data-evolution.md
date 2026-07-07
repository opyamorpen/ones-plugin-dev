# Entity Data Evolution & Backward Compatibility

ONES plugin entity storage (`storage.entity()`) is schema-less KV. Fields are added incrementally across plugin versions as features evolve. Old records written by earlier versions lack the new fields, and **there is no migration mechanism** — the platform does not run upgrade scripts on stored entity data.

This pattern covers three recurring problems: (1) matching old records by a field that didn't exist when they were written, (2) snapshot fields that are missing from old records, and (3) communicating to users that some old data genuinely cannot be recovered.

## Pattern 1: Inferring missing fields from entity `_key`

When a field used for matching/filtering was added in a later version, old records have `undefined` for that field. Instead of failing the match, infer the value from the entity key.

**Concrete case (DCP v1.29.1→v1.29.2)**: Resolution entities store `round_no` to identify which review round they belong to. But `round_no` was only added to the resolution entity in v1.22.0. Resolutions published before that have no `round_no` field. The `getReviewRounds` handler originally matched resolutions to rounds by time interval (`published_at` between `started_at` and `ended_at`), which was fragile — millisecond-level timestamp differences caused mismatches, resulting in empty comparison data.

**Fix — use `round_no` directly, with key-based fallback for old data**:

```typescript
// Resolution entity key format: {reviewUuid} = round 1, {reviewUuid}_r{N} = round N
const resRoundNo = (res: any): number => {
  if (res.round_no) return Number(res.round_no)       // v1.22.0+ data
  const m = (res._key || '').match(/_r(\d+)$/)         // pre-v1.22.0 fallback
  return m ? Number(m[1]) : 1
}

// Match by round_no (precise), not by time interval (fragile)
resolution: resolutions.find((res: any) => resRoundNo(res) === r.round_no) || null,
```

**Why time-interval matching is fragile**: `started_at`/`ended_at` come from `state_history.at` (timestamps captured at state transitions), while `published_at` comes from a separate `Date.now()` call at resolution publish time. These are different moments — `published_at` can equal or slightly exceed `ended_at` if the state transition and resolution publish happen in quick succession. The time-interval check `publishedAt >= started_at && (!ended_at || publishedAt <= ended_at)` fails when `published_at > ended_at`, silently returning `null`.

**General rule**: When an entity has a field that encodes identity information (round_no, type, category), match by that field directly. Use time-based or position-based matching only as a last resort, and only when no identity field exists.

**Key format conventions**: Design entity keys to encode identity information that may be needed for backward compatibility:
- `{parentUuid}` — default/first instance
- `{parentUuid}_r{N}` — Nth round/iteration
- `{parentUuid}_{subtype}` — typed variant

This way, even if a field is added later, the key already carries the information.

## Pattern 2: Snapshot fields missing from old records — unrecoverable

When a feature freezes a snapshot of related data (e.g., indicators, materials, checklist) into a JSON blob on an entity, and the snapshot fields are added incrementally across versions, old snapshots genuinely lack that data.

**Concrete case (DCP resolution snapshots)**:

| Resolution published in | `round_no` | `indicators` snapshot | `materials` snapshot |
|---|---|---|---|
| ≤ v1.18.1 | ❌ | ❌ | ❌ |
| v1.22.0 | ✅ | ✅ | ❌ |
| v1.26.0+ | ✅ | ✅ | ✅ |

Resolutions published before v1.22.0 have no `indicators` in their `based_on_votes` JSON. Those published before v1.26.0 have no `materials`. **This data was never captured and cannot be retroactively recovered** — the indicator/material entities have been overwritten by subsequent rounds.

**Frontend handling — graceful degradation**:

```typescript
function parseVotes(res: any): { indicators: any[]; materials: any[] } {
  if (!res) return { indicators: [], materials: [] }
  let v = res.based_on_votes
  if (typeof v === 'string') { try { v = JSON.parse(v) } catch { v = {} } }
  if (!v || typeof v !== 'object') v = {}
  // Old data: v.indicators or v.materials may be undefined → empty array
  return { indicators: v.indicators || [], materials: v.materials || [] }
}
```

The comparison UI should handle empty arrays gracefully — showing "—" for missing data rather than crashing or showing a misleading error.

**Communicating to users**: When old data lacks snapshots, the UI shows empty comparison tables. This is NOT a bug — it's a historical data limitation. The response to the user should:
1. Acknowledge the symptom ("earlier reviews show no comparison data")
2. Explain the root cause concisely ("snapshot fields were added in vX.Y.Z; reviews resolved before that lack the data")
3. State what was fixed vs what cannot be fixed ("round_no matching is fixed; missing snapshot data is unrecoverable")

**Do NOT attempt retroactive migration** — reading current entity state and writing it back to old resolution snapshots would produce misleading historical records (the current state is not what was true at resolution time).

## Pattern 3: Version tracking for entity schema changes

When you add a new field to an entity's stored data, record which version introduced it. This helps with:
- Diagnosing "why old data is missing X" (check if the field was added after the data was written)
- Deciding whether a fallback strategy is needed (if the field was added recently, most data may lack it)

**Practical approach**: Use `git log` to find when a field was first written to the entity:

```bash
# Find when 'round_no' was first added to resolution.set()
git log --oneline --all | head -30
# Then check the specific version:
git show <commit>:backend/src/index.ts | grep 'round_no.*currentRoundNo'
```

**Timeline reconstruction**: For the DCP resolution entity, the timeline was:

```bash
# Check each historical version for the presence of snapshot fields
for c in <commit_hash>; do
  echo "=== $(git log --oneline -1 $c) ==="
  git show $c:backend/src/index.ts | grep -n 'indicators: snapshot\|materials: snapshot\|round_no: currentRoundNo'
done
```

This quickly reveals which versions wrote which fields, helping distinguish "bug in current code" from "historical data limitation."

## Diagnosis workflow — "old records show empty data"

When a user reports that some records display correctly but older ones don't:

1. **Check if the missing data is a snapshot field** — was it added incrementally? Use `git log` to trace when the field was first written to the entity.
2. **Check if the matching logic depends on a field that old records lack** — if so, add a fallback (Pattern 1).
3. **Check if the missing data is genuinely unrecoverable** — if it's a snapshot of state that has since been overwritten, it's gone (Pattern 2).
4. **Distinguish "matching bug" from "data absence"** — a matching bug affects ALL records uniformly. Data absence affects only records written before a certain version. If only old records are affected, it's data absence, not a matching bug.

**Key insight**: "Only the most recent records work correctly" is the signature of incremental schema evolution, not a bug in current code. The fix is backward-compatibility fallbacks for old records, not changes to the matching logic for new records.
