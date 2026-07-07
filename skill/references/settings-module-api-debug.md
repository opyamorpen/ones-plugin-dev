# Settings 模块 API 调试记录（2026-06-15）

## 背景

DCP 评审中心 v2 插件 (`app_id: 709xehle`) 部署到 demo688.ones.pro 后，settings 模块（`dcp-config-page`、`dcp-team-overview`）的 API 调用全部失败。

## 完整路径探索

| 版本 | 路径格式 | app_id | 结果 | 说明 |
|---|---|---|---|---|
| v1.0.0 | `/project/api/project/team/{uuid}/plugin/{id}/api/dcp/...` | dev_709xehle | Tengine 404（空 body） | 初始设置 |
| v1.0.3 | `/project/api/project/plugin/{id}/api/dcp/...` | dev_709xehle | Tengine 404 | 去 team |
| v1.0.4 | `/project/api/project/plugin/{id}/dcp/...` | dev_709xehle | Tengine 404 | 去 /api/ |
| v1.0.5 | `/project/api/project/plugin/{id}/dcp/...` | 709xehle（去 dev_） | Tengine 404 | 去 dev_ 前缀 |
| v1.0.6 | `/api/plugin/{id}/dcp/...` | 709xehle | **302 → /project/** | 唯一突破代理层 |
| v1.0.7 | `/project/api/project/team/{uuid}/plugin/{id}/dcp/...` | 709xehle | Tengine 404 | team+无/api |
| v1.0.8 | `/project/api/project/team/{uuid}/plugin/{id}/api/dcp/...` | 709xehle | Tengine 404 | 完全按文档格式 |
| v1.0.9 | `/api/plugin/{id}/dcp/...` + ensureSession() | 709xehle | **仍然 302** | cookie 预检失败 |

## 根因分析

1. **Tengine 代理层**：除 `/api/plugin/` 和 `/project/api/project/plugin/{id}/oauth` 外的所有路径格式都被 Tengine 直接拒绝（404 空 body，Server: Tengine/3.1.0）。

2. **Session Cookie 隔离**：`/api/plugin/` 路径能到达应用层但返回 302 到 `/project/`。即使 `fetch()` 设置了 `credentials: 'include'`，eval 沙箱中的 settings iframe 仍无法携带 session cookie。

3. **`ensureSession()` 失败**：手动捕获 302 并访问重定向目标无法建立 cookie——302 响应本身不包含 `Set-Cookie` 头，ONES 用户已登录但 iframe 沙箱无法访问已存在的 cookie。

## 最终方案

放弃 settings 模块，改用 **SidebarMenu 能力 + `ones:app:new` 模块**：

- SidebarMenu 模块运行在正常浏览器上下文，非 eval 沙箱
- 使用标准 `/api/plugin/{app_id}/...` 路径，cookie 正常携带
- 安装后需在 ONES 配置中心手动启用侧边栏入口

## 环境信息

- ONES 版本: 3.14.0（demo688.ones.pro）
- min_system_version: 3.11.16 → 3.11.39（添加 SidebarMenu 能力后自动更新）
- 代理: Tengine/3.1.0
- 插件类型: 团队级 (scope: 1)
