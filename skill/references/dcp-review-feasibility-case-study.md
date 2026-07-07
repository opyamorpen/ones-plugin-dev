# DCP 决策评审 — 可行性分析案例

> 将 9 大需求（45 子项）映射到 ONES 1.0 能力族的完整实操示例。遵循 SKILL.md § Capability Mapping Flow。

## 交付产物

完整插件代码在 `dcp-review-system/`（2026-06-11 构建，`plugin.yaml` 已通过 `npx op format` 校验，`.opk` 已打包通过）：

| 文件 | 行数 | 内容 |
|------|------|------|
| `config/plugin.yaml` | ~150 | 12个API + 2个模块 + 2个事件 + 9个实体定义(storage.entities) |
| `backend/src/index.ts` | 398 | 9个KV实体 + 状态机 + 专家预审/表决引擎（使用 `storage.entity()`） |
| `web/src/modules/dcp-review-tab/index.tsx` | 957 | 交付物清单/专家预审/决策表决/度量指标 4-in-1 Tab |
| `web/src/modules/dcp-review-tab/api.ts` | 128 | 前端API封装层 |
| `web/src/modules/dcp-config-page/index.tsx` | 409 | PMO模板配置（交付物/专家/委员/指标） |

**架构**: Entity Storage KV 模型（非 SQL）。9 个实体在 `plugin.yaml` `storage.entities` 中声明，`npx op format` 自动生成 `ones.d.ts` 类型。后端使用 `import { storage } from '@ones-op/sdk/node'` → `storage.entity('name')` 操作，复合 Key 策略实现数据归属查询。

## 背景

半导体 IPD 流程 DCP（Decision Check Point）评审系统，含：自定义工作项类型、多阶段审批工作流、专家预审、投票表决、自动生成决议书、度量指标卡、模板配置。

## 能力映射速查

| 需求 | 核心能力 | 评级 |
|------|---------|------|
| 1 DCP 评审单 | 自定义工作项属性 + OpenAPI 读写 + 工作流 | ✅ 低风险 |
| 2 交付物清单 | 工作项详情自定义 Tab Slot + Entity Storage + 拦截 item 行为 | ✅ 低风险（拦截有坑） |
| 3 度量指标卡 | 自定义 Tab Slot + 定时器拉外部数据 + Entity Storage | ⚠️ 中风险（外部数据源） |
| 4 专家预审 | 自定义 Tab Slot + 事件订阅 + ONES 通知 + OpenAPI 状态流转 | ⚠️ 中风险（并发原子性） |
| 5 决策表决 | 自定义 Tab Slot + Entity Storage + 审计日志 + 自定义权限点 | ⚠️ 中风险（不可篡改 + 并发） |
| 6 决议书 | Wiki Page API 创建/锁定 + 事件触发 | ✅ 低风险（锁定可逆） |
| 7 权限控制 | 自定义权限点（5 角色 × N 操作） | ⚠️ 中风险（Entity Storage 无行级权限） |
| 8 通知 | 事件订阅 + ONES 通知 | ✅ 零风险 |
| 9 模板配置 | 插件自定义配置 + Entity Storage | ✅ 低风险 |

## 关键边界/陷阱

### 1. 外部度量数据（需求 3）
ONES 插件不能直接调外部 API。指标如功能覆盖率、良率来自验证工具链，必须通过：
- **定时器**周期轮询外部接口
- 或 CI/CD 推送 JSON 到插件注册的 ONES 接口
私有部署无外网 → 此需求不可行。

### 2. 并发原子性（需求 4-5）
多人同时提交评审/投票时，后端需要防竞态。Entity Storage 的 `set()` 是覆盖写入。利用**唯一 Key 约束**实现幂等性：`key = ${reviewUuid}_${role}_${userUuid}`，已存在则拒绝重复提交。

### 3. 真正不可篡改（需求 5.5、6.3）
- Entity Storage 的 `set()` 可覆盖已有记录 → 在应用层检查是否已存在，拒绝覆盖
- Wiki 页面锁定可被管理员解锁
- 做不到区块链级别不可逆。折中：决议书额外生成 PDF + 外部签名存储。

### 4. Entity Storage 行级权限（需求 7）
Entity Storage 查询返回匹配的全部记录，无法按当前用户过滤。所有的权限过滤在**后端 API 层**完成：前端不直接操作 entity，全部通过注册的 API 中转，API 内部做用户维度的数据过滤。

## 工时估算

3-5 个月，1-2 前端 + 1 后端。核心复杂度在需求 4-5（表决引擎 + 并发控制）。
