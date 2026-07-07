# Upgrade Debug Workflow

## When upgrade fails — rapid diagnosis

### Step 1: Is it entity schema or code?

Compare dist files between the last deployed OPK and current build to rule out code changes:

```bash
# Extract last deployed OPK
cp LAST_DEPLOYED.opk /tmp/opk_old.gz
cd /tmp && gunzip -f opk_old.gz && tar xf opk_old

# Compare with current build
cmp -s /tmp/backend/dist/index.js ./backend/dist/index.js && echo "IDENTICAL" || echo "DIFFERENT"
cmp -s /tmp/web/dist/module-hash.js ./web/dist/module-hash.js && echo "IDENTICAL" || echo "DIFFERENT"
```

If backend and frontend are IDENTICAL, the issue is in `config/plugin.yaml` (entity schema, API routes, or service config).

### Step 2: Entity schema diff

If `EntityAttrDeletedForbidden` appears, follow `references/entity-schema-upgrade.md` TL;DR.

### Step 3: API route mismatch

If the plugin installs but features don't work, compare API route registrations:
- Compare `config/plugin.yaml` API sections between old and new
- Check that all external API `url` patterns and `function` mappings are identical (except intentional additions)
- Verify the frontend `buildUrl()` function constructs URLs matching the new routes

### Step 4: Entity data visibility

If entities are created but not visible in queries:
- Check `qAll()` limit (should be ≥200)
- Check entity filter logic (client-side filtering, UUID matching)
- Verify entity field names haven't changed between versions
