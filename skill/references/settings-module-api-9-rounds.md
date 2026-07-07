# settings 模块 API 路径调试：9 轮 HAR 迭代实录

## 背景
DCP 评审中心 v2 (`app_id: 709xehle`), ONES demo688.ones.pro v3.14.0。  
settings 模块（dcp-config-page, dcp-team-overview）在 eval 沙箱中执行，API 调用持续 404/302。

## 完整时间线

### Round 1 — v1.0.0 (初始部署)
```
URL: /project/api/project/team/7xrUyuCf/plugin/dev_709xehle/api/dcp/config
→ 500 ServerError (call_func: getDcpConfig / getDcpReviews)
根因: 后端未导出 getDcpConfig/getDcpReviews 函数
```
**修复**: 后端添加 alias 函数，plugin.yaml 注册 API 路由。

### Round 2 — v1.0.1 (失败3.har)
```
URL: /project/api/project/team/7xrUyuCf/plugin/709xehle/api/dcp/config
→ 404 (Tengine, Content-Length: 0)
对比: /project/api/project/plugin/dev_709xehle/oauth → 200 (ONES 内置)
发现: app_id 不匹配 — 前端用 709xehle，OPK 用 dev_709xehle
```
**修复**: 前端 APP_ID 改为 dev_709xehle。

### Round 3 — v1.0.2 (失败3.har continued)
```
URL: /project/api/project/team/7xrUyuCf/plugin/dev_709xehle/api/dcp/config
→ 404 (Tengine)
发现: app_id 头匹配了但路径仍 404
```
**修复**: 去掉 API base 中的 /team/{uuid} 段。

### Round 4 — v1.0.3 (失败4.har)
```
URL: /project/api/project/plugin/dev_709xehle/api/dcp/config
→ 404 (Tengine)
发现: /api/ 段被当作 endpoint 路径的一部分
```
**修复**: 去掉 API base 中的 /api 段。

### Round 5 — v1.0.4 (失败5.har)
```
URL: /project/api/project/plugin/dev_709xehle/dcp/config
→ 404 (Tengine, 空 body)
发现: 路径已正确但仍是 Tengine 404
```
**修复**: 去 dev_ 前缀 — 怀疑 dev_ 插件不注册 API 路由。

### Round 6 — v1.0.5 (失败6.har)
```
URL: /project/api/project/plugin/709xehle/dcp/config
→ 404 (Tengine)
URL: /project/api/project/plugin/709xehle/dcp/reviews/team
→ 404 (Tengine)
发现: 去 dev_ 后仍 Tengine 404，说明这个路径格式本身不被代理识别
```
**修复**: 改用 /api/plugin/ 路径。

### Round 7 — v1.0.6 (失败7.har) — 🔑 突破
```
URL: /api/plugin/709xehle/dcp/config
→ 302 (Location: https://demo688.ones.pro/project/)
发现: 唯一到达 ONES 应用层的路径！但 eval 沙箱缺 session cookie
       所有 /project/api/project/... 变体都是 Tengine 404
       ALL 12 failed attempts were Tengine-level, not ONES-level
```
**修复**: 回到 team 路径 + 无 dev_ + 无 /api/。

### Round 8 — v1.0.7/v1.0.8 (失败8.har/失败9.har)
```
v1.0.7: /project/api/project/team/7xrUyuCf/plugin/709xehle/dcp/config → 404
v1.0.8: /project/api/project/team/7xrUyuCf/plugin/709xehle/api/dcp/config → 404
确认: 所有 /project/api/project/... 路径在 demo688 环境均被 Tengine 拒绝
```
**修复**: session 预建立（cookie pre-warming）。

### Round 9 — v1.0.9
```
策略: /api/plugin/709xehle/{path} + ensureSession() 预请求
      ensureSession():
      1. fetch(URL, {redirect:'manual'}) → 捕获 302，浏览器处理 Set-Cookie
      2. fetch(Location) → 手动跟随后续，建立完整 session
      3. 后续 API 调用带 cookie 正常执行
```

## 关键发现

### Tengine vs ONES 错误区分
| 响应特征 | 层级 | 含义 |
|---|---|---|
| 404 + Content-Length: 0 + Server: Tengine/3.1.0 | Tengine 代理 | 路径不被识别，未达应用层 |
| 404 + JSON body (errcode: "NotFound") | ONES 应用层 | 路径正确但路由不存在 |
| 302 + Location: /project/ | ONES 应用层 | 鉴权失败，需登录 |
| 200 + JSON body | ONES 应用层 | 成功 |

### 路径格式对照（demo688.ones.pro v3.14.0）
| 路径格式 | Tengine 层 | ONES 层 |
|---|---|---|
| `/api/plugin/{app_id}/...` | ✅ 通过 | ✅ (需 cookie) |
| `/project/api/project/plugin/{app_id}/oauth` | ✅ 通过 | ✅ (内置端点) |
| `/project/api/project/plugin/{app_id}/...` | ❌ 404 | — |
| `/project/api/project/team/{uuid}/plugin/{app_id}/...` | ❌ 404 | — |
| `/project/api/project/team/{uuid}/plugin/{app_id}/api/...` | ❌ 404 | — |

### dev_ 前缀影响
- `dev_` 前缀的插件：前端静态文件正常加载 ✅，后端 API 路由未注册 ❌
- `/oauth` 等端点能工作是因为 ONES 平台内置处理，不走插件后端
- 去 `dev_` 的方法：build 后手动编辑 OPK 中的 plugin.yaml

## 部署工作流
```bash
# 1. Bump version in config/plugin.yaml
# 2. Build
printf 'no-modify\n' | npx op packup

# 3. Strip dev_ prefix from OPK
cd /tmp && rm -rf opk_fix && mkdir opk_fix && cd opk_fix
gunzip -c /path/to/DCP评审中心.opk | tar xf -
sed -i 's/app_id: dev_709xehle/app_id: 709xehle/' config/plugin.yaml
tar cf - * | gzip -c > /path/to/DCP评审中心-v1.0.x.opk

# 4. Upload to Baidu
bypy upload "/path/to/DCP评审中心-v1.0.x.opk" "/hermes/DCP评审中心-v1.0.x.opk"

# 5. Clean old versions
bypy remove "/hermes/DCP评审中心-v1.0.{old}.opk"
```
