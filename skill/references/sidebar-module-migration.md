# Sidebar 模块迁移尝试 — settings → SidebarMenu

## 背景

settings 模块（`moduleType: settings`）在 eval 沙箱中运行，API 调用全部失败（302/404）。
尝试将配置页和评审总览迁移到 SidebarMenu 侧边栏（`ones:app:new`），运行在正常浏览器上下文中。

## SidebarMenu 配置模板

```yaml
modules:
  - id: dcp-sidebar
    moduleType: ones:app:new
    title: DCP评审中心
    modules:
      - id: dcp-template-config
        title: 模板配置
        entry: modules/dcp-sidebar/dcp-template-config/index.html
      - id: dcp-review-overview
        title: 评审总览
        entry: modules/dcp-sidebar/dcp-review-overview/index.html

abilities:
  - id: dcp-sidebar-menu
    name: 侧边栏菜单
    version: 1.0.0
    abilityType: SidebarMenu
    relateModule:
      systemMenu: dcp-sidebar   # ← 引用模块 id，不是 moduleType
```

添加 SidebarMenu 能力后 `min_system_version` 自动提升至 3.11.39。

## 启用

安装后在 ONES「配置中心 → 系统偏好设置 → 侧边栏菜单」中启用入口。

## 结果（v1.1.0）

侧边栏模块加载正常（前端 JS bundle 200），但 API 调用仍然 302。
SidebarMenu 的子模块同样运行在 iframe 中，面临与 settings 模块相同的 cookie 隔离问题。

## @ones-op/store 误用（v1.1.1）

尝试用 `import { storage } from '@ones-op/store'` 直接在前端操作插件存储实体——失败。
`@ones-op/store` 是 Redux store，不是 Entity Storage SDK。

**诊断特征**：控制台报 `TypeError: Cannot read properties of undefined (reading 'entity')` 且 trace 指向 `at Proxy.eval` → 必定是误用了 `@ones-op/store` 的 `storage.entity()` 调用。

**修复方向**：必须回退到 HTTP API 调用。SidebarMenu 侧边栏子模块的 API 路径选择见下文 v1.1.2。

## HTTP API 路径尝试（v1.1.2）

去掉 `@ones-op/store`，改用原生 `fetch()` 调用后端 API。

由于 sidebar 子模块在 iframe 中缺少 session cookie，`/api/plugin/{app_id}/...` 路径会 302。改用团队级路径：

```typescript
const APP_ID = '709xehle'

function getTeamUuid(): string {
  const m = window.location.hash.match(/\/team\/([A-Za-z0-9]+)/)
  return m ? m[1] : ''
}

function apiPath(endpoint: string): string {
  const tu = getTeamUuid()
  return `/project/api/project/team/${tu}/plugin/${APP_ID}/api${endpoint}`
}

async function apiGet(endpoint: string): Promise<any> {
  const res = await fetch(apiPath(endpoint), { credentials: 'include' })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.json()
}
```

| API | 路径 | 后端函数 |
|---|---|---|
| 加载配置 | `GET .../api/dcp/config` | `getPluginConfig` (→ `getDcpConfig` 别名) |
| 保存配置 | `POST .../api/dcp/config` | `savePluginConfig` |
| 评审列表 | `GET .../api/dcp/reviews/team` | `listTeamReviews` |
| 评审详情 | `GET .../api/dcp/review/:id` | `getReviewDetail` |
| 审计日志 | `GET .../api/dcp/review/:id/audit-log` | `getAuditLog` |

### v1.1.2 故障：`getTeamUuid()` 从 hash 提取失败

v1.1.2 中 `getTeamUuid()` 用 `window.location.hash.match(/\/team\/([A-Za-z0-9]+)/)` 提取 team_uuid，导致 API URL 变成 `/project/api/project/team//plugin/...`（空 team，双斜杠）→ **404**。

**根因**：settings 页面 URL hash 包含 team（`#/team/{uuid}/...`），但 **SidebarMenu iframe 的 URL 不在 hash 中**。SidebarMenu 子模块的 iframe URL 结构为：

```
/plugin/{org_uuid}/{team_uuid}/{app_id}/{version}/modules/dcp-sidebar/sub-page/index.html
```

team_uuid 在 **pathname 第 3 段**，不是 hash。

**HAR 诊断特征**：API 请求 URL 中出现 `team//plugin`（两个连续斜杠之间的 team 为空）→ `getTeamUuid()` 返回空字符串。

### v1.1.3 修复：从 pathname 提取 team_uuid

```typescript
function getTeamUuid(): string {
  // SidebarMenu iframe URL: /plugin/{org_uuid}/{team_uuid}/{app_id}/...
  const m = window.location.pathname.match(/\/plugin\/[^/]+\/([A-Za-z0-9]+)/)
  return m ? m[1] : ''
}
```

**正则说明**：`/\/plugin\/[^/]+\/([A-Za-z0-9]+)/` 匹配 `plugin/{org_uuid}/{team_uuid}` 并捕获 team_uuid。

### v1.1.3–v1.1.4 故障：`window.location.pathname` 在 eval 沙箱中不可靠

v1.1.3（正则）和 v1.1.4（split/indexOf）均使用 `window.location.pathname` 提取 team_uuid，**两者都返回空字符串**。HAR 确认 iframe URL 包含正确的 team（`/plugin/MVUtevnf/7xrUyuCf/dev_709xehle/...`），JS bundle 中包含正确的提取代码，但运行时 `window.location.pathname` 不反映 iframe 的实际 URL。

**根因**：ONES SidebarMenu 子模块代码通过 `open.js → execScripts → eval()` 在主页面上下文执行。在 eval 沙箱中，`window.location` 指向**父窗口**的 URL（ONES SPA 页面），不是 iframe 的 URL。因此 `window.location.pathname` 永远找不到 `/plugin/...` 模式。

**诊断特征**：HAR 中 iframe 静态资源 URL 包含正确 team（`/plugin/MVUtevnf/7xrUyuCf/...`），但 API 请求 URL 中 `team//plugin`（空 team）→ 说明提取代码已执行但源数据错误。

### v1.1.5 修复：`document.scripts` — 从 script 标签 src 提取 team_uuid

```typescript
function getTeamUuid(): string {
  // 从 script 标签的 src 属性提取 team_uuid，避免 ONES 沙箱对 window.location 的篡改
  // 脚本 URL 格式: /plugin/{org_uuid}/{team_uuid}/{app_id}/...
  for (const s of document.scripts) {
    const m = s.src.match(/\/plugin\/[^/]+\/([A-Za-z0-9]+)/)
    if (m) return m[1]
  }
  return ''
}
```

**为什么可靠**：`document.scripts` 是 DOM API，读取的是浏览器实际加载的 `<script src="...">` 属性。即使 ONES eval 沙箱可以拦截 `window.location`，也无法篡改 `document.scripts` 集合 —— 这是浏览器在解析 HTML 时就已经确定的静态属性。

**性能说明**：SidebarMenu 子模块页面通常只有 1-2 个 script 标签，循环成本忽略不计。

### team_uuid 提取策略总结

| 模块类型 | 提取方式 | 可靠性 |
|---|---|---|---|
| `settings` | `window.location.hash` — `hash.match(/\/team\/([A-Za-z0-9]+)/)` | ⚠️ 受沙箱影响，可能失败 |
| `ones:app:new` 子模块 (SidebarMenu) | **`document.scripts` — 遍历 script 标签 src** `s.src.match(/\/plugin\/[^/]+\/([A-Za-z0-9]+)/)` | ✅ 可靠（绕过沙箱） |
| `ones:project:component:new` | `window.parent.location` | ✅ 可靠（不同上下文） |

> ⚠️ `window.location.pathname` / `window.location.href` 在 ONES SidebarMenu eval 沙箱中不可靠，已通过 v1.1.3–v1.1.4 两轮验证确认失败。始终优先使用 `document.scripts`。

## v1.1.6 — 共享 API 模块 + 阻断空 team（最终修复）

### 问题

v1.1.5 虽然用 `document.scripts` 提取 team_uuid，但每个模块各自实现 `getTeamUuid()`、各自硬编码 `const APP_ID = '709xehle'`。API 路径有 `/api/plugin/...` 和 team-level 两种格式混用，增加维护成本和出错概率。

### 解决方案：创建 `web/src/api.ts` 统一 API 层

所有前端模块统一从共享模块导入 `APP_ID`、`TEAM_UUID`、`apiGet()`、`apiPost()`：

```
web/src/
  api.ts                          ← 共享 API 层（新增）
  modules/
    dcp-config-page/
      index.tsx                   ← 不再有内联 API 函数，import from '../../api'
    dcp-team-overview/
      index.tsx                   ← 同上
    dcp-review-tab/
      api.ts                      ← 改用共享 APP_ID + team-level 路径
```

**核心代码**（`web/src/api.ts`）：

```typescript
let _appId = ''
let _teamUuid = ''

function initContext(): void {
  // 从 script src 同时提取 team_uuid 和 app_id
  for (let i = 0; i < document.scripts.length; i++) {
    const m = document.scripts[i].src.match(
      /\/plugin\/([^/]+)\/([^/]+)\/([^/]+)\//
    )
    if (m) {
      _teamUuid = m[2]    // e.g. 7xrUyuCf
      _appId = m[3]       // e.g. dev_709xehle
      return
    }
  }
  // Fallback: onesEnv
  try {
    const env = (window as any).onesEnv || {}
    _teamUuid = _teamUuid || env.teamUUID || ''
    _appId = _appId || env.appID || ''
  } catch {}
  // Fallback: 父窗口 hash
  try {
    const m = window.parent.location.hash.match(/\/team\/([A-Za-z0-9]+)/)
    if (m) _teamUuid = _teamUuid || m[1]
  } catch {}
}

initContext()

export const APP_ID = _appId || 'dev_709xehle'
export const TEAM_UUID = _teamUuid

export class DcpApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message); this.name = 'DcpApiError'; this.status = status
  }
}

function buildUrl(endpoint: string): string {
  if (!TEAM_UUID) {
    throw new DcpApiError(
      '未获取到团队 UUID，请从 ONES 插件入口重新进入页面。', 0
    )
  }
  return `/project/api/project/team/${TEAM_UUID}/plugin/${APP_ID}/api${endpoint}`
}

export async function apiGet(endpoint: string): Promise<any> {
  const url = buildUrl(endpoint)
  const res = await fetch(url, { credentials: 'include' })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new DcpApiError(`HTTP ${res.status} ${text.substring(0, 500)}`, res.status)
  }
  return res.json()
}

export async function apiPost(endpoint: string, body: any): Promise<any> {
  const url = buildUrl(endpoint)
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify(body),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new DcpApiError(`HTTP ${res.status} ${text.substring(0, 500)}`, res.status)
  }
  return res.json()
}
```

### 关键改进

| 问题 | v1.1.5 状态 | v1.1.6 修复 |
|---|---|---|
| `APP_ID` 硬编码 | 每个模块各自 `const APP_ID = '709xehle'` | `document.scripts` 运行时提取，自动匹配 OPK 中的 `dev_709xehle` |
| `getTeamUuid()` 重复实现 | dcp-config-page 和 dcp-team-overview 各写一份 | 统一在 `web/src/api.ts`，一次性提取 |
| 空 team 无阻断 | `team//plugin/709xehle/api/dcp/config` → 404 | `throw DcpApiError` 阻断，提示用户 |
| `plugin.yaml` app_id | `709xehle`（CLI 自动加 dev_前缀） | **`dev_709xehle`**（直接写含前缀的值，CLI no-modify 保留） |
| `@ones-op/store` 误用 | v1.1.1 已修复 | v1.1.6 确认前端无法直接访问 Entity Storage |

### 版本迭代总结（v1.1.1→v1.1.6）

| 版本 | 改了什么 | HAR 结果 |
|---|---|---|
| v1.1.1 | `@ones-op/store` storage.entity() | `Cannot read properties of undefined (reading 'entity')` |
| v1.1.2 | fetch + team-level 路径，hash 提取 team | `team//plugin/709xehle/...` → 404 |
| v1.1.3 | pathname + 正则提取 team | 同上 → 404 |
| v1.1.4 | pathname + split/indexOf 提取 team | 同上 → 404 |
| v1.1.5 | `document.scripts` 提取 team | 同上 → 404（仍硬编码 APP_ID=709xehle，与 OPK dev_709xehle 不匹配） |
| **v1.1.6** | 共享 api.ts + 运行时 APP_ID + 阻断空 team | 待验证 |

**核心教训**：ONES 插件工程中涉及 `window.location` 的一切都是可疑的。优先使用 DOM API（`document.scripts`、`document.querySelector`）和运行时提取，不要硬编码任何标识符。空值必须显式阻断而非静默传递。
