# ONES Notification API (发送外部通知)

## Overview

ONES provides `Notify()` from `@ones-op/node-ability` for sending notifications to users via external channels (email, WeChat Work, DingTalk, Lark, YouDu).

**⚠️ Restriction**: Documented as "适用环境: 私有部署" (private deployment only). SaaS environments may not support it.

**⚠️ Precondition**: Third-party system integration (WeChat, DingTalk, etc.) must be completed by ONES admin before notifications can be sent through those channels.

## API

```typescript
import { Notify, NotifyWay } from '@ones-op/node-ability'

await Notify({
  Title: 'Notification Title',
  ToUsers: ['user_uuid_1', 'user_uuid_2'],
  NotifyWay: NotifyWay.Email,
  MessageBody: [{ Body: 'Message content', Url: 'https://ones.com/...' }],
  Ext: 'ext string',  // optional, used for YouDu type hint
})
```

## NotifyWay Options

| Value | Channel |
|---|---|
| `NotifyWay.Email` | Email |
| `NotifyWay.WeChat` | WeChat Work (企业微信) |
| `NotifyWay.DingDing` | DingTalk (钉钉) |
| `NotifyWay.Lark` | Lark (飞书) |
| `NotifyWay.YouDu` | YouDu (有度) |

## Parameters

| Param | Type | Required | Notes |
|---|---|---|---|
| `Title` | string | Yes | Notification title |
| `ToUsers` | string[] | Yes | User UUIDs to notify |
| `NotifyWay` | NotifyWay | Yes | Single channel per call |
| `MessageBody` | IMessageBody[] | Yes | Array of `{ Body: string, Url: string }` |
| `Ext` | string | No | For YouDu: `'text'` or `'exlink'` |

## DCP Review Integration Pattern

### 1. Notify reviewers on review start (`startReview`)
```typescript
const reviewers = jsonArr(review.reviewers_json)
const uuids = reviewers.map(r => r.reviewer_uuid).filter(Boolean)
sendNotification(
  `DCP评审通知 — ${phase_code}`,
  `您被指定为评审人，请前往评审工作台提交评审意见。`,
  `/project/${project_uuid}`,
  uuids,
)
```

### 2. Notify Chair when all submitted (`submitOpinion`)
- Check: `allReviewers.every(r => r.submitted_at > 0 || r.conclusion)`
- Find Chair: reviewer with role that has `has_veto: true`
- Only notify if NOT already done (idempotent)

### 3. Notify creator + reviewers on resolution (`publishResolution`)
- Recipients: `creator_uuid` + all reviewer UUIDs (excluding the Chair who published)
- Content includes the conclusion label (通过/有条件通过/否决)

## Config Storage

Store notification config as JSON in `dcp_base_config` with key `notify_config`:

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

## Known Limitations

- Only one channel per `Notify()` call. Multi-channel needs multiple calls.
- No in-app (bell icon) notification API for plugins.
- Notification failures do not block business operations (fire-and-forget pattern).
- `@ones-op/node-ability` install may need `--legacy-peer-deps` flag due to peer dependency version conflicts in some ONES plugin SDK versions.
