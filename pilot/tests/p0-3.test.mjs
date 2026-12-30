import test from 'node:test'
import assert from 'node:assert/strict'
import { database, now, rights } from '../activity-fixture.mjs'
import { collectionSnapshot } from '../collection-migration.mjs'
import { assemble, linkedSceneIndex } from '../discover.mjs'
import { qualify, makeMatch, makeEvidence } from '../pipeline.mjs'
import { buildReviewPlan } from '../item-review.mjs'
import { buildChangePlan } from '../activity-plan.mjs'
import { executeProtectedWrite, independentReadback } from '../activity-write.mjs'
import { hash, revision, urlKey } from '../store.mjs'
import { bodyInput, bindResult } from '../recognition-protocol.mjs'

const DAY = '2026-12-23'
const URL0 = 'https://socialbeta.com/campaign/93001'
const checked = new Date(now).toISOString()

function doc({ url = URL0, title, body, sourceId = 'socialbeta-index', date = DAY } = {}) {
  return { url, title, body, public: true, date, checkedAt: checked, sourceId }
}

function scene({ frag = 's1', brand, ip, refs = [1], issuerRefs = refs, issuer = brand,
  announcement = 'reported', type = 'collab', products = [], events = [], market = 'unknown',
  marketEvidence = [], theme = null, wave = null, conflicts = [], participants } = {}) {
  const list = participants ?? [
    ...(brand ? [{ name: brand, role: 'brand', refs }] : []),
    ...(ip ? [{ name: ip, role: 'ip', refs }] : []),
  ]
  return {
    fragmentId: frag, type, announcement, market,
    participants: list,
    ...(issuer ? { issuer: { name: issuer, refs: issuerRefs } } : { issuer: null }),
    ...(theme ? { theme: { text: theme, refs } } : { theme: null }),
    wave: wave ?? null,
    marketEvidence,
    products, events, conflicts,
    missing: [],
  }
}

// 构造与日采完全相同的真实处理链：原稿 -> 组装 -> 准入 -> 匹配 -> 逐项审核 -> 受保护计划。
function chain(before, docs, { batch = DAY + '-p03', covers = [] } = {}) {
  const raw = { batch, items: docs.map(d => d.doc) }
  const recognition = { batch, version: 1, supplement: [], items: docs.map(({ doc, scenes }, i) => {
    const docId = 'd' + (i + 1)
    const inputHash = hash(bodyInput(doc))
    // 与真实识别阶段一致：模型原始场次先经过协议逐场校验/字段隔离，再进入准入。
    const bound = bindResult({ usage: {}, recognition: { stage: 'body', documents: [{ docId, key: 'k' }] },
      object: { schemaVersion: 1, stage: 'body', results: scenes.map(s => ({ ...s, docId })) } },
      { input: bodyInput(doc), stage: 'body', key: 'k', docId })
    const body = bound.reason ? { status: 'failed', inputHash, ...bound }
      : { status: 'recognized', inputHash, ...bound }
    return { url: doc.url, docId, version: revision(doc), origin: 'live', body }
  }) }
  const assembled = assemble(raw, before, null, now, { native: true, recognition })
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
  const args = { batch, before, raw, recognition, admission: qualified.admission, input: qualified.input,
    now, scan, pin, queue: assembled.queue, covers: coverProofs, evidence, permissions: rights,
    ...makeMatch({ input: qualified.input, admission: qualified.admission, before, pool: assembled.pool }, now) }
  const review = buildReviewPlan(args)
  const frozen = JSON.parse(JSON.stringify({ ...args, review }))
  const plan = buildChangePlan(frozen)
  return { ...assembled, ...qualified, matches: args.matches, changes: args.changes, review, plan,
    args: frozen, raw, recognition }
}

async function fresh(t) {
  const db = await database(t)
  return { db, before: await collectionSnapshot(db, now) }
}

// 把第一条存量记录改挂到公开媒体文章网址，保持快照摘要一致，供“存量文章漏场”场景使用。
async function relinkOld(db, url) {
  const prev = await collectionSnapshot(db, now)
  const oldUrl = prev.items.find(x => x.id === 1).url
  const nurl = urlKey(url, true), version = 'legacy:unknown'
  const newId = hash([nurl, version])
  const oldId = prev.relations.sources.find(s => s.normalized_url === urlKey(oldUrl, true))?.source_id
  await db.query('DELETE FROM collection_operations WHERE collab_id=1')
  await db.query('INSERT INTO sources(source_id,normalized_url,version) VALUES($1,$2,$3)', [newId, nurl, version])
  await db.query('UPDATE collab_sources SET source_id=$1, original_url=$2 WHERE collab_id=1', [newId, url])
  if (oldId && oldId !== newId) await db.query('DELETE FROM sources WHERE source_id=$1', [oldId])
  await db.query('UPDATE collabs SET url=$1 WHERE id=1', [url])
}

test('跨句取证：双方、官宣、商品与时间分列三句仍属同一场并保留原句编号', async t => {
  const { before } = await fresh(t)
  const body = '灯塔茶社与雨城达成合作意向。灯塔茶社今日正式公布本次联名企划。联名礼盒将于2026年12月24日在上海门店开售。'
  const s = scene({ brand: '灯塔茶社', ip: '雨城', issuer: '灯塔茶社', issuerRefs: [2],
    market: 'cn', marketEvidence: [{ scope: '上海门店', refs: [3] }], announcement: 'claimed',
    products: [{ name: '联名礼盒', refs: [3] }],
    events: [{ kind: 'sale', raw: '2026年12月24日', date: '2026-12-24', scope: '联名礼盒', refs: [3] }] })
  const { plan, admission, review, pool } = chain(before, [{ doc: doc({ title: '灯塔茶社联名企划', body }), scenes: [s] }])
  assert.equal(admission.items.length, 1)
  assert.equal(review.summary.pass, 1, JSON.stringify(review.items))
  assert.equal(plan.operations.length, 1, JSON.stringify(plan.skipped))
  const op = plan.operations[0]
  assert.deepEqual(op.sources[0].evidence.quotes, [[1, '灯塔茶社与雨城达成合作意向。'], [2, '灯塔茶社今日正式公布本次联名企划。'], [3, '联名礼盒将于2026年12月24日在上海门店开售。']])
  assert.equal(op.after.products.length, 0)
  assert.equal(op.pending.length, 1, JSON.stringify(op.pending))
  assert.equal(op.pending[0].name, '联名礼盒')
  assert.equal(pool.proposed[0].brand, '灯塔茶社')
})

test('一文多场：一场合格、一场缺证或撤回或引用错场时互不拦截', async t => {
  const { before } = await fresh(t)
  const body = '灯塔茶社携手雨城正式公布联名礼盒。星岛与风灯邮局联名尚未官宣。'
  const good = scene({ frag: 's1', brand: '灯塔茶社', ip: '雨城', issuer: '灯塔茶社',
    announcement: 'claimed', products: [{ name: '联名礼盒', refs: [1] }] })
  const rumor = scene({ frag: 's2', brand: '星岛', ip: '风灯邮局', issuer: '星岛',
    type: 'rumor', announcement: 'unconfirmed', refs: [2], issuerRefs: [2] })
  const { plan, review, changes } = chain(before, [{ doc: doc({ title: '两场联名汇总', body }), scenes: [good, rumor] }])
  assert.equal(plan.operations.length, 1, JSON.stringify(plan.skipped))
  assert.deepEqual(plan.operations[0].basis.map(b => b.fragmentId), ['s1'])
  assert.ok(changes.some(c => c.kind === 'hold'))
  assert.equal(plan.operations[0].source.fragment_id, 's1')
  assert.equal(review.items.filter(i => i.status === 'PASS').length, 1)
  assert.equal(plan.operations[0].after.main.url, URL0 + '#pair-s1')
})

test('同文官宣与传闻并存：传闻场次单独排除，已官宣场次正常建档', async t => {
  const { before } = await fresh(t)
  const body = '灯塔茶社携手雨城正式公布联名礼盒。\n另有网传星岛与月白茶坊将推出联名饮品，尚未官宣。'
  const announced = scene({ frag: 's1', brand: '灯塔茶社', ip: '雨城', issuer: '灯塔茶社',
    announcement: 'claimed', products: [{ name: '联名礼盒', refs: [1] }] })
  const rumor = scene({ frag: 's2', brand: '星岛', ip: '月白茶坊', issuer: null,
    announcement: 'unconfirmed', refs: [2], type: 'rumor', participants: [
      { name: '星岛', role: 'brand', refs: [2] }, { name: '月白茶坊', role: 'ip', refs: [2] }] })
  const { plan, admission, review } = chain(before, [{ doc: doc({ title: '两场消息', body }), scenes: [announced, rumor] }])
  assert.equal(admission.items.length, 1)
  assert.equal(review.summary.pass, 1)
  assert.equal(review.summary.reject >= 0, true)
  assert.equal(plan.operations.length, 1)
  assert.equal(plan.operations[0].source.fragment_id, 's1')
  assert.ok(!JSON.stringify(plan.operations).includes('月白茶坊'))
})

test('存量文章已关联旧记录：旧场次沿用原 ID，同文缺失场次独立建档且写入幂等', async t => {
  const db = await database(t)
  const article = 'https://socialbeta.com/campaign/93010'
  await relinkOld(db, article)
  const before = await collectionSnapshot(db, now)
  const body = '喜茶携手原神正式公布联名服装。\n灯塔茶社携手雨城正式公布联名礼盒。'
  const oldScene = scene({ frag: 's1', brand: '喜茶', ip: '原神', issuer: '喜茶',
    announcement: 'claimed', products: [{ name: '联名服装', refs: [1] }] })
  const missing = scene({ frag: 's2', brand: '灯塔茶社', ip: '雨城', issuer: '灯塔茶社',
    announcement: 'claimed', refs: [2], issuerRefs: [2], products: [{ name: '联名礼盒', refs: [2] }] })
  const d = doc({ url: article, title: '喜茶原神与灯塔茶社雨城联名', body })
  const result = chain(before, [{ doc: d, scenes: [oldScene, missing] }])
  assert.deepEqual(result.pool.proposed.map(p => [p.fragmentId, p.brand, p.ip_name]),
    [['s2', '灯塔茶社', '雨城']])
  assert.equal(result.plan.operations.length, 1, JSON.stringify(result.plan.skipped))
  const op = result.plan.operations[0]
  assert.equal(op.kind, 'create')
  assert.equal(op.after.main.url, article + '#pair-s2')
  assert.deepEqual(op.sources.map(s => [s.original_url, s.fragment_id]), [[article, 's2']])
  assert.equal(op.after.participants.some(p => p.name === '喜茶'), false)
  // 真实写入隔离库并独立回读，旧记录保持原编号和主体
  const res = await executeProtectedWrite(db, result.plan, { input: result.args, permissions: rights, now })
  assert.equal(res.status, 'completed')
  const rb = await independentReadback(db, result.plan, { before, receipts: res.file, now })
  assert.equal(rb.ok, true)
  const after = await collectionSnapshot(db, now)
  const old = after.items.find(x => x.id === 1)
  assert.deepEqual([old.brand, old.ip_name, old.url], ['喜茶', '原神', article])
  const added = after.items.find(x => !before.items.some(b => b.id === x.id))
  assert.equal(added.ip_name, '雨城')
  // 相同原文版本重复处理保持幂等：不再新增，计划无新增操作
  const repeat = chain(after, [{ doc: d, scenes: [oldScene, missing] }])
  assert.equal(repeat.plan.operations.length, 0, JSON.stringify(repeat.plan.skipped))
})

test('片段号只在同版有效，改稿后旧场消失或同主体无法消歧时不猜测', () => {
  const old = { id: 1, url: URL0, brand: '小云茶坊', ip_name: '海星乐团' }
  const before = { relations: {
    sources: [{ source_id: 'one', version: 'v1' }],
    collab_sources: [{ collab_id: 1, original_url: URL0, source_id: 'one', fragment_id: 's1' }],
    collection_activities: [{ collab_id: 1, wave: '第二波' }],
  } }
  const a = scene({ brand: old.brand, ip: old.ip_name })
  const a2 = { ...a, fragmentId: 's2' }
  const b = scene({ brand: '灯塔茶社', ip: '雨城' })
  const c = scene({ frag: 's2', brand: '小河工坊', ip: '星河游记' })
  assert.equal(linkedSceneIndex([a, a2], old, before, URL0, 'v1'), 0)
  assert.equal(linkedSceneIndex([a, a2], old, before, URL0, 'v2'), -1)
  assert.equal(linkedSceneIndex([b, c], old, before, URL0, 'v2'), -1)
  assert.equal(linkedSceneIndex([a, { ...a2, wave: '第二波' }], old, before, URL0, 'v2'), 1)
  assert.equal(linkedSceneIndex([{ ...a, wave: '第三波' }, c], old, before, URL0, 'v2'), -1)
})

for (const order of ['AB', 'BA']) test('存量原稿 A 改为 ' + order + '：沿用 A 的 ID，仅写入 B，同版重跑幂等', async t => {
  const { db, before } = await fresh(t)
  const parties = { A: ['小云茶坊', '海星乐团', '联名服装'], B: ['灯塔茶社', '雨城', '联名礼盒'] }
  const article = ids => {
    const rows = [...ids].map(id => parties[id])
    const title = rows.map(([brand, ip]) => brand + ip).join('与') + '联名'
    const body = rows.map(([brand, ip, product]) => brand + '携手' + ip + '正式公布' + product + '。').join('\n')
    const scenes = rows.map(([brand, ip, name], i) => scene({ frag: 's' + (i + 1), brand, ip, refs: [i + 1],
      announcement: 'claimed', products: [{ name, refs: [i + 1] }] }))
    return { doc: doc({ title, body }), scenes }
  }
  const original = chain(before, [article('A')], { batch: DAY + '-original' })
  const saved = await executeProtectedWrite(db, original.plan, { input: original.args, permissions: rights, now })
  assert.equal(saved.status, 'completed')
  const prior = await collectionSnapshot(db, now)
  const old = prior.items.find(x => x.url === URL0)
  const priorLink = prior.relations.collab_sources.find(s => s.collab_id === old.id)
  assert.equal(priorLink.fragment_id, 's1')
  const revised = article(order)
  const result = chain(prior, [revised])
  const fragment = 's' + (order.indexOf('B') + 1)
  assert.deepEqual(result.pool.proposed.map(p => [p.fragmentId, p.brand, p.ip_name]), [[fragment, '灯塔茶社', '雨城']])
  assert.equal(result.review.summary.pass, 1)
  assert.equal(result.plan.operations.length, 1, JSON.stringify(result.plan.skipped))
  const [op] = result.plan.operations
  assert.deepEqual([op.kind, op.after.main.url, op.source.fragment_id, op.source.version],
    ['create', URL0 + '#pair-' + fragment, fragment, revision(revised.doc)])
  const write = await executeProtectedWrite(db, result.plan, { input: result.args, permissions: rights, now })
  assert.equal(write.status, 'completed')
  const rb = await independentReadback(db, result.plan, { before: prior, receipts: write.file, now })
  assert.equal(rb.ok, true)
  const after = await collectionSnapshot(db, now)
  assert.deepEqual(after.items.find(x => x.id === old.id), old)
  assert.deepEqual(after.relations.collab_sources.filter(s => s.collab_id === old.id), [priorLink])
  assert.equal(after.items.filter(x => x.brand === '灯塔茶社' && x.ip_name === '雨城').length, 1)
  assert.equal(chain(after, [revised], { batch: DAY + '-repeat' }).plan.operations.length, 0)
})

test('同一缺失场次被两篇文章报道：最终只形成一个活动并保留两个来源', async t => {
  const db = await database(t)
  const oldArticle = 'https://socialbeta.com/campaign/93020'
  await relinkOld(db, oldArticle)
  const before = await collectionSnapshot(db, now)
  const bodyA = '喜茶携手原神正式公布联名服装。\n灯塔茶社携手雨城正式公布冬雪奇缘联名礼盒。'
  const bodyB = '灯塔茶社携手雨城正式公布冬雪奇缘联名礼盒。'
  const dA = doc({ url: oldArticle, title: '喜茶原神联名与冬雪奇缘', body: bodyA })
  const dB = doc({ url: 'https://socialbeta.com/campaign/93021', title: '灯塔茶社雨城冬雪奇缘官宣', body: bodyB })
  const oldScene = scene({ frag: 's1', brand: '喜茶', ip: '原神', issuer: '喜茶', announcement: 'claimed',
    products: [{ name: '联名服装', refs: [1] }] })
  const missingA = scene({ frag: 's2', brand: '灯塔茶社', ip: '雨城', issuer: '灯塔茶社', announcement: 'claimed',
    theme: '冬雪奇缘', refs: [2], issuerRefs: [2], products: [{ name: '联名礼盒', refs: [2] }] })
  const missingB = scene({ frag: 's1', brand: '灯塔茶社', ip: '雨城', issuer: '灯塔茶社', announcement: 'claimed',
    theme: '冬雪奇缘', products: [{ name: '联名礼盒', refs: [1] }] })
  const { plan, matches } = chain(before, [{ doc: dA, scenes: [oldScene, missingA] }, { doc: dB, scenes: [missingB] }])
  const creates = plan.operations.filter(o => o.kind === 'create')
  assert.equal(creates.length, 1, JSON.stringify(plan.skipped))
  assert.equal(creates[0].sources.length, 2)
  assert.deepEqual(creates[0].sources.map(s => s.original_url).sort(), [oldArticle, dB.url].sort())
  assert.equal(matches.length, 2)
  assert.equal(plan.operations.length, 1)
})

test('跨场字段不串用：商品、价格、日期、渠道与图片只归属本场，核心记录保留', async t => {
  const { before } = await fresh(t)
  const body = '灯塔茶社携手雨城正式公布联名礼盒。星岛携手月白茶坊正式公布联名杯套，售价39元，在杭州门店发售。'
  const s1 = scene({ frag: 's1', brand: '灯塔茶社', ip: '雨城', issuer: '灯塔茶社', announcement: 'claimed',
    // 错引第 2 句的其它场商品/价格/日期/渠道
    products: [{ name: '联名杯套', priceText: '39元', channel: '杭州门店', refs: [2] }],
    events: [{ kind: 'sale', raw: '39元', date: null, scope: '联名杯套', refs: [2] }],
    marketEvidence: [{ scope: '杭州门店', refs: [2] }], market: 'cn' })
  const s2 = scene({ frag: 's2', brand: '星岛', ip: '月白茶坊', issuer: '星岛', announcement: 'claimed', refs: [2], issuerRefs: [2],
    products: [{ name: '联名杯套', priceText: '39元', channel: '杭州门店', refs: [2] }],
    events: [{ kind: 'sale', raw: '39元', date: null, scope: '联名杯套', refs: [2] }],
    marketEvidence: [{ scope: '杭州门店', refs: [2] }], market: 'cn' })
  const d = doc({ title: '两场联名商品', body })
  // 图片证明只绑定 s2，不能挂到 s1
  const cover = { article: d.url, url: 'https://socialbeta.oss-cn-hangzhou.aliyuncs.com/upload/93001.jpg',
    sha256: 'a'.repeat(64), checkedAt: checked, sameEvent: true, fragmentId: 's2', basis: 'scene-caption' }
  const { plan, review, args } = chain(before, [{ doc: d, scenes: [s1, s2] }], {
    covers: [{ url: d.url, fragmentId: 's2', version: revision(d), cover }],
  })
  const ops = plan.operations.sort((a, b) => a.source.fragment_id.localeCompare(b.source.fragment_id))
  assert.equal(ops.length, 2, JSON.stringify(plan.skipped))
  const op1 = ops.find(o => o.source.fragment_id === 's1')
  assert.equal(op1.after.products.length, 0)
  assert.deepEqual(op1.after.sources[0].evidence.quotes, [[1, '灯塔茶社携手雨城正式公布联名礼盒。']])
  assert.deepEqual([op1.after.main.region, op1.after.main.image_url, op1.after.main.start_date], ['unknown', null, null])
  const op2 = ops.find(o => o.source.fragment_id === 's2')
  assert.equal(op2.after.products.length, 0)
  assert.equal(op2.pending.length, 1)
  assert.equal(op2.pending[0].name, '联名杯套')
  assert.equal(op2.after.main.image_url, cover.url)
  assert.equal(review.items.filter(i => i.status === 'PASS').length, 2)
  // 隔离项必须写明只隔离字段，而非拦整场
  const body1 = args.recognition.items[0].body
  const first = body1.results.find(s => s.fragmentId === 's1')
  assert.equal(first.products.length, 0)
  assert.equal(first.marketEvidence.length, 0)
  assert.ok((body1.isolated ?? []).some(x => x.fragmentId === 's1' && x.field === 'products'))
})

test('局部字段错误但核心合作充分：保留基础记录，受影响商品和日期留空', async t => {
  const { before } = await fresh(t)
  const body = '灯塔茶社携手雨城正式公布联名礼盒。'
  const wrong = scene({ frag: 's1', brand: '灯塔茶社', ip: '雨城', issuer: '灯塔茶社', announcement: 'claimed',
    products: [{ name: '联名礼盒', priceText: '99元', channel: '不存在的渠道', refs: [1] }],
    events: [{ kind: 'sale', raw: '2026年12月24日', date: '2026-12-24', scope: '联名礼盒', refs: [1] }] })
  const { plan, admission, review } = chain(before, [{ doc: doc({ title: '灯塔茶社雨城联名', body }), scenes: [wrong] }])
  assert.equal(admission.items.length, 1)
  assert.equal(review.summary.pass, 1, JSON.stringify(review.items))
  assert.equal(plan.operations.length, 1)
  const op = plan.operations[0]
  assert.equal(op.after.products.length, 0)
  assert.equal(op.pending.length, 1, JSON.stringify(op.pending))
  assert.deepEqual([op.pending[0].name, op.pending[0].priceText ?? null, op.pending[0].channel ?? null], ['联名礼盒', null, null])
  assert.deepEqual([op.after.main.start_date, op.after.main.end_date], [null, null])
})

test('已确认撤回或实质冲突只暂停对应场次，其他场次照常建档', async t => {
  const { before } = await fresh(t)
  const body = '灯塔茶社携手雨城正式公布联名礼盒。星岛携手月白茶坊正式公布联名杯套，但该联名已取消。'
  const good = scene({ frag: 's1', brand: '灯塔茶社', ip: '雨城', issuer: '灯塔茶社', announcement: 'claimed',
    products: [{ name: '联名礼盒', refs: [1] }] })
  const withdrawn = scene({ frag: 's2', brand: '星岛', ip: '月白茶坊', issuer: '星岛', announcement: 'withdrawn',
    refs: [2], issuerRefs: [2], products: [{ name: '联名杯套', refs: [2] }],
    conflicts: [{ text: '该联名已取消。', refs: [2] }] })
  const { plan, review } = chain(before, [{ doc: doc({ title: '两场联名动态', body }), scenes: [good, withdrawn] }])
  assert.equal(plan.operations.length, 1, JSON.stringify(plan.skipped))
  assert.equal(plan.operations[0].source.fragment_id, 's1')
  assert.ok(review.items.filter(i => i.status === 'PASS').length === 1)
})

test('原文版本变化必须重新核验：旧识别输入不能套用，新版本才能进入计划', async t => {
  const { before } = await fresh(t)
  const body = '灯塔茶社携手雨城正式公布联名礼盒。'
  const d = doc({ title: '灯塔茶社雨城联名', body })
  const s = scene({ brand: '灯塔茶社', ip: '雨城', issuer: '灯塔茶社', announcement: 'claimed',
    products: [{ name: '联名礼盒', refs: [1] }] })
  const batch = DAY + '-p03-version'
  const raw = { batch, items: [d] }
  const stale = { batch, version: 1, supplement: [], items: [{ url: d.url, docId: 'd1', version: revision(d), origin: 'live',
    body: { status: 'recognized', inputHash: hash(bodyInput({ ...d, body: body + '改稿。' })), results: [{ ...s, docId: 'd1' }] } }] }
  assert.throws(() => assemble(raw, before, null, now, { native: true, recognition: stale }), /识别与正文编号或输入不符/)
  const freshRec = { ...stale, items: [{ ...stale.items[0], body: { ...stale.items[0].body, inputHash: hash(bodyInput(d)) } }] }
  const ok = assemble(raw, before, null, now, { native: true, recognition: freshRec })
  assert.equal(ok.pool.proposed.length, 1)
})
