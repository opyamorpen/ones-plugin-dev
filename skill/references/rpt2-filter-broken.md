# rpt2 (rollup-plugin-typescript2) 0.32.1 + @rollup/pluginutils 5.x — filter() is broken, silently passes raw .ts to rollup

## Symptom

`npx op packup --bump no-modify` fails at "Building project Back-End dist files" with:

```
Unexpected token (Note that you need plugins to import files that are not JavaScript)
```

The error points to a line with TypeScript syntax (type annotations, `async function foo(e: any, filter?: (v: any) => boolean)`), meaning rollup received **raw TypeScript** instead of compiled JavaScript.

## Root cause

`rollup-plugin-typescript2` (rpt2) version 0.32.1 uses `@rollup/pluginutils`'s `createFilter()` internally. When rpt2's bundled `@rollup/pluginutils` 4.2.1 coexists with the root-level `@rollup/pluginutils` 5.x, the `filter` function inside rpt2's `transform()` hook becomes `undefined`. The `if (!filter(id))` check throws `TypeError: filter is not a function`, which rollup catches and treats as "no transform" — returning the raw `.ts` source to the next plugin (commonjs/node-resolve), which can't parse TypeScript syntax.

**Key insight**: rpt2 loads fine, its `transform` function exists, but it **silently fails** on every `.ts` file. A simple test file `export const x = 1` (no type annotations) passes because rollup's commonjs plugin can parse it as plain JS. But any file with type annotations (`: any`, `?: `, generics) fails.

## Diagnosis

1. Check if the error line has TypeScript syntax (type annotations) — if yes, rpt2 is not compiling
2. Verify rpt2 is loaded but not transforming:
```bash
# Simple test: create a file with type annotations
echo 'const x: number = 1' > /tmp/test.ts
# If op packup fails on this file → rpt2 filter is broken
```

## Fix — add `picomatch` override in `package.json` (PREFERRED)

The rpt2 filter breaks because `@rollup/pluginutils` 5.x resolves `picomatch` 4.x, which is incompatible with rpt2 0.32.1's internal filter logic. The fix is to force `picomatch` 2.3.1 for rpt2's `@rollup/pluginutils`:

```json
// package.json
{
  "overrides": {
    "rollup-plugin-typescript2": {
      "@rollup/pluginutils": {
        "picomatch": "2.3.1"
      }
    }
  }
}
```

After adding the override, run `npm install` and use the **standard** `rollup.config.mjs` (same as DCP project — just `@rollup/plugin-replace`, no custom TS transform needed). rpt2 will work correctly, and crucially, ONES's module mapping plugins will properly transform `@ones-op/node-logger` to `_globalThis.onesEnv._Logger` in the dist output.

### Why DCP project works but new projects don't

The DCP project (`/root/dcp-review-v2`) has this `picomatch` override in its `package.json` from the start. New projects created without it get the latest `@rollup/pluginutils` 5.x + `picomatch` 4.x, which breaks rpt2 0.32.1's filter.

### Verification — check dist output for correct Logger mapping

After building, verify the ONES module mapping worked:

```bash
# ✅ Correct — ONES module mapping transformed the import
grep "onesEnv._Logger" backend/dist/index.js
# Should output: const Logger = _globalThis.onesEnv._Logger;

# ❌ Wrong — raw require() means module mapping was skipped
grep 'require("@ones-op/node-logger")' backend/dist/index.js
# If this returns matches, the ONES module mapping plugins didn't run
```

## ⚠️ DEPRECATED: `ts.transpileModule` workaround — BREAKS ONES module resolution

An earlier version of this document recommended replacing rpt2 with `ts.transpileModule` in `rollup.config.mjs`. **DO NOT USE THIS APPROACH** — it silently breaks ONES module resolution.

### What happens

When `ts.transpileModule` outputs CommonJS (`module: ts.ModuleKind.CommonJS`), the compiled code uses `require("@ones-op/node-logger")`. ONES's rollup plugins that map `@ones-op/*` imports to `global.onesEnv.*` properties **only work on ES module `import` statements**, not on `require()` calls. So the dist output retains `require("@ones-op/node-logger")` instead of being transformed to `_globalThis.onesEnv._Logger`.

### Symptom at runtime

```
InitPlugin error Cannot read properties of undefined (reading '_Logger')
[StartPluginRuntime] error Cannot read properties of undefined (reading '_Logger')
```

The plugin installs but immediately fails to initialize. `op invoke run --mode backend` reveals the error in the node-host log. Remote deployment via OPK silently fails — `install` returns `{"data":true}` but the plugin never appears in `plugin/list` and API endpoints return 404.

### Why the ESM variant also fails

Changing `ts.transpileModule` to output `module: ts.ModuleKind.ESNext` (to preserve `import` statements) does fix the Logger mapping. However, this approach is still inferior to the `picomatch` override because:

1. It replaces rpt2 entirely, losing rpt2's type checking and declaration generation
2. It may break other ONES rollup plugins that expect rpt2's transform output format
3. It requires maintaining a custom rollup config that diverges from the standard template

**Always use the `picomatch` override instead.**

## Also: webpack.config.mjs must not import webpack directly

The `webpack.config.mjs` in DCP project does `import webpack from 'webpack'` at the top. This works in DCP because its `node_modules` had a specific webpack version at the root. In new projects, `@ones-op/rc-cli` bundles its own webpack (under `node_modules/@ones-op/rc-cli/node_modules/webpack`), and importing the root `webpack` creates a **version mismatch** — the DefinePlugin from root webpack tries to hook into rc-cli's webpack Compiler, causing:

```
Cannot create property 'context' on string 'Error stack: TypeError: The 'compilation' argument must be an instance of Compilation'
```

**Fix**: Wrap the webpack import in try/catch or use `createRequire`:

```javascript
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)

export default function defineWebpackConfig(config, context) {
  const plugins = config.plugins || []
  try {
    const webpack = require('webpack')
    config.plugins = [
      new webpack.DefinePlugin({ /* ... */ }),
      ...plugins,
    ]
  } catch {
    config.plugins = plugins
  }
  return config
}
```

## Also: web/public directory must exist

`op packup` expects `web/public/` to exist. If it doesn't:

```
Cannot create property 'context' on string 'unable to locate '/root/project/web/public/**/*' glob'
```

**Fix**: `mkdir -p web/public && echo '{}' > web/public/.gitkeep`
