# ONES Open Platform 1.0 Workflow

## Environment

- Node.js requirement: `v16.13.0+`.
- Mac/Linux backend dependency installation may need `cmake`.
- Windows dependency installation may need Node.js build tools / `node-gyp`.
- Install 1.0 CLI:

```bash
npm install -g @ones/cli --registry=https://npm.partner.ones.cn/registry/
ones --version
```

The 1.0 CLI installs the project subtool `op`. Most project operations are `npx op ...`.

## Project Creation

Create a plugin:

```bash
ones create -d
ones create --plugin-type organization
ones create --policy standard
```

Defaults:

- If `--plugin-type` is omitted, a team-level plugin is created.
- If `--policy` is omitted, `simple` policy is used.

Important immutability:

- Plugin type is fixed after install.
- Authorization policy is fixed after install.

### Pitfall: `ones create` generates files in CWD

`ones create -d "项目名称"` creates project files **in the current working directory**, not in a subdirectory. If run from `/root`, all files (`package.json`, `backend/`, `config/`, `web/`, etc.) are dumped directly into `/root`.

**Correct approach** — create a dedicated directory first:

```bash
mkdir -p /root/my-plugin-name && cd /root/my-plugin-name
ones create -d "插件名称" --plugin-type organization --policy standard
```

If already created in the wrong directory, move files to a dedicated directory:

```bash
mkdir -p /root/my-plugin-name && cd /root
for item in backend config web workspace package.json package-lock.json op.config.mjs rollup.config.mjs README.md .eslintrc.js .eslintignore .prettierrc .prettierignore .gitignore .gitlab-ci.yml .npmrc .husky .vscode; do
  [ -e "$item" ] && mv "$item" my-plugin-name/ 2>/dev/null
done
```

### Post-creation: replace template placeholders

After `ones create`, `config/plugin.yaml` contains Go template placeholders that must be manually replaced:

```yaml
# Before (template):
name: '{{.PluginName}}'
description: '{{.PluginDescription}}'

# After (replace manually):
name: '项目操作日志'
description: '记录项目内关键操作的审计日志插件'
```

```bash
sed -i "s|{{.PluginName}}|插件名称|g; s|{{.PluginDescription}}|插件描述|g" config/plugin.yaml
```

### Git initialization (user preference: all plugin projects use git/GitHub)

After project creation, initialize git and push to GitHub:

```bash
cd /root/my-plugin-name
git init
git add -A
git commit -m "init: 插件名称 v1.0.0"

# User creates empty repo on GitHub first (no README, no .gitignore)
git remote add origin git@github.com:<username>/<repo-name>.git
git branch -M main
git push -u origin main
```

**Prerequisites** (one-time server setup):
- SSH key generated and added to GitHub (Settings → SSH Keys)
- Git global config: `git config --global user.name`, `user.email`, `init.defaultBranch main`
- GitHub does NOT support creating repos via SSH — user must create the empty repo manually on github.com/new, then push

**Commit conventions**: use `init:` prefix for initial commit, `feat:`/`fix:`/`refactor:` for subsequent commits. Include version number in init message.

## Project Structure

Typical 1.0 project:

```text
backend/
  src/index.ts
  package.json
config/
  ci-deploy.yaml
  local.yaml
  upgrade.yaml
  plugin.yaml
web/
  public/logo.svg
  package.json
  src/modules/<module-id>/index.tsx
workspace/
  language/zh.yaml
  language/en.yaml
  language/ja.yaml
  plugin.sql
```

Key files:

- `backend/src/index.ts`: lifecycle, registered API handlers, ability functions.
- `config/plugin.yaml`: service metadata, modules, abilities, events, APIs, storage, oauth.
- `config/local.yaml`: local debug credentials; do not commit secrets.
- `config/upgrade.yaml`: workspace replacement rule for plugin upgrade; required for upgrade.
- `workspace/`: physical plugin storage files consumed at runtime.

## Local Debug

Login:

```bash
npx op login
npx op pickteam local
```

Run:

```bash
npx op invoke run
```

Debug principle:

- Starts frontend `webpack-dev-server`.
- Starts backend `node-host`.
- Installs/enables a "developing" plugin instance in the remote ONES environment.
- The debug output includes `instance_uuid`; use it as `Ones-Plugin-Id` when calling registered plugin APIs.

If `config/plugin.yaml` changed:

```bash
npx op invoke clear
npx op invoke run
```

If localtunnel health checks fail, use a stable tunnel and:

```bash
npx op invoke run --self-tunnel <endpoint>
```

## Slot Development

Add a slot module:

```bash
npx op add module
npx op add sub-module
```

Generated module code lives under:

```text
web/src/modules/<module-id>/index.tsx
web/src/modules/<module-id>/index.css
```

Rules:

- Each slot module is a separate React entry.
- Keep `index.tsx`; packaging uses it as the module entry.
- Keep `<ConfigProvider>` from `@ones-design/core`.
- Prefer styles under `#ones-mf-root`.
- TypeScript is transpiled but not type-checked during plugin packaging.

Example `plugin.yaml` module:

```yaml
modules:
  - id: ones-global-banner-3QC4
    title: banner
    entry: modules/ones-global-banner-3QC4/index.html
    moduleType: ones:global:banner
```

## Ability Development

Add an ability:

```bash
npx op add ability
```

Ability selection is environment-aware after login; unavailable abilities may be marked as not matching the current system version.

When the same ability is added repeatedly:

- `backend/src` template files are not regenerated repeatedly.
- `config/plugin.yaml` receives a new config entry each time.

## Registered Plugin APIs

Use `apis` in `config/plugin.yaml` when a slot or plugin flow needs a backend endpoint.

`addition` registers a plugin-level endpoint:

```yaml
apis:
  - type: addition
    methods:
      - POST
    url: /hello
    function: hello
```

`external` registers a team-level endpoint and must use `/team/:teamUUID` prefix:

```yaml
apis:
  - type: external
    methods:
      - POST
    url: /team/:teamUUID/hello
    function: hello
```

For `addition` API calls, use headers:

```text
Ones-Plugin-Id: <instance_uuid>
Ones-Check-Point: team | organization
Ones-Check-Id: <team_uuid_or_org_uuid>
```

Plugin interface data must stay within 16 MB.

## Requests From Plugin Code

Install `@ones-op/fetch` in `web` or `backend` as needed.

Recommended split:

- `OPFetch`: ONES-related API calls.
- `Fetch`: other external APIs.

For plugin OpenAPI access:

- Configure `oauth` in `config/plugin.yaml`.
- Use `FetchAsUser` for user identity.
- Use `FetchAsAdmin` for admin identity.
- `admin` access cannot be used from frontend code.

Example OAuth config:

```yaml
oauth:
  type:
    - user
    - admin
  scope:
    - read:project:project
    - write:project:project
```

## Event Development

Add an event:

```bash
npx op add event
```

Config shape:

```yaml
events:
  - eventType: ones:project:project-member:added
    function: onesProjectMemberAdded
```

Generated handlers are under `backend/src/events`.

Rules:

- Event payload includes `eventID`, `eventType`, `timestamp`, `eventContext`, `eventSubscriber`, and `eventData`.
- Retries happen only for transport errors and are attempted up to 5 times.
- Business errors in the handler do not trigger platform retry.
- Use `eventID` for idempotency.
- Plugin detail page contains event send records.

For full event handler implementation patterns (payload parsing, idempotency via eventID, user name resolution via OPFetch, available event list, URL parameter extraction in external API handlers), see `references/event-handler-patterns.md`.

## Storage

1.0 storage supports:

- Entity storage.
- Object storage.

Entity storage is declared in `config/plugin.yaml`.

### ⚠️ `permission` 必须嵌套在 `service:` 下，不能放在顶层

```yaml
# ❌ 错误 — permission 在顶层，packup 可能成功但权限不生效
service:
  app_id: xxx
  ...
permission:
  - name: 查看日志
    field: op_log_view
    desc: ...

# ✅ 正确 — permission 嵌套在 service 下
service:
  app_id: xxx
  ...
  permission:
    - name: 查看日志
      field: op_log_view
      desc: ...
```

### ⚠️ `storage.entities[].attributes` 必须用 dict 格式

`ones create` CLI v1.70+ 模板可能生成 list 格式的 attributes，导致 packup 报 `Unexpected token (10:12)`。必须改为 dict 格式（属性名作为 key）。详见 `references/entity-storage-guide.md` 的 "attributes 格式" 段落。

**关键**：`string` 类型在某些 ONES 版本不被接受，推荐统一用 `text` 类型。

Supported entity attribute types:

- `boolean`
- `integer`
- `float`
- `string`
- `text`

Important constraints:

- Max 64 entity declarations.
- Max 32 attributes per entity.
- Max 64 indexes per entity.
- `string` is indexable and requires `length` in `[1, 2048]`.
- Total declared `string` lengths in one entity must not exceed 2048 bytes.
- `text` is not indexable and can store up to 32768 bytes per attribute.
- Existing entity attributes and indexes cannot be modified or deleted during upgrade; only add new ones.
- Historical entity rows return `null` for newly added attributes unless migrated or handled in logic.

Object storage:

- Key max 128 bytes.
- Key regex: `/^[0-9a-zA-Z!_.*'()-]{1,128}$/`.
- Recommended file size is not over 1 GB.

## Runtime And Lifecycle

Backend:

- Runs in ONES node-host sandbox based on VM2.
- Plugin methods are invoked by host messages, similar to method-level FaaS.
- Avoid global variables and memory state; runtime may restart.
- Node builtins are broadly available, but unsafe APIs can be filtered by VM2.
- Template code is TypeScript with ESM syntax, but backend build bundles code into `backend/dist`.

Lifecycle functions:

- Team-level: `Install`, `Enable`, `Disable`, `UnInstall`, `Upgrade`.
- Organization-level: `OrgInstall`, `OrgEnable`, `OrgDisable`, `OrgUnInstall`, `OrgUpgrade`.

Do not run time-consuming work in lifecycle functions.

## Packaging

Test package:

```bash
npx op packup
```

Release package:

```bash
npx op packup --release
```

Skip interactive version bump prompt (for non-interactive / background builds):

```bash
npx op packup --release --bump no-modify
```

`--bump` accepts: `no-modify` (keep version), `major`, `minor`, `patch`. Without `--bump`, packup prompts interactively.

Packaging validates structure, module constraints, ability-module bindings, updates `min_system_version`, clears old build output, builds frontend/backend, and generates `.opk`.

### Pitfall: LSP processes blocking packup

`typescript-language-server` / `tsserver.js` can consume 1.5GB+ RAM and cause packup to hang or OOM. Before building:

```bash
pkill -9 -f typescript-language-server; pkill -9 -f tsserver.js
```

Do NOT `killall node` — this kills the packup process itself.

## Upgrade

Upgrade preserves old plugin data without uninstall.

Rules:

- Keep `service.app_id` unchanged.
- Increment `service.version`.
- Keep `config/upgrade.yaml`; absence causes upgrade failure.
- `service.config` declarations cannot be modified effectively during upgrade, but can be added or deleted.
- `abilities.id` and the `abilities.version:abilities.type` mapping cannot change.
- `abilities.config` only supports changing `show` and `value`.

Example `upgrade.yaml`:

```yaml
workspace:
  rule: save_new
  exclude:
    - a.txt
    - temp/*
```

## CI

1.0 projects may include `.gitlab-ci.yml` and `config/ci-deploy.yaml`.

Initialize CI connection:

```bash
npx op ci
npx op pickteam ci
```

`config/ci-deploy.yaml` can store credentials in plaintext. Prefer GitLab CI/CD variables and references such as `${username}` and `${password}`.
