# ones:workspace:new — 我的工作台插槽模式

## 概述

`ones:workspace:new` 插槽在 ONES 侧边栏「我的工作台」中创建新页签。适合放置评审工作台、待办清单等面向当前登录用户的独立模块。

文档：https://developer.ones.cn/zh-CN/docs/abilities/slot/navigation/my-work/

## plugin.yaml 配置

```yaml
modules:
  - id: dcp-reviewer-workspace
    moduleType: ones:workspace:new
    title: DCP评审工作台
    description: 评审人工作台：查看待评审单、填写评审意见、关联工作项
    entry: modules/dcp-reviewer-workspace/index.html  # HTML 入口，非 .tsx
```

**关键约束**：
- 一个插件最多 10 个 `ones:workspace:new` 模块
- 系统全局最多 100 个
- entry 必须是 `.html` 文件（不是 `.tsx`），HTML 中通过 `<script src="./index.tsx"></script>` 引用 React 入口
- 需要 ONES v3.6.0+

## HTML 入口模板

```html
<!DOCTYPE html>
<html lang="zh-Hans">
<head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/></head>
<body><div id="ones-mf-root"></div><script src="./index.tsx"></script></body>
</html>
```

ONES 构建系统会自动将 `<script src="./index.tsx">` 替换为编译后的 JS bundle 路径。

## React 入口模式

与 `ones:project:component:new` 不同，workspace 模块运行在独立 iframe 中，不是嵌入在 ONES 页面 DOM 内：

- **无法通过 `window.parent` 获取项目上下文** — workspace 模块的父窗口是 ONES SPA shell
- **无法通过 URL hash 提取 team/project UUID** — URL 是 workspace 路由
- **需要通过 API 获取数据** — 调用 `/project/api/project/users/me` 获取当前用户，调用团队级 API 获取评审列表

```tsx
// 入口 — 自挂载模式（与所有 ONES 1.0 模块一致）
ReactDOM.render(<App />, document.getElementById('ones-mf-root'))
```

## 数据加载模式

Workspace 模块没有项目上下文，需要通过团队级 API 加载数据：

```typescript
// 1. 获取当前用户
const me = await fetch('/project/api/project/users/me', { credentials: 'include' }).then(r => r.json())

// 2. 获取团队级数据（使用团队 API 路径）
const data = await callApi(`/project/api/project/team/${teamUUID}/dcp/reviews/team`)

// 3. 筛选当前用户相关的数据
const myReviews = data.reviews.filter(r => r.status === 'reviewing')
```

## 自动填充评审信息

在「我的工作台」上下文中，评审人身份已知（通过 `/users/me`），应自动填充：

- **评审人 UUID**：`me.uuid` — 只读展示
- **评审角色**：从 `data.reviewers` 中匹配 `me.uuid` → 只读展示
- 用户只需选择结论 + 风险等级 + 填写意见摘要

## 新建工作项的 URL 构建

Workspace 模块没有项目上下文，需要从评审单的 `project_uuid` 构建 URL。**⚠️ 关键陷阱：`rv.project_uuid` 可能存储的是短标识符（如 `LIXM`）而非真实 UUID（如 `RXbUNSu86bTEQQtA`）**。ONES 创建工单 API 需要真实 UUID。

**❌ 错误方式**：从 `window.parent.location.hash` 提取项目 UUID — workspace 页面 URL 中通常没有 `/project/` 路径。

**✅ 正确方式**：调用 ONES exchange API 解析标识符为 UUID：

```typescript
async function resolveAndOpenCreateIssue() {
  try {
    const exchRes = await fetch(
      `/project/api/ones-project/team/${teamUUID}/projects/exchange/${rv.project_uuid}`,
      { credentials: 'include' }
    )
    let realUUID = rv.project_uuid
    if (exchRes.ok) {
      const exch = await exchRes.json()
      realUUID = exch.project_uuid || rv.project_uuid
    }
    window.parent.location.href =
      `${window.parent.location.origin}/project/#/team/${teamUUID}/project/${realUUID}/issue/create`
  } catch {
    // 兜底：直接用存储值（可能失败但至少跳转了）
    window.parent.location.href =
      `${window.parent.location.origin}/project/#/team/${teamUUID}/project/${rv.project_uuid}/issue/create`
  }
}
```

## 待办 / 已办双 Tab 模式

「我的工作台」中应区分当前用户的待办（未提交评审意见）和已办（已提交）：

### 后端：新增专用 API

不能仅靠前端筛选 — 团队评审列表 API 不返回每个评审人的提交状态。需要新增后端 API：

```typescript
// GET /dcp/reviews/my?reviewer_uuid=xxx
export async function listMyReviews(req: any): Promise<PluginResponse> {
  const reviewerUuid = req.query?.reviewer_uuid || ''
  if (!reviewerUuid) return { body: { error: '缺少 reviewer_uuid' }, statusCode: 400 }

  const allRvs = await qAll(review)
  const results: any[] = []
  for (const r of allRvs) {
    if (r.status !== 'reviewing' && r.status !== 'completed') continue
    const rvrs = await qAll(rvReviewer, (v: any) => v.review_uuid === r.review_uuid)
    const my = rvrs.find((v: any) => v.reviewer_uuid === reviewerUuid)
    if (!my) continue
    results.push({
      ...r,
      reviewer_total: rvrs.length,
      reviewer_done: rvrs.filter(v => v.submitted_at > 0).length,
      my_role: my.role_name,
      my_submitted: !!(my.submitted_at > 0),
      my_conclusion: my.conclusion || '',
    })
  }
  results.sort((a, b) => (b.created_at || 0) - (a.created_at || 0))
  return {
    body: {
      reviews: results,
      pending: results.filter(r => !r.my_submitted),
      done: results.filter(r => r.my_submitted),
    }
  }
}
```

### plugin.yaml 路由注册

```yaml
apis:
  - type: external
    methods: [GET]
    url: /team/:teamUUID/dcp/reviews/my
    function: listMyReviews
```

### 前端：双 Tab UI

```tsx
const [pendingReviews, setPendingReviews] = useState<any[]>([])
const [doneReviews, setDoneReviews] = useState<any[]>([])
const [myTab, setMyTab] = useState<'pending' | 'done'>('pending')

// 加载
const data = await callApi(`/dcp/reviews/my?reviewer_uuid=${encodeURIComponent(meUuid)}`)
setPendingReviews(data.pending || [])
setDoneReviews(data.done || [])

// Tab 切换
<TabButton active={myTab === 'pending'} onClick={() => setMyTab('pending')}>
  📋 待办 ({pendingReviews.length})
</TabButton>
<TabButton active={myTab === 'done'} onClick={() => setMyTab('done')}>
  ✅ 已办 ({doneReviews.length})
</TabButton>

// 已办列表额外显示"我的结论"列
{myTab === 'done' && <th>我的结论</th>}
// 待办按钮显示"进入评审"，已办显示"查看"
```

## 已提交状态检测

进入评审详情后，如果当前用户已提交过意见（`myReviewer.submitted_at > 0`），应显示只读摘要而非可编辑表单：

- 卡片背景变绿色（`#f6ffed`），左边框变绿
- 标题显示「✅ 评审意见（已提交）」
- 结论、风险等级、意见摘要以只读字段展示
- 显示提交时间
- 不显示「提交」按钮

## API 请求必须携带 `Ones-Plugin-Id` 头

Workspace 模块的 `fetch` 调用需要通过 ONES API 网关路由到正确的插件实例。缺少该请求头时网关无法确定目标插件：

```typescript
headers: { 'Content-Type': 'application/json', 'Ones-Plugin-Id': '709xehle' }
```

## 内容去重导致升级失败（仅改前端 → event_status 34）

**症状**：升级 OPK 后版本号未变化，`list_status` 显示 `event_status: 34`。

**根因**：两个版本之间后端 bundle hash 完全一致（没有 backend 代码变更），ONES 判定内容无实质差异，拒绝升级。

**修复**：每次升级必须确保 backend 也有变化。最简单的方式：更新 `Enable()` 函数中的日志字符串版本号：

```typescript
export async function Enable() {
  Logger.info('[DCP v1.6.3] Enable — reviewer workspace with pending/done tabs')
  // ...
}
```
