# HAR 驱动的 ONES 插件调试工作流

## ⚠️ 前置规则：只在用户提供了 HAR 时才分析 HAR

**用户修正（v1.11.27 会话）**：「你一直在说har，最近几轮对话我没有给你补充har文件。你别搞错了」

HAR 文件由用户在 ONES UI 操作后从 DevTools 导出并发送。**当前会话中没有收到新的 HAR 文件时，不要声称「从 HAR 中看到」「检查 HAR」「HAR 确认」等**——这是对不存在数据的虚假引用。没有 HAR 时，从以下来源诊断：
- 用户粘贴的浏览器 Console 错误日志（如 `ReferenceError: xxx is not defined`）
- 代码静态分析（grep/read 源码找引用链）
- 之前会话中已分析的 HAR 结论（可作为背景知识，但需注明是历史数据）

只有用户在**当前会话**中明确提供了 HAR 文件（通过飞书消息附件或文件路径）时，才执行下方的 HAR 解析步骤。

## 背景

用户测试 ONES 插件时通常会：在 ONES UI 中操作 → 从 Chrome DevTools 导出 HAR 文件 → 发送给开发者分析。HAR 文件包含完整的请求/响应数据，是排查 ONES 插件问题的最佳方式。

## HAR 解析步骤

### 1. 加载 HAR 文件
```python
import json
with open("failure.har", "r") as f:
    har = json.load(f)
entries = har["log"]["entries"]
```

**⚠️ HAR 压缩响应陷阱**：Chrome 导出的 HAR 文件中，`Content-Encoding: gzip` 的响应 body 会被标记为 `compression` 而非 `text`——原始文本不可读。

```python
# 检测压缩响应
content = entry["response"]["content"]
if "compression" in content and "text" not in content:
    print(f"WARNING: Response compressed ({content['compression']} bytes), body not readable")
    # 只能看到 content.size，无法读取具体数据
```

**应对**：遇到压缩响应无法读取时，加诊断端点（debug endpoint）获取结构化数据，而非依赖 HAR body 解析。

### 2. 筛选相关条目
按以下优先级筛选：
- `response.status >= 400` 的错误请求
- URL 中包含目标 `app_id`、`plugin`、或业务关键词（如 `dcp`）的请求

### 3. 提取关键信息
对每个相关条目：
- **URL 路径**：是 `/api/plugin/{app_id}/...` 还是 `/project/api/project/team/{team}/...`？这决定了模块类型（settings vs 其他）
- **`response.status`**：500 = 后端函数未找到/执行错误；404 = 路由未注册/app_id 不匹配；302 = 鉴权失败
- **`call_func`**（500 响应 body 中）：ONES 平台实际尝试调用的后端函数名
- **`Ones-Plugin-Id` header**：前端使用的 app_id
- **`Ones-Check-Id` / `Ones-Check-Point` headers**：鉴权上下文（team 级别）

### 4. 对比后端 exports
```bash
grep "exports\." backend/dist/index.js | tail -20
```
确保 ONES 实际调用的函数名（`call_func`）在 exports 列表中。

### 5. 对比前端 APP_ID 与 OPK 内置 app_id
```bash
gunzip -c PluginName.opk | tar xvf -
grep "app_id" config/plugin.yaml          # OPK 内置的 app_id
grep "APP_ID" extracted/web/dist/*.js     # 前端硬编码的 APP_ID
```

## 典型案例：DCP 评审中心 v1.0.0 → v1.0.2

### 问题演进

| 版本 | HAR 中主要错误 | 根因 |
|------|---------------|------|
| 旧插件（MVUtevnf） | `GET /dcp/reviews` → 500, `call_func: getDcpReviews` | 后端缺少 `getDcpReviews`/`getDcpConfig` 函数 |
| v1.0.1（修复后） | `GET .../plugin/709xehle/api/dcp/config` → **404** | APP_ID 不匹配：前端用 `709xehle`，OPK 内置 `dev_709xehle` |
| v1.0.2（最终） | 无错误 | 修复 APP_ID 为 `dev_709xehle` |

### 关键诊断信号

**500 + call_func 不匹配**：`call_func` 函数名在后端 exports 中不存在。
→ **修复**：添加函数别名。

**404 + app_id 前缀不一致**：前端 `Ones-Plugin-Id` header（如 `709xehle`）与插件加载 URL 中的 app_id（如 `dev_709xehle`）不匹配。
→ **修复**：前端 `APP_ID` 加 `dev_` 前缀。

**错误消失 + 新错误出现**（如 500→404）：插件升级成功但出现新的不匹配问题。对比两次 HAR 中 URL 路径格式和 app_id 的变化。

### "200 OK 但数据不显示" 模式（v1.7.48 实战）

当 POST 返回 200 OK 但前端刷新后数据仍为旧值时，不是网络问题——是**写入与读取走不同数据源**：

**诊断步骤：**

```python
import json
with open('xxx.har') as f:
    har = json.load(f)

# 1. 找到所有写操作（POST opinion）和读操作（GET review detail）
for entry in har['log']['entries']:
    url = entry['request']['url']
    if 'opinion' in url:
        # 写入请求
        req = json.loads(entry['request']['postData']['text'])
        print(f"WRITE: {req} → {entry['response']['status']}")
    elif '/review/' in url and 'my' not in url and entry['request']['method'] == 'GET':
        # 读取响应
        resp = json.loads(entry['response']['content']['text'])
        rvrs = json.loads(resp['data']['review']['reviewers_json'])
        for r in rvrs:
            print(f"  READ: {r['role_name']} conclusion={r['conclusion']!r} submitted_at={r['submitted_at']}")
```

**典型信号：**
- POST 返回 `{"data":{"ok":true}}` (200) — 写入成功
- GET 中 `reviewers_json` 全部 `conclusion: ""`, `submitted_at: 0` — 读到的仍是旧数据
- 多次 POST 同一个 reviewer 都返回 200（无 409 冲突） — 快照未更新导致重复提交检测失效

**根因**：使用了 snapshot 双写模式（`entity-storage-limits.md`），但 mutation 端点只写了子实体，未同步更新父实体的 JSON 快照字段。

## OPK 内容检查命令

```bash
# 提取 OPK
cd /tmp && rm -rf opk_check && mkdir opk_check && cd opk_check
gunzip -c /path/to/file.opk | tar xvf -

# 检查 plugin.yaml
cat config/plugin.yaml | grep -E "app_id|version|function:"

# 检查后端 exports
tail -30 backend/dist/index.js | grep "exports\\."

# 检查前端 APP_ID
grep -r "dev_.*ehle\\|APP_ID\\|Ones-Plugin-Id" web/dist/*.js 2>/dev/null | head
```

## "缺失调用"诊断模式

当接口返回的数据不正确（如 `project_name` 始终为 project key），不仅要看**有哪些请求**，还要检查**缺少哪些请求**。

### 典型案例：resolveProjectMeta 未被调用

**症状**：`reviews/team` 返回 `project_name: "LIXM"`（与 `project_uuid` 相同），前端显示项目标识而非项目名称。

**HAR 分析**：搜索所有请求，确认以下 API **完全未出现**：
- `projects/exchange/{key}` — 无调用
- `items/graphql?t=dcp_project_meta` — 无调用
- `stamps/data?t=project` — 无调用

**诊断结论**：`resolveProjectMeta()` 根本没被调用 → `projectMetaMap` 为空 → 兜底返回 `projectKey` 作为 `project_name`。

**根因**：handler 入口处 `getParam(req, 'team_uuid')` 返回空 → `if (tuid && projectKeys.length > 0)` 条件为假 → 整个元数据解析块被跳过。

**通用诊断模式**：
```python
# 列出 HAR 中所有 API 调用（按 URL 模式分类）
urls = set()
for e in entries:
    url = e['request']['url']
    # 提取路径模式
    path = url.split('ones.pro')[-1] if 'ones.pro' in url else url
    urls.add(f"{e['request']['method']} {path}")
for u in sorted(urls):
    print(u)

# 对照预期的 API 调用列表，确认哪些缺失
expected = [
    'GET .../projects/exchange/...',
    'POST .../items/graphql?t=dcp_project_meta',
    'POST .../stamps/data?t=project',
]
for exp in expected:
    found = any(exp.split('?')[0] in u for u in urls)
    print(f"{'✓' if found else '✗ MISSING'} {exp}")
```

### 通用规则

当数据看起来有兜底值但不符合预期时：
1. 列出 HAR 中**所有** API 调用
2. 确认预期的子调用（exchange → graphql → stamps 链）是否**全部出现**
3. 如果缺失，往前追溯：是调用被跳过（条件判断）？还是调用失败了（try/catch 吞错）？
4. 对比前后端代码，确认调用链的触发条件
