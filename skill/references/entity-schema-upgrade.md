# Entity Schema Upgrade Rules

## 🚨 TL;DR — When Upgrade Fails with `EntityAttrDeletedForbidden`

1. **Do NOT** add the one reported field and rebuild. You'll hit the next missing field.
2. Extract `config/plugin.yaml` from the last successfully deployed OPK (tar.gz):
   ```bash
   cp LAST_GOOD.opk opk.gz && gunzip -f opk.gz && tar xf opk && cp config/plugin.yaml /tmp/old_plugin.yaml
   ```
3. Run the comprehensive diff script below to find **ALL** missing fields at once
4. Add all missing fields back to current `plugin.yaml`
5. Bump version once and rebuild

## Golden Rule: Never Remove Entity Attributes

**ONES forbids deleting entity attributes during plugin upgrades.** If an attribute exists in the installed version's entity schema but is absent in the new plugin's `plugin.yaml`, the upgrade fails:

```
EntityAttrDeletedForbidden: entity name:<entity_name> attr:<attr_name> is forbidden to be deleted
```

### Why This Happens

When ONES processes a plugin upgrade, it diffs the old and new entity schemas. Any attribute present in the old schema that is missing in the new schema triggers a deletion attempt, which the platform blocks. Entity attributes are immutable once created.

**⚠️ When you see `EntityAttrDeletedForbidden`: DO NOT fix the single reported field and rebuild.**
Instead, first do a **comprehensive entity diff** (see the comparison script below) between the last deployed OPK and current `plugin.yaml` to find ALL missing fields at once. Otherwise you will hit the same error repeatedly (one field per upgrade attempt), wasting 3-4 version bumps and multiple build/upload cycles. The script below catches all missing fields in one pass.

### Fix: Add It Back

Even if a field is no longer the primary data source, **keep it in the entity definition** as a backward-compatibility field:

```yaml
# plugin.yaml — dcp_resolution entity
attributes:
  resolution_result:        # ← old field, DO NOT REMOVE
    type: text
    length: 64
    default: ''
  final_conclusion:         # ← new replacement field
    type: text
    length: 64
    default: ''
```

The code can still prefer the new field and fall back to the old one:

```typescript
// Backend compatibility pattern
const fc = b.final_conclusion || b.resolution_result  // new || legacy
```

### Detection

If a plugin upgrade fails immediately (before any code executes), and the error mentions `EntityAttrDeletedForbidden`, compare the current `plugin.yaml` entity attributes against what was last successfully deployed. Any field used in existing code but missing from the entity definition is a candidate.

**Proactive detection — compare old OPK schema vs current**:

Don't wait for one-at-a-time errors. Extract the old `plugin.yaml` from the last successful OPK (tar.gz) and diff entity attributes against current:

```bash
# Extract old plugin.yaml from OPK
cp OLD_VERSION.opk /tmp/opk.gz && cd /tmp
gunzip -f opk.gz && tar xf opk
# Find dcp_resolution section
grep -A 30 '- name: dcp_resolution' config/plugin.yaml

# Compare all entities programmatically
python3 -c "
import re
with open('config/plugin.yaml') as f: old = f.read()
with open('PATH_TO_CURRENT/config/plugin.yaml') as f: new = f.read()
# Extract and diff entity attributes...
"
```

This catches all missing fields at once rather than playing whack-a-mole across multiple failed upgrades.

**Diagnostic technique — diff OPK plugin.yaml against source:**

Since OPK files are `tar.gz` archives containing `config/plugin.yaml`, you can extract and compare:

```bash
# Extract the last known-good OPK's plugin.yaml
cp DCP评审中心-v1.7.48.opk /tmp/opk.gz
cd /tmp && gunzip -f opk.gz && tar xf opk

# Diff against current source
diff -u config/plugin.yaml /root/dcp-review-v2/config/plugin.yaml
```

The diff will show exactly which entity attributes were added, removed, or reordered. Focus on `-` lines (attributes in old schema that are MISSING from new schema) — these trigger `EntityAttrDeletedForbidden`.

**Cross-version entity field comparison script:**

```python
import re

def extract_entities(yaml_str):
    entities = {}
    for m in re.finditer(r'- name: (\w+)\n\s+attributes:\n((?:\s+\w+:\n(?:\s+.*\n)*)+)', yaml_str):
        name = m.group(1)
        attrs = set(re.findall(r'^\s+(\w+):', m.group(2), re.MULTILINE))
        entities[name] = attrs
    return entities

old = extract_entities(open('old_plugin.yaml').read())
new = extract_entities(open('new_plugin.yaml').read())

for name, old_attrs in old.items():
    missing = old_attrs - new.get(name, set())
    if missing:
        print(f'{name}: missing {missing}')
```

This catches ALL missing attributes across ALL entities in one pass, avoiding the whack-a-mole of fixing one attribute at a time per upgrade attempt.

**⚠️ Do NOT fix field-by-field.** After the first `EntityAttrDeletedForbidden` error, the user will hit another one on the next upgrade attempt, then another. This is frustrating. Instead, after the first error, do a **comprehensive entity schema diff** to find ALL missing fields at once.

### How to Extract Old Schema from OPK

OPK files are **tar.gz** archives (not zip). Extract and read `config/plugin.yaml`:

```bash
cp OLD_VERSION.opk opk.gz && gunzip -f opk.gz && tar xf opk
# Now config/plugin.yaml contains the deployed entity schema
```

### Comprehensive Entity Schema Comparison Script

```python
import re

with open('old_config/plugin.yaml') as f: old = f.read()
with open('config/plugin.yaml') as f: new = f.read()

def extract_entities(yaml_str):
    entities = {}
    for match in re.finditer(
        r'- name: (\w+)\n      attributes:\n((?:(?:        \w+:\n(?:          .*\n)*)+))',
        yaml_str
    ):
        name = match.group(1)
        attrs = set(re.findall(r'        (\w+):', match.group(2)))
        entities[name] = attrs
    return entities

old_e = extract_entities(old)
new_e = extract_entities(new)

for name, old_attrs in old_e.items():
    if name not in new_e:
        print(f'ENTITY {name}: completely missing!')
        continue
    missing = old_attrs - new_e[name]
    if missing:
        print(f'{name}: missing {missing}')
    added = new_e[name] - old_attrs
    if added:
        print(f'{name}: added {added}')
```

### Checklist Before Version Bump

- [ ] Search codebase for all field references (`search_files` for field name)
- [ ] If field is referenced in code, ensure it exists in `plugin.yaml` entity attributes
- [ ] If renaming a field, keep old field + add new field (never delete old)
- [ ] **Run the comprehensive entity diff** between the last successfully deployed OPK and current `plugin.yaml` — catch ALL missing fields before building, not one at a time on upgrade
- [ ] Test upgrade path mentally: old schema → new schema → any deletions?
- [ ] For broader upgrade debugging (non-schema issues), see `references/upgrade-debug-workflow.md`
