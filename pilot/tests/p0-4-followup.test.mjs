// P0-4 遗留四项的后续验收：日期独立核验、纯 HOLD 批次、商品待核保留、别名归一。
// 全部离线：真实调用链 + 协议校验 + PGlite 隔离库；不联网、不调用付费模型、不访问云库。
import test from 'node:test'
import assert from 'node:assert/strict'
import { database, now, rights } from '../activity-fixture.mjs'
import { collectionSnapshot } from '../collection-migration.mjs'
import { assemble, discover } from '../discover.mjs'
import { qualify, makeMatch, makeEvidence } from '../pipeline.mjs'
import { buildReviewPlan } from '../item-review.mjs'
import { buildChangePlan } from '../activity-plan.mjs'
import { executeProtectedWrite, independentReadback } from '../activity-write.mjs'
import { execute } from '../daily.mjs'
import { hash, revision } from '../store.mjs'
import { bodyInput, bindResult } from '../recognition-protocol.mjs'
import { statusFor } from '../../guide/status.js'
import { entityKey, mentionsName } from '../entities.mjs'
import { rotationQueue } from '../rotation.mjs'

const DAY = '2026-12-23'
const CHECKED = new Date(now).toISOString()
let serial = 0
const nextBatch = tag => `${DAY}-${tag}${++serial}`

function doc({ url, title, body, sourceId = 'socialbeta-index', date = DAY }) {
  return { url, title, body, public: true, date, checkedAt: CHECKED, sourceId }
}

function sc({ frag = 's1', brand, ip, roleBrand = 'brand', roleIp = 'ip', issuer = brand, issuerRefs,
  announcement = 'reported', type = 'collab', market = 'unknown', marketEvidence = [], theme = null,
  wave = null, products = [], events = [], conflicts = [], refs = [1], contextParties } = {}) {
  const participants = [
    ...(brand ? [{ name: brand, role: roleBrand, refs }] : []),
    ...(ip ? [{ name: ip, role: roleIp, refs }] : []),
  ]
  return { fragmentId: frag, type, announcement, market, participants,
    ...(contextParties ? { contextParties } : {}),
    ...(issuer ? { issuer: { name: issuer, refs: issuerRefs ?? refs } } : { issuer: null }),
    ...(theme ? { theme: { text: theme, refs } } : { theme: null }),
    wave: wave ?? null, marketEvidence, products, events, conflicts, missing: [] }
}

// 与日采相同的真实调用链：原稿 -> 协议校验 -> 组装（含独立核验）-> 准入 -> 匹配 -> 逐项审核 -> 受保护计划。
function chain(before, cases, { batch = nextBatch('fup'), covers = [], checksFor } = {}) {
  const docs = cases.map((c, i) => {
    const d = { ...doc(c), url: c.url ?? `https://socialbeta.com/campaign/${94000 + serial * 100 + i}` }
    for (const k of ['originalMetadata', 'publisher', 'notice', 'lead', 'photoDigest', 'conflict', 'omit', 'state'])
      if (c[k] !== undefined) d[k] = c[k]
    return d
  })
  const recognition = { batch, version: 1, supplement: [], items: cases.map((c, i) => {
    const d = docs[i], docId = 'd' + (i + 1), inputHash = hash(bodyInput(d))
    const bound = bindResult({ usage: {}, recognition: { stage: 'body', documents: [{ docId, key: 'k' }] },
      object: { schemaVersion: 1, stage: 'body', results: c.scenes.map(s => ({ ...s, docId })) } },
      { input: bodyInput(d), stage: 'body', key: 'k', docId })
    if (bound.reason) throw Error(`协议校验失败：${c.title} ${bound.reason}`)
    return { url: d.url, docId, version: revision(d), origin: 'live',
      body: { status: 'recognized', inputHash, ...bound } }
  }) }
  const raw = { batch, items: docs }
  const first = assemble(raw, before, null, now, { native: true, recognition })
  const checks = checksFor ? (() => {
    const items = cases.map((c, i) => checksFor(c, first.queue.find(q => q.url === docs[i].url && q.fragmentId === (c.scenes[0]?.fragmentId ?? 's1')) ?? first.queue.find(q => q.url === docs[i].url)))
      .filter(Boolean)
    return { batch, items }
  })() : undefined
  const assembled = checks ? assemble(raw, before, checks, now, { native: true, recognition }) : first
  for (const { url, fragmentId, cover } of covers) {
    const row = assembled.pool.proposed.find(p => p.url === url && (!fragmentId || p.fragmentId === fragmentId))
    if (row) row.cover = cover
  }
  const coverProofs = covers.map(({ url, version, fragmentId, cover }) =>
    ({ stage: 'new', url, version, fragmentId, cover, candidates: [{ ...cover, kind: 'article' }] }))
  const qualified = qualify(assembled.pool, before, now)
  const scan = { batch, native: true, local: false, source: hash({ before, raw }) }
  const pin = { source: hash(scan), queue: hash(assembled.queue), result: hash(recognition) }
  const evidence = makeEvidence({ ...qualified, pool: assembled.pool, review: { batch, items: [] } }, {}, now)
  const args = { batch, before, raw, recognition, checks, admission: qualified.admission, input: qualified.input,
    now, scan, pin, queue: assembled.queue, covers: coverProofs, evidence, permissions: rights,
    ...makeMatch({ input: qualified.input, admission: qualified.admission, before, checks }, now) }
  const review = buildReviewPlan(args)
  const frozen = JSON.parse(JSON.stringify({ ...args, review }))
  const plan = buildChangePlan(frozen)
  return { batch, raw, recognition, assembled, ...qualified, evidence, review, plan, frozen, args,
    matches: args.matches, changes: args.changes }
}

async function writePlan(db, before, result, extra = {}) {
  const res = await executeProtectedWrite(db, result.plan, { input: result.frozen, permissions: rights, now, ...extra })
  const rb = await independentReadback(db, result.plan, { before, receipts: res.file, now })
  const after = await collectionSnapshot(db, now)
  const added = after.items.filter(x => !before.items.some(b => b.id === x.id))
  return { res, rb, after, added }
}

// 真实日采命令链：scan -> recognize -> plan -> apply-changes，可跨日复用同一存储与隔离库。
function session(db, { data: seed = {} } = {}) {
  const data = {
    'ledger.json': { _meta: { historicalReserved: 488440 } },
    'deepseek.json': { collect: true, recognition: { titles: ['socialbeta-index'], bodies: ['socialbeta-index'] } },
    ...seed,
  }
  const storage = {
    read: (k, f) => structuredClone(data[k] ?? f),
    save: (k, v) => { data[k] = JSON.parse(JSON.stringify(v)) },
  }
  const esc = s => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  async function batchRun({ date, tag, specs, extra = [], checks, apply = false, limit }) {
    const nowMs = Date.parse(date + 'T12:00:00Z')
    const batch = `${date}-${tag}`
    const path = 'daily/' + batch + '/'
    const before = await collectionSnapshot(db, nowMs)
    const all = [...specs, ...extra]
    const byUrl = new Map(all.map(s => [s.url, s]))
    const byTitle = new Map(all.map(s => [s.title, s]))
    const read = async url => {
      if (url === 'https://socialbeta.com/campaign') {
        return '<ul>' + specs.map(s => `<li><div class="tit"><a href="${s.url}">${esc(s.title)}</a></div><div class="date">${s.date ?? date}</div></li>`).join('') + '</ul>'
      }
      const s = byUrl.get(url)
      if (!s) throw Error('无此合成页面 ' + url)
      return `<title>${esc(s.title)}｜SocialBeta</title><div class="info_cam">${s.date ?? date}</div><div class="cont_cam"><div class="content">${esc(s.body)}</div></div>`
    }
    const collect = opts => discover({ ...opts, sourceIds: ['socialbeta-index'], read, delayMs: 0 })
    const model = {
      key: () => 'fake',
      send: async (_, payload) => {
        if (!payload) return 2000000
        const request = JSON.parse(payload)
        const input = JSON.parse(request.messages[1].content)
        const results = input.documents.flatMap(d => {
          const spec = byTitle.get(d.title)
          if (!spec) throw Error('未知标题：' + d.title)
          if (input.stage === 'title')
            return [{ docId: d.docId, type: 'uncertain', participants: [], announcement: 'unknown', market: 'unknown', needsBody: true, missing: [] }]
          return spec.scenes.map(s => ({ ...s, docId: d.docId }))
        })
        return { usage: { input: 100, hit: 0, output: 50 }, rows: [{ schemaVersion: 1, stage: input.stage, results }] }
      },
    }
    const activityWrite = { db, permissions: rights, atomic: true }
    const run = (mode, ...extra) => execute(['--' + mode, '--batch', batch, ...extra], {
      storage, clock: () => nowMs, collect, readArticle: read, delayMs: 0, model, load: () => before, activityWrite,
    })
    const get = k => storage.read(path + k + '.json')
    const put = (k, v) => storage.save(path + k + '.json', v)
    const scan = await run('scan', '--managed', 'x', ...(limit ? ['--limit', String(limit)] : []))
    if (checks) {
      const queue = get('queue')
      put('checks', { batch, items: checks(specs, queue).filter(Boolean) })
    }
    const rec = await run('recognize')
    const plan = await run('plan', '--no-images')
    const applied = apply ? await run('apply-changes') : null
    return { batch, date, nowMs, before, run, get, put, scan, rec, plan, applied, path }
  }
  return { db, data, storage, batchRun }
}

// ───────────────────────────── 一、日期独立核验 ─────────────────────────────

const DATE_BODY = '新雨茶馆今日官宣携手风灯邮局推出冬雪系列。该系列陶瓷杯将于2026年12月24日在上海门店开售，单价29元。'
const DATE_SCENE = sc({
  brand: '新雨茶馆', ip: '风灯邮局', issuer: '新雨茶馆', announcement: 'claimed', market: 'cn',
  marketEvidence: [{ scope: '上海门店', refs: [2] }], theme: '冬雪系列', refs: [1],
  products: [{ name: '陶瓷杯', priceText: '29元', channel: '上海门店', method: '购买', limits: [], refs: [2] }],
  events: [{ kind: 'sale', raw: '2026年12月24日', date: '2026-12-24', scope: '陶瓷杯', refs: [2] }],
})
const DATE_OFFICIAL_URL = 'https://brand.example.org/news/20261224'
const dateChecks = (start, end) => (spec, q) => ({ url: spec.url, version: q?.version, brand: '新雨茶馆', ip_name: '风灯邮局', region: 'cn',
  official: { action: '已核官宣', name: '新雨茶馆', url: DATE_OFFICIAL_URL, date: spec.date ?? DAY,
    checkedAt: (spec.date ?? DAY) + 'T11:00:00Z', region: 'cn', quote: spec.officialQuote ?? '新雨茶馆今日官宣携手风灯邮局推出冬雪系列。',
    ...(start ? { start: { kind: 'start', url: DATE_OFFICIAL_URL, ...start } } : {}),
    ...(end ? { end: { kind: 'final', url: DATE_OFFICIAL_URL, ...end } } : {}) } })

test('日期一：模型抽取日期未独立核实不写主表/日历，已确认联名仍建基础记录', async t => {
  const db = await database(t)
  const before = await collectionSnapshot(db, now)
  const result = chain(before, [{ url: 'https://socialbeta.com/campaign/94101', title: '新雨茶馆 × 风灯邮局 冬雪系列联名',
    body: DATE_BODY, scenes: [DATE_SCENE] }], { batch: nextBatch('date1') })
  assert.equal(result.admission.items.length, 1, JSON.stringify(result.admission.skipped))
  assert.equal(result.review.summary.pass, 1, JSON.stringify(result.review.items))
  assert.equal(result.plan.operations.length, 1, JSON.stringify(result.plan.skipped))
  const op = result.plan.operations[0]
  assert.deepEqual([op.after.main.start_date, op.after.main.end_date, op.after.main.date_source, op.after.main.phase],
    [null, null, null, null])
  // 事件保留模型日期但标 pending，不冒充已核实；未定档不生成日历事件，也不用发文日冒充活动日期。
  assert.equal(result.evidence.verification[0].scenes[0].events[0].status, 'pending')
  const written = await writePlan(db, before, result)
  assert.equal(written.res.status, 'completed')
  const row = written.added[0]
  assert.deepEqual([row.start_date, row.end_date, row.date_source, row.phase], [null, null, null, null])
  assert.equal(statusFor({ ...row, date: row.pub_date }, DAY).events.length, 0)
})

test('日期二：独立核实的日期正常写入主表；引文缺年份、子串引用、单商品无 scope 不再误留 pending', async t => {
  const db = await database(t)
  const before = await collectionSnapshot(db, now)
  const fullQuote = '该系列陶瓷杯将于2026年12月24日在上海门店开售，单价29元。'
  const cases = [
    { url: 'https://socialbeta.com/campaign/94201', title: '新雨茶馆 × 风灯邮局 冬雪系列联名',
      body: DATE_BODY, scenes: [DATE_SCENE], officialQuote: fullQuote,
      start: { date: '2026-12-24', quote: fullQuote } },
    // 模型 raw 只写「12月24日」，官方引文含完整年月日：以官方引文核对年份，不因模型省略年份漏写。
    { url: 'https://socialbeta.com/campaign/94202', title: '新雨茶馆 × 风灯邮局 冬雪陶瓷杯开售',
      body: DATE_BODY,
      scenes: [{ ...DATE_SCENE, events: [{ kind: 'sale', raw: '12月24日', date: '2026-12-24', scope: '陶瓷杯', refs: [2] }] }],
      officialQuote: fullQuote, start: { date: '2026-12-24', quote: fullQuote } },
    // 官方 start 引文为正文子句（原句的一部分），仍绑定同一句与同一节点。
    { url: 'https://socialbeta.com/campaign/94203', title: '新雨茶馆 × 风灯邮局 冬雪陶瓷杯上市',
      body: DATE_BODY, scenes: [DATE_SCENE], officialQuote: fullQuote,
      start: { date: '2026-12-24', quote: '陶瓷杯将于2026年12月24日在上海门店开售' } },
    // 单商品场次，模型未给事件 scope：无跨商品歧义，可按官方明确日期写入。
    { url: 'https://socialbeta.com/campaign/94204', title: '新雨茶馆 × 风灯邮局 冬雪系列定档',
      body: DATE_BODY,
      scenes: [{ ...DATE_SCENE, events: [{ kind: 'sale', raw: '2026年12月24日', date: '2026-12-24', refs: [2] }] }],
      officialQuote: fullQuote, start: { date: '2026-12-24', quote: fullQuote } },
  ]
  const perCase = cases.map(c => chain(before, [c], {
    batch: nextBatch('date2x'),
    checksFor: (spec, q) => ({
      url: c.url, version: q?.version, brand: '新雨茶馆', ip_name: '风灯邮局', region: 'cn',
      official: { action: '已核官宣', name: '新雨茶馆', url: DATE_OFFICIAL_URL, date: DAY, checkedAt: DAY + 'T11:00:00Z',
        region: 'cn', quote: c.officialQuote, start: { kind: 'start', url: DATE_OFFICIAL_URL, ...c.start } },
    }),
  }))
  for (const [i, r] of perCase.entries()) {
    assert.equal(r.admission.items.length, 1, `${i}: ${JSON.stringify(r.admission.skipped)}`)
    assert.equal(r.review.summary.pass, 1, `${i}: ${JSON.stringify(r.review.items)}`)
    assert.equal(r.plan.operations.length, 1, `${i}: ${JSON.stringify(r.plan.skipped)}`)
    const op = r.plan.operations[0]
    assert.deepEqual([op.after.main.start_date, op.after.main.end_date, op.after.main.date_source, op.after.main.phase],
      ['2026-12-24', null, '一手公告明确日期', 'upcoming'], String(i))
    assert.equal(r.evidence.verification[0].scenes[0].events[0].status, 'valid', String(i))
  }
  const written = await writePlan(db, before, perCase[0])
  assert.equal(written.res.status, 'completed')
  assert.equal(written.added[0].start_date, '2026-12-24')
  assert.equal(written.added[0].date_source, '一手公告明确日期')
  // 官方引文仍须明确无预估措辞，且不能把未核实节点写入主表。
  const disputed = chain(before, [{ url: 'https://socialbeta.com/campaign/94209', title: '新雨茶馆 × 风灯邮局 冬雪系列预告',
    body: '新雨茶馆今日官宣携手风灯邮局推出冬雪系列。该系列陶瓷杯预计2026年12月24日在上海门店开售。',
    scenes: [{ ...DATE_SCENE, events: [{ kind: 'sale', raw: '2026年12月24日', date: '2026-12-24', scope: '陶瓷杯', refs: [2] }] }] }],
    { batch: nextBatch('date3'), checksFor: (spec, q) => ({
      url: spec.url, version: q?.version, brand: '新雨茶馆', ip_name: '风灯邮局', region: 'cn',
      official: { action: '已核官宣', name: '新雨茶馆', url: DATE_OFFICIAL_URL, date: DAY, checkedAt: DAY + 'T11:00:00Z',
        region: 'cn', quote: '新雨茶馆今日官宣携手风灯邮局推出冬雪系列。',
        start: { kind: 'start', url: DATE_OFFICIAL_URL, date: '2026-12-24', quote: '该系列陶瓷杯预计2026年12月24日在上海门店开售。' } } }) })
  assert.equal(disputed.plan.operations.length, 1, JSON.stringify(disputed.plan.skipped))
  assert.equal(disputed.plan.operations[0].after.main.start_date, null)
})

test('日期三：明确起止区间可写入，缺结束日不写长期在售，未定档仍不上日历', async t => {
  const db = await database(t)
  const before = await collectionSnapshot(db, now)
  const body = '新雨茶馆今日官宣携手风灯邮局推出冬雪系列。活动时间为2026年12月24日至2026年12月31日，上海门店联名陶瓷杯同步开售。'
  const scene = sc({ brand: '新雨茶馆', ip: '风灯邮局', issuer: '新雨茶馆', announcement: 'claimed', market: 'cn',
    marketEvidence: [{ scope: '上海门店', refs: [2] }], theme: '冬雪系列', refs: [1],
    products: [{ name: '陶瓷杯', refs: [2] }],
    events: [
      { kind: 'sale', raw: '2026年12月24日', date: '2026-12-24', scope: '陶瓷杯', refs: [2] },
      { kind: 'end', raw: '2026年12月31日', date: '2026-12-31', scope: '陶瓷杯', refs: [2] },
    ] })
  const range = '活动时间为2026年12月24日至2026年12月31日'
  const r = chain(before, [{ url: 'https://socialbeta.com/campaign/94301', title: '新雨茶馆 × 风灯邮局 冬雪系列活动期',
    body, scenes: [scene] }], { batch: nextBatch('date4'), checksFor: (spec, q) => ({
      url: spec.url, version: q?.version, brand: '新雨茶馆', ip_name: '风灯邮局', region: 'cn',
      official: { action: '已核官宣', name: '新雨茶馆', url: DATE_OFFICIAL_URL, date: DAY, checkedAt: DAY + 'T11:00:00Z',
        region: 'cn', quote: '新雨茶馆今日官宣携手风灯邮局推出冬雪系列。',
        start: { kind: 'start', url: DATE_OFFICIAL_URL, date: '2026-12-24', quote: range },
        end: { kind: 'final', url: DATE_OFFICIAL_URL, date: '2026-12-31', quote: range } } }) })
  assert.equal(r.admission.items.length, 1, JSON.stringify(r.admission.skipped))
  assert.equal(r.review.summary.pass, 1, JSON.stringify(r.review.items))
  assert.equal(r.plan.operations.length, 1, JSON.stringify(r.plan.skipped))
  const op = r.plan.operations[0]
  assert.deepEqual([op.after.main.start_date, op.after.main.end_date], ['2026-12-24', '2026-12-31'])
  assert.equal(r.evidence.verification[0].scenes[0].events.every(e => e.status === 'valid'), true)
  const written = await writePlan(db, before, r)
  assert.equal(written.res.status, 'completed')
  assert.deepEqual([written.added[0].start_date, written.added[0].end_date], ['2026-12-24', '2026-12-31'])
})

// ───────────────────────────── 二、纯 HOLD 批次 ─────────────────────────────

test('纯HOLD一：PASS/HOLD/REJECT 混合批次仅合格记录独立提交，写入与回读一致', async t => {
  const db = await database(t)
  const s = session(db)
  const date = DAY
  const specs = [
    { url: 'https://socialbeta.com/campaign/94401', title: '青禾茶社 × 星屿城 联名礼盒发布',
      body: '青禾茶社携手星屿城正式推出联名礼盒，售价39元。',
      scenes: [sc({ brand: '青禾茶社', ip: '星屿城', issuer: '青禾茶社', announcement: 'claimed',
        products: [{ name: '联名礼盒', priceText: '39元', refs: [1] }] })] },
    { url: 'https://socialbeta.com/campaign/94402', title: '南风茶社 × 雾港 联名主题活动亮相',
      body: '南风茶社携手雾港推出联名主题活动，亮相冬日现场。',
      scenes: [sc({ brand: '南风茶社', ip: '雾港', issuer: null, announcement: 'reported' })] },
    { url: 'https://socialbeta.com/campaign/94403', title: '松林茶社 × 月白 联名图鉴',
      body: '松林茶社携手月白发布联名图鉴。',
      scenes: [sc({ brand: '松林茶社', ip: '月白', issuer: '松林茶社', announcement: 'reported' })] },
  ]
  const r = await s.batchRun({ date, tag: 'mix', specs, apply: true })
  const review = r.get('review-plan'), plan = r.get('change-plan')
  assert.deepEqual([review.summary.pass, review.summary.hold, review.summary.reject], [1, 1, 1], JSON.stringify(review.items))
  assert.equal(plan.status, 'ready')
  assert.equal(plan.executable, true)
  assert.equal(plan.operations.length, 1, JSON.stringify(plan.skipped))
  assert.equal(r.applied.writes, 1)
  assert.equal(r.applied.changeStatus, 'complete')
  const after = await collectionSnapshot(db, r.nowMs)
  const added = after.items.filter(x => !r.before.items.some(b => b.id === x.id))
  assert.equal(added.length, 1)
  assert.equal(added[0].url, specs[0].url)
  assert.equal(after.relations.collab_sources.filter(x => x.collab_id === added[0].id).length, 1)
  assert.equal(r.get('change-check').complete, true)
})

test('纯HOLD二：纯 HOLD 批次保持 blocked 保护、不误报零写入、不产生错误写入，次日正常采集识别并写入', async t => {
  const db = await database(t)
  const s = session(db)
  const day1 = '2026-12-23'
  const held = { url: 'https://socialbeta.com/campaign/94501', title: '雾港茶社 × 晨星 联名主题活动',
    body: '雾港茶社携手晨星推出联名主题活动，亮相冬日现场。',
    scenes: [sc({ brand: '雾港茶社', ip: '晨星', issuer: null, announcement: 'reported' })] }
  const r1 = await s.batchRun({ date: day1, tag: 'hold', specs: [held], apply: true })
  assert.equal(r1.get('review-plan').summary.hold, 1, JSON.stringify(r1.get('review-plan').items))
  assert.equal(r1.get('change-plan').status, 'blocked')
  assert.equal(r1.get('change-plan').executable, false)
  assert.equal(r1.get('change-plan').operations.length, 0)
  assert.equal(r1.applied.writes, 0)
  assert.equal(r1.applied.changeStatus, 'plan-only')
  assert.equal(r1.get('change-receipts'), undefined)
  assert.equal(r1.get('change-after'), undefined)
  const summary1 = r1.get('collection-summary')
  assert.notEqual(summary1.execution.conclusion, 'zero_write')
  const after1 = await collectionSnapshot(db, r1.nowMs)
  assert.equal(after1.items.length, r1.before.items.length)
  assert.equal(after1.relations.collab_sources.length, r1.before.relations.collab_sources.length)

  // 次日：待核 URL 变更（标题+正文提供充分证据）后重新采读、识别并通过准入/审核/写入。
  const day2 = '2026-12-24'
  const recovered = { url: held.url, title: '雾港茶社 × 晨星 冬日联名礼盒发布',
    body: '雾港茶社携手晨星正式推出冬日联名礼盒，售价39元。',
    date: day2,
    scenes: [sc({ brand: '雾港茶社', ip: '晨星', issuer: '雾港茶社', announcement: 'claimed', theme: '冬日系列',
      products: [{ name: '冬日联名礼盒', priceText: '39元', refs: [1] }] })] }
  const r2 = await s.batchRun({ date: day2, tag: 'next', specs: [recovered], apply: true })
  assert.equal(r2.get('review-plan').summary.pass, 1, JSON.stringify(r2.get('review-plan').items))
  assert.equal(r2.get('change-plan').executable, true)
  assert.equal(r2.get('change-plan').operations.length, 1, JSON.stringify(r2.get('change-plan').skipped))
  assert.equal(r2.applied.writes, 1)
  assert.equal(r2.applied.changeStatus, 'complete')
  const after2 = await collectionSnapshot(db, r2.nowMs)
  const added = after2.items.filter(x => !r2.before.items.some(b => b.id === x.id))
  assert.equal(added.length, 1)
  assert.equal(added[0].url, held.url)
  assert.equal(added[0].title, recovered.title)
  assert.equal(after2.relations.collab_sources.filter(x => x.collab_id === added[0].id).length, 1)

  // 纯 HOLD 待办未丢失：轮转记录保留该链接，供后续变化或到期复读。
  const rotation = s.storage.read('rotation-managed-active.json')
  const urls = [...(rotation?.seen ?? []), ...(rotation?.waiting ?? [])].map(x => x.url)
  assert.ok(urls.includes(held.url))
})

test('纯HOLD三：纯 HOLD 不阻碍次日其他合格活动；无变化空批次正确完成只读回查', async t => {
  const db = await database(t)
  const s = session(db)
  const day1 = '2026-12-23'
  const held = { url: 'https://socialbeta.com/campaign/94601', title: '南风茶社 × 雾港 联名主题活动',
    body: '南风茶社携手雾港推出联名主题活动，亮相冬日现场。',
    scenes: [sc({ brand: '南风茶社', ip: '雾港', issuer: null, announcement: 'reported' })] }
  const r1 = await s.batchRun({ date: day1, tag: 'hold2', specs: [held], apply: true })
  assert.equal(r1.get('change-plan').status, 'blocked')
  assert.equal(r1.applied.writes, 0)

  const day2 = '2026-12-24'
  const good = { url: 'https://socialbeta.com/campaign/94602', title: '青禾咖啡 × 云朵剧场 联名礼盒发布',
    body: '青禾咖啡携手云朵剧场正式推出联名礼盒，售价29元。', date: day2,
    scenes: [sc({ brand: '青禾咖啡', ip: '云朵剧场', issuer: '青禾咖啡', announcement: 'claimed',
      products: [{ name: '联名礼盒', priceText: '29元', refs: [1] }] })] }
  const r2 = await s.batchRun({ date: day2, tag: 'good', specs: [good], apply: true })
  assert.equal(r2.get('change-plan').operations.length, 1, JSON.stringify(r2.get('change-plan').skipped))
  assert.equal(r2.applied.writes, 1)
  const after2 = await collectionSnapshot(db, r2.nowMs)
  const added = after2.items.filter(x => !r2.before.items.some(b => b.id === x.id))
  assert.deepEqual(added.map(x => x.url), [good.url])

  // 相同材料重放：无新增候选/无变更，仍完成零写入只读回查并标记 zero。
  const day3 = '2026-12-25'
  const r3 = await s.batchRun({ date: day3, tag: 'empty', specs: [good], apply: true })
  assert.equal(r3.scan.received, 0)
  assert.equal(r3.scan.noNewCandidates, true)
  assert.equal(r3.get('change-plan').operations.length, 0)
  assert.equal(r3.get('change-plan').executable, true)
  assert.equal(r3.applied.writes, 0)
  assert.ok(['zero', 'complete'].includes(r3.applied.changeStatus))
  assert.equal(r3.get('change-check').complete, true)
  assert.equal(r3.get('change-check').actual, 0)
  assert.ok(['zero_write', 'no_candidates'].includes(r3.get('collection-summary').execution.conclusion))
})

// ───────────────────────────── 三、商品/价格/渠道待核 ─────────────────────────────

test('商品待核一：商品、价格、渠道缺失或待核不阻断基础记录，信息与原始证据完整保留供后续核验', async t => {
  const db = await database(t)
  const s = session(db)
  const specs = [
    { url: 'https://socialbeta.com/campaign/94701', title: '青禾茶社 × 星屿城 联名礼盒开售',
      body: '青禾茶社携手星屿城正式推出联名礼盒，售价39元，上海门店有售。',
      scenes: [sc({ brand: '青禾茶社', ip: '星屿城', issuer: '青禾茶社', announcement: 'claimed', market: 'cn',
        marketEvidence: [{ scope: '上海门店', refs: [1] }],
        products: [{ name: '联名礼盒', priceText: '39元', channel: '上海门店', method: '购买', limits: [], refs: [1] }] })] },
    { url: 'https://socialbeta.com/campaign/94702', title: '南风茶社 × 雾港 联名杯套上新',
      body: '南风茶社携手雾港正式推出联名杯套。',
      scenes: [sc({ brand: '南风茶社', ip: '雾港', issuer: '南风茶社', announcement: 'claimed',
        products: [{ name: '联名杯套', refs: [1] }] })] },
    { url: 'https://socialbeta.com/campaign/94703', title: '松林茶社 × 月白 联名预告',
      body: '松林茶社发布与月白的联名预告，尚未定档。',
      scenes: [sc({ brand: '松林茶社', ip: '月白', issuer: '松林茶社', announcement: 'claimed' })] },
    { url: 'https://socialbeta.com/campaign/94704', title: '星河茶社 × 云岛 联名 XR 眼镜开售',
      body: '星河茶社携手云岛正式推出联名 XR 眼镜，售价999元，线上商城有售。',
      scenes: [sc({ brand: '星河茶社', ip: '云岛', issuer: '星河茶社', announcement: 'claimed',
        products: [{ name: 'XR 眼镜', priceText: '999元', channel: '线上商城', refs: [1] }] })] },
  ]
  const r = await s.batchRun({ date: DAY, tag: 'prod', specs, apply: true })
  const review = r.get('review-plan'), plan = r.get('change-plan')
  assert.equal(review.summary.pass, 4, JSON.stringify(review.items))
  assert.equal(plan.operations.length, 4, JSON.stringify(plan.skipped))
  const op1 = plan.operations.find(o => o.source.original_url === specs[0].url)
  assert.equal(op1.after.products.length, 0)
  assert.equal(op1.pending.length, 1)
  const pending = op1.pending[0]
  assert.deepEqual([pending.name, pending.priceText, pending.channel, pending.method, pending.limits],
    ['联名礼盒', '39元', '上海门店', '购买', []])
  assert.deepEqual(pending.refs, [1])
  assert.ok(pending.sources.some(s => s.url === specs[0].url && s.version && s.fragmentId === 's1'))
  // 缺价格/渠道的商品同样保留，不阻断建档。
  const op2 = plan.operations.find(o => o.source.original_url === specs[1].url)
  assert.equal(op2.after.products.length, 0)
  assert.deepEqual([op2.pending[0].name, op2.pending[0].priceText, op2.pending[0].channel], ['联名杯套', null, null])
  // 无商品字段的预告照常建档。
  const op3 = plan.operations.find(o => o.source.original_url === specs[2].url)
  assert.deepEqual([op3.after.products, op3.pending], [[], []])
  // 商品名保留原始大小写，不因归一化丢失信息。
  const op4 = plan.operations.find(o => o.source.original_url === specs[3].url)
  assert.deepEqual([op4.pending[0].name, op4.pending[0].priceText, op4.pending[0].channel], ['XR 眼镜', '999元', '线上商城'])
  assert.equal(r.applied.writes, 4)
  const after = await collectionSnapshot(db, r.nowMs)
  const added = after.items.filter(x => !r.before.items.some(b => b.id === x.id))
  assert.equal(added.length, 4)
  assert.equal(after.relations.collab_products.length, 0)
  // 写后操作记录仍保留待核商品、原句引用与来源，供后续独立核验。
  const row1 = added.find(x => x.url === specs[0].url)
  const recorded = after.relations.collection_operations.find(x => x.collab_id === row1.id)
  assert.ok(recorded?.changes?.pending?.length)
  const kept = recorded.changes.pending[0]
  assert.deepEqual([kept.name, kept.priceText, kept.channel, kept.refs], ['联名礼盒', '39元', '上海门店', [1]])
  assert.deepEqual([row1.brand, row1.ip_name, row1.region], ['青禾茶社', '星屿城', 'cn'])
})

test('商品待核二：同篇多场商品/价格/渠道不串用，也不因商品待核降为 HOLD', async t => {
  const db = await database(t)
  const before = await collectionSnapshot(db, now)
  const body = '灯塔茶社携手雨城正式公布联名礼盒，售价39元，杭州门店有售。\n星岛携手月白茶坊正式公布联名杯套，售价29元，北京门店有售。'
  const cases = [{ url: 'https://socialbeta.com/campaign/94801', title: '灯塔茶社雨城与星岛月白茶坊联名商品', body,
    scenes: [
      sc({ frag: 's1', brand: '灯塔茶社', ip: '雨城', issuer: '灯塔茶社', announcement: 'claimed', refs: [1],
        products: [{ name: '联名礼盒', priceText: '39元', channel: '杭州门店', refs: [1] }],
        market: 'cn', marketEvidence: [{ scope: '杭州门店', refs: [1] }] }),
      sc({ frag: 's2', brand: '星岛', ip: '月白茶坊', issuer: '星岛', announcement: 'claimed', refs: [2],
        products: [{ name: '联名杯套', priceText: '29元', channel: '北京门店', refs: [2] }],
        market: 'cn', marketEvidence: [{ scope: '北京门店', refs: [2] }] }),
    ] }]
  const r = chain(before, cases, { batch: nextBatch('prod2') })
  assert.equal(r.review.summary.pass, 2, JSON.stringify(r.review.items))
  assert.equal(r.plan.operations.length, 2, JSON.stringify(r.plan.skipped))
  const op1 = r.plan.operations.find(o => o.source.fragment_id === 's1')
  const op2 = r.plan.operations.find(o => o.source.fragment_id === 's2')
  assert.deepEqual(op1.pending.map(p => [p.name, p.priceText, p.channel, p.refs]), [['联名礼盒', '39元', '杭州门店', [1]]])
  assert.deepEqual(op2.pending.map(p => [p.name, p.priceText, p.channel, p.refs]), [['联名杯套', '29元', '北京门店', [2]]])
  assert.deepEqual(op1.after.sources[0].evidence.quotes, [[1, '灯塔茶社携手雨城正式公布联名礼盒，售价39元，杭州门店有售。']])
  assert.deepEqual(op2.after.sources[0].evidence.quotes, [[2, '星岛携手月白茶坊正式公布联名杯套，售价29元，北京门店有售。']])
  const written = await writePlan(db, before, r)
  assert.equal(written.res.status, 'completed')
  assert.equal(written.rb.ok, true)
  assert.equal(written.added.length, 2)
  assert.equal(written.after.relations.collab_products.length, 0)
})

// ───────────────────────────── 四、别名差异归一 ─────────────────────────────

test('别名一：喜羊羊和/与灰太狼、PHANTACI/PHANTACi、POP MART/POPMART 归一后同场归并沿用原ID并保留来源', async t => {
  const db = await database(t)
  const s = session(db)
  const seed = [
    { url: 'https://socialbeta.com/campaign/94901', title: '三全 × 喜羊羊与灰太狼 汤圆联名发布',
      body: '三全携手喜羊羊与灰太狼正式推出联名汤圆。',
      scenes: [sc({ brand: '三全', ip: '喜羊羊与灰太狼', issuer: '三全', announcement: 'claimed', theme: '汤圆',
        products: [{ name: '联名汤圆', refs: [1] }] })] },
    { url: 'https://socialbeta.com/campaign/94902', title: 'PHANTACi × 云茶 奶茶鞋款联名发布',
      body: 'PHANTACi 携手云茶正式推出联名奶茶鞋款，上海快闪同步开启。',
      scenes: [sc({ brand: 'PHANTACi', ip: '云茶', issuer: 'PHANTACi', announcement: 'claimed', theme: '奶茶鞋款',
        products: [{ name: '联名奶茶鞋款', refs: [1] }] })] },
    { url: 'https://socialbeta.com/campaign/94903', title: 'POP MART × 星屿城 潮玩联名系列发布',
      body: 'POP MART 携手星屿城正式推出潮玩系列联名。',
      scenes: [sc({ brand: 'POP MART', ip: '星屿城', issuer: 'POP MART', announcement: 'claimed', theme: '潮玩系列',
        products: [{ name: '潮玩联名系列', refs: [1] }] })] },
  ]
  const r1 = await s.batchRun({ date: DAY, tag: 'alias1', specs: seed, apply: true })
  assert.equal(r1.get('change-plan').operations.length, 3, JSON.stringify(r1.get('change-plan').skipped))
  assert.equal(r1.applied.writes, 3)
  const after1 = await collectionSnapshot(db, r1.nowMs)
  const ids = Object.fromEntries(seed.map(x => [x.url, after1.items.find(r => r.url === x.url)?.id]))
  assert.ok(ids[seed[0].url] && ids[seed[1].url] && ids[seed[2].url])

  const follow = [
    { url: 'https://socialbeta.com/campaign/94911', title: '三全 喜羊羊和灰太狼 汤圆联名礼盒',
      body: '三全携手喜羊羊和灰太狼推出汤圆联名礼盒。',
      scenes: [sc({ brand: '三全', ip: '喜羊羊和灰太狼', issuer: '三全', announcement: 'claimed', theme: '汤圆',
        products: [{ name: '汤圆联名礼盒', refs: [1] }] })] },
    { url: 'https://socialbeta.com/campaign/94912', title: 'PHANTACI 云茶 奶茶鞋款联名上新',
      body: 'PHANTACI 携手云茶推出奶茶鞋款联名。',
      scenes: [sc({ brand: 'PHANTACI', ip: '云茶', issuer: 'PHANTACI', announcement: 'claimed', theme: '奶茶鞋款',
        products: [{ name: '奶茶鞋款', refs: [1] }] })] },
    { url: 'https://socialbeta.com/campaign/94913', title: 'POPMART 星屿城 潮玩系列联名上新',
      body: 'POPMART 携手星屿城推出潮玩系列联名。',
      scenes: [sc({ brand: 'POPMART', ip: '星屿城', issuer: 'POPMART', announcement: 'claimed', theme: '潮玩系列',
        products: [{ name: '潮玩系列', refs: [1] }] })] },
  ]
  const r2 = await s.batchRun({ date: DAY, tag: 'alias2', specs: follow, apply: true })
  const review = r2.get('review-plan'), plan = r2.get('change-plan')
  assert.equal(review.summary.pass, 3, JSON.stringify(review.items))
  assert.ok(review.items.every(i => i.code !== 'alias-variant'), JSON.stringify(review.items))
  assert.equal(plan.operations.length, 3, JSON.stringify(plan.skipped))
  assert.ok(plan.operations.every(o => o.kind === 'append'), JSON.stringify(plan.operations.map(o => [o.kind, o.target])))
  assert.deepEqual(plan.operations.map(o => o.target.collab_id).sort(), Object.values(ids).sort())
  assert.equal(r2.applied.writes, 3)
  const after2 = await collectionSnapshot(db, r2.nowMs)
  assert.equal(after2.items.length, after1.items.length)
  // 来源保留：每个既有活动新增一条来源，原 ID 不变；主体名保持既有规范写法。
  for (const [i, url] of [seed[0].url, seed[1].url, seed[2].url].entries()) {
    const id = ids[url]
    assert.equal(after2.relations.collab_sources.filter(x => x.collab_id === id).length, 2)
    assert.ok(after2.relations.collab_sources.filter(x => x.collab_id === id).some(x => x.original_url === follow[i].url))
  }
  assert.equal(after2.items.find(x => x.id === ids[seed[0].url]).ip_name, '喜羊羊与灰太狼')
  assert.equal(after2.items.find(x => x.id === ids[seed[1].url]).brand, 'PHANTACi')
  // 实体未重复新增
  const names = after2.relations.entities.map(e => e.canonical_name)
  assert.equal(names.filter(n => n === '喜羊羊与灰太狼').length, 1)
  assert.equal(names.filter(n => /^phantaci$/i.test(n)).length, 1)
  assert.equal(names.filter(n => /^pop ?mart$/i.test(n) || n === '泡泡玛特').length, 1)
  // 相同材料重放：unchanged，不重复刷版本、不重复补来源。
  const r3 = await s.batchRun({ date: DAY, tag: 'alias3', specs: follow, apply: true })
  assert.equal(r3.scan.received, 0)
  assert.equal(r3.get('change-plan').operations.length, 0)
  assert.equal(r3.applied.writes, 0)
  const after3 = await collectionSnapshot(db, r3.nowMs)
  assert.equal(after3.relations.collab_sources.length, after2.relations.collab_sources.length)
  assert.equal(after3.relations.collection_activities.find(a => a.collab_id === ids[seed[0].url]).revision, 2)
})

test('别名二：同一主体不同联名正常新增，不因名称相似误合并；主表使用既有规范名', async t => {
  const db = await database(t)
  const before = await collectionSnapshot(db, now)
  const seed = chain(before, [{ url: 'https://socialbeta.com/campaign/95001', title: '三全 × 喜羊羊与灰太狼 汤圆联名发布',
    body: '三全携手喜羊羊与灰太狼正式推出联名汤圆。',
    scenes: [sc({ brand: '三全', ip: '喜羊羊与灰太狼', issuer: '三全', announcement: 'claimed', theme: '汤圆',
      products: [{ name: '联名汤圆', refs: [1] }] })] }], { batch: nextBatch('aliasnew1') })
  const w1 = await writePlan(db, before, seed)
  assert.equal(w1.res.status, 'completed')
  const after1 = await collectionSnapshot(db, now)
  const oldId = w1.res.receipts[0].collab_id

  // 同主体不同企划：不同主题，必须新增而非合并。
  const distinct = chain(after1, [{ url: 'https://socialbeta.com/campaign/95002', title: '三全 喜羊羊和灰太狼 粽子联名发布',
    body: '三全携手喜羊羊和灰太狼正式推出粽子联名。',
    scenes: [sc({ brand: '三全', ip: '喜羊羊和灰太狼', issuer: '三全', announcement: 'claimed', theme: '粽子',
      products: [{ name: '联名粽子', refs: [1] }] })] }], { batch: nextBatch('aliasnew2') })
  assert.equal(distinct.review.items[0].status, 'PASS', JSON.stringify(distinct.review.items))
  assert.equal(distinct.plan.operations.length, 1, JSON.stringify(distinct.plan.skipped))
  const op = distinct.plan.operations[0]
  assert.equal(op.kind, 'split')
  assert.equal(op.after.main.ip_name, '喜羊羊与灰太狼')
  assert.equal(op.after.main.brand, '三全')
  const w2 = await writePlan(db, after1, distinct)
  assert.equal(w2.res.status, 'completed')
  assert.equal(w2.added.length, 1)
  assert.equal(w2.added[0].ip_name, '喜羊羊与灰太狼')
  assert.equal(w2.after.items.find(x => x.id === oldId).ip_name, '喜羊羊与灰太狼')
  assert.equal(w2.after.relations.collab_sources.filter(x => x.collab_id === oldId).length, 1)

  // 不同合作方组合：只共享一个主体不能挂到旧活动。
  const other = chain(w2.after, [{ url: 'https://socialbeta.com/campaign/95003', title: '百果园 × 喜羊羊和灰太狼 联名发布',
    body: '百果园携手喜羊羊和灰太狼正式推出联名礼盒。',
    scenes: [sc({ brand: '百果园', ip: '喜羊羊和灰太狼', issuer: '百果园', announcement: 'claimed',
      products: [{ name: '联名礼盒', refs: [1] }] })] }], { batch: nextBatch('aliasnew3') })
  assert.equal(other.review.items[0].status, 'PASS', JSON.stringify(other.review.items))
  assert.equal(other.plan.operations.length, 1, JSON.stringify(other.plan.skipped))
  const opOther = other.plan.operations[0]
  assert.equal(opOther.after.main.brand, '百果园')
  assert.equal(opOther.after.main.ip_name, '喜羊羊与灰太狼')
  assert.notEqual(opOther.after.main.ip_name, null)
})

test('别名三：真实歧义/未审别名/同名多实体仍 HOLD，不因归一放行', async t => {
  const db = await database(t)
  // 给已有实体挂一条未审别名：新稿使用该写法时仍须 HOLD alias-variant。
  const before = await collectionSnapshot(db, now)
  const seed = chain(before, [{ url: 'https://socialbeta.com/campaign/95101', title: 'PHANTACi × 云茶 奶茶鞋款联名发布',
    body: 'PHANTACi 携手云茶正式推出联名奶茶鞋款。',
    scenes: [sc({ brand: 'PHANTACi', ip: '云茶', issuer: 'PHANTACi', announcement: 'claimed', theme: '奶茶鞋款',
      products: [{ name: '联名奶茶鞋款', refs: [1] }] })] }], { batch: nextBatch('aliasamb1') })
  const w = await writePlan(db, before, seed)
  assert.equal(w.res.status, 'completed')
  const entity = w.after.relations.entities.find(e => e.canonical_name === 'PHANTACi')
  assert.ok(entity)
  await db.query(`INSERT INTO public.entity_aliases(entity_id,alias,normalized,scope,origin,state)
    VALUES($1,$2,$3,'','review','pending')`, [entity.entity_id, 'PHANTACI', 'phantaci'])
  const after1 = await collectionSnapshot(db, now)
  const pending = chain(after1, [{ url: 'https://socialbeta.com/campaign/95102', title: 'PHANTACI 云茶 奶茶鞋款联名上新',
    body: 'PHANTACI 携手云茶推出奶茶鞋款联名。',
    scenes: [sc({ brand: 'PHANTACI', ip: '云茶', issuer: 'PHANTACI', announcement: 'claimed', theme: '奶茶鞋款',
      products: [{ name: '奶茶鞋款', refs: [1] }] })] }], { batch: nextBatch('aliasamb2') })
  const item = pending.review.items[0]
  assert.deepEqual([item.status, item.code], ['HOLD', 'alias-variant'], JSON.stringify(item))
  assert.equal(pending.plan.operations.length, 0)
  // 同名多实体：同一身份键对应两个实体，仍 HOLD alias-variant。
  const dbMulti = await database(t)
  await dbMulti.query(`INSERT INTO public.entities(entity_id,canonical_name,kind,scope) VALUES
    ('e-dup-1','A-B','brand','文具'),('e-dup-2','AB','brand','餐饮')`)
  const multi = await collectionSnapshot(dbMulti, now)
  const rMulti = chain(multi, [{ url: 'https://socialbeta.com/campaign/95103', title: 'A.B 携手 品牌A 联名礼盒',
    body: 'A.B 携手 品牌A 推出联名礼盒。',
    scenes: [sc({ brand: 'A.B', ip: '品牌A', issuer: 'A.B', announcement: 'claimed', products: [{ name: '联名礼盒', refs: [1] }] })] }],
  { batch: nextBatch('aliasamb3') })
  const multiItem = rMulti.review.items.find(i => i.url?.includes('95103'))
  assert.deepEqual([multiItem?.status, multiItem?.code], ['HOLD', 'alias-variant'], JSON.stringify(rMulti.review.items))
})


test('纯HOLD四：HOLD 稿件掉出列表后仍按到期低频续查，不永久丢失待办', async t => {
  const db = await database(t)
  const s = session(db)
  const urlA = 'https://socialbeta.com/campaign/94551'
  const held = { url: urlA, title: '雾港茶社 × 晨星 联名主题活动',
    body: '雾港茶社携手晨星推出联名主题活动，亮相冬日现场。',
    scenes: [sc({ brand: '雾港茶社', ip: '晨星', issuer: null, announcement: 'reported' })] }
  const r1 = await s.batchRun({ date: '2026-12-23', tag: 'stale1', specs: [held], apply: true })
  assert.equal(r1.get('change-plan').status, 'blocked')
  const good = { url: 'https://socialbeta.com/campaign/94552', title: '青禾咖啡 × 云朵剧场 联名礼盒发布',
    body: '青禾咖啡携手云朵剧场正式推出联名礼盒，售价29元。', date: '2026-12-24',
    scenes: [sc({ brand: '青禾咖啡', ip: '云朵剧场', issuer: '青禾咖啡', announcement: 'claimed',
      products: [{ name: '联名礼盒', priceText: '29元', refs: [1] }] })] }
  // 次日列表已掉榜：不足 3 天不重复读取，也不阻塞新稿写入。
  const r2 = await s.batchRun({ date: '2026-12-24', tag: 'stale2', specs: [good], extra: [held], apply: true })
  assert.equal(r2.get('raw').items.some(x => x.url === urlA), false)

  assert.equal(r2.get('change-plan').operations.length, 1, JSON.stringify(r2.get('change-plan').skipped))
  assert.equal(r2.applied.writes, 1)
  // 第 4 日（间隔 3 天）：掉榜旧线索按网址重新取证，材料充分后恢复入库。
  const recovered = { url: urlA, title: '雾港茶社 × 晨星 冬日联名礼盒发布',
    body: '雾港茶社携手晨星正式推出冬日联名礼盒，售价39元。', date: '2026-12-26',
    scenes: [sc({ brand: '雾港茶社', ip: '晨星', issuer: '雾港茶社', announcement: 'claimed', theme: '冬日系列',
      products: [{ name: '冬日联名礼盒', priceText: '39元', refs: [1] }] })] }
  const r4 = await s.batchRun({ date: '2026-12-26', tag: 'stale4', specs: [good], extra: [recovered], apply: true })
  assert.equal(r4.get('raw').items.some(x => x.url === urlA), true, '掉榜待核应重新取证')
  assert.equal(r4.get('review-plan').summary.pass, 1, JSON.stringify(r4.get('review-plan').items))
  assert.equal(r4.get('change-plan').operations.length, 1, JSON.stringify(r4.get('change-plan').skipped))
  assert.equal(r4.applied.writes, 1)
  const after = await collectionSnapshot(db, r4.nowMs)
  assert.equal(after.items.filter(x => x.url === urlA).length, 1)
  assert.equal(after.items.find(x => x.url === urlA).title, recovered.title)
})

test('别名四：已核准实体别名复用为同主体，未核准别名仍待核', async t => {
  const db = await database(t)
  const s = session(db)
  const seed = { url: 'https://socialbeta.com/campaign/95201', title: '三全 × 喜羊羊与灰太狼 汤圆联名发布',
    body: '三全携手喜羊羊与灰太狼正式推出联名汤圆。',
    scenes: [sc({ brand: '三全', ip: '喜羊羊与灰太狼', issuer: '三全', announcement: 'claimed', theme: '汤圆',
      products: [{ name: '联名汤圆', refs: [1] }] })] }
  const r1 = await s.batchRun({ date: DAY, tag: 'aliasok1', specs: [seed], apply: true })
  assert.equal(r1.applied.writes, 1)
  const after1 = await collectionSnapshot(db, r1.nowMs)
  const old = after1.items.find(x => x.url === seed.url)
  const entity = after1.relations.entities.find(e => e.canonical_name === '喜羊羊与灰太狼')
  await db.query(`INSERT INTO public.entity_aliases(entity_id,alias,normalized,scope,origin,state)
    VALUES($1,'小羊','小羊','','review','approved')`, [entity.entity_id])
  const aliasDoc = { url: 'https://socialbeta.com/campaign/95202', title: '三全 小羊 汤圆联名礼盒上新',
    body: '三全携手小羊推出汤圆联名礼盒。',
    scenes: [sc({ brand: '三全', ip: '小羊', issuer: '三全', announcement: 'claimed', theme: '汤圆',
      products: [{ name: '汤圆联名礼盒', refs: [1] }] })] }
  const r2 = await s.batchRun({ date: DAY, tag: 'aliasok2', specs: [aliasDoc], apply: true })
  assert.equal(r2.get('review-plan').summary.pass, 1, JSON.stringify(r2.get('review-plan').items))
  assert.equal(r2.get('change-plan').operations.length, 1, JSON.stringify(r2.get('change-plan').skipped))
  const op = r2.get('change-plan').operations[0]
  assert.deepEqual([op.kind, op.target.collab_id], ['append', old.id])
  assert.equal(r2.applied.writes, 1)
  const after2 = await collectionSnapshot(db, r2.nowMs)
  assert.equal(after2.relations.collab_sources.filter(x => x.collab_id === old.id).length, 2)
  assert.equal(after2.relations.entities.filter(e => e.canonical_name === '喜羊羊与灰太狼').length, 1)
  // 未核准的同义别名：仍 HOLD alias-variant，不自动归并。
  await db.query(`UPDATE public.entity_aliases SET state='pending' WHERE alias='小羊'`)
  const pendingDoc = { ...aliasDoc, url: 'https://socialbeta.com/campaign/95203', title: '三全 小羊 汤圆联名返场',
    body: '三全携手小羊推出汤圆联名。' }
  const r3 = await s.batchRun({ date: DAY, tag: 'aliasok3', specs: [pendingDoc], apply: true })
  assert.equal(r3.get('change-plan').operations.length, 0)
  const pendingItem = r3.get('review-plan').items.find(i => i.url === pendingDoc.url)
  assert.deepEqual([pendingItem?.status, pendingItem?.code], ['HOLD', 'alias-variant'], JSON.stringify(r3.get('review-plan').items))
})

test('别名五：实体键只归一写法差异，不把词内连接字或不同名拼接误合并', () => {
  const key = name => entityKey(name)
  assert.equal(key('喜羊羊和灰太狼'), key('喜羊羊与灰太狼'))
  assert.equal(key('喜羊羊与灰太狼'), key('《喜羊羊与灰太狼》'))
  assert.equal(key('ＰＯＰ　ＭＡＲＴ'), key('POPMART'))
  assert.equal(key('PHANTACi'), key('PHANTACI'))
  assert.notEqual(key('和平精英'), key('平精英'))
  assert.notEqual(key('光与夜之恋'), key('光夜之恋'))
  assert.notEqual(key('喜羊羊与灰太狼'), key('喜羊羊灰太狼'))
  assert.equal(mentionsName('三全携手喜羊羊和灰太狼推出联名汤圆。', '喜羊羊与灰太狼'), true)
  assert.equal(mentionsName('三全推出联名汤圆。', '喜羊羊与灰太狼'), false)
})


// ─────────────────────── 审查整改一：否定/未确认语义 ───────────────────────

test('审查整改一：明确否认、未正式确认、否定游戏要素与内部快闪不误收；局部否定不误伤真实联名', async t => {
  const db = await database(t)
  const before = await collectionSnapshot(db, now)
  const negatives = [
    ['传言不实', '青禾茶社携手雾港发布联名礼盒的传言不属实。'],
    ['尚未正式确认', '青禾茶社携手雾港推出联名礼盒，双方尚未正式确认此次合作。'],
    ['否定游戏要素', '青禾茶社与雾港官宣联动，将同步开放账号互通，不涉及联动玩法、皮肤。'],
    ['内部快闪', '青禾茶社携手雾港推出联动主题快闪，仅供内部展示，不对外开放，不能入场体验。'],
  ]
  for (const [name, body] of negatives) {
    const r = chain(before, [{ url: `https://socialbeta.com/campaign/${97000 + serial}`, title: `${name}联名`,
      body, scenes: [sc({ brand: '青禾茶社', ip: '雾港', issuer: '青禾茶社', announcement: 'claimed', theme: '联名礼盒',
        products: [{ name: '联名礼盒', refs: [1] }] })] }], { batch: nextBatch('negfix') })
    assert.equal(r.plan.operations.length, 0, `${name}: ${JSON.stringify(r.plan.operations)}`)
    assert.equal(r.changes.some(c => ['create', 'append', 'split'].includes(c.kind)), false, name)
    assert.equal(r.review.items.some(i => i.status === 'PASS'), false, name)
  }
  const positives = [
    ['商品合作含局部否定', '青禾茶社携手雾港正式推出联名礼盒，未公布价格，不涉及游戏联动玩法。',
      [sc({ brand: '青禾茶社', ip: '雾港', issuer: '青禾茶社', announcement: 'claimed',
        products: [{ name: '联名礼盒', refs: [1] }] })], 'verified-offering'],
    ['主题快闪含否定皮肤', '青禾茶社携手雾港正式推出联名主题快闪，可现场打卡体验，不涉及游戏联动皮肤。',
      [sc({ brand: '青禾茶社', ip: '雾港', issuer: '青禾茶社', announcement: 'claimed', theme: '冬雪快闪' })], 'themed-experience'],
    ['没有价格且不涉及实体商品', '青禾茶社携手雾港正式推出联名主题快闪，可入场体验，没有价格信息，不涉及实体商品。',
      [sc({ brand: '青禾茶社', ip: '雾港', issuer: '青禾茶社', announcement: 'claimed', theme: '冬雪快闪' })], 'themed-experience'],
    ['游戏合作含否定互通', '青禾茶社与雾港官宣联动，开放联动玩法与限定角色，不涉及账号互通。',
      [sc({ brand: '青禾茶社', ip: '雾港', issuer: '青禾茶社', announcement: 'claimed' })], 'game-collab'],
  ]
  for (const [name, body, scenes, code] of positives) {
    const r = chain(before, [{ url: `https://socialbeta.com/campaign/${97100 + serial}`, title: `${name}联名`,
      body, scenes }], { batch: nextBatch('negok') })
    assert.equal(r.plan.operations.length, 1, `${name}: ${JSON.stringify(r.admission.skipped)} ${JSON.stringify(r.review.items)}`)
    assert.equal(r.review.items[0]?.status, 'PASS', `${name}: ${JSON.stringify(r.review.items)}`)
    assert.equal(r.review.items[0]?.code, code, name)
  }
})

// ─────────────────────── 审查整改二：取消/撤回范围 ───────────────────────

test('审查整改二：整场取消暂停本场；局部抽奖取消、否认取消传言、延期与售罄不误暂停', async t => {
  const db = await database(t)
  const before = await collectionSnapshot(db, now)
  const aBody = '青禾茶社携手雾港正式推出冬雪系列联名礼盒。'
  const A = { url: 'https://socialbeta.com/campaign/97201', title: '青禾茶社 × 雾港 冬雪系列联名礼盒', body: aBody,
    scenes: [sc({ brand: '青禾茶社', ip: '雾港', issuer: '青禾茶社', announcement: 'claimed', theme: '冬雪系列',
      products: [{ name: '联名礼盒', refs: [1] }] })] }
  const cases = [
    ['整场取消', '青禾茶社与雾港冬雪系列联名礼盒已取消。', 0],
    ['局部抽奖取消', '青禾茶社与雾港冬雪系列联名抽奖活动已取消，商品照常发售。', 1],
    ['局部赠品取消', '青禾茶社与雾港冬雪系列联名赠品活动取消，联名礼盒正常销售。', 1],
    ['否认取消传言', '青禾茶社与雾港冬雪系列联名已取消的传言不实。', 1],
    ['延期', '青禾茶社与雾港冬雪系列联名礼盒将延期发售，具体时间待定。', 1],
    ['售罄', '青禾茶社与雾港冬雪系列联名礼盒已售罄。', 1],
  ]
  for (const [name, text, expected] of cases) {
    const r = chain(before, [A, {
      url: 'https://www.gamersky.com/news/202612/972002.shtml', sourceId: 'gamersky',
      title: `青禾茶社雾港冬雪系列动态 ${name}`, body: text,
      scenes: [sc({ brand: '青禾茶社', ip: '雾港', issuer: '青禾茶社', announcement: 'withdrawn', theme: '冬雪系列',
        conflicts: [{ text, refs: [1] }] })],
    }], { batch: nextBatch('wdfix') })
    assert.equal(r.plan.operations.length, expected, `${name}: ${JSON.stringify(r.matches)} ${JSON.stringify(r.plan.skipped)}`)
    if (expected) {
      assert.equal(r.plan.operations[0].kind, 'create', name)
      assert.equal(r.plan.operations[0].source.original_url, A.url, name)
      assert.equal(r.review.items.some(i => i.status === 'PASS'), true, name)
    } else {
      assert.equal(r.review.items.some(i => i.status === 'PASS'), false, `${name}: ${JSON.stringify(r.review.items)}`)
    }
  }
})

// ─────────────────────── 审查整改三：HOLD 掉榜多次续查 ───────────────────────

test('审查整改三：掉榜缺证稿件可连续多轮低频续查并恢复，读取失败与额度不足不丢失待办', async t => {
  // A. 连续两次复查（12-23 首次，12-26 仍缺证，12-29 更新后恢复入库）
  {
    const db = await database(t)
    const s = session(db)
    const urlA = 'https://socialbeta.com/campaign/97301'
    const held = { url: urlA, title: '雾港茶社 × 晨星 联名主题活动',
      body: '雾港茶社携手晨星推出联名主题活动，亮相冬日现场。',
      scenes: [sc({ brand: '雾港茶社', ip: '晨星', issuer: null, announcement: 'reported' })] }
    const good = { url: 'https://socialbeta.com/campaign/97302', title: '青禾咖啡 × 云朵剧场 联名礼盒发布',
      body: '青禾咖啡携手云朵剧场正式推出联名礼盒，售价29元。', date: '2026-12-24',
      scenes: [sc({ brand: '青禾咖啡', ip: '云朵剧场', issuer: '青禾咖啡', announcement: 'claimed',
        products: [{ name: '联名礼盒', priceText: '29元', refs: [1] }] })] }
    const held2 = { ...held, date: '2026-12-26' }
    const recovered = { url: urlA, title: '雾港茶社 × 晨星 冬日联名礼盒发布',
      body: '雾港茶社携手晨星正式推出冬日联名礼盒，售价39元。', date: '2026-12-29',
      scenes: [sc({ brand: '雾港茶社', ip: '晨星', issuer: '雾港茶社', announcement: 'claimed', theme: '冬日系列',
        products: [{ name: '冬日联名礼盒', priceText: '39元', refs: [1] }] })] }
    const r1 = await s.batchRun({ date: '2026-12-23', tag: 'm1', specs: [held], apply: true })
    assert.equal(r1.get('review-plan').summary.hold, 1)
    // 12-24 / 12-25 未满 3 天不重复读取。
    for (const [date, tag] of [['2026-12-24', 'm2'], ['2026-12-25', 'm3']]) {
      const quiet = await s.batchRun({ date, tag, specs: [good], extra: [{ ...held, date }], apply: true })
      assert.equal(quiet.get('raw').items.some(x => x.url === urlA), false, date)
    }
    // 12-26：掉榜首次复查仍缺证，必须留住待办。
    const r2 = await s.batchRun({ date: '2026-12-26', tag: 'm4', specs: [good], extra: [held2], apply: true })
    assert.equal(r2.get('raw').items.some(x => x.url === urlA), true)
    const heldItem = r2.get('review-plan').items.find(i => i.url === urlA)
    assert.equal(heldItem?.status, 'HOLD', JSON.stringify(r2.get('review-plan').items))
    const rot2 = s.storage.read('rotation-managed-active.json')
    assert.ok([...(rot2?.seen ?? []), ...(rot2?.waiting ?? [])].some(x => x.url === urlA), '首次复查仍缺证应保留续查记录')
    // 12-27 / 12-28 未满 3 天不重复读取。
    for (const [date, tag] of [['2026-12-27', 'm5'], ['2026-12-28', 'm6']]) {
      const quiet = await s.batchRun({ date, tag, specs: [good], extra: [{ ...held2, date }], apply: true })
      assert.equal(quiet.get('raw').items.some(x => x.url === urlA), false, date)
    }
    // 12-29：再次到期复查，证据充分后恢复入库。
    const r3 = await s.batchRun({ date: '2026-12-29', tag: 'm7', specs: [good], extra: [recovered], apply: true })
    assert.equal(r3.get('raw').items.some(x => x.url === urlA), true, '第二次到期续查应重新取证')
    assert.equal(r3.get('review-plan').summary.pass, 1, JSON.stringify(r3.get('review-plan').items))
    assert.equal(r3.get('change-plan').operations.length, 1, JSON.stringify(r3.get('change-plan').skipped))
    assert.equal(r3.applied.writes, 1)
    const after = await collectionSnapshot(db, r3.nowMs)
    assert.equal(after.items.filter(x => x.url === urlA).length, 1)
    assert.equal(after.items.find(x => x.url === urlA).title, recovered.title)
  }

  // B. 掉榜复查读取失败：保留等待重试，后续仍可恢复。
  {
    const db = await database(t)
    const s = session(db)
    const urlB = 'https://socialbeta.com/campaign/97303'
    const held = { url: urlB, title: '雾港茶社 × 晨星 联名主题活动',
      body: '雾港茶社携手晨星推出联名主题活动，亮相冬日现场。',
      scenes: [sc({ brand: '雾港茶社', ip: '晨星', issuer: null, announcement: 'reported' })] }
    await s.batchRun({ date: '2026-12-23', tag: 'f1', specs: [held], apply: true })
    // 12-26 页面故障（未提供详情）：读取失败，待办进入重试。
    const fail = await s.batchRun({ date: '2026-12-26', tag: 'f2', specs: [], extra: [], apply: true })
    assert.equal(fail.get('raw').items.length, 1)
    assert.equal(fail.get('raw').items[0].unavailable, true)
    const rotFail = s.storage.read('rotation-managed-active.json')
    assert.ok((rotFail?.waiting ?? []).some(x => x.url === urlB), '读取失败应留在等待队列重试')
    // 12-27 重试仍缺证：保留续查。
    const still = await s.batchRun({ date: '2026-12-27', tag: 'f3', specs: [],
      extra: [{ ...held, date: '2026-12-27' }], apply: true })
    assert.equal(still.get('raw').items.some(x => x.url === urlB), true)
    const rotStill = s.storage.read('rotation-managed-active.json')
    assert.ok([...(rotStill?.seen ?? []), ...(rotStill?.waiting ?? [])].some(x => x.url === urlB))
    // 12-30 到期复查恢复。
    const recovered = { url: urlB, title: '雾港茶社 × 晨星 冬日联名礼盒发布',
      body: '雾港茶社携手晨星正式推出冬日联名礼盒，售价39元。', date: '2026-12-30',
      scenes: [sc({ brand: '雾港茶社', ip: '晨星', issuer: '雾港茶社', announcement: 'claimed', theme: '冬日系列',
        products: [{ name: '冬日联名礼盒', priceText: '39元', refs: [1] }] })] }
    const r3 = await s.batchRun({ date: '2026-12-30', tag: 'f4', specs: [], extra: [recovered], apply: true })
    assert.equal(r3.get('raw').items.some(x => x.url === urlB), true)
    assert.equal(r3.get('change-plan').operations.length, 1, JSON.stringify(r3.get('change-plan').skipped))
    assert.equal(r3.applied.writes, 1)
  }

  // C. 额度不足：限量只读其中一项，另一项保留在轮转中，下次仍可处理。
  {
    const db = await database(t)
    const s = session(db)
    const mk = n => ({ url: `https://socialbeta.com/campaign/9731${n}`, title: `雾港茶社 × 晨星 联名主题活动${n}`,
      body: '雾港茶社携手晨星推出联名主题活动，亮相冬日现场。',
      scenes: [sc({ brand: '雾港茶社', ip: '晨星', issuer: null, announcement: 'reported' })] })
    const h1 = mk(1), h2 = mk(2)
    await s.batchRun({ date: '2026-12-23', tag: 'b1', specs: [h1, h2], apply: true })
    const r2 = await s.batchRun({ date: '2026-12-26', tag: 'b2', specs: [], extra: [h1, h2], apply: true, limit: 1 })
    assert.equal(r2.get('raw').items.length, 1, '限额不足时只读一项')
    const rot = s.storage.read('rotation-managed-active.json')
    const urls = [...(rot?.seen ?? []), ...(rot?.waiting ?? [])].map(x => x.url)
    assert.ok(urls.includes(h1.url) && urls.includes(h2.url), '未读项与已读缺证项都必须保留')
    const recovered = n => ({ url: `https://socialbeta.com/campaign/9731${n}`,
      title: `雾港茶社 × 晨星 冬日联名礼盒发布${n}`, date: '2026-12-27',
      body: `雾港茶社携手晨星正式推出冬日联名礼盒${n}，售价39元。`,
      scenes: [sc({ brand: '雾港茶社', ip: '晨星', issuer: '雾港茶社', announcement: 'claimed', theme: `冬日系列${n}`,
        products: [{ name: `冬日联名礼盒${n}`, priceText: '39元', refs: [1] }] })] })
    const r3 = await s.batchRun({ date: '2026-12-27', tag: 'b3', specs: [], extra: [recovered(1), recovered(2)], apply: true, limit: 1 })
    assert.equal(r3.get('raw').items.length, 1)
    assert.equal(r3.get('change-plan').operations.length, 1, JSON.stringify(r3.get('change-plan').skipped))
    assert.equal(r3.applied.writes, 1)
  }

  // D. 普通 waiting 队列恢复的稿件也必须进入正确的标题和正文识别链路。
  {
    const db = await database(t)
    const s = session(db)
    const mk = n => ({ url: `https://socialbeta.com/campaign/9732${n}`, date: '2026-12-23',
      title: `青禾茶社${n} × 星屿城${n} 联名礼盒发布`,
      body: `青禾茶社${n}携手星屿城${n}正式推出联名礼盒，售价39元。`,
      scenes: [sc({ brand: `青禾茶社${n}`, ip: `星屿城${n}`, issuer: `青禾茶社${n}`, announcement: 'claimed',
        products: [{ name: '联名礼盒', priceText: '39元', refs: [1] }] })] })
    const g1 = mk(1), g2 = mk(2)
    const first = await s.batchRun({ date: '2026-12-23', tag: 'w1', specs: [g1, g2], apply: true, limit: 1 })
    assert.equal(first.get('raw').items.length, 1)
    const deferred = first.get('raw').items[0].url === g1.url ? g2 : g1
    assert.ok((s.storage.read('rotation-managed-active.json')?.waiting ?? []).some(x => x.url === deferred.url))
    const second = await s.batchRun({ date: '2026-12-24', tag: 'w2', specs: [], extra: [g1, g2], apply: true })
    assert.equal(second.get('raw').items.some(x => x.url === deferred.url), true)
    assert.equal(second.get('review-plan').items.find(i => i.url === deferred.url)?.status, 'PASS',
      JSON.stringify(second.get('review-plan').items))
    assert.equal(second.get('change-plan').operations.length, 1, JSON.stringify(second.get('change-plan').skipped))
    assert.equal(second.applied.writes, 1)
  }
})

test('审查整改三：已入库、已撤回、明确不收与超过有效保留期的轮转记录正常清理', () => {
  const today = '2026-12-23'
  const key = u => u
  const q = rotationQueue({ today, key, valid: () => true, sources: [{ id: 'socialbeta-index', freshnessDays: 90 }],
    known: u => u === 'https://socialbeta.com/campaign/known',
    prior: { seen: [
      { url: 'https://socialbeta.com/campaign/known', day: today, sourceId: 'socialbeta-index', digest: 'x' },
      { url: 'https://socialbeta.com/campaign/expired', day: '2026-11-01', sourceId: 'socialbeta-index', digest: 'x' },
      { url: 'https://socialbeta.com/campaign/keep', day: today, sourceId: 'socialbeta-index', digest: 'x' },
    ], waiting: [{ url: 'https://socialbeta.com/campaign/withdrawn', since: today, sourceId: 'socialbeta-index' },
      { url: 'https://socialbeta.com/campaign/omit', since: today, sourceId: 'socialbeta-index' }] } })
  const seenUrls = () => q.state().seen.map(x => x.url)
  assert.deepEqual(seenUrls(), ['https://socialbeta.com/campaign/keep'])
  assert.equal(q.waiting.size, 2)
  q.record({ url: 'https://socialbeta.com/campaign/keep', sourceId: 'socialbeta-index' }, { withdrawn: true }, false)
  assert.equal(seenUrls().includes('https://socialbeta.com/campaign/keep'), false)
  q.record({ url: 'https://socialbeta.com/campaign/withdrawn', sourceId: 'socialbeta-index' }, { withdrawn: true }, false)
  assert.equal(q.waiting.has('https://socialbeta.com/campaign/withdrawn'), false)
  q.record({ url: 'https://socialbeta.com/campaign/omit', sourceId: 'socialbeta-index' }, { omit: true }, false)
  assert.equal(q.waiting.has('https://socialbeta.com/campaign/omit'), false)
})

// ─────────────────────── 审查整改四：日期原句核验 ───────────────────────

test('审查整改四：日期必须回到原句核实，预计/预约/发货/未公布不写主表，明确开售仍正常写入', async t => {
  const db = await database(t)
  const before = await collectionSnapshot(db, now)
  const mk = ({ line, raw = '2026年12月24日', quote = '2026年12月24日' }) => {
    const body = '新雨茶馆今日官宣携手风灯邮局推出冬雪系列。' + line
    const scene = sc({ brand: '新雨茶馆', ip: '风灯邮局', issuer: '新雨茶馆', announcement: 'claimed', market: 'cn',
      marketEvidence: [{ scope: '上海门店', refs: [2] }], theme: '冬雪系列', refs: [1],
      products: [{ name: '陶瓷杯', priceText: '29元', channel: '上海门店', method: '购买', limits: [], refs: [2] }],
      events: [{ kind: 'sale', raw, date: '2026-12-24', scope: '陶瓷杯', refs: [2] }] })
    return { body, scene, quote }
  }
  const cases = [
    ['预计开售', { line: '该系列陶瓷杯预计2026年12月24日在上海门店开售，单价29元。' }, null],
    ['预约日期', { line: '该系列陶瓷杯可于2026年12月24日在上海门店预约，正式开售时间尚未公布。' }, null],
    ['发货日期', { line: '该系列陶瓷杯将于2026年12月24日在上海门店发货。' }, null],
    ['开售时间未公布', { line: '该系列陶瓷杯在上海门店开售时间暂未公布，会员活动日期为2026年12月24日。' }, null],
    ['明确开售', { line: '该系列陶瓷杯将于2026年12月24日在上海门店开售，单价29元。' }, '2026-12-24'],
  ]
  for (const [name, spec, expected] of cases) {
    const { body, scene, quote } = mk(spec)
    const r = chain(before, [{ url: `https://socialbeta.com/campaign/${97400 + serial}`, title: '新雨茶馆 × 风灯邮局 冬雪系列联名',
      body, scenes: [scene] }], { batch: nextBatch('datefix'), checksFor: (s, q) => ({
        url: s.url, version: q?.version, brand: '新雨茶馆', ip_name: '风灯邮局', region: 'cn',
        official: { action: '已核官宣', name: '新雨茶馆', url: DATE_OFFICIAL_URL, date: DAY, checkedAt: DAY + 'T11:00:00Z',
          region: 'cn', quote: '新雨茶馆今日官宣携手风灯邮局推出冬雪系列。',
          start: { kind: 'start', url: DATE_OFFICIAL_URL, date: '2026-12-24', quote } } }) })
    assert.equal(r.admission.items.length, 1, `${name}: ${JSON.stringify(r.admission.skipped)}`)
    assert.equal(r.review.items[0]?.status, 'PASS', `${name}: ${JSON.stringify(r.review.items)}`)
    assert.equal(r.plan.operations.length, 1, `${name}: ${JSON.stringify(r.plan.skipped)}`)
    const op = r.plan.operations[0]
    assert.equal(op.after.main.start_date, expected, `${name}: ${JSON.stringify(op.after.main.start_date)}`)
    if (expected) assert.equal(op.after.main.date_source, '一手公告明确日期', name)
    else {
      assert.equal(op.after.main.date_source, null, name)
      assert.equal(op.after.main.end_date, null, name)
      assert.equal(r.evidence.verification[0].scenes[0].events[0].status, 'pending', name)
    }
  }
  // 明确开售的日期可正常写入隔离库。
  const ok = mk({ line: '该系列陶瓷杯将于2026年12月24日在上海门店开售，单价29元。' })
  const rOk = chain(before, [{ url: 'https://socialbeta.com/campaign/97499', title: '新雨茶馆 × 风灯邮局 冬雪系列联名',
    body: ok.body, scenes: [ok.scene] }], { batch: nextBatch('datefixw'), checksFor: (s, q) => ({
      url: s.url, version: q?.version, brand: '新雨茶馆', ip_name: '风灯邮局', region: 'cn',
      official: { action: '已核官宣', name: '新雨茶馆', url: DATE_OFFICIAL_URL, date: DAY, checkedAt: DAY + 'T11:00:00Z',
        region: 'cn', quote: '新雨茶馆今日官宣携手风灯邮局推出冬雪系列。',
        start: { kind: 'start', url: DATE_OFFICIAL_URL, date: '2026-12-24', quote: ok.quote } } }) })
  const written = await writePlan(db, before, rOk)
  assert.equal(written.res.status, 'completed')
  assert.equal(written.added[0].start_date, '2026-12-24')
})

// ─────────────────────── 审查整改五：同场多源唯一核实日期 ───────────────────────

test('审查整改五：同场多源采用唯一已核实日期，交换顺序一致；冲突日期隔离不写', async t => {
  const bodyA = '新雨茶馆今日官宣携手风灯邮局推出冬雪系列，上海门店有售。'
  const bodyB = '新雨茶馆今日官宣携手风灯邮局推出冬雪系列。该系列陶瓷杯将于2026年12月24日在上海门店开售。'
  const scenesA = [sc({ brand: '新雨茶馆', ip: '风灯邮局', issuer: '新雨茶馆', announcement: 'claimed', market: 'cn',
    marketEvidence: [{ scope: '上海门店', refs: [1] }], theme: '冬雪系列', refs: [1],
    products: [{ name: '陶瓷杯', refs: [1] }] })]
  const scenesB = [sc({ brand: '新雨茶馆', ip: '风灯邮局', issuer: '新雨茶馆', announcement: 'claimed', market: 'cn',
    marketEvidence: [{ scope: '上海门店', refs: [2] }], theme: '冬雪系列', refs: [1],
    products: [{ name: '陶瓷杯', priceText: '29元', channel: '上海门店', method: '购买', limits: [], refs: [2] }],
    events: [{ kind: 'sale', raw: '2026年12月24日', date: '2026-12-24', scope: '陶瓷杯', refs: [2] }] })]
  const docsA = { url: 'https://socialbeta.com/campaign/97501', title: '新雨茶馆 × 风灯邮局 冬雪系列联名', body: bodyA, scenes: scenesA }
  const docsB = { url: 'https://www.gamersky.com/news/202612/975002.shtml', sourceId: 'gamersky',
    title: '新雨茶馆携手风灯邮局冬雪系列陶瓷杯开售', body: bodyB, scenes: scenesB }
  const check = (c, q) => ({ url: c.url, version: q?.version, brand: '新雨茶馆', ip_name: '风灯邮局', region: 'cn',
    official: { action: '已核官宣', name: '新雨茶馆', url: DATE_OFFICIAL_URL, date: DAY, checkedAt: DAY + 'T11:00:00Z',
      region: 'cn', quote: '新雨茶馆今日官宣携手风灯邮局推出冬雪系列。',
      ...(c.url.includes('975002') ? { start: { kind: 'start', url: DATE_OFFICIAL_URL, date: '2026-12-24',
        quote: '该系列陶瓷杯将于2026年12月24日在上海门店开售' } } : {}) } })
  for (const order of ['AB', 'BA']) {
    const db = await database(t)
    const before = await collectionSnapshot(db, now)
    const cases = order === 'AB' ? [docsA, docsB] : [docsB, docsA]
    const r = chain(before, cases, { batch: nextBatch('dateM' + order), checksFor: check })
    assert.equal(r.admission.items.length, 2, order)
    assert.equal(r.review.items[0]?.status, 'PASS', order)
    assert.equal(r.plan.operations.length, 1, `${order}: ${JSON.stringify(r.plan.skipped)}`)
    const op = r.plan.operations[0]
    assert.equal(op.after.main.start_date, '2026-12-24', order)
    assert.equal(op.after.main.date_source, '一手公告明确日期', order)
    assert.equal(op.after.sources.length, 2, order)
    const withDate = op.after.sources.find(s => s.original_url === docsB.url)
    assert.ok(withDate?.evidence?.quotes?.some(([, line]) => line.includes('2026年12月24日')), `${order} 保留原句引用`)
    assert.ok(withDate?.version, `${order} 保留版本`)
    const written = await writePlan(db, before, r)
    assert.equal(written.res.status, 'completed', order)
    assert.equal(written.rb.ok, true, order)
    assert.equal(written.added.length, 1, order)
    assert.equal(written.added[0].start_date, '2026-12-24', order)
    assert.equal(written.added[0].date_source, '一手公告明确日期', order)
    const links = written.after.relations.collab_sources.filter(s => s.collab_id === written.added[0].id)
    assert.equal(links.length, 2, order)
  }
  // 冲突日期：两篇各自独立核实不同开售日，不任选其一，隔离不写。
  {
    const db = await database(t)
    const before = await collectionSnapshot(db, now)
    const docsB2 = { ...docsB, url: 'https://www.gamersky.com/news/202612/975004.shtml',
      body: '新雨茶馆今日官宣携手风灯邮局推出冬雪系列。该系列陶瓷杯将于2026年12月25日在上海门店开售。',
      scenes: [{ ...scenesB[0], events: [{ kind: 'sale', raw: '2026年12月25日', date: '2026-12-25', scope: '陶瓷杯', refs: [2] }] }] }
    const checkConflict = (c, q) => ({ url: c.url, version: q?.version, brand: '新雨茶馆', ip_name: '风灯邮局', region: 'cn',
      official: { action: '已核官宣', name: '新雨茶馆', url: DATE_OFFICIAL_URL, date: DAY, checkedAt: DAY + 'T11:00:00Z',
        region: 'cn', quote: '新雨茶馆今日官宣携手风灯邮局推出冬雪系列。',
        start: { kind: 'start', url: DATE_OFFICIAL_URL, date: c.url.includes('975004') ? '2026-12-25' : '2026-12-24',
          quote: c.url.includes('975004')
            ? '该系列陶瓷杯将于2026年12月25日在上海门店开售'
            : '该系列陶瓷杯将于2026年12月24日在上海门店开售' } } })
    const r = chain(before, [docsB, docsB2], { batch: nextBatch('dateC'), checksFor: checkConflict })
    assert.equal(r.plan.operations.length, 1, JSON.stringify(r.plan.skipped))
    assert.equal(r.plan.operations[0].after.main.start_date, null, '冲突日期不写入')
    assert.equal(r.plan.operations[0].after.main.date_source, null)
  }
})

// ─────────────────────── 审查整改六：别名贯穿互证 ───────────────────────

test('审查整改六：主体写法差异可互证；不同主体或不同企划仍隔离不互证', async t => {
  const db = await database(t)
  const before = await collectionSnapshot(db, now)
  const mk = ({ aIp = '喜羊羊与灰太狼', bIp = '喜羊羊和灰太狼', bTheme = '冬雪奇缘', bTitle = '三全喜羊羊与灰太狼开启冬雪奇缘' } = {}) => ({
    a: { url: 'https://socialbeta.com/campaign/97601', title: '三全 喜羊羊与灰太狼 冬雪奇缘企划',
      body: '三全和喜羊羊与灰太狼的联名计划名为冬雪奇缘。',
      scenes: [sc({ brand: '三全', ip: aIp, issuer: '三全', announcement: 'reported', theme: '冬雪奇缘' })] },
    b: { url: 'https://www.gamersky.com/news/202612/976002.shtml', sourceId: 'gamersky',
      title: bTitle, body: `三全、${bIp}今日正式开启${bTheme}！`,
      scenes: [sc({ brand: '三全', ip: bIp, issuer: null, announcement: 'reported', theme: bTheme })] },
  })
  for (const [name, opts, expected] of [
    ['与/和写法差异互证', { aIp: '喜羊羊与灰太狼', bIp: '喜羊羊和灰太狼' }, 1],
    ['基线一致写法互证', { aIp: '喜羊羊与灰太狼', bIp: '喜羊羊与灰太狼' }, 1],
    ['不同主体不互证', { aIp: '喜羊羊与灰太狼', bIp: '熊出没', bTitle: '三全熊出没开启冬雪奇缘' }, 0],
    ['不同企划不互证', { aIp: '喜羊羊与灰太狼', bIp: '喜羊羊和灰太狼', bTheme: '春日奇缘', bTitle: '三全喜羊羊开启春日奇缘' }, 0],
  ]) {
    const { a, b } = mk(opts)
    const r = chain(before, [a, b], { batch: nextBatch('aliasC') })
    assert.equal(r.plan.operations.length, expected, `${name}: ${JSON.stringify(r.admission.skipped)} ${JSON.stringify(r.review.items)}`)
    if (expected) {
      assert.equal(r.admission.items.length, 2, name)
      assert.equal(r.review.items[0]?.status, 'PASS', name)
      assert.equal(r.plan.operations[0].after.sources.length, 2, name)
      assert.ok(r.plan.operations[0].after.sources.some(s => s.evidence?.peer), name)
    } else {
      assert.equal(r.changes.some(c => ['create', 'append', 'split'].includes(c.kind)), false, name)
      assert.equal(r.review.items.some(i => i.status === 'PASS'), false, name)
    }
  }
  // 端到端写入：写法差异互证形成 1 条活动，保留两处来源与互证引用，重跑幂等。
  {
    const writeDb = await database(t)
    const beforeW = await collectionSnapshot(writeDb, now)
    const { a, b } = mk({ aIp: '喜羊羊与灰太狼', bIp: '喜羊羊和灰太狼' })
    const r = chain(beforeW, [a, b], { batch: nextBatch('aliasW') })
    assert.equal(r.plan.operations.length, 1, JSON.stringify(r.plan.skipped))
    const written = await writePlan(writeDb, beforeW, r)
    assert.equal(written.res.status, 'completed')
    assert.equal(written.rb.ok, true)
    assert.equal(written.added.length, 1)
    const links = written.after.relations.collab_sources.filter(s => s.collab_id === written.added[0].id)
    assert.equal(links.length, 2)
    assert.ok(links.some(s => s.evidence?.peer))
    const again = chain(written.after, [a, b], { batch: nextBatch('aliasW2') })
    assert.equal(again.plan.operations.length, 0, JSON.stringify(again.matches))
    assert.equal(again.changes.some(c => ['create', 'append', 'split'].includes(c.kind)), false)
  }
})
