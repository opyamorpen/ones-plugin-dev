# 关联工作项 — 架构模式

## 设计原则

- **创建入口只在评审工作台**：评审人在 `dcp-reviewer-workspace`（独立版或 tab 版 ReviewerWorkspace 组件）中新建工作项。
- **评审详情只读汇总**：`LinkedIssuesPanel` 只展示由各评审人新建的工作项列表，不提供创建/手工关联入口。
- **自动关联**：创建工作项成功后，后端 `createIssue` / 前端 `link-issue` 自动将工作项信息写入 `dcp_linked_issue` 实体。

## 实体字段

| 字段 | 类型 | 用途 |
|------|------|------|
| `review_uuid` | text(64) | 所属评审单 |
| `issue_uuid` | text(64) | ONES 工作项 UUID（用于构建详情 URL） |
| `issue_number` | text(32) | 显示编号（如 PROJ-123） |
| `issue_title` | text(256) | 工作项标题（展示为超链接） |
| `issue_type` | text(32) | 工作项类型名称 |
| `issue_status` | text(32) | 状态 |
| `linked_by` | text(64) | 创建者 UUID |
| `linked_by_name` | text(64) | **v1.7.46+** 创建者姓名（前端传入 `currentUser.name`） |
| `linked_at` | integer | 记录时间戳 |

## 前端入口差异

| 位置 | 组件 | 新建工作项 | 手工关联 | 超链接 |
|------|------|-----------|---------|--------|
| 评审详情 → 关联工作项标签 | `LinkedIssuesPanel` | ❌ | ❌ | ✅ 标题 |
| 评审工作台 tab 版 | `ReviewerWorkspace` (in review-tab) | ✅ 跳转 ONES | ❌ | ✅ 标题 |
| 评审工作台独立版 | `ReviewerWorkspace` (in reviewer-workspace) | ✅ ON API + 跳转 | ❌ | ✅ 标题 |

## 表格列（v1.7.46+）

所有展示工作项的表格统一列：**编号 | 标题(超链接) | 类型 | 状态 | 创建者 | 记录时间**

## 超链接 URL 格式

```ts
const teamUUID = getTeamUUID()
function taskUrl(issueUuid: string) {
  return `${window.parent.location.origin}/project/#/team/${teamUUID}/project/${projectUuid}/task/detail/${issueUuid}`
}
```

`projectUuid` 使用 review 实体中存储的标识符（如 `LIXM`），ONES URL 可直接接受标识符。

## 创建者姓名传递

前端调用 link-issue 时额外传入 `linked_by_name`：

```ts
await callApi(`/dcp/review/${rid}/link-issue`, 'POST', {
  issue_uuid: task.uuid,
  issue_number: task.display_id,
  issue_title: form.title,
  issue_type: task.issue_type_name,
  issue_status: 'open',
  linked_by: currentUser.uuid,
  linked_by_name: currentUser.name,    // ← v1.7.46+
})
```

后端 `createIssue` / `linkIssue` 读取 `b.linked_by_name` 存入实体。
