import React, { useState, useRef } from 'react'

/**
 * 搜索型下拉选择器 — 用于长列表（如工作项类型）
 * 
 * 交互：
 * - 关闭态：显示已选类型名 + ▼ 箭头，点击展开
 * - 展开态：文本输入框，输入关键词实时过滤（200ms 防抖）
 * - 最多显示 30 条匹配项
 * - 点击选中后立即关闭
 * 
 * 关键：用 onMouseDown 选而非 onClick（onBlur 先于 onClick 触发）
 * 
 * 类型模型（v1.7.22+）：
 * - scope_uuid: IssueTypeScope.uuid（项目内类型作用域，用于 tasks/add3）
 * - issue_type_uuid: 全局工作项类型 UUID（用于关联记录）
 * - name: 显示名称
 */
const SearchableTypePicker: React.FC<{
  types: { scope_uuid: string; issue_type_uuid: string; name: string }[]
  value: string
  onChange: (scope_uuid: string, issue_type_uuid: string) => void
  placeholder?: string
}> = ({ types, value, onChange, placeholder }) => {
  const [kw, setKw] = useState('')
  const [open, setOpen] = useState(false)
  const timerRef = useRef<any>(null)

  const selected = types.find(t => t.scope_uuid === value)
  const displayName = selected?.name || (value || '— 默认 —')

  const filtered = kw.trim()
    ? types.filter(t => t.name.toLowerCase().includes(kw.trim().toLowerCase())).slice(0, 30)
    : types.slice(0, 30)

  // 关闭态：显示已选名称
  if (selected && !open) {
    return (
      <div style={{ position: 'relative' }}>
        <div style={{
          padding: '6px 10px', borderRadius: 4, border: '1px solid #d9d9d9', fontSize: 13,
          cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center',
          background: '#fff', minWidth: 160,
        }} onClick={() => setOpen(true)}>
          <span>{displayName}</span>
          <span style={{ color: '#999', fontSize: 11 }}>▼</span>
        </div>
      </div>
    )
  }

  // 展开态：搜索框 + 下拉列表
  return (
    <div style={{ position: 'relative' }}>
      <input
        style={{ padding: '6px 10px', borderRadius: 4, border: '1px solid #1677ff', fontSize: 13, width: 180, boxSizing: 'border-box' }}
        value={kw}
        autoFocus
        placeholder={placeholder || displayName}
        onChange={e => {
          setKw(e.target.value)
          if (timerRef.current) clearTimeout(timerRef.current)
          timerRef.current = setTimeout(() => setOpen(true), 200)
        }}
        onFocus={() => { setKw(''); setOpen(true) }}
        onBlur={() => setTimeout(() => setOpen(false), 200)}
      />
      {open && filtered.length > 0 && (
        <div style={{
          position: 'absolute', top: '100%', left: 0, zIndex: 1000, maxHeight: 240,
          overflowY: 'auto', background: '#fff', border: '1px solid #d9d9d9', borderRadius: 4,
          boxShadow: '0 2px 8px rgba(0,0,0,0.1)', minWidth: 200,
        }}>
          {filtered.map(t => (
            <div key={t.scope_uuid}
              onMouseDown={e => { e.preventDefault(); onChange(t.scope_uuid, t.issue_type_uuid); setKw(''); setOpen(false) }}
              style={{
                padding: '6px 10px', cursor: 'pointer', fontSize: 13,
                borderBottom: '1px solid #f0f0f0',
                background: t.scope_uuid === value ? '#e6f4ff' : '#fff',
              }}>
              {t.name}
            </div>
          ))}
        </div>
      )}
      {open && filtered.length === 0 && (
        <div style={{
          position: 'absolute', top: '100%', left: 0, zIndex: 1000,
          background: '#fff', border: '1px solid #d9d9d9', borderRadius: 4,
          padding: '8px 12px', fontSize: 12, color: '#999', minWidth: 160,
        }}>无匹配结果</div>
      )}
    </div>
  )
}
