# 配置页可搜索下拉选择器

## 场景

插件配置页需要让用户从系统工作项类型中选择，而不是手动输入类型名称。

## 实现

在 `dcp-config-page`（settings module）中，用团队级 GraphQL 加载工作项类型列表，配合输入框 + 下拉过滤实现可搜索选择。

### GraphQL 查询

```typescript
const tu = getTeamUUID()
fetch(`/project/api/project/team/${tu}/items/graphql?t=issueTypes`, {
  method: 'POST', credentials: 'include',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ 
    query: '{ issueTypes(orderBy: { namePinyin: ASC }) { uuid name } }', 
    variables: {} 
  }),
})
```

- 不需要 Open API token，用浏览器 cookie 认证
- 返回 `{ data: { issueTypes: [{ uuid, name }, ...] } }`
- `namePinyin: ASC` 按拼音排序

### 组件模式

```tsx
const [issueTypes, setIssueTypes] = useState<{uuid:string; name:string}[]>([])
const [open, setOpen] = useState(false)
const ref = useRef<HTMLDivElement>(null)

// 加载类型列表
useEffect(() => {
  // ... GraphQL fetch → setIssueTypes
}, [])

// 点击外部关闭
useEffect(() => {
  if (!open) return
  function handleClick(e: MouseEvent) {
    if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
  }
  document.addEventListener('mousedown', handleClick)
  return () => document.removeEventListener('mousedown', handleClick)
}, [open])

// 输入关键字过滤
const kw = value.toLowerCase()
const filtered = kw ? issueTypes.filter(t => t.name.toLowerCase().includes(kw)) : issueTypes

// 渲染：input + dropdown
<div ref={ref} style={{ position: 'relative' }}>
  <input value={value} onChange={e => { onChange(e.target.value); setOpen(true) }}
    onFocus={() => setOpen(true)} placeholder="输入关键字搜索" />
  {open && (
    <div style={{ position: 'absolute', top: 34, left: 0, right: 0, 
      background: '#fff', border: '1px solid #d9d9d9', maxHeight: 220, 
      overflow: 'auto', zIndex: 100 }}>
      {filtered.map(t => (
        <div key={t.uuid} onClick={() => { onChange(t.name); setOpen(false) }}>
          {t.name}
        </div>
      ))}
    </div>
  )}
</div>
```

### 存储值用名称不是 UUID

配置存储的是类型**名称**（如"任务"），不是 UUID。原因：
- 名称在创建工作项时用于显示和预填
- UUID 是项目级作用域 UUID，不同项目可能不同
- 向后兼容已有数据

### 与 ability config 的区别

- **ability config**（plugin.yaml `config:`）：`fieldType` 仅支持 `Input/TextArea/Switch`，无法做下拉
- **settings module**（自定义配置页）：完全自定义 React 组件，可以做任意交互

需要在配置页做下拉选择时，用 settings module 而非 ability config。

## 配置页全局 vs 按类型设置

某些配置是全局的（不区分 DCP/TR），在配置页应隐藏 DCP/TR 切换按钮：

```tsx
// 这些 tab 不显示 DCP/TR 切换
const GLOBAL_TABS = ['ipdflow', 'notify', 'recall', 'remediation']
{!GLOBAL_TABS.includes(nav) && (
  <div> {/* DCP/TR toggle buttons */} </div>
)}
```
