# ONES 插件 React 前端陷阱

## 受控组件 + 中文输入法 (IME) → 拼音乱码

### 症状

用户在搜索框/输入框中输入中文时，拼音字母被截断、乱码、或输入法被反复打断。英文输入正常。

### 根因

`<input value={keyword}>` 是**受控组件**——React 在每次重新渲染时用 `keyword` state 值覆盖 DOM input 的值。中文输入法（IME）组合输入期间，每次 `onChange` 触发 `setKeyword`，React 用拼音中间状态覆盖 DOM，导致：

1. IME 组合过程被打断
2. 拼音字符被抹掉
3. 最终输入的汉字变成乱码或丢失

**加剧条件**：如果组件有异步操作（如 `doSearch` 返回触发 `setResults`），任何重新渲染都会用旧的 `keyword` 覆盖 DOM 值——即使 `onChange` 没有触发 `setKeyword`。

### 错误修复尝试 1：composition 事件守卫（不够）

```tsx
// ❌ 不够——受控组件的 value 绑定仍然存在
const isComposingRef = useRef(false)

<input
  value={keyword}
  onChange={e => {
    if (!isComposingRef.current) handleInput(e.target.value)
  }}
  onCompositionStart={() => { isComposingRef.current = true }}
  onCompositionEnd={e => {
    isComposingRef.current = false
    handleInput((e.target as HTMLInputElement).value)
  }}
/>
```

**为什么不够**：`composition` 事件只阻止了 `onChange` 期间的 `setKeyword`，但 React 在**任何重新渲染**时（如 `setResults`、父组件 state 变化）都会用旧的 `keyword` 覆盖 DOM 值。IME 组合期间 DOM 值被抹掉，输入法丢失上下文。

### 正确修复：改为非受控组件

```tsx
// ✅ 非受控组件——React 永远不覆盖 DOM 值
const UserPicker = ({ value, onChange, displayName }) => {
  const inputRef = useRef<HTMLInputElement>(null)

  // 清空时通过 ref 操作 DOM
  function handleClear() {
    onChange({ uuid: '', name: '' })
    if (inputRef.current) inputRef.current.value = ''
  }

  return (
    <input
      ref={inputRef}
      onChange={e => {
        const v = e.target.value
        if (timerRef.current) clearTimeout(timerRef.current)
        timerRef.current = setTimeout(() => doSearch(v), 300)
      }}
      placeholder={placeholder}
    />
  )
}
```

**关键变化**：
- 去掉 `value={keyword}` —— 不再是受控组件
- 去掉 `keyword` state —— 不需要
- 用 `inputRef.current.value` 读取/清空输入框
- React 不再在重新渲染时覆盖 DOM 值，IME 问题根除

### 非受控组件的状态同步问题

改为非受控组件后，**内部 `selectedName` state 不会跟外部 `value` prop 同步**。保存后父组件刷新，`value` 有 UUID 但 `selectedName` 仍为空，导致显示搜索框而非已选用户名。

**修复**：增加 `displayName` prop，由父组件通过 nameMap 传入：

```tsx
const UserPicker = ({ value, onChange, displayName }) => {
  const [selectedName, setSelectedName] = useState('')

  // 外部 value 清空时同步重置
  useEffect(() => {
    if (!value) {
      setSelectedName('')
      if (inputRef.current) inputRef.current.value = ''
    }
  }, [value])

  // 显示优先级：外部 displayName > 内部 selectedName
  const shownName = value ? (displayName || selectedName || '') : ''

  if (shownName) {
    return <span>{shownName} <button onClick={handleClear}>×</button></span>
  }
  return <input ref={inputRef} ... />
}

// 父组件传入 displayName
<UserPicker
  value={selected[role.role_name] || ''}
  displayName={nameMap[selected[role.role_name] || '']}
  onChange={u => { ... }}
/>
```

### 实际案例（v1.15.0 → v1.15.2）

v1.15.0 新增 `useEffect` 在角色列表加载后回填 `selected`，使 `UserPicker` 的 `value` prop 从空变为 UUID。旧代码 `if (!value) setKeyword(v)` 阻止了 `keyword` 更新，受控组件用空值覆盖 DOM → 中文输入乱码。

3 次迭代修复：
1. v1.15.1: 加 `composition` 事件 → 不够（受控组件仍覆盖 DOM）
2. v1.15.2: 改非受控组件 → IME 修复，但保存后不显示已选用户名
3. v1.15.3: 加 `displayName` prop → 保存后正确显示

**教训**：受控组件 + IME 是 React 中文环境的经典陷阱。新建输入组件时**直接用非受控模式**，避免后续返工。

## 工作台分类逻辑盲区——决议人看不到待办

### 症状

决议人（如 LSE/Chair）打开评审工作台，三个 Tab（待我评审 / 待我决议 / 已办）都看不到评审单。用户报告"没有待办"。

### 根因

`listMyReviews` 返回三类列表，分类逻辑用排除条件互相独立：

```typescript
const review_pending = results.filter(r => r.status === 'reviewing' && !r.my_submitted && !r.is_publisher)
const resolution_pending = results.filter(r => r.resolution_pending)  // 只在条件满足时才 true
const done = results.filter(r => r.my_submitted || r.status === 'completed' || r.status === 'rejected')
```

决议人在前置评审未完成时：
- `review_pending`：被排除（`is_publisher=true`）→ 不可见
- `resolution_pending`：`resolution_pending=false`（前置评审人未全部提交）→ 不可见
- `done`：未提交、状态 reviewing → 不可见

**三个 Tab 都看不到**。

### ⚠️ 错误修复（v1.15.4 — 已废弃）

v1.15.4 尝试把 `resolution_pending` 列表改为包含所有 reviewing 状态的决议人：

```typescript
// ❌ v1.15.4 的错误修复——决议人在前置评审未完成时也进入待我决议
const resolution_pending = results.filter(r => r.status === 'reviewing' && r.is_publisher && !r.my_submitted)
```

**问题**：决议人在前置评审未完成时就看到"待我决议"，但实际上还不能发布决议，造成体验混淆。方案文档明确要求"待我决议只在前置评审满足提交要求后出现"。

### ✅ 正确修复（v1.16.0）

`resolution_pending` 列表保持只过滤 `r.resolution_pending`，但修复 `isResolutionReady` **排除决议角色**——决议人不参与前置评审提交判断：

```typescript
// ✅ 后端 listMyReviews 分类——保持不变
const review_pending = results.filter(r => r.status === 'reviewing' && !r.my_submitted && !r.is_publisher)
const resolution_pending = results.filter(r => r.resolution_pending)  // 只含可发布的
const done = results.filter(r => r.my_submitted || r.status === 'completed' || r.status === 'rejected')

// ✅ isResolutionReady 排除决议角色
function isResolutionReady(rule, reviewers, roleTemplates) {
  const publisherRole = getPublisherRole(rule)
  const frontReviewers = publisherRole
    ? reviewers.filter(r => r.role_name !== publisherRole)
    : reviewers
  // 只检查前置评审人，不检查决议人
  return frontReviewers.length > 0 && frontReviewers.every(r => r.submitted_at > 0)
}
```

**待办口径关系**：

| 评审单状态 | 待我评审 | 待我决议 | 说明 |
|---|---|---|---|
| reviewing，前置未完成 | 前置评审人可见 | ❌ 不显示 | 决议人无待办 |
| reviewing，前置已完成 | ❌ 不显示 | 决议人可见 | 可发布决议 |
| draft/completed/rejected | ❌ | ❌ | 不在待办 |

### 通用规则

1. **排除式分类必须覆盖全集**——检查是否存在"既不满足 A 也不满足 B 也不满足 C"的盲区
2. **待办只展示当前已经可以处理的事项**——不要把"尚未满足条件"的项提前放入待办
3. **决议人不参与前置评审提交判断**——`isResolutionReady` 必须排除 `publisherRole` 对应的评审人

## patch 替换大组件 → 重复声明 + 缩进错位

用 `patch` 替换整个 React 组件函数时：

1. `old_string` **必须包含组件声明行** `const Foo: React.FC<...> = ({ ... }) => {`，否则旧声明残留，出现重复声明
2. `new_string` 内部如果用了额外缩进层级，结尾的 `}` 也要对应调整
3. 替换后立即用 `read_file` 检查目标区域，确认没有重复声明

**症状**：`npx op packup` 前端编译报 `Unexpected token (NNNN:0)`，Babel SyntaxError 指向重复声明行。

详见 `references/opk-build-pitfalls.md` 中的"patch 工具替换大组件 → 重复声明语法错误"章节。

## 挂载点 ID 不匹配 → 静默白屏（无报错）

### 症状

插件页面打开后完全空白，控制台无任何错误。HAR 显示 `index.html` 加载成功（200），引用的 JS 文件也加载成功（200），但页面无内容。

### 根因

ONES CLI 生成的 `index.html` 模板中，React 挂载点 ID 是 `ones-mf-root`：

```html
<!-- web/dist/modules/xxx/index.html (ONES 生成) -->
<div id="ones-mf-root"></div>
```

但如果前端入口代码用了通用的 `document.getElementById('root')`（从 React 教程模板复制而来），React 找不到 DOM 节点，`ReactDOM.render` 静默失败——**不报错、不渲染、不显示任何内容**。

```tsx
// ❌ 错误 — index.html 中没有 id="root" 的元素
ReactDOM.render(<App />, document.getElementById('root'))

// ✅ 正确 — 与 ONES 模板一致
ReactDOM.render(<App />, document.getElementById('ones-mf-root'))
```

### 诊断方法

1. HAR 分析：`index.html` 和 JS 文件都返回 200，但页面空白
2. 浏览器控制台执行 `document.getElementById('root')` → 返回 `null`
3. 浏览器控制台执行 `document.getElementById('ones-mf-root')` → 返回 DOM 元素
4. 检查 JS 文件中是否包含 `getElementById('root')`：
   ```bash
   grep -c "getElementById('root')" web/dist/*.js
   # 0 = 没问题；>0 = 有这个 bug
   ```

### 预防

新建 ONES 插件前端模块时，**始终用 `ones-mf-root` 作为挂载点 ID**。不要从通用 React 模板复制 `getElementById('root')`。DCP 评审插件等已有项目都使用 `ones-mf-root`。

## 模块 import 方式不一致 → 运行时 undefined 白屏

### 症状

点击某个 Tab/按钮后页面白屏，控制台报 `TypeError: Cannot read properties of undefined (reading 'xxx')`，指向新组件中调用 API 的代码。

### 根因

项目主文件用 `import * as api from './api'`（命名空间导入），新组件误写为 `import { api } from './api'`（解构导入）。`./api` 模块没有名为 `api` 的导出，解构导入得到 `undefined`，运行时 `api.getReviewRounds(...)` 抛 TypeError。

### 修复

```tsx
// ❌ 错误——api 模块没有 api 命名导出
import { api } from './api'

// ✅ 正确——与主文件保持一致
import * as api from './api'
```

### 通用规则

新建组件 import 已有模块时，**先查看主文件/其他组件的 import 方式**，保持一致。ONES 插件项目的 `api.ts` 模块用 `export const xxx = ...` 逐个导出，应使用 `import * as api` 命名空间导入。
