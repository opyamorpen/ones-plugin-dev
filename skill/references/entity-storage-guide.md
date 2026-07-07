# ONES 1.0 实体存储指南

## 核心发现 (2026-06-11 实战验证)

`@ones-op/node-entity-storage` **不存在于 ONES partner registry**（npm E404）。
实体存储通过 `@ones-op/sdk` 内置提供，是 KV 模型，非 SQL 模型。

## 正确导入

```typescript
import { storage } from '@ones-op/sdk/node'
```

不是 `from '@ones-op/sdk'`（根路径不导出 storage），也不是不存在的 `@ones-op/node-entity-storage`。

## API 模型 — KV 存储

```typescript
const entity = storage.entity('entity_name')

// 写入 (key 规范: /^[_a-z0-9]{1,64}$/)
await entity.set('key_1', { field_a: 'value', field_b: 123 })

// 读取
const item = await entity.get('key_1')  // → { field_a, field_b } | undefined

// 删除
await entity.delete('key_1')

// 批量
await entity.batchSet([{ key: 'k1', value: {...} }, { key: 'k2', value: {...} }])
await entity.batchDelete(['k1', 'k2'])

// 查询 (带过滤)
const results = await entity.query()
  .where(storage.WhereConditions.equalTo('some_value'))
  .sort(storage.Sort.DESC)
  .limit(100)
  .getMany()
// → { page_info: { count, has_more, end_cursor }, data: [{ key, value }, ...] }

// 数量
const count = await entity.query().count()
```

### ⚠️ `.where()` 在某些 ONES 版本不存在

某些 ONES SDK 版本（如 v3.14.0 demo688）的 entity query 对象**没有 `.where()` 方法**，编译报错：

```
TS2339: Property 'where' does not exist on type 'InferIndexEntityQuery<{}, unknown>'
```

**替代方案**：用 `qAll()` 全量查询 + 应用层 filter 函数代替：

```typescript
// ❌ .where() 不存在
const existing = await entity.query().where('field', '==', value).limit(1).getMany()

// ✅ qAll + filter
const existing = await qAll(entity, (d: any) => d.field === value)
if (existing.length > 0) { /* 已存在 */ }
```

注意：`qAll` 会遍历所有分页，数据量大时有性能开销。但对于幂等检查等小规模查询是可接受的。

**没有 SQL 风格的 CRUD**：没有 `.insert()`、`.update(filter, ...)`、`.delete(filter)`。
没有外键、没有 JOIN。所有过滤在应用层完成。

## 插件配置 — plugin.yaml `storage.entities`

实体必须在 plugin.yaml 中声明，`npx op format` 会据此生成 `ones.d.ts`：

```yaml
storage:
  entities:
    - name: my_entity
      attributes:
        title:     { type: text,    length: 128, default: "" }
        count:     { type: integer, length: 8,   default: 0 }
        price:     { type: float,   length: 16,  default: 0 }
        is_active: { type: boolean,               default: false }
        note:      { type: text,    length: 32768, default: "" }
      indexes:
        - name: by_title
          partitions: [title]
          range_attribute: count      # ← MUST specify range_attribute
```

### ⚠️ attributes 必须用 dict 格式，不能用 list 格式

`ones create` CLI v1.70+ 模板生成的 plugin.yaml 可能使用 **list 格式** 的 attributes：

```yaml
# ❌ list 格式 — packup 报 "Unexpected token (10:12)" manifest 生成失败
attributes:
  - name: title
    type: text
    length: 128
    default: ''
```

```yaml
# ✅ dict 格式 — 正确，属性名作为 key
attributes:
  title:
    type: text
    length: 128
    default: ''
```

**症状**：`npx op packup` 在 "Generate manifest.yaml" 步骤失败，报 `Unexpected token (10:12)`，但 YAML 语法本身合法。所有其他配置段（modules/abilities/apis/events）均正常，只有 storage 段触发此错误。

**诊断方法**：逐步移除 plugin.yaml 配置段，每次 packup 测试。当移除 `storage` 段后打包成功，即可确认是 attributes 格式问题。

### ⚠️ indexes 段可能导致 manifest 生成失败

某些 ONES CLI 版本下，`indexes` 段的格式不被正确解析，导致同样的 "Unexpected token" 错误。如果 attributes 已用 dict 格式但仍失败，尝试移除 `indexes` 段。不带索引的实体可用 qAll 全量查询 + 应用层过滤。

### 属性类型

| type | 需要 length | 说明 |
|------|------------|------|
| `text` | ✅ 是 | 字符串。max 32768 |
| `integer` | ✅ 是 | 整数 |
| `float` | ✅ 是 | 浮点数 |
| `boolean` | ❌ 否 | 布尔值 |

**`string` 不是有效类型**。必须用 `text`。

### 属性默认值 — 必须设置

**每个属性必须有 `default` 字段**，否则安装时报错：
`EntityAttrDefaultRequired: entity:xxx attr:yyy is not required and default is required`

| Type | `default` |
|------|-----------|
| `text` | `""` |
| `integer` | `0` |
| `float` | `0` |
| `boolean` | `false` |

### 索引

- `partitions`: 分区键属性数组
- `range_attribute`: **必填**，指定排序属性名
- 不带索引的实体只能全量查询后应用层过滤

### 实体命名约束

- 实体名: `/^[_a-z0-9]{1,32}$/`
- 属性名: `/^[_a-z0-9]{1,64}$/`
- Key: `/^[_a-z0-9]{1,64}$/`
- 批量操作上限: 100 条
- 查询分页: [1, 1000]

### ⚠️ Key 不能包含中文

Key 必须是**纯 ASCII** 字母、数字、下划线。包含中文会导致所有 `set()` 调用**静默失败**（`Promise.allSettled` 才能暴露 `rejected`）：

```ts
// ❌ 中文 key → 全部写入失败
await entity.set(`${rid}_rvr_研发VP`, { ... })  // 6 条全部失败

// ✅ 纯数字索引
await entity.set(`${rid}_rvr_0`, { ... })
```

**症状**：保存返回 200 但实际只持久化了前几条，后续全部丢失。`Promise.allSettled` 可用来诊断——如果看到 `writeResults` 全部 `rejected`，检查 key 是否含非 ASCII 字符。

## 实用模式 — 复合 Key 查询

由于 KV 模型无 SQL 过滤，用复合 Key 实现"按条件查询"：

```
实体: dcp_deliverable_items
Key 策略: {review_uuid}_{template_id}

查询某个评审的所有交付物:
  全量查询 → 应用层过滤 review_issue_uuid === reviewId

写入:
  await items.set(`${reviewUuid}_${tplId}`, { ... })
```

带索引的实体可用 `.index(name, partitions)` 加速：
```typescript
const results = await entity.query()
  .index('by_review', [review_issue_uuid])
  .getMany()
```

## ⚠️ getMany() 默认 limit 陷阱

**`getMany()` 不带参数时 ONES SDK 有默认分页限制（约 2 条）**，导致"写了 6 条只看到 2 条"：

```ts
// ❌ 可能只返回少量记录
const all = await entity.query().getMany()

// ✅ 显式设置大 limit（上限 1000）
const all = await entity.query().getMany({ limit: 200 })
```

**影响面**：此限制影响所有通过全局查询函数（如 `qAll`）读取实体的地方——不只是展示列表，删除旧记录时也只删除前 N 条。必须在查询函数中显式设置 limit。

### ⚠️ limit 可能被 ONES 平台硬限制

即使传入 `limit: 200` 或 `limit: 1000`，某些 ONES 版本（如 demo688 v3.14.0）会**无视 limit 参数**，硬性限制为每页 10 条。表现为：列表永远不超过 10 条，新创建的记录不显示。

**诊断**：从 HAR 中查看 `getReviewsByProject` 响应，数 `reviews` 数组长度。如果始终等于 10 且有更多记录存在，说明 limit 被平台截断。

**修复**：不能用更高的 limit 绕过，必须实现基于 cursor 的真实分页遍历。

## ⚠️ getMany 分页遍历（cursor-based pagination）

当 limit 被平台硬限制时，需要通过 `page_info.has_more` + `end_cursor` 循环翻页。

**❌ 错误做法**：将 cursor 作为 getMany() 的参数传入
```ts
// ❌ 导致 500 ServerError — getMany({ cursor }) 不是合法参数
const result = await e.query().getMany({ limit: 200, cursor })
```

**✅ 正确做法**：使用查询构建器的 `.cursor()` 方法
```ts
// ✅ 正确 — 用 .cursor() 方法设置分页游标
const q = e.query().limit(200)
if (cursor) q.cursor(cursor)
const result = await q.getMany()

// 检查 page_info 翻页
const pi = result.page_info
if (pi && pi.has_more && pi.end_cursor) {
  cursor = pi.end_cursor  // 下一页
} else {
  break  // 最后一页
}
```

**完整防御性分页 qAll 实现**：
```ts
async function qAll(e: any, filter?: (v: any) => boolean) {
  const allItems: any[] = []
  let cursor: string | null = null
  let safety = 0
  while (safety < 100) {
    safety++
    const q = e.query().limit(200)
    if (cursor) q.cursor(cursor)
    const result = await q.getMany()
    if (!result || !Array.isArray(result.data)) break
    for (const d of result.data) {
      allItems.push({ _key: d.key, ...(d.value || {}) })
    }
    const pi = result.page_info
    if (pi && pi.has_more && pi.end_cursor) {
      cursor = pi.end_cursor
    } else {
      break
    }
  }
  return filter ? allItems.filter((d: any) => filter(d)) : allItems
}
```

要点：
- `safety < 100` 防死循环
- 首轮不传 cursor（cursor 为 null 时跳过）
- `.cursor()` 方法而非 getMany 参数
- 检查 `result` 和 `result.data` 有效性

### ⚠️⚠️ ONES v3.14.0（demo688）：limit 参数被忽略，硬限制 10 条/页

实战验证（2026-06-17，demo688.ones.pro v3.14.0）：**`getMany({ limit: 200 })` 和 `getMany({ limit: 1000 })` 都只返回 10 条**。`limit` 参数被 ONES 平台忽略，实际每页硬限制为 10。

```ts
// 实测：以下两种写法都只返回 10 条
const r1 = await entity.query().getMany({ limit: 200 })   // → 10 条
const r2 = await entity.query().getMany({ limit: 1000 })  // → 10 条
```

**后果**：超过 10 条数据的实体，`qAll`（单次 `getMany`）只能拿到前 10 条。新创建的记录（第 11+ 条）在列表中不可见。

**尝试过的方案及结果**：

| 方案 | 结果 |
|------|------|
| `getMany({ limit: 1000 })` | ❌ 仍只返回 10 条 |
| `getMany({ limit: 200, cursor: "xxx" })` | ❌ 500 ServerError |
| `e.query().limit(200).cursor(c).getMany()` | ❌ 500 ServerError |
| 前端分页 (`reviews.slice()`) | ✅ 列表可用，但总数仍受限 |

**当前状态**：未找到在 v3.14.0 中突破 10 条限制的方法。`page_info.has_more` 和 `end_cursor` 在响应中存在，但使用 cursor 翻页会导致 500。此问题待 ONES 平台修复或找到兼容的 cursor 用法。

**临时方案**：前端分页 + 接受 10 条限制。超过 10 条时需要 ONES 平台级解决方案。

## ⚠️ getMany() 分页陷阱 — 即使设了 limit 也可能只拿第一页

**`getMany({ limit: 200 })` 仍然可能返回 `has_more: true`！** 响应包含 `page_info: { has_more, end_cursor }`，超过单页上限时后续数据在下一页。只取 `.data` 且不拆页 → 列表"缺数据"（老数据在但新建的看不到）。

```ts
// ❌ 只取第一页 — 数据量超过页上限时静默丢失
async function qAll_broken(e: any, filter?: (v: any) => boolean) {
  const result = await e.query().getMany({ limit: 200 })
  const mapped = result.data.map((d: any) => ({ _key: d.key, ...d.value }))
  return filter ? mapped.filter(filter) : mapped
}

// ✅ 遍历所有分页，直到 has_more === false
async function qAll(e: any, filter?: (v: any) => boolean) {
  const allItems: any[] = []
  let cursor: string | undefined = undefined
  let hasMore = true
  while (hasMore) {
    const params: any = { limit: 200 }
    if (cursor) params.cursor = cursor   // ← 只在有值时传，cursor: undefined 会导致 500
    const result: any = await e.query().getMany(params)
    for (const d of (result.data || [])) {
      allItems.push({ _key: d.key, ...(d.value || {}) })
    }
    const pi = result.page_info || {}
    if (pi.has_more && pi.end_cursor) {
      cursor = pi.end_cursor
    } else {
      hasMore = false
    }
  }
  return filter ? allItems.filter((d: any) => filter(d)) : allItems
}
```

**症状**：老数据还在，今天新建的看不到。用户会猜测"列表最多显示 10 个"——实际是数据落在第二页了。

**注意**：`getMany()` 不接受 `cursor: undefined`（会导致 500 ServerError）。必须只在 cursor 有值时将其加入 params 对象，首轮调用不传 cursor 字段。

## ⚠️⚠️ entity.set() 传入 _key 导致 EntityDataValueAttrNotFound

`qAll()` 返回的对象包含 `_key` 字段（从 `result.data[].key` 映射而来）。如果用 `...r` 展开后直接 `entity.set(r._key, reset)`，写入对象中会包含 `_key`，但 `_key` **不是实体声明的属性**——ONES 平台报：

```
{"code":"EntityDataValueAttrNotFound","err_msg":"The provided data key[xxx_rvr_0] attr[_key] does not found"}
```

**跨实体行为不一致**（2026-07-02 HAR 确认）：`review.set({ ...rv, ...stateFields })` 带 `_key` 能正常工作，但 `rvReviewer.set({ ...r, ...reset })` 带 `_key` 报 500。原因不明（可能是实体类型差异），**安全做法是所有实体的 set 都剥离 `_key`**。

**❌ 危险 — 展开后包含 _key**：
```typescript
const allReviewers = await qAll(rvReviewer, v => v.review_uuid === rid)
for (const r of allReviewers) {
  const reset = { ...r, conclusion: '', submitted_at: 0 }  // ← _key 在里面！
  await rvReviewer.set(r._key, reset)  // → 500 EntityDataValueAttrNotFound
}
```

**✅ 正确 — 剥离 _key 后再展开**：
```typescript
for (const r of allReviewers) {
  const { _key, ...rest } = r          // ← 剥离 _key
  const reset = { ...rest, conclusion: '', submitted_at: 0 }
  await rvReviewer.set(r._key, reset)  // ✅ 不含 _key
  // 如果下游需要 _key（如存入 JSON 快照），单独加回
  resetReviewers.push({ _key: r._key, ...reset })
}
```

**影响面**：所有用 `...r`（r 来自 qAll）再调 `entity.set()` 的地方都需要剥离 `_key`。常见场景：重置评审人状态（recallReview、confirmRemediation、publishResolution 复审重置）、syncRemediationStatus 更新工作项状态。`review.set({ ...rv })` 虽然实测能工作，但为安全起见也建议剥离。

**诊断方法**：HAR 文件中 500 响应体含 `EntityDataValueAttrNotFound` + `attr[_key] does not found`，即可确认是此问题。

**⚠️ 注意**：有些 500 响应体**不含** `EntityDataValueAttrNotFound`，只有 `{"code":500,"errcode":"ServerError","type":"ServerError"}`。这种情况下 `_key` 污染仍是常见根因——HAR 中看 sync API 返回 500 + 请求体中 items 正常，就应该检查后端 `set()` 是否展开了带 `_key` 的对象。

## ⚠️⚠️ "先删后写" replace 模式导致不可逆数据丢失

配置保存（`savePluginConfig`）常需要"全量替换"某实体的所有记录。**危险模式**是先删全部旧记录再写新记录——如果写入中途失败（如新增字段 null 导致 500），旧数据已被删除，造成**不可逆数据丢失**。

**❌ 危险做法 — 先删全部再写**：
```typescript
const replace = async (store, items, prefix) => {
  const old = await qAll(store)
  for (const o of old) await store.delete(o._key)  // ← 先删！如果下面写入失败，数据全丢
  for (let i = 0; i < items.length; i++) {
    await store.set(`${prefix}_${i}`, { ...items[i] })  // ← 这里失败 → 旧数据已没了
  }
}
```

**✅ 安全做法 — 先写后删多余**：
```typescript
const replace = async (store, items, prefix) => {
  const old = await qAll(store)
  const oldKeys = new Set(old.map(o => o._key))
  if (Array.isArray(items)) {
    for (let i = 0; i < items.length; i++) {
      const key = `${prefix}_${i}`
      await store.set(key, { ...items[i], sort_order: items[i].sort_order ?? i })
      oldKeys.delete(key)  // 已覆盖，不需要删
    }
  }
  // 只删除不再需要的旧 key（写入已成功，安全删除多余项）
  for (const k of oldKeys) {
    try { await store.delete(k) } catch { /* key 可能已不存在 */ }
  }
}
```

**核心原则**：先写入新数据（按索引覆盖同名 key），确认写入成功后再删除多余的旧 key。即使写入中途失败，已覆盖的位置有新数据，未覆盖的位置有旧数据，不会全丢。

**实际案例**：v1.12.0 给 `dcp_phase_template` 新增 `review_type` 字段后，旧数据该字段为 null → `store.set()` 返回 500。但 `replace` 函数已先删了全部旧记录，导致用户所有阶段模板配置永久丢失。

## ⚠️ 循环 await set() 静默丢数据

**不要**用顺序 `await` 循环写入大量实体，ONES 实体存储可能静默丢弃部分写入：

```ts
// ❌ 危险：循环 await set()，后几次可能静默失败
for (let i = 0; i < reviewers.length; i++) {
  await entity.set(key, value)
}
```

**更严重的变体 — 循环 set 超出 handler ≤2 次 set() 限制**：

不只是静默丢数据，ONES handler 有**持久化次数限制（≤2 次 set()）**。在单个 API handler 中循环 `entity.set()` N 次 + 其他 `set()` 调用，超出限制时直接返回 **500 ServerError**，且错误信息不包含具体原因。

**实际案例（v1.18.4）**：`transitionReview` 进入 `re_reviewing` 状态时循环 `rvReviewer.set()` 重置每个评审人（4 个评审人 = 4 次 set）+ `review.set` + `writeAudit`（内部 `auditLog.set`）= 6 次 set → 500。

**✅ 修复模式 — 合并到 JSON 快照或用 batchSet**：
```typescript
// 方案1：只更新主实体的 JSON 快照字段（一次 set 完成）
const resetReviewers = allReviewers.map(r => ({ ...r, submitted_at: 0, ... }))
extra.reviewers_json = JSON.stringify(resetReviewers)
// 只有一次 review.set + 一次 writeAudit = 2 次 set

// 方案2：用 batchSet（一次操作，不算多次 set）
await entity.batchSet(items.map((r, i) => ({ key: keys[i], value: r })))
```

详见 `references/state-machine-pattern.md` 中"transitionReview 中逐个 set 评审人实体 → 500 ServerError"章节。

**✅ 安全：Promise.allSettled 并行写入 + 错误检查**（适用于不在 handler 限制内的场景）：
const results = await Promise.allSettled(
  reviewers.map((r, i) => entity.set(`${prefix}_${i}`, r))
)
const failed = results.filter(r => r.status === 'rejected')
if (failed.length > 0) {
  Logger.error(`写入失败 ${failed.length}/${reviewers.length} 条`)
}

// ✅ 也可用 batchSet（上限 100 条）
await entity.batchSet(reviewers.map((r, i) => ({ key: `${prefix}_${i}`, value: r })))
```

## ⚠️ Logger.warn 不存在

ONES SDK 的 Logger 类型没有 `.warn` 方法。编译报错：

```
TS2339: Property 'warn' does not exist on type 'Logger'
```

**修复**：使用 `Logger.info` 或 `Logger.error` 替代。

## 常见错误

| 错误 | 原因 | 修复 |
|------|------|------|
| `npm E404 @ones-op/node-entity-storage` | 包不存在 | 用 `import { storage } from '@ones-op/sdk/node'` |
| `Module has no exported member 'storage'` | 从根路径导入了 sdk | 改为 `@ones-op/sdk/node` |
| `Invalid literal value, expected "text"` | 用 `string` 做属性类型 | 改为 `text` |
| `Required at path [indexes,0,range_attribute]` | 索引缺少 range_attribute | 加 `range_attribute: field_name` |
| `Expected array, received object` | abilities 的 config 是对象 | 改为数组: `config: [{key: val}]` |
| `TS2322: Type 'string|number' not assignable` | 设置属性的值类型不匹配 | 用 `as number` 或显式类型声明 |
| 查询只返回少量记录 | `getMany()` 无参数默认 limit 很小 | `getMany({ limit: 200 })` |
| 列表永远只有 N 条（如 10 条） | ONES 平台硬限制 limit，无视传入值 | 实现 cursor 分页遍历（见上方） |
| 分页循环报 500 ServerError | cursor 作为 getMany 参数传入 | 改用 `.cursor()` 查询构建器方法 |
| 循环 `await set()` 静默丢数据 | 顺序写入时部分被丢弃 | `Promise.allSettled()` 并行写入或 `batchSet()` |远只有 N 条（如 10 条） | ONES 平台硬限制 limit，无视传入值 | 实现 cursor 分页遍历（见上方） |
| 分页循环报 500 ServerError | cursor 作为 getMany 参数传入 | 改用 `.cursor()` 查询构建器方法 |
| 循环 `await set()` 静默丢数据 | 顺序写入时部分被丢弃 | `Promise.allSettled()` 并行写入或 `batchSet()` |
| `Property 'warn' does not exist on type 'Logger'` | Logger 无 `.warn` | 改用 `Logger.info` 或 `Logger.error` |
| `EntityAttrDeletedForbidden:entity name:xxx attr:yyy is forbidden to be deleted` | 升级时 plugin.yaml 中移除了实体属性 | **不可删除实体属性**——只能新增，不能移除。即使代码不再使用该字段，也必须在 plugin.yaml 中保留属性定义 |
| `store.set()` 返回 500 但无错误信息 | 传入了 plugin.yaml 未声明的字段 | **ONES 实体 API 只接受已声明的属性**。检查请求体中是否有该实体没有的字段，剥离后重试 |
| `EntityDataValueAttrNotFound: attr[_key] does not found` | `...r` 展开后 `set()` 包含了 qAll 返回的 `_key` 字段 | 剥离 `_key`：`const { _key, ...rest } = r` 后再展开。详见上方专节 |

## ⚠️ 实体 API 拒绝未声明字段 → 500（跨实体字段污染）

ONES 实体 `store.set()` **只接受 plugin.yaml 中已声明的属性**。如果写入对象包含未声明的字段，API 返回 500 Internal Server Error，且错误信息不提示具体原因（只有 `{"data":{}}`）。

**典型场景**：多个实体共享同一个 `replace` 保存函数，给某个实体新增字段后，前端用通用 `norm` 函数**统一**对所有实体数据加该字段，导致其他实体收到未知字段 → 500。

**实际案例**：给 `dcp_phase_template` 新增 `dependencies` 字段后，前端 `norm` 函数对 materials/roles/checklistItems 也加了 `dependencies`，但这些实体没有该字段定义 → 保存配置 500。

**修复模式 — 双保险**：

1. **前端**：按实体类型拆分 norm 函数，只对有对应字段的实体添加
2. **后端**：`replace` 函数加 `allowedExtra` 白名单参数，写入前剥离不在白名单中的额外字段

```typescript
// 后端 replace — allowedExtra 控制哪些实体允许携带额外字段
const replace = async (store: any, items: any[], prefix: string, allowedExtra: string[] = []) => {
  for (let i = 0; i < items.length; i++) {
    const { _key, dependencies, ...clean } = items[i]
    const withDeps = allowedExtra.includes('dependencies') ? { ...clean, dependencies: dependencies || '[]' } : clean
    await store.set(key, { ...withDeps, sort_order: ... })
  }
}
// 只有 phase 实体允许 dependencies
if (b.phases) await replace(phaseTpl, b.phases, 'phase', ['dependencies'])
if (b.materials) await replace(matTpl, b.materials, 'mat')  // 不传 allowedExtra
```

★**核心规则**：新增实体字段时，**只对该实体类型的数据添加该字段**。不要用通用函数统一处理所有实体。HAR 分析时检查请求体中每个实体的字段列表，与 plugin.yaml 定义逐一对照。

## ⚠️ 新增字段 + 旧数据 = null → 500（字段迁移陷阱）

当给已有实体**新增属性**时（如给 `dcp_phase_template` 加 `review_type` 字段），**已存在的旧记录不会自动获得新字段的值**。旧记录中该字段为 `undefined`，前端加载后 JSON 序列化为 `null`，后端 `store.set()` 传 `null` 给 ONES 实体 API → **500 Internal Server Error**。

**症状**：HAR 文件显示 POST `/dcp/config` 返回 500，请求体中 `"review_type": null`。后端 catch 到错误但 ONES SDK 不报具体原因。

**根因链**：
```
旧记录无新字段 → 前端 state 中为 undefined → JSON.stringify → null
→ 后端 store.set({ review_type: null }) → ONES 实体 API 拒绝 null → 500
```

**修复 — 三层兜底（缺一不可）**：

```typescript
// 层1: 后端 getPluginConfig — 返回数据时兜底
const withType = (arr: any[]) => arr.map((x: any) => ({ ...x, review_type: x.review_type || 'dcp' }))
return { body: { phases: withType(await qAll(phaseTpl)), ... } }

// 层2: 后端 savePluginConfig — 写入时兜底
const rt = (clean as any).review_type || 'dcp'
await store.set(`${prefix}_${i}`, { ...clean, review_type: rt, ... })

// 层3: 前端 handleSave — 发送前兜底
const norm = (arr: any[]) => arr.map(x => ({ ...x, review_type: x.review_type || 'dcp' }))
const body = { phases: norm(phases), ... }

// 层4: 前端 loadConfig — 加载时兜底（防止 state 中残留 undefined）
setPhases(data.phases.map((p: any) => ({ ...p, review_type: p.review_type || 'dcp' })))
```

**预防**：每次给已有实体新增字段时，**必须同时**在以下位置加 `|| '默认值'` 兜底：
1. 后端读取函数（get/list）
2. 后端写入函数（create/save/update）
3. 前端加载逻辑（loadConfig/useEffect）
4. 前端提交逻辑（handleSave/onSubmit）

## ⚠️⚠️ 改变已存字段的值格式 — 必须改全部写入路径 + 读取侧归一化

当决定改变某个实体字段存储的值格式时（如把 `issue_status` 从抽象值 `'done'` 改为存原始状态名 `'已完成'`），ONES 实体存储有两个关键约束：

1. **旧数据无法批量迁移**——KV 模型没有 `UPDATE ... WHERE`，已写入的旧格式值会永远留在实体里
2. **写入路径可能分散在多个函数中**——漏改一个，该路径每次写入都会把旧格式值重新写回，静默推翻所有修复

**实际案例（v1.23.4→v1.23.5）**：`issue_status` 原来存 `isDone ? 'done' : statusName`。v1.23.4 改了 5 个写入路径存原始状态名，但**遗漏了 `syncRemediationStatus` 中的第 6 个写入路径**——该函数仍执行 `const newStatus = isDone ? 'done' : (item.status_name || 'open')`。前端每次进工作项 tab 触发同步时，后端把真实状态名覆盖成 `'done'` 存回实体。结果所有修复"看起来生效了"但用户反馈状态还是显示 `done`。

**修复模式 — 写入侧全改 + 读取侧归一化**：

```typescript
// 1. 写入侧：所有写入路径都存原始值，不再替换
const newStatus = item.status_name || 'open'  // 不再 isDone ? 'done' : ...
await linkedIssue.set(key, { ...rest, issue_status: newStatus })

// 2. 读取侧：新增归一化函数，兼容旧数据
function normalizeIssueStatus(status: string): string {
  if (status === 'done') return '已完成'  // v1.23.4 旧数据
  if (status === 'open') return ''         // v1.23.6 旧数据（硬编码 'open' 不是真实状态名）
  return status || ''
}

// 3. 所有返回实体数据给前端的出口都调用归一化
const issuesNormalized = issues.map(v => ({ ...v, issue_status: normalizeIssueStatus(v.issue_status) }))
return { body: { linked_issues: issuesNormalized, ... } }
```

**审计方法**：搜索该字段名在代码中的所有 `.set()` 调用点，逐一确认写入值格式已改。再用 `search_files` 搜索字段名，确认没有遗漏的写入路径。

**归一化覆盖范围**：所有从实体读取该字段并返回给前端/快照的出口都要归一化——包括 `getReviewDetail`、`getLinkedIssues`、`getRemediationIssues`、`refreshRemediationStatus`、`syncRemediationStatus` 返回值、`publishResolution` 快照生成。漏掉任何一个出口，该出口仍会显示旧格式值。

**★设计规则（用户明确要求）**：所有需要展示工作项状态的地方，都以**原始状态名称**展示（如"已完成"、"进行中"），不要用抽象/归一化值（如 `done`、`open`）。后端判断状态类型用关键词匹配（`isIssueStatusDone`），但存入和展示的值始终是原始状态名。

### ⚠️ 硬编码初始值 `'open'` 也不是真实状态名

v1.23.6 发现：除了 `'done'` 替换问题，还有 **4 处硬编码 `issue_status: 'open'`** 作为关联/创建工作项时的初始值。`'open'` 不是 ONES 的真实状态名（真实状态名如"未开始"），导致用户看到 `open` 而非真实状态。

**根因**：前端关联工作项时不知道工作项的真实状态，随手填了 `'open'` 作为占位值。后端 `createIssue` 也有同样的硬编码。

**修复模式**：
1. 所有硬编码初始值改为 `''`（空字符串），表示"状态未知，待同步"
2. 关联/创建成功后**立即调用同步函数**拉取真实状态名
3. `normalizeIssueStatus` 兼容旧数据：`'open'` → `''`

```typescript
// ❌ 硬编码初始值
issue_status: 'open',

// ✅ 空值 + 关联后立即同步
issue_status: '',
// ... linkIssue 成功后:
syncRemediationFromBrowser().then(() => onRefresh()).catch(() => onRefresh())
```

**同步时机覆盖（缺一不可）**：
- ★**评审单加载时自动同步**（v1.23.7）→ `useEffect(() => {...}, [rv.review_uuid])`，用户进入评审单后不点 tab 也能看到真实状态
- 关联/创建整改项后 → 立即同步
- 进入工作项 tab 时 → 自动同步（useEffect）
- 发布决议前 → 同步（确保快照记录真实状态）
- 手动刷新按钮 → 同步

**审计方法**：搜索 `issue_status` 在前端和后端的所有引用，找出任何硬编码的非空字符串值。ONES 状态名是平台配置的（如"未开始"/"进行中"/"已完成"），不应在代码中硬编码。

### ⚠️ 同步只靠 tab 点击触发 → 用户不点 tab 时状态永远是空值（v1.23.7）

v1.23.6 消除了硬编码 `'open'`，关联时写入空字符串。但 `syncRemediationFromBrowser()` 只在用户**点击"工作项"tab** 时触发。用户进入评审单后直接看决议区域，没有点 tab，同步从未执行——`getReviewDetail` 返回的 `issue_status` 还是空字符串。

**HAR 证据**：整个会话中没有任何 `/remediation/sync` 请求，也没有 `findTasks ... status { uuid name category }` 的 GraphQL 查询。

**修复模式**：在 `ReviewDetail` 组件初始化时加 `useEffect` 自动同步（两个前端模块都要加）：

```typescript
useEffect(() => {
  const remediationIssues = (data.remediation_issues || data.linked_issues || [])
    .filter((iss: any) => iss.link_type === 'remediation')
  if (remediationIssues.length > 0) {
    syncRemediationFromBrowser().then((synced) => { if (synced) onRefresh() }).catch(() => {})
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
}, [rv.review_uuid])
```

**规则**：同步逻辑不能依赖用户主动点击某个 UI 元素。用户不会按你设想的路径操作——他们进入页面后直接看决议区域就发布了。

## 状态机实现模式 — 扩展现有实体而非新建实体表

当业务需要比简单 `status` 字段更细粒度的状态流转时，**始终优先扩展现有实体**（新增 `review_state`/`round_no`/`round_state`/`state_history_json` 字段），不要新建实体表。

**关键技术**：`buildStateTransition()` 返回字段对象，不单独 `set()`——合并到已有的 `review.set()` 调用中，避免超出 handler ≤2 set() 限制。详见 `references/state-machine-pattern.md`。

## ⚠️⚠️ 实体数据 vs JSON 快照 — 始终优先查实体（source of truth）

ONES 插件常在主实体（如 `dcp_review`）中存 JSON 快照字段（如 `reviewers_json`）作为冗余缓存，同时在子实体（如 `dcp_review_reviewer`）中存结构化数据。**读取时必须优先查子实体**，快照仅作兜底。

**❌ 致命错误 — 快照有数据就不查实体**：
```typescript
// ❌ 如果快照存在就不查实体，但快照可能过时
const snapReviewers = jsonArr(rv.reviewers_json || '[]')
const reviewers = snapReviewers.length > 0
  ? snapReviewers  // ← 用了过时的快照！
  : await qAll(rvReviewer, v => v.review_uuid === rid)
```

**✅ 正确做法 — 始终查实体，实体为空时兜底读快照**：
```typescript
// ✅ 实体是 source of truth，快照只是兜底
const entityReviewers = await qAll(rvReviewer, v => v.review_uuid === rid)
const snapReviewers = jsonArr(rv.reviewers_json || '[]')
const reviewers = entityReviewers.length > 0 ? entityReviewers : snapReviewers
```

**根因链**（v1.18.1 实战修复）：
```
submitOpinion 更新 rvReviewer 实体（成功）+ review.set 更新 reviewers_json 快照（失败被 try/catch 吞掉）
→ getReviewDetail 优先读快照（过时数据，submitted_at=0）
→ 决议人看到其他评审人"未提交" → resolutionReady=false → 决议表单不出现
→ 评审详情页评审人意见全显示"未提交"
```

**影响面**：同一个根因导致两个用户可见 bug（评审人意见不可见 + 决议页面不出现），且 DCP 和 TR 评审都受影响。

**规则**：JSON 快照字段（`reviewers_json`、`checklist_json` 等）是**写入时的冗余**，不是**读取时的首选**。读取时始终查实体表。

## ⚠️ API handler 无 try-catch → 不可诊断的 500 ServerError

ONES external API handler 如果没有 try-catch，任何异常（`entity.get()` 返回异常值、`qAll()` 超时、字段访问 undefined 等）都直接变成 `{"code":500,"errcode":"ServerError"}`，前端只看到 500 无法定位原因。

**❌ 危险 — 无 try-catch**：
```typescript
export async function recallReview(req: any): Promise<PluginResponse> {
  const rid = getParam(req, 'review_uuid')
  const rv = await review.get(rid)
  // ... 任何一行抛异常 → 500 ServerError，无错误信息
  return { body: { ok: true } }
}
```

**✅ 正确 — try-catch + 错误详情 + Logger**：
```typescript
export async function recallReview(req: any): Promise<PluginResponse> {
 try {
  const rid = getParam(req, 'review_uuid')
  const rv = await review.get(rid)
  // ... 业务逻辑
  return { body: { ok: true } }
 } catch (e: any) {
   let errDetail = ''
   try {
     if (e instanceof Error) errDetail = e.message
     else if (typeof e === 'string') errDetail = e
     else errDetail = JSON.stringify(e)
   } catch { errDetail = String(e) }
   Logger.error(`[DCP] recallReview error: ${errDetail}`, e?.stack || '')
   return { body: { error: `撤回失败: ${errDetail}` }, statusCode: 500 }
 }
}
```

**关键点**：
- ONES SDK 异常可能不是标准 `Error`（可能是字符串、对象），需要多路径序列化
- `Logger.error` 记录 stack trace，服务端日志可查
- 返回 `body.error` 带具体错误信息，前端可展示给用户

**已确认需要 try-catch 的 handler**（v1.20.6 审计）：`getReviewDetail`（已有）、`recallReview`（v1.20.6 新增）。其他写操作 handler（`startReview`、`publishResolution`、`submitOpinion` 等）建议逐步补充。

## ⚠️ 权限校验只读快照不读实体 → 误判"不是评审人"

`checkChecklist` 等权限校验函数如果只从 `reviewers_json` 快照查找用户，当快照与 `rvReviewer` 实体不同步时会误判。HAR 表现：前端详情页能看到评审人（getReviewDetail 优先读实体），但勾选 checklist 返回 403 "你不是本评审的评审人"。

**修复**：所有权限校验统一用"优先查实体、兜底读快照"模式——与 submitOpinion/getReviewDetail 保持一致：

```typescript
// ❌ 只读快照 → 快照过时导致 403
const snapReviewers = jsonArr((rv as any).reviewers_json || '[]')
const myReviewer = snapReviewers.find(r => r.reviewer_uuid === reviewer_uuid)

// ✅ 优先查实体，兜底读快照
let reviewers = await qAll(rvReviewer, v => v.review_uuid === rid)
if (reviewers.length === 0) {
  reviewers = jsonArr((rv as any).reviewers_json || '[]')
}
const myReviewer = reviewers.find(r => r.reviewer_uuid === reviewer_uuid)
```

**审计方法**：搜索 `reviewers_json` 在代码中的所有引用点，逐一确认是否走了"实体优先"模式。常见遗漏点：`checkChecklist`、`updateReviewBasicInfo` 等非核心路径。

## ⚠️ async Notify() 必须 await — fire-and-forget 通知被运行时丢弃

ONES handler 中调用 `Notify()`（封装在 `sendNotification` 等异步函数中）如果**不加 `await`**，通知是 fire-and-forget。ONES 运行时在 handler 返回后可能清理执行上下文，未完成的异步通知被**静默丢弃**——无报错、无日志、通知就是收不到。

**❌ 危险 — 不 await**：
```typescript
// submitOpinion 中：最后一个评审人提交后应通知决议人
if (_ready && notCfg2.enabled && notCfg2.on_all_submitted) {
  const publisher = updatedSnap.find(r => r.role_name === _pubRole)
  if (publisher?.reviewer_uuid) {
    sendNotification(...)  // ← 没有 await！handler 返回后通知被丢弃
  }
}
return { body: { ok: true } }  // handler 结束，异步上下文可能被清理
```

**✅ 正确 — await 通知**：
```typescript
if (_ready && notCfg2.enabled && notCfg2.on_all_submitted) {
  const publisher = updatedSnap.find(r => r.role_name === _pubRole)
  if (publisher?.reviewer_uuid) {
    await sendNotification(...)  // ← 等待通知完成再返回
  }
}
return { body: { ok: true } }
```

**审计方法**：搜索代码中所有 `sendNotification(` 调用点，逐一确认前面是否有 `await`。已知的遗漏点：`submitOpinion`（全部评审人提交后通知决议人）✅ v1.21.4 修复、`publishResolution`（决议发布后通知发起人）、`confirmRemediation`（整改完成后通知决议人+发起人）。

**规则**：ONES handler 中**所有异步操作**（Notify、OPFetch、entity.set 等）都必须 `await`。不要用 fire-and-forget 模式——运行时行为不可预测。

## ⚠️ review.set 失败不能静默吞掉

`submitOpinion` 等函数在更新主实体时常用 `try { await review.set(...) } catch (e) { /* 静默 */ }` 避免阻塞主流程。但这会导致快照数据过时且无任何告警，下游逻辑全部基于过时数据运行。

**❌ 危险**：
```typescript
try {
  await review.set(rid, { ...rv, reviewers_json: JSON.stringify(updatedSnap), ...stateFields })
} catch (e) { /* 快照更新失败不阻塞主流程 */ }  // ← 静默吞掉！
```

**✅ 至少记录日志**：
```typescript
try {
  await review.set(rid, reviewUpdate)
} catch (e: any) {
  Logger.info(`[DCP] submitOpinion review.set failed: ${e?.message || e}`)
}
```

## 前端表单提交必须有 loading + toast 反馈

评审工作台等前端模块中，表单提交（如提交评审意见、发布决议）必须有：
1. **loading 状态**：按钮 `disabled` + 文案变为"提交中…"
2. **成功提示**：toast 或 inline 消息（"评审意见已提交"，3秒后消失）
3. **错误提示**：已有的 `catch` 分支显示错误消息

**❌ 无反馈**：用户点击后页面无变化，要等 `onRefresh` 完成后才切换视图，中间有空窗期，用户会误以为卡顿并重复点击。

**✅ 正确模式**：
```typescript
const [submitting, setSubmitting] = useState(false)
const [toast, setToast] = useState('')

async function handleSubmit() {
  setSubmitting(true)
  try {
    await api.submitOpinion(rid, formData)
    setToast('评审意见已提交')
    setTimeout(() => setToast(''), 3000)
    onRefresh()
  } catch (e: any) { setError(e.message) }
  finally { setSubmitting(false) }
}
// JSX: <button disabled={submitting}>{submitting ? '提交中…' : '提交'}</button>
```

**HAR 分析方法**：用 Python 解析 HAR 文件快速定位问题：
```python
import json
with open('保存失败.har', 'r') as f:
    har = json.load(f)
for entry in har['log']['entries']:
    req = entry['request']
    resp = entry['response']
    if resp['status'] >= 400:
        body = json.loads(req.get('postData', {}).get('text', '{}'))
        # 检查哪个字段是 null
        for k, v in body.items():
            if isinstance(v, list):
                for item in v:
                    for fk, fv in item.items():
                        if fv is None:
                            print(f"NULL FIELD: {k}[].{fk}")
```

## ⚠️ 实体属性只能新增不能删除（升级规则）

ONES 平台**禁止删除已声明的实体属性**。升级插件时如果 `plugin.yaml` 中移除了某个属性定义，安装报错：

```
EntityAttrDeletedForbidden:entity name:dcp_resolution attr:resolution_result is forbidden to be deleted
```

**规则**：
- ✅ 可以**新增**属性（在 `attributes` 列表末尾追加）
- ❌ 不可以**删除**属性（即使代码不再使用）
- ❌ 不可以**重命名**属性（等价于删除旧 + 新增新，旧属性被删仍报错）

**处理方式**：如果某个属性已废弃，保留它在 plugin.yaml 中即可。代码中不引用它不会有副作用，默认值会自动填充。

### ⚠️⚠️ 新增实体字段升级后可能被运行时静默丢弃 — 优先用已有大字段存 JSON

给已有实体新增属性后（plugin.yaml 添加 + `op packup` 升级），`set()` 写入返回成功，但**读取时新字段值为空/null**。ONES 平台升级后运行时可能未识别新声明的字段，数据被静默丢弃。

**实际案例（v1.21.0→v1.21.1）**：给 `dcp_resolution` 新增 `snapshot_indicators`/`snapshot_checklist`/`snapshot_issues` 三个 text 字段。`publishResolution` 中 `resolution.set()` 写入这三个字段——返回成功。但 `getReviewDetail` 读取决议时，这三个字段全部为空。前端快照详情显示「指标 0 · Checklist 0 · 整改项 0」。

**修复方案 — 放弃新增字段，复用已有大字段存 JSON**：

`dcp_resolution` 已有 `based_on_votes`（text, 65535 字节）。把所有快照数据（评审意见+指标+checklist+整改项）合并为一个 JSON 对象存入 `based_on_votes`，不新增任何实体字段：

```typescript
// ❌ 新增字段被运行时丢弃
await resolution.set(resKey, {
  based_on_votes: JSON.stringify(votesArray),
  snapshot_indicators: JSON.stringify(indicators),  // ← 写入成功但读取为空
  snapshot_checklist: checklistJson,                 // ← 同上
  snapshot_issues: JSON.stringify(issues),           // ← 同上
})

// ✅ 合并到已有字段，结构从数组改为对象
await resolution.set(resKey, {
  based_on_votes: JSON.stringify({
    votes: votesArray,           // 评审人意见
    indicators: indicatorsArray, // 指标快照
    checklist: checklistArray,   // Checklist快照
    issues: issuesArray,         // 整改项快照
  }),
  // 不新增任何字段，全部塞进 based_on_votes
})
```

**前端解析兼容新旧格式**：
```typescript
const raw = JSON.parse(res.based_on_votes)
let votes, indicators, checklist, issues
if (Array.isArray(raw)) {
  // 旧格式：纯数组 = 只有投票数据
  votes = raw; indicators = []; checklist = []; issues = []
} else if (raw && typeof raw === 'object') {
  // 新格式：对象 = { votes, indicators, checklist, issues }
  votes = raw.votes || []; indicators = raw.indicators || []
  checklist = raw.checklist || []; issues = raw.issues || []
}
```

**核心规则**：★需要存储新的快照/扩展数据时，优先复用已有的大 text 字段（如 `based_on_votes` 65535 字节）存 JSON 对象，不要新增实体字段★。新增字段虽然 plugin.yaml 允许、packup 不报错、set() 不报错，但运行时读取可能为空。

### ⚠️ 新增实体字段后 tsc 报类型错误 — 用 `as any` 绕过

给已有实体新增属性后（在 plugin.yaml 中添加），`ones.d.ts` 类型定义不会自动更新——只有 `npx op packup` 时才重新生成。在此之前 `tsc --noEmit` 会报：

```
error TS2345: Object literal may only specify known properties, and 'snapshot_indicators' does not exist in type 'Partial<{...}>'
```

**修复**：在 `entity.set()` 调用处加 `as any` 绕过类型检查。`op packup` 后 `ones.d.ts` 会自动包含新字段。

```typescript
await resolution.set(resKey, {
  review_uuid: rid,
  snapshot_indicators: snapshotIndicators,
} as any)
```

**但注意**：`as any` 只解决编译问题，不解决运行时新字段被丢弃的问题（见上方专节）。如果新字段运行时读不到，改用已有字段存 JSON。

ONES 插件审计日志需要记录操作者，但后端 handler 无法自动获取当前用户身份。**必须由前端在 API 请求 body 中传入 `operator_uuid`**，后端再传递给 `writeAudit()`。

**常见遗漏**：前端调用 API 时只传业务字段（如 `{ template_id, file_name }`），忘记传 `operator_uuid`，导致审计日志中操作者为空。

**正确模式**：

```typescript
// 前端 — 每个会触发审计日志的操作都必须传 operator_uuid
await api.startReview(rid, { operator_uuid: currentUser.uuid })
await api.uploadMaterialFile(rid, { template_id, file_name, file_size, object_key, operator_uuid: currentUser.uuid })
await api.updateReviewers(rid, { reviewers: list, operator_uuid: currentUser.uuid })

// 后端 — 优先取 operator_uuid，兼容旧字段
await writeAudit(rid, b.operator_uuid || b.updated_by || '', '上传材料', template_id, detail)
```

**获取当前用户**：前端通过 `fetch('/project/api/project/users/me')` 获取 `{ uuid, name }`，需在组件 `useEffect` 中提前加载并向下传递。

**已确认需要传 operator_uuid 的操作**：创建评审、删除评审、启动评审、上传材料、删除材料、更新评审人、提交评审意见、关联工作项、创建工作项、发布决议、添加补充/纠偏说明。

## 使用 base_config 实体作为序列计数器

ONES KV 存储没有自增 ID，需要全局唯一编号时可用 `dcp_base_config`（或任意 KV 实体）存储序列计数器：

```typescript
// 生成唯一编号: {项目标识}{YYYYMMDD}{两位序号}  如 LIXM2026061701
const projectIdentifier = b.project_identifier || ''
const d = new Date()
const dateStr = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`
const seqKey = `review_seq_${projectIdentifier}_${dateStr}`
const seqRow = await baseCfg.get(seqKey)
let seq = 1
if (seqRow && seqRow.value) { seq = parseInt(String(seqRow.value), 10) + 1 }
await baseCfg.set(seqKey, { key: seqKey, value: String(seq) })
const reviewNumber = `${projectIdentifier}${dateStr}${String(seq).padStart(2, '0')}`
```

**特性**：
- 序号按「项目标识 + 日期」分组，每天从 01 重新开始
- **删除评审单不会回退计数器**——已分配的编号永久占用，保证全局唯一
- Key 必须纯 ASCII 且**只允许小写字母**（正则 `/^[_a-z0-9]{1,64}$/`），不含中文
- ★项目标识含大写字母时（如 `LIXM`），seqKey 必须转小写：`review_seq_${identifier.toLowerCase()}_${dateStr}`，否则 `set()` 抛异常走兜底路径
- 计数器存储在 `dcp_base_config` 实体中，无需新建实体

## 构建缓存陷阱

`npx op packup` 可能复用上次编译的 dist 缓存。如果修改后端源码后 hash 不变（`md5sum` 对比新旧 .opk 相同），说明构建用了缓存：

```bash
# ✅ 清理缓存后重新打包
cd /root/dcp-review-v2
rm -rf backend/dist web/dist
echo "no-modify" | npx op packup

# ✅ 验证 hash 确实变了
md5sum DCP评审中心-{old,new}.opk
```

## ⚠️ packup 后台构建假卡死

`npx op packup` 在 **background=true** 模式下经常假卡死——进程不退出（需手动 kill），但 `.opk` 文件实际已生成完毕。表现为 `process(action='wait')` 超时 180s 仍 running，而 `ls *.opk` 显示文件时间戳已更新。

**用户明确要求**：不要依赖后台通知模式，要主动规避，不要每次都需要用户提醒。

**✅ 正确做法 — 前台模式 + 超时检查文件**：

```bash
# 前台运行，timeout=600。命令完成时自动返回结果。
# 如果超时（前台 timeout 上限 600s），直接检查 .opk 文件时间戳判断是否已完成。
cd /root/dcp-review-v2 && printf 'no-modify\n' | npx op packup 2>&1
# 设 terminal timeout=600
```

如果前台也超时（>600s），不要假设失败——检查产物：

```bash
ls -lt /root/dcp-review-v2/*.opk | head -3
# 如果最新 .opk 的时间戳是刚才构建期间生成的，构建已完成，kill 残留进程即可。
```

**❌ 错误做法**：
- `background=true` + `notify_on_complete=true` → 通知永远不来，进程假卡死
- 等待用户发消息提醒才去检查 → 用户已多次反馈不耐烦

**判断完成的可靠信号**：`.opk` 文件存在且时间戳在构建开始之后，即视为构建成功。进程残留可 kill。
