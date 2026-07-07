# ONES Plugin Notification — `@ones-op/node-ability`

## API

```typescript
import { Notify, NotifyWay } from '@ones-op/node-ability'

await Notify({
  Title: '通知标题',
  ToUsers: ['uuid1', 'uuid2'],    // 用户 UUID 数组
  NotifyWay: NotifyWay.Email,      // 通知渠道
  MessageBody: [{
    Body: '通知正文内容',
    Url: 'https://ones.com/...',   // 点击跳转链接
  }],
})
```

## NotifyWay 渠道

| 枚举 | 渠道 | 
|---|---|
| `NotifyWay.Email` | 邮件 |
| `NotifyWay.WeChat` | 企业微信 |
| `NotifyWay.DingDing` | 钉钉 |
| `NotifyWay.Lark` | 飞书 |
| `NotifyWay.YouDu` | 有度 |

## 限制

- **适用环境: 私有部署** — SaaS 版可能不可用
- 每次调用只能选一种渠道，多渠道需多次调用
- 第三方渠道（企微/钉钉/飞书）需要 ONES 管理员先完成系统集成
- 通知失败不阻断业务流程（只记 log）

## 安装

```bash
cd backend && npm i @ones-op/node-ability --legacy-peer-deps
```

## DCP 评审中心通知模式

### 通知场景

| 触发点 | 接收人 | 时机 |
|---|---|---|
| `startReview` | 所有评审人 | 评审单状态变更为 `reviewing` 之后 |
| `submitOpinion` | Chair（有 veto 的角色） | 最后一个评审人提交意见时 |
| `publishResolution` | 创建者 + 所有评审人（除 Chair 自己） | 决议发布完成后 |

### 通知配置

存储在 `dcp_base_config` 中 key=`notify_config`：

```json
{
  "enabled": true,
  "on_review_start": true,
  "on_all_submitted": true,
  "on_resolution": true,
  "channels": {
    "email": true,
    "wechat": false,
    "dingtalk": false,
    "feishu": false,
    "youdao": false
  }
}
```

### `sendNotification` 封装函数

将 `Notify` 封装为多渠道批量发送函数，返回发送摘要：

```typescript
async function sendNotification(
  title: string, body: string, url: string, toUsers: string[], channels?: Record<string, boolean>
): Promise<{ attempted: string[]; succeeded: string[]; failed: { channel: string; error: string }[] }> {
  const cfg = await getNotifyConfig()
  const result = { attempted: [] as string[], succeeded: [] as string[], failed: [] as { channel: string; error: string }[] }
  if (!cfg.enabled) return result
  const ch = channels || cfg.channels
  for (const [key, enabled] of Object.entries(ch)) {
    if (!enabled) continue
    const way = NOTIFY_WAY_MAP[key]
    if (!way) continue
    result.attempted.push(key)
    try {
      await Notify({ Title: title, ToUsers: toUsers, NotifyWay: way, MessageBody: [{ Body: body, Url: url }] })
      result.succeeded.push(key)
    } catch (e: any) {
      const errMsg = e?.message || e?.msg || (typeof e === 'string' ? e : JSON.stringify(e, Object.getOwnPropertyNames(e)))
      result.failed.push({ channel: key, error: errMsg })
      Logger.error(`[DCP] Notification failed (${key}):`, errMsg)
    }
  }
  return result
}
```

- 自动通知场景（`startReview` 等）调用时可忽略返回值
- 手动触发场景（催办）需要返回值来告知用户发送结果

### 手动催办模式

在自动通知之上，支持用户手动触发通知（催办评审人/催办决议人）。

**核心设计**：
- 新增 `POST /remind` API，target 参数区分 `reviewers`（催办未提交评审人）和 `resolution`（催办决议人）
- 催办评审人：排除决议角色，仅向 `submitted_at <= 0` 的前置评审人发送
- 催办决议人：用 `isResolutionReady()` 判断满足条件后，向唯一决议角色对应人员发送
- 复用 `sendNotification()` + `notify_config.channels`
- 权限：仅评审发起人（`creator_uuid`）可催办

**防重复冷却**：复用 `dcp_audit_log` 做轻量冷却，不新增实体。查询同一评审单同一 target 在冷却时间内的审计记录：

```typescript
const cooldown = Number(notifyCfg.remind_cooldown_seconds || 60) * 1000
const recent = await qAll(auditLog, (v: any) =>
  v.review_uuid === rid && v.action === '手动催办' && v.target === target &&
  Date.now() - Number(v.timestamp || 0) < cooldown
)
if (recent.length > 0) return { body: { error: '催办过于频繁，请稍后再试' }, statusCode: 429 }
```

**配置兼容**：`notify_config` 新增 `on_manual_remind`（默认视为开启）和 `remind_cooldown_seconds`（默认 60）。旧配置无这些字段时，`on_manual_remind !== false` 判断为开启。

**审计日志 detail 截断**：`dcp_audit_log.detail` 长度 2048，接收人很多时需 `.slice(0, 2048)` 截断或只记录前 20 个接收人。

### 最佳实践

- **★ 必须 `await` `sendNotification` 调用** — ONES 运行时在 handler 函数返回后会清理上下文，未 await 的异步通知会被中断。**这不只是"通知发不出去"——未 await 的 Promise 拒绝会导致运行时返回 500 ServerError，阻断整个 handler 操作**（如 `startReview` 返回 500 导致发起评审失败）。v1.26.1 修复了 7 处未 await 的调用：`startReview`、`publishResolution`、`transitionReview`（复审通知）、`confirmRemediation`（整改完成通知 ×2 + 整改确认通知 + 复审通知 ×2）。**每次新增 `sendNotification` 调用时必须检查是否加了 `await`**，用 `grep -n 'sendNotification(' | grep -v 'await'` 验证。
- **★ 修复 await 后 500 仍可能持续** — v1.26.1 修复全部 7 处 await 后，用户确认升级但 `startReview` 仍返回 500。说明还有其他未捕获异常。v1.26.2 给 handler 加了 try-catch 返回具体错误信息（`{ error: "发起评审失败: xxx" }`），让用户重新触发后从响应体拿到真实错误。**排查模式**：修了已知坑但 500 还在 → 不要继续猜，先加 try-catch + Logger.error 暴露真实异常，再针对性修复。参见 `references/external-api-handler-guide.md` 的 500 ServerError 排查模式。
- 通知是非关键路径：`sendNotification` 内部已用 `try/catch` 包裹每个渠道，失败只 log 不 throw，不会阻断业务流程
- 从 body 中拿 `operator_uuid` / `publisher_uuid` 区分当前操作者，发送时排除自己
- 渠道映射用 record 对象，避免 if-else 链
- 配置页独立 Tab，复用现有编辑/保存模式
- 手动触发场景需后端权限校验（不能只靠前端隐藏按钮），至少校验 `creator_uuid === operator_uuid`
- 兼容旧配置时，新字段用 `!== false` 判断（而非 `=== true`），避免旧数据被误判为关闭

### 通知未送达的诊断模式

当用户报告"通知没收到"时，在调用 `sendNotification` 的位置加详细日志，记录完整决策链：

```typescript
const sendResult = await sendNotification(...)
Logger.info(`[DCP] notify: target=${publisher.reviewer_uuid}, ready=${_ready}, ` +
  `cfg_enabled=${notCfg.enabled}, on_all_submitted=${notCfg.on_all_submitted}, ` +
  `attempted=${sendResult.attempted.length}, succeeded=${sendResult.succeeded.length}, failed=${sendResult.failed.length}`)
if (sendResult.failed.length > 0) {
  Logger.error(`[DCP] notify failed: ${JSON.stringify(sendResult.failed)}`)
}
```

日志会暴露：通知是否被触发（`_ready` / 配置开关）、`Notify` 是否成功（`succeeded`/`failed`）、失败原因。这是排查"通知没收到"的唯一可靠方式——不能靠前端报错或用户描述。
