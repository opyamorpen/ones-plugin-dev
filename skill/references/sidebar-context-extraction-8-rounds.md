# Sidebar 模块上下文提取 10 轮迭代实录

**日期**: 2026-06-15
**环境**: demo688.ones.pro / ONES v3.14.0
**插件**: DCP 评审中心 v2 (app_id: dev_709xehle)
**范围**: SidebarMenu 子模块（`dcp-template-config`, `dcp-review-overview`）

## 问题

侧边栏模块需要 `team_uuid` 和 `app_id` 来构建团队级 API 路径。所有提取方法初期均返回空值。

## 迭代历史

| 版本 | 提取方法 | 结果 | HAR |
|---|---|---|---|
| v1.1.2 | `window.location.hash.match(...)` | team 空 | 失败1 |
| v1.1.3 | `window.location.pathname.match(...)` | team 空 | 失败2 |
| v1.1.4 | `window.location.pathname.split('/').indexOf('plugin')` | team 空 | 失败3 |
| v1.1.5 | `document.scripts[i].src.match(...)` | team 空 | 失败4 |
| v1.1.6 | `document.scripts` + `onesEnv` + `parent.hash` | team 空 → `DcpApiError` | 失败6 |
| v1.1.7 | `__ONES_MF_ENV__` + `frameElement` + `onesEnv` + `parent.hash` | 全部失败 → `DcpApiError` | 失败7 |
| v1.1.8 | 全部 7 层 fallback 组合 | 全部失败 → `DcpApiError` | — |
| **v1.1.9** | **动态调用 + `__ONES_MF_ENV__.request.headers['Ones-Check-Id']`** | **✅ team_uuid 提取成功！** | 失败9 |
| **v1.1.10** | v1.1.9 方法 + `dev_` 前缀剥离 | **⚠️ API 路径正确但 404**（`dev_` 不注册 API）→ 剥离后待验证 | — |

## v1.1.9 突破

### 关键变更

1. **动态提取（不缓存）**：不再 `const TEAM_UUID = getTeamUUID()`（模块初始化时固化），改为每次 `buildUrl()` 时动态调用 `getTeamUUID()`。ONES 运行时上下文是**异步注入**的，模块初始化时大概率还没就绪。

2. **新增优先来源**：
```typescript
export function getTeamUUID(): string {
  // 1. ONES 微前端请求头 — 本次突破的关键
  const env = (window as any).__ONES_MF_ENV__
  if (env?.request?.headers) {
    const h = getHeader(env.request.headers, 'Ones-Check-Id')
    // Ones-Check-Id 包含 team_uuid
    if (h) return h
  }
  
  // 2. __ONES_MF_ENV__ 直接字段
  if (env?.teamUUID) return env.teamUUID
  if (env?.contextStore?.teamInfo?.uuid) return env.contextStore.teamInfo.uuid
  
  // 3. @ones-op/store contextStore
  const store = (window as any).__ONES_STORE__
  const uuid = store?.getState?.()?.contextStore?.teamInfo?.uuid
  if (uuid) return uuid
  
  // 4-6. 路径解析 / 父窗口 hash 兜底
  // ...
}
```

### 验证结果

URL 从 `team//plugin/...`（空 team）变为 `team/7xrUyuCf/plugin/dev_709xehle/...` ✅

## v1.1.10：`dev_` 前缀导致 API 路由 404

**症状**：v1.1.9 的 URL `team/7xrUyuCf/plugin/dev_709xehle/api/dcp/config` → **404**。

**根因**：ONES 对 `dev_` 前缀的插件**只提供前端静态文件服务，不注册后端 API 路由**。`dev_` 用于文件路径（`/plugin/.../dev_709xehle/1.1.9/...`），但 API 路由注册使用无前缀的 `709xehle`。

**修复**：新增 `getApiAppID()` 函数 — 构造 API 路径时自动去掉 `dev_` 前缀：
```typescript
function getApiAppID(): string {
  const raw = getAppID()
  return raw.startsWith('dev_') ? raw.slice(4) : raw
}
```

文件路径用 `getAppID()` → `dev_709xehle`，API 路径用 `getApiAppID()` → `709xehle`。

## 根因分析

ONES SidebarMenu 子模块的 JS 通过 `open.js → execScripts → eval()` 执行：

1. **`window.location`** — 指向父窗口（ONES SPA 页面），不反映 iframe URL
2. **`document.scripts`** — eval 沙箱中的脚本集合只包含 ONES 平台脚本
3. **`window.__ONES_MF_ENV__`** — 在当前 demo688 环境**存在**，但某些字段可能为 undefined
4. **`window.__ONES_MF_ENV__.request.headers`** — **包含 `Ones-Check-Id`（team_uuid）**，这是当前唯一可靠的提取来源
5. **异步注入** — ONES 运行时上下文在模块初始化时可能尚未就绪，必须每次请求时动态读取

## 架构教训

1. **永远不要缓存 `team_uuid` / `app_id` 为模块常量** — 必须在每次 API 调用时动态获取
2. **`dev_` 前缀分隔** — 文件路径用带前缀的 app_id，API 路由用不带前缀的
3. **`__ONES_MF_ENV__` 是最可靠的运行时上下文来源** — 优先于 URL 解析
4. **后端 API 应采用 `external` 类型** — 避免依赖 `/plugin/{app_id}/api` 路由的不稳定性

## 涉及文件

- `web/src/api.ts` — 共享 API 层，`getTeamUUID()` / `getAppID()` / `getApiAppID()`
- `web/src/modules/dcp-config-page/index.tsx`
- `web/src/modules/dcp-team-overview/index.tsx`
- `web/src/modules/dcp-review-tab/api.ts`
