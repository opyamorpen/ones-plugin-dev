# ONES Entity Storage Pitfalls — qAll + Snapshot 模式

## 核心陷阱

**`qAll(entity, filterFn)` 在 ONES 平台上可能静默返回 0 条结果**，即使实体数据已通过 `entity.set(key, value)` 成功创建。

### 表现

- `qAll(entity, (v) => v.review_uuid === rid)` 返回空数组 `[]`
- 但 `reviewers_json`（JSON 快照字段）中数据完整
- 写入操作返回 `{"ok": true}`（200），但后续读取仍显示旧数据

### 根因

ONES 存储层的 `qAll` 过滤函数在子实体上不可靠（系统性问题，非应用代码 bug）。

---

## 解决方案：Snapshot 双写模式

### 架构

```
父实体 (dcp_review)
├── reviewers_json: JSON string   ← 快照（可靠读取源）
│
子实体 (dcp_review_reviewer)       ← qAll 可能不可靠
├── _key: "xxx_rvr_0"
├── review_uuid, reviewer_uuid, conclusion, ...
```

### 写入（submitOpinion 示例）

```typescript
// 1. 尝试读实体，兜底读快照
let all = await qAll(rvReviewer, (v) => v.review_uuid === rid)
if (all.length === 0) {
  const snap = jsonArr((rv as any).reviewers_json || '[]')
  all = snap.map((s) => ({ ...s, _key: s._key || genKey() }))
}

// 2. 找到目标并更新实体
const target = all.find(...)
await rvReviewer.set(target._key, newData)

// 3. ★ 必须同步更新快照 ★
const curSnap = jsonArr((rv as any).reviewers_json || '[]')
const updatedSnap = curSnap.map((s) =>
  (s.reviewer_uuid === reviewer_uuid && s.role_name === role_name)
    ? { ...s, ...newData, _key: s._key || target._key }
    : s
)
await review.set(rid, { ...rv, reviewers_json: JSON.stringify(updatedSnap), updated_at: ts })
```

### 读取（getReviewDetail 示例）

```typescript
const snapReviewers = jsonArr((rv as any).reviewers_json || '[]')
const reviewers = snapReviewers.length > 0
  ? snapReviewers                           // 优先快照（可靠）
  : await qAll(rvReviewer, filterFn)        // 兜底实体
```

### 规则

| 操作 | 必须做的事 |
|------|-----------|
| **创建/更新子实体** | `entity.set()` + `review.set({..., snapshot: JSON.stringify(newArr)})` |
| **读取子实体** | 优先 `jsonArr(snapshot)`，兜底 `qAll(entity)` |
| **不要** | 只写实体不更新快照 → 写入不可见 |
| **不要** | 只更新快照不写实体 → 下一次 qAll 可能失败 |

---

## HAR 调试模式

当用户报告"操作成功但数据不显示"或"一直显示加载中"时，按以下步骤分析 HAR：

1. 用 Python 解析 HAR，过滤 DCP/plugin 相关请求
2. 比对 POST 请求体和 GET 响应体中的对应字段
3. 如果 POST 返回 200 OK 但 GET 仍为旧数据 → 检查快照同步
4. 如果多次 POST 同一个 reviewer 都成功（无 409） → 快照未更新导致 `submitted_at` 始终为 0
5. 如果 DCP API 请求根本没出现 → 前端 `projectUUID` 提取失败，检查 `window.parent.location` 沙箱限制
6. 如果 `listReviewsByProject` 返回 500 → 检查 `qAll` 是否传了 `cursor: undefined`

```python
# 快速诊断脚本
import json
with open('xxx.har') as f:
    har = json.load(f)
for entry in har['log']['entries']:
    url = entry['request']['url']
    if 'dcp' in url or 'opinion' in url:
        print(f"{entry['response']['status']} {entry['request']['method']} {url}")
        if 'postData' in entry['request']:
            print(f"  REQ: {entry['request']['postData']['text'][:200]}")
        if 'text' in entry['response']['content']:
            print(f"  RESP: {entry['response']['content']['text'][:300]}")
```

---

## ONES KV 存储拒绝 null/undefined 值 — EntityDataValueEmpty

**核心约束**：`entity.set(key, value)` 中的 `value` 对象**不允许包含 `null` 或 `undefined` 值的字段**。如果包含，ONES 存储层抛出 `EntityDataValueEmpty` 错误。

### 错误信息格式

```json
{"code":"EntityDataValueEmpty","err_msg":"The provided data key[xxx] attr[role_templates_json] value cannot be empty."}
```

### 典型触发场景

新增字段后，旧数据的该字段为 `null`（KV 存储中不存在 → 读取返回 `null`）。当 `entity.set(key, { ...oldRecord, ...newFields })` 展开旧记录时，`null` 值被写入，触发错误。

**实际案例（v1.26.4）**：v1.25.0 新增 `role_templates_json` / `checklist_templates_json` 字段。v1.25.0 之前创建的评审单这两个字段为 `null`。`startReview` 执行 `review.set(rid, { ...rv, ...stateFields })` 时，`rv.role_templates_json: null` 被展开写入 → `EntityDataValueEmpty` → 500。

### 修复模式：cleanForSet()

所有 `entity.set()` 调用必须用 `cleanForSet()` 包裹，过滤掉 `null`/`undefined`：

```typescript
function cleanForSet(obj: any): any {
  const out: any = {}
  for (const [k, v] of Object.entries(obj)) {
    if (v !== null && v !== undefined) out[k] = v
  }
  return out
}

// 使用：
await review.set(rid, cleanForSet({ ...rv, ...stateFields }))
```

**全局搜索 `entity.set(` 确认所有写入点都包裹了 `cleanForSet`**——不只 `review.set`，`matItem.set`、`indData.set` 等所有实体写入都要检查。DCP 项目有 12 处 `review.set` 调用，全部需要包裹。

### 预防规则

- **任何新增实体字段后**，旧数据的该字段为 `null`，所有 `entity.set(key, { ...oldRecord })` 的展开写入都会触发此错误
- **不要假设旧数据有默认值**——plugin.yaml 的 `default` 只对新创建生效，旧记录的字段读取为 `null`
- **`{ ...rv, ...newFields }` 模式最危险**——它把旧记录所有字段（含 null）展开后写入

---

## ONES 运行时异常对象不是标准 Error — 序列化技巧

**核心问题**：ONES 运行时抛出的异常对象不是标准 `Error` 实例。`e.message` 返回 `undefined`，`String(e)` 返回 `"[object Object]"`，`e instanceof Error` 返回 `false`。

### 错误序列化模式

```typescript
} catch (e: any) {
  let errDetail: string
  try {
    if (e instanceof Error) errDetail = e.message
    else if (typeof e === 'string') errDetail = e
    else errDetail = JSON.stringify(e, Object.getOwnPropertyNames(e))
  } catch { errDetail = String(e) }
  Logger.error(`[DCP] handler error: ${errDetail}`, e?.stack || '')
  return { body: { error: `操作失败: ${errDetail}` }, statusCode: 500 }
}
```

**关键**：`JSON.stringify(e, Object.getOwnPropertyNames(e))` 能序列化异常对象的**所有自身属性**（包括非枚举属性），而普通 `JSON.stringify(e)` 可能返回 `{}`（如果属性不可枚举）。

### 实际调试过程

1. v1.26.2 加 try-catch → 返回 `"发起评审失败: [object Object]"`（`String(e)` 对非 Error 对象返回 `[object Object]`）
2. v1.26.3 改用 `JSON.stringify(e, Object.getOwnPropertyNames(e))` → 返回 `"发起评审失败: {\"code\":\"EntityDataValueEmpty\",\"err_msg\":\"The provided data key[xxx] attr[role_templates_json] value cannot be empty.\"}"`
3. v1.26.4 修复根因（cleanForSet）

### 给所有 external API handler 加 try-catch

ONES 默认把未捕获异常包装成 `{"code":500,"errcode":"ServerError","plugin_payload":{...}}` — **不含错误详情**。加 try-catch 后返回 `{"data":{"error":"具体错误信息"}}`，用户从 HAR 中能看到真实错误。

**规则**：所有 `export async function xxx(req)` handler 都应该有顶层 try-catch，确保异常信息可序列化返回给前端。

---

## 迭代式 HAR 调试模式 — 逐步缩小 500 错误范围

当 ONES 插件 API 返回 500 且响应体只有笼统的 `ServerError` 时，按以下步骤迭代调试：

### 第 1 步：分析 HAR 确认请求和响应

```python
import json
with open('xxx.har') as f:
    har = json.load(f)
for entry in har['log']['entries']:
    url = entry['request']['url']
    if 'dcp' in url or status >= 400:
        print(f"{status} {method} {url}")
        print(f"  Response: {entry['response']['content']['text'][:500]}")
```

### 第 2 步：给 handler 加 try-catch（如果还没有）

```typescript
export async function startReview(req: any): Promise<PluginResponse> {
  try {
    // ... 原有逻辑 ...
    return { body: { ok: true } }
  } catch (e: any) {
    const errDetail = e instanceof Error ? e.message : JSON.stringify(e, Object.getOwnPropertyNames(e))
    Logger.error(`[DCP] startReview error: ${errDetail}`, e?.stack || '')
    return { body: { error: `发起评审失败: ${errDetail}` }, statusCode: 500 }
  }
}
```

### 第 3 步：发布新版本，让用户重试并抓新 HAR

新版本的响应体会包含具体错误信息（如 `EntityDataValueEmpty`），从 HAR 中读取即可定位根因。

### 第 4 步：修复根因

根据错误信息修复代码（如加 `cleanForSet`），移除调试用的 try-catch 中不必要的序列化逻辑（或保留作为永久防御）。

**关键原则**：不要在笼统的 500 错误上反复猜测——先加 try-catch 让错误信息可见，再根据信息定位根因。每次迭代发一个版本，让用户抓新 HAR。

---

## ONES v3.14.0: getMany() 10 条硬限制 + cursor 翻页 500

### 发现

demo688.ones.pro (v3.14.0) 实战验证：**`getMany({ limit: N })` 的 `limit` 参数被平台忽略，每页硬限制 10 条**。设置 `limit: 200` 或 `limit: 1000` 都只返回 10 条。

```ts
// 以下写法全部只返回 10 条：
await entity.query().getMany({ limit: 200 })   // → 10 条
await entity.query().getMany({ limit: 1000 })  // → 10 条
await entity.query().limit(200).getMany()       // → 10 条
```

### cursor 翻页尝试及结果

响应中包含 `page_info: { has_more, end_cursor }`，表明平台支持分页。但实际翻页均失败：

| 方式 | 代码 | 结果 |
|------|------|------|
| getMany 参数传 cursor | `getMany({ limit: 200, cursor })` | ❌ 500 |
| 不传 cursor key | `getMany({ limit: 200 })` 循环 | ✅ 首轮正常 |
| query builder .cursor() | `.limit(200).cursor(c).getMany()` | ❌ 500 |
| 第一轮无 cursor | `cursor=undefined` 时不传 | ✅ 首轮正常 |

**首轮查询（无 cursor）始终正常返回 10 条 + `has_more: true`。但只要带 cursor 值发第二轮，平台直接返回 500 ServerError。**

### 影响

- 超过 10 条数据时，`qAll` 只能拿到前 10 条
- 新创建的记录（第 11+ 条）在列表中不可见
- 无法通过 `limit` 参数或 cursor 翻页解决
- **当前无有效方案突破 10 条限制**

### 临时缓解

- 前端分页（`reviews.slice()`）让列表可用，但总数仍限制 10 条
- 接受限制，等待 ONES 平台修复 cursor 翻页功能
