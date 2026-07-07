# HAR 文件分析指南（ONES 插件调试）

## 使用场景

用户从 ONES DevTools Network 面板导出 HAR 文件，不通过文字描述 bug。收到 HAR 后自主解析定位根因。

## 解析流程

### 1. 提取关键 API 调用

用 Python 快速过滤相关请求：

```python
import json
with open('xxx.har', 'r') as f:
    har = json.load(f)

entries = har['log']['entries']
for i, entry in enumerate(entries):
    req = entry['request']
    resp = entry['response']
    url = req['url']
    method = req['method']
    status = resp['status']

    # 过滤当前插件的 API（/dcp/）或关键端点
    if 'dcp' in url.lower() or 'users/me' in url.lower() or 'publish' in url.lower():
        print(f'[{i}] {method} {status} {url}')
        if resp.get('content', {}).get('text'):
            body = resp['content']['text']
            try:
                parsed = json.loads(body)
                print(f'    Response: {json.dumps(parsed, ensure_ascii=False)[:500]}')
            except:
                print(f'    Response (raw): {body[:300]}')
```

### 2. 常见诊断模式

| HAR 表现 | 可能根因 |
|---|---|
| 200 但 response body 含 `error` 字段 | handler try-catch 捕获了异常但返回了 200，检查 `error` 值（如 `"URLSearchParams is not defined"`）|
| 200 但 `items: []`, `total: 0` | 数据没写入（事件 handler 问题）或查询条件不匹配（短标识 vs 完整 UUID）|
| POST /publish-resolution → 403 `只有 Chair 角色可以发布决议`，但 reviewers_json 中 Chair UUID 与 /users/me 匹配 | 前端漏传 `publisher_uuid`，后端 `puuid` 为空→`!puuid` 拦截 |
| POST /publish-resolution → 400 `仍有 N 名评审人未提交` | 非 must_vote 角色被计入（v1.7.64 前）或确实有未提交角色 |
| GET /dcp/review/xxx → 200 但 linked_issues 只有 10 条 | getMany limit 被 ONES 硬限为 10，需 cursor 分页 |
| 升级 OPK → EntityAttrDeletedForbidden | plugin.yaml 中移除了旧版本定义的实体属性 |

### ⚠️ 200 响应中的隐藏错误

handler 加了 try-catch 后，异常不再产生 500，而是返回 200 + `error` 字段。只看 status code 会漏诊。**必须解析 response body 中的 `error` 字段**。

```json
// HAR 中看起来正常（200），但实际有错误：
{"data":{"items":[],"total":0,"page":1,"page_size":20,"error":"URLSearchParams is not defined"}}
```

### ⚠️ 空结果的两步诊断

当 API 返回空结果时，需要区分两种根因：
1. **数据没写入** — 事件 handler 没执行或执行失败（查 payload.body 提取、事件类型名）
2. **查询不匹配** — 数据写入了但查询条件对不上（短标识 vs 完整 UUID）

加诊断端点（无过滤返回全部存储数据）可以一步区分：`total: 0` → 没写入；`total > 0` 但 distribution key 不匹配 → UUID 不匹配。详见 `references/external-api-handler-guide.md` 诊断端点模式。

### 3. UUID 交叉验证

从 HAR 中提取关键 UUID 做交叉验证：
- 当前用户 UUID：`GET /project/api/project/users/me` 响应中的 `uuid`
- 评审人 UUID：`GET /dcp/review/xxx` 响应中 `reviewers_json` 里的 `reviewer_uuid`
- 匹配两者判断当前用户角色

### 4. 注意事项

- Chrome 导出的 HAR 会过滤 Cookie 请求头（安全策略），不可据此判断"无 Cookie"
- HAR 文件可能很大，聚焦 /dcp/ 和 /project/api/project/users/me 相关请求
- 403/400 类错误优先检查前端请求 body 是否缺字段
