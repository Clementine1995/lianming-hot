// B8 · A33 采集日报 + 诊断修复 + 六网址对账口径。
// 全程离线：合成信源 + 模拟模型 + PGlite 内存库。真实付费与云写入均为 0。
// 六网址案例的存储计数用真实 collectionCounts/reconcileChanges 验证；
// 整条采集→识别→核验→查重→写库路径已由 A30/B7 重放/免费回归证明，此处不重复 tuning 合成数据。
import test from 'node:test'
import assert from 'node:assert/strict'
import { discover } from '../discover.mjs'
import { rehearsal, syntheticSource, now } from '../activity-fixture.mjs'
import { reconcileEvidence } from '../reconcile.mjs'
import { collectionCounts, receiptFile } from '../activity-check.mjs'
import { diagnoseBatch } from '../baseline-diagnose.mjs'
import { collectionSummary, renderSummaryMd } from '../report.mjs'

// 把 rehearsal 的批次材料整理成「文件名 → 对象」映射（日报与诊断同口径）。
function filesOf(r) {
  const out = {}
  for (const [k, v] of Object.entries(r.data)) {
    if (k.startsWith(r.path)) out[k.slice(r.path.length)] = v
    else out[k] = v
  }
  return out
}

// 自定义排序信源：让「甲（喜茶×原神）追加」排在末位，便于演示部分回执。
function orderedSource() {
  const base = syntheticSource(3)
  const docs = [base.docs[1], base.docs[2], base.docs[0]] // 夏日茶社、小河工坊、喜茶
  const site = base.site, sourceId = base.sourceId, date = base.date
  const read = async url => {
    if (url === site.slice(0, -1)) return docs.map(d => '<li><div class="tit"><a href="' + d.url + '">' + d.title + '</a></div><div class="date">' + date + '</div></li>').join('')
    const d = docs.find(d => d.url === url)
    if (!d) throw Error('无此合成页面')
    return '<title>' + d.title + '｜SocialBeta</title><div class="info_cam">' + date + '</div><div class="cont_cam"><div class="content">' + d.body + '</div></div>'
  }
  const collect = opts => discover({ ...opts, sourceIds: [sourceId], read, delayMs: 0 })
  return { site, sourceId, date, docs, read, collect }
}

test('A33 · 六网址存储计数口径：建档1/更新1/仅补来源0，乙2来源甲+1来源', () => {
  // 乙：两篇完整稿证明同一新活动 → 一个 create 操作携带 2 来源（无商品）。
  const yi = { kind: 'create', after: { main: { title: '乙' }, activity: { collab_id: 3, market: 'cn' },
    sources: [{ url: 'https://a.test/1' }, { url: 'https://a.test/2' }], products: [] } }
  // 甲：一篇完整稿给旧活动补商品+来源 → append 且填充字段（更新）。
  const jia = { kind: 'append', after: { main: { product: '联名礼盒' }, activity: { collab_id: 1, theme: '冬雪系列' },
    sources: [{ url: 'https://a.test/3' }], products: [{ name: '联名礼盒' }] } }
  const c = collectionCounts([yi, jia])
  assert.deepEqual(c, { inserted: 1, filled: 1, sources: 3, products: 1 })
  // 「仅补来源」：append 只追加来源、无字段填充 → 计来源但不计更新。
  const sourceOnly = { kind: 'append', after: { main: {}, activity: { collab_id: 3 },
    sources: [{ url: 'https://a.test/4' }], products: [] } }
  assert.equal(collectionCounts([sourceOnly]).filled, 0)
  assert.equal(collectionCounts([sourceOnly]).sources, 1)
  assert.equal(collectionCounts([yi, jia, sourceOnly]).sources, 4)
})

test('A33 · 真实管线全回读：countActual=countPlan，complete=true', async t => {
  const r = await rehearsal(t, { recognize: true, id: '2026-12-23-a33full', count: 3 })
  await r.run('apply-changes')
  const check = reconcileEvidence({ before: r.before, plan: r.get('change-plan'),
    receipts: r.get('change-receipts'), after: r.get('change-after'), now })
  assert.equal(check.complete, true)
  assert.equal(check.status, 'complete')
  assert.deepEqual(check.countActual, check.countPlan)
  assert.deepEqual(check.countPlan, { inserted: 2, filled: 1, sources: 3, products: 0 })
})

test('A33 · 仅收乙回执：甲更新未确认，不能报实际更新1', async t => {
  const r = await rehearsal(t, { recognize: true, id: '2026-12-23-a33part', source: orderedSource() })
  await r.run('apply-changes')
  const plan = r.get('change-plan')
  const ops = plan.operations
  assert.equal(ops.at(-1).kind, 'append')        // 末位是甲（喜茶×原神）追加
  // 仅乙新建拿到回执：确认子集排除甲追加 → 实际更新计 0，不能报 1。
  const confirmed = ops.slice(0, -1)
  assert.equal(collectionCounts(ops).filled, 1)          // 计划更新 1
  assert.equal(collectionCounts(confirmed).filled, 0)    // 甲未确认 → 实际更新 0
  assert.equal(collectionCounts(confirmed).inserted, collectionCounts(ops).inserted) // 乙新建已确认
  // 缺回执时独立回读标未知，绝不把未收到的回执当成功。
  const noReceipt = reconcileEvidence({ before: r.before, plan, receipts: receiptFile(plan, []), after: r.get('change-after'), now })
  assert.equal(noReceipt.complete, false)
  assert.equal(noReceipt.countActual, null)
})

test('A33 · 全回读后重跑：新增/更新/来源均零增量', async t => {
  const r1 = await rehearsal(t, { recognize: true, id: '2026-12-23-a33r1', count: 3 })
  await r1.run('apply-changes')
  const r2 = await rehearsal(t, { recognize: true, id: '2026-12-23-a33r2', db: r1.db, count: 3 })
  const plan2 = r2.get('change-plan')
  assert.equal(plan2.operations.length, 0)
  const applied = await r2.run('apply-changes')
  assert.equal(applied.writes, 0)
})

test('A33 · 诊断修复：展示不符单列 display_mismatch，不判写入中断', () => {
  const base = {
    'scan.json': { batch: '2026-12-23-x', native: true, local: false },
    'before.json': { items: [] },
    'raw.json': { items: [{ url: 'https://example.org/news' }] },
    'discovery.json': { complete: 1, posters: 0 },
    'admission.json': { items: [{ base: { url: 'https://example.org/news' } }], skipped: [] },
    'receipts.json': [{ id: 1, url: 'https://example.org/news' }],
    'after.json': { items: [{ id: 1, url: 'https://example.org/news' }] },
  }
  const mismatch = diagnoseBatch('2026-12-23-x', { ...base,
    'base-check.json': { batch: '2026-12-23-x', planned: { inserted: 1 }, actual: { inserted: 1 }, complete: true, displayMatches: false } })
  assert.equal(mismatch.conclusion, 'display_mismatch')
  const interrupted = diagnoseBatch('2026-12-23-x', { ...base,
    'base-check.json': { batch: '2026-12-23-x', planned: { inserted: 1 }, actual: { inserted: 1 }, complete: false, displayMatches: true } })
  assert.equal(interrupted.conclusion, 'write_interrupted')
  const ok = diagnoseBatch('2026-12-23-x', { ...base,
    'base-check.json': { batch: '2026-12-23-x', planned: { inserted: 1 }, actual: { inserted: 1 }, complete: true, displayMatches: true } })
  assert.equal(ok.conclusion, 'reconciled')
})

test('A33 · 分层日报：模型模式七层齐备，免费模式识别层标不适用', async t => {
  const model = await rehearsal(t, { recognize: true, id: '2026-12-23-a33sum', count: 3 })
  await model.run('apply-changes')
  const s = collectionSummary('2026-12-23-a33sum', filesOf(model), { mode: 'model', now })
  assert.equal(s.execution.mode, 'model')
  assert.equal(s.execution.kind, 'formal')
  assert.equal(s.execution.conclusion, 'complete')
  assert.equal(s.urls.unique, 3)
  assert.equal(s.read.complete, 3)
  assert.equal(s.recognition.applicable, true)
  assert.equal(s.recognition.calls, 4)
  assert.deepEqual(s.storage.countPlan, { inserted: 2, filled: 1, sources: 3, products: 0 })
  assert.deepEqual(s.storage.countActual, s.storage.countPlan)
  assert.equal(s.cost.paidYuan, 0)
  assert.equal(s.cost.realCloudWrites, 0)
  const md = renderSummaryMd(s)
  for (const layer of ['## 执行', '## 网址', '## 已读', '## 识别', '## 决策', '## 存储', '## 体验与成本'])
    assert.ok(md.includes(layer), '日报缺层 ' + layer)

  const free = await rehearsal(t, { recognize: false, id: '2026-12-23-a33free' })
  await free.run('apply-changes')
  const sf = collectionSummary('2026-12-23-a33free', filesOf(free), { mode: 'free', now })
  assert.equal(sf.execution.mode, 'free')
  assert.equal(sf.recognition.applicable, false)
  assert.equal(sf.cost.simulatedCalls, 0)
})

test('A33 · 日报上游互斥计数：失败/仅未核图/非合作单列，试跑分列', () => {
  // 六网址上游形态：1 失败、1 仅未核图、1 非合作、2 完整稿（乙）、1 完整稿（甲）。
  const files = {
    'scan.json': { batch: '2026-12-23-trial-a33', native: true, local: false },
    'raw.json': { items: [
      { url: 'https://a.test/1', sourceId: 's', unavailable: true },
      { url: 'https://a.test/2', sourceId: 's', imageOnly: true },
      { url: 'https://a.test/3', sourceId: 's', body: '丙茶饮携手丁游记新春系列第一波。' },
      { url: 'https://a.test/4', sourceId: 's', body: '丙茶饮携手丁游记新春系列第一波。' },
      { url: 'https://a.test/5', sourceId: 's', body: '喜茶携手原神冬雪系列第二波。' },
      { url: 'https://a.test/6', sourceId: 's', body: '某明星代言普通广告。' },
    ] },
    'discovery.json': { complete: 4, posters: 1, failed: 1 },
    'matches.json': [{ decision: 'new' }, { decision: 'new' }, { decision: 'same' }, { decision: 'excluded' }],
    'admission.json': { items: [], skipped: [{ reason: '非合作' }] },
    'change-plan.json': { status: 'ready', operations: [] },
    'change-check.json': { status: 'zero', complete: true, countPlan: { inserted: 0, filled: 0, sources: 0, products: 0 },
      countActual: { inserted: 0, filled: 0, sources: 0, products: 0 }, reasons: [] },
  }
  const s = collectionSummary('2026-12-23-trial-a33', files, { mode: 'model', now })
  assert.equal(s.execution.kind, 'trial')          // 试跑分列
  assert.equal(s.urls.unique, 6)
  assert.equal(s.read.failed, 1)                   // 失败 1
  assert.equal(s.read.imageOnly, 1)                // 仅未核图 1
  assert.equal(s.read.complete, 4)                 // 完整正文 4
  assert.equal(s.decisions.skipped['非合作'], 1)    // 非合作 1
  assert.equal(s.decisions.matches.excluded, 1)
})