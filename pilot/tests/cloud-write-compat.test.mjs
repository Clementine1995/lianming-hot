// B9 写入链路兼容性验收：新收录口径经「准入→匹配→逐项审核→冻结计划→云端复算→
// 受信函数事务→RETURNING→独立回读→对账→幂等重跑」全链路，在 PGlite 隔离库跑真实约束。
// 与 p0-4-acceptance 的区别：那里用本地模拟写入器，这里只走 cloud-adapter + cloud-sql 的生产入口。
import test from 'node:test'
import assert from 'node:assert/strict'
import { database, now } from '../activity-fixture.mjs'
import { collectionSnapshot } from '../collection-migration.mjs'
import { commitCloud, cloudSnapshot } from '../cloud-adapter.mjs'
import { installSQL, applySQL, guardSQL } from '../cloud-sql.mjs'
import { sameTables } from '../activity-check.mjs'
import { rollbackSQL } from '../cloud-rollback.mjs'
import { snapshotDigest } from '../collection-snapshot.mjs'
import { hash, revision } from '../store.mjs'
import { DAY, doc, sc, chain, connection, ledger, commit, nextBatch } from './cloud-harness.mjs'

// ───────────────── 1. 新收录场景经云端受信函数写入 ─────────────────

test('C1 九类新收录场景全部通过云端复算、受信事务与独立回读', async t => {
  const db = await database(t)
  const before = await collectionSnapshot(db, now)
  const cases = [
    { key: '纯游戏联动无实物', title: '王者荣耀官宣与喜羊羊与灰太狼联动',
      body: '王者荣耀官宣与喜羊羊与灰太狼联动，游戏内上线限定皮肤和道具。',
      scenes: [sc({ brand: '王者荣耀', ip: '喜羊羊与灰太狼', roleBrand: 'ip', issuer: '王者荣耀', announcement: 'claimed' })],
      expect: { brand: '王者荣耀', ip_name: '喜羊羊与灰太狼', collab_type: 'collab', parties: [['王者荣耀', 'ip'], ['喜羊羊与灰太狼', 'ip']] } },
    { key: '可参与快闪', title: 'Off-White 携手 JISOO 举办游园主题快闪',
      body: 'Off-White 携手 JISOO 举办以游园为主题的快闪店，开放预约，游客可互动打卡。',
      scenes: [sc({ brand: 'Off-White', ip: 'JISOO', issuer: 'Off-White', theme: '游园' })],
      expect: { brand: 'Off-White', ip_name: 'JISOO', collab_type: 'collab', parties: [['Off-White', 'brand'], ['JISOO', 'ip']] } },
    { key: '主题展览', title: '风灯邮局与云朵剧场联合举办星空主题展览',
      body: '风灯邮局与云朵剧场联合举办星空主题展览，观众可购票入场体验投影互动。',
      scenes: [sc({ brand: '风灯邮局', ip: '云朵剧场', issuer: '风灯邮局', theme: '星空' })],
      expect: { brand: '风灯邮局', ip_name: '云朵剧场', collab_type: 'collab', parties: [['风灯邮局', 'brand'], ['云朵剧场', 'ip']] } },
    { key: '单IP授权brand空', title: '星岛正版授权周边发布',
      body: '星岛正版授权周边正式发布。',
      scenes: [sc({ brand: null, ip: '星岛', type: 'licensing', issuer: null })],
      expect: { brand: null, ip_name: '星岛', collab_type: 'licensing', parties: [['星岛', 'ip']] } },
    { key: '两个IP合作', title: '幻境编年史与星海剧场版公布跨作品联动',
      body: '幻境编年史与星海剧场版正式公布跨作品联动，双方将共同创作特别篇章。',
      scenes: [sc({ brand: '幻境编年史', ip: '星海剧场版', roleBrand: 'ip', issuer: '幻境编年史', announcement: 'claimed' })],
      expect: { brand: '幻境编年史', ip_name: '星海剧场版', collab_type: 'collab', parties: [['幻境编年史', 'ip'], ['星海剧场版', 'ip']] } },
    { key: '两个品牌合作', title: '青野咖啡与白山书店联合举办星夜主题展览',
      body: '青野咖啡与白山书店联合举办星夜主题展览，观众可购票入场体验投影互动。',
      scenes: [sc({ brand: '青野咖啡', ip: '白山书店', roleIp: 'brand', issuer: '青野咖啡', theme: '星夜' })],
      expect: { brand: '青野咖啡', ip_name: null, collab_type: 'collab', parties: [['青野咖啡', 'brand'], ['白山书店', 'brand']] } },
    { key: '三方参与', title: '松林茶社携手星海剧场与云上美术馆共同举办星空主题展览',
      body: '松林茶社携手星海剧场与云上美术馆共同举办星空主题展览，观众可购票入场体验投影互动。',
      scenes: [sc({ parties: [{ name: '松林茶社', role: 'brand', refs: [1] }, { name: '星海剧场', role: 'ip', refs: [1] },
        { name: '云上美术馆', role: 'organization', refs: [1] }], issuer: '松林茶社', theme: '星空' })],
      expect: { brand: '松林茶社', ip_name: '星海剧场', collab_type: 'collab',
        parties: [['松林茶社', 'brand'], ['星海剧场', 'ip'], ['云上美术馆', 'organization']] } },
    { key: '官宣未定档预告', title: '三全 × 喜羊羊与灰太狼 联名预告',
      body: '三全发布与喜羊羊与灰太狼的联名预告，将推出联名汤圆，尚未定档。',
      scenes: [sc({ brand: '三全', ip: '喜羊羊与灰太狼', issuer: '三全', announcement: 'claimed' })],
      expect: { brand: '三全', ip_name: '喜羊羊与灰太狼', collab_type: 'collab', phase: 'upcoming', parties: [['三全', 'brand'], ['喜羊羊与灰太狼', 'ip']] } },
    { key: '商品图片日期全缺且市场unknown', title: '灯塔茶社 × 雨城 联名官宣',
      body: '灯塔茶社与雨城正式官宣联名合作，具体商品尚未公布。',
      scenes: [sc({ brand: '灯塔茶社', ip: '雨城', issuer: '灯塔茶社', announcement: 'claimed' })],
      expect: { brand: '灯塔茶社', ip_name: '雨城', collab_type: 'collab', parties: [['灯塔茶社', 'brand'], ['雨城', 'ip']] } },
  ]
  const result = chain(before, cases.map((c, i) =>
    ({ ...doc({ url: `https://socialbeta.com/campaign/${95101 + i}`, title: c.title, body: c.body }), scenes: c.scenes })))
  assert.equal(result.admission.items.length, cases.length, JSON.stringify(result.admission.skipped))
  assert.equal(result.review.summary.pass, cases.length, JSON.stringify(result.review.items.filter(i => i.status !== 'PASS')))
  assert.equal(result.plan.status, 'ready', JSON.stringify(result.plan))
  assert.equal(result.plan.operations.length, cases.length, JSON.stringify(result.plan.skipped))
  assert.equal(result.plan.frozen.review, hash(result.review))
  assert.deepEqual(result.plan.review, { digest: result.review.digest, summary: result.review.summary })

  const done = await commit(db, result)
  assert.equal(done.res.status, 'complete')
  assert.equal(done.res.writes, cases.length)
  assert.equal(done.res.confirmed, cases.length)
  assert.equal(done.res.readback, cases.length)
  assert.deepEqual(done.res.counts, { inserted: cases.length, filled: 0, products: 0, sources: cases.length })
  assert.equal(done.writes(), 1, '只发一次写请求')
  const added = done.independent.items.filter(x => !before.items.some(b => b.id === x.id))
  assert.equal(added.length, cases.length)
  for (const [i, c] of cases.entries()) {
    const url = `https://socialbeta.com/campaign/${95101 + i}`
    const row = added.find(r => r.url === url)
    assert.ok(row, c.key)
    assert.deepEqual([row.brand, row.ip_name, row.collab_type], [c.expect.brand, c.expect.ip_name, c.expect.collab_type], c.key)
    assert.deepEqual([row.region, row.start_date, row.end_date, row.image_url, row.product, row.phase, row.date_source],
      ['unknown', null, null, null, null, c.expect.phase ?? null, null], c.key)
    assert.deepEqual(done.independent.relations.collab_participants.filter(p => p.collab_id === row.id)
      .map(p => [p.original_name, p.role]).sort(), [...c.expect.parties].sort(), c.key)
    assert.equal(done.independent.relations.collab_sources.filter(s => s.collab_id === row.id).length, 1, c.key)
    assert.equal(done.independent.details.some(d => d.collab_id === row.id), false, c.key)
  }
  // 同批重放：零增量、不再发写请求。
  const again = await commitCloud(done.opts)
  assert.deepEqual([again.status, again.writes], ['unchanged', 0])
  assert.equal(done.writes(), 1)
})

// ───────────────── 2. 多来源补证、只补来源、只补空字段 ─────────────────

test('C2 同场多来源互证建档，跨批次只补来源与只补空字段均沿用原 ID', async t => {
  const db = await database(t)
  const before = await collectionSnapshot(db, now)
  const a = doc({ url: 'https://socialbeta.com/campaign/95201', title: '云朵剧场 × 风灯邮局 星夜奇缘企划',
    body: '云朵剧场与风灯邮局联名企划名为星夜奇缘。' })
  const b = doc({ url: 'https://www.gamersky.com/news/202612/952002.shtml', sourceId: 'gamersky',
    title: '云朵剧场携手风灯邮局开启星夜奇缘联名', body: '云朵剧场与风灯邮局正式开启星夜奇缘联名活动。' })
  const scene = () => sc({ brand: '云朵剧场', ip: '风灯邮局', issuer: null, theme: '星夜奇缘' })
  const first = chain(before, [{ ...a, scenes: [scene()] }, { ...b, scenes: [scene()] }])
  assert.equal(first.plan.operations.length, 1, JSON.stringify(first.plan.skipped))
  assert.equal(first.plan.operations[0].after.sources.length, 2)
  const one = await commit(db, first)
  assert.deepEqual(one.res.counts, { inserted: 1, filled: 0, products: 0, sources: 2 })
  const row = one.independent.items.find(x => x.url === a.url)
  assert.ok(row)
  assert.equal(one.independent.relations.collab_sources.filter(s => s.collab_id === row.id).length, 2)

  // 跨批次同场同版本再次出现：无变化，只读核验，不刷版本。
  const mid = await collectionSnapshot(db, now)
  const repeat = chain(mid, [{ ...a, scenes: [scene()] }, { ...b, scenes: [scene()] }], { batch: nextBatch('cw2b') })
  assert.equal(repeat.plan.operations.length, 0, JSON.stringify(repeat.plan.operations))
  assert.equal(repeat.plan.status, 'ready')
  const zero = await commit(db, repeat)
  assert.equal(zero.res.status, 'zero')
  assert.equal(zero.writes(), 0)
  assert.ok(sameTables(mid, zero.independent))

  // 同场第三个独立来源：只补来源，不新建活动、不改已审字段。
  const c = doc({ url: 'https://www.bjnews.com.cn/detail/9520031234567890.html', sourceId: 'so-news',
    title: '云朵剧场与风灯邮局星夜奇缘联名公布', body: '云朵剧场与风灯邮局正式公布星夜奇缘联名活动。' })
  c.originalMetadata = true
  const third = chain(mid, [{ ...a, scenes: [scene()] }, { ...b, scenes: [scene()] }, { ...c, scenes: [scene()] }],
    { batch: nextBatch('cw2c') })
  assert.equal(third.plan.operations.length, 1, JSON.stringify(third.plan.skipped))
  const append = third.plan.operations[0]
  assert.equal(append.kind, 'append')
  assert.equal(append.target.collab_id, row.id)
  assert.deepEqual(append.after.main, {}, '只补来源不得改动主表字段')
  assert.deepEqual(append.after.sources.map(s => s.original_url), [c.url])
  const more = await commit(db, third)
  assert.deepEqual(more.res.counts, { inserted: 0, filled: 0, products: 0, sources: 1 })
  assert.equal(more.independent.items.filter(x => x.url === a.url).length, 1)
  assert.equal(more.independent.relations.collab_sources.filter(s => s.collab_id === row.id).length, 3)
  assert.deepEqual(more.independent.items.find(x => x.id === row.id), { ...row }, '已审核字段未被覆盖')
})

test('C3 已有活动只补空字段：受信函数 coalesce 补入，修订号加一，其余字段不动', async t => {
  const db = await database(t)
  // 只清空主表 brand，参与方关系保持完整，模拟历史脏数据缺字段。
  await db.exec('UPDATE public.collabs SET brand=NULL WHERE id=1')
  const before = await collectionSnapshot(db, now)
  const src = { site: 'https://socialbeta.com/campaign/', sourceId: 'socialbeta-index', date: DAY,
    docs: [{ brand: '喜茶', ip: '原神', url: 'https://socialbeta.com/campaign/95301',
      title: '喜茶 × 《原神》冬雪系列第二波联名官宣',
      body: '喜茶今日官宣携手《原神》推出冬雪系列第二波。上海门店开售冬雪礼盒，售价29元。' }] }
  const result = chain(before, [{ ...doc(src.docs[0]),
    scenes: [sc({ brand: '喜茶', ip: '原神', issuer: '喜茶', announcement: 'claimed', theme: '冬雪系列', wave: '第二波',
      market: 'cn', marketEvidence: [{ scope: '上海门店', refs: [2] }],
      products: [{ name: '冬雪礼盒', priceText: '29元', channel: '上海门店', limits: [], refs: [2] }] })] }])
  assert.equal(result.plan.operations.length, 1, JSON.stringify(result.plan.skipped))
  const op = result.plan.operations[0]
  assert.equal(op.kind, 'append')
  assert.equal(op.target.collab_id, 1)
  assert.deepEqual(op.after.main, { brand: '喜茶' })
  assert.equal(op.after.activity.revision, op.expected.activity.revision + 1)
  const done = await commit(db, result)
  assert.deepEqual(done.res.counts, { inserted: 0, filled: 1, products: 0, sources: 1 })
  const row = done.independent.items.find(x => x.id === 1)
  assert.equal(row.brand, '喜茶')
  assert.deepEqual({ ...row, brand: null }, before.items.find(x => x.id === 1))
  assert.equal(done.independent.relations.collection_activities.find(x => x.collab_id === 1).revision,
    before.relations.collection_activities.find(x => x.collab_id === 1).revision + 1)
})

// ───────────────── 3. 一文多场与逐场隔离 ─────────────────

test('C4 一文多场分别新增，另一场被隔离不牵连合格场次', async t => {
  const db = await database(t)
  const before = await collectionSnapshot(db, now)
  const cross = doc({ url: 'https://socialbeta.com/campaign/95401',
    title: '南风茶社晨星快车与松林茶社星海剧场联名商品',
    body: '南风茶社携手晨星快车正式公布联名礼盒。\n松林茶社携手星海剧场正式公布联名杯套，售价39元，在杭州门店发售。' })
  const rumor = doc({ url: 'https://socialbeta.com/campaign/95402',
    title: '灯塔茶社雨城联名礼盒与星岛月白茶坊动态',
    body: '灯塔茶社携手雨城正式公布联名礼盒。\n另有网传星岛与月白茶坊将推出联名饮品，尚未官宣。' })
  const result = chain(before, [
    { ...cross, scenes: [
      sc({ frag: 's1', brand: '南风茶社', ip: '晨星快车', issuer: '南风茶社', announcement: 'claimed',
        products: [{ name: '联名礼盒', refs: [1] }] }),
      sc({ frag: 's2', brand: '松林茶社', ip: '星海剧场', issuer: '松林茶社', announcement: 'claimed', refs: [2],
        market: 'cn', marketEvidence: [{ scope: '杭州门店', refs: [2] }],
        products: [{ name: '联名杯套', priceText: '39元', channel: '杭州门店', refs: [2] }] }),
    ] },
    { ...rumor, scenes: [
      sc({ frag: 's1', brand: '灯塔茶社', ip: '雨城', issuer: '灯塔茶社', announcement: 'claimed',
        products: [{ name: '联名礼盒', refs: [1] }] }),
      sc({ frag: 's2', brand: '星岛', ip: '月白茶坊', issuer: null, type: 'rumor', announcement: 'unconfirmed', refs: [2] }),
    ] },
  ])
  assert.equal(result.plan.operations.length, 3, JSON.stringify(result.plan.skipped))
  assert.deepEqual(result.plan.operations.map(o => o.after.main.url).sort(),
    [cross.url + '#pair-s1', cross.url + '#pair-s2', rumor.url + '#pair-s1'].sort())
  // 传闻场在准入/匹配层就被隔离，不会带着 PASS 混进正式计划。
  assert.equal(result.matches.find(m => m.doc.url === rumor.url && m.doc.fragmentId === 's2').decision, 'hold')
  assert.equal(result.review.items.some(i => i.url === rumor.url && i.fragmentId === 's2' && i.status === 'PASS'), false)
  assert.equal(result.plan.skipped.length, 1)
  const done = await commit(db, result)
  assert.equal(done.res.writes, 3)
  const links = done.independent.relations.collab_sources.filter(s => s.original_url === cross.url)
  assert.deepEqual(links.map(s => s.fragment_id).sort(), ['s1', 's2'])
  assert.equal(new Set(links.map(s => s.source_id)).size, 1, '同一网址同版本共用一条来源版本')
  assert.equal(new Set(links.map(s => s.collab_id)).size, 2, '两场各自建档')
  assert.equal(done.independent.relations.collab_participants.some(p => p.original_name === '月白茶坊'), false)
})

test('C5 弱来源被拒后合格副来源仍独立建档并写入云端', async t => {
  const db = await database(t)
  const before = await collectionSnapshot(db, now)
  const weak = doc({ url: 'https://socialbeta.com/campaign/95501', title: '冬雪奇缘联名图鉴',
    body: '星河茶铺携手雨城发布冬雪奇缘联名图鉴。' })
  const good = doc({ url: 'https://www.gamersky.com/news/202612/955002.shtml', sourceId: 'gamersky',
    title: '星河茶铺携手雨城公布冬雪奇缘联名', body: '星河茶铺与雨城正式公布冬雪奇缘联名，推出联名礼盒。' })
  const result = chain(before, [
    { ...weak, scenes: [sc({ brand: '星河茶铺', ip: '雨城', issuer: '星河茶铺', theme: '冬雪奇缘' })] },
    { ...good, scenes: [sc({ brand: '星河茶铺', ip: '雨城', issuer: null, theme: '冬雪奇缘',
      products: [{ name: '联名礼盒', refs: [1] }] })] },
  ])
  assert.equal(result.review.items.find(i => i.url === weak.url).status, 'REJECT')
  assert.equal(result.review.items.find(i => i.url === good.url).status, 'PASS')
  assert.equal(result.plan.operations.length, 1, JSON.stringify(result.plan.skipped))
  assert.equal(result.plan.operations[0].after.main.url, good.url)
  const done = await commit(db, result)
  assert.equal(done.res.writes, 1)
  const row = done.independent.items.find(x => x.url === good.url)
  assert.ok(row)
  assert.equal(done.independent.relations.collab_sources.some(s => s.original_url === weak.url), false)
})

// ───────────────── 4. 纯 HOLD 与空计划 ─────────────────

test('C6 PASS 与 HOLD 混合只写合格场次；纯 HOLD 与真正空计划都不误报安全空跑', async t => {
  const db = await database(t)
  const before = await collectionSnapshot(db, now)
  const good = doc({ url: 'https://socialbeta.com/campaign/95601', title: '青禾咖啡 × 雾岛 联名礼盒',
    body: '青禾咖啡与雾岛正式推出联名礼盒。' })
  const hold = doc({ url: 'https://socialbeta.com/campaign/95602', title: '松风茶社月白星球联名开箱',
    body: '松风茶社与月白星球正式推出联名礼盒。' })
  const mixed = chain(before, [
    { ...good, scenes: [sc({ brand: '青禾咖啡', ip: '雾岛', issuer: '青禾咖啡', announcement: 'claimed',
      products: [{ name: '联名礼盒', refs: [1] }] })] },
    { ...hold, scenes: [sc({ brand: '松风茶社', ip: '月白星球', issuer: '松风茶社', announcement: 'claimed',
      products: [{ name: '联名礼盒', refs: [1] }] })] },
  ])
  assert.equal(mixed.review.items.find(i => i.url === hold.url).status, 'HOLD')
  assert.equal(mixed.plan.operations.length, 1, JSON.stringify(mixed.plan.skipped))
  assert.deepEqual(mixed.plan.skipped.map(s => s.reason), ['待核或不支持的变更'])
  const done = await commit(db, mixed)
  assert.equal(done.res.writes, 1)
  assert.equal(done.independent.items.some(x => x.url === hold.url), false)

  // 纯 HOLD：有候选但零操作，plan 为 blocked，不得当成安全空跑提交。
  const conn = await connection(db)
  const mid = await collectionSnapshot(db, now)
  const onlyHold = chain(mid, [{ ...hold, url: 'https://socialbeta.com/campaign/95603',
    scenes: [sc({ brand: '松风茶社', ip: '月白星球', issuer: '松风茶社', announcement: 'claimed',
      products: [{ name: '联名礼盒', refs: [1] }] })] }], { batch: nextBatch('cw6b') })
  assert.equal(onlyHold.review.summary.pass, 0)
  assert.equal(onlyHold.review.items[0].code, 'unboxing')
  assert.equal(onlyHold.plan.operations.length, 0)
  assert.equal(onlyHold.plan.status, 'blocked')
  assert.equal(onlyHold.plan.executable, false)
  await assert.rejects(commit(db, onlyHold), /变更计划不可执行/)
  assert.ok(sameTables(mid, (await cloudSnapshot(conn.query, () => now)).value))

  // 真正空计划：本批没有任何候选变更，按既有机制只读核验。
  const empty = chain(mid, [], { batch: nextBatch('cw6c') })
  assert.equal(empty.plan.status, 'ready')
  assert.equal(empty.plan.operations.length, 0)
  const zero = await commit(db, empty)
  assert.equal(zero.res.status, 'zero')
  assert.equal(zero.writes(), 0)
  assert.equal(zero.get('cloud-receipts').readback.confirmed, 0)

  // 纯 HOLD 不影响后续自然日批次：同批被隔离的稿件补上发布依据后可正常入库。
  const fixed = chain(mid, [{ ...hold, url: 'https://socialbeta.com/campaign/95604', title: '松风茶社 × 月白星球 联名礼盒',
    scenes: [sc({ brand: '松风茶社', ip: '月白星球', issuer: '松风茶社', announcement: 'claimed',
      products: [{ name: '联名礼盒', refs: [1] }] })] }], { batch: nextBatch('cw6d') })
  assert.equal(fixed.plan.operations.length, 1, JSON.stringify(fixed.plan.skipped))
  const later = await commit(db, fixed)
  assert.equal(later.res.writes, 1)
})

// ───────────────── 5. 事务安全与异常恢复（新口径下重验） ─────────────────

test('C7 新口径批次同样受基线漂移、关系失败、回执缺失与计划篡改保护', async t => {
  const db = await database(t)
  const before = await collectionSnapshot(db, now)
  const build = () => chain(before, [{ ...doc({ url: 'https://socialbeta.com/campaign/95701',
    title: '星岛正版授权周边发布', body: '星岛正版授权周边正式发布。' }),
    scenes: [sc({ brand: null, ip: '星岛', type: 'licensing', issuer: null })] }], { batch: nextBatch('cw7') })
  const conn = await connection(db)

  // 计划被改：摘要不符立即拒绝，不发写请求。
  const r0 = build()
  await assert.rejects(commitCloud({ query: conn.query, plan: { ...r0.plan, operations: [] },
    input: r0.frozen, ...ledger(), clock: () => now }), /摘要/)
  assert.equal(conn.writes(), 0)

  // 冻结材料被改：拒绝执行。
  const r1 = build()
  const tampered = structuredClone(r1.frozen)
  tampered.raw.items[0].body += '追加内容。'
  await assert.rejects(commitCloud({ query: conn.query, plan: r1.plan, input: tampered, ...ledger(), clock: () => now }))
  assert.equal(conn.writes(), 0)

  // 关系写入中途失败：整批回滚，主表与关系均无残留，且不得补发。
  const r2 = build()
  await db.exec('ALTER TABLE public.collab_sources ADD CONSTRAINT cw_stop CHECK (collab_id<3)')
  const l2 = ledger()
  await assert.rejects(commitCloud({ query: conn.query, plan: r2.plan, input: r2.frozen, ...l2, clock: () => now }), /cw_stop/)
  assert.equal(l2.get('cloud-receipts'), undefined)
  assert.ok(sameTables(before, (await cloudSnapshot(conn.query, () => now)).value))
  await assert.rejects(commitCloud({ query: conn.query, plan: r2.plan, input: r2.frozen, ...l2, clock: () => now }), /禁止重发/)
  await db.exec('ALTER TABLE public.collab_sources DROP CONSTRAINT cw_stop')

  // 写前到加锁之间发生漂移：云端 B9 baseline 拦截。
  const r3 = build()
  await assert.rejects(commitCloud({ query: async (mode, ...args) => {
    if (mode === 'write') await db.exec('UPDATE public.collection_activities SET revision=revision+1 WHERE collab_id=1')
    return conn.query(mode, ...args)
  }, plan: r3.plan, input: r3.frozen, ...ledger(), clock: () => now }), /B9 baseline/)
  await db.exec('UPDATE public.collection_activities SET revision=revision-1 WHERE collab_id=1')
  assert.ok(sameTables(before, (await cloudSnapshot(conn.query, () => now)).value))

  // 回执缺失：保持未知，不用回读替代 RETURNING，也不重发。
  const r4 = build()
  const l4 = ledger()
  await assert.rejects(commitCloud({ query: async (mode, ...args) => {
    const rows = await conn.query(mode, ...args)
    return mode === 'write' ? [] : rows
  }, plan: r4.plan, input: r4.frozen, ...l4, clock: () => now }), /RETURNING/)
  assert.equal(l4.get('cloud-receipts'), undefined)
  await assert.rejects(commitCloud({ query: conn.query, plan: r4.plan, input: r4.frozen, ...l4, clock: () => now }), /禁止重发/)
})

// ───────────────── 6. 同文章新增另一场 + 数据库层重复保护 ─────────────────

test('C8 同一文章旧场只补来源、新场独立分场，父活动与修订号正确', async t => {
  const db = await database(t)
  const before = await collectionSnapshot(db, now)
  const article = doc({ url: 'https://socialbeta.com/campaign/95801', title: '喜茶原神冬雪奇缘活动公告',
    body: '喜茶与原神正式公布冬雪奇缘第二波联名。\n喜茶与原神正式公布冬雪奇缘第三波联名。' })
  const result = chain(before, [{ ...article, scenes: [
    sc({ frag: 's1', brand: '喜茶', ip: '原神', issuer: '喜茶', announcement: 'claimed', theme: '冬雪奇缘', wave: '第二波' }),
    sc({ frag: 's2', brand: '喜茶', ip: '原神', issuer: '喜茶', announcement: 'claimed', theme: '冬雪奇缘', wave: '第三波', refs: [2] }),
  ] }])
  assert.equal(result.plan.operations.length, 2, JSON.stringify(result.plan.skipped))
  const append = result.plan.operations.find(o => o.kind === 'append')
  const split = result.plan.operations.find(o => o.kind === 'split')
  assert.ok(append && split, JSON.stringify(result.plan.operations.map(o => o.kind)))
  assert.equal(append.target.collab_id, 1)
  assert.deepEqual(append.after.main, {})
  // 旧场只补来源与空主题，不覆盖已审波次。
  assert.deepEqual(append.after.activity, { theme: '冬雪奇缘', revision: append.expected.activity.revision + 1 })
  assert.deepEqual([split.after.activity.wave, split.after.activity.parent_id], ['第三波', 1])
  const done = await commit(db, result)
  assert.deepEqual(done.res.counts, { inserted: 1, filled: 1, products: 0, sources: 2 })
  const links = done.independent.relations.collab_sources.filter(s => s.original_url === article.url)
  assert.deepEqual(links.map(s => [s.collab_id, s.fragment_id]).sort(), [[1, 's1'], [links.find(l => l.collab_id !== 1).collab_id, 's2']].sort())
  assert.equal(done.independent.items.length, before.items.length + 1)
  assert.equal(done.independent.relations.collection_activities.find(a => a.collab_id === 1).revision,
    before.relations.collection_activities.find(a => a.collab_id === 1).revision + 1)
})

test('C9 受信函数层重放与重复建档被批次校验和唯一约束拦截，整批无残留', async t => {
  const db = await database(t)
  const before = await collectionSnapshot(db, now)
  const result = chain(before, [{ ...doc({ url: 'https://socialbeta.com/campaign/95901',
    title: '星岛正版授权周边发布', body: '星岛正版授权周边正式发布。' }),
    scenes: [sc({ brand: null, ip: '星岛', type: 'licensing', issuer: null })] }])
  let payload = null
  const conn = await connection(db)
  const capture = async (mode, sql, args) => {
    if (mode === 'write') payload = JSON.parse(args[0])
    return conn.query(mode, sql, args)
  }
  const { get, put } = ledger()
  await commitCloud({ query: capture, plan: result.plan, input: result.frozen, get, put, clock: () => now })
  assert.ok(payload)
  const after = (await cloudSnapshot(conn.query, () => now)).value
  // 同批 payload 直接重放：受信函数自行拒绝，不依赖调用方自律。
  await assert.rejects(conn.query('write', applySQL, [JSON.stringify(payload)]), /B9 stale or repeated/)
  assert.ok(sameTables(after, (await cloudSnapshot(conn.query, () => now)).value))
  // 换批次号并刷新基线后重复建同一场：主表 url 唯一索引兜底，整批回滚。
  const fresh = Object.values((await conn.query('read', guardSQL))[0])[0]
  const replay = { ...payload, batch: DAY + '-daily235959', baseline: fresh }
  await assert.rejects(conn.query('write', applySQL, [JSON.stringify(replay)]), /duplicate key|unique/i)
  assert.ok(sameTables(after, (await cloudSnapshot(conn.query, () => now)).value))
})

// ───────────────── 7. 地区取值与角色组合的库层兼容 ─────────────────

test('C10 overseas / mixed / 角色授权主体均可入库，地区不被改写成 cn', async t => {
  const db = await database(t)
  const before = await collectionSnapshot(db, now)
  const cases = [
    { key: 'overseas', url: 'https://socialbeta.com/campaign/96001', title: '青野咖啡 × 白山书店 联名礼盒',
      body: '青野咖啡与白山书店正式推出联名礼盒，日本门店发售。', region: 'overseas',
      scene: sc({ brand: '青野咖啡', ip: '白山书店', issuer: '青野咖啡', announcement: 'claimed', market: 'overseas',
        marketEvidence: [{ scope: '日本门店', refs: [1] }], products: [{ name: '联名礼盒', refs: [1] }] }) },
    { key: 'mixed', url: 'https://socialbeta.com/campaign/96002', title: '松风茶社 × 月白星球 联名礼盒',
      body: '松风茶社与月白星球正式推出联名礼盒，上海门店与日本门店同步发售。', region: 'mixed',
      scene: sc({ brand: '松风茶社', ip: '月白星球', issuer: '松风茶社', announcement: 'claimed', market: 'mixed',
        marketEvidence: [{ scope: '上海门店', refs: [1] }, { scope: '日本门店', refs: [1] }],
        products: [{ name: '联名礼盒', refs: [1] }] }) },
    { key: 'character-licensing', url: 'https://socialbeta.com/campaign/96003', title: '柯南正版授权周边上新',
      body: '柯南正版授权周边上新。', region: 'unknown',
      scene: sc({ brand: null, ip: '柯南', roleIp: 'character', type: 'licensing', issuer: null }) },
  ]
  const result = chain(before, cases.map(c => ({ ...doc(c), scenes: [c.scene] })))
  assert.equal(result.plan.operations.length, cases.length, JSON.stringify(result.plan.skipped))
  const done = await commit(db, result)
  assert.equal(done.res.writes, cases.length)
  for (const c of cases) {
    const row = done.independent.items.find(x => x.url === c.url)
    assert.ok(row, c.key)
    assert.equal(row.region, c.region, c.key)
    assert.equal(done.independent.relations.collection_activities.find(a => a.collab_id === row.id).market, c.region, c.key)
  }
  const character = done.independent.items.find(x => x.url === cases[2].url)
  assert.deepEqual([character.brand, character.ip_name, character.collab_type], [null, '柯南', 'licensing'])
  assert.deepEqual(done.independent.relations.collab_participants.filter(p => p.collab_id === character.id)
    .map(p => [p.original_name, p.role]), [['柯南', 'character']])
})

test('C11 同一网址换稿：不重复建档、不覆盖已审字段，整场隔离待核（现状记录）', async t => {
  const db = await database(t)
  const before = await collectionSnapshot(db, now)
  const url = 'https://socialbeta.com/campaign/96101'
  const v1 = doc({ url, title: '潮汐茶社 × 雾港 联名礼盒', body: '潮汐茶社与雾港正式推出联名礼盒。' })
  const scene = () => sc({ brand: '潮汐茶社', ip: '雾港', issuer: '潮汐茶社', announcement: 'claimed',
    products: [{ name: '联名礼盒', refs: [1] }] })
  const first = chain(before, [{ ...v1, scenes: [scene()] }])
  assert.equal(first.plan.operations.length, 1, JSON.stringify(first.plan.skipped))
  const one = await commit(db, first)
  const row = one.independent.items.find(x => x.url === url)
  assert.ok(row)

  const mid = await collectionSnapshot(db, now)
  const v2 = { ...v1, body: v1.body + '本次联名礼盒同步开放线上预约。' }
  assert.notEqual(revision(v2), revision(v1))
  const second = chain(mid, [{ ...v2, scenes: [scene()] }], { batch: nextBatch('cw11b') })
  // 已关联主链接的单场稿走 gap 阶段，不进新增准入；换稿后按待核隔离，不新建也不改写。
  assert.equal(second.plan.operations.length, 0, JSON.stringify(second.plan.operations))
  assert.deepEqual(second.plan.skipped.map(s => s.reason), ['待核或不支持的变更'])
  assert.ok(['hold', 'ambiguous'].includes(second.matches.find(m => m.doc.url === url).decision))
  assert.equal(second.plan.status, 'blocked')
  await assert.rejects(commit(db, second), /变更计划不可执行/)
  const conn = await connection(db)
  const current = (await cloudSnapshot(conn.query, () => now)).value
  assert.ok(sameTables(mid, current))
  assert.deepEqual(current.items.find(x => x.id === row.id), row)
  assert.equal(current.relations.collab_sources.filter(s => s.collab_id === row.id).length, 1)
})

// ───────────────── 8. 受信函数残留边界与条件回退 ─────────────────

test('C12 受信函数仍禁止新建主记录携带 product：当前写入器不触发，改口径前必须先升级函数', async t => {
  const db = await database(t)
  const before = await collectionSnapshot(db, now)
  const result = chain(before, [{ ...doc({ url: 'https://socialbeta.com/campaign/96201',
    title: '星岛正版授权周边发布', body: '星岛正版授权周边正式发布。' }),
    scenes: [sc({ brand: null, ip: '星岛', type: 'licensing', issuer: null })] }])
  // 现行准入把商品全部放进 collab_products 待审队列，主表 product 恒为 null。
  assert.equal(result.plan.operations[0].after.main.product, null)
  let payload = null
  const conn = await connection(db)
  const capture = async (mode, sql, args) => {
    if (mode === 'write') payload = JSON.parse(args[0])
    return conn.query(mode, sql, args)
  }
  await commitCloud({ query: capture, plan: result.plan, input: result.frozen, ...ledger(), clock: () => now })
  const after = (await cloudSnapshot(conn.query, () => now)).value
  const withProduct = structuredClone(payload)
  withProduct.batch = DAY + '-daily235901'
  withProduct.baseline = Object.values((await conn.query('read', guardSQL))[0])[0]
  withProduct.ops[0].main.product = '联名礼盒'
  await assert.rejects(conn.query('write', applySQL, [JSON.stringify(withProduct)]), /B9 unsupported action/)
  assert.ok(sameTables(after, (await cloudSnapshot(conn.query, () => now)).value))
})

test('C13 新口径批次条件回退：只隐藏本批新增、保留关联与审计，写后漂移整批隔离', async t => {
  const db = await database(t)
  const before = await collectionSnapshot(db, now)
  const result = chain(before, [{ ...doc({ url: 'https://socialbeta.com/campaign/96301',
    title: '星岛正版授权周边发布', body: '星岛正版授权周边正式发布。' }),
    scenes: [sc({ brand: null, ip: '星岛', type: 'licensing', issuer: null })] }])
  const done = await commit(db, result)
  const row = done.independent.items.find(x => x.url === 'https://socialbeta.com/campaign/96301')
  assert.ok(row)
  const args = { before, plan: result.plan, after: done.get('change-after'),
    receipts: done.get('change-receipts'), check: done.get('change-check'),
    current: (await cloudSnapshot(done.query, () => now)).value, now }

  // 写入之后发生任何人工修改，整批隔离，不签发回退。
  const drifted = structuredClone(args)
  drifted.current.items.find(x => x.id === row.id).tier = 'watch'
  drifted.current.digest = snapshotDigest(drifted.current)
  await assert.rejects(rollbackSQL(drifted), /写后发生其他变化/)

  const { sql, expected, hiddenIds } = await rollbackSQL(args)
  assert.deepEqual(hiddenIds, [row.id])
  assert.doesNotMatch(sql, /\b(?:DELETE\s+FROM|DROP\s+TABLE|TRUNCATE\s+)/i)
  await db.exec(sql)
  const actual = (await cloudSnapshot(done.query, () => now)).value
  assert.ok(sameTables(actual, expected))
  assert.deepEqual(actual.items, done.independent.items, '管理端仍看得到原行，只是对客户端隐藏')
  assert.deepEqual(actual.relations.collab_sources, done.independent.relations.collab_sources)
  const audit = actual.relations.collection_operations.filter(x => x.batch === 'rollback:' + result.batch)
  assert.equal(audit.length, 1)
  assert.equal(audit[0].changes.reverses, result.plan.operations[0].operation_id)
  for (const role of ['anon', 'authenticated']) {
    await db.exec('SET ROLE ' + role)
    try {
      assert.equal((await db.query('SELECT id FROM public.collabs WHERE id=' + row.id)).rows.length, 0)
    } finally { await db.exec('RESET ROLE') }
  }
  await assert.rejects(db.exec(sql), /rollback snapshot mismatch/)
})