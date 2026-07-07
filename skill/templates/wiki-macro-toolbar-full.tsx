/**
 * Wiki 简易宏 toolbar 完整模板（WaveDrom 时序图）
 * 
 * 基于验证过的可靠模式：React.createElement + 内联样式 + ErrorBoundary
 * 不要改成 JSX 或添加 CSS import —— 这些会在 ONES iframe 环境中静默失败。
 * 
 * 使用：复制到 web/src/modules/<parent-id>/<sub-toolbar-id>/index.tsx
 */

import React, { useState, useEffect, useRef, useCallback } from 'react'
import ReactDOM from 'react-dom'
import { lifecycle, OPProvider } from '@ones-op/bridge'
import { useDocumentInfo } from '@ones-op/store'

console.log('[Toolbar] 模块加载')

// ====== ErrorBoundary ======
class EB extends React.Component<{ children: React.ReactNode }, { error: Error | null }> {
  constructor(p: any) { super(p); this.state = { error: null } }
  static getDerivedStateFromError(e: Error) { return { error: e } }
  render() {
    if (this.state.error) {
      return React.createElement('div', { style: { padding: 20, color: '#ff4d4f', background: '#fff2f0', border: '1px solid #ffccc7', borderRadius: 4, margin: 12 } },
        React.createElement('strong', null, '⚠ 渲染错误'),
        React.createElement('pre', { style: { fontSize: 12, whiteSpace: 'pre-wrap', margin: '8px 0 0' } }, this.state.error.message, '\n', this.state.error.stack)
      )
    }
    return this.props.children
  }
}

// ====== 工具函数 ======

let _wdCache: any = null
function loadWD(): Promise<any> {
  if (_wdCache) return Promise.resolve(_wdCache)
  const w = window as any
  if (w.WaveDrom) { _wdCache = w.WaveDrom; return Promise.resolve(_wdCache) }
  return new Promise((resolve, reject) => {
    const s = document.createElement('script'); s.src = 'https://wavedrom.com/skins/default.js'
    s.onload = () => {
      const wd = document.createElement('script'); wd.src = 'https://wavedrom.com/wavedrom.min.js'
      wd.onload = () => { _wdCache = w.WaveDrom; resolve(w.WaveDrom) }
      wd.onerror = () => reject(new Error('wavedrom.js fail'))
      document.head.appendChild(wd)
    }
    s.onerror = () => reject(new Error('skin fail'))
    document.head.appendChild(s)
  })
}

function normSignal(d: any): any {
  if (!d) return null
  if (Array.isArray(d)) return { signal: d }
  if (typeof d === 'object' && d.signal) return d
  return null
}

function checkJson(t: string): { ok: boolean; err?: string; data?: any } {
  if (!t || !t.trim()) return { ok: false, err: '请输入 WaveDrom JSON' }
  try {
    const p = JSON.parse(t)
    const s = normSignal(p)
    if (!s) return { ok: false, err: 'JSON 需包含 signal 数组' }
    return { ok: true, data: s }
  } catch (e: any) { return { ok: false, err: 'JSON 错误: ' + e.message } }
}

function getData(doc: any): any {
  if (doc?.data != null) return doc.data
  if (doc?.wizDocument?.data?.customData != null) return doc.wizDocument.data.customData
  if (doc?.savedData != null) return doc.savedData
  return null
}

// ====== 主组件 ======
function App() {
  const doc = useDocumentInfo<any, boolean>()
  if (!doc) return React.createElement('div', { style: { padding: 24 } }, '初始化中...')

  const raw = getData(doc)
  const initJson = raw ? (typeof raw === 'string' ? raw : JSON.stringify(raw)) : ''

  const [text, setText] = useState(initJson)
  const [previewErr, setPreviewErr] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const previewEl = useRef<HTMLDivElement>(null)

  const v = checkJson(text)

  useEffect(() => {
    if (!v.ok || !previewEl.current) { setPreviewErr(null); return }
    let dead = false
    const el = previewEl.current
    el.innerHTML = ''
    loadWD().then((WD) => {
      if (dead) return
      try { WD.renderWaveForm(0, v.data, el); setPreviewErr(null) }
      catch (e: any) { setPreviewErr('预览: ' + e.message) }
    }).catch((e) => { if (!dead) setPreviewErr('加载: ' + e.message) })
    return () => { dead = true }
  }, [text])

  const close = useCallback(() => {
    try {
      const ts = doc.toolbarState as any
      if (ts && ts.customData) doc.destroy()
      else lifecycle.destroy()
    } catch (e) { /* ok */ }
  }, [doc])

  const save = useCallback(async () => {
    if (!v.ok || !v.data) return
    setSaving(true); setMsg(null)
    try {
      const es: any[] = []
      try {
        const tmp = document.createElement('div')
        const WD = await loadWD()
        WD.renderWaveForm(0, v.data, tmp)
        const svg = tmp.querySelector('svg')
        if (svg) {
          const bb = (svg as any).getBBox?.() || { width: 800, height: 300 }
          const w = Math.max(100, Math.ceil(bb.width) || 800)
          const h = Math.max(50, Math.ceil(bb.height) || 300)
          const svgStr = new XMLSerializer().serializeToString(svg)
          const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' })
          const url = URL.createObjectURL(blob)
          const c = document.createElement('canvas'); c.width = w; c.height = h
          const ctx = c.getContext('2d')
          if (ctx) {
            await new Promise<void>((res) => { const img = new Image(); img.onload = () => { ctx.drawImage(img, 0, 0, w, h); URL.revokeObjectURL(url); res() }; img.onerror = () => { URL.revokeObjectURL(url); res() }; img.src = url })
            const png: Blob = await new Promise((res, rej) => c.toBlob((b) => b ? res(b) : rej(), 'image/png'))
            const upload = doc.uploadResource || (doc as any).wizDocument?.uploadResource
            if (upload) { const rid = await upload(new File([png], 'w.png', { type: 'image/png' })); es.push({ type: 'image', data: rid }) }
          }
        }
      } catch (e) { /* export image optional */ }
      doc.saveData(JSON.stringify(v.data), { exportSpec: es })
      setMsg('✅ 已保存')
      setTimeout(close, 600)
    } catch (e: any) { setMsg('❌ ' + (e.message || e)) }
    finally { setSaving(false) }
  }, [v, doc, close])

  // 全部用 React.createElement + 内联样式
  return React.createElement('div', { style: { padding: '0', fontFamily: 'system-ui,sans-serif', display: 'flex', flexDirection: 'column', minHeight: 400 } },
    React.createElement('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 14px', borderBottom: '1px solid #f0f0f0', flexShrink: 0 } },
      React.createElement('span', { style: { fontSize: 14, fontWeight: 600 } }, 'WaveDrom 时序图 — 编辑'),
      React.createElement('div', { style: { display: 'flex', gap: 8, alignItems: 'center' } },
        msg ? React.createElement('span', { style: { fontSize: 12, color: '#52c41a' } }, msg) : null,
        React.createElement('button', { onClick: close, disabled: saving, type: 'button', style: { padding: '4px 14px', borderRadius: 5, fontSize: 13, cursor: saving ? 'not-allowed' : 'pointer', border: '1px solid #d9d9d9', background: '#fff', opacity: saving ? 0.4 : 1 } }, '取消'),
        React.createElement('button', { onClick: save, disabled: saving || !v.ok || !text.trim(), type: 'button', style: { padding: '4px 14px', borderRadius: 5, fontSize: 13, cursor: (saving || !v.ok || !text.trim()) ? 'not-allowed' : 'pointer', border: 'none', background: '#1677ff', color: '#fff', opacity: (saving || !v.ok || !text.trim()) ? 0.4 : 1 } }, saving ? '保存中...' : '保存')
      )
    ),
    React.createElement('div', { style: { display: 'flex', flex: 1, minHeight: 300 } },
      React.createElement('div', { style: { flex: 1, display: 'flex', flexDirection: 'column', padding: '10px 8px 10px 14px', minWidth: 0 } },
        React.createElement('div', { style: { fontSize: 12, fontWeight: 500, color: '#8c8c8c', marginBottom: 6 } }, 'WaveDrom JSON'),
        React.createElement('textarea', {
          value: text, onChange: (e: any) => setText(e.target.value),
          placeholder: '{"signal":[{"name":"clk","wave":"p......"}]}',
          spellCheck: false,
          style: { flex: 1, width: '100%', minHeight: 200, border: '1px solid #d9d9d9', borderRadius: 6, padding: '8px 10px', fontFamily: 'Menlo,monospace', fontSize: 12, lineHeight: 1.6, resize: 'vertical', outline: 'none', background: '#fafafa' }
        })
      ),
      React.createElement('div', { style: { flex: 1, display: 'flex', flexDirection: 'column', padding: '10px 14px 10px 8px', minWidth: 0, borderLeft: '1px solid #f0f0f0' } },
        React.createElement('div', { style: { fontSize: 12, fontWeight: 500, color: '#8c8c8c', marginBottom: 6 } }, '实时预览'),
        React.createElement('div', { style: { flex: 1, border: '1px solid #f0f0f0', borderRadius: 6, padding: 10, overflow: 'auto', background: '#fafafa' } },
          !text.trim() ? React.createElement('div', { style: { textAlign: 'center', color: '#bfbfbf', fontSize: 13, padding: '30px 0' } }, '输入 JSON 后自动预览') : null,
          previewErr ? React.createElement('div', { style: { color: '#ff4d4f', fontSize: 12, padding: '6px 8px', background: '#fff2f0', borderRadius: 4, marginBottom: 8 } }, '⚠ ', previewErr) : null,
          React.createElement('div', { ref: previewEl, style: { overflowX: 'auto' } })
        )
      )
    )
  )
}

try {
  ReactDOM.render(
    React.createElement(OPProvider, null, React.createElement(EB, null, React.createElement(App))),
    document.getElementById('ones-mf-root'),
  )
} catch (e) { console.error('[Toolbar] render error:', e) }

lifecycle.onDestroy(() => {
  const el = document.getElementById('ones-mf-root')
  if (el) ReactDOM.unmountComponentAtNode(el)
})
