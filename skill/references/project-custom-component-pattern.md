# ProjectCustomComponent — 不侵入所有项目的自定义组件模式

## 问题

`moduleType: ones:project` 会在**所有项目**的模块列表中自动出现，插件一旦启用就影响每个项目。用户反馈："直接把项目管理模块其他功能都影响到了"。

## 正确模式：ProjectCustomComponent 能力 + ones:project:component:new 模块

项目管理员在「项目设置 → 添加组件」中**主动添加**后，组件才出现在该项目中。不会影响无关项目。

## plugin.yaml 完整配置

```yaml
modules:
  # 注意：moduleType 是 ones:project:component:new，不是 ones:project
  - id: dcp-review-tab
    moduleType: 'ones:project:component:new'
    title: DCP评审
    description: DCP决策评审面板
    entry: ./modules/dcp-review-tab/index.tsx
  - id: dcp-config-page
    moduleType: ones:workspace   # 配置页仍然是 workspace
    title: DCP模板配置
    description: 配置交付物模板、评审专家等
    entry: ./modules/dcp-config-page/index.tsx

abilities:
  - id: project-custom-component
    name: ProjectCustomComponent
    version: 1.0.0
    abilityType: ProjectCustomComponent
    function:
      copyPluginData: copyPluginDataForDCP    # 后端函数名
    relateModule:
      componentModuleEnter: dcp-review-tab    # ← 指向模块 id，不是 moduleType
    config:
      - key: component_name
        label: 组件名称
        value: DCP评审
        fieldType: Input
        show: true
      - key: component_desc
        label: 组件描述
        value: 半导体IPD流程DCP决策评审
        fieldType: TextArea
        show: true
      - key: is_support_copy
        label: 是否支持数据复制
        value: false          # ← Switch 类型必须用布尔值，不能用字符串 'false'
        fieldType: Switch
        show: false
```


## 关键点

| 字段 | 值 | 说明 |
|------|-----|------|
| `moduleType` | `ones:project:component:new` | **不是** `ones:project` |
| `relateModule.componentModuleEnter` | 模块的 `id` | **不是** moduleType 字符串 |
| `abilityType` | `ProjectCustomComponent` | 大小写敏感 |
| `function.copyPluginData` | 后端导出函数名 | 最少需要实现数据复制的空占位 |

## 后端函数（最小占位）

```typescript
import type { PluginRequest, PluginResponse } from '@ones-op/node-types'
import { Logger } from '@ones-op/node-logger'

export async function copyPluginDataForDCP(req: any): Promise<PluginResponse> {
  const body = req?.body as any
  const { srcProjectUUID, dstProjectUUID } = body || {}
  Logger.info('[DCP] copyPluginData called', { srcProjectUUID, dstProjectUUID })
  return { body: { code: 200, body: { state: 0, message: 'success' } } }
}
```

## side effect

添加 `ProjectCustomComponent` 能力后，ONES 会自动提升 `min_system_version` 到 **3.11.16** 或更高。这是该能力的最低版本要求，不影响功能。

## ability 配置字段详解

`config` 数组必须包含三个字段，每个是对象（不是 key-value 映射）：

| key | fieldType | show | 说明 |
|-----|-----------|------|------|
| `component_name` | Input | true | 组件在项目中的显示名称 |
| `component_desc` | TextArea | true | 组件描述 |
| `is_support_copy` | Switch | false | 是否支持项目间数据复制（通常 false） |

## 构建验证

```bash
npx op packup
```

ONES 会自动检查 `componentModuleEnter` 是否指向有效的模块 id。如果指向 moduleType 或不存在的 id，会报：
```
ability(xxx): configuration 'componentModuleEnter' is binded with a non-existent module
```

## 前端获取项目上下文

**v3.14.0+ 关键变化**：模块 iframe URL（如 `.../modules/my-tab/index.tsx`）**没有 query 参数**。`window.location.search` 为空字符串。必须从父窗口 URL 提取 project UUID。

```tsx
// ✅ 三层 fallback（路径正则最可靠）
useEffect(() => {
  let puid = ''
  // 1. 父窗口 query 参数
  try { puid = new URLSearchParams(window.parent.location.search).get('projectUUID') || '' } catch {}
  // 2. 父窗口路径 /project/{uuid} ← ONES v3.14.0+ 用这个
  if (!puid) {
    try {
      const path = window.parent.location.pathname + window.parent.location.hash
      const m = path.match(/\/project\/([A-Za-z0-9]+)/)
      if (m) puid = m[1]
    } catch {}
  }
  // 3. document.referrer backup
  if (!puid) {
    try {
      const m = document.referrer.match(/[?&]projectUUID=([^&]+)/)
      if (m) puid = m[1]
    } catch {}
  }

  if (puid) loadData(puid)
  else console.warn('[Plugin] 无法获取项目上下文')
}, [])
```

**旧版 ONES**（< v3.14）可能通过 URL query 参数传递。保留 `projectUUID` / `project_uuid` 作为 fallback：

```tsx
// 兼容旧版
const params = new URLSearchParams(window.location.search)
const legayPuid = params.get('projectUUID') || params.get('project_uuid') || ''
```

## 前端页面结构（推荐两段式）

项目自定义组件应设计为两段式：

1. **仪表盘**：列出该项目下的所有相关项（需后端 API 按 `project_uuid` 查询）
2. **详情页**：点击进入具体项的详情，操作完成后可返回仪表盘

用 React state 控制视图切换：

```tsx
const [selectedId, setSelectedId] = useState<string | null>(null)

if (selectedId) {
  return <DetailPanel id={selectedId} onBack={() => setSelectedId(null)} />
}
return <Dashboard projectUuid={projectUuid} onSelect={setSelectedId} />

