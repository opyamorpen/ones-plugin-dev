# ONES Open Platform 1.0 插件开发工具集

本仓库包含两部分：

1. **`scripts/`** — 插件自动部署脚本，通过 ONES 管理 API 自动上传和安装/升级 `.opk` 包
2. **`skill/`** — ONES 1.0 插件开发知识库（Hermes Skill），包含完整的开发指南、踩坑记录、模板代码

---

## 一、自动部署脚本

### 简介

`scripts/deploy.sh` 通过 ONES 管理 API 实现 `.opk` 包的自动部署，替代手动在 ONES 管理后台上传。

流程：**登录 → 上传 OPK → 自动判断 install（新插件）或 upgrade（已有插件）**

### 前置条件

- `curl`、`python3`
- ONES 环境的管理员账号密码
- 已通过 `npx op packup` 生成的 `.opk` 文件

### 快速开始

```bash
# 1. 复制凭证模板
cd scripts/
cp .env.example .env

# 2. 填入真实凭证（用编辑器，不要用 echo 避免泄露）
vim .env

# 3. 给脚本执行权限
chmod +x deploy.sh

# 4. 部署
./deploy.sh /path/to/your-plugin.opk
```

### .env 配置项

| 变量 | 说明 | 示例 |
|---|---|---|
| `ONES_BASE_URL` | ONES 环境地址 | `https://demo688.ones.pro` |
| `ONES_EMAIL` | 管理员邮箱 | `admin@example.com` |
| `ONES_PASSWORD` | 管理员密码 | `your_password` |
| `ONES_TEAM_UUID` | 团队 UUID（URL 中 `/team/{uuid}/`） | `7xrUyuCf` |
| `ONES_ORG_UUID` | 组织 UUID | `MVUtevnf` |

### 在项目中使用

将 `scripts/` 目录复制到你的插件项目根目录：

```bash
cp -r /path/to/ones-plugin-dev/scripts/ /your-plugin-project/scripts/
```

然后在项目根目录执行：

```bash
npx op packup --bump no-modify   # 构建 OPK（不修改版本号）
./scripts/deploy.sh "你的插件.opk"  # 部署
```

### 部署流程详解

脚本执行三步 API 调用：

#### 步骤 1：登录

```
POST /project/api/project/auth/login
Body: {"email":"...","password":"..."}
```

从响应头获取 `Ones-Auth-Token`，从 `Set-Cookie` 获取会话 Cookie。

#### 步骤 2：上传 OPK

```
POST /project/api/project/team/{teamUUID}/plugin/upload_opk
Headers: Ones-Auth-Token, Ones-Check-Id, Ones-Check-Point, Ones-Plugin-Id
Body (multipart): file=<opk文件>, organization_uuid=<orgUUID>
```

从响应中提取 `instance_uuid` 和 `new_version`。

#### 步骤 3：安装或升级

先尝试 `install`（新插件首次安装），失败则 `upgrade`（已有插件升级）：

```
POST /project/api/project/team/{teamUUID}/plugin/install  (或 /upgrade)
Body: {"instance_uuid":"..."}
```

### 常见问题

| 问题 | 原因 | 解决方案 |
|---|---|---|
| `PluginAlreadyInstall` | OPK 版本号与已安装版本相同 | 修改 `config/plugin.yaml` 中的 `version` 后重新打包 |
| `当前插件状态不允许执行该动作` | 插件处于升级中状态 | 等待几分钟或刷新 ONES 页面后重试 |
| `OAuth 信息无效` | `plugin.yaml` 中 `oauth` 配置有误 | 检查 `oauth` 是否在顶层（不是 `service` 下），scope 是否被平台支持 |
| `missing relation between oauth client and organization` | 反复升级后 OAuth 关联丢失 | 卸载插件后重新安装 |
| 登录失败 | 账号密码错误或环境不可达 | 检查 `.env` 配置和网络连通性 |

### 注意事项

- **`.env` 文件包含密码，已被 `.gitignore` 忽略，不要提交到 git**
- **版本号必须递增**：ONES 拒绝同版本号的上传
- **Token + Cookie 都需要**：仅 `Ones-Auth-Token` 不足，会话 Cookie 也必须发送
- **升级后可能需要重新授权**：修改了 `oauth` 配置后，升级可能需要卸载重装来刷新 OAuth 关联

---

## 二、插件开发知识库（Skill）

### 简介

`skill/` 目录是 ONES Open Platform 1.0 插件开发的完整知识库，来源于实际项目开发中的经验和踩坑记录。

### 目录结构

```
skill/
├── SKILL.md                    # 主文档：开发流程、能力清单、打包升级规则
├── references/                 # 参考文档（90+ 篇）
│   ├── auto-deploy.md          # 自动部署脚本开发记录
│   ├── backend-auth-pattern.md # 后端身份验证模式
│   ├── capability-index.md     # 能力索引
│   ├── entity-storage-guide.md # 实体存储指南
│   ├── event-handler-guide.md  # 事件处理器指南
│   ├── frontend-patterns.md    # 前端开发模式
│   ├── har-debugging-methodology.md  # HAR 调试方法论
│   ├── opk-build-pitfalls.md   # OPK 构建踩坑记录
│   ├── openapi-auth.md         # OpenAPI 认证授权
│   ├── onesql-openapi-integration.md # ONESQL 集成
│   └── ...                     # 更多参考文档
└── templates/                  # 模板代码
    ├── deploy.sh               # 部署脚本模板
    ├── render-module.tsx       # 渲染模块模板
    ├── toolbar-module.tsx      # 工具栏模块模板
    ├── searchable-type-picker.tsx  # 可搜索类型选择器
    ├── wiki-macro-plugin.yaml  # Wiki Macro 插件配置
    └── ...                     # 更多模板
```

### 主要内容

#### 开发流程
- 项目创建、本地调试、打包发布
- `config/plugin.yaml` 配置详解
- `npx op packup` / `npx op invoke` 使用方法
- 版本号管理、升级规则

#### 能力开发
- **插槽（Slot）**：前端模块注入
- **OpenAPI**：后端 API 声明与实现
- **事件（Event）**：工作项变更事件监听
- **能力（Ability）**：侧边栏菜单、工具栏等

#### 后端开发
- 实体存储（Entity Storage）CRUD 与分页
- OpenAPI 认证授权（`FetchAsAdmin` / `FetchAsUser`）
- ONESQL 查询集成
- 身份验证与权限校验
- 事件处理器（`taskPreAction` 等）

#### 前端开发
- React 组件模式
- 微前端环境（`__ONES_MF_ENV__`）
- API 调用与错误处理
- UI 规范与交互模式

#### 调试与部署
- HAR 文件分析方法
- 远程调试技巧
- OPK 构建踩坑
- 自动部署脚本

### 使用方式

#### 作为 Hermes Skill 使用

将 `skill/` 目录复制到 Hermes profile 的 skills 目录：

```bash
cp -r skill/ ~/.hermes/profiles/<profile>/skills/dev-ones-plugin-1/
```

Hermes Agent 会自动加载并在插件开发任务中引用。

#### 作为独立文档使用

直接阅读 `skill/SKILL.md` 获取开发概览，按需查阅 `references/` 中的专题文档。

---

## 三、相关项目

| 项目 | 仓库 | 说明 |
|---|---|---|
| DCP 评审中心 | `opyamorpen/dcp-review-v2` | IPD 决策检查点评审插件 |
| BI 仪表盘 | `opyamorpen/bi-dashboard` | 团队级 BI 数据分析插件 |

---

## License

MIT
