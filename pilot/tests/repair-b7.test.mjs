import test from 'node:test'
import assert from 'node:assert/strict'
import { conditionalRollbackPlan, rollbackPlan, verifyConditionalRollback } from '../repair.mjs'

const batch = '2026-12-23-b7'
const old = { id: 1, url: 'https://example.test/a', title: '旧标题', revision: 1 }
const next = { id: 1, url: old.url, title: '新标题', revision: 2 }
const operation = { operation_id: 'op-a', batch, collab_id: 1, before: old, after: next,
  source_id: 'source-a', fragment_id: 'fragment-a' }

test('条件回退只回退仍匹配的版本，并保留操作历史', () => {
  const plan = conditionalRollbackPlan({ batch, operations: [operation], after: { items: [next] },
    now: Date.parse('2026-12-23T10:00:00Z') })
  assert.equal(plan.status, 'ready')
  assert.equal(plan.items.length, 1)
  assert.deepEqual(plan.operations, [operation])
  assert.equal(rollbackPlan, conditionalRollbackPlan)
  const checked = verifyConditionalRollback(plan, { items: [old] })
  assert.deepEqual(checked, { rolledBack: 1, isolated: 0, verified: true })
})

test('人工编辑、新引用、撤回、linked 绑定逐项隔离，不整表回退', () => {
  const manual = { ...operation, operation_id: 'op-manual', collab_id: 2,
    before: { id: 2, title: 'a' }, after: { id: 2, title: 'b', revision: 2 } }
  const reference = { ...operation, operation_id: 'op-reference', collab_id: 3,
    before: { id: 3, title: 'a' }, after: { id: 3, title: 'b', revision: 2 } }
  const withdrawn = { ...operation, operation_id: 'op-withdrawn', collab_id: 4,
    before: { id: 4, title: 'a' }, after: { id: 4, title: 'b', revision: 2 } }
  const linked = { ...operation, operation_id: 'op-linked', collab_id: 5,
    before: { id: 5, title: 'a' }, after: { id: 5, title: 'b', revision: 2 } }
  const current = [
    { id: 2, title: '人工改动', revision: 3 },
    { id: 3, title: 'b', revision: 2 },
    { id: 4, title: 'b', revision: 2, state: 'withheld' },
    { id: 5, title: 'b', revision: 2, guide: [{ linked: true }] },
  ]
  const plan = conditionalRollbackPlan({ batch,
    operations: [manual, reference, withdrawn, linked],
    after: { items: current, relations: { collab_sources: [{ collab_id: 3, operation_id: 'later-op' }] } } })
  assert.equal(plan.status, 'blocked')
  assert.equal(plan.items.length, 0)
  assert.equal(plan.skipped.length, 4)
  assert.match(plan.skipped.map(x => x.reason).join('|'), /人工修改/)
  assert.match(plan.skipped.map(x => x.reason).join('|'), /后续引用/)
  assert.match(plan.skipped.map(x => x.reason).join('|'), /撤回/)
  assert.match(plan.skipped.map(x => x.reason).join('|'), /linked/)
  assert.equal(plan.operations.length, 4)
  assert.throws(() => verifyConditionalRollback(plan, { items: current }), /状态异常/)
})

test('缺操作、异批或缺写后记录时停在 unknown', () => {
  const missing = conditionalRollbackPlan({ batch, operations: [operation], after: {} })
  assert.equal(missing.status, 'unknown')
  const wrongBatch = conditionalRollbackPlan({ batch, operations: [{ ...operation, batch: 'other' }],
    after: { items: [next] } })
  assert.equal(wrongBatch.status, 'unknown')
  assert.deepEqual(wrongBatch.items, [])
})

test('计划摘要或回读内容被篡改时拒绝验收', () => {
  const plan = conditionalRollbackPlan({ batch, operations: [operation], after: { items: [next] } })
  assert.throws(() => verifyConditionalRollback({ ...plan, digest: 'bad' }, { items: [old] }), /摘要/)
  assert.throws(() => verifyConditionalRollback(plan, { items: [{ ...old, title: '别的值' }] }), /原值/)
})
