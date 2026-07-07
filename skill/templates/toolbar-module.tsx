import React, { useState, useCallback } from 'react'
import ReactDOM from 'react-dom'
import { lifecycle, OPProvider } from '@ones-op/bridge'
import { useDocumentInfo } from '@ones-op/store'
import './index.css'

function App() {
  const document = useDocumentInfo<any, boolean>()

  // 从 savedData 回填初始值
  const initialData = document.savedData || ''
  const [data, setData] = useState(typeof initialData === 'string' ? initialData : JSON.stringify(initialData, null, 2))
  const [saving, setSaving] = useState(false)

  // 关闭编辑界面
  const handleClose = useCallback(() => {
    if (document.toolbarState?.customData) {
      document.destroy()   // 首次插入时关闭 = 删除宏块
    } else {
      document.goToState({ builtIn: true, value: 'init' })  // 返回渲染界面
    }
  }, [document])

  // 保存数据
  const handleSave = useCallback(async () => {
    setSaving(true)
    try {
      document.saveData(data, {
        // exportSpec 可选：用于 PDF/Word 导出
        // exportSpec: [{ type: 'text', text: data }]
      })
      setTimeout(() => handleClose(), 500)
    } catch (e) {
      console.error('保存失败', e)
    } finally {
      setSaving(false)
    }
  }, [data, document, handleClose])

  return (
    <div className="macro-toolbar">
      <div className="macro-toolbar-header">
        <span className="macro-toolbar-title">编辑</span>
        <div className="macro-toolbar-actions">
          <button onClick={handleClose} disabled={saving}>取消</button>
          <button onClick={handleSave} disabled={saving}>
            {saving ? '保存中...' : '保存'}
          </button>
        </div>
      </div>
      <div className="macro-toolbar-body">
        {/* TODO: 编辑控件 */}
        <textarea value={data} onChange={e => setData(e.target.value)} />
      </div>
    </div>
  )
}

ReactDOM.render(
  <OPProvider><App /></OPProvider>,
  document.getElementById('ones-mf-root'),
)

lifecycle.onDestroy(() => {
  ReactDOM.unmountComponentAtNode(document.getElementById('ones-mf-root')!)
})
