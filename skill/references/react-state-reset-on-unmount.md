# React State Reset on Unmount During Refresh

## Problem

In ONES plugin frontend components (especially project-tab module), calling `onRefresh()` may cause the detail component to lose its UI state (e.g., active tab resets to default).

## Root Cause

The typical pattern:

```tsx
// App component
async function loadDetail(rid: string) {
    setLoading(true)  // ← THIS causes the problem
    try {
        const data = await api.getReviewDetail(rid)
        setDetail(data)
        setView('detail')
    } finally { setLoading(false) }
}

// Render
if (loading) return <div>加载中…</div>         // ← detail component UNMOUNTED
if (view === 'detail' && detail) {
    return <ReviewDetail ... onRefresh={() => loadDetail(rid)} />
}
```

When `onRefresh` triggers:
1. `setLoading(true)` → React re-renders
2. `loading=true` → conditional returns the loading div
3. `ReviewDetail` is UNMOUNTED → all `useState` values lost
4. API response → `setDetail(data)` + `setLoading(false)`
5. `ReviewDetail` REMOUNTS fresh → `activeTab` = `'materials'` (initial value)

## Fix: Separate Refresh Function

Create a `refreshDetail` that skips `setLoading(true)`:

```tsx
async function refreshDetail(rid: string) {
    // NO setLoading(true) — keeps detail component mounted
    try {
        const data = await api.getReviewDetail(rid)
        setDetail(data)  // React re-renders ReviewDetail with new props, preserving state
    } catch (e: any) { setMsg(`刷新失败: ${e.message}`) }
}

// Use refreshDetail for onRefresh, not loadDetail
<ReviewDetail ... onRefresh={() => refreshDetail(rid)} />
```

## Why This Works

- `setDetail(newData)` triggers a re-render of `ReviewDetail` with new props
- React preserves all `useState` hooks when a component re-renders in-place
- The component was NEVER unmounted, so `activeTab` retains its current value

## Detection

If you see:
- Tab switching back to the first tab after save
- Form inputs clearing after refresh
- Any component state resetting after `onRefresh`

Check if the parent is setting `loading=true` during the refresh cycle.
