# ONES 插件权限点配置

## 何时使用

当插件需要按角色控制功能可见性时（如：只允许特定角色查看评审总览、只允许管理员配置模板），在 `plugin.yaml` 中声明权限点并绑定到模块。

## 配置步骤

### 1. 声明权限点（permission 字段）

在 `config/plugin.yaml` 的 `service.permission` 数组中添加：

```yaml
service:
  app_id: 709xehle
  permission:
    - name: DCP 插件管理
      field: dcp_admin
      desc: 允许修改DCP评审模板、阶段、角色、检查项等全局配置
    - name: 新建 DCP 评审
      field: dcp_create_review
      desc: 允许在项目内新建DCP决策评审单
    - name: 查看 DCP 评审总览
      field: dcp_view_review
      desc: 允许查看团队DCP评审总览页面
```

每个权限点包含：
- `name`：显示名称（管理员在权限配置界面看到）
- `field`：权限标识符（代码中引用的唯一 key）
- `desc`：描述说明

### 2. 绑定到模块

在 `modules` 中给需要权限控制的模块添加 `permission: {field}`：

```yaml
modules:
  - id: dcp-sidebar
    moduleType: ones:app:new
    title: DCP评审中心
    modules:
      - id: dcp-template-config
        title: 模板配置
        entry: modules/dcp-sidebar/dcp-template-config/index.html
        permission: dcp_admin          # ← 绑定权限点
      - id: dcp-review-overview
        title: 评审总览
        entry: modules/dcp-sidebar/dcp-review-overview/index.html
        permission: dcp_view_review     # ← 绑定权限点
```

### 3. 安装后配置

OPK 安装/升级后，管理员需要在 **ONES 后台 → 团队权限配置** 中给对应角色分配权限。未分配权限的角色看不到侧边栏中绑定了权限点的模块入口。

## 前端权限检查（可选补充）

除了模块级权限绑定（控制入口可见性），前端代码中可用 `batch_check` API 做细粒度控制（如同一个页面内某些按钮只对有权限的用户可见）。详见 `ones-plugin-api-patterns` 技能的 section 14（batch_check + Ones-Plugin-Id: built_in_apis）。

```ts
import { checkPermission } from '../../api'

// 检查当前用户是否有 dcp_create_review 权限
const hasCreatePerm = await checkPermission('dcp_create_review')
if (hasCreatePerm) { /* 显示「发起评审」按钮 */ }
```

## 注意事项

- 权限点是**累积**的：升级添加新权限点不会删除旧的，但旧角色的权限配置不会自动包含新权限点，需管理员手动分配
- `permission` 字段绑定在**子模块**上（`dcp-sidebar` 下的 `dcp-review-overview`），不是父模块
- 项目内组件模块（`ones:project:component:new`）也可绑定权限，但通常用前端 `batch_check` 做动态控制更灵活
