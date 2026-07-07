import React, { useEffect, useRef } from 'react'
import ReactDOM from 'react-dom'
import { lifecycle, OPProvider } from '@ones-op/bridge'
import { useDocumentInfo } from '@ones-op/store'
import './index.css'

const TOOLBAR_MODULE_ID = '<toolbar-id>'   // 替换为实际 toolbar 子模块 ID

function App() {
  const document = useDocumentInfo<any, boolean>()
  const savedData = document.savedData
  const hasOpenedEditor = useRef(false)

  // 首次插入自动弹出编辑界面
  useEffect(() => {
    if (document.isTriggerByUser && !hasOpenedEditor.current) {
      hasOpenedEditor.current = true
      document.goToState({
        builtIn: false,
        value: { id: TOOLBAR_MODULE_ID, title: '编辑' },
        customData: true,
      })
    }
  }, [document.isTriggerByUser])

  if (!savedData) {
    return (
      <div className="macro-render-empty">
        <div className="macro-render-text"><!-- 宏名称 --></div>
        <div className="macro-render-hint">点击编辑图标配置内容</div>
      </div>
    )
  }

  // TODO: 根据 savedData 渲染内容
  return <div className="macro-render">{/* 渲染内容 */}</div>
}

ReactDOM.render(
  <OPProvider><App /></OPProvider>,
  document.getElementById('ones-mf-root'),
)

lifecycle.onDestroy(() => {
  ReactDOM.unmountComponentAtNode(document.getElementById('ones-mf-root')!)
})
