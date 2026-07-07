# ONES 插件自定义权限点

## 两种声明方式

### 1. service.permission（标准权限配置）

在 `plugin.yaml` 的 `service` 下声明：

```yaml
service:
  permission:
    - name: DCP 插件管理
      field: dcp_admin
      desc: 允许修改DCP评审模板、阶段、角色、检查项等全局配置
    - name: 新建 DCP 评审
      field: dcp_create_review
      desc: 允许在项目内新建DCP决策评审单
```

ONES 自动在「插件详情 → 权限配置」生成这些权限项，管理员分配用户/部门/组。

### 2. slot-level 绑定

权限声明后，需要在模块上绑定 `permission` 字段，ONES 平台才会在 slot 层面拦截：

```yaml
modules:
  - id: dcp-sidebar
    moduleType: ones:app:new
    title: DCP评审中心
    modules:
      - id: dcp-template-config
        title: 模板配置
        entry: modules/dcp-sidebar/dcp-template-config/index.html
        permission: dcp_admin   # ← ONES 平台在 slot 层面拦截
```

**关键**：仅声明 `service.permission` 不会自动拦截任何 UI。必须显式给对应模块加上 `permission` 字段。

## 前端权限检查 API（v3.14.0 实测）

### ❌ 不可用端点

```
POST /project/api/project/team/{team_uuid}/plugin/permissionrule/check
→ 404 (ONES v3.14.0 上该端点不存在)
```

### ✅ 可用端点

```
POST /project/api/project/plugin/permissionrule/batch_check
→ 200
```

注意：**路径中没有 team_uuid**。

请求格式（对照 HAR entry [58] 验证）：

```json
{
  "permission_rules": [{
    "organization_uuid": "MVUtevnf",
    "team_uuid": "7xrUyuCf",
    "instance_id": "gieJW9p2",
    "permission_field": "dcp_admin",
    "context": {}
  }]
}
```

响应格式：
```json
{"data": [{"is_permission": true}]}
```

### instance_id ≠ app_id

- `app_id`：插件开发时分配的 ID（如 `709xehle`）
- `instance_id`：插件安装到具体团队后生成的实例 UUID（如 `gieJW9p2`）

获取方式：
1. `__ONES_MF_ENV__.instanceId`（前端环境变量）
2. `POST /project/api/project/team/{team_uuid}/plugin/permissioninfo/list` 的响应中 `instance_uuid` 字段
3. 从 URL 中提取：`/plugin/{org_uuid}/{team_uuid}/{app_id}/{version}/` — 注意 URL 中 **不含** instance UUID

### organization_uuid 获取

1. `__ONES_MF_ENV__.organizationUUID`
2. 从插件脚本 URL 中提取：`/plugin/{org_uuid}/{team_uuid}/...`，`m[1]` 即为 org_uuid

## 前端 checkPermission 完整实现

```typescript
let _orgUuid = ''
function getOrgUUID(): string {
  if (_orgUuid) return _orgUuid
  try {
    const env = (window as any).__ONES_MF_ENV__ || {}
    if (env.organizationUUID) { _orgUuid = env.organizationUUID; return _orgUuid }
    if (env.organization_uuid) { _orgUuid = env.organization_uuid; return _orgUuid }
  } catch {}
  try {
    for (let i = 0; i < document.scripts.length; i++) {
      const m = (document.scripts[i].src || '').match(/\/plugin\/([^/]+)\/([^/]+)\/([^/]+)\//)
      if (m) { _orgUuid = m[1]; return _orgUuid }
    }
  } catch {}
  return ''
}

export async function checkPermission(permField: string): Promise<boolean> {
  if (!permField) return true
  const tu = getTeamUUID()
  const ou = getOrgUUID()
  if (!tu) return false
  try {
    const res = await fetch(
      `/project/api/project/plugin/permissionrule/batch_check`,
      {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          permission_rules: [{
            organization_uuid: ou,
            team_uuid: tu,
            instance_id: getInstanceId(),
            permission_field: permField,
            context: {},
          }],
        }),
      }
    )
    const j = await res.json()
    const results = j?.data
    if (Array.isArray(results) && results.length > 0) {
      return results[0]?.is_permission === true
    }
    return false
  } catch {
    return false
  }
}
```

## 权限模型决策指南

| 权限类型 | 技术方案 | 适用场景 |
|---------|---------|---------|
| slot级入口拦截 | `service.permission` + 模块 `permission` 字段 | 整个页面/菜单项的访问控制 |
| 按钮级操作拦截 | `service.permission` + 前端 `checkPermission()` | 页面内某个操作按钮的显隐控制 |

**不要在前端组件内用 `checkPermission` 拦截整个页面的渲染**。用模块 `permission` 字段让 ONES 平台在 slot 层面处理——更可靠且不会产生额外的失败路径。

## 测试方法

安装插件后，管理员在 **配置中心 → 插件管理 → DCP评审中心 → 权限配置** 分配权限。
然后导出 HAR 文件验证：

```python
# 检查 permissioninfo/list 是否返回正确的权限点
entries = har["log"]["entries"]
for e in entries:
    if "permissioninfo/list" in e["request"]["url"]:
        resp = json.loads(e["response"]["content"]["text"])
        for p in resp["data"]:
            print(f"  {p['permission_field']}: {p['permission_name']}")
            print(f"    rules: {len(p['rule_info'])}")
            for r in p['rule_info']:
                print(f"      {r['user_domain_type']}={r['user_domain_param']}")

# 检查 batch_check 是否可用
for e in entries:
    if "batch_check" in e["request"]["url"]:
        print(f"Status: {e['response']['status']}")
```
