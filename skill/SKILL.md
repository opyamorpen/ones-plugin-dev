---
name: dev-ones-plugin-1
description: Develop, evaluate, debug, and package ONES Open Platform 1.0 plugins that use `@ones/cli`, `npx op`, `config/plugin.yaml`, `backend/`, `web/`, and `.opk` packages. Use for 1.0 plugin feasibility, capability mapping, Slot/OpenAPI/Event/Ability work, local debugging, upgrade rules, and delivery. Do not use for Open Platform 2.0 `.opkx` apps; use `dev-ones-app` for those.
---

# ONES Open Platform 1.0 Plugin Development

## Scope

Use this skill for ONES Open Platform 1.0 plugin work:

- Projects created with `ones create` and managed with `npx op`.
- Packages delivered as `.opk`.
- Config centered on `config/plugin.yaml`, `config/local.yaml`, `config/upgrade.yaml`, and `config/ci-deploy.yaml`.
- Frontend slot modules under `web/src/modules/*`.
- Backend lifecycle, APIs, events, and ability handlers under `backend/src`.

Do not use this skill for Open Platform 2.0 hosted apps using `opkx.json`, `.opkx`, `.ones/ones-app-specs`, `ones build`, Hosted API, Extensions, or Web SDK. Route those to `dev-ones-app` unless the user explicitly asks to compare or migrate between 1.0 and 2.0.

## Source Snapshot

This skill was built from a full crawl of ONES official Open Platform 1.0 docs on 2026-06-07:

- `https://developer.ones.cn/zh-CN/docs/guide/getting-started/`
- `https://developer.ones.cn/zh-CN/docs/guide/advanced/`
- `https://developer.ones.cn/zh-CN/docs/abilities/about/`
- `https://developer.ones.cn/zh-CN/docs/abilities/openapi/`
- `https://developer.ones.cn/zh-CN/docs/abilities/events/`
- `https://developer.ones.cn/zh-CN/docs/abilities/slot/`

The crawl covered 393 valid documentation pages after excluding Docusaurus source-path artifacts. If exact current behavior matters, refresh the official docs because ONES docs and supported abilities can change.

## Reference Navigation

Load only the reference needed for the task:

- `references/open-platform-1-workflow.md`: CLI, project structure, local debug, package, upgrade, runtime, lifecycle, storage, request patterns. **Includes `ones create` CWD pitfall, template placeholder replacement, and git/GitHub initialization workflow.**
- `references/settings-module-api-debug.md` — Settings module API 404, cookie isolation, SidebarMenu workaround
- `references/entity-storage-pitfalls.md` — qAll filter bug, snapshot read/write pattern, HAR diagnosis
- `references/resolution-flow.md` — Chair-only publish, vote snapshot, immutability, resolution_pending flag
- `references/work-item-creation-from-plugin.md` — Creating work items from plugin: UUID dual-model, stamps/data, tasks/add3 payload, frontend-vs-backend architecture
- `references/capability-map.md`: capability selection rules and 1.0 boundaries.
- `references/capability-index.md`: non-endpoint ability pages grouped by family.
- `references/openapi-index.md`: OpenAPI categories and endpoint pages.
- `references/events-index.md`: event categories and event pages.
- `references/slots-index.md`: slot categories and slot pages.
- `references/docs-index.md`: full crawled docs index.
- `references/task-event-handler-guide.md`: TaskEventHandler — intercept work item changes pre-action (reject/allow), taskPreAction/taskActionDone, locked-item pattern.
- `references/remediation-workitem-pattern.md`: Remediation with ONES native work items + events instead of custom entities.
- `references/wiki-macro-guide.md`: `ones:wiki:editor:embed` 简易宏 capability — config schema, context data, saveData/exportSpec, isTriggerByUser, uploadResource, scene constraints, export patterns, **SVG→PNG image export (computed-style inlining)**, and **toolbar-debugging playbook**.
- `templates/wiki-macro-toolbar-diag.tsx`: 极简诊断 toolbar（React.createElement + 内联样式），用于排查"点击编辑没反应"。
- `references/dcp-review-full-impl.md`: **DCP 评审中心 v1 实现参考**（已废弃） — 旧架构的 14-entity 状态机插件（issue_uuid 绑定 + 9 状态 + Wiki 归档/回写）。新项目请使用 v2 架构。
- `references/dcp-review-v2-architecture.md`: **DCP 评审中心 v2 PRD 对齐架构** — 从零构建的 13-entity 3 模块插件，去除 issue_uuid 绑定，简化状态机（draft→reviewing→completed），统一评审人模型，settings 模块使用团队级 API 路径。含完整架构、前端设计、entity 设计、API 路径策略。
- `references/prd-driven-plugin-build.md`: **PRD驱动的插件完整构建方法论** — 从产品方案文档到插件代码的映射流程、实体设计原则、状态机设计、API设计、前端模块结构。含DCP评审中心v2.0完整案例（13实体/16 API/3模块/3状态流）。
- `references/dcp-review-feasibility-case-study.md`: 9 需求 DCP 评审系统可行性分析实操案例 — 半导体 IPD 场景下能力映射的完整示范
- `references/entity-storage-guide.md`: Entity Storage KV API 完整指南 — 正确导入、plugin.yaml 实体声明、属性类型（text|integer|float|boolean）、索引配置、复合 Key 模式、常见错误
- `references/project-custom-component-pattern.md`: **ProjectCustomComponent 能力完整配置** — 用 `ones:project:component:new` + ability 实现不侵入所有项目的自定义项目组件
- `references/settings-module-api-debug.md`: **settings 模块 API 鉴权调试记录** — `settings` 模块类型下 API 调用 302 的完整排查轨迹、UUID 提取策略、HAR 分析模式
- `references/settings-module-api-9-rounds.md`: **settings 模块 API 路径 9 轮 HAR 迭代实录** — DCP 评审中心 v2 v1.0.0→v1.0.9 完整调试历史，Tengine vs ONES 错误区分，session 预建立方案
- `references/har-driven-debug-workflow.md`: **HAR 驱动调试工作流** — 通过浏览器 HAR 文件诊断 ONES 插件后端 500/404 的完整方法论，含 OPK 内容检查命令和 DCP 评审中心 v1.0.0→v1.0.2 案例
- `references/sidebar-module-migration.md`: **SidebarMenu 迁移尝试** — settings→SidebarMenu 配置模板、v1.1.0-v1.1.1 验证记录、@ones-op/store 误用教训、跨模块代码复用模式
- `references/create-work-item-from-plugin.md`: **插件创建工作项完整指南** — ONES 双 UUID 体系（IssueTypeScope vs 全局）、stamps/data 格式、tasks/add3 正确 payload、8-char UUID 陷阱、前端 browser fetch 创建 + 后端 link-issue 关联模式、backend OPFetch 不可达内部 API 的根因与对策
- `references/sidebar-context-extraction-8-rounds.md`: **sidebar 模块上下文提取 10 轮迭代** — v1.1.2→v1.1.10 全部 `team_uuid` 提取实录，含 v1.1.9 突破（`__ONES_MF_ENV__.request.headers['Ones-Check-Id']`）+ v1.1.10 `dev_` 前缀 API 修复
- `references/file-upload-to-entity-storage.md`: **文件上传到实体存储** — 浏览器 FileReader base64 → entity storage 的完整模式，含前后端代码、schema 定义、字段覆盖陷阱
- `references/user-picker-pattern.md`: **ONES 用户搜索选择器** — 调用 ONES 内部 `/team/{uuid}/members` API 的 UserPicker 组件，含防抖搜索、下拉列表、选中标签、表单集成。已验证：Open API v2 需要 OAuth Bearer Token 不可用；members 端点返回 `{\"members\": [...]}` 非 `{\"data\": [...]}`。
- `references/issue-types-tiered-fallback.md`: **工作项类型获取 + 创建多级回退** — GraphQL + `tasks/add3` 端点优先（field_values 三字段必填）、浏览器 fetch vs 后端 OPFetch 沙箱限制、项目短标识符解析（exchange 无 .data 包裹）、`fallback_url` 前后端协同、**SearchableTypePicker 搜索下拉组件**
- `references/create-issue-implementation.md`: **「新建工作项」完整实现模式** — 端到端实现：后端 `getProjectIssueTypes` + `createIssue`（含 `getTeamUUID` 工具函数）、前端 `CreateIssueModal` 组件（类型下拉/标题输入/fallback URL 跳转）、plugin.yaml 路由注册、TypeScript 类型陷阱（`getOpenApiToken` 返回类型、`env.teamUUID` 访问）。
- `templates/searchable-type-picker.tsx`: **搜索型下拉选择器** — 文本输入 + 关键词过滤 + onMouseDown 选中，用于工作项类型等长列表，绕过 ONES iframe onClick 失效
- `references/reviewer-workspace-pattern.md`: **评审人独立工作台** — 区分提交人管理视图和评审人工作台的架构模式，条件 Tab + 默认首页签实现双视角，含材料只读、指标着色、意见提交、工作项关联的一屏到底布局。
- `references/workspace-slot-pattern.md`: **ones:workspace:new 我的工作台插槽** — 配置模板、HTML 入口模式、数据加载（无项目上下文）、当前用户自动识别、新建工作项 URL 构建
- `templates/wiki-macro-toolbar-full.tsx`: 完整 WaveDrom toolbar 模板（React.createElement + 内联样式 + ErrorBoundary + CDN 加载 + SVG→PNG 导出）。已验证在 ONES v6.100.22 可用。
- `templates/wiki-macro-inline-editor.tsx`: **推荐架构** — render 模块内嵌编辑器 overlay（`position: absolute`），完全绕过 ONES toolbar 系统。已验证可用环境: ONES v6.100.22。
- `templates/plugin-user-manual.md`: **插件使用手册模板** — 标准 7 段结构（概述、安装、配置、使用、模块、联动、FAQ），配合插件交付使用。

For exact endpoint fields, event payloads, or slot context props, search the relevant index first, then inspect the specific official page or local extracted page if available. Do not invent schemas from memory.

Note: `ones:wiki:editor:embed` is a **business ability** (under Wiki → Wiz Editor → 简易宏), NOT a slot. It won't appear in `references/slots-index.md`. Look in `references/docs-index.md` under `zh-CN/docs/abilities/business/wiki/wiz-editor/wiki-macro/`.

## First Checks

Before evaluating or editing a project:

1. Confirm whether it is 1.0 or 2.0.
   - 1.0 indicators: `config/plugin.yaml`, `backend/`, `web/`, `workspace/`, `npx op`, `.opk`.
   - 2.0 indicators: `opkx.json`, `.opkx`, `.ones/ones-app-specs`, `ones build`, hosted app model.
2. Inspect existing `config/plugin.yaml`, `backend/src`, `web/src/modules`, and package scripts before changing anything.
3. Identify plugin type and distribution policy early:
   - Team plugin vs organization plugin. Plugin type is fixed after install.
   - `simple` vs `standard` policy. Policy is fixed after install.
4. Clarify target environment only when it changes implementation:
   - SaaS vs private deployment.
   - ONES version.
   - Team-level or organization-level install.
   - Whether the user wants local debug, test `.opk`, or release `.opk`.

## Capability Mapping Flow

When a user asks whether a requirement can be done:

1. Rewrite the requirement into concrete actions and affected ONES objects.
2. Map each action to one or more 1.0 capability families:
   - UI entry or UI replacement: Slot module.
   - Plugin backend endpoint: ONES interface registration.
   - Standard ONES data access: OpenAPI or plugin OpenAPI access.
   - Async system trigger: Event subscription.
   - Plugin-owned persistent data: entity storage or object storage.
   - Account/login/notification/custom permission/project/wiki/testcase customization: basic or business ability.
   - Runtime extension such as form control, manhour validator, MFA: feature extension.
3. Search the relevant reference index. For exact evidence, inspect the specific docs page.
4. Classify each item as `supported`, `partially supported`, `unsupported`, or `requires clarification`.
5. State the implementation path in 1.0 terms: `plugin.yaml` fields, generated files, backend functions, slot module, dependencies, and verification command.

## Implementation Rules

- Use the 1.0 CLI flow. Create projects with `ones create`; add modules with `npx op add module`; add submodules with `npx op add sub-module`; add abilities with `npx op add ability`; add events with `npx op add event`.
- Use `npx op login`, `npx op pickteam local`, and `npx op invoke run` for local debug.
- After changing `config/plugin.yaml`, run `npx op invoke clear` before `npx op invoke run` so remote debug config updates.
- **Validate plugin.yaml after every hand-edit**: `npx op format config/plugin.yaml`. This catches schema violations early — missing `name`, wrong field names (`type`→`abilityType`/`eventType`), config-as-object instead of config-as-array, etc. Fix iteratively until it passes.
- Package test builds with `npx op packup`; package production builds with `npx op packup --release`.
- **Always version the .opk filename**: rename after build: `mv ProjectName.opk ProjectName-v1.0.1.opk`. This avoids confusion when iterating. Users expect to see which version they're installing.
- **Bump `service.version` on every change** before packing. Use semantic versioning: patch for fixes, minor for new features. The packup prompt's `minor`/`patch` modes modify `plugin.yaml` in-place; if you bump manually, choose `no-modify`.
- For upgrades, keep `service.app_id` unchanged, increment `service.version`, and keep `config/upgrade.yaml` present.
- Do not overwrite prior `.opk` deliverables unless the user asks. Prefer a versioned filename.
- Do not store long-lived state in backend globals. The backend is method-invoked through the node-host sandbox and can restart.
- Keep event handlers idempotent by `eventID`; the platform may retry up to 5 times for transport failures.
- Do not do long-running work in lifecycle functions.
- **Entity Storage**: KV model via `@ones-op/sdk/node`. Import `{ storage } from '@ones-op/sdk/node'`, then `storage.entity('name')` returns a typed entity with `.get(key)`, `.set(key, value)`, `.delete(key)`, `.query().getMany()`, `.batchSet(...)`. Entities MUST be declared in plugin.yaml `storage.entities` section with attribute types `text|integer|float|boolean` and indexes with `range_attribute`. See `references/entity-storage-guide.md` for full API, entity schema format, and common pitfalls. Do NOT use `@ones-op/node-entity-storage` — that package does not exist in the ONES registry.

## Pitfalls

See `references/opk-build-pitfalls.md` for build cache, Logger API, OPFetch limitations, diagnostic endpoints.
See `references/onesql-openapi-integration.md` for ONESQL OpenAPI (FetchAsAdmin, oauth scope, pitfalls).
See `references/entity-storage-limits.md` for entity write limits and getMany() defaults.
See `references/task-event-handler-guide.md` for TaskEventHandler — work item interception, remediation locking.

- **ONES UUID 模型**：工作项类型有**两层 UUID**——`IssueTypeScope.uuid`（项目内作用域，stamps `uuid` 字段）和全局 `issue_type_uuid`。`tasks/add3` 必须用 scope UUID。ONES UUID 是 8 位字符串（如 `EwcApDyq`），**永远不要按长度过滤**。
- **`getOpenApiToken` 在 demo688 v3.14 不可用**：抛出 `loadingManage not found`。不要在后端 `createIssue` 中用 Open API 兜底。
- **`stamps/data` 响应格式**：可能是 `{issue_type_config: {issue_type_configs: [...]}}`（嵌套对象），不是裸数组。需要同时处理数组和嵌套对象两种格式。
- **`stamps/data` POST body 必须为 `{"issue_type_config": <timestamp>}`**，空 body 返回 400 `Malformed.JSON`。
- **项目 GraphQL 查询需要 `key` 参数**：`{ project(key: "project-<uuid>") {...} }`，不是 `uuid`。
- 完整工作项类型/创建回退链详见 → `references/issue-types-tiered-fallback.md`

### Settings 模块 API 调用受限（eval 沙箱）

`moduleType: settings` 的模块运行在 ONES eval 沙箱中，可能存在以下限制：

- **`/api/plugin/{app_id}/...` 路径返回 302 重定向到登录页** — eval 沙箱中的 iframe 可能缺少 session cookie（SameSite 或 sandbox 属性导致）。
- **`/project/api/project/team/{uuid}/plugin/{app_id}/...` 等变体路径可能被 Tengine 代理直接拒绝（空 body 404）**，不同 ONES 版本行为不一致。

**推荐替代方案**: 将配置/总览页面改为 **SidebarMenu 能力 + `ones:app:new` 模块**。⚠️ 注意：v1.1.0 验证发现 SidebarMenu 子模块同样运行在 iframe 中，**与 settings 面临相同的 cookie 隔离问题**。`ones:project:component:new` 是唯一直接渲染在页面 DOM 中的模块类型，API 调用不受此限制。

**跨模块代码复用**: 当多个模块需要共享组件时，将共享 API 放在主模块 `api.ts` 中，其他模块通过相对路径 import。组件用 `export { Component }` 导出，入口文件各自 `ReactDOM.render` 挂载。详见 `references/sidebar-module-migration.md`。

### SidebarMenu 侧边栏菜单配置

使用步骤：
1. 在 `plugin.yaml` 添加 `ones:app:new` 模块（支持子模块）和 `SidebarMenu` 能力
2. 安装后需在 ONES「配置中心 → 系统偏好设置 → 侧边栏菜单」中启用入口

```yaml
modules:
  - id: my-sidebar
    moduleType: ones:app:new
    title: 我的应用
    modules:
      - id: sub-page-1
        title: 子页面1
        entry: modules/my-sidebar/sub-page-1/index.html

abilities:
  - id: my-sidebar-menu
    name: 侧边栏菜单
    version: 1.0.0
    abilityType: SidebarMenu
    relateModule:
      systemMenu: my-sidebar
```

⚠️ **SidebarMenu 的子模块同样运行在 eval 沙箱中**，与 settings 模块面临相同的上下文提取问题。已验证 `window.location`（所有变体）、`document.scripts`、`__ONES_MF_ENV__`、`frameElement`、`onesEnv`、`parent.hash` **全部无法提取 `team_uuid`**。详见 `references/sidebar-context-extraction-8-rounds.md`。

### OPK 打包后 `dev_` 前缀处理

`npx op packup` 在 `no-modify` 模式下仍会在输出的 `plugin.yaml` 中自动给 `app_id` 加 `dev_` 前缀。如果需要不带前缀的 app_id，手动修复 OPK：

```bash
cd /tmp && mkdir opk_fix && cd opk_fix
gunzip -c /path/to/output.opk | tar xf -
sed -i 's/app_id: dev_XXXXXX/app_id: XXXXXX/' config/plugin.yaml
tar cf - * | gzip -c > /path/to/fixed.opk
```

注意：修改后前端代码中的 `APP_ID` 常量需与修复后的 app_id 保持一致。

### API 路径格式总结

| 路径格式 | 适用场景 | 备注 |
|---|---|---|
| `/api/plugin/{app_id}/{path}` | 项目组件、侧边栏模块 | 标准路径，需要 session cookie |
| `/project/api/project/team/{uuid}/plugin/{app_id}/api/{path}` | settings 模块（某些环境） | 行为因 ONES 版本而异；demo688 环境已验证不可用 |
| `/project/api/project/plugin/{app_id}/{path}` | 公共端点 | 仅 `/oauth` 等内置端点可用 |

### 跨模块代码复用

当多个模块需要共享组件或 API 时：
- 将共享的 API 函数放在 `dcp-review-tab/api.ts` 等主模块中
- 其他模块通过相对路径 import（如 `../../dcp-review-tab/api`）
- 组件通过 `export { ComponentName }` 导出，再由入口文件 `ReactDOM.render` 挂载



### 模块入口格式（最常见错误）
ONES 1.0 模块入口必须是**自执行脚本**调用 `ReactDOM.render()` 挂载到 `#ones-mf-root`，**不能**只是 `export default Component`。ONES 的微前端 parcel 加载器不会主动调用导出的组件。

```tsx
// ✅ 正确
ReactDOM.render(<App />, document.getElementById('ones-mf-root'))

// ❌ 错误 — 会导致 "模块加载失败"
export default App
```

### 模块类型选择
- `ones:project` — **会影响所有项目**，不要用于可选功能
- `ones:project:component:new` + `ProjectCustomComponent` 能力 — 项目管理员主动添加后才出现，不影响现有项目
- `ones:workspace` — 在工作台侧边栏显示的自定义页面（已废弃）。不适合插件配置页 — 配置页应使用 `settings`
- `ones:workspace:new` — **我的工作台插槽**。在 ONES 侧边栏「我的工作台」中创建新页签，一个插件最多 10 个。entry 使用 `modules/xxx/index.html`（HTML 入口，非 .tsx）。详见 `references/workspace-slot-pattern.md`
- `settings` — **插件管理后台配置页**。在配置中心→插件管理→点开插件详情页中新建一个 tab，用于自定义配置页。通过 `npx op add module` → 选择 `settings` 生成。插件启用后可访问。详见 ONES 官方文档「插件自定义配置」→「新建选项卡」。

### 事件类型格式
必须用完整格式：`ones:project:issue:created`，不能用 `issue-created`。事件类型名、eventContext 字段、eventData payload 映射的完整指南见 `references/event-handling-guide.md`。

### Entity Storage 属性
所有 entity 属性必须有 `default` 值：text → `""`, integer/float → `0`, boolean → `false`。

### 能力配置类型
`Switch` 类型的 config 项，value 必须是布尔值（`false`），不能是字符串（`'false'`）。否则安装失败：`TypeCastFail: key: is_support_copy; type: boolean; value: false;`。

### Logo 文件
`plugin.yaml` 中 `logo: null` 是最安全的选择。指定 logo 文件（如 `logo: logo.svg`）后，ONES 构建系统将文件放在 `web/dist/logo.svg`，但 ONES 运行时从插件根路径请求 `plugin/.../logo.svg`，导致 404。这个 404 在某些 ONES 版本中会导致安装失败。

### @babel/runtime-corejs3 问题
ONES 构建系统硬编码了 `@babel/plugin-transform-runtime` 的 `corejs: 3`。生成的 polyfill 在 ONES eval 沙箱中可能失败。这是 ONES 系统的已知行为，大多数情况下不影响运行。v1.0.1 遇到的 `o.f is not a function` 错误实际是模块入口格式问题导致的连锁反应。

### 模块入口不要引入 ONES wrapper 包
不要在 web 模块入口 import `@ones-op/bridge`、`@ones-design/core` 等包 — 会导致 webpack 构建挂起。使用裸 `ReactDOM.render()` 即可。

### 版本号与文件名
用户要求文件名带版本号：`DCP决策评审-v1.0.3.opk`。每次修改插件后走 `op packup`（选 `no-modify`），手动改 plugin.yaml 版本号。

### 上传方式
使用 `HOME=/root bypy upload <file> "/Hermes/"` 上传到百度网盘。

### Plugin.yaml schema: abilities, events, and modules field naming

Hand-writing `config/plugin.yaml` without using `npx op add ability`/`npx op add event` often produces schema violations. The required field names differ from what you'd expect:

**Abilities section** (each item requires these fields):
```yaml
abilities:
  - id: my-ability-id
    name: 我的能力
    abilityType: custom-permission   # ← NOT 'type'
    version: 1.0.0
    config:                          # ← MUST be an array, NOT an object
      - key: value
```

Common mistakes and their fixes:
| Wrong | Right | Error message |
|-------|-------|--------------|
| `type: custom-permission` | `abilityType: custom-permission` | `Required at path [abilities,0,abilityType]` |
| `version` missing | `version: 1.0.0` | `Required at path [abilities,0,version]` |
| `name` missing | `name: 我的能力` | `Required at path [abilities,0,name]` |
| `config: {key: val}` | `config: [{key: val}]` | `Expected array, received object` |

**Events section** (each item requires these fields):
```yaml
events:
  - id: on-issue-created
    eventType: ones:project:issue:created   # ← NOT 'issue-created', NOT 'type'
    function: onIssueCreated
  - id: on-issue-status-changed
    eventType: ones:project:issue-status:changed
    function: onIssueStatusChanged
```

Common event types and their namespaced forms are documented in `references/event-handling-guide.md`.

**Abilities that DO NOT need declaration:**
- `entity-storage` — always available, just use `import { storage } from '@ones-op/sdk/node'`
- General notifications via ONES Notice SDK — use `send-short-message` ability only for SMS

**Valid ability types** (confirmed via `npx op add ability` interactive prompt, 2026-06):
`account`, `api-register-jack`, `check-job-status`, `configuration-page`, `custom-card`, `custom-code-repository`, `custom-permission`, `email-intercept`, `item-handler`, `item-mutation`, `layout-custom-issue-tab`, `layout-custom-quick-action`, `project-custom-component`, `script-field-float`, `script-id`, `send-short-message`, `sidebar-menu`, `simple-auth`, `task-event-handler`, `testcase-report-custom-component`, `third-import`, `timer-task`, `update-field-group`, `update-script-field`, `user-list-filter`, `web-service`

### Entity Storage: KV model, not SQL

Entity storage is a **key-value store**, NOT a relational database. Common misconceptions that will waste hours:

### Entity text field `length` limits — excessive values cause upgrade failure

**Symptom**: Plugin upgrade fails immediately (event_status 34) after adding a new entity attribute with a large `length` value (e.g., `length: 10485760` for base64 file storage). No JavaScript errors — the ONES server-side validator rejects the entity schema.

**Root cause**: ONES enforces maximum `length` values for entity text attributes. The limit appears to be well under 1MB based on testing (10,485,760 fails; 256 succeeds). The largest text fields in typical ONES plugins are ~32768 bytes. When adding new text fields, keep `length` ≤ 256 unless you have explicit confirmation that larger values work in your deployment.

**Fix**: Use small `length` values matching existing fields (256 is safe). If you need to store large data, use a different storage mechanism — entity storage is not designed for large binary/text blobs.

### `EntityAttrDeletedForbidden` — entity attributes can NEVER be deleted

**Symptom**: Plugin upgrade fails with `EntityAttrDeletedForbidden: entity name:dcp_review_material attr:file_data is forbidden to be deleted`. You removed a previously-added attribute from plugin.yaml and built a new version.

**Root cause**: ONES entity storage schema is append-only for attributes. Once an attribute is created (even in a failed/partial upgrade), it exists permanently for that entity. Removing it from plugin.yaml causes the upgrade validator to reject the change.

**Fix**: Keep the attribute in plugin.yaml with corrected parameters (e.g., reduce `length` from 10MB to 256). You can change an attribute's parameters but cannot delete it. The code layer can simply not use the field.

### `EntityAttrLengthChangeForbidden` — attribute length changes may also fail

**Symptom**: After adding an attribute with excessive `length` (e.g., 10485760), you reduce it to 256 in the next version. Upgrade fails with "升级失败，发生未知错误" (not the explicit `EntityAttrDeletedForbidden` message, but the same class of schema-immutability error).

**Root cause**: ONES appears to enforce immutability on entity attribute length as well as existence. Once an attribute is created with a specific length, changing that length in a later version causes the upgrade validator to reject the change.

**Fix**: Match the EXACT length from the version where the attribute was first created. If the first version that introduced the attribute had `length: 10485760`, all subsequent versions must use `length: 10485760`. The code layer can simply not store large values — the schema length is a maximum, not a requirement.

**Key rule**: Entity attributes are append-only AND immutable in all parameters (type, length, default, etc.). Plan carefully before the first install. Every attribute and its exact configuration is permanent.

**Implication**: Plan entity attributes carefully before the first install. Every attribute you add is permanent with its exact configuration. Prefer fewer, more flexible attributes over many narrow ones.

| ❌ Wrong (pre-2026-06 docs/assumptions) | ✅ Correct (verified 2026-06-11) |
|----------------------------------------|----------------------------------|
| `import { EntityStorage } from '@ones-op/node-entity-storage'` | `import { storage } from '@ones-op/sdk/node'` |
| `new EntityStorage('table').query({filter})` | `storage.entity('name').query().getMany()` → filter in app layer |
| `entity.insert(obj)` | `entity.set('key', obj)` |
| `entity.update(filter, {$set})` | `entity.set('key', partialObj)` (overwrites, no $set ops) |
| `entity.delete(filter)` | `entity.delete('key')` |
| Tables in `workspace/plugin.sql` | Entities declared in `plugin.yaml` `storage.entities` |
| `{ type: string }` for attributes | `{ type: text, length: N }` (`string` is NOT valid) |

**Entity config in plugin.yaml**:

**Common module types** (verified via `npx op add module` interactive list, 2026-06):
- `ones:project:component:new` — **project custom component** (opt-in per project, use with `ProjectCustomComponent` ability). **Preferred over `ones:project`.**
- `ones:project` — **⚠️ global: appears in ALL projects' module lists** when plugin is enabled. Use only when the module must be available in every project. Prefer `ones:project:component:new` + `ProjectCustomComponent` ability for project-specific features.
- `ones:workspace` — custom page in workspace sidebar area (max 1 per plugin). ⚠️ Avoid for plugin-level config pages — use `settings` instead.
- `settings` — **plugin management config tab**. Creates a custom tab in 配置中心 → 插件管理 → plugin detail page (appears before the 日志 tab). Generated via `npx op add module` → select `settings`. Requires ONES v3.6.0+. This is the ONES 1.0 \"插件自定义配置\" ability's \"新建选项卡\" mode — you render your own React component as a slot within the plugin management page. Entry uses `index.html` or `index.tsx` (webpack auto-generates HTML). Only accessible when the plugin is enabled.
- `ones:wiki` — wiki space module
- `ones:testcase` — test case library module
- `ones:desk` — desk/helpdesk module
- `ones:performance` — performance dashboard module
- `ones:plan` — project plan module
- `ones:desk:index` — desk index page
- `ones:manhour:report` — manhour report
- See `npx op add module` interactive prompt for the full current list (~40+ types).

**Module entry paths**: In plugin.yaml, entry paths are relative to `web/src/`. So `web/src/modules/my-tab/index.tsx` → `entry: ./modules/my-tab/index.tsx`. Do NOT prefix with `./src/` — that produces `web/src/src/modules/...` 404.

**Validation**: always run after editing `plugin.yaml`:
```bash
npx op format config/plugin.yaml
```
If it fails, read the error path carefully (e.g. `[abilities,0,config]` means first ability's config) and fix iteratively until the command completes without error.

**Workflow for writing plugin.yaml manually**:
1. Write draft
2. `npx op format config/plugin.yaml` → read error
3. Fix field name or structure
4. Repeat until format passes
5. Commit the auto-formatted version (the CLI may reorder/trim fields)

### Wiki 简易宏 Toolbar JSX/CSS 问题
在 `ones:wiki:editor:embed` 的 toolbar 子模块中，**JSX 编译或 CSS import 会导致 bundle 在 ONES iframe sandbox 中加载失败**（无任何错误日志，JS 根本不执行）。
- ✅ 使用纯 `React.createElement` + 内联样式
- ❌ 不要使用 JSX 语法
- ❌ 不要 `import './index.css'`

### `useDocumentInfo` 正确 API
- 用户数据在 `doc.data`（**不是** `doc.savedData`）
- doc keys: `saveData, data, toolbarState, isTriggerByUser, editable, goToState, destroy, id, exportSpec, uploadResource, getApiService, status, setStatus`
- 导出格式：`{type: 'image', data: resourceId}`（不是 `imageData` 嵌套）
- 关闭 toolbar：`lifecycle.destroy()`（不是 `goToState`）
- 导出图片流程：SVG → Canvas → toBlob → File → uploadResource

### `useDocumentInfo` 检测页面编辑态：用 `doc.editable`，不是 `doc.editing`

`useDocumentInfo()` 返回对象中**没有 `editing` 或 `isEditing` 属性**。任何试图通过 `doc?.editing ?? doc?.isEditing ?? false` 检测编辑态的代码都会得到 `false`，导致：

- 编辑按钮被条件隐藏（`!editing && pageEditing &&` → 永远不显示）
- `openEdit()` 被守卫阻止（`if (!pageEditing) return` → 点击无反应）

**✅ 正确做法**：用 `doc?.editable`（v1.0.24 验证）：

```tsx
// ONES 页面编辑态：doc.editable 在编辑态为 true，查看态为 false/undefined
const pageEditing = doc?.editable ?? false

// 注意：pageEditing 必须在 doc null guard 之前声明！
// 因为 doc === null 时 doc?.editable 安全返回 undefined → ?? false → false
// 而 if (!doc) return 在 pageEditing 声明之后，不会影响
```

完整模式（三个门禁点）：

```tsx
function App() {
  const doc = useDocumentInfo<any, boolean>()
  // 1. 检测编辑态（必须在 null guard 之前，因为 doc 可能为 null）
  const pageEditing = doc?.editable ?? false

  if (!doc) return <div>加载中…</div>

  // 2. openEdit 加守卫
  const openEdit = useCallback(() => {
    if (!pageEditing) return
    // ...
  }, [pageEditing])

  // 3. 编辑按钮只在编辑态显示
  return (
    <div>
      {!editing && pageEditing && <button onClick={openEdit}>✏️ 编辑</button>}
      {/* 图表 ... */}
    </div>
  )
}
```

**为什么 `pageEditing` 必须在 `if (!doc) return` 之前声明**：`doc` 可能短暂为 `null`（`saveData` 后 ONES 状态切换），`doc?.editable` 的可选链在 null 上安全返回 `undefined` → `?? false` → `false`，不会崩溃。但如果 `pageEditing` 声明在 null guard 之后，TypeScript 推导不出正确的依赖关系。

**退出编辑态自动关闭编辑器**（可选）：

```tsx
useEffect(() => {
  if (!pageEditing && editing) {
    setEditing(false)  // 用户退出页面编辑 → 关闭插件编辑器
  }
}, [pageEditing, editing])
```

### `@ones-design/core` version mismatch

The template `web/package.json` specifies `@ones-design/core@^2.33.4` but the ONES partner registry (`https://npm.partner.ones.cn/registry/`) only has versions up to `2.30.0-beta.11` (as of 2026-06). `npm install` will fail with `ETARGET No matching version found`.

**Fix**: Two-file edit:

1. `web/package.json`: change devDependencies to match available versions:
   ```json
   "@ones-design/icons": "^3.0.0-beta.12",
   "@ones-design/core": "^2.30.0-beta.11"
   ```

2. Root `package.json`: add overrides so workspace packages resolve correctly:
   ```json
   "overrides": {
     "@ones-design/core": "2.30.0-beta.11",
     "@ones-design/icons": "3.0.0-beta.12",
     …
   }
   ```

Check available versions first: `npm view @ones-design/core versions --registry=https://npm.partner.ones.cn/registry/`

### `ones create` npm install timeout

`ones create -d` runs `npm install` during project scaffold, which can timeout on slow connections. The project structure is still created — just run `npm install --registry=https://npm.partner.ones.cn/registry/` manually afterward.

### `ones create` project name = directory name (not subdirectory)

`ones create -d my-plugin` creates the project files **directly in `./my-plugin/`**, NOT in `./my-plugin/my-plugin/`. If you run it from the wrong directory, it pollutes the working directory. Always create from a clean or dedicated parent directory:

```bash
mkdir projects && cd projects
ones create -d my-plugin   # creates ./projects/my-plugin/
```

If you accidentally create it in the wrong place, move `backend/`, `web/`, `config/`, `workspace/`, and `package.json` into a subdirectory and reinit git.

### `ones:wiki:editor:embed` toolbar JSX/CSS 静默崩溃

**症状**：toolbar "点击编辑没反应"，浏览器 F12 控制台**完全没有 toolbar 模块的日志**（但 render 模块日志正常）。

**根因**：ONES toolbar iframe 环境中，JSX 编译产物或 CSS import 会导致 JS bundle 在初始化阶段静默崩溃（连 ErrorBoundary 的 try-catch 都捕获不到）。

**修复**：
1. 先用 `templates/wiki-macro-toolbar-diag.tsx` 诊断 → 如果诊断版能加载，确认是 JSX/CSS 问题
2. 改写成 **`React.createElement` + 纯内联样式**，不 import 任何 CSS 文件
3. 使用 `templates/wiki-macro-toolbar-full.tsx` 作为起点
4. 不要用 `height: 100%`（ONES iframe 容器不解析百分比高度），改用 `min-height: 400px`

详见 `references/wiki-macro-guide.md` § Debugging。

### `goToState` / ONES toolbar scene 切换不可靠（致命）

在 `ones:wiki:editor:embed` 中，通过 `document.goToState()` 或 ONES 平台 toolbar 按钮触发的 `scene: toolbar` 切换**根本不可靠**。已验证场景：

- `preload: true`：首次编辑关闭后 React 被 `lifecycle.onDestroy` unmount，iframe 因 preload 持久存在，二次激活失败
- `preload: false`：`goToState` 确实触发 toolbar 模块加载（console 可见 load/render 日志），但 ONES **不显示 toolbar iframe** — 模块在后台渲染但用户不可见
- `onClick → goToState`（render 组件内手动调用）：同样问题 — 调用有效、模块加载、但不显示

**推荐方案：完全内嵌编辑器**（绕过 ONES toolbar 系统，最终验证方案）：
1. 从 `plugin.yaml` 中**删除 toolbar 子模块**（`scene: toolbar` 是可选的）
2. 在 render 模块中用 `position: absolute` overlay 实现编辑器
3. 用 `stopPropagation` 阻止 overlay 内点击冒泡
4. render 模块 wrapper 设 `minHeight: 520px; position: relative` 确保 overlay 有足够空间

详见 `references/wiki-macro-guide.md` § 阶段 5，模板 `templates/wiki-macro-inline-editor.tsx`。

**备选方案（部分场景可用）**：
- 移除 `preload: true` + render 组件加 `onClick → goToState`：仅首次插入可用，二次编辑仍可能失败
- 详见 `templates/wiki-macro-render-click-edit.tsx`。

### SVG → PNG 导出：外部 CSS 在 `<img>` 沙箱中丢失 + cross-origin 样式表不可读

**症状**：SVG 转 PNG 图片导出失败/空白。控制台可能显示 `Image load failed`、`toBlob returned null`，或 SVG 正确渲染但生成的 PNG 只剩空白/默认样式（文本样式全部丢失）。

**根因**：SVG 通过 `XMLSerializer` → Blob URL → `<img>` → Canvas 这条路径导出时，`<img>` 运行在沙箱中**无法访问父页面的样式表**。如果 SVG 元素使用了外部 CSS class（如 WaveDrom 的 `.h1`、`.s0`~`.s9`、`.muted` 等），这些样式全部丢失。

**修复（推荐）**：用 `getComputedStyle()` 遍历 SVG 每个元素，将浏览器已解析的实际样式**写入 inline style**。不依赖外部 CSS，跨域样式表也不影响。序列化后 SVG 完全自包含：

```ts
function inlineSVGStyles(svg: SVGElement) {
  const walk = (el: Element) => {
    const computed = window.getComputedStyle(el)
    const props = ['fill','stroke','font-family','font-size','font-weight','font-style',
      'text-anchor','text-decoration','opacity','stroke-width','stroke-dasharray',
      'stroke-linecap','stroke-linejoin','dominant-baseline']
    const styles: string[] = []
    props.forEach(p => {
      const v = computed.getPropertyValue(p)
      // 过滤默认值减少体积
      if (v && v !== 'normal' && v !== 'auto' && v !== 'rgba(0, 0, 0, 0)' && v !== 'none')
        styles.push(p + ':' + v)
    })
    const existing = el.getAttribute('style') || ''
    if (styles.length) el.setAttribute('style', styles.join(';') + ';' + existing)
    for (let i = 0; i < el.children.length; i++) walk(el.children[i])
  }
  walk(svg)
}

// 在 clone SVG 之后、serialize 之前调用：
const clone = svg.cloneNode(true) as SVGElement
clone.setAttribute('width', String(w))
clone.setAttribute('height', String(h))
inlineSVGStyles(clone)  // ← 关键一步
const svgStr = new XMLSerializer().serializeToString(clone)
// 继续 Blob → <img> → Canvas → toBlob → PNG 流程
```

**❌ 不推荐**：遍历 `document.styleSheets` 提取 CSS 规则再注入。ONES iframe 中大量样式表是 cross-origin，`.cssRules` 访问会静默抛异常（被 catch 吞掉），最终提取到空字符串，白费功夫。

详见 `references/wiki-macro-guide.md` § SVG → PNG 转换。

### 内嵌编辑器：SVG 元素截获点击（保存后无法再次编辑）

**症状**：保存数据后图表正常显示，但点击图表区域无反应，编辑器无法打开。控制台没有错误。

**根因**：通过 `innerHTML` / 第三方库 `renderWaveForm()` 注入 DOM 的 SVG 元素不走 React 虚拟 DOM。SVG 内部的 `<text>`、`<path>` 等子节点会**截获点击事件**，在 ONES iframe sandbox 中这些事件无法可靠冒泡到 React 父容器的 `onClick`。

**❌ 方案 A：透明绝对定位覆盖层（已实战验证失败）**

试图在 SVG 上方放置 `position:absolute` 透明 `<div>` 覆盖层来物理捕获点击。v1.0.12 验证：`saveData` 触发组件重渲染后，覆盖层的定位/层级可能失效。

**❌ 方案 B：`pointer-events: none` + wrapper onClick（已实战验证失败）**

将 `onClick` 移到外层 wrapper、SVG 容器设 `pointer-events: none` 让点击穿透。v1.0.13-14 验证：在 ONES iframe 中 `pointer-events: none` 下的事件冒泡不可靠，wrapper `onClick` 仍不触发。

**✅ 方案 C：可见「✏️ 编辑」按钮（推荐，v1.0.14+ 验证）**

在图表上方放置一个真实的 `<button>` 元素作为编辑入口——不依赖 SVG 点击冒泡、不依赖 CSS 透明层、不依赖 pointer-events 穿透。100% 可靠：

```tsx
{!editing && (
  <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '0 0 8px 0' }}>
    <button type="button" onClick={openEdit}
      style={{ padding: '4px 12px', borderRadius: 6, fontSize: 12, cursor: 'pointer',
        border: '1px solid #d9d9d9', background: '#fff', color: '#1677ff' }}>
      ✏️ 编辑
    </button>
  </div>
)}
```

**为什么前两种方案在 ONES 会失败**：ONES render iframe 有自己的事件系统层，绝对定位覆盖层和 `pointer-events: none` 穿透在 ONES sandbox 中都不可靠。**真实的 DOM 按钮永远不会被 iframe 事件系统劫持。**

### 外部 CDN 库 API 变更（WaveDrom `renderWaveForm` → `RenderWaveForm`）

**症状**：脚本加载成功（`window.WaveDrom` 存在），但调用 `.renderWaveForm()` 报 `TypeError: xxx.renderWaveForm is not a function`。控制台无任何渲染输出，预览和主图表都显示错误。

**调试方法**：打印 `window.WaveDrom` 的顶层 keys：
```ts
console.log(Object.keys(window.WaveDrom))
// 输出示例: ['ProcessAll', 'RenderWaveForm', 'EditorRefresh', 'eva', 'version']
//                       ↑ PascalCase！不是 renderWaveForm
```

**根因**：wavedrom.com CDN 的新版本改了方法名为 **`RenderWaveForm`**（PascalCase），旧版是 `renderWaveForm`（camelCase）。CDN 更新不受我们控制，未来其他版本可能再次变动。

**修复（通用 API 探测模式）**：写一个 `_resolveWD()` 函数按优先级探测多种 API 形状，返回正确引用并缓存：

```ts
function _resolveWD(): any {
  const wd = (window as any).WaveDrom
  if (!wd) return null
  // PascalCase (current CDN)
  if (typeof wd.RenderWaveForm === 'function') return wd
  // camelCase (legacy CDN)
  if (typeof wd.renderWaveForm === 'function') return wd
  // ES module wrapper
  if (wd.default?.RenderWaveForm) return wd.default
  if (wd.default?.renderWaveForm) return wd.default
  // Debug: log unknown shape
  console.warn('[WaveDrom] Unknown API keys:', Object.keys(wd).slice(0, 10))
  return null
}

// 统一渲染包装 — 不关心底层方法名
function renderWaveDrom(wd: any, signal: any, container: HTMLElement) {
  const fn = wd.RenderWaveForm || wd.renderWaveForm
  if (!fn) throw new Error('No render function on WaveDrom')
  fn.call(wd, 0, signal, container)
}
```

之后所有渲染调用都用 `renderWaveDrom(WD, data, el)` 而非直接 `WD.renderWaveForm(...)`。再也不怕 CDN 改方法名。

### `useDocumentInfo` 返回 null 导致组件崩溃（保存后空白/无响应）

**症状**：保存数据后，宏组件**完全消失或变为空白**。控制台可能有 `TypeError: Cannot read properties of null`。刷新页面后数据正常显示，但再次编辑保存后问题复现。

**根因**：ONES 的 `useDocumentInfo()` 在 `saveData()` 调用后可能**短暂返回 `null`**（ONES 内部状态切换时）。如果组件在 `doc` 为 null 时渲染并尝试访问 `doc.data`，直接抛 TypeError → React 卸载整个组件树 → 用户看到空白。

**修复**（两处保护）：

```tsx
// 1. getUserData 加顶层 null 检查
function getUserData(document: any): any {
  if (!document) return null           // ← 防止 null.data TypeError
  if (document.data != null) return document.data
  // ...
}

// 2. App 组件在最前面加 null guard
function App() {
  const doc = useDocumentInfo<any, boolean>()
  // doc 可能为 null！必须先检查
  if (!doc) return <div style={{ textAlign: 'center', padding: 24, color: '#bfbfbf' }}>加载中…</div>
  // ... 正常逻辑
}
```

**为什么 toolbar 版本没这个问题**：toolbar 模板里本来就有 `if (!doc) return ...` 的 null 检查。内嵌编辑器方案从 toolbar 迁移到 render 时可能漏掉了这个保护。

**症状**：inline overlay 编辑器正常弹出，但 textarea 无法聚焦 — 光标不可见，键盘输入和粘贴无效。控制台无任何错误。

**根因**：ONES render iframe sandbox 环境中，React 的 `autoFocus` 属性可能被忽略（iframe 焦点策略或 ONES 容器拦截）。DOM 元素已渲染但从未获得焦点。

**修复**（双重保障）：
```tsx
const taRef = useRef<HTMLTextAreaElement>(null)

// 50ms 延迟强制聚焦 — 兜底 ONES iframe 吞掉 autoFocus
useEffect(() => {
  const t = setTimeout(() => { taRef.current?.focus() }, 50)
  return () => clearTimeout(t)
}, [])

return <textarea ref={taRef} autoFocus ... />
```

同时使用 `autoFocus` + `useRef` + `useEffect` 延时聚焦，两种机制互补。已验证在 WaveDrom v1.0.8 可用。

### ONES wiki editor embed 执行上下文：eval() 在主页面，不是 iframe

**症状**：插件 render 模块代码中通过 `<script>` 标签动态加载 vendor 库（如 WaveDrom），但请求 URL 是 wiki 页面路径（如 `https://demo.ones.pro/wiki/vendor/default.js`），全部 404。`document.currentScript` 为 null，无法获取插件 dist 的 base URL。

**根因**：ONES wiki editor embed 的 render 模块代码通过 `open.27b4b37f.js` → `execScripts` → `eval()` 在**主页面上下文**执行，不是 iframe。因此：
- `document.currentScript` 为 null（eval 执行没有 script 标签）
- 动态创建的 `<script src="vendor/x.js">` 相对路径按**页面 URL** 解析，不是插件 dist URL
- 页面 URL 是 `/wiki/...`，所以请求变成 `/wiki/vendor/x.js` → 404

**✅ 正确方案：webpack module import（自包含）**

将 vendor JS 文件放到 `web/src/modules/.../vendor/` 下，用 webpack import 作为模块引入。**不要**用动态 `<script>` 标签。

```tsx
// ✅ 正确：webpack 处理 import，代码内联到 bundle
import _waveSkinModule from './vendor/default.js'
import './vendor/wavedrom.min.js'  // Browserify bundle — webpack 可处理内部 require()
// ⚠️ 关键：default.js 用 `var WaveSkin = ...` 在 webpack 模块作用域是局部变量！
// 必须手动挂到 window，否则 RenderWaveForm 内部访问 window.WaveSkin 为 undefined
;(window as any).WaveSkin = _waveSkinModule
```

webpack 会自动处理 Browserify bundle（如 `wavedrom.min.js`）内部的 `require()` 调用，整个库打包进 bundle。`window.WaveDrom` 由 `wavedrom.min.js` 显式设置（它写 `window.WaveDrom = ...`），所以不需要额外赋值。

但 **`window.WaveSkin` 需要手动赋值**：`default.js` 源文件用 `var WaveSkin = WaveSkin || {}` 声明，在 webpack 模块 IIFE 里 `var` 是局部变量，不会泄露到 `window`。必须 `(window as any).WaveSkin = _waveSkinModule`。

> **Browserify-in-webpack 兼容性**：`wavedrom.min.js` 是 Browserify 打包产物，内部有 `require("./render-wave-form.js")` 等调用。webpack 的 CommonJS 模块解析能处理这些路径，自动递归打包所有依赖。构建无报错表示兼容。如果遇到路径解析失败（`Cannot find module`），说明 Browserify 路径别名与 webpack 不兼容，需改用其他方案。

```tsx
// Import 在模块顶层已执行完毕，window 上已有 WaveDrom/WaveSkin
// loadWaveDrom() 只需检查并缓存
function loadWaveDrom(): Promise<any> {
  const win = window as any
  if (win._wd) return Promise.resolve(win._wd)
  const existing = _resolveWD()
  if (existing) { win._wd = existing; return Promise.resolve(existing) }
  return Promise.reject(new Error('WaveDrom 未加载 — 检查 import 是否执行'))
}
```

**❌ 错误方案（已验证失败）**：

| 方案 | 为什么失败 |
|------|-----------|
| `<script src="vendor/x.js">` 相对路径 | 解析为 `/wiki/vendor/x.js` → 404 |
| `document.currentScript` 获取 base URL | ONES 用 `eval()`，currentScript 为 null |
| 扫描 `document.scripts` 找 bundle 名 | eval 不创建 script 标签，扫描不到 |
| `web/public/vendor/` + CopyPlugin | 文件在 dist 根目录，但 eval 上下文里相对路径按页面解析 |

### WaveDrom `RenderWaveForm` ID 参数陷阱（webpack-bundled 版本）

**症状**：WaveDrom 加载成功（`window.WaveDrom` 存在、`API shape: PascalCase`），但渲染报 `Cannot convert undefined or null to object` 或 `Cannot read properties of null (reading 'childNodes')`。控制台显示 render 调用已执行但无 SVG 输出。

**根因**：webpack-bundled `wavedrom.min.js` 中的 `RenderWaveForm(index, source, output, notFirstSignal)` 内部实现为：

```js
module.exports = function(index, source, output, notFirstSignal) {
  renderWaveElement(index, source,
    document.getElementById(output + index),  // ← output 当 string ID 前缀用！
    window.WaveSkin, notFirstSignal)
}
```

第三个参数 `output` 是**字符串 ID 前缀**，不是 DOM 元素。传 DOM 元素对象会被转成字符串 `"[object HTMLDivElement]0"`，`getElementById` 返回 null。

**✅ 正确调用方式**：

- 给渲染容器 div 设 ID（末尾带 `-0`）：
  ```tsx
  const CONTAINER_ID = 'wvd-main-0'
  <div id={CONTAINER_ID} ref={containerRef} style={{...}} />
  ```
- 调用时传 ID 前缀（去掉 `-0`）：
  ```ts
  RenderWaveForm(0, signal, 'wvd-main-')  // getElementById('wvd-main-0') ✓
  ```

**临时 div（如导出场景）**：必须 `document.body.appendChild(tmp)` 才能被 `getElementById` 找到，用完后 `removeChild`。

```ts
const tmp = document.createElement('div')
tmp.id = 'wvd-export-0'
document.body.appendChild(tmp)  // 必须在 DOM 里
try {
  RenderWaveForm(0, data, 'wvd-export-')
  const svg = tmp.querySelector('svg')
  // ...
} finally {
  if (tmp.parentNode) tmp.parentNode.removeChild(tmp)
}
```

**统一 render wrapper（推荐）**：

```ts
function renderWaveDrom(wd: any, signal: any, containerIdPrefix: string) {
  const fn = wd.RenderWaveForm || wd.renderWaveForm
  if (!fn) throw new Error('No RenderWaveForm on WaveDrom')
  fn.call(wd, 0, signal, containerIdPrefix)  // 第三个参数是 ID prefix，不是 DOM 元素
}
```

### `getOpenApiToken` 返回类型是 `string | undefined`，不可赋值给 `string`

`getOpenApiToken({ teamID })` from `@ones-op/fetch` returns `string | undefined`. Declaring `let token = ''` (inferred as `string`) causes:

```
semantic error TS2322: Type 'string | undefined' is not assignable to type 'string'.
```

**Fix**: Explicitly type the variable:

```typescript
// ❌ Wrong — TS2322
let token = ''
try { token = await getOpenApiToken({ teamID: tuid }) } catch {}

// ✅ Correct
let token: string | undefined = ''
try { token = await getOpenApiToken({ teamID: tuid }) } catch {}
```

### `env.teamUUID` — TypeScript 类型不包含此属性，需 `as any` 转换

`env` from `@ones-op/sdk/backend` is typed as a strict module namespace without `teamUUID`. Accessing `env.teamUUID` causes:

```
Property 'teamUUID' does not exist on type 'typeof import("@ones-op/sdk/dist/types/packages/strict/env/index")'.
```

**Fix**: Cast to `any` for runtime-only properties:

```typescript
// ❌ Wrong — TS2339
const tuid = env.teamUUID

// ✅ Correct — env is injected at runtime with teamUUID
const tuid = (env as any).teamUUID as string
```

This applies to any runtime-injected properties on `env` that aren't in the TypeScript declarations — `teamUUID`, `pluginID`, etc. are available at runtime in ONES backend container but missing from types.

### `Logger.warn` does not exist — use `Logger.info`

ONES `@ones-op/node-logger` exports `Logger` with a limited set of methods: `info`, `error`, `debug`. There is NO `warn` method. Replace all `Logger.warn(...)` with `Logger.info(...)` or `Logger.error(...)`.

### PluginRequest body/params typing — cast to `any`

`PluginRequest` from `@ones-op/node-types` declares `body` as `string | Record<string, any> | Uint8Array | undefined` and does NOT have a `params` property. TypeScript will reject `.uuid`, `.issue_type_detail`, `.field_values`, `.params`, and other property access. **Fix:** either declare function signatures as `(req: any)` or add `const body: any = req.body || {}` at the top of each handler. The runtime always passes a properly structured object.

### `const` declaration order in React components — declare data before `useState` that references it

**Symptom**: TypeScript error `TS2448: Block-scoped variable 'rv' used before its declaration` when using a destructured prop in a `useState` initializer. The build may still succeed (rollup/babel transform doesn't catch it), but the ONES validator may reject the plugin during upgrade.

**Root cause**: `const` is block-scoped and NOT hoisted like `var`. In React functional components, you must declare derived variables BEFORE using them in hooks:

```tsx
// ❌ Wrong — rv used before declaration
const ReviewDetail = ({ data }) => {
  const [activeTab, setActiveTab] = useState(rv.status === 'reviewing' ? 'workspace' : 'materials')
  const rv = data.review  // ← declared too late
  // ...
}

// ✅ Correct — rv declared first
const ReviewDetail = ({ data }) => {
  const rv = data.review  // ← declare first
  const [activeTab, setActiveTab] = useState(rv.status === 'reviewing' ? 'workspace' : 'materials')
  // ...
}
```

This is especially important when the `useState` initializer conditionally sets a default tab or view based on a derived value from props.

### URL path parameter extraction for nested routes — `getParam()` must handle sub-paths

**Symptom**: Backend API handlers for nested URLs like `/dcp/review/{uuid}/indicators` or `/dcp/review/{uuid}/material-status` fail with 404 ("评审单不存在"). The handler receives the sub-path segment (e.g., `"indicators"`) as the UUID instead of the actual review UUID.

**Root cause**: A naive `getParam()` that extracts the last path segment breaks for URLs where the parameter is followed by more segments. For `/dcp/review/{uuid}/indicators`, extracting the last segment gives `"indicators"`, not the UUID.

**Fix**: Use explicit regex patterns for known URL structures instead of relying on position heuristics:

```typescript
function getParam(req: any, name: string): string {
  if (req.params?.[name]) return req.params[name]
  const url = req.url || req.path || ''

  // 1. Try named match: /{name}/{value}
  const named = url.match(new RegExp(`/${name}/([^/]+)`))
  if (named) return named[1]

  // 2. Explicit patterns for known URL structures
  if (name === 'review_uuid') {
    const rv = url.match(/\/dcp\/review\/([^/]+)/)
    if (rv) return rv[1]
  }
  if (name === 'project_uuid') {
    const pj = url.match(/\/by-project\/([^/]+)/)
    if (pj) return pj[1]
  }

  // 3. Last-resort: last path segment (only works for non-nested URLs)
  const last = url.match(/\/([^/]+)\/?$/)
  if (last && last[1] !== name) return last[1]
  return ''
}
```

This affects ALL sub-path operations on a resource — `indicators`, `material-status`, `reviewers`, `opinion`, `link-issue`, `generate-resolution`, `supplement`, `audit-log`, `start`, etc. The fix is a one-time change to `getParam` that benefits every endpoint.

### `ones:issue` is NOT a valid module type — verify via `op packup` constraints check

`ones:issue` does not exist as a module type. The `op packup` → "Checking constraints" step validates module types and will reject unknown types with a clear error (`ones:issue is not a valid module`). This is the fastest way to verify a module type without running the interactive CLI.

If you need issue-level module embedding, fall back to:
- `ones:project:component:new` + `ProjectCustomComponent` ability (per-project opt-in)
- `ones:project` (appears in all projects — use with caution)
- `ones:workspace` with URL-based project/issue context

### ONES upgrade failure `event_status: 34` — server-side async failure despite API success\n\n**Symptom**: Upload OPK returns `{\"is_upgrade\": true, \"new_version\": \"1.0.2\"}`, the upgrade API returns `{\"data\": true}`, but `list_status` shows `event_status: 34, reason: \"升级失败，发生未知错误\"` and the version stays on the old one. No JavaScript errors in the console.\n\n**Root cause**: ONES processes plugin upgrades asynchronously. The `upgrade` API acknowledge success means the upgrade was queued, but the server-side deployment (entity migration, file extraction, module compilation) can fail silently. Common causes:\n- **Invalid `config` field format** in `service:` section — writing an ability-style config array under `service.config` causes the async processor to fail with no actionable error. `service.config` must be either `null` or a valid service config array (different schema from ability config).\n- **Bumped `service.version` without enough content difference** — the server may reject an upgrade that appears identical to the installed version (e.g. only rebundling with different hashes). Change at least one functional field to force differentiation. **Critical**: frontend-only changes (new React components, UI fixes) WITHOUT corresponding backend changes can trigger this because ONES compares backend bundle hashes. Adding a version log message in the backend's `Enable()` function is the simplest way to differentiate versions.\n- **Transient server state** — retrying the exact same OPK upload + upgrade after a few minutes sometimes succeeds with no code changes.\n\n**Fix workflow**:\n1. Verify `config/plugin.yaml` → `service.config` is `null` (not a wrongly-formatted array)\n2. Bump `service.version` (e.g. 1.0.2 → 1.0.3)\n3. Rebuild: `echo \"\" | npm run packup`\n4. Rename: `cp OpkName.opk OpkName-v1.0.3.opk`\n5. Upload → Upgrade in ONES plugin manager\n6. After upgrade, check `list_status` — if still status 34, inspect the newly deployed OPK content for schema issues\n\n### `service.config` — format is NOT the same as ability `config`\n\n**Symptom**: Upgrade fails with \"插件自定义配置格式错误\" or `event_status: 34` after adding a config array to `service.config`.\n\n**Root cause**: The `config` field under `service:` has a different schema than `config` under `abilities[].config`. Writing an ability-style config:\n\n```yaml\n# ❌ Wrong — ability config format in service section\nservice:\n  config:\n    - key: some_key\n      fieldType: Text\n      show: false\n      value: some_value\n```\n\ncauses the ONES server to reject the plugin during upgrade. The service config schema requires different fields (at minimum, different structure).\n\n**✅ Correct**: Use `config: null` unless you know the exact service config schema.\n\n### `bypy` upload path — use `/hermes/` directory\n\nWhen uploading OPK files to Baidu Netdisk via `bypy`, place them in the `/hermes/` directory (not root):\n\n```bash\nbypy upload \"PluginName-v1.0.3.opk\" \"/hermes/PluginName-v1.0.3.opk\"\n```\n\n### Entity `set(key, value)` — write-read consistency delay

**Symptom**: After `entity.set(key, value)`, an immediate `entity.query().getMany()` (or `qAll()`) does NOT return the newly written data. The frontend refreshes and sees stale data. A second refresh a moment later shows the correct data.

**Root cause**: ONES entity storage has eventual consistency at the read level. Writes are not guaranteed to be visible to subsequent reads within the same request cycle. There appears to be a brief propagation delay (observed ~500ms).

**Fix**: After backend writes that must be reflected in a subsequent detail/list query (e.g., file upload, status change), add a delay on the frontend before refreshing:

```typescript
// ✅ Add delay before refresh after write
await api.uploadMaterialFile(uuid, data)
setTimeout(() => onRefresh(), 500)  // 500ms delay for storage propagation
```

Alternative: update local React state optimistically without waiting for backend confirmation, then refresh silently in the background to reconcile. This provides instant UI feedback while the storage catches up.

### Project UUID vs short identifier — `rv.project_uuid` may store identifier not UUID

**Symptom**: Clicking "新建工作项" from a reviewer workspace redirects to the wrong URL or shows "Model.RequestParam的Field.uuid不合法". The stored `project_uuid` value (e.g., `LIXM`) is a short project identifier, not the real UUID (e.g., `RXbUNSu86bTEQQtA`).

**Root cause**: The frontend extracts the project identifier from `window.parent.location.hash` (which matches `\/project\/([A-Za-z0-9]+)`). ONES URLs use short identifiers in the hash for some views. When constructing URLs that need the real UUID (like creating issues), the short identifier causes validation failures.

**Fix — Approach A (recommended): Pass reliable `projectUuid` via component props**. The parent App component already extracts the project UUID from `window.parent.location` in `useEffect`. Pass it down through the component hierarchy instead of relying on `rv.project_uuid` from DB storage:

```tsx
// App component — already has reliable projectUuid from parent window
const [projectUuid, setProjectUuid] = useState('')
useEffect(() => {
  let puid = ''
  try { puid = new URLSearchParams(window.parent.location.search).get('projectUUID') || '' } catch {}
  if (!puid) {
    try { const m = window.parent.location.hash.match(/\/project\/([A-Za-z0-9]+)/); if (m) puid = m[1] } catch {}
  }
  if (!puid) {
    try { const m = document.referrer.match(/[?&]projectUUID=([^&]+)/); if (m) puid = m[1] } catch {}
  }
  if (puid) setProjectUuid(puid)
}, [])

// Pass to detail view
<ReviewDetail projectUuid={projectUuid} ... />

// In ReviewDetail, pass further down
<LinkedIssuesPanel projectUuid={projectUuid} ... />
<ReviewerWorkspace projectUuid={projectUuid} ... />

// In child components, use projectUuid for redirect URLs
window.parent.location.href = `.../project/${projectUuid}/issue/create`
```

**Fix — Approach B: ONES project exchange API**. For modules that DON'T have access to the parent window URL (e.g., standalone `ones:workspace:new` modules), use the ONES project identifier exchange API:

```typescript
async function resolveAndOpenCreateIssue() {
  setResolvingProject(true)
  try {
    const tuid = getTeamUUID()
    // ✅ Verified path: /project/api/ones-project/team/{team}/projects/exchange/{identifier}
    // Returns: {"project_uuid":"UUID","identifier":"SHORT_ID"}
    const exchRes = await fetch(
      `/project/api/ones-project/team/${tuid}/projects/exchange/${rv.project_uuid}`,
      { credentials: 'include' }
    )
    let realUUID = rv.project_uuid
    if (exchRes.ok) {
      try {
        const exch = await exchRes.json()
        realUUID = exch.project_uuid || exch.data?.project_uuid || rv.project_uuid
      } catch {}
    }
    window.parent.location.href = `.../project/${realUUID}/issue/create`
  } catch {
    try { window.parent.location.href = `.../project/${rv.project_uuid}/issue/create` } catch {}
  }
  setResolvingProject(false)
}
```

**Key**: The verified working exchange API path is `/project/api/ones-project/team/{teamUUID}/projects/exchange/{identifier}` (200 returns `{"project_uuid":"...","identifier":"..."}`). This was confirmed via HAR analysis on demo688.ones.pro.

🔴 **Exchange API 响应格式陷阱 — 无 `.data` 包裹**: 响应是 `{"project_uuid":"RXbUNSu86bTEQQtA","identifier":"LIXM"}`（**无顶层 `.data` 键**）。检查 `exchRes?.data?.project_uuid` 永远为 `undefined`：

```typescript
// ❌ Wrong — .data.project_uuid 永远 undefined
if (exchRes?.data?.project_uuid) projectID = exchRes.data.project_uuid

// ✅ Correct — 兼容有/无 .data 包裹
const pid = exchRes?.data?.project_uuid || exchRes?.project_uuid
if (pid) projectID = pid
```

🔴 **Backend `OPFetch` 无法调用 exchange API**: 插件后端沙箱中 `OPFetch` 调用 exchange 端点静默失败（无报错但无数据返回）。**必须在浏览器端用 `fetch()` 调用**：

```typescript
// ✅ 前端发起 exchange（浏览器 fetch 可用）
const exchRes = await fetch(
  `/project/api/ones-project/team/${tuid}/projects/exchange/${shortId}`,
  { credentials: 'include' }
)
if (exchRes.ok) {
  const exch = await exchRes.json()
  const realUUID = exch.project_uuid || exch.data?.project_uuid || shortId
  setCreateIssueForm(f => ({ ...f, project_uuid: realUUID }))
}
```

同样路径，浏览器 `fetch` 返回 200 + 完整数据，backend `OPFetch` 返回空。不要在 backend 依赖 exchange API。

**Important**: When multiple modules/components share the same functionality (e.g., "新建工作项" buttons in `LinkedIssuesPanel`, `ReviewerWorkspace`, and standalone workspace), ensure ALL of them use the same UUID source. Mixed approaches (some using stored value, some using parent URL) lead to inconsistent behavior where some buttons work and others fail.

### Current user auto-detection — `/project/api/project/users/me`

**Symptom**: Reviewer workspace requires the user to manually select themselves from UserPicker before submitting an opinion.

**Fix**: Call `GET /project/api/project/users/me` on module mount to get the current user's UUID and name. Match against the review's `reviewers` list to find their assigned role. Auto-fill both fields as read-only display, removing the need for manual selection:

```typescript
useEffect(() => {
  fetch('/project/api/project/users/me', { credentials: 'include' })
    .then(r => r.json())
    .then(me => {
      setCurrentUser({ uuid: me.uuid, name: me.name })
      const myReviewer = reviewers.find((r: any) => r.reviewer_uuid === me.uuid)
      if (myReviewer) {
        setOpinionForm(f => ({ ...f, reviewer_uuid: me.uuid, role_name: myReviewer.role_name }))
      }
    })
}, [])
```

This works because the ONES session cookie is automatically sent with `credentials: 'include'` from within the plugin iframe context — no OAuth token needed.

### Entity `set(key, value)` overwrites ALL fields — preserve fields from other operations

**Symptom**: An entity is updated from multiple endpoints (e.g., `material-status` changes status, `material-upload` uploads a file). After one endpoint's `set()` call, fields set by the other endpoint disappear.

**Root cause**: `storage.entity('name').set(key, value)` overwrites the entire stored object. It is NOT a partial update — any field not included in the new `value` object is lost.

**Fix**: Before calling `set()`, read the existing entry (`entity.get(key)`) and merge in all fields you want to preserve:

```typescript
// ❌ Wrong — loses file_name, file_data, etc.
await matItem.set(key, {
  review_uuid: rid, template_id, submit_status,
  notes: notes ?? '',
  updated_by: b.updated_by || '', updated_at: Date.now(),
})

// ✅ Correct — reads existing first, preserves all fields
const ex = (await matItem.get(key)) as any
await matItem.set(key, {
  review_uuid: rid, template_id, submit_status,
  notes: notes ?? (ex).notes ?? '',
  updated_by: b.updated_by || '', updated_at: Date.now(),
  file_name: (ex).file_name ?? '', file_data: (ex).file_data ?? '',
  file_size: (ex).file_size ?? 0, uploaded_at: (ex).uploaded_at ?? 0,
})
```

This applies to any entity that receives writes from more than one endpoint or operation.

### Entity `set(key, value)` — value must match entity attribute shape

`storage.entity('name').set(key, value)` requires `value` to be an object whose properties match the entity's declared attributes. This is different from a raw value store:

```typescript
// dcp_base_config has attributes: { key: text, value: text }
// ❌ Wrong — passes a raw string, not the entity shape
await baseCfg.set('mykey', 'myvalue')

// ✅ Correct — object matching entity attributes
await baseCfg.set('mykey', { key: 'mykey', value: 'myvalue' })
```

TypeScript will catch this with: `semantic error TS2559: Type 'string' has no properties in common with type 'Partial<{ key?: ...; value?: ...; }>'`.

### ONES 新建工作项 URL 跳转问题（已知路由行为）

**症状**：跳转到 `#/team/{team}/project/{project}/issue/create` 后，ONES 加载了创建表单的组件（component-designer），但 `POST /project/api/ones-project/team/{team}/tasks/identifier` 返回 400 `uuid InvalidFormat`。弹窗无法弹出。

**根因**：ONES 的 `issue/create` 路由会触发创建页面加载，但 `POST /tasks/identifier` API 缺少必要的上下文参数。

**已验证的 URL 行为**：
- `#/team/{team}/project/{project}/issue/create` — 加载表单组件但 `tasks/identifier` 400，弹窗无法弹出
- `#/team/{team}/project/{project}/all-issue` — 跳转到列表页，无弹窗（用户需手动点"新建"）
- `#/team/{team}/project/{project}/task/create` — 未验证

**推荐方案**：使用 ONES Open API 直接创建工作项（见上一节），不依赖 URL 跳转。提供 API 创建表单 + 跳转按钮作为 fallback。

### `fallback_url` 端到端模式（`loadingManage not found` 终极兜底）

当 demo 环境缺少 `loadingManage` 模块时，所有 API 创建工作项路径（内部 4 路径 + Open API v2/v1）全部失败。此时标准做法是返回 `fallback_url` 供前端重定向到 ONES 原生创建页面。

**完整链路**（需要三处代码协同）：

**① 后端 `createIssue`**: API 失败时返回 `fallback_url`

```typescript
// backend/src/index.ts
export async function createIssue(req: any): Promise<PluginResponse> {
  // ... 多路径级联尝试 ...
  if (!issueUuid) {
    return { body: {
      error: 'ONES API 调用失败: loadingManage not found',
      fallback_url: `#/team/${tuid}/project/${projectID}/task/create`,
    }, statusCode: 500 }
  }
}
```

**② 前端 `callApi`**: 非 2xx 时必须解析 response body，将 `fallback_url` 挂到 Error 对象上

```typescript
// 前端 callApi — 关键：不要只 throw Error(status)，必须读 body！
const res = await fetch(url, opts)
if (!res.ok) {
  let errBody: any = {}
  try { errBody = await res.json() } catch {}
  const data = errBody.body || errBody.data || errBody
  const err = new Error(data?.error || `${res.status}`) as any
  if (data?.fallback_url) err.fallback_url = data.fallback_url  // ← 挂到 Error 上
  throw err
}
```

**③ 前端 catch 块**: 检查 `e.fallback_url`，渲染跳转按钮

```tsx
// 前端 handleCreateIssue catch
try {
  const res = await callApi(`/dcp/review/${rid}/create-issue`, 'POST', {...})
  // success handling
} catch (e: any) {
  if (e.fallback_url) {
    setCreateIssueFallback(e.fallback_url)
    setCreateIssueMsg('API 不可用，请使用下方链接跳转创建')
  } else {
    setCreateIssueMsg(e.message || '创建失败')
  }
}

// 渲染 fallback 按钮
{createIssueFallback && (
  <a href="#" onClick={e => {
    e.preventDefault()
    try { window.parent.location.href = window.parent.location.origin + '/' + createIssueFallback } catch {}
  }}>🔗 跳转到 ONES 原生创建页面</a>
)}
```

**常见断裂点**：前端 `callApi` 只 `throw new Error('500')` 丢弃 body → `fallback_url` 丢失 → catch 块只能显示 "500" → 用户无感知。

### 内联 UserPicker（`ones:workspace:new` / reviewer-workspace 模式）

`ones:workspace:new` 模块无项目上下文，需要独立实现用户搜索。使用 ONES 内部团队成员 API + 客户端缓存 + 防抖：

```typescript
import React, { useState } from 'react'

// 团队成员缓存
let _memberCache: any[] | null = null
async function fetchMembers(teamUUID: string) {
  if (_memberCache) return _memberCache
  try {
    const res = await fetch(`/project/api/project/team/${teamUUID}/members?limit=200`, { credentials: 'include' })
    if (res.ok) {
      const json = await res.json()
      const list = json.members || json.data || json || []
      _memberCache = (Array.isArray(list) ? list : []).map((u: any) => ({
        uuid: u.uuid || '', name: u.name || u.email || u.uuid || '', email: u.email || '',
      }))
    }
  } catch { _memberCache = [] }
  return _memberCache || []
}

const UserPicker: React.FC<{
  value: string; teamUUID: string
  onChange: (u: { uuid: string; name: string }) => void
  placeholder?: string
}> = ({ value, teamUUID, onChange, placeholder = '搜索用户…' }) => {
  const [kw, setKw] = useState('')
  const [results, setResults] = useState<any[]>([])
  const [open, setOpen] = useState(false)
  const [selName, setSelName] = useState('')
  const timerRef = React.useRef<any>(null)

  async function doSearch(k: string) {
    if (k.trim().length < 1) { setResults([]); setOpen(false); return }
    const members = await fetchMembers(teamUUID)
    const q = k.trim().toLowerCase()
    const filtered = members.filter((u: any) => u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q)).slice(0, 20)
    setResults(filtered)
    setOpen(filtered.length > 0)
  }

  if (selName && value) {
    return <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
      <span style={{ fontSize: 12, background: '#e6f4ff', padding: '2px 8px', borderRadius: 3 }}>👤 {selName}</span>
      <button onClick={() => { onChange({ uuid: '', name: '' }); setSelName(''); setKw('') }} style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: '#ff4d4f', fontSize: 14, padding: 0 }}>×</button>
    </div>
  }

  return <div style={{ position: 'relative' }}>
    <input style={/* S.input */{}} value={kw} onChange={e => {
      setKw(e.target.value)
      if (timerRef.current) clearTimeout(timerRef.current)
      timerRef.current = setTimeout(() => doSearch(e.target.value), 300)
    }} onBlur={() => setTimeout(() => setOpen(false), 200)} placeholder={placeholder} />
    {open && results.length > 0 && <div style={{ position: 'absolute', top: '100%', left: 0, zIndex: 1000, maxHeight: 180, overflowY: 'auto', background: '#fff', border: '1px solid #d9d9d9', borderRadius: 4, boxShadow: '0 2px 8px rgba(0,0,0,0.1)', minWidth: 200 }}>
      {results.map((u: any) => <div key={u.uuid} onMouseDown={e => {
        e.preventDefault()
        onChange({ uuid: u.uuid, name: u.name })
        setSelName(u.name); setKw(''); setResults([]); setOpen(false)
      }} style={{ padding: '6px 10px', cursor: 'pointer', fontSize: 12, borderBottom: '1px solid #f0f0f0', display: 'flex', justifyContent: 'space-between' }}>
        <span>👤 {u.name}</span><span style={{ color: '#999', fontSize: 11 }}>{u.email}</span>
      </div>)}
    </div>}
  </div>
}
```

**关键点**：
- 成员列表一次性加载并缓存（200人以内团队适用）
- 客户端过滤（name/email 包含关键词）
- `onMouseDown` 而非 `onClick` 用于选中（`onBlur` 先于 `onClick` 触发，会导致选中失效）
- 300ms 防抖
- 已选用户显示标签 + × 清除按钮

### ONES Open API 调用（从插件后端）

插件后端可以通过 `@ones-op/fetch` 包的 `OPFetch` 调用 ONES API，自动处理认证。

**导入**：
```typescript
import { OPFetch } from '@ones-op/fetch'
```

**双路径创建策略（推荐）**：先尝试内部 `ones-project` API（通过 OPFetch 相对路径，自动鉴权），失败再回退到 Open API（需要前端传入 origin + getOpenApiToken）：

```typescript
import { OPFetch, getOpenApiToken } from '@ones-op/fetch'

let res: any = null
// 方式一：ONES 内部 API（相对路径，OPFetch 自动鉴权）
try {
  res = await OPFetch(`/project/api/ones-project/team/${tuid}/tasks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    data: { assignee, title, project_uuid: projectID, issue_type_uuid: issue_type_id },
  }) as any
} catch (innerErr: any) {
  Logger.info('[DCP] internal API failed:', innerErr?.message)
}

if (!res?.data?.uuid) {
  // 方式二：Open API（前端传入 origin，避免容器 DNS 问题）
  const origin = (req.body || {}).ones_origin || ''
  if (!origin) throw new Error('无法获取 ONES 域名，请刷新页面重试')
  const token = await getOpenApiToken({ teamID: tuid })
  res = await OPFetch(`${origin}/openapi/v2/project/issues?teamID=${tuid}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    data: { assignee, title, projectID, issueTypeID, fieldValues: [], watchers: [] },
    teamUUID: tuid,
  }) as any
}
```

**Open API 直接调用**：

**创建工作项**：
```typescript
const res = await OPFetch(`/openapi/v2/project/issues?teamID=${teamUUID}`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  data: {                        // ← 注意：用 'data' 不是 'body'（Axios 风格）
    assignee: assigneeUUID,
    title: '工作项标题',
    projectID: projectUUID,
    issueTypeID: 'task',         // issue type code or UUID
    fieldValues: [],
    watchers: [],
  },
  teamUUID,                      // ← ONES 团队 UUID，放在 config 中
}) as any

// 响应结构
const issueData = res?.data || res
const issueUuid = issueData.uuid || issueData.issue_uuid
const issueNumber = issueData.display_id || issueData.issue_number
```

**Open API 端点总结**：
| 端点 | 方法 | Query | 用途 |
|---|---|---|---|
| `/openapi/v2/project/issues` | POST | `?teamID={uuid}` | 新建工作项 |
| `/openapi/v2/project/issues/{uuid}` | GET | `?teamID={uuid}` | 获取工作项详情 |

**关键陷阱：`data` 不是 `body`**：`OPFetch` 基于 Axios，POST 数据使用 `data` 字段，不是 fetch 风格的 `body: JSON.stringify(...)`。使用 `body` 会导致 TypeScript 编译错误 `TS2769`。

**认证**：OPFetch 对 ONES 内部路径（`/project/api/ones-project/...`、`/project/api/project/...`）自动通过 ONES 代理鉴权，**但对 Open API 的外部完整 URL 不会自动注入 Bearer token**。调用 Open API 时必须：① 前端传入 `ones_origin`（`window.location.origin`）获取真实公共域名，② 后端调用 `getOpenApiToken({ teamID })` 显式获取 token 并放入 `Authorization: Bearer` 头。

**错误演进序列（实战）**：ONES Open API 调用的错误会按以下顺序演进，每个都有不同根因：

| 错误 | 原因 | 修复 |
|---|---|---|
| `Request failed with status code 404` | 相对路径解析到 `/project/api/` 下 | 用完整域名 |
| `getaddrinfo ENOTFOUND openapi` | 容器内 `req.headers.host` = 内部名 | 前端传 `origin` |
| `Request failed with status code 401` | OPFetch 不自动加 Bearer 到外部 URL | `getOpenApiToken()` |
| `loadingManage not found` | ONES 部署版本不支持 Open API v2（如 `issueTypes` 端点）| 三级回退：内部 API 多条路径级联 → Open API v2/v1 → 前端名称硬编码兜底。**始终用名称下拉框，绝不暴露 UUID 给用户**。详见 `references/issue-types-tiered-fallback.md` |

**⚠️ 致命陷阱：容器 DNS 解析 `ENOTFOUND`**：插件后端运行在 ONES 容器内，以下方法**全部失败**：

| 方法 | 错误 | 根因 |
|---|---|---|
| `OPFetch('/openapi/v2/...')` 相对路径 | 404 | 相对路径解析到 `/project/api/openapi/v2/...`，不存在 |
| `OPFetch('https://demo688.ones.pro/openapi/v2/...')` | 401 | OPFetch 不自动为外部 URL 注入 Bearer token |
| `req.headers.host` | `getaddrinfo ENOTFOUND openapi` | host 是容器内部名（如 `openapi`），不是公共域名 |
| `req.headers['x-forwarded-host']` | `getaddrinfo ENOTFOUND openapi` | 代理头也可能是内部名 |

**✅ 验证通过的方案：前端传入 `origin` + `getOpenApiToken`**：

```typescript
import { OPFetch, getOpenApiToken } from '@ones-op/fetch'

// 后端 createIssue 函数
const origin = (req.body || {}).ones_origin || ''  // 前端传入 window.location.origin
if (!origin) throw new Error('无法获取 ONES 域名')

const token = await getOpenApiToken({ teamID: tuid })
const res = await OPFetch(`${origin}/openapi/v2/project/issues?teamID=${tuid}`, {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  },
  data: { assignee, title, projectID, issueTypeID, fieldValues: [], watchers: [] },
  teamUUID: tuid,
}) as any
```

```typescript
// 前端 handleCreateIssue
await callApi(`/dcp/review/${rv.review_uuid}/create-issue`, 'POST', {
  title, issue_type_id, assignee_uuid,
  ones_origin: window.location.origin,  // ← 浏览器侧真实域名
})
```

**容器内 `req.headers` 不可靠原因**：ONES 插件后端运行在 Docker 容器中，`host` 为内部服务名（如 `openapi`、`plugin-host`），不是公共域名。`x-forwarded-host` 同样可能是内部名。唯一可靠的域名来源是前端（浏览器有真实 `window.location`）。

**`getParam` 扩展 — 支持 `team_uuid`**：
```typescript
if (name === 'team_uuid') {
  const tm = url.match(/\/team\/([^/]+)/)
  if (tm) return tm[1]
}
```

**自动关联创建的工作项**：在 `createIssue` 后端函数中，创建成功后将工作项自动写入 `dcp_linked_issue` 实体并记录审计日志：

```typescript
const key = `${reviewUuid}_li_${issueUuid}`
await linkedIssue.set(key, {
  review_uuid: reviewUuid,
  issue_uuid: issueUuid,
  issue_number: issueNumber,
  issue_title: title,
  issue_type: issue_type_id,
  issue_status: 'open',
  linked_by: assigneeUuid,
  linked_at: Date.now(),
})
await writeAudit(reviewUuid, assigneeUuid, 'create_issue', issueUuid, `创建: ${issueNumber} - ${title}`)
```

**`getParam` 覆盖完整 URL 模式**：

### `Object.entries()` in strict TypeScript — cast to `string`

When iterating `Object.entries(body)` in strict TypeScript, both `k` and `v` are typed as `string` and `unknown` respectively. Use explicit casts:

```typescript
for (const [k, v] of Object.entries(body.config)) {
  await baseCfg.set(k as string, { key: k, value: v as string })
}
```

### `settings` 模块 API 路由：完整调通路径（含 9 轮 HAR 迭代经验）

**症状**：`settings` 模块（插件管理后台配置页）中调用插件 API 返回 **302 Moved Temporarily** 或 **404 Not Found**（空 body，`Server: Tengine/3.1.0`）。即便 URL 嵌入了 app_id、手动注入了 `Ones-Plugin-Id` + `Ones-Check-Id` + `Ones-Check-Point` 三个鉴权头、设置了 `credentials: 'include'`，仍然失败。

**根因**：`settings` 模块通过 `open.js → execScripts → eval()` 在 ONES SPA 上下文中执行（不是 iframe）。在此 eval 沙箱中：
- `OPFetch` 不可用
- `window.onesEnv` 为空
- `window.parent.OPFetch` 不可访问
- settings iframe 缺少 ONES session cookie

**核心发现（9 轮 HAR 迭代，demo688.ones.pro / ONES v3.14.0）**：

1. **所有 `/project/api/project/...` 路径变体都返回 Tengine 404**（空 body，`Content-Length: 0`）。包括：
   - `/project/api/project/team/{uuid}/plugin/{app_id}/api/...` ❌
   - `/project/api/project/plugin/{app_id}/api/...` ❌
   - `/project/api/project/plugin/{app_id}/...` ❌
   - `/project/api/project/team/{uuid}/plugin/{app_id}/...` ❌
   这些路径**从未到达 ONES 应用层**—Tengine 代理直接拒绝。

2. **只有 `/api/plugin/{app_id}/{path}` 到达 ONES 应用层**，但因 eval 沙箱缺少 session cookie 返回 **302 重定向到登录页**（`Location: https://demo.ones.pro/project/`）。

3. **`dev_` 前缀独立问题**：哪怕路径格式正确，`dev_` 前缀的插件也不会注册后端 API 路由（前端静态文件正常加载但 API 全部 404）。

**当前推荐方案：session 预建立（cookie pre-warming）**

使用 `redirect: 'manual'` 发预检请求捕获 302，手动 fetch 重定向目标建立 session cookie，然后正常发 API 请求：

```typescript
const APP_ID = '709xehle' // ⚠️ 不含 dev_ 前缀，与 OPK 一致
let _sessionReady = false

async function ensureSession(): Promise<void> {
  if (_sessionReady) return
  // 预检：捕获 302，让浏览器处理 Set-Cookie
  const res = await fetch(`/api/plugin/${APP_ID}/dcp/config`, {
    credentials: 'include',
    redirect: 'manual',
    headers: { 'Ones-Plugin-Id': APP_ID },
  })
  if (res.status === 302) {
    const loc = res.headers.get('Location')
    if (loc) {
      await fetch(loc, { credentials: 'include', redirect: 'follow' })
    }
  }
  _sessionReady = true
}

async function callApi<T = any>(url: string, options: RequestInit = {}): Promise<T> {
  await ensureSession()
  const fullUrl = `/api/plugin/${APP_ID}${url}`
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'Ones-Plugin-Id': APP_ID,
  }
  const res = await fetch(fullUrl, {
    credentials: 'include',
    headers: { ...headers, ...((options.headers || {}) as Record<string, string>) },
    method: options.method || 'GET',
    body: options.body || undefined,
  })
  if (!res.ok) { const t = await res.text().catch(() => ''); throw new Error(`${res.status} ${t}`) }
  const json = await res.json()
  return json.body || json
}
```

**team_uuid 提取**（保留以备将来使用）：
```typescript
const m = window.location.hash.match(/\/team\/([A-Za-z0-9]+)/)
const _teamUuid = m?.[1] || ''
```

**⚠️ postMessage 方案不可行（已验证）**：settings 模块的 `window.parent` 是 ONES 设置页面 shell，不是项目页面。dcp-review-tab（项目组件）运行在不同窗口，无法通过 postMessage 通信。

**路径迭代历史（9 轮完整记录）**：

| 版本 | 路径格式 | app_id | 结果 | 根因 |
|---|---|---|---|---|
| v1.0.0 | `/project/api/project/team/{uuid}/plugin/{id}/api/dcp/...` | dev_709xehle | 404 | `/team/`段 Tengine 不识别 |
| v1.0.3 | `/project/api/project/plugin/{id}/api/dcp/...` | dev_709xehle | 404 | `/api/` 段被当作 endpoint |
| v1.0.4 | `/project/api/project/plugin/{id}/dcp/...` | dev_709xehle | 404 | `dev_` 不注册 API 路由 |
| v1.0.5 | `/project/api/project/plugin/{id}/dcp/...` | **709xehle** | 404 | Tengine 不路由此格式 |
| v1.0.6 | `/api/plugin/{id}/dcp/...` | 709xehle | **302** | 🔑 唯一到达应用层！但缺 cookie |
| v1.0.7 | `/project/api/project/team/{uuid}/plugin/{id}/dcp/...` | 709xehle | 404 | Tengine 不识别 |
| v1.0.8 | `/project/api/project/team/{uuid}/plugin/{id}/api/dcp/...` | 709xehle | 404 | Tengine 不识别 |
| v1.0.9 | `/api/plugin/{id}/dcp/...` + session pre-warm | 709xehle | 🔄 | 预建立 cookie 后调用 |

**核心结论**：在 demo688.ones.pro / ONES v3.14.0 环境下，settings 模块唯一可行的 API 路径是 `/api/plugin/{app_id}/{path}`，需通过 session 预建立解决 cookie 问题。所有 `/project/api/project/...` 路径均被 Tengine 代理拒绝。

### ⚠️ OPFetch 沙箱限制 — 无法调用 ONES 内部 API 端点

插件后端 `OPFetch` 运行在 ONES 容器沙箱中，以下 ONES 内部端点**全部静默失败**（空 catch 无报错）：
- `POST /project/api/project/team/{team}/tasks/add3` — 创建工作项
- `POST /project/api/project/team/{team}/items/graphql?t=issueTypes` — 获取工作项类型
- `GET /project/api/ones-project/team/{team}/projects/exchange/{id}` — 项目短标识符解析

**✅ 替代方案**：这些端点必须由**浏览器端 `fetch` + `credentials: 'include'`** 调用。从插件 iframe 发起的 `fetch` 自动携带 ONES session cookie，可以正常访问这些端点。

**验证方法**：HAR 抓包对比 — 浏览器发起的同路径请求返回 200，但后端 OPFetch 调用返回空/失败。

详见 `references/issue-types-tiered-fallback.md` § G。

**症状**：插件安装成功、前端模块加载正常（200），但**所有插件 API 返回 404**（空 body）。`/project/api/project/plugin/dev_{app_id}/oauth`（ONES 内置）正常但自定义 API 全部失败。

**根因**：`npx op packup` 自动在 `app_id` 前加 `dev_` 前缀（如 `709xehle` → `dev_709xehle`）。ONES 平台对 `dev_` 前缀的插件**只提供前端静态文件服务，不注册后端 API 路由**。`/oauth` 等 ONES 内置端点能工作是因为它们由 ONES 平台直接处理，不走插件后端。

**✅ 修复：build 后手动去除 OPK 中的 `dev_` 前缀**

```bash
# 1. 正常 build
printf 'no-modify\n' | npx op packup

# 2. 提取、修改、重打包
cd /tmp && rm -rf opk_fix && mkdir opk_fix && cd opk_fix
gunzip -c /path/to/DCP评审中心.opk | tar xf -
sed -i 's/app_id: dev_709xehle/app_id: 709xehle/' config/plugin.yaml
tar cf - * | gzip -c > /path/to/DCP评审中心-v1.0.5.opk
```

**验证**：
```bash
# 确认 OPK 中 app_id 已去除 dev_ 前缀
gunzip -c DCP评审中心-v1.0.5.opk | tar xf - && grep "app_id:" config/plugin.yaml
# 应输出: app_id: 709xehle（无 dev_ 前缀）

# 确认前端 APP_ID 也使用无前缀版本
grep "709xehle" web/dist/*.js  # 应有匹配，无 dev_709xehle
```

**⚠️ 重要**：前端 `api.ts` 中的 `APP_ID` 必须与 OPK 中的 `app_id` 完全一致。去除 `dev_` 后，前端也要使用无前缀的 `709xehle`。

**Chrome HAR 导出会过滤 Cookie 头**：不能据此判断 Cookie 是否发送。

**`redirect: 'manual'` 导致 opaque 响应**：`res.status = 0`，不要用。

完整调试轨迹见 `references/settings-module-api-debug.md`。

### Build prompt piping — use `printf` or `echo`

### Backend OPFetch cannot reach ONES internal page APIs

Plugin backend `OPFetch()` cannot access ONES internal page APIs like `tasks/add3`, `tasks`, `items`, `task` — all return 404. These endpoints require the browser's user session context (Cookie, CSRF token). **Always use frontend `fetch()` with `credentials: 'include'` for internal API calls.**

### Work item type UUID confusion: IssueTypeScope vs global

ONES has TWO UUID systems for work item types that look identical (both 8-char strings):

- **IssueTypeScope UUID** (`stamps/data` → `uuid` field): project-scoped, used by `tasks/add3`
- **Global issue_type_uuid** (`items/graphql` or stamps → `issue_type_uuid` field): team-level, rejected by `tasks/add3` with `NotFound.IssueTypeScope`

Never filter 8-character UUIDs as "dummy" values — ONES UUIDs are genuinely 8 chars. For full details see `references/create-work-item-from-plugin.md`.

`npx op packup` prompts for version bump mode. Pipe the choice to avoid hanging:

```bash
# Either works — printf is more explicit
printf 'no-modify\n' | npm run packup
echo "" | npm run packup  # selects default (no-modify)
```

### Build hang — `killall node` before `op packup`

**Symptom**: `npx op packup` backend build succeeds but frontend build hangs indefinitely (300s+ timeout). `ps aux` shows many `tsserver` processes consuming memory.

**Fix**: Kill all node processes before building:

```bash
killall node 2>/dev/null; sleep 1
cd /path/to/project && rm -rf dist node_modules/.cache
echo 'no-modify' | npx op packup
```

This frees enough memory for webpack to complete. Build should finish in ~30s.

### Project switching — check app_id and version before working

**Symptom**: Multiple ONES plugin projects exist on the same machine (e.g., v1 at `/root/dcp-review-system/`, v2 at `/root/dcp-review-v2/`). Working in the wrong project modifies wrong code and produces wrong OPK with wrong version.

**Fix**: Before any code changes, ALWAYS confirm:
1. Which project directory the user is working on (check `app_id` and `version` in `config/plugin.yaml`)
2. Match against HAR `Ones-Plugin-Id` header if a HAR is attached
3. Match against user's stated version number ("上一个版本是 x.y.z")
4. If mismatched, ask or switch immediately — don't apply changes to wrong project

**Symptom**: After editing `.tsx` files, `npx op packup` fails with "Unterminated JSX contents" at a line that looks perfectly fine. Babel parses the file correctly when tested standalone, and `tsc --noEmit` shows only cascading errors.

**Root cause**: Webpack/Babel cache in `node_modules/.cache` or `dist/` retains stale artifacts from a previous genuinely-broken build.

**Fix**: Clear caches before rebuilding:

```bash
rm -rf dist node_modules/.cache
printf 'no-modify\n' | npx op packup
```

### Frontend build timeout — kill tsserver before retrying

**Symptom**: `op packup` backend build completes in ~25s but frontend build hangs indefinitely at "Building project Front-End dist files" (300s+ timeout). No errors, no progress output.

**Root cause**: Leaked TypeScript language server processes (`tsserver`) from IDE sessions consume memory and file handles, starving webpack of resources. Multiple projects (`dcp-review-system` + `dcp-review-v2`) compound this.

**Fix**: Kill all node processes (especially tsserver) before rebuilding:

```bash
killall node 2>/dev/null
sleep 2
cd <project> && rm -rf node_modules/.cache dist && echo 'no-modify' | npx op packup
```

This typically resolves the hang and frontend build completes in ~20s.

**Verification**: Test standalone parsing first:
```bash
node -e "const babel=require('@babel/core'); babel.transformSync(require('fs').readFileSync('web/src/modules/your-module/index.tsx','utf8'), {filename:'index.tsx', presets:['@babel/preset-typescript','@babel/preset-react']}); console.log('OK')"
```
If standalone succeeds but `op packup` fails, cache is the culprit.

### Full rebuild workflow — scaffold fresh, don't reuse old code

When the user says "从0开始构建" (build from scratch), scaffold a brand-new project with `npx ones create` and write all code fresh. Do NOT copy or modify files from an older plugin iteration. The CLI generates correct `package.json`, `tsconfig.json`, `webpack.config.mjs`, `rollup.config.mjs`, and `.npmrc` files that are version-locked to the installed `@ones/cli-plugin`.

### Module entry points MUST self-mount with `ReactDOM.render()` — NOT export default

**Symptom**: Module installs successfully but fails to load when clicked. ONES console shows `TypeError: o.f is not a function` from the plugin's eval'd bundle, or module shows "加载失败" with retry button. The error may appear to be a polyfill conflict (`@babel/runtime-corejs3`) but the real cause is structural.

**Root cause**: ONES 1.0 module entry points (`.tsx` files referenced in `plugin.yaml` modules `entry` field) are **self-executing scripts**, NOT component modules. ONES wraps the webpack bundle in `eval()` and expects the script to call `ReactDOM.render()` to mount itself into `#ones-mf-root`. Exporting a React component as `export default` does nothing — the component is never rendered by anyone, and ONES's parcel loader may fail on the unresolvable export.

**✅ Correct pattern** (verified on ONES v3.14.0):

```tsx
import React from 'react'
import ReactDOM from 'react-dom'
// ... your components ...

// Self-mount at module root level
ReactDOM.render(
  <YourApp />,
  document.getElementById('ones-mf-root'),
)
```

**❌ Wrong pattern**:

```tsx
// ... component code ...
export default YourApp  // ← Nothing mounts it!
```

**Build considerations**: Importing `@ones-op/bridge` (for `OPProvider`, `lifecycle`) or `@ones-design/core` (for `ConfigProvider`) can cause webpack builds to hang (10+ minutes timeout) if those packages aren't resolvable in the web workspace's dependency tree. For minimal modules, use plain `ReactDOM.render()` without ONES wrapper providers — they're optional, not required for basic module functionality.

**Verification after fix**: The dist bundle should end with a `ReactDOM.render(...)` call (search for `document.getElementById("ones-mf-root")` at the bundle tail), not an `export default`. Bundle size will increase slightly due to `react-dom` being included. Build time should remain under 30 seconds — if it exceeds 2 minutes, check for unresolvable dependency imports.

**Build hang with `@ones-op/bridge` / `@ones-design/core` imports**: Importing `{ ConfigProvider } from '@ones-design/core'` or `{ lifecycle, OPProvider } from '@ones-op/bridge'` can cause `op packup` to hang during frontend build (10+ minutes with no output). These packages may not resolve correctly in the web workspace context. **Solution**: use plain `ReactDOM.render(<YourApp />, ...)` without ONES wrapper providers. `ConfigProvider` and `OPProvider` are optional for basic module rendering — the module works fine without them.

### ONES 平台按 URL 自动生成函数名（忽略 explicit `function` 字段）

**症状**：前端调用插件 API（如 `/dcp/config`、`/dcp/reviews`），浏览器 Network 面板返回 500，响应 body 中 `call_func` 字段显示的函数名与 `plugin.yaml` 中定义的 `function` 完全不一致。例如：

- `plugin.yaml` 定义：`GET /dcp/config` → `function: getPluginConfig`
- ONES 实际调用：`call_func: getDcpConfig`
- `plugin.yaml` 定义：`GET /dcp/reviews/by-project/:project_uuid` → `function: listReviewsByProject`
- 前端调用 `/dcp/reviews`（无 project_uuid 参数）
- ONES 解析：URL 模式未匹配任何已定义路由 → 自动生成 `call_func: getDcpReviews`

**根因**：ONES 平台在处理 API 路由时，会尝试将 URL 路径转换为 CamelCase 函数名（如 `/dcp/config` → `getDcpConfig`，`/dcp/reviews` → `getDcpReviews`）。当以下情况之一发生时，ONES 使用自动生成的函数名而非 `plugin.yaml` 显式声明的 `function`：

1. **URL 模式不匹配**：前端调用的 URL 路径（如 `/dcp/reviews`）与 `plugin.yaml` 中所有已注册的 URL 模式（如 `/dcp/reviews/by-project/:project_uuid`）都不匹配 → ONES 从未匹配路由自动生成函数名
2. **dev mode deployment**：当 `app_id` 以 `dev_` 前缀部署时（ONES CLI 自动加前缀），运行时的路由解析可能使用不同的函数名生成策略

**修复策略**：

方案 A（推荐 — 向后兼容）：后端同时导出显式函数名（原名）和自动生成的函数名（别名）。

```typescript
// 保留原有导出
export async function getPluginConfig(req: any): Promise<PluginResponse> { ... }

// 添加 ONES 自动生成的别名
export async function getDcpConfig(req: any): Promise<PluginResponse> {
  return getPluginConfig(req)
}
```

在 `plugin.yaml` 中**同时注册两个 URL**：
```yaml
apis:
  - type: addition
    methods: [GET]
    url: /dcp/config
    function: getDcpConfig          # ← 匹配 ONES 自动生成的函数名
  - type: addition
    methods: [GET]
    url: /dcp/reviews
    function: getDcpReviews         # ← 添加无参数版本
  - type: addition
    methods: [GET]
    url: /dcp/reviews/by-project/:project_uuid
    function: listReviewsByProject  # ← 保留原路由供前端使用
```

方案 B：统一函数名为 ONES 自动生成的格式（`get` + URL 各段的 CamelCase），在所有 `plugin.yaml` API 定义中使用该命名。但这需要前端代码同步更新 API 调用路径。

### 多个插件项目共存时 — HAR 分析前必须先匹配项目

**症状**：用户发送 HAR 文件，你直接在某个项目目录下修改代码，但 HAR 中的 `Ones-Plugin-Id` 与当前项目的 `app_id` 不一致 → 改错了项目。

**根因**：工作区可能存在多个 ONES 插件项目（如 v1 `dcp-review-system` 和 v2 `dcp-review-v2`），HAR 来自运行中的已部署版本，本地可能对应一个不同 app_id 的新版本。

**✅ 修复流程**：

1. 解析 HAR，提取所有请求中的 `Ones-Plugin-Id` header（如 `709xehle` 或 `dev_709xehle`）
2. 搜索工作区所有 `plugin.yaml`：`grep -r 'app_id:' **/config/plugin.yaml`
3. 匹配 HAR 的 app_id（去 `dev_` 前缀后）与项目 app_id
4. 如果匹配到多个项目，优先选版本号高的（最新迭代）
5. 确认后再开始修改

```bash
# 从 HAR 提取 app_id
grep -oP '"name":"Ones-Plugin-Id"[^}]*"value":"[^"]*"' file.har | head -1

# 工作区搜索匹配项目
grep -rH 'app_id:' */config/plugin.yaml
```

### HAR 诊断方法：当用户发送 HAR 文件排查 ONES 插件问题时
1. 解析 HAR JSON，找到 `plugin` 或目标 `app_id` 相关条目
2. 检查 `response.status >= 400` 的条目
3. 查看响应 body 中的 `call_func` 字段 — 这是 ONES 平台实际尝试调用的后端函数名
4. 对比 `call_func` 与后端 `exports` 列表 — 缺失的函数即为 500 根因
5. 同时检查请求 URL 路径是否与 `plugin.yaml` 中注册的 API URL pattern 匹配

### `window.location` 在 ONES eval 沙箱中完全不可靠（SidebarMenu / settings 模块）

**症状**：SidebarMenu 子模块或 settings 模块中，通过 `window.location.pathname` / `window.location.href` / `window.location.hash` 提取 URL 参数（如 team_uuid）**始终返回错误值或空字符串**。HAR 确认 iframe 静态资源 URL 正确（如 `/plugin/MVUtevnf/7xrUyuCf/dev_709xehle/...`），JS bundle 包含正确的提取代码，但运行时获取到的 `window.location` 是**父窗口**的 URL（ONES SPA 页面），不是 iframe 的 URL。

**根因**：ONES 对 SidebarMenu / settings 模块使用 `open.js → execScripts → eval()` 在主页面上下文执行模块代码。eval 沙箱中的全局对象与主页面共享，`window.location` 指向父窗口。

**已验证失败的全部提取方法**（DCP 评审中心 v1.1.2→v1.1.8，8 个版本，demo688.ones.pro / ONES v3.14.0）：

| 方法 | 版本 | 结果 |
|---|---|---|
| `window.location.hash` + 正则 | v1.1.2 | team 空 |
| `window.location.pathname` + 正则 | v1.1.3 | team 空 |
| `window.location.pathname` + split/indexOf | v1.1.4 | team 空 |
| `document.scripts[i].src` + 正则 | v1.1.5–v1.1.6 | team 空 |
| `window.__ONES_MF_ENV__` | v1.1.7 | `undefined` |
| `window.frameElement?.src` | v1.1.7 | `null` / 不包含插件 URL |
| `(window as any).onesEnv` | v1.1.7–v1.1.8 | 空对象 / `undefined` |
| `window.parent.location.hash` | v1.1.2–v1.1.8 | 无匹配 |
| 全部 7 层 fallback 组合 | v1.1.8 | 全部失败 |

**⚠️ 当前状态：sidebar 模块在 eval 沙箱中无已知可靠的方式提取 `team_uuid` 或 `app_id`**。`document.scripts` 曾被假定为"最可靠"（DOM API 不受 eval 影响），但实战验证发现 eval 沙箱中的 `document.scripts` 只包含 ONES 平台自己的脚本（`open.js` 等），不包含插件的 `<script>` 标签。

**可行的替代方向**（尚未验证）：
- 通过 `postMessage` 从父窗口传递上下文（需要父窗口有对应脚本）
- 使用 `ones:project:component:new` 模块类型（直接渲染在页面 DOM，不受 eval 沙箱限制，可通过 `window.parent.location` 获取项目上下文）
- 将配置页改为 project component 而非 sidebar 模块
- 后端通过请求的 `Ones-Plugin-Id` 等头部自动获取团队上下文

### 共享 API 模块模式（推荐架构）

**症状**：多个模块（项目组件、sidebar 子模块）各自硬编码 `APP_ID`、各自实现 `getTeamUuid()`，导致不一致和重复调试。

**✅ 修复：创建 `web/src/api.ts` 统一管理**

所有前端模块统一从 `web/src/api.ts` 导入 `APP_ID`、`TEAM_UUID`、`apiGet()`、`apiPost()`：

```typescript
// 任何前端模块
import { apiGet, apiPost, DcpApiError } from '../../api'

// API 调用
const data = await apiGet('/dcp/config')
await apiPost('/dcp/config', { phases, materials, indicators, roles })
```

### team_uuid 为空时必须阻断请求

不要再发起 `team//plugin/...` 这种无效请求。构建 URL 时检查：

```typescript
function buildUrl(endpoint: string): string {
  if (!TEAM_UUID) {
    throw new DcpApiError(
      '未获取到团队 UUID，请从 ONES 插件入口重新进入页面。',
      0
    )
  }
  return `/project/api/project/team/${TEAM_UUID}/plugin/${APP_ID}/api${endpoint}`
}
```

### `app_id: dev_709xehle` — 直接写在 plugin.yaml 中

**症状**：源 `plugin.yaml` 写 `app_id: 709xehle`，CLI 打包后自动加 `dev_` 前缀变成 `dev_709xehle`。前端硬编码 `709xehle`，API 请求的 `Ones-Plugin-Id` 与实际注册的 `dev_709xehle` 不匹配 → 404。

**✅ 修复**：直接在源 `plugin.yaml` 中写 `app_id: dev_709xehle`。CLI 的 `no-modify` 模式会保留，前端从运行时提取的 `app_id` 也自动匹配。

```yaml
service:
  app_id: dev_709xehle  # 直接写 dev_ 前缀，不让 CLI 自动加
```

**症状**：侧边栏或 settings 模块中 `import { storage } from '@ones-op/store'` 然后调用 `storage.entity('name').query().getMany()`，结果 `storage.entity` 为 `undefined` 或返回 Redux store 对象。

**根因**：`@ones-op/store` 是 **Redux 状态管理 store**（内置 `getStore(): Redux.Store`），用于 ONES UI 组件的状态管理，**不是**插件实体存储的 SDK。插件实体存储（`dcp_review`、`dcp_phase_template` 等）只能通过**后端 API** 访问，使用 `@ones-op/sdk/node` 的 `storage` 模块。

| 包 | 作用 | 可用环境 |
|---|---|---|
| `@ones-op/store` | Redux store，UI 状态管理 | 前端 |
| `@ones-op/sdk/node` 的 `storage` | 插件 Entity Storage KV API | **仅后端** |

**✅ 正确做法**：前端模块必须通过 HTTP API 调用后端来读写插件存储数据。不能在前端直接 `storage.entity()`。

The root barrel (`@ones-op/sdk`) does not re-export `storage`. Use the subpath:

```typescript
// ✅ Correct
import { storage } from '@ones-op/sdk/node'

// ❌ Wrong — no 'storage' export at root
import { storage } from '@ones-op/sdk'
```

### Packaging flow — mandatory sequence

After writing plugin code, the packaging pipeline requires these steps in order:

1. `npm install --registry=https://npm.partner.ones.cn/registry/` — install deps
2. `npx op format config/plugin.yaml` — validate and generate entity types (ones.d.ts). Repeat until it passes.
3. `printf 'no-modify\\n' | npx op packup --release` — full build + .opk

Each step may fail with type errors; fix them iteratively. The `op format` step MUST succeed before `op packup` can work.

`npx op packup` prompts for version bump mode (no-modify / major / minor / patch) and hangs without PTY. Pipe the choice:

```bash
printf 'no-modify\n' | npx op packup
```

For release builds: `printf 'no-modify\\n' | npx op packup --release`

★**Git + 归档**：`references/git-and-archival.md`（GitHub user=opyamorpen，SSH 已配置）。

### `app_id` mismatch: CLI adds `dev_` prefix to OPK but frontend uses unprefixed ID → 404

**Root cause**: OPK build (`npx op packup`) auto-prepends `dev_` to `service.app_id` in the packaged plugin.yaml. The source plugin.yaml has `app_id: 709xehle` but the OPK contains `app_id: dev_709xehle`. ONES registers the plugin under `dev_709xehle`. Frontend `api.ts` files hardcode `const APP_ID = '709xehle'` (from source), so `Ones-Plugin-Id` headers don't match the registered plugin → ONES route lookup fails → 404.

**Diagnosis**:
1. Extract OPK to verify built app_id: `gunzip -c PluginName.opk | tar xvf - && grep "app_id" config/plugin.yaml`
2. In browser HAR or Network tab, compare:
   - Plugin load URL path → contains `dev_<app_id>` (e.g. `/plugin/.../dev_709xehle/...`)
   - API `Ones-Plugin-Id` header → uses `<app_id>` without `dev_`
3. If they differ, the frontend APP_ID needs the `dev_` prefix.

**Fix**: Change `const APP_ID` in ALL frontend `api.ts` files to include the `dev_` prefix:
```typescript
// web/src/modules/dcp-review-tab/api.ts
// web/src/modules/dcp-config-page/api.ts
const APP_ID = 'dev_709xehle'  // was '709xehle'
```
Rebuild with version bump. This applies to ALL module types — `ones:project:component:new` (uses `/api/plugin/${APP_ID}/...`), `settings` (uses `/project/api/project/team/{team}/plugin/${APP_ID}/api/...`), and others.

**OPK inspection technique**: To inspect what's actually inside an `.opk` file:
```bash
cd /tmp && rm -rf opk_inspect && mkdir opk_inspect && cd opk_inspect
gunzip -c /path/to/PluginName.opk | tar xvf -
# Check built plugin.yaml, frontend bundles, backend dist
grep "dev_709xehle" web/dist/*.js         # verify frontend APP_ID
grep "getDcpConfig" backend/dist/index.js  # verify backend exports
cat config/plugin.yaml | head -5            # verify built app_id/version
```

### `ones:project` module affects ALL projects — use ProjectCustomComponent instead

**Symptom**: Plugin enabled → a module appears in every project's module list. Users report "插件启用后其他项目管理模块功能都受到了影响" or that the plugin is too invasive.

**Root cause**: `moduleType: ones:project` registers a module that shows up globally in every project's sidebar/module list. There is no per-project opt-out for project members — once the plugin is enabled, the module appears everywhere.

**✅ Correct pattern** (project opt-in):

Use the `ProjectCustomComponent` business ability paired with a `moduleType: ones:project:component:new` module. Project admins manually add the component to specific projects that need it. Unrelated projects are unaffected.

```yaml
modules:
  - id: my-component
    moduleType: 'ones:project:component:new'   # ← not 'ones:project'
    title: 我的组件
    entry: ./modules/my-component/index.tsx

abilities:
  - id: project-custom-component
    name: ProjectCustomComponent
    version: 1.0.0
    abilityType: ProjectCustomComponent
    function:
      copyPluginData: copyMyData              # backend export name
    relateModule:
      componentModuleEnter: my-component      # ← module id, NOT moduleType
    config:
      - key: component_name
        label: 组件名称
        value: 我的组件
        fieldType: Input
        show: true
      - key: component_desc
        label: 组件描述
        value: 组件说明
        fieldType: TextArea
        show: true
      - key: is_support_copy
        label: 是否支持数据复制
        value: false          # ← Switch 类型必须用布尔值，不能用字符串 'false'
        fieldType: Switch
        show: false
```

Backend needs a minimal `copyPluginData` function:

```typescript
export async function copyMyData(req: any): Promise<PluginResponse> {
  const { srcProjectUUID, dstProjectUUID } = req?.body || {}
  return { body: { code: 200, body: { state: 0, message: 'success' } } }
}
```

**Key gotchas**:
- `relateModule.componentModuleEnter` must reference the module **id** (e.g. `my-component`), not its moduleType string. Wrong: `componentModuleEnter: 'ones:project:component:new'` → build error: "configuration is binded with a non-existent module".
- Adding this ability auto-raises `min_system_version` to **3.11.16** — this is a hard requirement for ProjectCustomComponent.
- The `config` array MUST contain exactly three objects with keys `component_name`, `component_desc`, `is_support_copy`. Missing keys cause schema validation failures.
- **URL parameter naming for project custom components**: ONES passes project context via `projectUUID` (camelCase), **not** `project_uuid` (snake_case). Frontend code using `new URLSearchParams(window.location.search).get('project_uuid')` will get `null` and the component will fail to identify the project. Always check both: `param.get('projectUUID') || param.get('project_uuid')`.
- **ONES v3.14.0+: ProjectCustomComponent iframe has NO query parameters**. The module iframe URL (e.g. `.../modules/my-tab/index.tsx`) has an empty query string. Neither `projectUUID` nor `project_uuid` appear in `window.location.search`. The project UUID must be extracted from the **parent window URL** instead. Use a three-tier fallback: (1) `window.parent.location.search` → `projectUUID`, (2) `window.parent.location.pathname + hash` → regex `/\/project\/([A-Za-z0-9]+)/`, (3) `document.referrer` → `projectUUID` param. The pathname regex is the most reliable because ONES project URLs follow `ones.pro/project/#/team/{team}/project/{projectUUID}/...`.
- **ONES server caches TSX compilation per-version**. Uploading a new OPK via plugin upgrade may still serve old JS bundles if the browser caches them. After every upgrade, force-reload (Ctrl+Shift+R) or open DevTools → Network → "Disable cache". Verify the OPK's built JS hash (e.g. `dcp-review-tab.138b61.js`) matches what the server returns — if not, the server is serving stale cached output.
- **Frontend pattern for project-level components**: The component should follow a two-level structure — ① a project dashboard listing all relevant items (requires a backend API to list by `project_uuid`), ② a detail view for individual items. Use React state (`useState<string | null>`) to switch between views, with a "← 返回" button on the detail view.

Full recipe: `references/project-custom-component-pattern.md`.

ONES 中文文档中简易宏示例代码使用了 `document.savedData`、`{type:'image', imageData:{...}}` 等 API，但 **TypeScript 类型定义 (`@ones-op/store/dist/types/hooks/wiz-document-info-type.d.ts`) 是权威来源**，与文档有以下差异：

| 文档写法 | 类型定义（正确） |
|----------|------------------|
| `document.savedData` | `document.data` |
| `exportSpec: [{ type:'image', imageData: {resourceId,w,h} }]` | `exportSpec: [{ type:'image', data: resourceId }]` |
| `document.goToState({builtIn:true, value:'init'})` 关闭 toolbar | `lifecycle.destroy()` 关闭 toolbar |

使用文档中的写法会导致：读不到已保存数据（toolbar 回填空）、导出 spec 格式错误、toolbar 关闭行为异常。始终以 `node_modules/@ones-op/store/dist/types/` 下的 `.d.ts` 为准。详见 `references/wiki-macro-guide.md`。

`npx op add module` and `npx op add sub-module` require `npx op login` + `npx op pickteam` first. When offline or unauthenticated, hand-write the module:

1. Add the module config to `config/plugin.yaml` manually.
2. Create `web/src/modules/<parent-id>/<submodule-id>/index.tsx` + `index.css`.
3. Match directory paths to the `entry` values in plugin.yaml.
4. `npx op packup` detects hand-written modules and builds them correctly.

### Dynamic context extraction (NEVER cache team_uuid/app_id at module init)

ONES runtime context (`__ONES_MF_ENV__`, `request.headers`, `contextStore`) is **asynchronously injected**. Module initialization happens before the context is available, so `const TEAM_UUID = getTeamUUID()` at module top-level will ALWAYS return empty.

**Fix**: Call `getTeamUUID()` / `getAppID()` dynamically inside `buildUrl()` on every request:

```typescript
// ❌ Wrong — cached at module init, always empty
export const TEAM_UUID = getTeamUUID()

// ✅ Correct — evaluated per-request
function buildUrl(endpoint: string): string {
  const tu = getTeamUUID()
  if (!tu) throw new DcpApiError('未获取到团队 UUID', 0)
  return `/project/api/project/team/${tu}/plugin/${getAppID()}/api${endpoint}`
}
```

### `dev_` prefix: files vs API routes (they use DIFFERENT app_ids)

**Symptom**: API path `team/7xrUyuCf/plugin/dev_709xehle/api/dcp/config` returns **404** even though team extraction succeeded.

**Root cause**: ONES uses `dev_` prefix for **static file paths** only (`/plugin/.../dev_709xehle/1.1.9/...`), but **API routes are registered WITHOUT the `dev_` prefix** (`/api/plugin/709xehle/dcp/...`).

**Fix**: Maintain two app_id functions — one for files, one for API:

```typescript
export function getAppID(): string {
  // Returns dev_709xehle (for file paths and Ones-Plugin-Id header)
  return env.pluginID || extractFromPath() || 'dev_709xehle'
}

function getApiAppID(): string {
  // Returns 709xehle (for API URL construction only)
  const raw = getAppID()
  return raw.startsWith('dev_') ? raw.slice(4) : raw
}
```

### `__ONES_MF_ENV__.request.headers['Ones-Check-Id']` — most reliable team_uuid source

After 8 failed extraction methods (v1.1.2-v1.1.8), this proved to be the only reliable way to get `team_uuid` in ONES eval sandbox:

```typescript
export function getTeamUUID(): string {
  const env = (window as any).__ONES_MF_ENV__

  // Priority 1: request headers (most reliable)
  if (env?.request?.headers) {
    const h = env.request.headers['Ones-Check-Id']
        || env.request.headers['ones-check-id']
    if (h) return h
  }

  // Priority 2-5: env fields, store, path, hash fallbacks
  // ...
}
```

Full extraction history: `references/sidebar-context-extraction-8-rounds.md` (now 10 rounds, including v1.1.9 breakthrough).

## Common Verification

Use the narrowest verification that proves the change:

- Config or generated module changed: inspect `config/plugin.yaml` and generated `web/src/modules/*` or `backend/src/*`.
- Frontend slot changed: run local debug and verify the slot appears in the target ONES page.
- Backend API changed: call the registered API with the correct `Ones-Plugin-Id`, `Ones-Check-Point`, and where needed `Ones-Check-Id`.
- Event changed: verify `events` config, handler file, idempotency, and event send records in plugin detail page.
- Storage changed: verify entity declarations, upgrade implications, and read/write path.
- Delivery requested: run `npx op packup` or `npx op packup --release` and report the generated `.opk`.
