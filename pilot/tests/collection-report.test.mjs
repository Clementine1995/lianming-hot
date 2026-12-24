// B8 整改 · 日报真实性与日采自动接入（附件 §4）。
// 全程离线：合成信源 + 模拟模型 + PGlite 内存库。
// 存储层一律独立复核真实批次材料，绝不直接采信 change-check 汇总；缺件/矛盾/异批标未知。
// 日采主流程成功或异常均自动生成同源 collection-summary.json / .md。
import test from 'node:test'
import assert from 'node:assert/strict'
import { rehearsal, syntheticSource, database, rights, now } from '../activity-fixture.mjs'
import { collectionSnapshot } from '../collection-migration.mjs'
import { execute } from '../daily.mjs'
import { collectionSummary, renderSummaryMd, writeCollectionSummary } from '../report.mjs'

// 把批次材料整理成「文件名 → 对象」映射（日报与诊断同口径）。
function filesOf(r) {
  const out = {}
  for (const [k, v] of Object.entries(r.data)) {
    if (k.startsWith(r.path)) out[k.slice(r.path.length)] = v
    else out[k] = v
  }
  return out
}

test('封面日报分开列出候选、归属、待核原因与回读，不把实测当作入库',()=>{
  const files={'covers.json':[{stage:'new',candidates:[{},{}],selection:{tested:2,readable:1},cover:{sameEvent:true,basis:'image-parties'}},
    {stage:'gap',candidates:[{}],reason:'待复核是否同场'},{stage:'new',candidates:[],reason:'图片直链未通过'}]}
  const summary=collectionSummary('2026-12-23-images',files,{now})
  const photos=summary.experience.photos
  assert.deepEqual([photos.candidates,photos.withCandidates,photos.verified,photos.added,photos.filled],[3,2,1,null,null])
  assert.deepEqual([photos.rechecked,photos.readable,photos.selected["image-parties"]],[2,1,1])
  assert.match(renderSummaryMd(summary),/待复核是否同场 1/)
})

test('B8整改·日报：删 change-receipts 不再报完成，标未知', async t => {
  const r = await rehearsal(t, { recognize: true, id: '2026-12-23-rpt1', count: 3 })
  await r.run('apply-changes')
  const files = filesOf(r)
  assert.equal(collectionSummary('2026-12-23-rpt1', files, { mode: 'model', now }).execution.conclusion, 'complete')
  delete files['change-receipts.json']
  const s = collectionSummary('2026-12-23-rpt1', files, { mode: 'model', now })
  assert.equal(s.execution.conclusion, 'unknown')
  assert.equal(s.storage.status, 'unknown')
  assert.equal(s.storage.countActual, null)
})

test('B8整改·日报：删 change-after 不再报完成，标未知', async t => {
  const r = await rehearsal(t, { recognize: true, id: '2026-12-23-rpt2', count: 3 })
  await r.run('apply-changes')
  const files = filesOf(r)
  delete files['change-after.json']
  const s = collectionSummary('2026-12-23-rpt2', files, { mode: 'model', now })
  assert.equal(s.execution.conclusion, 'unknown')
  assert.equal(s.storage.countActual, null)
})

test('B8整改·日报：异批 change-check 新增改999 不直报999，独立重算真实数', async t => {
  const r = await rehearsal(t, { recognize: true, id: '2026-12-23-rpt3', count: 3 })
  await r.run('apply-changes')
  const files = filesOf(r)
  // 注入异批、夸大的 change-check 汇总；真实 plan/receipts/after 仍在。
  files['change-check.json'] = { batch: '2026-12-23-other', status: 'complete', complete: true,
    countPlan: { inserted: 999, filled: 0, sources: 0, products: 0 },
    countActual: { inserted: 999, filled: 0, sources: 0, products: 0 }, reasons: [] }
  const s = collectionSummary('2026-12-23-rpt3', files, { mode: 'model', now })
  assert.equal(s.storage.countActual.inserted, 2)        // 真实重算，非 999
  assert.notEqual(s.storage.countActual.inserted, 999)
  assert.equal(s.execution.conclusion, 'complete')
})

test('B8整改·日报：全源失败无稿 → read_failed（非正常无稿）', () => {
  const files = {
    'scan.json': { batch: '2026-12-23-f', native: true, local: false, scans: [{ id: 's', failures: 2 }] },
    'raw.json': { items: [] },
    'discovery.json': { complete: 0, posters: 0, stats: [{ id: 's', error: 'timeout' }] },
  }
  const s = collectionSummary('2026-12-23-f', files, { mode: 'free', now })
  assert.equal(s.execution.conclusion, 'read_failed')
})

test('B8整改·日报：有源产出无失败的空稿 → no_candidates', () => {
  const files = {
    'scan.json': { batch: '2026-12-23-n', native: true, local: false },
    'raw.json': { items: [] },
    'discovery.json': { complete: 0, posters: 0, stats: [{ id: 's', listed: 5, raw: 0 }] },
  }
  const s = collectionSummary('2026-12-23-n', files, { mode: 'free', now })
  assert.equal(s.execution.conclusion, 'no_candidates')
})

test('B8整改·日报：无材料且无调度依据 → unknown（A33 不臆断未启动）', () => {
  const s = collectionSummary('2026-12-23-z', {}, { mode: 'free', now })
  assert.equal(s.execution.conclusion, 'unknown')
})

test('B8整改·日报：有调度记录但无取证材料 → not_started（A33 调度依据）', () => {
  const s = collectionSummary('2026-12-23-z', { 'schedule.json': { batch: '2026-12-23-z', status: 'scheduled' } }, { mode: 'free', now })
  assert.equal(s.execution.conclusion, 'not_started')
})

test('B8整改·日报：日采成功自动生成同源 json/md，数字真实', async t => {
  const r = await rehearsal(t, { recognize: true, id: '2026-12-23-rpt7', count: 3 })
  await r.run('apply-changes')
  const s = r.get('collection-summary')
  assert.ok(s, '日采应自动落盘 collection-summary.json')
  assert.equal(s.execution.conclusion, 'complete')
  assert.deepEqual(s.storage.countActual, { inserted: 2, filled: 1, sources: 3, products: 0 })
  const md = r.data[r.path + 'collection-summary.md']
  assert.ok(md, '日采应自动落盘 collection-summary.md')
  assert.ok(md.includes('## 用户速读'))
  assert.ok(md.includes('新增活动 2 场'))
  assert.ok(md.includes('是否真正写入：是'))
})

test('B8整改·日报：日采异常仍生成日报，保留最后阶段与原因', async t => {
  const db = await database(t)
  const before = await collectionSnapshot(db, now)
  const src = syntheticSource(2)
  const data = { 'ledger.json': { _meta: { historicalReserved: 488440 } }, 'deepseek.json': { collect: false } }
  const storage = { read: (k, f) => structuredClone(data[k] ?? f), save: (k, v) => { data[k] = JSON.parse(JSON.stringify(v)) } }
  const id = '2026-12-23-rpterr'
  const deps = { storage, clock: () => now, collect: src.collect, readArticle: src.read, delayMs: 0,
    load: () => before, activityWrite: { db, permissions: rights, atomic: true } }
  await execute(['--scan', '--batch', id, '--managed', 'x'], deps)
  // 未冻结计划即 apply-changes → 抛错；批次号已确定，日报仍须生成并记录异常。
  await assert.rejects(() => execute(['--apply-changes', '--batch', id], deps))
  const s = data['daily/' + id + '/collection-summary.json']
  assert.ok(s, '异常时也应生成日报')
  assert.equal(s.execution.conclusion, 'error')
  assert.ok(s.execution.error)
  assert.equal(s.execution.lastStage, 'scan')
})

test('B8整改·日报：成本分列，模拟与真实发送分开，无账本标未知', async t => {
  const r = await rehearsal(t, { recognize: true, id: '2026-12-23-rpt9', count: 3 })
  await r.run('apply-changes')
  const s = collectionSummary('2026-12-23-rpt9', filesOf(r), { mode: 'model', now })
  assert.equal(s.cost.basis, 'simulated-model')
  assert.equal(s.cost.realSendCalls, 0)
  assert.ok(s.cost.simulatedCalls > 0)
  assert.equal(s.cost.paidYuan, 0)          // 模拟无真实付费（事实，非冒充已核实）
  assert.equal(s.cost.actualYuan, null)     // 未结算标未知
  assert.equal(s.cost.realCloudWrites, 0)   // 内存库，无真实云写入
  const f2 = filesOf(r)
  delete f2['ledger.json']
  const s2 = collectionSummary('2026-12-23-rpt9', f2, { mode: 'model', now })
  assert.equal(s2.cost.estimateYuan, null)  // 无账本依据 → 未知，不填零冒充
  assert.equal(s2.cost.reservedYuan, null)
})

test('正式识别中断时，按同批及续轮用量恢复请求数，不补签结果或云写入', () => {
  const id = '2026-12-23-daily221500'
  const row = (suffix, stage, recheck = false) => ({
    at: new Date(now).toISOString(), reserved: 1000, usage: { input: 100, hit: 0, output: 50 },
    recognition: { batch: id + suffix, stage, recheck },
  })
  const ledger = {
    title: row('', 'title'), body: row('-r2', 'body'), repair: row('-r10', 'body', true),
    other: row('1', 'title'), badSuffix: row('-r2x', 'body'), padded: row('-r03', 'title'),
    first: row('-r1', 'body'), unrelated: { ...row('', 'title'), recognition: undefined, round: id },
  }
  const files = { 'scan.json': { batch: id, native: true, local: false }, 'ledger.json': ledger }
  for (const mode of [undefined, 'model']) {
    const s = collectionSummary(id, files, { now, mode, error: Error('EPERM') })
    assert.equal(s.execution.mode, 'model')
    assert.equal(s.execution.conclusion, 'error')
    assert.equal(s.execution.lastStage, 'scan')
    assert.equal(s.recognition.frozen, false)
    assert.equal(s.recognition.calls, 3)
    assert.equal(s.recognition.title.calls, 1)
    assert.equal(s.recognition.body.calls, 2)
    assert.equal(s.recognition.body.firstCalls, 1)
    assert.equal(s.recognition.recheck.calls, 1)
    assert.equal(s.cost.realSendCalls, 3)
    assert.equal(s.cost.estimateYuan, 0.0048) // 当日估算包括其他批次，发送数只用本批
    assert.equal(s.cost.actualYuan, null)
    assert.equal(s.cost.realCloudWrites, null)
    assert.equal(s.storage.countActual, null)
    const md = renderSummaryMd(s)
    assert.match(md, /识别结果未冻结/)
    assert.match(md, /真实发送 3 次/)
    assert.doesNotMatch(md, /免费路径|模型关闭/)
  }
  const mock = collectionSummary(id, files, { now, mode: 'mock' })
  assert.equal(mock.cost.basis, 'simulated-model')
  assert.equal(mock.cost.simulatedCalls, 3)
  assert.equal(mock.cost.realSendCalls, 0)
  assert.equal(mock.cost.realCloudWrites, 0)
  const local = collectionSummary(id, { ...files, 'scan.json': { ...files['scan.json'], local: true } }, { now })
  assert.equal(local.cost.realSendCalls, 0)
  const other = collectionSummary(id, { ...files, 'ledger.json': { other: ledger.other } }, { now })
  assert.equal(other.execution.mode, 'free')

  ledger.pending = { ...row('-r11', 'body'), usage: undefined }
  const partial = collectionSummary(id, files, { now })
  assert.equal(partial.recognition.calls, 3)
  assert.equal(partial.recognition.pending, 1)
  assert.equal(partial.cost.realSendCalls, null)
  assert.match(renderSummaryMd(partial), /未结算预留 1 笔/)
  assert.match(renderSummaryMd(partial), /真实发送 未知/)
  for (const unavailable of [null, { pending: ledger.pending }, { corrupt: { recognition: { batch: id } } }]) {
    const s = collectionSummary(id, { ...files, 'ledger.json': unavailable }, { now, mode: 'model' })
    assert.equal(s.cost.realSendCalls, null)
    assert.doesNotMatch(renderSummaryMd(s), /真实发送 0 次/)
  }
})

// ── B8 二次整改 · 独立复核复现的七问题专项回归 ──────────────────────────────

test('二次整改#1：删 change-receipts，MD 用户速读实际数标未知，不用计划兜底；三处一致', async t => {
  const r = await rehearsal(t, { recognize: true, id: '2026-12-23-fix1', count: 3 })
  await r.run('apply-changes')
  const files = filesOf(r)
  delete files['change-receipts.json']
  const s = collectionSummary('2026-12-23-fix1', files, { mode: 'model', now })
  const md = renderSummaryMd(s)
  assert.equal(s.storage.countActual, null)                 // JSON 实际未知
  assert.equal(s.execution.conclusion, 'unknown')           // 执行结论未知
  assert.ok(md.includes('实际新增活动 未知 场'), 'MD 实际数应标未知')
  assert.ok(!/实际新增活动 \d/.test(md), 'MD 不得用计划数冒充实际')
  assert.ok(md.includes('计划新增 2 场'), '计划另列且标明≠实际')
  assert.ok(md.includes('是否真正写入：未知/未写入'), 'MD 是否写入与结论一致')
})

test('二次整改#2：完整重复采集零写入，日报判 zero_write，不再报“是否真正写入：是”', async t => {
  const r = await rehearsal(t, { recognize: true, id: '2026-12-23-fix2a', count: 3 })
  await r.run('apply-changes')
  const r2 = await rehearsal(t, { recognize: true, id: '2026-12-23-fix2b', db: r.db, count: 3 })
  const res = await r2.run('apply-changes')
  assert.equal(res.writes, 0)
  const s = r2.get('collection-summary')
  assert.equal(s.execution.conclusion, 'zero_write')
  assert.deepEqual(s.storage.countActual, { inserted: 0, filled: 0, sources: 0, products: 0 })
  const md = renderSummaryMd(s)
  assert.ok(md.includes('是否真正写入：否（零写入）'), '零写入不得报“是”')
  assert.ok(!md.includes('是否真正写入：是'), 'MD 与 JSON 结论一致')
})

test('二次整改#3：用其他批次的完整材料生成本批日报 → 未知，不判 complete', async t => {
  const r = await rehearsal(t, { recognize: true, id: '2026-12-23-fix3src', count: 3 })
  await r.run('apply-changes')
  const files = filesOf(r)                                   // 材料内部自洽，批次=fix3src
  const s = collectionSummary('2026-12-23-fix3other', files, { mode: 'model', now })
  assert.equal(s.execution.conclusion, 'unknown')
  assert.equal(s.storage.status, 'unknown')
  assert.equal(s.storage.countActual, null)
  assert.ok(s.storage.reasons.some(x => /异批/.test(x)), '应标明异批材料')
})

test('二次整改#4：v2 写入成功，日报不再误报缺旧版 after.json/写入中断', async t => {
  const r = await rehearsal(t, { recognize: true, id: '2026-12-23-fix4', count: 3 })
  await r.run('apply-changes')
  const s = r.get('collection-summary')
  assert.equal(s.execution.conclusion, 'complete')
  assert.equal(s.storage.countActual.inserted, 2)
  assert.ok(!s.execution.missing.some(m => /after\.json|写入中断|receipts\.json 缺失/.test(m)),
    'v2 批次不得套用旧版缺件警示：' + JSON.stringify(s.execution.missing))
})

test('二次整改#6：collection-summary.md 经真实 store.save 保存为正常文本，非 JSON 单行串', async () => {
  const { save, root } = await import('../store.mjs')
  const { readFileSync, unlinkSync } = await import('node:fs')
  const name = 'md-format-check.md'
  const md = '# 采集日报 · 测试\n\n## 用户速读\n- 实际新增活动 2 场\n- 是否真正写入：是（回读一致）\n'
  save(name, md)
  const raw = readFileSync(new URL(name, root), 'utf8')
  unlinkSync(new URL(name, root))
  assert.ok(raw.startsWith('# 采集日报'), '应以正常 Markdown 标题开头')
  assert.ok(!raw.startsWith('"'), '不得被 JSON.stringify 加引号')
  assert.ok(raw.includes('\n- 实际新增活动 2 场'), '换行应为真实换行而非 \\n 转义')
  assert.ok(!raw.includes('\\n'), '不得含转义换行')
})

test('二次整改#7：云写入离线模拟明确 0；真实模型无证据标未知，有回执按证据计数', () => {
  const rec = { mode: 'real', summary: { calls: 3 } }
  const real = collectionSummary('2026-12-23-fix7', { 'recognition.json': rec }, { mode: 'model', now })
  assert.equal(real.cost.basis, 'real-model')
  assert.equal(real.cost.realCloudWrites, null, '真实模型无云写入证据 → 未知，不硬编码 0')
  assert.ok(/未知/.test(real.cost.cloudWriteBasis))
  const unbound = collectionSummary('2026-12-23-fix7', { 'recognition.json': rec, 'cloud-receipts.json': { confirmed: 5 } }, { mode: 'model', now })
  assert.equal(unbound.cost.realCloudWrites, null, '单个 confirmed 数字不能充当受信云回执')
  const offline = collectionSummary('2026-12-23-fix7', { 'recognition.json': { mode: 'mock', summary: { calls: 3 } } }, { mode: 'model', now })
  assert.equal(offline.cost.realCloudWrites, 0, '离线模拟 → 明确 0')
})

test('B9 · 自动日报只接受同批封签、独立回读及云回执三者一致的写入数', async t => {
  const id = '2026-12-23-daily221500'
  // 离线演练云端文件协议，所有输入由内存库与合成源产生。
  const r = await rehearsal(t, { id, count: 3 })
  await r.run('apply-changes')
  // 只在日报输入中模拟正式识别标记，写入和回读使用原始模拟批次。
  r.get('recognition').mode = 'deepseek'
  const check = r.get('change-check')
  assert.ok(check.complete && check.actual > 0)
  const cloud = { batch: id, status: 'success', planDigest: check.planDigest, receiptDigest: check.receiptDigest,
    confirmed: check.actual, readback: { confirmed: check.actual } }
  const storage = { read: k => r.data[k], save: (k, v) => { r.data[k] = v } }
  r.data[r.path + 'cloud-receipts.json'] = cloud
  const s = writeCollectionSummary(storage, id, { now: now + 1000 })
  assert.equal(s.cost.realCloudWrites, check.actual)
  assert.equal(s.cost.memoryWrites, 0)
  assert.deepEqual(s.storage.countActual, check.countActual)
  assert.equal(s.execution.conclusion, 'complete')

  const files = filesOf(r)
  function unknown(patch) {
    const summary = collectionSummary(id, { ...files, ...patch }, { now: now + 1000 })
    assert.equal(summary.cost.realCloudWrites, null)
    assert.equal(summary.storage.countActual, null)
    assert.notEqual(summary.execution.conclusion, 'complete')
    assert.match(renderSummaryMd(summary), /实际新增活动 未知/)
  }
  for (const name of ['cloud-receipts', 'change-after', 'change-receipts', 'change-check'])
    unknown({ [name + '.json']: null })
  for (const patch of [
    { batch: undefined }, { batch: id + 'x' }, { status: undefined }, { status: 'pending' }, { status: 'failed' },
    { planDigest: '' }, { receiptDigest: '' }, { readback: null }, { readback: { confirmed: 999 } },
    ...['1', -1, 0.5, 999].map(confirmed => ({ confirmed, readback: { confirmed } })),
  ]) unknown({ 'cloud-receipts.json': { ...cloud, ...patch } })
  unknown({ 'change-check.json': { ...check, countActual: { ...check.countActual, inserted: 999 } } })
  unknown({ 'change-check.json': { ...check, batch: id + 'x' } })
  unknown({ 'recognition.json': { mode: 'deepseek', batch: id + 'x' } })
  unknown({ 'change-after.json': r.before })
  const mock = collectionSummary(id, { ...files, 'recognition.json': { mode: 'mock', batch: id } }, { now })
  assert.equal(mock.cost.realCloudWrites, 0)

  const repeat = '2026-12-23-daily221501'
  const r2 = await rehearsal(t, { id: repeat, count: 0, db: r.db })
  await r2.run('apply-changes')
  r2.get('recognition').mode = 'deepseek'
  const zero = r2.get('change-check')
  assert.equal(zero.status, 'zero')
  const complete = { ...filesOf(r2), 'cloud-receipts.json': { batch: repeat, status: 'success',
    planDigest: zero.planDigest, receiptDigest: zero.receiptDigest, confirmed: 0, readback: { confirmed: 0 } } }
  const summary = collectionSummary(repeat, complete, { now })
  assert.equal(summary.cost.realCloudWrites, 0)
  assert.equal(summary.storage.status, 'zero')
  assert.equal(summary.execution.conclusion, 'no_candidates')
  delete complete['cloud-receipts.json']
  assert.equal(collectionSummary(repeat, complete, { now }).cost.realCloudWrites, null)
})

test('B9 · 正文失败或延期不退回标题判非合作，按真实 basis 网址去重待核', () => {
  const items = ['failed', 'deferred', 'excluded', 'skipped'].map((status, i) => ({
    docId: 'd' + i, url: 'https://example.test/' + i,
    title: { status: 'cached', results: [{ docId: 'd' + i, type: 'non_collab', needsBody: false,
      participants: [], announcement: 'unknown', market: 'unknown', missing: [] }] },
    body: { status },
  }))
  const id = '2026-12-23-reviews'
  const s = collectionSummary(id, {
    'recognition.json': { batch: id, mode: 'mock', items },
    'admission.json': { skipped: items.map(({url}) => ({ url })) },
    'changes.json': [{ kind: 'hold', basis: [{url: items[0].url}, {url: items[1].url}] },
      { kind: 'review_change', basis: [{url: items[2].url}] }],
  }, { now })
  assert.equal(s.decisions.nonCollab, 1)
  assert.equal(s.experience.pendingReview, 3)
})
