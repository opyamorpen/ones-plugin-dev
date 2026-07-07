/**
 * ones:wiki:editor:embed render 模块 — 内嵌编辑器 overlay
 * 
 * 使用场景：ONES toolbar scene 切换不可靠时的最终方案。
 * 编辑器作为 absolute 定位的 overlay 直接渲染在 render 模块 iframe 内，
 * 完全绕过 ONES 的 toolbar 系统。
 * 
 * 验证环境: ONES v6.100.22, WaveDrom 时序图插件 v1.0.24
 * 
 * 特点:
 * - JSX 语法（render 模块可以用 JSX，只有 toolbar 子模块需要 React.createElement）
 * - 内联样式（ONES iframe 中 CSS class 可能丢失）
 * - ErrorBoundary 包裹
 * - stopPropagation 防止 overlay 内点击意外关闭
 * - doc?.editable 检测页面编辑态（只在编辑态显示编辑按钮）
 * - 自定义 focus 重试（ONES iframe 可能吞掉 autoFocus）
 * 
 * 【关键：点击编辑的实现】
 * 渲染内容由 innerHTML / 第三方库注入 DOM 时，注入的 SVG/子节点会截获点击，
 * React onClick 不可靠。v1.0.13-14 验证了 pointer-events:none 和透明覆盖层
 * 在 ONES sandbox 中都不可靠。
 * 
 * ✅ 方案：可见「✏️ 编辑」<button>，不依赖任何点击穿透/冒泡机制。
 * 
 * plugin.yaml 中删除 toolbar 子模块，只保留 render scene:
 *   modules:
 *     - id: your-module
 *       title: 展示
 *       scene: render
 *       entry: modules/.../index.html
 *
 * #ones-mf-root 需要 min-height:
 *   #ones-mf-root { min-height: 520px; height: 100%; }
 */

import React, { useEffect, useRef, useState, useCallback } from 'react'
import ReactDOM from 'react-dom'
import { lifecycle, OPProvider } from '@ones-op/bridge'
import { useDocumentInfo } from '@ones-op/store'

// ==================== ErrorBoundary ====================
class EB extends React.Component<{ children: React.ReactNode }, { error: Error | null }> {
  constructor(p: any) { super(p); this.state = { error: null } }
  static getDerivedStateFromError(e: Error) { return { error: e } }
  render() {
    if (this.state.error) {
      return (
        <div style={{ padding: 20, color: '#ff4d4f', background: '#fff2f0', border: '1px solid #ffccc7', borderRadius: 4 }}>
          <strong>⚠ 渲染错误</strong>
          <pre style={{ fontSize: 12, whiteSpace: 'pre-wrap', margin: '8px 0 0' }}>
            {this.state.error.message}
          </pre>
        </div>
      )
    }
    return this.props.children
  }
}

// ==================== helpers ====================
function getUserData(document: any): any {
  if (!document) return null              // ← null guard: saveData 后 doc 可能短暂为 null
  if (document.data != null) return document.data
  if (document.wizDocument?.data?.customData != null) return document.wizDocument.data.customData
  if (document.savedData != null) return document.savedData
  return null
}

type S = Record<string, React.CSSProperties>

// ==================== EditOverlay ====================
function EditOverlay({ doc, initContent, onClose }: {
  doc: any; initContent: string; onClose: () => void
}) {
  const [content, setContent] = useState(initContent)
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const taRef = useRef<HTMLTextAreaElement>(null)

  // ONES iframe sandbox may ignore autoFocus — aggressive retry
  useEffect(() => {
    const delays = [0, 50, 150, 400, 800]
    const timers: number[] = []
    delays.forEach(d => {
      timers.push(window.setTimeout(() => { taRef.current?.focus() }, d))
    })
    return () => timers.forEach(window.clearTimeout)
  }, [])

  const save = useCallback(async () => {
    setSaving(true); setMsg(null)
    try {
      doc.saveData(content)
      setMsg('✅ 已保存')
      setTimeout(onClose, 400)
    } catch (e: any) { setMsg('❌ ' + e.message) }
    finally { setSaving(false) }
  }, [content, doc, onClose])

  const stopClick = useCallback((e: React.MouseEvent) => { e.stopPropagation() }, [])

  const ss: S = {
    overlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 100, background: '#fff', display: 'flex', flexDirection: 'column' as any },
    hdr: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 14px', borderBottom: '1px solid #f0f0f0', flexShrink: 0 },
    title: { fontSize: 14, fontWeight: 600, color: '#262626' },
    btns: { display: 'flex', gap: 8, alignItems: 'center' },
    btnPrimary: { padding: '4px 14px', borderRadius: 6, fontSize: 12, cursor: 'pointer', border: 'none', background: '#1677ff', color: '#fff' },
    btnDefault: { padding: '4px 14px', borderRadius: 6, fontSize: 12, cursor: 'pointer', border: '1px solid #d9d9d9', background: '#fff', color: '#595959' },
    btnDisabled: { opacity: 0.4, cursor: 'not-allowed' },
    body: { flex: 1, padding: 16, minHeight: 0 },
    textarea: { width: '100%', height: '100%', border: '1px solid #d9d9d9', borderRadius: 6, padding: '8px 10px', fontFamily: 'Menlo,monospace', fontSize: 12, resize: 'none' as any, outline: 'none', boxSizing: 'border-box' as any },
    msg: { fontSize: 12, color: '#52c41a' },
  }

  return (
    <div style={ss.overlay} onClick={stopClick}>
      <div style={ss.hdr}>
        <span style={ss.title}>编辑</span>
        <div style={ss.btns}>
          {msg ? <span style={ss.msg}>{msg}</span> : null}
          <button onClick={onClose} disabled={saving} type="button" style={{ ...ss.btnDefault, ...(saving ? ss.btnDisabled : {}) }}>取消</button>
          <button onClick={save} disabled={saving} type="button" style={{ ...ss.btnPrimary, ...(saving ? ss.btnDisabled : {}) }}>{saving ? '保存中...' : '保存'}</button>
        </div>
      </div>
      <div style={ss.body}>
        <textarea ref={taRef} autoFocus value={content} onChange={(e: any) => setContent(e.target.value)} style={ss.textarea} spellCheck={false} />
      </div>
    </div>
  )
}

// ==================== App ====================
function App() {
  const doc = useDocumentInfo<any, boolean>()

  // ⚠️ pageEditing 必须在 null guard 之前声明！
  // doc 可能短暂为 null（saveData 后 ONES 状态切换），
  // doc?.editable 在 null 上安全返回 undefined → ?? false → false
  const pageEditing = doc?.editable ?? false
  console.log('[Plugin v1] App 渲染, editable:', doc?.editable, '→ pageEditing:', pageEditing)

  if (!doc) return <div style={{ textAlign: 'center', padding: 24, color: '#bfbfbf', fontSize: 13 }}>加载中…</div>

  const [editing, setEditing] = useState(false)
  const [editKey, setEditKey] = useState(0)
  const hasAutoOpened = useRef(false)

  const savedData = getUserData(doc)
  const hasData = savedData != null

  // 首次插入自动弹出编辑（仅页面编辑态）
  useEffect(() => {
    if (pageEditing && doc?.isTriggerByUser && !hasAutoOpened.current && !hasData) {
      hasAutoOpened.current = true
      setEditing(true)
      setEditKey(k => k + 1)
    }
  }, [doc?.isTriggerByUser, hasData, pageEditing])

  // 页面退出编辑态时关闭编辑器
  useEffect(() => {
    if (!pageEditing && editing) {
      setEditing(false)
    }
  }, [pageEditing, editing])

  const openEdit = useCallback(() => {
    if (!pageEditing) return
    setEditing(true)
    setEditKey(k => k + 1)
  }, [pageEditing])

  const closeEdit = useCallback(() => {
    setEditing(false)
  }, [])

  const raw = getUserData(doc)
  const initText = raw ? (typeof raw === 'string' ? raw : JSON.stringify(raw)) : ''

  const st: S = {
    wrapper: { position: 'relative', minHeight: 520, boxSizing: 'border-box' as any },
    editBtnRow: { display: 'flex', justifyContent: 'flex-end', padding: '0 0 8px 0' },
    editBtn: { display: 'inline-flex', alignItems: 'center', gap: 4, padding: '4px 12px', borderRadius: 6,
      fontSize: 12, cursor: 'pointer', border: '1px solid #d9d9d9', background: '#fff', color: '#1677ff' },
    empty: { textAlign: 'center' as any, padding: '32px 16px', color: '#8c8c8c', background: '#fafafa',
      border: '1px dashed #d9d9d9', borderRadius: 4 },
  }

  // ---- 无数据占位 ----
  if (!hasData && !editing) {
    return (
      <div onClick={openEdit} style={{ ...st.empty, cursor: pageEditing ? 'pointer' : 'default' }}>
        <div style={{ fontSize: 32, marginBottom: 8 }}>〰️</div>
        <div style={{ fontSize: 14, fontWeight: 500, color: '#595959', marginBottom: 4 }}>我的插件</div>
        <div style={{ fontSize: 12, color: '#bfbfbf' }}>
          {pageEditing ? '点击输入内容' : '进入编辑模式以编辑'}
        </div>
      </div>
    )
  }

  // ---- 渲染 + 编辑 overlay ----
  return (
    <div style={st.wrapper}>
      {/* 编辑按钮 — 仅页面编辑态可见 */}
      {!editing && pageEditing && (
        <div style={st.editBtnRow}>
          <button type="button" onClick={openEdit} style={st.editBtn}>✏️ 编辑</button>
        </div>
      )}

      {/* 内容渲染区 — 替换为你的实际渲染内容 */}
      <div>{savedData ? JSON.stringify(savedData) : ''}</div>

      {/* 编辑 overlay */}
      {editing && <EditOverlay key={editKey} doc={doc} initContent={initText} onClose={closeEdit} />}
    </div>
  )
}

// ==================== mount ====================
try {
  ReactDOM.render(<OPProvider><EB><App /></EB></OPProvider>, document.getElementById('ones-mf-root'))
} catch (e) { console.error('[Plugin v1] mount error:', e) }

lifecycle.onDestroy(() => {
  const el = document.getElementById('ones-mf-root')
  if (el) ReactDOM.unmountComponentAtNode(el)
})
