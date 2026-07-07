# ONES SDK getMany Cursor Pagination

## Problem

`entity.query().getMany({ limit: 200 })` ignores the `limit` parameter on ONES v3.14.0. The method is hard-capped at **10 records per page** regardless of what you pass.

This means `qAll()` helpers that use a single `getMany({ limit: 1000 })` call only return the first 10 records.

## Correct Pagination Pattern

Use the **query builder's `.cursor()` method**, not an options object:

```ts
// ❌ WRONG — limit is ignored, cursor as option object causes 500
let cursor: string | null = null
while (true) {
  const opts: any = { limit: 200 }
  if (cursor) opts.cursor = cursor
  const result = await e.query().getMany(opts)
  // ...
}

// ❌ ALSO WRONG — getMany({ cursor }) is not how SDK works
const result = await e.query().getMany({ cursor: "next-page-token" })

// ✅ CORRECT — use query builder chain
let cursor: string | null = null
let safety = 0
const items: any[] = []
while (safety < 100) {
  const q = e.query().limit(200)
  if (cursor) q.cursor(cursor)
  const result = await q.getMany()
  if (!result?.data) break
  items.push(...result.data)
  const pi = result.page_info
  if (pi?.has_more && pi?.end_cursor) {
    cursor = pi.end_cursor
    safety++
  } else {
    break
  }
}
```

## Key Points

1. Always use `.limit(n)` and `.cursor(token)` as **chained methods** on the query builder
2. Don't pass `cursor` as an option to `getMany()`
3. Always include a safety counter (100 pages max) to prevent infinite loops
4. Check `result.data` and `page_info.has_more && page_info.end_cursor` before paginating
5. **First page must NOT pass cursor** — passing `undefined`/`null` cursor causes 500

## Full qAll Replacement

```ts
async function qAllPaginated(entity: any, filter?: (item: any) => boolean): Promise<any[]> {
  const all: any[] = []
  let cursor: string | null = null
  let safety = 0
  while (safety < 100) {
    const q = entity.query().limit(200)
    if (cursor) q.cursor(cursor)
    const result = await q.getMany()
    if (!result?.data) break
    all.push(...result.data)
    const pi = result.page_info
    if (pi?.has_more && pi?.end_cursor) {
      cursor = pi.end_cursor
      safety++
    } else {
      break
    }
  }
  return filter ? all.filter(filter) : all
}
```
