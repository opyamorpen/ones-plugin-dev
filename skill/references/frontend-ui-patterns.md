# ONES 插件前端常见 UI 模式

## 1. 配置页编辑态开关

配置页默认只读，避免误操作。用户点击「⚙️ 配置」按钮进入编辑态，保存后自动退出。

```tsx
// App 组件
const [editing, setEditing] = useState(false)

// Nav 栏右侧显示配置按钮（仅非编辑态）
{!editing && <button onClick={() => { setEditing(true); setMessage('') }}>⚙️ 配置</button>}

// 所有子组件传递 editing prop
<PhaseTemplates phases={phases} onChange={setPhases} editing={editing} />

// 保存栏仅编辑态显示
{editing && (
  <div style={S.saveBar}>
    <button onClick={handleSave}>💾 保存</button>
    <button onClick={() => { setEditing(false); loadConfig() }}>取消</button>
  </div>
)}

// handleSave 成功后退出编辑态
else { setMessage('✅ 配置已保存'); setEditing(false) }
```

子组件更新签名并禁用所有输入：
```tsx
const PhaseTemplates: React.FC<{ ... editing: boolean }> = ({ ..., editing }) => (
  <input ... disabled={!editing} />
  {editing && <button>+ 添加</button>}
  {editing && <button>✕</button>}
)
```

## 2. 多选下拉组件 (PhaseSelector)

带 click-outside-to-close 的分阶段多选组件：

```tsx
const PhaseSelector: React.FC<{
  selected: string[]
  onChange: (v: string[]) => void
  disabled?: boolean
}> = ({ selected, onChange, disabled }) => {
  const [open, setOpen] = useState(false)
  const ref = React.useRef<HTMLDivElement>(null)

  // 点击外部关闭
  useEffect(() => {
    if (!open || disabled) return
    function handleClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [open, disabled])

  return (
    <div ref={ref} style={{ position: 'relative', minWidth: 120 }}>
      <div onClick={() => { if (!disabled) setOpen(!open) }}
           style={{ cursor: disabled ? 'default' : 'pointer', background: disabled ? '#f5f5f5' : '#fff' }}>
        {selected.length > 0 ? selected.join(', ') : '选择阶段'}
      </div>
      {open && !disabled && (
        <div style={{ position: 'absolute', zIndex: 100, ... }}>
          {DCP_NODES.map(n => (
            <label key={n}><input type="checkbox" checked={selected.includes(n)}
              onChange={() => toggle(n)} />{n}</label>
          ))}
        </div>
      )}
    </div>
  )
}
```

## 3. 获取当前用户 UUID

在 ONES 插件前端获取当前登录用户：

```tsx
const [currentUser, setCurrentUser] = useState<{ uuid: string; name: string }>({ uuid: '', name: '' })

useEffect(() => {
  fetch('/project/api/project/users/me', { credentials: 'include' })
    .then(r => r.ok ? r.json() : null)
    .then(me => { if (me) setCurrentUser({ uuid: me.uuid || '', name: me.name || '' }) })
    .catch(() => {})
}, [])
```

用于：
- 匹配 reviewer UUID 判断当前用户角色（`isChair`）
- 权限前置校验（隐藏非 Chair 不可见的按钮）
- 前端提交时附带 `publisher_uuid` / `publisher_name`

## 4. 条件必填校验

```tsx
async function submitOpinion() {
  if (!opinionForm.reviewer_uuid || !opinionForm.role_name || !opinionForm.conclusion) {
    setOpinionMsg('请完善评审信息'); return
  }
  // 结论非「通过」时意见必填
  if (opinionForm.conclusion !== 'pass' && !opinionForm.opinion_summary.trim()) {
    setOpinionMsg('结论为「有条件通过」或「不通过」时，必须填写评审意见'); return
  }
  // submit...
}
```

## 5. 未投票 vs 不通过的区分

决议快照中 `based_on_votes` 包含 `submitted_at` 字段。显示时需区分：

```tsx
// 快照投票表
{v.conclusion === 'pass' ? '✅ 通过'
  : v.conclusion === 'conditional_pass' ? '⚠️ 有条件通过'
  : v.submitted_at > 0 ? '❌ 不通过'
  : '— 未投票'}

// Chair 发布表单评审意见预览
{r.conclusion === 'pass' ? '✅ 通过'
  : r.conclusion === 'conditional_pass' ? '⚠️ 有条件通过'
  : r.submitted_at > 0 ? '❌ 不通过'
  : '— 未投票'}
```

## 6. Emoji 图标使用偏好

用户要求**去除装饰性 emoji 图标**，但**保留状态/结论类图标**。

**去除的装饰性图标**（纯美观）：`📋 🔬 📢 📄 📝 👥 🔗 📐 🗑 🔄 👤 📅 📎 ✏️ 💾 📊 ✍️ ⚙️ 📁 ⚖️ 🔒 ℹ️`
- 示例：`📋 评审资料` → `评审资料`，`📄 生成决议` → `生成决议`

**保留的状态图标**（传达语义，用户确认保留）：
- 结论标签：`✅ 通过` `⚠️ 有条件通过` `❌ 不通过` `🔧 返工` `❌ 驳回`
- Checklist 状态：`☐` `✅` `❌`
- 风险等级：`🔴 红` `🟡 黄` `🟢 绿`

用户曾中途纠正"状态类型的图标先不要动，只清除修饰类型的图标"——区分装饰性 vs 语义性图标是关键。
