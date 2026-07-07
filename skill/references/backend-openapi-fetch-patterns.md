# 后端 OpenAPI 调用模式 — FetchAsAdmin / OAuth / ONESQL

## 适用场景

插件后端需要调用 ONES OpenAPI（如 ONESQL 查询、工作项 API 等）时，正确配置 OAuth 和使用 `FetchAsAdmin`。

## 1. oauth 配置必须在 plugin.yaml 顶层

❌ **错误**（缩进在 `service` 下）：

```yaml
service:
  app_id: xxx
  name: xxx
  oauth:           # ← 平台不识别！
    type:
      - admin
    scope:
      - read:project:issue
```

✅ **正确**（顶层配置）：

```yaml
service:
  app_id: xxx
  name: xxx
  scope: 1

oauth:
  type:
    - admin
  scope:
    - read:project:issue
```

**症状**：`oauth` 在 `service` 下时，`FetchAsAdmin` 报 `OauthType.NotSupport` — 平台没有识别插件支持 admin OAuth。

## 2. FetchAsAdmin 路径必须包含完整 OpenAPI 前缀

`@ones-op/fetch` 的 `FetchAsAdmin` 底层 `baseUrlFetch` 逻辑：

```js
const baseUrl = global.onesEnv.openapiServiceAddress;  // 如 "https://demo688.ones.pro/openapi/v2"
const baseUrlFromConfig = config.baseURL || "";        // 用户传的 baseURL
config.baseURL = new URL(baseUrl).origin + baseUrlFromConfig;
// → "https://demo688.ones.pro" + ""  =  "https://demo688.ones.pro"
```

`baseURL` 只取 **origin**（域名），不含 `/openapi/v2` 路径前缀。因此传相对路径时必须包含完整 OpenAPI 前缀。

❌ **错误**（404 page not found）：

```ts
const res = await FetchAsAdmin('/onesql/query', { ... })
// 实际请求: https://demo688.ones.pro/onesql/query → 404
```

✅ **正确**：

```ts
const res = await FetchAsAdmin('/openapi/v3alpha/onesql/query', { ... })
// 实际请求: https://demo688.ones.pro/openapi/v3alpha/onesql/query → 200
```

### 常见 OpenAPI 路径前缀

| 接口 | 路径 |
|---|---|
| ONESQL 查询 | `/openapi/v3alpha/onesql/query` |
| 工作项 | `/openapi/v2/project/issue/...` |
| 项目 | `/openapi/v2/project/project/...` |

**验证方法**：用组织凭据直接 curl 确认路径可用：

```bash
curl -X POST 'https://demo688.ones.pro/openapi/v3alpha/onesql/query?teamID=7xrUyuCf' \
  -H 'Authorization: Bearer CN-xxx' \
  -H 'Content-Type: application/json' \
  -d '{"query":"select uid(uuid) from issue limit 0, 3"}'
```

## 3. 统一 ONESQL 执行函数封装

```ts
import { FetchAsAdmin } from '@ones-op/fetch'

async function executeOnesql(
  teamUUID: string,
  query: string,
  variables: unknown[] = [],
): Promise<any[]> {
  const res = (await FetchAsAdmin('/openapi/v3alpha/onesql/query', {
    method: 'POST',
    params: { teamID: teamUUID },
    data: { query, variables },
  })) as any

  // ONESQL 返回格式: { result: "SUCCESS", data: { data: [{ type: "item", item: {...} }] } }
  const rawRows = res?.data?.data || res?.data || []
  if (Array.isArray(rawRows) && rawRows.length > 0 && rawRows[0]?.type === 'item') {
    return rawRows.filter((r: any) => r.type === 'item').map((r: any) => r.item || {})
  }
  return Array.isArray(rawRows) ? rawRows : []
}
```

## 4. ONESQL LIMIT 语法

ONESQL 使用 `LIMIT offset, size`（不是 `LIMIT size`，也不是 `LIMIT size OFFSET offset`）。

```ts
// ✅ 正确
const onesql = `SELECT count(*) as count FROM issue LIMIT 0, 100`
const onesql = `SELECT * FROM issue LIMIT ${offset}, ${pageSize}`

// ❌ 错误 — 标准 SQL 写法在 ONESQL 中不支持
const onesql = `SELECT * FROM issue LIMIT ${pageSize} OFFSET ${offset}`
```

## 5. ONESQL 错误不要吞掉

```ts
// ❌ 错误 — 返回空数据掩盖真实问题
catch (e) {
  return { rows: [], total: 0 }
}

// ✅ 正确 — 返回详细错误便于定位
catch (e: any) {
  Logger.error('[BI] ONESQL error:', e?.response?.data || e?.message || e)
  return {
    body: {
      error: 'ONESQL 查询失败',
      message: e?.message || String(e),
      detail: e?.response?.data || null,
    },
    statusCode: 500,
  }
}
```

错误分类：
- `404 page not found` → 路径缺少 `/openapi/v3alpha` 前缀
- `OauthType.NotSupport` → `oauth` 配置位置错误（在 `service` 下）
- `401 Unauthorized` → token 无效
- `403 Forbidden` → scope 不足

## 6. Scope 验证

**⚠️ 并非所有文档中的 scope 都被环境支持。** demo688 环境实测：

| Scope | 支持情况 |
|---|---|
| `read:project:issue` | ✅ 支持 |
| `read:project:project` | ✅ 支持 |
| `read:onesql:query` | ❌ 不支持（上传 OPK 时报 `Unsupported oauth.scope`） |

**验证方法**：上传 OPK 时如果 scope 不支持，平台直接返回 400：

```json
{
  "code": 400,
  "errcode": "error.Platform..OAuth 信息无效。 <InvalidParameter> Unsupported oauth.scope: read:onesql:query"
}
```

如果 ONESQL scope 不被支持，靠 `admin` type 的隐含权限调用 ONESQL（实测可行）。

## 7. 修改 oauth scope 后必须重新授权

修改 `oauth.type` 或 `oauth.scope` 后：
1. 重新打包 `npx op packup --bump no-modify`
2. 上传并升级插件
3. 如果升级后 OAuth 仍不生效，卸载后重新安装

旧 token 不会自动拥有新增 scope。

## 8. 调试版本演进记录（BI 仪表盘）

| 版本 | 问题 | 根因 | 修复 |
|---|---|---|---|
| v0.4.0 | `OauthType.NotSupport` | `oauth` 在 `service` 下 | 移到顶层 |
| v0.4.1 | `404 page not found` | `FetchAsAdmin('/onesql/query')` 缺前缀 | 改为 `/openapi/v3alpha/onesql/query` |
| v0.4.2 | ONESQL 查询通路打通 | — | 路径 + scope 修正 |

## 9. Pre-commit Hook（eslint）

ONES 插件项目 husky pre-commit hook 常见 lint 报错：

- **空 catch 块**：`catch {}` → `catch { /* ignore */ }`
- **prefer-optional-chain**：`a && a.b` → `a?.b`
- **react-hooks/exhaustive-deps**：`useEffect` 依赖数组缺失 → 加 `// eslint-disable-next-line react-hooks/exhaustive-deps`
