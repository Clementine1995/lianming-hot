import test from 'node:test'
import assert from 'node:assert/strict'
import { classifyReconcile, reconcileEvidence, summarizeChangeCounts } from '../reconcile.mjs'

const plan = {
  batch: '2026-12-23-b7',
  items: [
    { operation_id: 'op-1', id: 101, url: 'https://example.test/a' },
    { operation_id: 'op-2', id: 102, url: 'https://example.test/b' },
  ],
  changes: [
    { kind: 'create', actions: ['create'] },
    { kind: 'append', actions: ['append_source', 'append_product', 'fill_field'] },
  ],
}
const before = { items: [{ id: 100, url: 'https://example.test/old' }] }
const after = { items: [
  ...before.items,
  { id: 101, url: 'https://example.test/a' },
  { id: 102, url: 'https://example.test/b' },
] }

test('独立回读只确认 ID 和网址均匹配的连续计划项，并分开统计操作类型', () => {
  assert.deepEqual(summarizeChangeCounts(plan.changes), { inserted: 1, filled: 1, sources: 1, products: 1 })
  const result = reconcileEvidence({ before, plan, receipts: [
    { id: 101, url: 'https://example.test/a' },
    { id: 102, url: 'https://example.test/b' },
  ], after: { ...after, relations: { sources: [{ source_id: 's1', version: 'v1' }, { source_id: 's2', version: 'v1' }] } }, operations: [
    { operation_id: 'op-1', batch: plan.batch, source_id: 's1', fragment_id: 'f1' },
    { operation_id: 'op-2', batch: plan.batch, source_id: 's2', fragment_id: 'f2' },
  ], now: Date.parse('2026-12-23T10:00:00Z') })
  assert.equal(result.status, 'complete')
  assert.equal(result.actual, 2)
  assert.equal(result.countActual.inserted, 1)
  assert.deepEqual(result.rows.map(row => row.status), ['confirmed', 'confirmed'])
})

test('缺回执、缺写后快照、异批和错 ID 均为 unknown，不能照抄计划数', () => {
  assert.equal(classifyReconcile({ before, plan, after }).status, 'unknown')
  const mismatch = reconcileEvidence({ before, plan,
    receipts: [{ id: 999, url: 'https://example.test/a' }],
    after: { items: [...before.items, { id: 999, url: 'https://example.test/a' }] },
    operations: [{ operation_id: 'op-1', batch: 'other', source_id: 's1', fragment_id: 'f1' }],
  })
  assert.equal(mismatch.status, 'unknown')
  assert.equal(mismatch.actual, null)
  assert.ok(mismatch.reasons.some(reason => /矛盾|批次/.test(reason)))
})

test('缺操作、缺来源版本、计划外变更和非连续回执均停在 unknown', () => {
  const missingOps = reconcileEvidence({ before, plan,
    receipts: [{ id: 101, url: 'https://example.test/a' }, { id: 102, url: 'https://example.test/b' }], after })
  assert.equal(missingOps.status, 'unknown')
  const missingVersion = reconcileEvidence({ before, plan,
    receipts: [{ id: 101, url: 'https://example.test/a' }, { id: 102, url: 'https://example.test/b' }], after,
    operations: [
      { operation_id: 'op-1', batch: plan.batch, source_id: 's1', fragment_id: 'f1' },
      { operation_id: 'op-2', batch: plan.batch, source_id: 's2', fragment_id: 'f2' },
    ] })
  assert.equal(missingVersion.status, 'unknown')
  const unexpected = reconcileEvidence({ before, plan,
    receipts: [{ id: 101, url: 'https://example.test/a' }, { id: 102, url: 'https://example.test/b' }],
    after: { items: [...after.items, { id: 999, url: 'https://example.test/unplanned' }] },
    operations: [
      { operation_id: 'op-1', batch: plan.batch, source_id: 's1', fragment_id: 'f1', version: 'v1' },
      { operation_id: 'op-2', batch: plan.batch, source_id: 's2', fragment_id: 'f2', version: 'v1' },
    ] })
  assert.equal(unexpected.status, 'unknown')
  const nonContiguous = reconcileEvidence({ before, plan,
    receipts: [{ id: 102, url: 'https://example.test/b' }], after,
    operations: [
      { operation_id: 'op-1', batch: plan.batch, source_id: 's1', fragment_id: 'f1', version: 'v1' },
      { operation_id: 'op-2', batch: plan.batch, source_id: 's2', fragment_id: 'f2', version: 'v1' },
    ] })
  assert.equal(nonContiguous.status, 'unknown')
})

test('只收到连续前缀时标记 partial，未发项单列', () => {
  const result = reconcileEvidence({ before, plan,
    receipts: [{ id: 101, url: 'https://example.test/a' }],
    after: { items: [...before.items, { id: 101, url: 'https://example.test/a' }] },
    operations: [
      { operation_id: 'op-1', batch: plan.batch, source_id: 's1', fragment_id: 'f1', version: 'v1' },
      { operation_id: 'op-2', batch: plan.batch, source_id: 's2', fragment_id: 'f2', version: 'v1' },
    ],
  })
  assert.equal(result.status, 'partial')
  assert.equal(result.confirmed, 1)
  assert.equal(result.rows[1].status, 'unknown')
})

test('零计划有完整空证据时确认零写入', () => {
  const result = reconcileEvidence({ before, plan: { batch: plan.batch, items: [], changes: [] },
    receipts: [], after: before, operations: [] })
  assert.equal(result.status, 'zero')
  assert.equal(result.actual, 0)
  assert.equal(result.complete, true)
})
