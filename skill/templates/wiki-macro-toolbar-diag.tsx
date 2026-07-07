/**
 * Wiki 简易宏 toolbar 诊断模板
 * 
 * 用途：当 toolbar "点击编辑没反应"时，替换 toolbar/index.tsx 为这个文件，
 * 打包升级后看浏览器 F12 控制台和 UI 上的诊断输出。
 * 
 * 特点：React.createElement + 内联样式，不依赖 JSX/CSS import/外部库。
 * 这个版本能正常工作 → 问题在 JSX 编译或 CSS 加载。
 */

import React, { useCallback } from 'react'
import ReactDOM from 'react-dom'
import { lifecycle, OPProvider } from '@ones-op/bridge'
import { useDocumentInfo } from '@ones-op/store'

console.log('[DIAG] toolbar 模块加载')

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

function App() {
  console.log('[DIAG] App 渲染')
  const doc = useDocumentInfo<any, boolean>()
  console.log('[DIAG] doc:', doc ? 'object' : 'null')

  if (!doc) {
    return React.createElement('div', { style: { padding: 24 } },
      React.createElement('h3', null, '诊断: useDocumentInfo 返回 null')
    )
  }

  console.log('[DIAG] doc keys:', Object.keys(doc))
  console.log('[DIAG] doc.data:', doc.data)
  console.log('[DIAG] doc.toolbarState:', doc.toolbarState)
  console.log('[DIAG] doc.saveData:', typeof doc.saveData)
  console.log('[DIAG] doc.destroy:', typeof doc.destroy)
  console.log('[DIAG] doc.isTriggerByUser:', doc.isTriggerByUser)

  const close = useCallback(() => {
    try {
      const ts = doc.toolbarState as any
      if (ts && ts.customData) doc.destroy()
      else lifecycle.destroy()
    } catch (e) { /* ignore */ }
  }, [doc])

  return React.createElement('div', { style: { padding: 24, fontFamily: 'system-ui,sans-serif' } },
    React.createElement('h3', { style: { margin: '0 0 12px' } }, 'WaveDrom Toolbar 诊断'),
    React.createElement('table', { style: { fontSize: 12, borderCollapse: 'collapse' } },
      React.createElement('tbody', null,
        ['data', 'saveData', 'destroy', 'goToState', 'uploadResource', 'isTriggerByUser', 'toolbarState'].map(k =>
          React.createElement('tr', { key: k },
            React.createElement('td', { style: { padding: 4, fontWeight: 600 } }, k + ':'),
            React.createElement('td', { style: { padding: 4, wordBreak: 'break-all' } },
              k === 'toolbarState' ? JSON.stringify((doc as any)[k]) :
              k === 'data' ? ((doc as any)[k] != null ? JSON.stringify((doc as any)[k]).slice(0, 200) : '(空)') :
              String(typeof (doc as any)[k] === 'function' ? '✅ 函数' : (doc as any)[k] ?? '(undefined)')
            )
          )
        )
      )
    ),
    React.createElement('button', {
      onClick: close, type: 'button',
      style: { marginTop: 16, padding: '6px 20px', fontSize: 14, cursor: 'pointer' }
    }, '关闭')
  )
}

try {
  ReactDOM.render(
    React.createElement(OPProvider, null, React.createElement(EB, null, React.createElement(App))),
    document.getElementById('ones-mf-root'),
  )
} catch (e) { console.error('[DIAG] render error:', e) }

lifecycle.onDestroy(() => {
  const el = document.getElementById('ones-mf-root')
  if (el) ReactDOM.unmountComponentAtNode(el)
})
