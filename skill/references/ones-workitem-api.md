# ONES 工作项内部 API 字段映射

## tasks/add3 字段 UUID 映射表

插件通过前端 `fetch` 或后端 `OPFetch` 调用 `tasks/add3` 创建工作项时，`field_values` 数组中的 `field_uuid` 必须使用正确的 ONES 内部字段 UUID。**错误映射会导致工作项创建成功但后续 ONES 原生操作（编辑、流转状态）报 500。**

| field_uuid | 含义 | 说明 |
|---|---|---|
| `field001` | 标题 | 工作项名称 |
| `field004` | 负责人 | **ONES 原生负责人字段**。HAR 确认 ONES 编辑界面用 `field004` 查询和更新负责人 |
| `field006` | 项目 | project_uuid |
| `field007` | 工作项类型 | issue_type_uuid（全局 UUID） |
| `field008` | ❓ | **不是负责人字段**。插件曾误用 `field008` 为负责人，导致 ONES 原生编辑/流转 500 |

### ⚠️⚠️ field008 ≠ 负责人 — 导致工作项不可编辑/不可流转

**Bug 模式**：插件 `handleCreateIssue` 中用 `field008` 设置负责人：

```typescript
// ❌ 错误 — field008 不是负责人字段
field_values: [
  { field_uuid: 'field001', value: title },
  { field_uuid: 'field006', value: project_uuid },
  { field_uuid: 'field007', value: typeUuid },
  { field_uuid: 'field008', value: assignee_uuid },  // ← 错误！
]
```

工作项创建成功（`tasks/add3` 返回 200），但后续在 ONES 原生界面操作时报 500：

```
POST /tasks/update3  → 500  （修改负责人 field004）
POST /task/{uuid}/new_transit  → 500  （流转状态到"已完成"）
```

**根因链**：
```
插件用 field008 创建工作项 → field004（真正的负责人字段）未被赋值
→ 工作项记录状态不完整（缺必填字段 field004）
→ ONES 原生编辑界面尝试更新 field004 → 内部校验失败 → 500
→ ONES 原生流转状态触发内部校验 → 同上 500
```

**其他团队可能没问题**：如果整改项工作项类型配置不同（没有 field004 必填约束），或用的标准类型（任务/缺陷），不会触发此 bug。

**修复**：

```typescript
// ✅ 正确 — field004 是负责人字段
field_values: [
  { field_uuid: 'field001', value: title },
  { field_uuid: 'field006', value: project_uuid },
  { field_uuid: 'field007', value: typeUuid },
  { field_uuid: 'field004', value: assignee_uuid },  // ← 正确！
]
```

**同步修改后端 `createIssue`**：后端 `tasks/add3` 的 `add3Body` 中同样用 `field004`。

### 验证方法 — 从 HAR 确认正确字段

当不确定某个字段的 UUID 时，在 ONES 原生界面操作该字段，抓 HAR 看 ONES 自己用哪个 `field_uuid`：

1. 在 ONES 原生工作项界面修改负责人
2. 抓 HAR，找 `POST /tasks/update3` 请求
3. 查看请求体 `field_values[].field_uuid` — 这就是 ONES 使用的正确字段 UUID

```python
# HAR 分析脚本
import json
for entry in har['log']['entries']:
    if 'tasks/update3' in entry['request']['url']:
        body = json.loads(entry['request']['postData']['text'])
        for fv in body['tasks'][0]['field_values']:
            print(f"  field_uuid={fv['field_uuid']}  value={fv['value']}")
```

### ONES 原生编辑工作项的 API

- **查询字段选项**：`POST /issue_form/field_options` — 查询某字段的可用值（如负责人候选列表），请求体含 `field_uuid`、`issue_uuid`、`issue_type_uuid`
- **更新工作项**：`POST /tasks/update3` — 更新字段值，请求体 `{ tasks: [{ uuid, field_values: [{ field_uuid, value }] }] }`
- **流转状态**：`POST /task/{uuid}/new_transit` — 流转工作项状态，请求体 `{ transition_uuid }`
- **查询可用流转**：`GET /issue/{uuid}/v2/transitions` — 获取从当前状态可流转的目标状态列表

### tasks/add3 完整请求格式

```typescript
const taskUuid = Array.from({length: 16}, () =>
  '0123456789abcdefghijklmnopqrstuvwxyz'[Math.floor(Math.random() * 36)]
).join('')  // 必须 16 位字母数字

const response = await fetch(`/project/api/project/team/${teamUUID}/tasks/add3`, {
  method: 'POST',
  credentials: 'include',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    tasks: [{
      uuid: taskUuid,
      project_uuid: projectID,
      issue_type_uuid: typeUuid || undefined,
      field_values: [
        { field_uuid: 'field001', value: title },
        { field_uuid: 'field006', value: projectID },
        { field_uuid: 'field007', value: typeUuid },
        { field_uuid: 'field004', value: assignee_uuid },
      ],
    }],
  }),
})
```

**注意**：
- `taskUuid` 必须恰好 16 位字母数字（见 opk-build-pitfalls.md "Task UUID Format"）
- `issue_type_uuid` 用全局 work item type UUID，不是 scope UUID
- 前端 `fetch` 直调（带 `credentials: 'include'`），不走后端 `OPFetch`（后端 OPFetch 对 `tasks/add3` 返回 404，见 opk-build-pitfalls.md "OPFetch Limitations"）
