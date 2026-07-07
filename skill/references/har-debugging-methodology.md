# HAR-Based Plugin Debugging Methodology

## When to use HAR

The user operates in ONES UI and exports HAR files from Chrome DevTools. Do NOT ask the user to "describe what happened" — parse the HAR directly.

## Step-by-step analysis

1. **Filter for plugin API calls**: search for your `app_id` (e.g., `709xehle` or `dev_709xehle`), your instance_id, and known endpoint paths

2. **Compare ONES system calls vs. your plugin calls**: ONES's own JavaScript makes the same API calls your plugin does. These are your reference for correct:
   - Request headers (especially `Ones-Plugin-Id: built_in_apis`)
   - Body parameters (`organization_uuid`, `instance_id`, `team_uuid`)
   - Response format

3. **Identify the diff between working and failing calls**:
   - ONES system call to `batch_check` → 200 (reference)
   - Your plugin call to `batch_check` → 404 (broken)
   - Compare headers first, then body

4. **Don't be misled by multiple simultaneous differences**: a working call might differ from a failing call in 3+ ways. Don't pick one at random — the header difference is usually the root cause. The body difference (empty org_uuid) may be a secondary symptom of the same root cause, or a red herring.

5. **Cookie warning**: Chrome HAR exports strip `Cookie` headers. Never conclude "no cookies sent" from a HAR.

## Common HAR patterns

### Permission check failure (404)

| What to check | Working (ONES system) | Failing (your plugin) |
|---|---|---|
| `Ones-Plugin-Id` header | `built_in_apis` | missing |
| Status | 200 | 404 |
| Body `organization_uuid` | `"MVUtevnf"` | `""` |

Fix: add the header FIRST (P0). The org_uuid extraction may be a separate issue that's masked by the 404.

### backend API success but frontend stuck

If backend APIs return 200 (reviews list, config) but the UI shows nothing:
- Check `checkPermission()` is not silently returning false
- Check the HAR for batch_check calls — are they 404?
- Check the response body — is `is_permission: true`?

## Version iteration record

When debugging requires multiple versions, keep a table:

| Version | What changed | HAR result | Root cause found? |
|---|---|---|---|
| v1.11.2 | First attempt | 404 (empty org_uuid + wrong instance_id) | Partial |
| v1.11.3 | Fixed instance_id to `gieJW9p2` | 404 (still empty org_uuid) | No |
| v1.11.4 | Added parent hash extraction for org_uuid | 404 (still empty org_uuid) | No |
| v1.11.5 | Hardcoded org_uuid `MVUtevnf` | 404 | No |
| v1.11.6 | Added `Ones-Plugin-Id: built_in_apis` | — | YES |

This is a textbook case of chasing the wrong variable (org_uuid) when the real issue was the missing header. The comparison of ONES system calls vs. plugin calls would have revealed this immediately at v1.11.2.
