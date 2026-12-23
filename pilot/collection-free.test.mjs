// B8 · 免费模式（关闭付费识别）端到端回归。
// 复现并锁定交接问题：B7 同两篇合成原稿跳过 recognize 时，scan→plan 基础新增 1，
// 但 change-plan 曾 blocked、operations 0（批次、识别或冻结版本不符），apply-changes 曾缺 recognition-queue 崩溃。
// 修复后免费路径的程序核验准入结果进入 B6/B7 受保护写入，保护与证据断言不放松。
import test from 'node:test'
import assert from 'node:assert/strict'
import { rehearsal, now, rights, authorization } from './activity-fixture.mjs'
import { reconcileEvidence } from './reconcile.mjs'
import { rollbackProtectedWrite } from './activity-write.mjs'

test('免费模式 scan→plan→apply-changes 完整接通，新增 1、待比 1，重放零增量', async t => {
  const { run, get, before } = await rehearsal(t, { recognize: false, id: '2026-12-23-b8f1' })
  // 免费路径无主题/波次证据：喜茶×原神（/10001）保留待比，夏日茶社×晨星快车（/10002）新建。
  assert.deepEqual(get('matches').map(m => m.decision).sort(), ['ambiguous', 'new'])
  assert.equal(get('admission').items.length, 1)
  const plan = get('change-plan')
  assert.equal(plan.status, 'ready')
  assert.equal(plan.executable, true)
  assert.deepEqual(plan.operations.map(o => o.kind), ['create'])
  assert.equal(plan.skipped.length, 1) // legacy:1 待核，不生成可执行操作
  assert.equal(plan.frozen.recognition, plan.frozen.pin) // 免费模式识别三件套同为 null 摘要
  const applied = await run('apply-changes')
  assert.equal(applied.writes, 1)
  assert.equal(applied.changeStatus, 'complete')
  const check = reconcileEvidence({ before, plan, receipts: get('change-receipts'), after: get('change-after'), now })
  assert.equal(check.status, 'complete')
  assert.deepEqual(check, get('change-check'))
  assert.deepEqual(check.countActual, { inserted: 1, filled: 0, sources: 1, products: 0 })
  // 同批重放幂等。
  assert.equal((await run('apply-changes')).writes, 0)
})

test('免费模式第二轮（新批次、同原稿、同库）零增量', async t => {
  const r1 = await rehearsal(t, { recognize: false, id: '2026-12-23-b8f1' })
  assert.equal((await r1.run('apply-changes')).writes, 1)
  const r2 = await rehearsal(t, { recognize: false, id: '2026-12-23-b8f2', db: r1.db })
  const plan2 = r2.get('change-plan')
  assert.equal(plan2.operations.length, 0) // /10002 已入库不再 proposed，/10001 仍待比
  const applied2 = await r2.run('apply-changes')
  assert.equal(applied2.writes, 0)
  assert.equal(applied2.changeStatus, 'plan-only')
})

test('免费模式写后独立回读与条件回退完全恢复写前', async t => {
  const { run, get, before, db } = await rehearsal(t, { recognize: false, id: '2026-12-23-b8f1' })
  await run('apply-changes')
  const rolled = await rollbackProtectedWrite(db, get('change-plan'), authorization(get))
  assert.equal(rolled.status, 'rolled_back')
  assert.equal(rolled.verification.verified, true)
  assert.deepEqual(rolled.after, before)
  assert.equal((await run('apply-changes')).changeStatus, 'unknown') // 已回退批次拒绝重发
})

test('免费模式权限关闭时不产生可执行写入，保护不放松', async t => {
  const { run, get } = await rehearsal(t, { recognize: false, id: '2026-12-23-b8f1',
    permissions: { baseInsert: false, baseUpdate: false, relations: false, products: false } })
  const plan = get('change-plan')
  assert.equal(plan.executable, false)
  assert.equal(plan.operations.length, 0)
  const applied = await run('apply-changes')
  assert.equal(applied.writes, 0)
})

test('免费与模型模式同输入对照：模型补回同场来源，免费保留待比', async t => {
  const free = await rehearsal(t, { recognize: false, id: '2026-12-23-b8f1' })
  const model = await rehearsal(t, { recognize: true, id: '2026-12-23-b7' })
  const freeDecision = free.get('matches').find(m => m.doc.url.endsWith('10001')).decision
  const modelDecision = model.get('matches').find(m => m.doc.url.endsWith('10001')).decision
  assert.equal(freeDecision, 'ambiguous') // 免费缺主题/波次证据 → 待比
  assert.equal(modelDecision, 'same')     // 模型提取第二波 → 同场追加来源
  assert.equal(free.get('change-plan').operations.length, 1)
  assert.equal(model.get('change-plan').operations.length, 2)
})