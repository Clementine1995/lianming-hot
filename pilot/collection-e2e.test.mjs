// B8 · A30 三模式端到端对照：旧 v1 免费 / 新 v2 免费 / 新 v2 模拟模型。
// 同一组冻结合成原稿、同一基线内容、同一固定时钟，各跑两轮；第二轮零增量；真实付费与云写入均为 0。
// 手动补缺同档顺序、跨日缓存与断点恢复由 B2/B3 专项（scheduling/recognition/daily）复验，不在此重复开发。
import test from 'node:test'
import assert from 'node:assert/strict'
import { database, rehearsal, syntheticSource, now } from './activity-fixture.mjs'
import { collectionSnapshot } from './collection-migration.mjs'
import { execute } from './daily.mjs'
import { reconcileEvidence } from './reconcile.mjs'

const iso = ms => new Date(ms).toISOString()

// 旧流程：v1 两表本地免费日采（scan→plan→apply-local），无活动关系/更新能力。
async function oldRun(t, source, baseline, id) {
  const data = { 'site.json': { local: true, readAt: iso(now), items: baseline.items, detailsAvailable: true, details: baseline.details } }
  const storage = { read: (k, f) => structuredClone(data[k] ?? f), save: (k, v) => { data[k] = JSON.parse(JSON.stringify(v)) } }
  const path = 'daily/' + id + '/'
  const get = k => data[path + k + '.json']
  const run = (mode, ...extra) => execute(['--' + mode, '--batch', id, ...extra],
    { storage, clock: () => now, collect: source.collect, readArticle: source.read, delayMs: 0 })
  await run('scan', '--sources', source.sourceId)
  await run('plan', '--no-images')
  return { data, get, run, path }
}

function decisions(get) {
  const m = get('matches')
  return m ? Object.fromEntries(m.map(x => [x.doc.url, x.decision])) : {}
}

test('A30 · 三模式同输入两轮对照，第二轮零增量，真实付费与云写入为 0', async t => {
  const source = syntheticSource(3)
  const db = await database(t)
  const baseline = await collectionSnapshot(db, now)

  // 旧 v1 免费
  const old1 = await oldRun(t, source, baseline, '2026-12-23-old1')
  const oldApply1 = await old1.run('apply-local')
  const old2 = await oldRun(t, source, { ...baseline, items: old1.data['site.json'].items, details: old1.data['site.json'].details }, '2026-12-23-old2')
  const oldApply2 = await old2.run('apply-local')

  // 新 v2 免费（关闭识别）
  const free1 = await rehearsal(t, { recognize: false, id: '2026-12-23-free1', source })
  const freeApply1 = await free1.run('apply-changes')
  const free2 = await rehearsal(t, { recognize: false, id: '2026-12-23-free2', source, db: free1.db })
  const freeApply2 = await free2.run('apply-changes')

  // 新 v2 模拟模型
  const model1 = await rehearsal(t, { recognize: true, id: '2026-12-23-model1', source })
  const modelApply1 = await model1.run('apply-changes')
  const model2 = await rehearsal(t, { recognize: true, id: '2026-12-23-model2', source, db: model1.db })
  const modelApply2 = await model2.run('apply-changes')

  // 同输入：三模式原始清单网址一致。
  const urls = r => r.get('raw').items.map(x => x.url).sort()
  assert.deepEqual(urls(old1), urls(free1))
  assert.deepEqual(urls(free1), urls(model1))

  // 逐条判定差异（/10001 喜茶×原神第二波 与历史活动 1 同场）。
  const u1 = source.docs[0].url, u2 = source.docs[1].url, u3 = source.docs[2].url
  assert.equal(decisions(free1.get)[u1], 'ambiguous') // 免费缺波次证据 → 待比
  assert.equal(decisions(model1.get)[u1], 'same')     // 模型提取第二波 → 同场追加
  assert.equal(decisions(free1.get)[u2], 'new')
  assert.equal(decisions(model1.get)[u2], 'new')
  assert.equal(decisions(free1.get)[u3], 'new')
  assert.equal(decisions(model1.get)[u3], 'new')

  // 存储层计数。
  const freeCheck1 = reconcileEvidence({ before: free1.before, plan: free1.get('change-plan'), receipts: free1.get('change-receipts'), after: free1.get('change-after'), now })
  const modelCheck1 = reconcileEvidence({ before: model1.before, plan: model1.get('change-plan'), receipts: model1.get('change-receipts'), after: model1.get('change-after'), now })
  assert.equal(freeCheck1.status, 'complete')
  assert.equal(modelCheck1.status, 'complete')
  assert.deepEqual(freeCheck1.countActual, { inserted: 2, filled: 0, sources: 2, products: 0 })
  assert.deepEqual(modelCheck1.countActual, { inserted: 2, filled: 1, sources: 3, products: 0 })
  assert.equal(oldApply1.actual.inserted, 2) // 旧流程仅基础新增，无来源/更新
  assert.equal(freeApply1.writes, 2)
  assert.equal(modelApply1.writes, 3)

  // 第二轮零增量。
  assert.equal(oldApply2.actual.inserted, 0)
  assert.equal(freeApply2.writes, 0)
  assert.equal(modelApply2.writes, 0)
  assert.equal(free2.get('change-plan').operations.length, 0)
  assert.equal(model2.get('change-plan').operations.length, 0)

  // 离线：真实付费 0、云写入 0（模拟模型仅本地内存库）。
  for (const r of [freeApply1, freeApply2, modelApply1, modelApply2]) assert.equal(r.cloudWrites, 0)
  assert.equal(old1.data['ledger.json'], undefined) // 旧免费不读账本
  assert.equal(free1.data['ledger.json'].actual, undefined)
  // 模拟模型调用为本地仿真，非真实付费；记录仿真次数供成本对照。
  assert.ok(model1.get('recognition').summary.calls >= 1)
  assert.equal(free1.get('recognition'), undefined) // 免费模式无识别产物

  // 对照摘要（供交付报告引用）。
  const summary = {
    sample: source.docs.map(d => d.url),
    baselineRows: baseline.items.length,
    modes: {
      old: { inserted: oldApply1.actual.inserted, updated: 0, sources: 0, products: 0, round2Inserted: oldApply2.actual.inserted },
      free: { ...freeCheck1.countActual, round2Writes: freeApply2.writes, hold: [u1] },
      model: { ...modelCheck1.countActual, round2Writes: modelApply2.writes, same: [u1] },
    },
    realPaidYuan: 0, cloudWrites: 0,
    simulatedModelCalls: model1.get('recognition').summary.calls,
  }
  console.log('A30_COMPARISON ' + JSON.stringify(summary))
})