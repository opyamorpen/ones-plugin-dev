# ONES Plugin Upgrade: EntityAttrDeletedForbidden

## Symptom

Upgrading a plugin to a new version fails with:

```
EntityAttrDeletedForbidden: entity name: dcp_resolution attr: resolution_result is forbidden to be deleted
```

## Root Cause

ONES v3.14+ forbids deletion of entity attributes during plugin upgrade. When the deployed plugin has a field in its entity schema that is MISSING from the new `plugin.yaml`, ONES detects the field as "removed" and tries to delete it → throws `EntityAttrDeletedForbidden`.

Even if backend code no longer actively writes to a field, removing it from `plugin.yaml` breaks the upgrade path.

## Fix

**Never remove entity attributes from `plugin.yaml`.** Even deprecated/unused fields must remain in the schema.

To find all fields that need to be preserved:

```bash
# Compare current plugin.yaml entity attributes with last deployed version
# Check git history or keep a record of the deployed schema
git diff HEAD~1 -- config/plugin.yaml | grep -A5 '^-.*type:'
```

Or systematically:
1. Grep all backend code for references to entity field names
2. Ensure every referenced field (even in backward-compat branches) is in `plugin.yaml`

### Example

If backend code has:
```ts
// backward compatibility
if (entity.resolution_result) { /* handle old data */ }
```

Then `plugin.yaml` must still define `resolution_result`:

```yaml
- name: dcp_resolution
  attributes:
    resolution_result:  # KEEP — needed for upgrade path + old data compat
      type: text
      length: 64
```

This applies to ALL entities — check every one that has been modified across versions.
