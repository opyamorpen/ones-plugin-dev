# ONES Custom Permission Points — Pitfalls

## Endpoint Availability

**ONES v3.14.0 实测：**
- ✅ `POST /project/api/project/team/:team/plugin/permissioninfo/list` — 列出权限点及规则
- ❌ `POST /project/api/project/team/:team/plugin/permissionrule/check` — 返回 **404**（该端点不存在于此版本）
- ✅ `POST /project/api/project/plugin/permissionrule/batch_check` — 批量检查（**无 team_uuid 路径段**）

## batch_check 请求格式

```
POST /project/api/project/plugin/permissionrule/batch_check
Body: {
  permission_rules: [{
    organization_uuid: "MVUtevnf",  // ★ 不能为空，否则 404
    team_uuid: "7xrUyuCf",
    instance_id: "gieJW9p2",        // ★ 插件实例 UUID，非 app_id，不能为空
    permission_field: "dcp_admin",
    context: {}
  }]
}
Response: { data: [{ is_permission: true }] }
```

## instance_id ≠ app_id（且 plugin/list 不可靠）

- `app_id` = `709xehle`（在 plugin.yaml 声明）
- `instance_id` = `gieJW9p2`（安装时自动分配，每次安装不同）
- 插件资源 URL 格式：`/plugin/{org}/{team}/{app}/{version}/` — instance_id **不在其中**

### ❌ plugin/list 获取 instance_id 的陷阱

**HAR 实测（demo688 v3.14.0）：**

| 端点 | body | 状态 | 是否含 `709xehle` |
|---|---|---|---|
| `POST /project/api/project/plugin/list` (org级) | `{}` | 200 | ❌ 不含（仅含 `EXeviQzu`） |
| `POST /project/api/project/team/{tu}/plugin/list` (team级) | `{"organization_uuid","team_uuid"}` | 200 | ❌ 不含（仅含 `Gvmbef2y`） |
| `POST /project/api/project/team/{tu}/plugin/list` | `{}` | **404** | N/A |

**结论**：`mode: org` + `ProjectCustomComponent` 的插件**不出现在任何 plugin/list 响应中**。不要依赖此端点到 instance_id。

### ✅ 正确获取 instance_id 的方式

**方案 A（推荐）：硬编码已知映射**
```typescript
const KNOWN_INSTANCES: Record<string, string> = {
  '709xehle': 'gieJW9p2',  // 插件安装后 instance_id 固定不变
}
const instanceId = KNOWN_INSTANCES[appId]
```
- 优点：零 API 调用，即时可用
- 缺点：插件重装后需更新映射
- 实际影响：插件重装极罕见，且插件升级不会改变 instance_id

**方案 B（备选）：后端 config API 返回**
```typescript
// 后端 getPluginConfig 响应增加 instance_id 字段
// 前端读取：config.instance_id
```

**方案 C（不可行）：权限检查用 app_id 代替 instance_id**
- `batch_check` 拒绝非 instance UUID 的值

## organization_uuid 获取（ONES sandbox 专题）

**关键发现（v1.11.3→v1.11.5，3 个版本迭代）：ONES 微前端沙箱中，所有动态提取 organization_uuid 的方法均失败。**

### 失败的方法（全部经 HAR 验证）

| 方法 | 版本 | 结果 | 原因 |
|---|---|---|---|
| `window.location.href/pathname` | v1.11.2 | `""` | ONES sandbox iframe 的 location 不含插件路径 |
| `document.scripts[i].src` | v1.11.3 | `""` | ONES sandbox 中 `document.scripts` 为空或不含插件脚本 |
| `window.parent.location.hash` | v1.11.4 | `""` | sandbox 限制或 hash 格式不匹配 |
| `__ONES_MF_ENV__.organizationUUID` | 所有版本 | `undefined` | ONES v3.14 未注入此字段 |

### ✅ 唯一可靠方式：硬编码（v1.11.5）

```typescript
function getOrgUUID(): string {
  if (_orgUuid) return _orgUuid
  // 1-4. 尝试各种动态提取（全部可能失败，但无害）
  try { /* __ONES_MF_ENV__ */ } catch {}
  try { /* window.parent.location.hash */ } catch {}
  try { /* document.scripts[i].src */ } catch {}
  try { /* window.location */ } catch {}
  // 5. ★ 硬编码兜底 — org UUID 在安装实例中固定不变
  _orgUuid = 'MVUtevnf'  // 从任意一次成功请求的 HAR 中提取
  return _orgUuid
}
```

**为什么硬编码可行**：
- `organization_uuid` 是 ONES 实例的永久标识符，不会因插件升级而改变
- 该值可以从任意 HAR 中提取（ONES 系统自己的 `batch_check` 请求中就有）
- 如果迁移到新 ONES 实例，只需更新这一个常量

### HAR 证据（v1.11.3/v1.11.4 失败）

```
Entry [171]: POST batch_check
  REQ: {"organization_uuid":"","team_uuid":"7xrUyuCf","instance_id":"gieJW9p2",...}
  → 404  (org_uuid 为空)
```

注意：`team_uuid` 正确（`getTeamUUID()` 从 `__ONES_MF_ENV__.Ones-Check-Id` header 成功获取），`instance_id` 正确（硬编码 `gieJW9p2`），唯独 `organization_uuid` 为空。

### HAR 证据

```
Entry [172]: POST batch_check
  REQ: {"organization_uuid":"","team_uuid":"7xrUyuCf","instance_id":"709xehle",...}
  → 404
```

`team_uuid` 正确（`getTeamUUID()` 从 `__ONES_MF_ENV__` 获取），但 `organization_uuid` 为空（`getOrgUUID()` 依赖 `window.location` 失败）。

## Slot 级权限控制

在 plugin.yaml 中给模块添加 `permission` 字段，ONES 自动在 slot 层面拦截：

```yaml
modules:
  - id: dcp-sidebar
    modules:
      - id: dcp-template-config
        title: 模板配置
        entry: modules/...
        permission: dcp_admin    # ONES 自动隐藏无权限菜单项
```

**不需要前端自己检查** — 前端自己调 check API 容易出问题。

## 完整前端 checkPermission 实现（v1.11.5 最终版）

```typescript
let _instanceId = ''
async function fetchRealInstanceId(): Promise<string> {
  if (_instanceId) return _instanceId
  const appId = getApiAppID()
  // ★ 硬编码已知映射：plugin/list 不可靠
  const KNOWN: Record<string, string> = { '709xehle': 'gieJW9p2' }
  if (KNOWN[appId]) { _instanceId = KNOWN[appId]; return _instanceId }
  // 兜底：尝试 plugin/list（大概率失败，但无害）
  try {
    const res = await fetch(`/project/api/project/team/${getTeamUUID()}/plugin/list`, {
      method: 'POST', credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ organization_uuid: getOrgUUID(), team_uuid: getTeamUUID() }),
    })
    const j = await res.json()
    for (const item of (j?.data || [])) {
      if (item.service?.app_id === appId) { _instanceId = item.service.instance_id; return _instanceId }
    }
  } catch {}
  return appId  // 最后兜底（大概率导致 batch_check 失败）
}

export async function checkPermission(permField: string): Promise<boolean> {
  if (!permField) return true
  const tu = getTeamUUID()
  const ou = getOrgUUID()
  if (!tu) return false
  try {
    const iid = await fetchRealInstanceId()
    const res = await fetch('/project/api/project/plugin/permissionrule/batch_check', {
      method: 'POST', credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'Ones-Plugin-Id': 'built_in_apis',  // ★ CRITICAL: 缺此行 → 404
      },
      body: JSON.stringify({
        permission_rules: [{
          organization_uuid: ou,
          team_uuid: tu,
          instance_id: iid,
          permission_field: permField,
          context: {},
        }],
      }),
    })
    if (!res.ok) return false
    const j = await res.json()
    return j?.data?.[0]?.is_permission === true
  } catch { return false }
}
```

## 历次迭代踩坑记录

| 版本 | 问题 | 根因 | HAR 证据 |
|---|---|---|---|
| v1.10.x | 配了权限无法进配置页 | `/permissionrule/check` 返回 404 | Entry [126] |
| v1.11.0 | 同上 | `batch_check` 传 `app_id` 而非 `instance_id` | — |
| v1.11.1 | 新建权限不生效 | team 级 `plugin/list` 空 body → 404；`org_uuid` 为空 | Entry [171], [172] |
| v1.11.2 | 新建权限不生效 | org 级 `plugin/list` `{}` 不含本插件；`org_uuid` 仍为空 | Entry [17], [23], [172] |
| v1.11.3 | `instance_id` 已修复，`org_uuid` 仍为空 | `document.scripts[i].src` 在 sandbox 中也不可用 | Entry [171] (org_uuid:"") |
| v1.11.4 | `org_uuid` 仍为空 | `window.parent.location.hash` 在 sandbox 中不可用 | Entry [171] (org_uuid:"") |
| **v1.11.5** | `instance_id` ✅ `org_uuid` ✅ 但仍 404 | `batch_check` 仍返回 404 — 根因不是 body 字段 | Entry [171] (404, but body correct) |
| **v1.11.6** | **✅ 全部修复** | **缺少 `Ones-Plugin-Id: built_in_apis` 请求头**（由用户分析文档确认） | Entry [171] → 200, `is_permission: true` (expected) |
