// B9 写入兼容性反例回归：同批同实体多写法、同场多来源主体不全。
// 全部走 cloud-adapter + 真实受信函数 SQL（PGlite 隔离库），不用本地模拟写入器。
import test from 'node:test'
import assert from 'node:assert/strict'
import { database, now } from '../activity-fixture.mjs'
import { collectionSnapshot } from '../collection-migration.mjs'
import { cloudSnapshot } from '../cloud-adapter.mjs'
import { sameTables } from '../activity-check.mjs'
import { entityKey } from '../entities.mjs'
import { hash } from '../store.mjs'
import { doc, sc, chain, connection, commit, nextBatch } from './cloud-harness.mjs'

const gift = name => [{ name, refs: [1] }]
const claimed = (brand, ip, extra = {}) =>
  sc({ brand, ip, issuer: brand, announcement: 'claimed', products: gift('联名礼盒'), ...extra })

// 同批两篇不同联名，品牌是同一实体的两种写法。
const variantCases = (brandA, brandB, ipA = '海星乐团', ipB = '雨城') => [
  { ...doc({ url: 'https://socialbeta.com/campaign/97001', title: `${brandA} × ${ipA} 联名礼盒`,
    body: `${brandA}今日官宣携手${ipA}推出联名礼盒。` }), scenes: [claimed(brandA, ipA)] },
  { ...doc({ url: 'https://socialbeta.com/campaign/97002', title: `${brandB} × ${ipB} 联名礼盒`,
    body: `${brandB}今日官宣携手${ipB}推出联名礼盒。` }), scenes: [claimed(brandB, ipB)] },
]

// 实体表、别名表、参与方、活动、来源、审计六张表一起核对。
function auditEntity(snapshot, { key, role, canonical, names, collabIds }) {
  const rows = snapshot.relations.entities.filter(e => entityKey(e.canonical_name) === key && e.kind === role)
  assert.equal(rows.length, 1, `同一身份键只能有一条实体记录：${JSON.stringify(rows)}`)
  const entity = rows[0]
  assert.equal(entity.canonical_name, canonical)
  assert.equal(entity.entity_id, hash([role, key, entity.scope ?? '']))
  const aliases = snapshot.relations.entity_aliases.filter(a => a.entity_id === entity.entity_id)
  assert.deepEqual(aliases.map(a => a.alias).sort(), [...new Set(names)].sort(), '原始写法全部保留为已核别名')
  assert.ok(aliases.every(a => a.state === 'approved' && a.normalized))
  const links = snapshot.relations.collab_participants.filter(p => p.entity_id === entity.entity_id)
  assert.deepEqual([...new Set(links.map(p => p.collab_id))].sort((a, b) => a - b), [...collabIds].sort((a, b) => a - b))
  for (const id of collabIds) {
    assert.ok(snapshot.relations.collection_activities.some(a => a.collab_id === id))
    assert.ok(snapshot.relations.collab_sources.some(s => s.collab_id === id))
    assert.ok(snapshot.relations.collection_operations.some(o => o.collab_id === id))
  }
  return entity
}

// ───────────────── 一、同批新实体多写法 ─────────────────

test('E1 小云茶坊 / 小云·茶坊：同批两场不同联名均入库，实体唯一且别名齐全', async t => {
  const db = await database(t)
  const before = await collectionSnapshot(db, now)
  const result = chain(before, variantCases('小云茶坊', '小云·茶坊'))
  assert.equal(result.admission.items.length, 2, JSON.stringify(result.admission.skipped))
  assert.equal(result.review.summary.pass, 2)
  assert.equal(result.plan.status, 'ready')
  assert.equal(result.plan.operations.length, 2, JSON.stringify(result.plan.skipped))
  const done = await commit(db, result)
  assert.deepEqual(done.res.counts, { inserted: 2, filled: 0, products: 0, sources: 2 })
  const a = done.independent.items.find(x => x.url === 'https://socialbeta.com/campaign/97001')
  const b = done.independent.items.find(x => x.url === 'https://socialbeta.com/campaign/97002')
  assert.ok(a && b && a.id !== b.id, '品牌相同但 IP 不同，必须分别建档')
  assert.deepEqual([a.brand, a.ip_name], ['小云茶坊', '海星乐团'])
  // 主表沿用该篇原文写法，身份与规范名统一在实体表。
  assert.deepEqual([b.brand, b.ip_name], ['小云·茶坊', '雨城'])
  auditEntity(done.independent, { key: '小云茶坊', role: 'brand', canonical: '小云茶坊',
    names: ['小云茶坊', '小云·茶坊'], collabIds: [a.id, b.id] })
  const links = done.independent.relations.collab_participants.filter(p => p.collab_id === b.id)
  assert.ok(links.some(p => p.original_name === '小云·茶坊'), '参与方保留原文写法')
})

test('E2 PHANTACI / PHANTACi：大小写变体共用一个实体', async t => {
  const db = await database(t)
  const before = await collectionSnapshot(db, now)
  const result = chain(before, variantCases('PHANTACI', 'PHANTACi'))
  assert.equal(result.plan.operations.length, 2, JSON.stringify(result.plan.skipped))
  const done = await commit(db, result)
  assert.equal(done.res.counts.inserted, 2)
  const ids = done.independent.items.filter(x => /9700[12]$/.test(x.url)).map(x => x.id)
  auditEntity(done.independent, { key: 'phantaci', role: 'brand', canonical: 'PHANTACI',
    names: ['PHANTACI', 'PHANTACi'], collabIds: ids })
})

test('E3 POP MART / POPMART：词典规范名优先，两种写法都保留', async t => {
  const db = await database(t)
  const before = await collectionSnapshot(db, now)
  const result = chain(before, variantCases('POP MART', 'POPMART'))
  assert.equal(result.plan.operations.length, 2, JSON.stringify(result.plan.skipped))
  const done = await commit(db, result)
  const rows = done.independent.items.filter(x => /9700[12]$/.test(x.url))
  assert.equal(rows.length, 2)
  assert.deepEqual(rows.map(x => x.brand), ['泡泡玛特', '泡泡玛特'])
  auditEntity(done.independent, { key: '泡泡玛特', role: 'brand', canonical: '泡泡玛特',
    names: ['POP MART', 'POPMART'], collabIds: rows.map(x => x.id) })
})

test('E4 喜羊羊和灰太狼 / 喜羊羊与灰太狼：连接词变体共用一个 IP 实体', async t => {
  const db = await database(t)
  const before = await collectionSnapshot(db, now)
  const cases = [
    { ...doc({ url: 'https://socialbeta.com/campaign/97001', title: '三全 × 喜羊羊和灰太狼 联名汤圆',
      body: '三全今日官宣携手喜羊羊和灰太狼推出联名汤圆。' }),
      scenes: [sc({ brand: '三全', ip: '喜羊羊和灰太狼', issuer: '三全', announcement: 'claimed',
        products: gift('联名汤圆') })] },
    { ...doc({ url: 'https://socialbeta.com/campaign/97002', title: '五芳斋 × 喜羊羊与灰太狼 联名粽子',
      body: '五芳斋今日官宣携手喜羊羊与灰太狼推出联名粽子。' }),
      scenes: [sc({ brand: '五芳斋', ip: '喜羊羊与灰太狼', issuer: '五芳斋', announcement: 'claimed',
        products: gift('联名粽子') })] },
  ]
  const result = chain(before, cases)
  assert.equal(result.plan.operations.length, 2, JSON.stringify(result.plan.skipped))
  const done = await commit(db, result)
  const rows = done.independent.items.filter(x => /9700[12]$/.test(x.url))
  assert.equal(rows.length, 2)
  auditEntity(done.independent, { key: '喜羊羊&灰太狼', role: 'ip', canonical: '喜羊羊与灰太狼',
    names: ['喜羊羊和灰太狼', '喜羊羊与灰太狼'], collabIds: rows.map(x => x.id) })
})

test('E5 同批四篇含同主体多写法的不同活动，全部入库且实体仍唯一', async t => {
  const db = await database(t)
  const before = await collectionSnapshot(db, now)
  const spellings = ['小云茶坊', '小云·茶坊', '小云 茶坊', '小云・茶坊']
  const ips = ['海星乐团', '雨城', '星野乐园', '月白茶坊']
  const cases = spellings.map((brand, i) => ({
    ...doc({ url: `https://socialbeta.com/campaign/9710${i + 1}`, title: `${brand} × ${ips[i]} 联名礼盒`,
      body: `${brand}今日官宣携手${ips[i]}推出联名礼盒。` }), scenes: [claimed(brand, ips[i])] }))
  const result = chain(before, cases)
  assert.equal(result.plan.operations.length, 4, JSON.stringify(result.plan.skipped))
  const done = await commit(db, result)
  assert.equal(done.res.counts.inserted, 4)
  const rows = done.independent.items.filter(x => /9710[1-4]$/.test(x.url))
  assert.equal(rows.length, 4)
  assert.deepEqual([...new Set(rows.map(x => x.ip_name))].sort(), [...ips].sort())
  auditEntity(done.independent, { key: '小云茶坊', role: 'brand', canonical: '小云茶坊',
    names: spellings, collabIds: rows.map(x => x.id) })
})

test('E6 库内已有规范实体后追加新活动：复用原实体与原规范名，不新建身份', async t => {
  const db = await database(t)
  const before = await collectionSnapshot(db, now)
  const first = chain(before, variantCases('小云·茶坊', '小云·茶坊', '海星乐团', '海星乐团').slice(0, 1))
  assert.equal(first.plan.operations.length, 1, JSON.stringify(first.plan.skipped))
  const one = await commit(db, first)
  const seeded = one.independent.relations.entities.find(e => e.canonical_name === '小云·茶坊')
  assert.ok(seeded, '首批按当时唯一写法建实体')

  const mid = await collectionSnapshot(db, now)
  const second = chain(mid, [{ ...doc({ url: 'https://socialbeta.com/campaign/97201',
    title: '小云茶坊 × 雨城 联名礼盒', body: '小云茶坊今日官宣携手雨城推出联名礼盒。' }),
    scenes: [claimed('小云茶坊', '雨城')] }], { batch: nextBatch('e6b') })
  assert.equal(second.plan.operations.length, 1, JSON.stringify(second.plan.skipped))
  const two = await commit(db, second)
  const row = two.independent.items.find(x => x.url === 'https://socialbeta.com/campaign/97201')
  assert.ok(row)
  assert.equal(row.brand, '小云·茶坊', '库内规范名优先，不被本批写法改写')
  const entity = auditEntity(two.independent, { key: '小云茶坊', role: 'brand', canonical: '小云·茶坊',
    names: ['小云·茶坊', '小云茶坊'], collabIds: [one.independent.items.at(-1).id, row.id] })
  assert.equal(entity.entity_id, seeded.entity_id)
})

test('E7 同一实体同批参与 create、split、append，三类操作共用一条实体记录', async t => {
  const db = await database(t)
  const before = await collectionSnapshot(db, now)
  const seed = chain(before, [{ ...doc({ url: 'https://socialbeta.com/campaign/97301',
    title: '小云茶坊 × 海星乐团 星夜奇缘第一波联名礼盒', body: '小云茶坊今日官宣携手海星乐团推出星夜奇缘第一波联名礼盒。' }),
    scenes: [claimed('小云茶坊', '海星乐团', { theme: '星夜奇缘', wave: '第一波' })] }])
  const one = await commit(db, seed)
  const parent = one.independent.items.find(x => x.url === 'https://socialbeta.com/campaign/97301')
  assert.ok(parent)

  const mid = await collectionSnapshot(db, now)
  const article = doc({ url: 'https://socialbeta.com/campaign/97302', title: '小云·茶坊 海星乐团 星夜奇缘活动公告',
    body: '小云·茶坊与海星乐团正式推出星夜奇缘第一波联名礼盒。\n小云·茶坊与海星乐团正式推出星夜奇缘第二波联名礼盒。' })
  const result = chain(mid, [
    { ...article, scenes: [
      sc({ frag: 's1', brand: '小云·茶坊', ip: '海星乐团', issuer: '小云·茶坊', announcement: 'claimed',
        theme: '星夜奇缘', wave: '第一波', products: gift('联名礼盒') }),
      sc({ frag: 's2', brand: '小云·茶坊', ip: '海星乐团', issuer: '小云·茶坊', announcement: 'claimed',
        theme: '星夜奇缘', wave: '第二波', refs: [2], products: [{ name: '联名礼盒', refs: [2] }] }),
    ] },
    { ...doc({ url: 'https://socialbeta.com/campaign/97303', title: '小云茶坊 × 雨城 联名礼盒',
      body: '小云茶坊今日官宣携手雨城推出联名礼盒。' }), scenes: [claimed('小云茶坊', '雨城')] },
  ], { batch: nextBatch('e7b') })
  const kinds = result.plan.operations.map(o => o.kind).sort()
  assert.deepEqual(kinds, ['append', 'create', 'split'], JSON.stringify(result.plan.skipped))
  const done = await commit(db, result)
  assert.deepEqual(done.res.counts, { inserted: 2, filled: 0, products: 0, sources: 3 })
  const created = done.independent.items.find(x => x.url === 'https://socialbeta.com/campaign/97303')
  const split = done.independent.items.find(x => x.url === article.url + '#pair-s2')
  assert.ok(created && split)
  auditEntity(done.independent, { key: '小云茶坊', role: 'brand', canonical: '小云茶坊',
    names: ['小云茶坊', '小云·茶坊'], collabIds: [parent.id, created.id, split.id] })
  assert.equal(done.independent.relations.collection_activities.find(a => a.collab_id === split.id).parent_id, parent.id)
})

test('E8 同批含无关正常联名与歧义候选：歧义项隔离，其余照常入库', async t => {
  const db = await database(t)
  const before = await collectionSnapshot(db, now)
  const cases = [
    ...variantCases('小云茶坊', '小云·茶坊'),
    { ...doc({ url: 'https://socialbeta.com/campaign/97003', title: '松风茶社 × 月白星球 联名礼盒',
      body: '松风茶社今日官宣携手月白星球推出联名礼盒。' }), scenes: [claimed('松风茶社', '月白星球')] },
    { ...doc({ url: 'https://socialbeta.com/campaign/97004', title: '灯塔茶社雨城联名礼盒开箱',
      body: '灯塔茶社与雨城正式推出联名礼盒。' }), scenes: [claimed('灯塔茶社', '雨城')] },
  ]
  const result = chain(before, cases)
  assert.equal(result.plan.operations.length, 3, JSON.stringify(result.plan.skipped))
  assert.equal(result.plan.skipped.length, 1)
  assert.equal(result.review.items.find(i => i.url === 'https://socialbeta.com/campaign/97004').status, 'HOLD')
  const done = await commit(db, result)
  assert.equal(done.res.counts.inserted, 3)
  assert.equal(done.independent.items.some(x => x.url === 'https://socialbeta.com/campaign/97004'), false)
  const ids = ['97001', '97002'].map(n => done.independent.items.find(x => x.url.endsWith(n)).id)
  auditEntity(done.independent, { key: '小云茶坊', role: 'brand', canonical: '小云茶坊',
    names: ['小云茶坊', '小云·茶坊'], collabIds: ids })
})

test('E9 交换输入顺序：实体身份、规范名与活动归属完全一致', async t => {
  const build = async (t, cases) => {
    const db = await database(t)
    const before = await collectionSnapshot(db, now)
    const result = chain(before, cases, { batch: nextBatch('e9') })
    assert.equal(result.plan.operations.length, 2, JSON.stringify(result.plan.skipped))
    const done = await commit(db, result)
    const rows = done.independent.items.filter(x => /9700[12]$/.test(x.url))
      .map(x => ({ url: x.url, brand: x.brand, ip_name: x.ip_name })).sort((a, b) => a.url.localeCompare(b.url))
    const entities = done.independent.relations.entities.map(e => [e.entity_id, e.canonical_name, e.kind]).sort()
    const aliases = done.independent.relations.entity_aliases.map(a => [a.entity_id, a.alias]).sort()
    const links = done.independent.relations.collab_participants
      .map(p => [p.entity_id, p.role, p.original_name, p.position]).sort()
    return { rows, entities, aliases, links }
  }
  const forward = await build(t, variantCases('小云茶坊', '小云·茶坊'))
  const backward = await build(t, [...variantCases('小云茶坊', '小云·茶坊')].reverse())
  assert.deepEqual(backward.rows, forward.rows)
  assert.deepEqual(backward.entities, forward.entities)
  assert.deepEqual(backward.aliases, forward.aliases)
  assert.deepEqual(backward.links, forward.links)
})

test('E10 同批重放与跨批重跑：零增量，实体与别名不重复', async t => {
  const db = await database(t)
  const before = await collectionSnapshot(db, now)
  const result = chain(before, variantCases('小云茶坊', '小云·茶坊'))
  const done = await commit(db, result)
  const again = await (await import('../cloud-adapter.mjs')).commitCloud(done.opts)
  assert.deepEqual([again.status, again.writes], ['unchanged', 0])

  const mid = await collectionSnapshot(db, now)
  const rerun = chain(mid, variantCases('小云茶坊', '小云·茶坊'), { batch: nextBatch('e10b') })
  assert.equal(rerun.plan.operations.length, 0, JSON.stringify(rerun.plan.operations))
  const zero = await commit(db, rerun)
  assert.equal(zero.res.status, 'zero')
  assert.ok(sameTables(mid, zero.independent))
  assert.equal(zero.independent.relations.entities.filter(e => entityKey(e.canonical_name) === '小云茶坊').length, 1)
})

// ───────────────── 二、同场多来源主体不全 ─────────────────

const brief = { ...doc({ url: 'https://socialbeta.com/campaign/97401', title: '青野咖啡 × 白山书店 星夜奇缘联名',
  body: '青野咖啡与白山书店正式公布星夜奇缘联名。' }),
  scenes: [sc({ brand: '青野咖啡', ip: '白山书店', issuer: null, theme: '星夜奇缘' })] }
const full = { ...doc({ url: 'https://socialbeta.com/campaign/97402',
  title: '青野咖啡携手白山书店与云上美术馆公布星夜奇缘联名',
  body: '青野咖啡携手白山书店与云上美术馆正式公布星夜奇缘联名。' }),
  scenes: [sc({ parties: [{ name: '青野咖啡', role: 'brand', refs: [1] }, { name: '白山书店', role: 'ip', refs: [1] },
    { name: '云上美术馆', role: 'organization', refs: [1] }], issuer: '青野咖啡', theme: '星夜奇缘' })] }

test('E11 简讯与完整稿同批：以完整主体建档，简讯作补充来源不再阻断', async t => {
  const db = await database(t)
  const before = await collectionSnapshot(db, now)
  const separateA = chain(before, [brief], { batch: nextBatch('e11a') })
  assert.equal(separateA.plan.operations.length, 1, '简讯单独输入可新增')
  const db2 = await database(t)
  const separateB = chain(await collectionSnapshot(db2, now), [full], { batch: nextBatch('e11b') })
  assert.equal(separateB.plan.operations.length, 1, '完整稿单独输入可新增')

  const result = chain(before, [brief, full], { batch: nextBatch('e11c') })
  // 两篇在匹配层归并为同一场，逐项审核按场记一条 PASS，来源两条。
  assert.equal(result.review.summary.pass, 1, JSON.stringify(result.review.items))
  assert.equal(result.review.items[0].sources.length, 2)
  assert.equal(result.plan.operations.length, 1, JSON.stringify(result.plan.skipped))
  const op = result.plan.operations[0]
  assert.equal(op.kind, 'create')
  assert.equal(op.after.main.url, full.url, '完整稿作主稿，主表 brand 沿用其原文写法')
  assert.equal(op.after.sources.length, 2, '两篇都作为来源保留')
  assert.equal(op.isolated, undefined, '子集来源不应被隔离')
  assert.deepEqual(op.after.participants.map(p => [p.name, p.role]).sort(),
    [['青野咖啡', 'brand'], ['白山书店', 'ip'], ['云上美术馆', 'organization']].sort())
  const done = await commit(db, result)
  assert.deepEqual(done.res.counts, { inserted: 1, filled: 0, products: 0, sources: 2 })
  const row = done.independent.items.find(x => x.url === op.after.main.url)
  assert.ok(row)
  assert.equal(done.independent.relations.collab_sources.filter(s => s.collab_id === row.id).length, 2)
  assert.deepEqual(done.independent.relations.collab_participants.filter(p => p.collab_id === row.id)
    .map(p => [p.original_name, p.role]).sort(),
    [['青野咖啡', 'brand'], ['白山书店', 'ip'], ['云上美术馆', 'organization']].sort())
  assert.deepEqual(done.independent.relations.collab_sources.filter(s => s.collab_id === row.id)
    .map(s => s.original_url).sort(), [brief.url, full.url].sort())
})

test('E12 完整稿在前、简讯在后同样成立，且交换顺序结果一致', async t => {
  const run = async cases => {
    const db = await database(t)
    const before = await collectionSnapshot(db, now)
    const result = chain(before, cases, { batch: nextBatch('e12') })
    assert.equal(result.plan.operations.length, 1, JSON.stringify(result.plan.skipped))
    const done = await commit(db, result)
    const row = done.independent.items.at(-1)
    return { url: row.url, brand: row.brand, ip_name: row.ip_name,
      parties: done.independent.relations.collab_participants.filter(p => p.collab_id === row.id)
        .map(p => [p.original_name, p.role]).sort(),
      sources: done.independent.relations.collab_sources.filter(s => s.collab_id === row.id)
        .map(s => s.original_url).sort() }
  }
  const a = await run([brief, full])
  const b = await run([full, brief])
  assert.deepEqual(b.parties, a.parties)
  assert.deepEqual(b.sources, a.sources)
  assert.deepEqual([b.brand, b.ip_name], [a.brand, a.ip_name])
})

test('E13 实质主体冲突不强制合并：隔离冲突来源后主稿仍可独立执行', async t => {
  const db = await database(t)
  const before = await collectionSnapshot(db, now)
  // 第三篇把同一企划的另一方换成别的机构：与完整稿互不覆盖，属实质冲突。
  const rival = { ...doc({ url: 'https://socialbeta.com/campaign/97403',
    title: '青野咖啡携手白山书店与松林美术馆公布星夜奇缘联名',
    body: '青野咖啡携手白山书店与松林美术馆正式公布星夜奇缘联名。' }),
    scenes: [sc({ parties: [{ name: '青野咖啡', role: 'brand', refs: [1] }, { name: '白山书店', role: 'ip', refs: [1] },
      { name: '松林美术馆', role: 'organization', refs: [1] }], issuer: '青野咖啡', theme: '星夜奇缘' })] }
  const result = chain(before, [brief, full, rival], { batch: nextBatch('e13') })
  // 匹配层把互不覆盖的第三篇判为另一场：写入层不得把两个冲突机构塞进同一活动。
  assert.ok(result.plan.operations.length >= 1 && result.plan.operations.length <= 2,
    JSON.stringify(result.plan.skipped))
  for (const op of result.plan.operations) {
    const names = op.after.participants.map(p => p.name)
    assert.ok(!(names.includes('云上美术馆') && names.includes('松林美术馆')), '冲突主体不得同时写入')
  }
  if (result.plan.operations.length) {
    const done = await commit(db, result)
    assert.equal(done.res.counts.inserted, result.plan.operations.length)
    for (const id of done.independent.items.filter(x => !before.items.some(b => b.id === x.id)).map(x => x.id)) {
      const stored = done.independent.relations.collab_participants.filter(p => p.collab_id === id).map(p => p.original_name)
      assert.ok(!(stored.includes('云上美术馆') && stored.includes('松林美术馆')))
    }
  } else {
    assert.ok(result.plan.skipped.length >= 1)
    const conn = await connection(db)
    assert.ok(sameTables(before, (await cloudSnapshot(conn.query, () => now)).value))
  }
})