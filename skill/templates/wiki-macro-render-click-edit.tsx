/**
 * 简易宏 render 组件 — click-to-edit 模式
 * 
 * 用于 bypass ONES 平台 toolbar 切换 bug（preload:true 二次激活失败）。
 * 用户在 render 视图点击图表即可打开编辑界面。
 * 
 * 使用：复制此文件到 web/src/modules/<parent>/<sub-render>/index.tsx，
 * 将 TOOLBAR_MODULE_ID 替换为实际 toolbar 子模块 ID。
 */

import React, { useEffect, useRef, useState, useCallback } from 'react'
import ReactDOM from 'react-dom'
import { lifecycle, OPProvider } from '@ones-op/bridge'
import { useDocumentInfo } from '@ones-op/store'

// ⚠️ 替换为实际的 toolbar 子模块 ID
const TOOLBAR_MODULE_ID = 'ones-wiki-editor-embed-XXXX-toolbar'

function getUserData(doc: any): any {
  if (doc.data != null) return doc.data
  if (doc.wizDocument?.data?.customData != null) return doc.wizDocument.data.customData
  return null
}

function App() {
  const document = useDocumentInfo<any, boolean>()
  const containerRef = useRef<HTMLDivElement>(null)
  const [showEditHint, setShowEditHint] = useState(false)
  const hasOpenedEditor = useRef(false)

  const savedData = getUserData(document)

  // === click-to-edit：绕过 ONES toolbar 切换 ===
  const openEditor = useCallback(() => {
    if (!document?.goToState) return
    document.goToState({
      builtIn: false,
      value: { id: TOOLBAR_MODULE_ID, title: '编辑' },
      customData: true,
    })
  }, [document])

  // 首次插入自动弹出编辑
  useEffect(() => {
    if (document?.isTriggerByUser && !hasOpenedEditor.current) {
      hasOpenedEditor.current = true
      openEditor()
    }
  }, [document?.isTriggerByUser, openEditor])

  // ⬇️ 替换为实际渲染逻辑（WaveDrom、图表、富文本等）
  if (!savedData) {
    return null // 空状态，ONES 显示 placeholder
  }

  return (
    <div
      onClick={openEditor}
      onMouseEnter={() => setShowEditHint(true)}
      onMouseLeave={() => setShowEditHint(false)}
      style={{ cursor: 'pointer', position: 'relative' }}
      title="点击编辑"
    >
      {showEditHint && (
        <div style={{
          position: 'absolute', top: 4, right: 8, zIndex: 10,
          background: 'rgba(0,0,0,0.6)', color: '#fff', fontSize: 11,
          padding: '2px 8px', borderRadius: 4, pointerEvents: 'none',
        }}>
          ✏️ 点击编辑
        </div>
      )}
      <div ref={containerRef}>
        {/* 这里渲染实际内容 */}
      </div>
    </div>
  )
}

ReactDOM.render(
  <OPProvider><App /></OPProvider>,
  document.getElementById('ones-mf-root'),
)

lifecycle.onDestroy(() => {
  const el = document.getElementById('ones-mf-root')
  if (el) ReactDOM.unmountComponentAtNode(el)
})
