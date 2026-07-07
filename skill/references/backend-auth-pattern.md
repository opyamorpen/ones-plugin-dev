# Backend Authentication & Authorization Pattern

ONES Open Platform 1.0 external API 后端鉴权模式。

## 核心发现

### 1. ONES 网关自动注入用户身份

用户通过 ONES 页面访问插件接口时，运行时**自动注入** `Ones-User-Id` 和 `Ones-Auth-Token` 请求头。后端可通过以下方式获取**真实的当前登录用户 UUID**，无需依赖前端 `req.body` 传递：

```typescript
function getOperator(req: any): string {
  if (!req?.headers) return ''
  const h = req.headers
  // ONES 注入的请求头大小写不确定，全量兼容
  return h['ones-user-id'] || h['Ones-User-Id'] || h['ONES-USER-ID'] || ''
}
```

**参考文档**: https://developer.ones.cn/zh-CN/docs/abilities/basic/ones-api/access/

### 2. 前端传递的身份不可信任

ONES 插件常见做法是前端从 `/users/me` 获取 UUID 后通过 `req.body.operator_uuid` 传给后端。这是**安全漏洞**——客户端可以伪造任何人的 UUID。

所有写入操作的 `operator_uuid` / `creator_uuid` / `reviewer_uuid` / `publisher_uuid` / `linked_by` / `submitted_by` / `updated_by` 都应改为优先使用 `getOperator(req)`，前端传值只作降级兜底。

### 3. 自定义权限点只控制前端入口

`plugin.yaml` 的 `permission` 数组定义的权限点（如 `dcp_admin`）：
- 只作用于**前端模块入口可见性**（sidebar 子页面的 `permission` 字段）
- 可通过前端 `batch_check` API 校验（需 `Ones-Plugin-Id: built_in_apis` 请求头）
- **不直接拦截后端 API**——external API 没有内置的权限拦截中间件，需要插件后端自行实现

### 4. 后端无法直接调 batch_check

权限检查 API（`/project/api/project/plugin/permissionrule/batch_check`）是前端 API，后端 OPFetch 调用方式未验证可行。如果后端需要校验权限点，需探索其他路径（如检查用户角色列表）。

## 实施模式（方案 A + B）

### 方案 A：后端身份验证

新增 `getOperator(req)` 工具函数，所有写入函数中原来从 `req.body` 读取的身份字段全部改为优先使用 `getOperator(req)`。

### 方案 B：业务权限校验

在身份验证基础上，校验当前用户是否有权执行该操作：

| 校验类型 | 示例 | 实现方式 |
|---------|------|---------|
| 仅创建者 | 删除/发起/撤回/修改评审/状态流转 | `getOperator(req) === rv.creator_uuid` |
| 仅评审人本人 | 提交意见/勾选 checklist | `getOperator(req) === reviewer_uuid` |
| 仅决议角色 | 发布决议/确认整改 | `getOperator(req) === publisher_uuid` + 角色校验 |
| 需登录身份 | 保存全局配置 | `if (!getOperator(req)) return 401` |

### 前端无需改动

- 前端传的 `operator_uuid` 等字段保留不删，后端优先用请求头，结果一致
- 前端 UI 控制（`isCreator` / `canPublish` 等）保留用于体验（按钮显隐），安全不依赖它
- 权限校验失败返回 403，前端已有的 `catch (e) { setMsg(e.message) }` 能正常捕获

## 注意事项

- 评审人工作台提交意见时的 `UserPicker` 让用户手动选"本人" UUID——后端强制真实身份后，选别人会被 403 拒绝。应改为锁定当前用户不可选。
- debug API（`/dcp/debug/*`）无权限校验，生产环境应从 `plugin.yaml` 的 `apis` 中移除。
