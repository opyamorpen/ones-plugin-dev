# OPK Build & Deployment Pitfalls

## 版本号位置 — `config/plugin.yaml`，不是 `package.json`

插件版本号在 `config/plugin.yaml` 的 `service.version` 字段，**不是** `package.json`（后者始终是 `1.0.0`，跟插件版本无关）。

```yaml
# config/plugin.yaml
service:
  app_id: 709xehle
  name: DCP评审中心
  version: 1.14.1    # ← 这里改版本号
```

```json
// package.json — 不改，始终是 1.0.0
{ "version": "1.0.0" }
```

**发版流程**（每次代码改完后的标准步骤）：

1. 改 `config/plugin.yaml` 的 `version` 字段
2. 打包：`npx op packup --bump no-modify 2>&1 | tail -15`
   - ⚠️ **必须带 `--bump no-modify`** — 不带会进入交互式版本选择提示，非交互环境直接卡死
   - `printf '\n' | npx op packup` 管道方式不可靠（300s timeout），**已废弃**
3. 重命名：`mv "DCP评审中心_v1.19.2.opk" "DCP评审中心-v1.19.2.opk"`（下划线→连字符）
4. 验证 app_id：`python3 -c "import gzip; f=gzip.open('DCP评审中心-v1.19.2.opk','rb'); d=f.read(); i=d.find(b'app_id'); print(d[i:i+30].decode('utf-8','replace'))"`
5. 自动部署（推荐）：`./scripts/deploy.sh "DCP评审中心-v1.19.2.opk"` — 直推升级，无需百度网盘中转
   - 备选：上传百度网盘 `bypy upload "DCP评审中心-v1.19.2.opk" "/Hermes/DCP评审中心-v1.19.2.opk"`（用户手动下载后在管理后台上传）
   - 详见下方「自动部署 — API 直推升级」章节
6. Git 提交推送：`git add -A && git commit -m "v1.19.2: 改动描述" && git push origin main`

### ⚠️⚠️ 每次 commit 后必须立即 git push，不等用户提醒

用户多次反馈"为什么还需要我提醒才提交 git"。**每次 `git commit` 后必须立即 `git push origin main`**，与 commit 在同一条命令链中完成：

```bash
# ✅ 正确 — commit 和 push 在同一条命令中
git add -A && git commit -m "v1.21.3: 修复描述" && git push origin main

# ❌ 错误 — 只 commit 不 push，等用户提醒
git add -A && git commit -m "v1.21.3: 修复描述"
# ... 用户问"为什么没推送到 github" ...
git push origin main  # ← 太晚了
```

**规则**：OPK 上传百度网盘 + git commit + git push 三步是一个原子发版单元，缺一不可。不要拆成"先 commit，后面再 push"。

## ⚠️⚠️⚠️ `--release` 去掉 `dev_` 前缀 → 平台走安装流程而非升级流程

`npx op packup --release` 会自动**去掉 `service.app_id` 的 `dev_` 前缀**。如果已安装插件的 app_id 是 `dev_709xehle`，用 `--release` 构建的 OPK 中 app_id 变成 `709xehle`，平台认为是**不同插件**，走全新安装流程而非升级流程。

**实际案例（v1.19.0）**：之前所有版本（v1.17.0~v1.18.4）都用 `npx op packup`（无 `--release`）构建，app_id 为 `dev_709xehle`。v1.19.0 误用 `--release`，app_id 变成 `709xehle`，用户上传后平台走了安装流程，安装成了另一个插件实例。

**验证方法**：对比 OPK 内的 plugin.yaml app_id 与平台上已安装插件的 app_id：
```bash
tar xzf "DCP评审中心_v1.19.0.opk" config/plugin.yaml -O 2>/dev/null | grep app_id
# 如果输出 "app_id: 709xehle" 而平台上是 "dev_709xehle" → 不匹配，走安装
```

**规则**：
- 如果之前版本用 `npx op packup`（无 `--release`）构建，**后续版本也必须用无 `--release`** 构建
- `--release` 是给生产发布用的（去掉 dev 前缀），开发/迭代阶段不要用
- 非交互式构建用 `npx op packup --bump no-modify`（不要加 `--release`）

## Build Cache

`npx op packup` **caches build output aggressively** at TWO layers: `dist/` output AND `node_modules/.cache/` (rollup-plugin-typescript2, webpack). Clearing only `dist/` is **insufficient** — the rollup cache serves stale compiled JS without recompiling changed source.

**Symptom**: Source code changed, build says "Building project Front-End dist files [completed]", but the dist JS file **hash is identical** to the previous build (e.g. `dcp-review-tab.e0dce7.js` stays `e0dce7`) and `grep -c "new_string" web/dist/*.js` returns 0. The OPK file size may differ slightly (because `plugin.yaml` version changed) but the frontend code is stale.

**Fix — clear BOTH cache layers**:
```bash
# Force clean rebuild (both layers)
rm -rf node_modules/.cache backend/dist web/dist
npx op packup --bump no-modify
```

**Verification — always check dist content, not just OPK existence**:
```bash
# 1. Check JS hash changed (if same hash → cache served stale code)
ls -la web/dist/dcp-review-tab*.js

# 2. Check the actual changed string is in the compiled output
grep -c "你的新文案" web/dist/dcp-review-tab*.js
# 0 = cache hit, code NOT recompiled → clear node_modules/.cache and rebuild
# >0 = success, new code is in the build
```

**Key distinction from "假卡死"**: 假卡死 = OPK exists but shell hangs (memory issue). This cache issue = build completes normally but dist JS is stale (cache issue). The hash not changing is the definitive signal.

**Real case (v1.27.5→v1.27.6)**: Changed "编号"→"ID" in `index.tsx`, ran `op packup`, build completed, but `grep -c "工作项类型" web/dist/dcp-review-tab.e0dce7.js` returned 0 — same hash `e0dce7` as v1.27.4. Only after `rm -rf node_modules/.cache web/dist` did the rebuild produce `dcp-review-tab.137870.js` (new hash) with the new code.

## 修改共享 UI 模式时遗漏多文件组件 → 用户看不到变化

**症状**：修改了工作项列表表头（如"编号"→"ID"、"类型"→"工作项类型"），部署后用户反馈"没看到变化"。

**根因**：同一个 UI 模式（如工作项列表表格）可能出现在**多个组件文件**中。只改了主文件 `index.tsx`，但用户实际看到的是另一个组件文件（如 `RemediationPanel.tsx`）中的列表。

**实际案例（v1.27.5→v1.27.6）**：
- `index.tsx` 有两处工作项列表（1897 行 LinkedIssuesPanel、2475 行 ReviewerWorkspace），都改了
- `RemediationPanel.tsx` 105 行有**第三处**工作项列表，未改 — 这是评审详情页工作项 tab 下用户实际看到的列表
- v1.27.5 部署后用户看不到变化，排查发现 RemediationPanel 漏改

**预防 — 修改共享 UI 模式时的标准搜索流程**：
```bash
# 1. 先搜索整个模块目录中所有包含该 UI 模式的文件
grep -rn "编号" web/src/modules/dcp-review-tab/
# 检查每个匹配文件，确认是否是需要修改的工作项列表

# 2. 搜索所有 .tsx 文件，不只是 index.tsx
find web/src/modules/ -name "*.tsx" -not -path "*/node_modules/*" \
  -exec grep -l "工作项\|issue_number\|taskUrl" {} \;
```

**规则**：当用户说"把 X 改为 Y"且 X 是一个在多处出现的 UI 元素（表头、按钮文案、字段标签等），**必须搜索整个模块目录的所有 .tsx 文件**，不能只改 `index.tsx`。组件文件拆分后，同一个 UI 模式可能分散在 `index.tsx`、`RemediationPanel.tsx`、`RoundCompare.tsx` 等多个文件中。

**验证方法**：改完后 `grep -rn "旧文案" web/src/modules/` 应返回 0（或只剩确实不该改的）。如果还有匹配，说明漏改了某处。

### 跨模块搜索 — 同一 UI 模式可能在不同 module 目录下

上例只搜索了 `dcp-review-tab/` 目录。实际case（v1.27.7）发现"我的整改项"表格在 **另一个 module** `dcp-reviewer-workspace/index.tsx` 中，搜索 `dcp-review-tab/` 时漏掉。

**完整搜索范围**：当 UI 模式可能跨 module 出现时，搜索整个 `web/src/modules/` 目录：
```bash
grep -rn "编号" web/src/modules/ --include="*.tsx"
```

DCP 评审插件中工作项列表的 5 处位置（v1.27.7 完整枚举）：
1. `dcp-review-tab/index.tsx` ~1897 — LinkedIssuesPanel（关联工作项面板）
2. `dcp-review-tab/index.tsx` ~2051 — SnapshotSections（决议快照中的整改工作项快照）
3. `dcp-review-tab/index.tsx` ~2477 — ReviewerWorkspace（评审工作台关联工作项）
4. `dcp-review-tab/RemediationPanel.tsx` ~105 — 评审详情页工作项 tab 下的主列表
5. `dcp-reviewer-workspace/index.tsx` ~1147 — 评审工作台"我的整改项"区块

## HAR 验证平台实际加载版本 — 用户说"没看到变化"时的首选诊断

当用户反馈"没看到变化"时，有两种可能根因：(a) 构建缓存导致 dist 未更新（见上方 Build Cache），(b) 平台加载了旧版本 JS。HAR 可以一步区分。

**HAR 中的关键 entry**：平台加载插件前端 JS 的 URL 格式为：
```
/plugin/{org_uuid}/{team_uuid}/dev_{app_id}/{version}/{module}.{hash}.js
```

**诊断步骤**：
1. 让用户录制 HAR（打开开发者工具 → Network → 刷新页面 → 导出）
2. 解析 HAR entries，筛选 URL 包含 `dev_{app_id}` 的 GET 请求：
```python
import json
har = json.load(open('file.har'))
for e in har['log']['entries']:
    url = e['request']['url']
    if 'dev_709xehle' in url and '.js' in url:
        print(url)  # 查看版本号和 hash
```
3. 检查 URL 中的 `{version}` 段 — 如果是旧版本号，说明平台未加载最新版（升级后可能需要删除组件重新添加，见"Upgrade doesn't refresh component entry"）
4. 检查 `{hash}` 段 — 如果 hash 与上次相同，说明构建缓存未更新（见 Build Cache）

**实际案例（v1.27.7）**：HAR entry `[58]` 显示 `GET .../dev_709xehle/1.27.5/dcp-review-tab.e0dce7.js`，确认平台加载的是 v1.27.5 而非刚部署的 v1.27.6。

**与"Frontend version identification"的区别**：后者是在代码中嵌入版本号主动上报；本方法是被动从 HAR 中读取平台请求的 JS URL，适用于用户已经反馈"没看到变化"后的诊断。

## 前端模块 import 方式错误 → 白屏

**症状**：点击某个 Tab 后页面白屏，控制台报 `TypeError: Cannot read properties of undefined (reading 'xxx')`。

**根因**：新建组件文件时用了 `import { api } from './api'`（命名导入），但 `api.ts` 模块是逐个 `export const xxx = ...` 导出的，没有 `api` 命名导出。主文件用的是 `import * as api from './api'`（命名空间导入）。

```typescript
// ❌ 错误 — api 是 undefined，调用 api.getReviewRounds() 白屏
import { api } from './api'

// ✅ 正确 — 与主文件一致
import * as api from './api'
```

**预防**：新建组件文件时检查主文件的 import 风格，保持一致。`api.ts` 中函数是 `export const xxx` 形式时，必须用 `import * as api` 命名空间导入。

## Husky pre-commit hook — eslint errors block commits

Many ONES plugin projects (e.g., bi-dashboard) have husky pre-commit hooks that run eslint + prettier + `op format` on staged files. Eslint **errors** (not warnings) will reject the commit. Common eslint errors that block commits:

### `no-empty` — empty catch blocks

```typescript
// ❌ Error: Empty block statement
} catch {}

// ✅ Fix — add a comment
} catch { /* ignore */ }
```

When a file has many `catch {}` blocks (e.g., fallback chains in `getTeamUUID()`), all of them must be fixed. Use `execute_code` with Python `re.sub` for bulk replacement:
```python
import re
with open(path, 'r') as f: content = f.read()
new_content = re.sub(r'catch \{\}', 'catch { /* ignore */ }', content)
with open(path, 'w') as f: f.write(new_content)
```

### `@typescript-eslint/prefer-optional-chain` — explicit null checks

```typescript
// ❌ Error: Prefer using an optional chain expression
if (pi && pi.has_more && pi.end_cursor) {

// ✅ Fix — use optional chain
if (pi?.has_more && pi?.end_cursor) {
```

### `react-hooks/exhaustive-deps` — missing dependency in useEffect

```typescript
// ❌ Error: React Hook useEffect has a missing dependency: 'datasets.length'
useEffect(() => {
  if (datasets.length === 0) { ... }
}, [])

// ✅ Fix — add eslint-disable comment for intentional empty deps
useEffect(() => {
  if (datasets.length === 0) { ... }
  // eslint-disable-next-line react-hooks/exhaustive-deps
}, [])
```

### Workflow when commit fails on lint

1. Read the eslint error output (line numbers + rule names)
2. Fix each **error** (warnings are OK, errors block)
3. `git add -A && git commit -m "..." && git push origin main` — retry

**Note**: `op format` in the pre-commit chain may reformat `plugin.yaml` — this is expected and harmless.

### `op packup` without `--bump` → interactive prompt hang

⚠️ `npx op packup` **without** `--bump` flag prompts for version bump mode interactively:
```
? Please select the version bump mode: …
▸ no-modify
  major
  minor
  patch
```
In non-interactive environments (Hermes terminal, CI), this hangs indefinitely. `printf '\n' |` piping doesn't work reliably (300s timeout observed).

**Fix**: Always use `--bump no-modify`:
```bash
npx op packup --bump no-modify 2>&1 | tail -15
```

### ⚠️ Same version → `PluginAlreadyInstall` on re-upload

`upload_opk` rejects same-version OPKs:
```json
{"code":400,"errcode":"PluginInstanceUploadFailure.PluginAlreadyInstall","reason":"PluginAlreadyInstall"}
```

**Fix**: Bump `service.version` in `config/plugin.yaml` before each deployment. Even a patch increment (0.4.2 → 0.4.3) is sufficient.

**Rapid debugging tip**: When iterating during debugging, you'll go through many version numbers quickly. This is expected — each code change needs a new version to deploy. Keep a mental note of the current version.

### ⚠️ Build can fail silently → corrupted OPK (BadZipFile)

If `npx op packup` fails (e.g., TypeScript compilation error) but the shell wrapper doesn't exit cleanly, the old OPK file may remain or be truncated. `python3 zipfile.ZipFile(opk_path)` throws `BadZipFile: File is not a zip file`.

**Verification before deploy**:
```bash
# Verify OPK is a valid zip
python3 -c "import zipfile; zipfile.ZipFile('your-plugin.opk').testzip(); print('OK')"

# Verify version inside OPK
python3 -c "import zipfile; z=zipfile.ZipFile('your-plugin.opk'); print(z.read('config/plugin.yaml').decode()[:200])"
```

If `op packup` exits with error, **always check the build output** for `semantic error TSXXXX` messages — TypeScript errors are the most common cause.

## Build Hang / Node Process Stuck

`npx op packup --bump no-modify` frequently hangs at one of these stages with no output for minutes:
- "Building project Back-End dist files"
- "Building project Front-End dist files"

**Workflow**:

```bash
# 1. Kill ALL stale node processes before building
killall node 2>/dev/null   # or: pkill -9 node
sleep 2

# 2. Run packup — foreground with high timeout (preferred over background)
cd /root/dcp-review-v2
npx op packup --bump no-modify 2>&1 | tail -15
# terminal timeout=600
```

**Foreground mode ALSO hangs** (v1.11.24 confirmed): even with `timeout=600` in foreground, the process completes all build steps ("Packing up project to `.opk` file [completed]") but the shell wrapper never returns — the command times out at 600s. This is the same hang behavior as background mode.

**Recommended approach**: Run in foreground with `timeout=600`. Use `--bump no-modify`:

```bash
cd /root/dcp-review-v2
npx op packup --bump no-modify 2>&1 | tail -15
# terminal timeout=600
```

If the .opk exists with a recent timestamp → build succeeded, rename and upload. No rebuild needed.

**Cleaner alternative**: Wrap packup with shell `timeout` command — auto-kills after 120s, and the `.opk` is usually already generated by then:

```bash
cd /root/dcp-review-v2 && timeout 120 npx op packup --bump no-modify 2>&1; echo "EXIT:$?"; ls -lt *.opk | head -3
```

Exit code 124 = timeout killed the hung shell wrapper, but `.opk` was already built. Check the file timestamp to confirm. This avoids the Hermes terminal `timeout=600` which blocks for 10 minutes. Exit code 0 also occurs (packup sometimes exits cleanly) — both are success, always verify by checking `.opk` timestamp.

**If it appears to hang** (no polling output for >120s at Back-End or Front-End step):

1. **FIRST: check if the OPK was already created** — `ls -lh DCP评审中心.opk` with a recent timestamp means the build SUCCEEDED. The background process simply didn't exit cleanly.
2. If the OPK exists → kill stale processes and proceed to upload. No rebuild needed.
3. If no OPK → kill the process, `pkill -9 node`, clear dist: `rm -rf backend/dist web/dist`, retry.

**Key insight**: `npx op packup` in background mode frequently completes successfully but the shell wrapper doesn't return control. The `tcsetattr: Inappropriate ioctl for device` error in output is a **harmless bash warning** that signals the build finished. Polling (`process action=poll`) may show empty output even though the build is done.

**Why this happens**: `tsserver` (TypeScript language server) and previous webpack/rollup processes leave stale node instances that consume memory. The `killall node` before build prevents this. The server has only 3.7GB RAM — webpack can consume most of it, causing the shell to hang after the build completes.

**SIGTERM (143) exit codes** are normal — they're from the `killall node` step. The actual packup output arrives via the notify_on_complete mechanism.

### ⚠️ LSP memory exhaustion — genuine build hang (distinct from 假卡死)

The "假卡死" pattern above has `.opk` already generated. A **different** root cause produces a **genuine hang** where the frontend build never completes and no `.opk` is generated:

**Root cause**: Hermes's own LSP infrastructure (`typescript-language-server` + `tsserver.js` processes) can consume **1.5GB+** of the 3.7GB server RAM. When `npx op packup` reaches "Building project Front-End dist files", webpack can't allocate enough memory and the build genuinely stalls — not the shell wrapper hanging, but the actual webpack compilation frozen.

**Diagnosis**:
```bash
free -m   # if "available" is <500MB, memory is the problem
ps aux | grep -E "typescript-language-server|tsserver.js" | grep -v grep
```

**Fix — kill LSP processes BEFORE building** (not `killall node`, which kills packup itself):
```bash
pkill -f "typescript-language-server" 2>/dev/null
pkill -f "tsserver.js" 2>/dev/null
sleep 2
free -m   # verify ~2GB freed
# Now build
cd /root/project-operation-log && echo "no" | timeout 300 npx op packup 2>&1
```

**Why not `killall node`**: `npx op packup` IS a node process — `killall node` kills the build you're trying to run. The targeted `pkill -f` only kills LSP infrastructure, leaving the build process alive. The LSP will restart automatically on the next file edit.

**Key distinction**: If `.opk` exists with recent timestamp → 假卡死 (just kill the shell wrapper). If no `.opk` and build stuck at "Front-End dist files" → check memory, kill LSP, retry.

## ⚠️⚠️ 修复前先确认问题是否已修复 — 检查 git log + 当前代码

用户报告多个问题时，部分可能已在之前的版本中修复。**不要盲目开始修复所有报告的问题**——先检查：

1. `git log --oneline -10` 查看最近的提交，了解哪些问题已经在哪个版本修过
2. `read_file` 或 `grep` 查看当前代码，确认 bug 是否仍然存在
3. 只修复确实还未修复的问题

**实际案例（v1.23.2 会话）**：用户报告 4 个问题（checklist 校验、撤回 500、决议列显示、整改项同步），但前 3 个已在 v1.23.0 之前的版本中修复。Agent 没有检查 git log 就开始全部修改，用户不得不要求"完整回退到 1.23.0 版本代码，然后只修复整改项状态同步的问题"。

**教训**：用户报告的问题列表可能混合了已修复和未修复的问题。尤其是跨会话的场景——上个会话修复的问题，这个会话用户可能仍会提到（作为上下文或验证请求）。先用 `git log` 确认当前代码状态，再决定哪些需要改。

## `Array.includes()` on entity field → TS2345 build failure

`storage.entity().get(key)` returns `T | undefined`, so any field on the returned object is `string | undefined` (not `string`). Using `Array.includes()` on such a field fails TypeScript strict checking:

```typescript
// ❌ TS2345: Argument of type 'string | undefined' is not assignable to parameter of type 'string'
const rv = await review.get(rid)
if (!rv) return error404
if (!['draft', 'reviewing'].includes(rv.status)) { ... }

// ✅ Use explicit !== comparisons instead
if (rv.status !== 'draft' && rv.status !== 'reviewing') { ... }
```

**Symptom**: `npx op packup` fails at "Building project Back-End dist files" with `semantic error TS2345: Argument of type 'string | undefined' is not assignable to parameter of type 'string'`.

**Why**: `Array.prototype.includes(value)` requires `value` to be exactly the array's element type. `string | undefined` is not assignable to `string`. The `!==` comparison operator has no such constraint — it accepts `string | undefined` on either side.

**General rule**: After `const rv = await entity.get(key)` + null-check, all fields on `rv` are still `T | undefined` in TypeScript's view. Use `!==` for comparisons, never `.includes()` or other methods requiring exact `string` type. If you need `.includes()`, cast first: `(rv.status || '').includes(...)` or `String(rv.status || '')`.

## Logger API

- `Logger.warn` does **not** exist in `@ones-op/node-logger` SDK
- Use `Logger.info` or `Logger.error` instead
- Build fails with `TS2339: Property 'warn' does not exist on type 'Logger'`

## OPFetch Limitations

Backend `OPFetch` cannot access ONES page-internal APIs like:
- `/project/api/project/team/{tuid}/tasks/add3`
- `/project/api/project/team/{tuid}/tasks`
- `/project/api/project/team/{tuid}/items`
- `/project/api/project/team/{tuid}/items/graphql` ← GraphQL endpoint also unreachable
- `/project/api/project/team/{tuid}/members` ← page API, also unreachable

All return 404 from plugin backend context. Use browser `fetch()` from frontend code instead.

### `ones-project` API paths — context-dependent

`/project/api/ones-project/team/{tuid}/...` paths MAY be reachable from OPFetch, but behavior differs between execution contexts:

- **API handler context** (external API handlers registered in `plugin.yaml` `apis:`): OPFetch appears to have more access. Use the diagnostic endpoint pattern (below) to verify.
- **Event handler context** (functions registered in `plugin.yaml` `events:`): OPFetch calls appear to **silently fail** — no error thrown, but response is empty/undefined. Evidence: `resolveProjectFromIssue` and `resolveUserName` both returned fallback values (empty string, UUID prefix) when called from event handlers, even with `ones-project` paths.

⚠️ **Do NOT assume OPFetch works in event handlers.** Always verify with diagnostic endpoints before relying on it. The safest approach for event handlers is to use entity storage as the primary data resolution mechanism.

### ⚠️⚠️⚠️ OPFetch completely broken in some environments (demo688 v3.14.0, 2026-06-23)

In demo688.ones.pro (v3.14.0), **ALL OPFetch paths return 404** from plugin backend — including `ones-project`, `project`, `items`, `tasks`, `members`, everything. Verified via diagnostic endpoint from API handler context (not just event handlers):

```json
{"tests":[
  {"name":"ones-project/members","status":"error","error":"Request failed with status code 404"},
  {"name":"project/members","status":"error","error":"Request failed with status code 404"},
  {"name":"ones-project/tasks/issueID","status":"error","error":"Request failed with status code 404"}
]}
```

**Implication**: In these environments, plugin backend CANNOT use OPFetch to resolve ANY information (user names, issue→project mapping, etc.). All data must come from the event payload itself.

### Workaround: Frontend Fetch → Backend Sync API

When plugin backend needs ONES internal data (work item status, etc.) but OPFetch is unreachable, use the **frontend browser fetch → backend sync API** pattern. The browser fetch carries user cookies and can access all ONES page APIs. See `references/frontend-fetch-sync-pattern.md` for the complete implementation.

### Extracting projectUUID from event payloads — multi-path required

⚠️ **`relations` is NOT always present.** Earlier docs claimed `issue:updated` always has `relations.field006.origins[0].id` = project UUID. **This is wrong.** Verified in demo688 (v3.14.0): `issue:updated` eventData has only `properties` + `basicInfoChanges`, NO `relations` field. Result: 46/46 logs had `project_uuid: ""` and the issue_map cache stayed at 0 entries.

**Observed event payload structures (demo688 v3.14.0):**
- **IssueCreated**: `relations.field006.additions[0].id` = project UUID (may work — but if no `issue:created` fires for pre-existing issues, the cache stays empty)
- **IssueUpdated**: NO `relations` field — only `issueID` + `properties` + `basicInfoChanges`
- **IssueStatusChanged**: NO `relations` — only `issueID` + `oldStatus`/`newStatus`
- **IssueDeleted**: NO `relations` — only `issueID` + `teamID` + `name`

**Multi-path extraction strategy** — try all of these in order, don't rely on `relations` alone:

```typescript
function extractProjectUUIDMulti(data: any, ctx: any, raw: any): string {
  // Path 1: data.relations (works for some events, not all)
  const fromRelations = extractProjectFromRelations(data)
  if (fromRelations) return fromRelations

  // Path 1b: properties.field006 (issue "belongs to project" field)
  // IssueUpdated properties may carry project association changes
  try {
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
  } catch {}

  // Path 2: eventContext fields
  for (const k of ['projectID', 'projectUUID', 'project_uuid']) {
    if (ctx?.[k]?.length >= 12) return ctx[k]
  }

  // Path 3: eventData direct fields
  for (const k of ['projectUUID', 'project_uuid', 'project', 'projectID']) {
    if (data?.[k]?.length >= 12) return data[k]
  }

  // Path 4: raw event top-level
  for (const k of ['projectUUID', 'project_uuid', 'project', 'projectID']) {
    if (raw?.[k]?.length >= 12) return raw[k]
  }
  return ''
}
```

**Fallback**: entity storage KV cache (`issueID → projectUUID`) populated on `issue:created`. **Caveat**: cache is empty for issues that existed before plugin installation — if no `issue:created` fires, updated/status-changed/deleted events for those issues will have empty `project_uuid`.

### Skip empty project_uuid in writeLog — prevent dirty data

When `normalizeProjectUUID()` returns empty (all extraction paths failed, no cache hit, no `data.projectID`), do NOT silently write a log record with `project_uuid: ''`. Such records can never be queried by project and pollute the entity store.

```typescript
async function writeLog(params: { ... }) {
  if (!params.projectUUID) {
    Logger.info(`[OpLog] skip write: missing project_uuid, eventID=${params.eventId}, type=${params.eventType}`)
    return
  }
  // ... proceed with idempotency check + write ...
}
```

### Dirty data cleanup — when empty project_uuid records accumulate (v1.1.8)

When a bug causes thousands of records with `project_uuid: ""` (pre-fix data from before the empty guard was added), they can never be queried and pollute the entity store. Add a cleanup endpoint and expose it via the frontend diagnostic panel:

```typescript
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

**When to use**: After deploying a fix for empty project_uuid, run cleanup once to delete accumulated dirty data (e.g., 19993 records with `project_uuid: ""`). Verify with `op-log-debug` that `distribution` no longer shows `"(empty)"` entries.

See `references/project-uuid-normalization.md` → "Dirty Data Cleanup" for the full pattern including frontend integration.

### Event Handler OPFetch Pattern — Entity Storage First

When event handlers need to resolve entity relationships (e.g., issueID → projectUUID for `issue:updated` events that don't include project info):

1. **Primary (and likely only reliable): entity storage KV cache** — on `issue:created`, cache `issueID → projectUUID` in a dedicated KV entity. On `issue:updated`/`issue:status-changed`/`issue:deleted`, do O(1) `entity.get(key)` lookup.
   - Key: `issueID` (already ASCII-safe UUID, just sanitize with `.replace(/[^a-zA-Z0-9_]/g, '_')`)
   - Value: `{ issue_uuid, project_uuid, issue_title, updated_at }`
   - This works because entity storage is local to the plugin and doesn't require network calls.
2. **Fallback (unverified in event context): ones-project API** — `OPFetch('/project/api/ones-project/team/{tuid}/tasks/{issueID}')` to resolve project_uuid. May silently fail in event handler context.
3. **Never use**: `items/graphql`, `items`, `tasks`, `members` under `/project/api/project/` — all 404 from backend.

This is critical because `issue:updated` event payloads may lack the project UUID entirely (no `relations`, no direct field). Without a resolution mechanism, all updated events get `project_uuid: ""`.

**v1.1.8 update**: The OPFetch reverse lookup was added to `resolveProjectFromIssue` as a cache-miss fallback. See `references/project-uuid-normalization.md` → "OPFetch Reverse Lookup" section for the full implementation and diagnostic interpretation. **Status: unverified** — if OPFetch works in event handlers, this resolves the empty-project_uuid problem for pre-existing issues. If it silently fails, the function returns `''` and writeLog skips the record (no dirty data). Check Logger.error output for "OPFetch resolveIssue failed" to determine which case applies.

### Raw Event Capture Pattern — diagnose unknown payload structures

When event payloads don't match documented structure, capture raw payloads to entity storage for offline inspection. This is the only way to see the actual field names when OPFetch is broken and you can't inspect payloads via API calls.

```typescript
const rawDump = storage.entity('op_log_raw_dump')
const MAX_DUMP = 10

async function captureRawEvent(evt: any): Promise<void> {
  const safe = JSON.stringify(evt?.raw || evt || {}).substring(0, 4000)
  const key = `raw_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
  await rawDump.set(key, {
    event_id: evt?.eventID || '',
    event_type: evt?.raw?.eventType || '',
    team_uuid: evt?.teamUUID || '',
    timestamp: evt?.timestamp || Date.now(),
    raw_payload: safe,
  })
  // Keep only last MAX_DUMP entries (cleanup old)
  const all = await qAll(rawDump)
  if (all.length > MAX_DUMP) {
    all.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0))
    for (let i = 0; i < all.length - MAX_DUMP; i++) {
      try { await rawDump.delete(all[i]._key) } catch {}
    }
  }
}
```

Expose captured payloads via the debug endpoint:

```typescript
// In debugOpLogs handler:
const rawAll = await qAll(rawDump)
return { body: {
  // ... existing fields ...
  raw_events: rawAll.slice(-5).reverse().map(d => ({
    event_id: d.event_id, event_type: d.event_type,
    raw_payload: d.raw_payload,  // ← inspect this to find the real field name
  })),
}}
```

**Workflow**: deploy → trigger an event → call debug endpoint from browser console → inspect `raw_events[].raw_payload` JSON → identify which field carries projectUUID → update `extractProjectUUIDMulti()` accordingly.

### Entry-level raw payload capture — `captureRawPayload()` (v1.1.6 evolution)

The `captureRawEvent()` pattern above is called **after** `parseEvent()`, so if `parseEvent()` throws, no raw dump is captured. When debugging "events not reaching plugin," you need to distinguish three failure modes:

1. Event never entered the handler (platform subscription issue)
2. Event entered handler but `parseEvent()` failed
3. Event parsed but `writeLog()` failed

**`captureRawPayload(eventType, payload)`** is called at the **first line of every handler**, BEFORE `parseEvent()`:

```typescript
async function captureRawPayload(eventType: string, payload: any): Promise<void> {
  try {
    const safe = JSON.stringify(payload || {}).substring(0, 4000)
    const key = `raw_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
    await rawEventDump.set(key, {
      event_id: payload?.eventID || payload?.body?.eventID || '',
      event_type: eventType,   // ← passed as argument, not extracted from payload
      team_uuid: payload?.body?.eventContext?.teamID || payload?.eventContext?.teamID || '',
      raw_payload: safe,
      timestamp: Date.now(),
    })
    // cleanup old entries (same as captureRawEvent)
    const all = await qAll(rawEventDump)
    if (all.length > MAX_RAW_DUMP) {
      all.sort((a: any, b: any) => (a.timestamp || 0) - (b.timestamp || 0))
      for (let i = 0; i < all.length - MAX_RAW_DUMP; i++) {
        try { await rawEventDump.delete(all[i]._key) } catch {}
      }
    }
  } catch (e: any) {
    Logger.error(`[OpLog] captureRawPayload failed: ${e?.message || e}`)
  }
}

// Every handler starts with this line:
export async function onIssueUpdated(payload: any) {
  await captureRawPayload('ones:project:issue:updated', payload)
  const evt = parseEvent(payload)  // ← if this throws, we still have the raw dump
  // ...
}
```

**Key differences from `captureRawEvent`**:
- `eventType` is passed as an argument (not extracted from the parsed event) — so it's always correct even if the payload structure is unexpected
- Called BEFORE `parseEvent()`, not after — captures the truly raw payload
- The `event_id` extraction checks both `payload.eventID` and `payload.body.eventID` (the `PluginRequest<Event>` wrapper)

**Interpretation**: After deploying, call `GET /op-log-debug` and check `raw_events`:
- `raw_events` empty → events never reached the handler (subscription not registered)
- `raw_events` has entries but `total` is 0 → handler ran but `writeLog()` failed (check Logger.error)
- `raw_events` has entries and `total > 0` but page is empty → query/filter issue

### Simulate event API — test handler→storage without platform events

When platform event subscription is suspected, create a `POST` endpoint that constructs a synthetic event payload and calls the handler directly:

```yaml
# plugin.yaml
apis:
  - type: external
    methods: [POST]
    url: /team/:teamUUID/op-log-simulate
    function: simulateIssueUpdated
```

```typescript
export async function simulateIssueUpdated(request: PluginRequest): Promise<PluginResponse> {
  try {
    const { teamUUID } = extractFromUrl(request)
    const ts = Date.now()
    const payload = {
      body: {
        eventID: `simulate_${ts}`,
        eventType: 'ones:project:issue:updated',
        timestamp: ts,
        eventContext: { teamID: teamUUID, triggerUserID: 'test_user' },
        eventData: {
          issueID: 'FjgzgkEGlPEmuVZo',
          projectID: 'FjgzgkEG6WBntbZ9',
          properties: {
            field004: {
              oldValue: { stringValue: 'old_user' },
              newValue: { stringValue: '9UF9EBhh' },
            },
          },
        },
      },
    }
    const result = await onIssueUpdated(payload)  // ← call handler directly
    const all = await qAll(opLog)
    return { body: { success: true, eventID: payload.body.eventID, total: all.length } }
  } catch (e: any) {
    return { body: { success: false, error: e?.message || String(e), stack: e?.stack } }
  }
}
```

**Interpretation**:
- Simulate succeeds + page shows log → handler/storage normal, problem is platform event subscription
- Simulate fails → handler or storage has a code bug (check error in response)

### Three-stage event diagnostics workflow

When "events not reaching plugin" is the suspected issue, debug in this order — each stage isolates one layer:

| Stage | Endpoint | Tests | If fails |
|-------|----------|-------|----------|
| 1 | `GET /op-log-test` | Entity storage write+read directly (bypass handler) | Storage or API header issue |
| 2 | `POST /op-log-simulate` | Handler→storage chain (bypass event subscription) | Handler code bug |
| 3 | Real event trigger + check plugin event page | Platform event subscription/registration | Subscription not registered — try uninstall+reinstall |

**Stage 3 verification**: After triggering a real operation (e.g., updating an issue), check the plugin management page → Events tab:
- No event records at all → subscription not registered (upgrade may not refresh subscriptions — try uninstall+reinstall)
- Failed records → handler threw an error (check the error in event detail)
- Successful records but log page empty → query/filter issue (return to Stage 1)

### Diagnostic result interpretation matrix (v1.1.7→v1.1.8)

After running the three-stage diagnostics, interpret results with this matrix:

| op-log-test | op-log-simulate | op-log-debug raw_events | op-log-debug total/distribution | Conclusion |
|-------------|-----------------|------------------------|----------------------------------|------------|
| ✅ | ✅ | has entries | total > 0, real UUIDs | Everything works. If page still empty → frontend query/filter issue |
| ✅ | ❌ 500 | has entries | total = 0 | Handler code bug — check simulate error response for stack trace |
| ✅ | ✅ | has entries | total = 0, distribution `"(empty)": N` | **project_uuid extraction failing** — events reach handler but projectUUID can't be resolved → see OPFetch Reverse Lookup in `project-uuid-normalization.md` |
| ✅ | ✅ | empty | total = 0 | Events not reaching handler → subscription not registered, try uninstall+reinstall |
| ❌ | — | — | — | Entity storage or API header (`Ones-Plugin-Id`) issue |

**Key insight**: The v1.1.7 diagnostic results revealed that `raw_events` had 5 entries (events DO reach handler) but `distribution: {"(empty)": 19993}` showed project_uuid was empty. Root cause was NOT event subscription — it was that `issue:updated` eventData lacks projectID and the issueMap cache was empty. Without the three-stage pipeline, this would have been misdiagnosed as "events not reaching plugin."

**Always check `distribution` in op-log-debug** — it tells you whether the problem is "no data written" vs "data written with wrong/empty project_uuid." The `raw_events` field tells you whether events reached the handler at all. These two fields together pinpoint the exact failure layer.

### Frontend version identification — confirm which version the page actually loads

After upgrading a plugin, the platform plugin list may show the new version, but the project page iframe can still load the **old version's entry** (confirmed v1.1.6: plugin list showed 1.1.6, but iframe still requested `/dev_853h6opy/1.1.5/modules/...`). Without version identification, you waste cycles debugging "fix didn't work" when the fix was never loaded.

**Two-layer version identification**:

```typescript
// Frontend (web/src/modules/*/index.tsx)
const FRONTEND_VERSION = '1.1.7'
console.log(`[OpLog] frontend version: ${FRONTEND_VERSION}`)
// Attach to API requests as query param for HAR verification
params.set('client_version', FRONTEND_VERSION)
```

```typescript
// Backend — return version in debug endpoint
const BACKEND_VERSION = '1.1.7'
return { body: { backend_version: BACKEND_VERSION, total: all.length, ... } }
```

If browser console shows old version → component entry not refreshed (see "Upgrade doesn't refresh component entry" below).

### Frontend embedded diagnostic panel — one-click three-stage diagnostics

Instead of asking the user to manually call diagnostic endpoints from browser console, embed a diagnostic button in the plugin UI:

```typescript
// callApiPost for POST diagnostic endpoints (simulate)
async function callApiPost<T = any>(url: string): Promise<T> { /* same as callApi but xhr.open('POST', ...) */ }

// Diagnostic function — calls test → simulate → debug in sequence, displays inline
async function runDiagnostics() {
  // Stage 1: GET /op-log-test (storage write+read)
  // Stage 2: POST /op-log-simulate (handler→storage chain)
  // Stage 3: GET /op-log-debug (overview incl. raw_events)
  // Each step: push {name, status: 'ok'|'error', data|error}
  // After: loadLogs() to refresh list
}
```

Toolbar gets a diagnostic button; results render as ✅/❌ + JSON in a collapsible panel. HAR automatically captures all three calls.

### Upgrade doesn't refresh component entry — plugin list updated but page loads old version

**Symptom**: Plugin management page shows new version (e.g. 1.1.6), but project page iframe still requests old version entry (`/dev_853h6opy/1.1.5/modules/...`). New diagnostic endpoints return 404.

**Fix sequence** (try in order):
1. Exit project page and re-enter (forces iframe reload).
2. Browser hard refresh / clear site cache.
3. **Remove the plugin component from the project and re-add it** — forces component instance to rebind to current version. Most reliable fix.
4. Re-capture HAR, confirm iframe src contains new version number.
5. If still old after re-adding → uninstall plugin entirely and reinstall fresh.

**Do NOT** continue debugging until version identification confirms correct version is loaded. All v1.1.6 diagnostic findings were invalid because the page was running v1.1.5.

### Debug-phase throw-not-swallow

During debugging, change `writeLog()` catch from silent to `throw e`:

```typescript
async function writeLog(params: { ... }) {
  try {
    // ... write logic ...
  } catch (e: any) {
    Logger.error(`[OpLog] writeLog 失败: ${e?.message || e}\n${e?.stack || ''}`)
    throw e  // ← debug phase: let platform event records show the failure reason
  }
}
```

This makes failures visible in the plugin event page's failure records, and may trigger platform retry. Restore to silent catch (remove `throw e`) once stable.

### parseEvent should return ctx and raw for downstream extraction

The `parseEvent()` helper should return not just `data` (eventData) but also `ctx` (eventContext) and `raw` (full event object), because projectUUID may live in any of these three layers:

```typescript
function parseEvent(payload: any) {
  // ... existing body parsing ...
  const ctx = evt?.eventContext || {}
  return {
    eventID, teamUUID, userUUID, timestamp,
    data: evt?.eventData || {},
    ctx,    // ← eventContext — may have projectID
    raw: evt,  // ← full event — may have projectUUID at top level
  }
}
```

### Diagnostic Endpoint Pattern — Test OPFetch Reachability

When OPFetch calls silently fail, create a dedicated diagnostic API endpoint to test which paths are reachable from the current context:

```yaml
# plugin.yaml
apis:
  - type: external
    methods: [GET]
    url: /team/:teamUUID/opfetch-test
    function: opfetchTest
```

```typescript
// backend/src/index.ts
export async function opfetchTest(request: PluginRequest): Promise<PluginResponse> {
  const results: any = { tests: [] }
  const { teamUUID } = extractFromUrl(request)
  // Test each candidate OPFetch path
  for (const [name, path] of [
    ['ones-project/members', `/project/api/ones-project/team/${teamUUID}/members?limit=5`],
    ['project/members', `/project/api/project/team/${teamUUID}/members?limit=5`],
    ['ones-project/tasks/ID', `/project/api/ones-project/team/${teamUUID}/tasks/{knownIssueID}`],
  ]) {
    try {
      const resp: any = await OPFetch(path, { method: 'GET', teamUUID })
      results.tests.push({ name, status: 'ok', sample: JSON.stringify(resp).substring(0, 500) })
    } catch (e: any) {
      results.tests.push({ name, status: 'error', error: e?.message || String(e) })
    }
  }
  return { body: results }
}
```

Call from browser console:
```javascript
fetch('/project/api/project/team/{teamUUID}/opfetch-test', {
  headers: { 'Ones-Plugin-Id': '{app_id}' }
}).then(r => r.json()).then(d => JSON.stringify(d))
```

This tests OPFetch from **API handler context**. If a path works here but not in event handlers, the difference is the execution context, not the path itself.

## ONESQL — FetchAsAdmin + OAuth config (the working pattern)

⚠️ **API path for direct OpenAPI testing**: `/openapi/v3alpha/onesql/query` (NOT v2 — v2 returns 404 on demo688 v7.15).

⚠️ **`FetchAsAdmin` from `@ones-op/fetch` is the correct approach** for calling ONESQL from plugin backend. It works when `oauth` is configured correctly in `plugin.yaml` — see `references/onesql-openapi-auth.md` for the complete pattern.

⚠️ **User session token (Ones-Auth-Token) CANNOT be used as OAuth Bearer token** — OpenAPI returns `401 NotActive`. A valid organization credential access_token (`CN-` prefix) is required for direct API calls (without FetchAsAdmin).

### ⚠️ Two critical `plugin.yaml` oauth configuration rules

**Rule 1: `oauth` MUST be a top-level key, NOT nested under `service:`**

```yaml
# ✅ CORRECT — oauth at top level
service:
  app_id: xxx
  version: 0.4.1
  # ...

oauth:
  type:
    - admin
  scope:
    - read:project:issue

modules:
  # ...
```

```yaml
# ❌ WRONG — oauth under service → platform ignores → OauthType.NotSupport
service:
  app_id: xxx
  oauth:
    type: [admin]
    scope: [read:project:issue]
```

**Rule 2: `read:onesql:query` is NOT a valid scope — do NOT declare it**

The official scope list (https://developer.ones.cn/zh-CN/docs/abilities/openapi/scope) has NO ONESQL-specific scope. Declaring `read:onesql:query` causes `upload_opk` to fail with `Unsupported oauth.scope: read:onesql:query`. Use `read:project:issue` for `FROM issue` queries.

### Backend implementation — `FetchAsAdmin`

```typescript
import { FetchAsAdmin } from '@ones-op/fetch'

async function executeOnesql(teamUUID: string, query: string, variables: unknown[] = []) {
  const res = await FetchAsAdmin('/openapi/v3alpha/onesql/query', {
    method: 'POST',
    params: { teamID: teamUUID },
    data: { query, variables },
  })
  return res?.data
}
```

- **★ Path MUST be `/openapi/v3alpha/onesql/query` (full path)** — NOT `/onesql/query`. The compiled `baseUrlFetch` interceptor only sets `config.baseURL = origin` (e.g., `https://demo688.ones.pro`), it does NOT append `/openapi/v2`. Passing `/onesql/query` results in `https://demo688.ones.pro/onesql/query` → 404 page not found. Verified: v0.4.1 (short path → 404) → v0.4.2 (full path → 200 ✅).
- Do NOT use `getOpenApiToken` (crashes with `loadingManage not found` in some environments)
- Do NOT use `OPFetch` with `/openapi/` paths (routes internally → 404)
- Do NOT use `/project/api/project/team/${teamUUID}/onesql/execute` (returns 404)
- Do NOT manually construct `https://${host}/openapi/...` URLs
Using internal API paths like `/project/api/project/team/{teamUUID}/onesql/execute` returns 404. ONESQL has **no internal API path** — it is exclusively an OpenAPI endpoint requiring OAuth Bearer token authentication.

### ONESQL syntax — NOT standard SQL

ONESQL uses `uid(fieldUUID)` to access fields, not bare column names:
```sql
-- ✅ Correct ONESQL syntax
select uid(uuid, field001 as summary, field007.uuid, field007.name) from issue limit 0, 50

-- ❌ Wrong — standard SQL field names don't work
SELECT title, assignee FROM issue LIMIT 50
```

Key syntax points:
- `select uid(fieldUUID[.subField] as alias, ...) from issue`
- `WHERE uid(field004) IN (uid('user_uuid'))` — constants must be wrapped in `uid()`
- `LIMIT offset, size` — NOT `LIMIT N`, NOT `LIMIT N OFFSET M`
- Pagination uses `v$cursor > ''` for cursor-based paging
- Functions: `currentUser()`, `DepartmentOf()`, `RolesOf()`, `now(-1d)`, `StartOfWeek(-1)`, `EndOfMonth(+15d)`

**Field UUIDs**: ONESQL requires actual field UUIDs (like `field004`, `field013`), not semantic names.

### Post-deploy OAuth refresh

After changing `oauth` scope in `plugin.yaml`, `upgrade` succeeds but OAuth may not refresh automatically. If `OauthType.NotSupport` persists after deploy, try **uninstall + reinstall** to force re-authorization.

### ⚠️⚠️ Repeated upgrades can break OAuth association

After multiple consecutive upgrades (5+ in a row), the OAuth client-organization relationship can break, producing:

```json
{
  "error": "ONESQL 查询失败",
  "message": "call API failed: url=http://oauth-api-service/token, status=500, body={\"error\":\"<missing relation between oauth client and organization>\"}"
}
```

**This is NOT a code bug** — it's platform state corruption from too many rapid upgrades. The fix is to **uninstall the plugin completely and reinstall fresh**, which rebuilds the OAuth client-organization association.

**Verified case (BI dashboard v0.4.2→v0.4.8)**: v0.4.2 worked (HAR showed 200 + data). After 6 consecutive upgrades (v0.4.3 through v0.4.8), `missing relation between oauth client and organization` appeared. Each individual upgrade succeeded (`{"data":true}`), but the OAuth association degraded over repeated upgrades.

**Prevention**: Avoid deploying more than 2-3 consecutive upgrades without verifying the previous one works. If you need to iterate rapidly during debugging, consider using `op invoke run` locally instead of remote deployment.

### ⚠️ FetchAsAdmin response has circular references — cannot JSON.stringify

`FetchAsAdmin` returns an axios response object. `JSON.stringify(res)` throws `Converting circular structure to JSON` because of `res.request.socket._httpMessage` circular reference.

```typescript
// ❌ Wrong — throws "Converting circular structure to JSON"
Logger.info(`ONESQL raw: ${JSON.stringify(res)}`)

// ✅ Correct — extract res.data first, then serialize
const resData = res?.data
Logger.info(`ONESQL result=${resData?.result}, keys=${resData?.data ? Object.keys(resData.data).join(',') : 'null'}`)

// ✅ For debugging — safe extraction
const debug = {
  status: res?.status,
  onesqlResult: res?.data?.result,
  innerKeys: res?.data?.data ? Object.keys(res.data.data) : null,
  // Extract preview safely, field by field
  innerDataPreview: (() => {
    try {
      const safe = {}
      for (const k of Object.keys(res?.data?.data || {})) {
        const v = res.data.data[k]
        safe[k] = Array.isArray(v) ? `array[${v.length}]` : JSON.stringify(v)?.substring(0, 300)
      }
      return safe
    } catch { return null }
  })(),
}
Logger.info(`ONESQL debug: ${JSON.stringify(debug)}`)
```

### ONESQL return format — multiple shapes to handle

ONESQL returns different response structures depending on query type:

**Row query** (`select ... from issue limit 0, 50`):
```json
{
  "result": "SUCCESS",
  "data": {
    "data": [{ "type": "item", "item": { "uuid": "...", "title": "..." } }],
    "page_info": { "has_more": false, "end_cursor": "" }
  }
}
```

**Aggregation query** (`select count(*) as count from issue`):
```json
{
  "result": "SUCCESS",
  "data": {
    "data": [{ "type": "aggregation", "aggregation": { "count": 42 } }]
  }
}
```

**Parsing function** (handles both):
```typescript
function parseOnesqlRows(res: any): any[] {
  const innerData = res?.data?.data
  let rawRows: any[] = []
  if (innerData) {
    if (Array.isArray(innerData.data)) rawRows = innerData.data
    else if (Array.isArray(innerData)) rawRows = innerData
    else if (innerData.aggregation) rawRows = [innerData.aggregation]
  }
  if (rawRows.length > 0 && rawRows[0]?.type === 'item')
    return rawRows.filter(r => r.type === 'item').map(r => r.item || {})
  if (rawRows.length > 0 && rawRows[0]?.type === 'aggregation')
    return rawRows.map(r => r.aggregation || {})
  return Array.isArray(rawRows) ? rawRows : []
}
```

**⚠️ Aggregation queries may return empty `rows: []` with `total: 0`** even when data exists, if the parsing logic only checks for `type: "item"` and doesn't handle `type: "aggregation"`. This was the BI dashboard v0.4.2 issue: query returned 200 + `query_time_ms: 7` but `rows: []` because the parser didn't recognize the aggregation format.

### Error handling — don't swallow ONESQL errors

```typescript
// ✅ Return detailed error info for debugging
catch (e: any) {
  Logger.error('[BI] biQuery error:', e?.response?.data || e?.message || e)
  return {
    body: {
      error: 'ONESQL 查询失败',
      message: e?.message || String(e),
      detail: e?.response?.data || null,
    },
    statusCode: 500,
  }
}

// ❌ Don't swallow — hides 401/403/scope/SQL errors
catch (e) { return { rows: [], total: 0 } }
```

### Fallback when ONESQL/auth is unavailable

1. **GraphQL via browser fetch** (DCP-verified working): `POST /project/api/project/team/{teamUUID}/items/graphql` supports `buckets` aggregation. Uses user cookies, no OAuth needed.
2. **Frontend fetch → backend sync** — browser `fetch` carries user cookies and can access all ONES page APIs.

**Design rule**: For any plugin that needs data aggregation, implement ONESQL as the preferred path but always include a GraphQL or frontend-fetch fallback.

See `references/onesql-openapi-auth.md` for the complete debugging matrix (historical failed approaches and why FetchAsAdmin works where they don't), direct OpenAPI testing with org credentials, and full syntax reference.

## Task UUID Format

`tasks/add3` `uuid` field must be exactly 16 alphanumeric characters. Uses:
```ts
const taskUuid = Array.from({length: 16}, () =>
  '0123456789abcdefghijklmnopqrstuvwxyz'[Math.floor(Math.random() * 36)]
).join('')
```

Longer UUIDs (like `${reviewUuid}_${timestamp}`) return `InvalidParameter.Task.UUID.InvalidLength` (400).

## Ability Version Must Match `ability_version.json`

**Failure**: `npx op packup` fails at "Checking ability relate module" with:
```
The "path" argument must be of type string. Received undefined
```

**Root cause**: Ability `version` fields in `plugin.yaml` don't match any entry in `node_modules/@ones-op/rc-cli/template/cli-ability-template/ability_version.json`.

The available ability versions are fixed by the RC CLI version:

| Ability Type | Available Versions |
|---|---|
| `ProjectCustomComponent` | `1.0.0` |
| `SidebarMenu` | `1.0.0` |
| `CustomPermission` | `1.0.0` |
| (others) | `1.0.0` |

**Fix**: Set ability versions to `1.0.0` regardless of your plugin version:

```yaml
# ❌ Wrong — version bumped alongside plugin version
abilities:
  - id: dcp-project-component
    version: 1.11.11   # ← doesn't exist in ability_version.json
    abilityType: ProjectCustomComponent

# ✅ Correct — locked at 1.0.0
abilities:
  - id: dcp-project-component
    version: 1.0.0
    abilityType: ProjectCustomComponent
```

**Prevention**: When using `sed` to bump plugin version numbers, ensure it only targets the `service.version` field and module `version` fields, NOT ability `version` fields. Abilities should stay at `1.0.0` permanently.

**Verification**: Check `ability_version.json` (`find node_modules/@ones-op/rc-cli -name ability_version.json`) for supported versions.

## execute_code + read_file → write_file 文件腐蚀陷阱

`hermes_tools.read_file()` 返回的 content **包含行号前缀**（格式 `"1234|代码内容\n"`）。如果在 `execute_code` 中用 `read_file` 读取文件内容，再用 `write_file` 写回，**行号前缀会被写入文件**，导致整个文件被腐蚀（每行开头多出 `NNNN|`）。

**实际案例**：用 `execute_code` 读取 `.tsx` 文件、处理内容后用 `write_file` 写回。`read_file` 的返回值 `"1234|代码内容"` 被当作实际内容写入，结果 1553 行全部带行号前缀，TypeScript 编译报 800+ 个语法错误。

**修复方法**：用正则去除行号前缀：

```python
import re
with open(path, 'r') as f:
    lines = f.readlines()
fixed = [re.sub(r'^\d{1,4}\|', '', line) for line in lines]
with open(path, 'w') as f:
    f.writelines(fixed)
```

**预防**：
- 在 `execute_code` 中用 `read_file` 读取的内容，**必须去除行号前缀**后再使用
- 或者直接用 Python `open()` 读取文件，不经过 `hermes_tools.read_file`
- 写回时用 Python `open()` 写入，不用 `hermes_tools.write_file`（后者不添加行号，但如果 content 来源带行号就会腐蚀）

## patch 工具大块替换 → `\n` 转义腐蚀

`patch` 工具替换大段多行文本时，`new_string` 中的 `\n` 可能变成**字面量 `\\n`** 写入文件（而非实际换行），导致整段代码变成一行，TypeScript 编译报数百个语法错误。

**实际案例**：用 `patch` 替换 `.tsx` 文件末尾 100+ 行的组件代码，`new_string` 中的换行全部变成 `\\n`，文件从 1553 行变成 1 行带 `\\n` 的超长行。

**修复方法**：用 `execute_code` + Python `open()` 直接操作文件内容（注意用 `open()` 不是 `read_file`）：

```python
import re
with open(path, 'r') as f:
    content = f.read()
# 找到腐蚀点，替换为正确内容
corrupt_start = content.find('              )\\n')
if corrupt_start >= 0:
    new_content = content[:corrupt_start] + correct_replacement
    with open(path, 'w') as f:
        f.write(new_content)
```

**预防**：
- 大段多行替换（>50 行）优先用 `write_file` 整体重写，或用 `execute_code` + Python `open()` 操作
- `patch` 适合小范围精确替换（<20 行），大块替换容易触发转义问题
- 替换后立即 `read_file` 验证目标区域，确认换行符正确

**安全模式**：`execute_code` 中处理文件的标准做法：

```python
# ✅ 安全：直接用 Python open()
with open(path, 'r') as f:
    content = f.read()
# ... process content ...
with open(path, 'w') as f:
    f.write(new_content)

# ❌ 危险：read_file 返回带行号的内容
result = read_file(path, offset=1, limit=2000)
content = result['content']  # ← 包含 "1234|..." 行号前缀
write_file(path, content)    # ← 行号被写入文件，腐蚀！
```

## 大规模 JSX 块重排 — execute_code + sed 提取 + write_file 重组

当需要在大型 TSX 文件中**移动整个渲染区块**（如把 IIFE 从一个位置移到另一个位置、提取子块为独立组件）时，`patch` 工具容易丢行或转义腐蚀。可靠模式是用 `execute_code` + `sed -n` 提取各区块，然后用 `write_file` 整体重组：

```python
from hermes_tools import terminal, write_file

# 1. 用 sed 按行号提取各区块
r1 = terminal("sed -n '1,1117p' /path/file.tsx")      # 区块A（IIFE之前）
r2 = terminal("sed -n '1118,1366p' /path/file.tsx")   # 区块B（IIFE）
r3 = terminal("sed -n '1368,1461p' /path/file.tsx")   # 区块C（整改项）
r4 = terminal("sed -n '1462,$p' /path/file.tsx")      # 区块D（preview等）

# 2. 从区块B中删除要提取的子块（如评审意见汇总）
iife_lines = r2['output'].split('\n')
# 找到并删除指定行范围的子块
new_iife_lines = iife_lines[:162] + iife_lines[188:]  # 删除 lines 163-188

# 3. 创建新的独立区块（如评审意见汇总 card）
new_block = """{/* 评审意见汇总 */}
{(isResolutionMode || canPublish) && reviewers.length > 0 && ( ... )}"""

# 4. 按新顺序重组
new_content = (r1['output'].rstrip() + '\n' + new_block + '\n' 
               + r3['output'].rstrip() + '\n\n' 
               + '\n'.join(new_iife_lines).rstrip() + '\n' 
               + r4['output'].lstrip('\n'))

# 5. 一次性写入
write_file("/path/file.tsx", new_content)
```

**适用场景**：整块移动 >50 行的渲染逻辑、提取共享子块为独立 card、调整页面区块顺序。

**不适用场景**：小范围精确替换（<20 行）——继续用 `patch`。

**注意事项**：
- `cat` 输出可能被截断（文件 >1000 行时），用 `sed -n` 按区块提取更可靠
- 重组后立即用 `grep -n` 验证关键标记位置（如 `ChecklistPanel`、`整改工作项`、`previewLoading`）
- 如果重排涉及变量引用顺序变化（如 `canPublish` 在 `issues` 之前/之后定义），用 `search_files` 搜索所有引用确认无遗漏

## patch 工具替换大组件 → 重复声明语法错误

用 `patch` 替换整个 React 组件函数体时，如果 `old_string` 从组件声明行的**下一行**开始（只包含函数体内容），而 `new_string` 包含了完整的组件声明行，结果会生成**两行组件声明**：

```tsx
// patch 后文件中出现：
const ReviewersPanel: React.FC<...> = ({ data, editable }) => {   // ← 旧声明没被替换掉
  const ReviewersPanel: React.FC<...> = ({ data, editable }) => { // ← 新声明插入
    const reviewers = data.reviewers || []
    // ...
```

**症状**：`npx op packup` 前端编译报 `Unexpected token (NNNN:0)`，Babel SyntaxError 指向重复声明行。

**修复**：删除多余的声明行，确保文件中只有一份 `const Foo = ...` 声明。

**预防**：
- 替换整个组件时，`old_string` **必须包含组件声明行** `const Foo: React.FC<...> = ({ ... }) => {`
- `new_string` 也以同样的声明行开头
- 替换后立即用 `read_file` 检查目标区域，确认没有重复声明
- 大组件替换（>100行）优先用 `write_file` 整体重写整个文件，避免 `patch` 的匹配偏差

**实际案例（v1.15.0）**：替换 `ReviewersPanel` 组件（120+行），`old_string` 从函数体第一行开始而非声明行，导致编译失败。修复后还需检查组件结尾的 `}` 缩进——如果 `new_string` 内部用了额外缩进层级，结尾的 `}` 也需要调整到正确缩进。

## 自动部署 — API 直推升级（替代百度网盘中转）

手动上传 OPK 到百度网盘→用户下载→管理后台上传的流程可以完全自动化。ONES 管理后台的插件升级本质是 3 个 HTTP API 调用。

### 升级 API 链路（从 HAR 逆向）

```
1. POST /project/api/project/auth/login
   Body: {"email":"...", "password":"..."}
   → Response header: Ones-Auth-Token: <JWT>
   → Set-Cookie: ones-lt=<JWT>; ones-uid=<user_uuid>

2. POST /project/api/project/team/{team_uuid}/plugin/upload_opk
   Headers: Ones-Auth-Token, Ones-Check-Id: {team_uuid}, Ones-Check-Point: team, Ones-Plugin-Id: built_in_apis
   Body: multipart/form-data — file=@opk文件, organization_uuid={org_uuid}
   → Response: {"data":{"instance_uuid":"gieJW9p2","new_version":"1.26.8","is_upgrade":true,...}}

3. POST /project/api/project/team/{team_uuid}/plugin/upgrade
   Headers: 同上 + Content-Type: application/json
   Body: {"instance_uuid":"<从step2获取>"}
   → Response: {"data":true}
```

### 关键细节

- **认证**：`Ones-Auth-Token` header（JWT，~1016 字符）+ cookies（`ones-lt`, `ones-uid`）。HAR 导出时 cookies 被排除，需通过登录 API 获取。
- **upload_opk 必须带 cookies**：`-b cookies.txt`，仅 token 不够。
- **同版本重复上传返回 400**：`{"code":400,"errcode":"PluginInstanceUploadFailure.PluginAlreadyInstall"}`。升版本号即可。
- **`Ones-Plugin-Id: built_in_apis`** 是固定值（管理后台内置 API），不是你的插件 app_id。
- **Hermes 内容过滤器**会把代码中的 token/密码字符串替换为 `***`。写凭证文件用 Python `open()` 而非 write_file/terminal heredoc。

### 部署脚本

项目内 `scripts/deploy.sh` + `scripts/.env`（gitignored）实现了上述流程。

使用方式：
```bash
# scripts/.env 内容（用 Python 写入避免内容过滤）：
# ONES_BASE_URL=https://xxx.ones.pro
# ONES_EMAIL=xxx@xxx.com
# ONES_PASSWORD=xxx
# ONES_TEAM_UUID=xxx
# ONES_ORG_UUID=xxx

./scripts/deploy.sh "DCP评审中心_v1.26.8.opk"
```

脚本模板见 `templates/deploy.sh`。

### 新发版流程（自动部署版）

```bash
# 1. 改版本号
# config/plugin.yaml: version: 1.26.x

# 2. 构建
ps aux | grep -E 'tsserver|typescript-language' | grep -v grep | awk '{print $2}' | xargs -r kill
npx op packup --bump no-modify 2>&1 | tail -15

# 3. 自动部署（替代百度网盘上传）
./scripts/deploy.sh "DCP评审中心_v1.26.x.opk"

# 4. Git 提交推送
git add -A && git commit -m "v1.26.x: 描述" && git push origin main
```

百度网盘上传仍可作为备份手段（`bypy upload`），但不再是必要步骤。

### HAR → API 自动化通用方法

从 HAR 中提取 API 模式实现自动化的步骤：
1. 让用户录制 HAR（开发者工具 → Network → Preserve log → 手动操作 → 导出）
2. `python3 -c "import json; ..."` 解析 HAR entries，筛选 POST 请求和含关键词的 URL
3. 逐条检查 request headers、postData、response body，确定 API 链路
4. 注意 HAR 可能排除 cookies——需通过登录 API 获取认证凭证
5. 用 curl 验证每个步骤，确认后封装为脚本

## Missing logo.svg → 404 on plugin icon

ONES platform requests `logo.svg` from the plugin's static path (`/plugin/{org}/{team}/dev_{app_id}/{version}/logo.svg`). If the file is missing, the icon shows a broken 404 placeholder in the plugin management page and sidebar.

**Fix**: Place a `logo.svg` in `web/public/logo.svg`. The build process copies it to `web/dist/logo.svg`, which gets packaged into the OPK.

```bash
# Verify logo.svg is in the OPK
tar xzf "你的插件.opk" -O 2>/dev/null | tar t | grep logo.svg
# Or check after extracting
ls -la web/dist/logo.svg
```

**DCP project example**: DCP has a logo.svg generated by `ones create`. New projects created from scratch may not have one — add it manually.

## Stuck Plugin Instance — install succeeds but enable fails

**Symptom**: `upload_opk` returns `instance_uuid`, `install` returns `{"data":true}`, but polling `enable` fails with "操作失败，插件安装中，请刷新页面" for ~60s, then transitions to "操作失败，当前插件状态不允许执行该动作，请刷新页面". The plugin never appears in the `plugin/list` API response. The plugin's API endpoints return 404 indefinitely.

**Root cause**: The platform's plugin lifecycle state machine has gotten stuck — the install was accepted but the plugin entered an error state that prevents both `enable` AND `uninstall`/`disable`. The `op invoke run` CLI reveals the underlying conflict: "Appid is conflict between plugin which installed by user and plugin run by developer in the same scope."

### Clearing stuck instances — `delete` API (not `uninstall`/`disable`)

When a plugin instance is stuck, `uninstall` and `disable` both return HTTP 400 "当前插件状态不允许执行该动作". The **`delete`** API succeeds:

```python
import json, subprocess

# Login first (same as deploy.sh)
# ... get token ...

# Delete stuck instance by instance_uuid
resp = subprocess.run([
    'curl', '-s', '-X', 'POST',
    f'{base_url}/project/api/project/team/{team_uuid}/plugin/delete',
    '-H', 'Content-Type: application/json;charset=UTF-8',
    '-H', f'Ones-Check-Id: {team_uuid}',
    '-H', 'Ones-Check-Point: team',
    '-H', 'Ones-Plugin-Id: built_in_apis',
    '-H', f'Ones-Auth-Token: {token}',
    '-b', cookie_file,
    '-d', json.dumps({"instance_uuid": instance_uuid})
], capture_output=True, text=True)
# Success: {"data":true}
```

**Key**: `delete` works when `uninstall`/`disable` don't. All three use the same headers (`Ones-Plugin-Id: built_in_apis`, `Ones-Check-Id`, `Ones-Check-Point: team`). The difference is purely the endpoint path.

### disable-then-delete sequence — delete alone may not work

When an instance is stuck and `delete` returns `{"data":true}` but the instance still appears in `plugin/list`, the instance may need to be **disabled first** before deletion takes effect:

```python
# 1. Disable first (status=1 → status changes)
POST /project/api/project/team/{team}/plugin/disable
  Body: {"instance_uuid": instance_id}
  → {"data":true}

# 2. Then delete
POST /project/api/project/team/{team}/plugin/delete
  Body: {"instance_uuid": instance_id}
  → {"data":true}

# 3. Verify gone from plugin/list
POST /project/api/project/team/{team}/plugin/list
  Body: {}
  → instance should no longer appear
```

**Verified case (BI dashboard plugin)**: `delete` alone returned `{"data":true}` but the instance persisted in `plugin/list` with `status=1`. Only after `disable` → `delete` did the instance disappear from the list.

### Resolving app_id conflict — use a fresh app_id

Even after deleting all stuck instances, the platform may retain residual registration that causes `op invoke run` to fail with "Appid is conflict". The `--reinstall-plugin` flag may also fail with "Clear installed plugin failed".

**Fix**: Generate a new 8-character random `app_id` and update it in BOTH `config/plugin.yaml` AND the frontend fallback (e.g., `web/src/api.ts` `getAppId()` function):

```bash
# Generate a new app_id (8 chars, alphanumeric, matching ONES UUID format)
python3 -c "import random, string; chars = string.ascii_letters + string.digits; print(''.join(random.choice(chars) for _ in range(8)))"
# Example output: tGOyirS5
```

```yaml
# config/plugin.yaml
service:
  app_id: tGOyirS5   # ← fresh app_id
```

```typescript
// web/src/api.ts — fallback when URL extraction fails
function getAppId(): string {
  // ... try to extract from URL ...
  return 'tGOyirS5'  // ← must match plugin.yaml
}
```

After changing app_id: `npx op invoke clear` → `npx op invoke run` should now succeed (no conflict). Then rebuild OPK and deploy as a fresh install (not upgrade).

### upload_opk returns `PluginAlreadyInstall` even after delete

Even after `disable` → `delete` succeeds and the instance is gone from `plugin/list`, `upload_opk` with the **same app_id** may still return:

```json
{"code":400,"errcode":"PluginInstanceUploadFailure.PluginAlreadyInstall","reason":"PluginAlreadyInstall"}
```

This happens because the platform retains residual app_id registration that isn't exposed via the `plugin/list` API. The only reliable fix is to **change the app_id** to a fresh random 8-character string and rebuild the OPK. The `plugin/manager` API (different from `plugin/list`) returns 0 plugins but this doesn't reflect the residual registration.

**Verified case (BI dashboard plugin)**: After `disable` → `delete` of instance `nnXPqJ8Z` (app_id `dev_j4BsRG9J`), `upload_opk` with the same app_id still failed. Changing to `dev_8SHK4cQv` and rebuilding resolved it immediately.

### Plugin list API — check what's actually installed

The `plugin/list` endpoint reveals all installed plugins and their statuses:

```python
resp = subprocess.run([
    'curl', '-s', '-X', 'POST',
    f'{base_url}/project/api/project/team/{team_uuid}/plugin/list',
    '-H', 'Content-Type: application/json',
    '-H', f'Ones-Check-Id: {team_uuid}',
    '-H', 'Ones-Check-Point: team',
    '-H', 'Ones-Plugin-Id: built_in_apis',
    '-H', f'Ones-Auth-Token: {token}',
    '-b', cookie_file,
    '-d', '{}'
], capture_output=True, text=True)
# Response: {"data": [{"service": {"app_id": "...", "status": 1, "instance_id": "...", "name": "..."}, ...}]}
# status=1 means enabled/running. Absent from list = not installed or stuck.
```

**Note**: This is a POST endpoint (not GET), requires `-d '{}'` body, and uses `Ones-Plugin-Id: built_in_apis` (the management API plugin, not your plugin's app_id).

### New plugin first-time install vs existing plugin upgrade

`deploy.sh` tries `install` first, then falls back to `upgrade`. For a **brand new plugin** (never installed before), `install` is correct. For an **existing plugin** being updated, `upgrade` is correct. If `install` is called on an already-installed app_id, it may create a duplicate stuck instance.

**When deploying a plugin with a changed app_id**: always use `install` (it's a new plugin from the platform's perspective). The `deploy.sh` script handles this fallback automatically.

### `op invoke run` as local validation before remote deploy

Before deploying via `deploy.sh`, validate the plugin loads correctly with local debugging:

```bash
cd /root/your-plugin
npx op login "$ONES_BASE_URL" -u "$ONES_EMAIL" -p "$ONES_PASSWORD"
echo "Y" | npx op pickteam local
npx op invoke clear    # clear previous local instance
npx op invoke run      # install + enable + start locally
```

If `op invoke run` fails with "Appid is conflict" → use `--reinstall-plugin` flag or change app_id (see above). If it succeeds, the backend code and plugin.yaml are valid — the issue is with the remote platform state, not your code.

**Backend-only test** (skip frontend dev server, useful when inotify limits are hit):
```bash
npx op invoke run --mode backend
```

**inotify limit**: If the frontend dev server crashes with `ENOSPC: System limit for number of file watchers reached`, increase the limit:
```bash
echo 524288 > /proc/sys/fs/inotify/max_user_watches
```

See `references/config-schema-migration.md` for the config schema migration pattern (migrateRuleConfig + compatibility accessor + deepMergeRule) used when changing the shape of stored JSON configuration.

See `references/project-uuid-normalization.md` for the full-chain project UUID normalization pattern — frontend short-identifier→real-UUID exchange, backend candidate key set query, event handler normalization, and skip-empty-write guard.

## getParam() Query String Pitfall — query params silently misidentified as path segments

**Symptom**: A list endpoint returns empty results (`reviews: []`) even though records were just created and a direct key lookup (`review.get(uuid)`) finds them. A secondary query in the same response (e.g., `passedPhases`) returns data fine.

**Root cause**: Custom `getParam()` helpers that extract parameters from URLs often have a **fallback that returns the URL's last path segment for ANY parameter name**:

```typescript
// ❌ Dangerous fallback — returns last path segment for unrecognized params
const last = url.match(/\/([^/]+)\/?$/)
if (last && last[1] !== name) return last[1]
return ''
```

When a query-string parameter like `?review_type=dcp` is requested via `getParam(req, 'review_type')`, and the function only checks `req.params` and URL path segments (never `req.query`), the fallback returns the **last path segment** (e.g., `LIXM` from `/by-project/LIXM?review_type=dcp`) instead of the actual query value `dcp`.

This turns the filter `(v.review_type || 'dcp') === rvType` into `(v.review_type || 'dcp') === 'LIXM'` — **always false**, so the list is always empty. But `passedPhases` (which has no `review_type` filter) works fine, creating a misleading divergence.

**Fix (v1.12.10 — verified working)**: ONES external API runtime does **NOT** provide `req.query`. The `req.query` object is `undefined`. You must manually parse the query string from `req.url`:

```typescript
function getParam(req: any, name: string): string {
  if (req.params?.[name]) return req.params[name]
  // ONES external API does NOT provide req.query — manually parse from req.url
  if (req.query?.[name] !== undefined) return String(req.query[name])  // ← rarely hits, but safe
  const rawUrl = req.url || req.path || ''
  const qIdx = rawUrl.indexOf('?')
  if (qIdx >= 0) {
    const qs = rawUrl.slice(qIdx + 1)
    for (const pair of qs.split('&')) {
      const eq = pair.indexOf('=')
      const k = eq >= 0 ? pair.slice(0, eq) : pair
      const v = eq >= 0 ? pair.slice(eq + 1) : ''
      if (decodeURIComponent(k) === name) return decodeURIComponent(v)
    }
  }
  // ... then path-segment matching on url without query string ...
}
```

⚠️ Do NOT use `URLSearchParams` — it is not a global object in the Node.js 16 runtime.

**Failed attempt (v1.12.9)**: Adding `if (req.query?.[name] !== undefined)` was insufficient because `req.query` itself is `undefined`, so the optional chaining short-circuits and the check is silently skipped — the code falls through to the broken path-segment fallback.

**Prevention**: Any custom URL parameter extraction helper MUST check `req.query` for query-string parameters. The "last path segment" fallback is inherently dangerous — it will match ANY parameter name to the URL's final segment, producing silently wrong values instead of empty strings.

### Third variant (v1.13.1) — no query string at all → fallback still fires

Even after the v1.12.10 manual query string parsing fix, a THIRD variant emerged. When `loadList` was changed to NOT pass `review_type` as a query param (to load all reviews for the flow chart), the URL became `/dcp/reviews/by-project/LIXM` — **no query string at all**.

The manual query string parser finds no `?` → skips. The path-segment matchers don't match `review_type`. The **fallback** still fires and returns `LIXM` (the last path segment) as the value of `review_type`.

Filter becomes `(v.review_type || 'dcp') === 'LIXM'` → always false → empty list. Same symptom, same root cause, different trigger path.

**Fix (v1.13.1)**: Explicitly return `''` for parameters that should ONLY come from `req.params` or query string, BEFORE the path-segment fallback:

```typescript
// review_type 只从 params/query 取，不走路径兜底
if (name === 'review_type') return ''
// 最后一个兜底：匹配路径末尾段
const last = url.match(/\/([^/]+)\/?$/)
if (last && last[1] !== name) return last[1]
```

**General rule**: Any parameter that is semantically a query-string parameter (not a path parameter) MUST have an explicit `return ''` guard before the path-segment fallback. The fallback is designed for path parameters like `review_uuid` and `project_uuid`, not for query parameters. If a query parameter is absent, it should return `''`, not the URL's last path segment.

## HAR Divergent-Query Debugging Technique — rule out timing, find filter bugs

When a HAR shows two queries against the **same entity** returning **different results** in a single response, the divergence is in the **filter conditions**, not in timing/consistency.

**Concrete example (v1.12.8 → v1.12.9)**:

```
GET /dcp/reviews/by-project/LIXM?review_type=dcp
Response: { "reviews": [], "passedPhases": ["DCP1", "DCP2"] }
```

Both `reviews` and `passedPhases` query `qAll(review, v => v.project_uuid === puid)` — same entity, same project filter. The ONLY difference: `reviews` adds `&& (v.review_type || 'dcp') === rvType`. Since `passedPhases` returns data, the entity IS readable and the project_uuid filter IS matching. Therefore the `review_type` filter must be receiving a wrong value.

**Debugging steps**:
1. Identify which queries in the response hit the same entity
2. Compare their filter conditions — the difference is the bug
3. Trace the differing parameter back to its extraction point
4. If the parameter comes from `getParam()` or similar helper, check whether it handles query strings

**Anti-pattern — misdiagnosing as "eventual consistency"**: v1.12.8 wrongly attributed this bug to ONES entity query eventual consistency and applied a `setTimeout(() => loadList(), 1500)` hack. The HAR disproved this immediately: `passedPhases` (same entity, same query mechanism) returned data — there was no consistency delay. **When two queries against the same entity diverge, always suspect the filter, never the timing.**

**Rule**: If a "consistency delay" fix (delayed refresh, retry loop, polling) doesn't resolve the issue, re-examine the HAR for divergent query results that point to parameter/filter logic bugs.

## Regression Debugging — "Previous versions worked" → diff what changed

When a user says "之前的一些版本是好的" (previous versions worked), the bug is a **regression** caused by a recent change, not a latent issue. Stop guessing at new fixes and instead:

1. **Identify what changed** — what feature/refactor was added in the version that introduced the bug? In the v1.12.8→v1.12.10 case, the DCP/TR type switching feature added a `review_type` query parameter to `listReviewsByProject`. Before that feature, the endpoint had no query parameters and `getParam()` worked fine.
2. **Compare with the pre-regression code path** — the previous version didn't use the new parameter at all, which is why it "worked." The bug isn't in the old code; it's in how the new feature interacts with existing infrastructure (like `getParam()`).
3. **Don't layer fixes on top of wrong diagnoses** — v1.12.8 misdiagnosed as "eventual consistency" and added a delay hack. v1.12.9 correctly identified the query string issue but used `req.query` which doesn't exist. Only v1.12.10 manually parsed the query string from `req.url`. Three versions to fix one bug because each fix was tested against a wrong mental model instead of against the actual runtime behavior.

**Actionable rule**: When debugging a regression, the first question is "what changed?" — not "what's wrong?" The HAR already contains the answer; the divergent-query technique (above) pinpoints which new parameter is misbehaving.

## 变量重复声明 → Babel 编译失败

重构大型 TSX 文件时，如果将一个 `const` 声明移到文件更前面的位置（例如为了让 `issues` 过滤使用 `canPublish`），但没有删除原来的声明，Babel 编译报：

```
SyntaxError: Identifier '_rvReviewType' has already been declared. (506:7)
```

**实际案例**：为在组件顶部同步计算 `canPublish`（用于 `issues` 过滤），新增了 `const _rvReviewType = (rv.review_type || 'dcp')`，但原文件下方 `useEffect` 前已有同名声明。`npx op packup` 前端编译失败。

**修复**：删除旧声明，只保留新位置的那一份。

**预防**：
- 重构时移动 `const` 声明后，用 `search_files` 搜索同名变量确认没有重复
- LSP 可能延迟报告此错误（报 `Cannot redeclare block-scoped variable`），但 Babel 编译是最终裁判
- 如果需要提前使用某个值但该值依赖异步加载的 state，用同步兜底变量名（如 `_isPublisherSync`）而非复用原变量名

### 同步 vs 异步角色判断 — 组件渲染时 state 尚未加载

`canPublish` 依赖 `resolutionRule` state（异步从 API 加载）。但 `issues` 过滤需要在组件首次渲染时就确定。解决方案：用同步兜底判断：

```tsx
// 同步判断（首次渲染时 resolutionRule 尚未加载）
const _pubRole = data.resolution_rule?.publisher?.role || _defaultPubRole
const _isPublisherSync = myRole === _pubRole
const issues = _isPublisherSync ? allIssues : allIssues.filter(iss => iss.linked_by === currentUser.uuid)

// 异步精确判断（resolutionRule 加载后）
const canPublish = !!resolutionRule && (resolutionRule.publisher?.role || '') === myRole
```

`_isPublisherSync` 用于首次渲染的数据过滤，`canPublish` 用于后续的精确权限控制（如决议表单显隐）。两者可能短暂不一致，但不影响正确性——首次渲染后 `resolutionRule` 加载完成会触发重渲染。

**⚠️ v1.21.6 修正**：上述方案在用户配置的角色名与硬编码 fallback 不同时会失败。正确做法是**不在组件顶部预计算过滤后的数组**，而是在渲染处用 `canPublish` 动态选择：

```tsx
// ✅ 正确 — 渲染时动态选择，React 重渲染时 canPublish 已更新
const displayIssues = canPublish ? allIssues : myIssues
```

详见 `references/state-machine-pattern.md` 中"决议人视角展示全部整改项"章节。

## patch 工具多行 JSX 替换 → 模糊匹配静默丢行

`patch` 的 9 策略模糊匹配在 `old_string` 跨越多行 JSX 标签（`<div>` + `<table>` + `<thead><tr>` + `<th>...`）时，可能把中间几行**静默合并/丢弃**，`new_string` 正确但结果文件缺了 `<table>`/`<thead>`/`<th>` 等开标签，导致 LSP 级联报"Expected corresponding JSX closing tag"。

**实际案例（v1.16.3）**：`old_string` 包含：
```jsx
<div style={{ ... overflow: 'hidden' }}>
<table style={{ ...S.table, marginBottom: 0 }}>
  <thead><tr>
    <th style={S.th}>编号</th>
```
`new_string` 只改了 div 的 style。patch 成功返回，但结果文件变成：
```jsx
<div style={{ ... overflowX: 'auto' ... }}><th style={S.th}>阶段</th>...
```
`<table>`、`<thead><tr>`、`<th>编号</th>` 三行全没了，`<th>阶段</th>` 直接挂在 div 后面。LSP 报 20+ 个"JSX closing tag"错误。

**修复**：`read_file` 回读目标区域 → 手动 `patch` 把丢失的开标签补回来。

**预防**：
- 多行 JSX 替换后**立即 `read_file` 回读目标区域**（offset/limit 10-15 行），确认标签数量完整
- `old_string` 尽量短且唯一，避免跨 3+ 个不同标签类型
- 改单个属性（如 `overflow: 'hidden'` → `overflowX: 'auto'`）时，`old_string` 只取那一行 + 上下各 1 行，不要把整个 `<table>...</thead>` 都包进来
- LSP 在 patch 后报"JSX closing tag mismatch"且错误数量远超预期时，**优先怀疑 patch 丢行而非真实语法错误**

## LSP 诊断在连续编辑后产生级联假错误

连续多次 `patch` 编辑同一个大文件（2000+ 行 `.tsx`）后，LSP 会报告**数百个假错误**（"Unexpected token"、"JSX element has no corresponding closing tag"、"Cannot find name"），但这些错误指向的行实际代码完全正确。原因是 LSP 缓存了中间坏状态的解析结果，后续正确编辑未能触发完整重解析。

**症状特征**（区分真假错误）：
- 真错误：错误集中在 1-2 个行号附近，错误信息与该行内容匹配
- 假错误：错误遍布整个文件（line 1000 到 line 2000 都报），且报错行号的实际代码看起来正常；错误类型以"Unexpected token"/"closing tag mismatch"/"Identifier expected"为主

**验证方法**：`read_file` 回读 LSP 报错的行号区域，肉眼检查 JSX 标签配对。如果结构正确 → 是假错误，忽略，继续后续编辑。

**预防**：不要因为 LSP 报错就回滚正确的 patch。先回读验证，再决定。`npx op packup` 的 Babel 编译是最终裁判——如果 LSP 报错但 packup 前端编译成功（"Building project Front-End dist files [completed]"），说明 LSP 是假的。

## 结构化文档执行模式（修复文档 + 功能实现方案）

用户遇到 UI/布局问题、需要精确修改、或实现新功能时，会提供结构化 Markdown 文档（文件名格式 `DCP评审中心-v{版本}-{主题}.md`）。

### 修复文档

文档固定结构：结论 → 影响位置 → 当前实现 → 修改思路 → 推荐代码 → 验证点 → 风险说明 → 最小修改范围。

**执行规则**：
1. **先通读全文再动手**——不要读到"推荐代码"就开始改，要先看完"最小修改范围"和"风险说明"了解边界
2. **文档中的具体值必须照做**——函数名、样式属性名、radius 值、条件判断表达式等，按文档写的不自行发挥
3. **"只改X，不改Y"是硬约束**——文档明确说不改的（如"不修改 DCP/TR 节点 polygon"），绝对不碰
4. **文档与代码冲突时以文档为准**——文档描述的"当前实现"可能与实际代码有差异，按文档的"推荐代码"实现
5. **改完对照"验证点"自查**——文档的验证点是验收标准，逐条确认
6. **最小变更**——不重构、不美化、不顺带改其他东西，只做文档要求的事

**典型执行流程**：
1. `search_files` / `read_file` 定位文档提到的源码位置
2. 按"推荐代码"实现修改（`patch` 或 `write_file`）
3. 改完 `read_file` 回读验证结构正确（尤其 JSX 标签配对）
4. 升版本号 → `npx op packup` → 重命名 → `bypy upload` → `git add -A && git commit -m "v{版本号}: 描述" && git push origin main`
5. 在回复中对照"验证点"逐条说明

**多文档连续执行**：用户可能在一个会话中连续发多个修复文档（如 v1.16.3 → v1.16.4 → v1.16.5）。每个文档独立执行，前一文档的改动作为后一文档的基础。版本号顺序递增，每次都走完整 packup + upload 流程。

### 功能实现方案文档

文档固定结构：需求理解 → 可行性结论 → 结论依据 → 平台能力映射 → 推荐实现方案（含后端/前端/配置/权限分节） → 关键流程 → 边界与风险 → 验收标准 → 建议实施顺序 → PoC建议。

**与修复文档的区别**：
- 修复文档是"按推荐代码改现有代码"，功能方案是"按推荐方案新增代码"
- 功能方案有「建议实施顺序」——按编号依次实现，每步是独立可验证单元
- 功能方案有「验收标准」——实现后逐条对照，类似修复文档的「验证点」
- 功能方案有「边界与风险」——明确做不到的部分（如"不能保证三方渠道100%送达"），实现时不承诺超出能力范围的效果

**执行规则**（与修复文档一致）：
1. 先通读全文（尤其「边界与风险」和「建议实施顺序」）再动手
2. 文档中的具体值（API 路径、请求体字段、通知文案、校验逻辑等）必须照做
3. 文档中的"建议第一期不做"的项目不做（如批量催办、自动定时催办）
4. 改完对照「验收标准」逐条自查
5. 升版本号 → packup → upload → git push（完整发版流程）

## 冗余控制机制 — 快照已保证不变量时不再加锁

**设计原则**：在添加或保留一个控制机制前，先检查该机制保护的不变量是否已被另一个机制保证。如果是，控制机制是冗余的，应移除。

**实际案例（v1.28.1 移除工作项锁定）**：
- 原有机制：决议发布时把关联工作项标记为 `locked: 'locked'`，`taskPreAction` handler 拦截所有工作项变更操作（reject 修改）
- 问题：用户反馈"整改工作项完成后还是可以编辑"，且讨论后确认工作项只是跟踪/代办工具，真正整改的是文档
- 分析：决议发布时已经把工作项的编号/标题/状态/创建者序列化到 `resolution.based_on_votes` JSON 中，这个快照是不可变的。即使工作项后续被修改，历史快照不受影响。锁定机制和快照机制是重复的
- 决策：移除锁定机制——taskPreAction 改为直接放行、后端不再设置 locked 字段、UI 移除锁定列

**清理范围**：
- `backend/src/task-event-handler.ts`：taskPreAction 改为 pass-through（`is_reject: false`）
- `backend/src/index.ts`：移除发布决议时设置 `locked` 的代码块、移除快照中的 `locked` 字段
- `backend/src/ones.d.ts`：移除 `locked`/`locked_at`/`locked_by` 类型定义
- 前端所有工作项表格：移除"锁定"列表头和 🔒 单元格

**通用规则**：工作项在 ONES 中是跟踪工具而非交付物。不要在工作项上构建额外的状态控制（锁定、不可编辑等），依赖快照机制保证审计完整性即可。用户偏好"在轮子上不再造轮子"。

## ONES 插件前端 tab 内容容器规范

详情页 tab 内容区**必须**有统一白色卡片容器，不能让 Panel 组件裸渲染。否则当内容（表格行、展开项）增多时，白色背景不会随内容增长，表现为"白底卡片没有包含住所有内容"。

**标准模式**（在共享样式 `S` 中定义）：
```tsx
tabPanel: { background: '#fff', border: '1px solid #e8e8e8', borderRadius: 8, padding: 16, marginBottom: 12, boxSizing: 'border-box' },
tableWrap: { width: '100%', overflowX: 'auto', overflowY: 'visible' },
```

**应用规则**：
- tab 入口层统一包 `<div style={S.tabPanel}>`，子 Panel 只负责内部内容（避免卡片套卡片）
- 所有 `<table>` 套 `<div style={S.tableWrap}>`，防止列多/长文本横向撑破容器
- 列表页容器的 `overflow: 'hidden'` 改为 `overflowX: 'auto', overflowY: 'visible'`——保留圆角裁切能力但不阻断纵向内容
- AuditPanel 等已有 `background:'#fff' + overflow:'hidden'` 内层容器的，直接换成 `S.tableWrap`，避免冗余白底嵌套

**反面案例**：只给 `<table>` 加 `background:'#fff'` 是不够的——标题、提示、空态、按钮区仍游离在白底外。整个 tab 内容（含标题和按钮）都要在 `tabPanel` 内。

See `references/frontend-ui-conventions.md` for the full tab-panel + table-wrap layout pattern and the global treatment checklist.

## rpt2 filter broken in fresh installs — `Unexpected token (Note that you need plugins to import files that are not JavaScript)`

When creating a **new** ONES plugin project (not existing DCP project), `npx op packup` fails at "Building project Back-End dist files" with `Unexpected token`. Root cause: `rollup-plugin-typescript2` 0.32.1's `createFilter()` returns `undefined` due to `@rollup/pluginutils` 5.x incompatibility — all `.ts` files pass through uncompiled. **Fix: add `picomatch: 2.3.1` override in `package.json`** (NOT the `ts.transpileModule` workaround — that breaks ONES module resolution, causing `Cannot read properties of undefined (reading '_Logger')`). See `references/rpt2-filter-broken.md` for the complete fix and why the old workaround is deprecated.

## API URL parameter names must be camelCase — `register pluginRouter err: external plugin api wrong format api`

**Symptom**: Plugin `install` returns `{"data":true}` and `enable` returns `{"data":true}`, but the plugin never appears in `plugin/list` and API endpoints return 404 indefinitely. `op invoke run --mode backend` reveals the error:

```
Error: <register pluginRouter err: external plugin api wrong format api [GET:/team/:team_uuid/bi/dashboards,...]>
```

**Root cause**: ONES platform rejects API URL patterns with snake_case parameter names. The `plugin.yaml` `apis:` section uses `:team_uuid` (snake_case), but ONES requires camelCase (`:teamUUID`).

**Fix**: All URL path parameters in `plugin.yaml` `apis:` section MUST use camelCase:

```yaml
# ❌ Wrong — snake_case, platform rejects
apis:
  - type: external
    methods: [GET]
    url: /team/:team_uuid/bi/dashboards
  - type: external
    methods: [GET]
    url: /team/:team_uuid/bi/dashboard/:dashboard_uuid

# ✅ Correct — camelCase
apis:
  - type: external
    methods: [GET]
    url: /team/:teamUUID/bi/dashboards
  - type: external
    methods: [GET]
    url: /team/:teamUUID/bi/dashboard/:dashboardUUID
```

**Backend code must match**: Update `getParam()` calls and regex patterns in `backend/src/index.ts` to use the same camelCase names:

```typescript
// ❌ Wrong
const teamUUID = getParam(req, 'team_uuid')
const dashboardUuid = getParam(req, 'dashboard_uuid')

// ✅ Correct
const teamUUID = getParam(req, 'teamUUID')
const dashboardUuid = getParam(req, 'dashboardUUID')
```

Also update any regex patterns inside `getParam()` that match path segments by name:

```typescript
// ❌ Wrong
if (name === 'team_uuid') { ... }
if (name === 'dashboard_uuid') { ... }

// ✅ Correct
if (name === 'teamUUID') { ... }
if (name === 'dashboardUUID') { ... }
```

**Verification**: After fixing, run `op invoke run --mode backend` — the log should show `Call Plugin Method:[Install] success!` and `Call Plugin Method:[Enable]` without any `register pluginRouter err` error. The plugin should then appear in `plugin/list` with `status=1`.

**This error is invisible during remote OPK deployment** — `install` and `enable` both return `{"data":true}` even when the API registration fails. The plugin silently fails to start. Only `op invoke run --mode backend` reveals the error in the node-host log.

## Frontend mount point — `ones-mf-root`, NOT `root`

**Symptom**: Plugin installs and enables successfully, `index.html` loads (HTTP 200), the JS file loads (HTTP 200), but the page is **blank** — no UI renders at all. No visible error in the HAR.

**Root cause**: ONES generates `index.html` with `<div id="ones-mf-root">` as the React mount point, but if the frontend entry code (`index.tsx`) uses `document.getElementById('root')`, `ReactDOM.render()` receives `null` and silently does nothing.

```typescript
// ❌ Wrong — 'root' doesn't exist in ONES index.html
ReactDOM.render(<App />, document.getElementById('root'))

// ✅ Correct — matches ONES generated index.html
ReactDOM.render(<App />, document.getElementById('ones-mf-root'))
```

**Diagnosis from HAR**: The HAR shows `index.html` returning 200 with content `<div id="ones-mf-root">`, and the JS file returning 200, but **no subsequent API calls** from the app (because React never mounted, so `useEffect` never fired). If you see `index.html` 200 + JS 200 but zero API calls → check the mount point ID.

**Verification**: `grep -c "ones-mf-root" web/dist/*.js` should return ≥1. If it returns 0 and `grep -c "getElementById('root')" web/dist/*.js` returns ≥1, the mount point is wrong.

**All ONES `ones:app:new` modules use `ones-mf-root`** — this is the standard ONES micro-frontend mount point. Always use `document.getElementById('ones-mf-root')` in React entry files.

## Non-critical side effects (audit logs) must not block the main flow — try-catch pattern

**Symptom**: `createDashboard` API returns HTTP 500, but the dashboard data **was actually written** to entity storage (appears in `listDashboards` on retry). The 500 happens AFTER the main write succeeds.

**Root cause**: `writeAudit()` calls `auditLog.set()` which can throw (entity storage transient failure, field type mismatch, etc.). Since `writeAudit` is `await`ed and not wrapped in try-catch, the exception propagates and the entire handler returns 500 — even though the business data was already saved.

**Fix**: Wrap non-critical side effects (audit logs, analytics, notifications) in try-catch so they never block the primary operation:

```typescript
async function writeAudit(teamUUID: string, objectType: string, objectUuid: string, action: string, operator: string, detail: any) {
  try {
    const k = `${teamUUID}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
    await auditLog.set(k, cleanForSet({
      log_uuid: k, team_uuid: teamUUID, object_type: objectType,
      object_uuid: objectUuid, action, operator_uuid: operator,
      detail_json: typeof detail === 'string' ? detail : JSON.stringify(detail),
      created_at: Date.now(),
    }))
  } catch (e) {
    Logger.error('[BI] writeAudit failed:', e)
  }
}
```

**General rule**: Any `await` call that is NOT critical to the response payload should be wrapped in try-catch. The main data write (`dashboardEntity.set`) can fail the request, but the audit log write (`auditLog.set`) should not. Distinguish "must succeed for correct response" from "nice to have for completeness."

**Contrast with DCP project**: DCP's `writeAudit` does NOT use try-catch — it directly `await auditLog.set()`. This works in DCP because the audit log entity fields match exactly and the storage is stable, but it's fragile. The BI project hit this because `auditLog.set()` threw for an unknown reason, causing 500s on every dashboard creation while the dashboards were actually being created.

## Plugin upgrade flow — explicit sequence (version bump → upload → upgrade → enable)

The existing `PluginAlreadyInstall` section covers the symptom, but the **exact upgrade sequence** needs to be explicit:

1. **Bump version** in `config/plugin.yaml` (e.g., `0.1.0` → `0.1.1`). Same version → `upload_opk` returns 400 `PluginAlreadyInstall`.
2. **Build**: `rm -rf node_modules/.cache web/dist && npx op packup --bump no-modify`
3. **Upload OPK**: `POST /plugin/upload_opk` → returns `{"data":{"instance_uuid":"...","new_version":"0.1.1","is_upgrade":true}}`. The `is_upgrade: true` confirms the platform recognizes this as an upgrade of an existing plugin.
4. **Upgrade**: `POST /plugin/upgrade` with `{"instance_uuid":"..."}` → `{"data":true}`
5. **Enable** (may be needed after upgrade): `POST /plugin/enable` with `{"instance_uuid":"..."}` → `{"data":true}`. After upgrade, the plugin may be in disabled state — check `plugin/list` and enable if status is not 1.
6. **Wait ~5s** for the plugin runtime to start, then verify API endpoints return 200 (not 404).

**Key points**:
- `app_id` stays the same across upgrades — only `version` changes.
- `upload_opk` with the same version → 400 `PluginAlreadyInstall`. Must bump version.
- After `upgrade`, the plugin may need explicit `enable` — the API may return 404 for a few seconds while the runtime starts.
- `delete` + `install` (instead of `upgrade`) also works but creates a new instance with different `instance_uuid`, losing any stored data associations. Prefer `upgrade` for existing plugins.
