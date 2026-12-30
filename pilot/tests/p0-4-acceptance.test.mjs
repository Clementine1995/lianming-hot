// P0-4.1 / P0-4.2 / P0-4.3 联合验收。全部离线：真实调用链 + 协议校验 + PGlite 隔离库。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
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

const DAY = '2026-12-23'
const CHECKED = new Date(now).toISOString()
let serial = 0
const nextBatch = tag => `${DAY}-${tag}${++serial}`

function doc({ url, title, body, sourceId = 'socialbeta-index', date = DAY }) {
  return { url, title, body, public: true, date, checkedAt: CHECKED, sourceId }
}

// 构造识别协议场次。brand/ip 至少一方；type 为 collab/licensing/rumor/non_collab。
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

// 与日采相同的真实调用链：原稿 -> 协议校验 -> 组装 -> 准入 -> 匹配 -> 逐项审核 -> 受保护计划。
function chain(before, cases, { batch = nextBatch('acc'), covers = [] } = {}) {
  const docs = cases.map((c, i) => {
    const d = { ...doc(c), url: c.url ?? `https://socialbeta.com/campaign/${92000 + serial * 100 + i}` }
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
    ...makeMatch({ input: qualified.input, admission: qualified.admission, before }, now) }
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

function assertProtocolScenes(cases) {
  for (const c of cases) assert.ok(Array.isArray(c.scenes) && c.scenes.length, c.title)
}

// ───────────────────────────── P0-4.1 ─────────────────────────────

test('P0-4.1 正例：纯游戏联动、赛季/角色/玩法/皮肤/道具/DLC、快闪展览、单IP授权、专属代言、跨作品合作全部准入审核并写入', async t => {
  const db = await database(t)
  const before = await collectionSnapshot(db, now)
  const positives = [
    { key: 'game-pure', title: '王者荣耀官宣与喜羊羊与灰太狼联动',
      body: '王者荣耀官宣与喜羊羊与灰太狼联动，游戏内上线限定皮肤和道具。',
      scenes: [sc({ brand: '王者荣耀', ip: '喜羊羊与灰太狼', roleBrand: 'ip', issuer: '王者荣耀', announcement: 'claimed' })],
      expect: { brand: '王者荣耀', ip_name: '喜羊羊与灰太狼', collab_type: 'collab', parties: [['王者荣耀', 'ip'], ['喜羊羊与灰太狼', 'ip']] } },
    { key: 'game-season', title: '火炬之光无限携手刺客信条联动赛季定档',
      body: '火炬之光：无限携手刺客信条，首个联动赛季正式定档，新增游戏内玩法。',
      scenes: [sc({ brand: '火炬之光：无限', ip: '刺客信条', roleBrand: 'ip', issuer: '火炬之光：无限', announcement: 'claimed' })],
      expect: { brand: '火炬之光：无限', ip_name: '刺客信条', collab_type: 'collab', parties: [['火炬之光：无限', 'ip'], ['刺客信条', 'ip']] } },
    { key: 'game-character-dlc', title: '月影官宣星屿城联动限定角色与DLC',
      body: '月影官宣与星屿城联动，推出联动限定角色与DLC内容。',
      scenes: [sc({ brand: '月影', ip: '星屿城', roleBrand: 'ip', issuer: '月影', announcement: 'claimed' })],
      expect: { brand: '月影', ip_name: '星屿城', collab_type: 'collab', parties: [['月影', 'ip'], ['星屿城', 'ip']] } },
    { key: 'game-add', title: '星轨计划与雾都物语合作新增联动玩法',
      body: '星轨计划与雾都物语合作，游戏内新增联动玩法与限定角色。',
      scenes: [sc({ brand: '星轨计划', ip: '雾都物语', roleBrand: 'ip', issuer: '星轨计划', announcement: 'claimed' })],
      expect: { brand: '星轨计划', ip_name: '雾都物语', collab_type: 'collab', parties: [['星轨计划', 'ip'], ['雾都物语', 'ip']] } },
    { key: 'popup', title: 'Off-White 携手 JISOO 举办游园主题快闪',
      body: 'Off-White 携手 JISOO 举办以游园为主题的快闪店，开放预约，游客可互动打卡。',
      scenes: [sc({ brand: 'Off-White', ip: 'JISOO', issuer: 'Off-White', announcement: 'reported' })],
      expect: { brand: 'Off-White', ip_name: 'JISOO', collab_type: 'collab', parties: [['Off-White', 'brand'], ['JISOO', 'ip']] } },
    { key: 'exhibition', title: '风灯邮局与云朵剧场联合举办星空主题展览',
      body: '风灯邮局与云朵剧场联合举办星空主题展览，观众可购票入场体验投影互动。',
      scenes: [sc({ brand: '风灯邮局', ip: '云朵剧场', issuer: '风灯邮局', announcement: 'reported' })],
      expect: { brand: '风灯邮局', ip_name: '云朵剧场', collab_type: 'collab', parties: [['风灯邮局', 'brand'], ['云朵剧场', 'ip']] } },
    { key: 'license-ip', title: '星岛正版授权周边发布',
      body: '星岛正版授权周边正式发布。',
      scenes: [sc({ brand: null, ip: '星岛', type: 'licensing', issuer: null, announcement: 'reported' })],
      expect: { brand: null, ip_name: '星岛', collab_type: 'licensing', parties: [['星岛', 'ip']] } },
    { key: 'license-character', title: '柯南正版授权周边上新',
      body: '柯南正版授权周边上新。',
      scenes: [sc({ brand: null, ip: '柯南', roleIp: 'character', type: 'licensing', issuer: null, announcement: 'reported' })],
      expect: { brand: null, ip_name: '柯南', collab_type: 'licensing', parties: [['柯南', 'character']] } },
    { key: 'endorsement-goods', title: '小河玩具官宣白小纯代言人专属周边',
      body: '小河玩具官宣白小纯为代言人，同步推出代言人专属周边。',
      scenes: [sc({ brand: '小河玩具', ip: '白小纯', roleIp: 'character', issuer: '小河玩具', announcement: 'claimed' })],
      expect: { brand: '小河玩具', ip_name: null, collab_type: 'collab', parties: [['小河玩具', 'brand'], ['白小纯', 'character']] } },
    { key: 'endorsement-benefit', title: '星月咖啡官宣星星代言人粉丝专属权益',
      body: '星月咖啡官宣星星为代言人，推出粉丝专属权益。',
      scenes: [sc({ brand: '星月咖啡', ip: '星星', roleIp: 'character', issuer: '星月咖啡', announcement: 'claimed' })],
      expect: { brand: '星月咖啡', ip_name: null, collab_type: 'collab', parties: [['星月咖啡', 'brand'], ['星星', 'character']] } },
    { key: 'cross-work', title: '幻境编年史与星海剧场版公布跨作品联动',
      body: '幻境编年史与星海剧场版正式公布跨作品联动，双方将共同创作特别篇章。',
      scenes: [sc({ brand: '幻境编年史', ip: '星海剧场版', issuer: '幻境编年史', announcement: 'claimed' })],
      expect: { brand: '幻境编年史', ip_name: '星海剧场版', collab_type: 'collab', parties: [['幻境编年史', 'brand'], ['星海剧场版', 'ip']] } },
  ]
  const cases = positives.map((p, i) => ({ ...doc({ url: `https://socialbeta.com/campaign/${91001 + i}`, title: p.title, body: p.body }), scenes: p.scenes }))
  assertProtocolScenes(cases)
  const result = chain(before, cases, { batch: nextBatch('p41') })
  assert.equal(result.admission.items.length, positives.length, JSON.stringify(result.admission.skipped))
  assert.equal(result.review.summary.pass, positives.length, JSON.stringify(result.review.items.filter(i => i.status !== 'PASS')))
  assert.equal(result.plan.operations.length, positives.length, JSON.stringify(result.plan.skipped))
  for (const p of positives) {
    const url = cases[positives.indexOf(p)].url
    const op = result.plan.operations.find(o => o.source.original_url === url)
    assert.ok(op, p.key)
    assert.deepEqual([op.after.main.brand, op.after.main.ip_name, op.after.main.collab_type],
      [p.expect.brand, p.expect.ip_name, p.expect.collab_type], p.key)
    assert.deepEqual(op.after.participants.map(x => [x.name, x.role]), p.expect.parties, p.key)
    assert.deepEqual([op.after.main.region, op.after.main.start_date, op.after.main.end_date, op.after.main.image_url],
      ['unknown', null, null, null], p.key)
  }
  const written = await writePlan(db, before, result)
  assert.equal(written.res.status, 'completed')
  assert.equal(written.res.receipts.length, positives.length)
  assert.equal(written.rb.ok, true)
  assert.equal(written.added.length, positives.length)
  for (const p of positives) {
    const row = written.added.find(r => r.url.endsWith('/' + (91001 + positives.indexOf(p))))
    assert.ok(row, p.key)
    assert.deepEqual([row.brand, row.ip_name, row.collab_type], [p.expect.brand, p.expect.ip_name, p.expect.collab_type], p.key)
    const parties = written.after.relations.collab_participants.filter(x => x.collab_id === row.id)
      .map(x => [x.original_name, x.role]).sort()
    assert.deepEqual(parties, [...p.expect.parties].sort(), p.key)
    assert.equal(statusFor({ ...row, date: row.pub_date }, DAY).events.length, 0, p.key)
  }
})

test('P0-4.1 反例：更新/维护/互通、传闻/猜测/请愿/自制、意向洽谈、纯代言赞助、宣传营销新品换色补货、撤回取消均不新增', async t => {
  const db = await database(t)
  const before = await collectionSnapshot(db, now)
  const negatives = [
    { key: 'update', title: '品牌A与IPB版本更新', body: '品牌A与IPB联合发布普通版本更新，优化游戏内画质。',
      scenes: [sc({ brand: '品牌A', ip: 'IPB', issuer: '品牌A', announcement: 'claimed' })] },
    { key: 'maintenance', title: '品牌A与IPB维护公告', body: '品牌A与IPB联合发布维护公告。',
      scenes: [sc({ brand: '品牌A', ip: 'IPB', issuer: '品牌A', announcement: 'claimed' })] },
    { key: 'interconnect', title: '品牌A与IPB账号功能互通', body: '品牌A与IPB正式上线账号联动功能，支持数据互通。',
      scenes: [sc({ brand: '品牌A', ip: 'IPB', issuer: '品牌A', announcement: 'claimed' })] },
    { key: 'rumor', title: '品牌A与IPB联动皮肤消息', body: '网传品牌A与IPB将推出联动皮肤。',
      scenes: [sc({ brand: '品牌A', ip: 'IPB', issuer: null, type: 'rumor', announcement: 'unconfirmed' })] },
    { key: 'guess', title: '品牌A与IPB联动皮肤讨论', body: '玩家猜测品牌A与IPB将推出联动皮肤。',
      scenes: [sc({ brand: '品牌A', ip: 'IPB', issuer: null, type: 'rumor', announcement: 'unconfirmed' })] },
    { key: 'petition', title: '品牌A与IPB联名请愿', body: '粉丝发起品牌A与IPB联名请愿活动。',
      scenes: [sc({ brand: '品牌A', ip: 'IPB', issuer: null, announcement: 'unconfirmed' })] },
    { key: 'fan-made', title: '粉丝自制品牌A与IPB联名周边', body: '粉丝自制品牌A与IPB联名周边展示。',
      scenes: [sc({ brand: '品牌A', ip: 'IPB', issuer: null, announcement: 'reported' })] },
    { key: 'intent', title: '品牌A与IPB联名合作意向', body: '品牌A与IPB宣布达成联名合作意向。',
      scenes: [sc({ brand: '品牌A', ip: 'IPB', issuer: '品牌A', announcement: 'claimed' })] },
    { key: 'negotiating', title: '品牌A与IPB洽谈联名礼盒', body: '品牌A与IPB仍在洽谈联名礼盒。',
      scenes: [sc({ brand: '品牌A', ip: 'IPB', issuer: null, announcement: 'unconfirmed' })] },
    { key: 'endorsement-only', title: '品牌A官宣IPB代言人拍摄广告大片', body: '品牌A官宣IPB为品牌代言人，并拍摄广告大片。',
      scenes: [sc({ brand: '品牌A', ip: 'IPB', roleIp: 'character', issuer: '品牌A', announcement: 'claimed' })] },
    { key: 'sponsor-only', title: '品牌A成为IPB官方指定用机', body: '品牌A宣布成为IPB官方指定用机，共同参展。',
      scenes: [sc({ brand: '品牌A', ip: 'IPB', issuer: '品牌A', announcement: 'claimed' })] },
    { key: 'film', title: '品牌A与IPB合作发布品牌宣传片', body: '品牌A与IPB合作发布品牌宣传片。',
      scenes: [sc({ brand: '品牌A', ip: 'IPB', issuer: '品牌A', announcement: 'claimed' })] },
    { key: 'marketing', title: '品牌A与IPB新春营销活动', body: '品牌A与IPB联合推出新春营销活动，门店消费满额可参与抽奖。',
      scenes: [sc({ brand: '品牌A', ip: 'IPB', issuer: '品牌A', announcement: 'claimed' })], reviewCode: 'marketing-only' },
    { key: 'ordinary-new', title: '品牌A携手IPB推出常规新品奶茶', body: '品牌A携手IPB推出常规新品奶茶。',
      scenes: [sc({ brand: '品牌A', ip: 'IPB', issuer: '品牌A', announcement: 'claimed' })], reviewCode: 'ordinary-new-product' },
    { key: 'recolor-restock', title: '品牌A与IPB联名款新配色补货', body: '品牌A与IPB联名款推出新配色，现已补货。',
      scenes: [sc({ brand: '品牌A', ip: 'IPB', issuer: '品牌A', announcement: 'claimed' })], reviewCode: 'recolor-restock' },
    { key: 'historical-new', title: '品牌A推出自有新品奶茶', body: '品牌A推出自有新品奶茶，此前曾与IPB联名。',
      scenes: [sc({ brand: '品牌A', ip: 'IPB', issuer: '品牌A', announcement: 'claimed' })], reviewCode: 'ordinary-new-product' },
    { key: 'withdrawn', title: '品牌A与IPB联名合作已取消', body: '品牌A与IPB联名合作已取消。',
      scenes: [sc({ brand: '品牌A', ip: 'IPB', issuer: '品牌A', announcement: 'claimed' })] },
    { key: 'denied', title: '品牌A否认与IPB联名', body: '品牌A否认与IPB的联名合作。',
      scenes: [sc({ brand: '品牌A', ip: 'IPB', issuer: '品牌A', announcement: 'reported' })] },
  ]
  for (const [i, n] of negatives.entries()) {
    const url = `https://socialbeta.com/campaign/${91101 + i}`
    const result = chain(before, [{ ...doc({ url, title: n.title, body: n.body }), scenes: n.scenes }], { batch: nextBatch('p41neg') })
    assert.equal(result.plan.operations.length, 0, `${n.key}: ${JSON.stringify(result.plan.operations)}`)
    assert.equal(result.changes.filter(c => c.kind === 'create').length, 0, n.key)
    const admitted = result.admission.items.some(x => x.base.url === url)
    if (n.reviewCode) {
      assert.equal(admitted, true, n.key)
      const item = result.review.items.find(x => x.url === url)
      assert.ok(item, n.key)
      assert.deepEqual([item.status, item.code], ['REJECT', n.reviewCode], `${n.key}: ${item.reason}`)
    } else {
      assert.equal(admitted, false, n.key)
    }
  }
  const after = await collectionSnapshot(db, now)
  assert.equal(after.items.length, before.items.length)
})

// ───────────────────────────── P0-4.2 ─────────────────────────────

test('P0-4.2 非必要字段单独或同时缺失：基础记录照常写入，缺失字段留空或未知且不编造', async t => {
  const db = await database(t)
  const before = await collectionSnapshot(db, now)
  const cases = [
    { key: 'all-missing', title: '三全 × 喜羊羊与灰太狼 联名预告',
      body: '三全发布与喜羊羊与灰太狼的联名预告，将推出联名汤圆，尚未定档。',
      scene: sc({ brand: '三全', ip: '喜羊羊与灰太狼', issuer: '三全', announcement: 'claimed' }),
      expect: { brand: '三全', ip_name: '喜羊羊与灰太狼', region: 'unknown', start: null, end: null, phase: 'upcoming' } },
    { key: 'no-product', title: '灯塔茶社 × 雨城 联名官宣',
      body: '灯塔茶社与雨城正式官宣联名合作，具体商品尚未公布。',
      scene: sc({ brand: '灯塔茶社', ip: '雨城', issuer: '灯塔茶社', announcement: 'claimed' }),
      expect: { brand: '灯塔茶社', ip_name: '雨城', region: 'unknown', start: null, end: null } },
    { key: 'no-price', title: '松风茶社 × 月白星球 联名礼盒',
      body: '松风茶社与月白星球正式推出联名礼盒。',
      scene: sc({ brand: '松风茶社', ip: '月白星球', issuer: '松风茶社', announcement: 'claimed', products: [{ name: '联名礼盒', refs: [1] }] }),
      expect: { brand: '松风茶社', ip_name: '月白星球', region: 'unknown', start: null, end: null, product: '联名礼盒', priceText: null } },
    { key: 'no-sale-date', title: '青禾咖啡 × 雾岛 联名礼盒',
      body: '青禾咖啡与雾岛正式推出联名礼盒，售价99元。',
      scene: sc({ brand: '青禾咖啡', ip: '雾岛', issuer: '青禾咖啡', announcement: 'claimed', products: [{ name: '联名礼盒', priceText: '99元', refs: [1] }] }),
      expect: { brand: '青禾咖啡', ip_name: '雾岛', region: 'unknown', start: null, end: null, product: '联名礼盒', priceText: '99元' } },
    { key: 'no-end-date', title: '潮汐茶社 × 雾港 联名礼盒',
      body: '潮汐茶社与雾港正式推出联名礼盒，2026年12月24日在上海门店开售。',
      scene: sc({ brand: '潮汐茶社', ip: '雾港', issuer: '潮汐茶社', announcement: 'claimed', market: 'cn',
        marketEvidence: [{ scope: '上海门店', refs: [1] }], products: [{ name: '联名礼盒', channel: '上海门店', refs: [1] }],
        events: [{ kind: 'sale', raw: '2026年12月24日', date: '2026-12-24', scope: '联名礼盒', refs: [1] }] }),
      expect: { brand: '潮汐茶社', ip_name: '雾港', region: 'cn', start: null, end: null, product: '联名礼盒', channel: '上海门店', eventDate: '2026-12-24' } },
    { key: 'no-market', title: '星河邮局 × 云朵剧场 联名礼盒',
      body: '星河邮局与云朵剧场正式推出联名礼盒。',
      scene: sc({ brand: '星河邮局', ip: '云朵剧场', issuer: '星河邮局', announcement: 'claimed', products: [{ name: '联名礼盒', refs: [1] }] }),
      expect: { brand: '星河邮局', ip_name: '云朵剧场', region: 'unknown', start: null, end: null, product: '联名礼盒', priceText: null, channel: null } },
    { key: 'no-channel', title: '南风茶社 × 晨星快车 联名礼盒',
      body: '南风茶社与晨星快车正式推出联名礼盒，面向中国大陆门店。',
      scene: sc({ brand: '南风茶社', ip: '晨星快车', issuer: '南风茶社', announcement: 'claimed', market: 'cn',
        marketEvidence: [{ scope: '中国大陆', refs: [1] }], products: [{ name: '联名礼盒', refs: [1] }] }),
      expect: { brand: '南风茶社', ip_name: '晨星快车', region: 'cn', start: null, end: null, product: '联名礼盒', channel: null } },
    { key: 'no-image', title: '松林茶社 × 星海剧场 联名礼盒',
      body: '松林茶社与星海剧场正式推出联名礼盒。',
      scene: sc({ brand: '松林茶社', ip: '星海剧场', issuer: '松林茶社', announcement: 'claimed', products: [{ name: '联名礼盒', refs: [1] }] }),
      expect: { brand: '松林茶社', ip_name: '星海剧场', region: 'unknown', start: null, end: null, image: null, product: '联名礼盒', priceText: null, channel: null } },
    { key: 'all-present', title: '北辰茶社 × 月影 联名礼盒',
      body: '北辰茶社与月影正式推出联名礼盒，售价99元，2026年12月24日在上海门店开售。',
      scene: sc({ brand: '北辰茶社', ip: '月影', issuer: '北辰茶社', announcement: 'claimed', market: 'cn',
        marketEvidence: [{ scope: '上海门店', refs: [1] }], products: [{ name: '联名礼盒', priceText: '99元', channel: '上海门店', refs: [1] }],
        events: [{ kind: 'sale', raw: '2026年12月24日', date: '2026-12-24', scope: '联名礼盒', refs: [1] }] }),
      expect: { brand: '北辰茶社', ip_name: '月影', region: 'cn', start: null, end: null, product: '联名礼盒', priceText: '99元', channel: '上海门店', eventDate: '2026-12-24' } },
  ]
  const docs = cases.map((c, i) => doc({ url: `https://socialbeta.com/campaign/${91201 + i}`, title: c.title, body: c.body }))
  const result = chain(before, docs.map((d, i) => ({ ...d, scenes: [cases[i].scene] })), { batch: nextBatch('p42') })
  assert.equal(result.admission.items.length, cases.length, JSON.stringify(result.admission.skipped))
  assert.equal(result.review.summary.pass, cases.length, JSON.stringify(result.review.items.filter(i => i.status !== 'PASS')))
  assert.equal(result.plan.operations.length, cases.length, JSON.stringify(result.plan.skipped))
  const written = await writePlan(db, before, result)
  assert.equal(written.res.status, 'completed')
  assert.equal(written.rb.ok, true)
  assert.equal(written.added.length, cases.length)
  for (const [i, c] of cases.entries()) {
    const row = written.added.find(r => r.url.endsWith('/' + (91201 + i)))
    assert.ok(row, c.key)
    assert.deepEqual([row.brand, row.ip_name, row.region, row.start_date, row.end_date],
      [c.expect.brand, c.expect.ip_name, c.expect.region, c.expect.start, c.expect.end], c.key)
    assert.deepEqual([row.image_url, row.phase, row.date_source, row.product],
      [null, c.expect.phase ?? null, null, null], c.key)
    // 未定档（含模型只给出待核日期）不进入日历，不写入人工未确认日期。
    assert.equal(statusFor({ ...row, date: row.pub_date }, DAY).events.length, 0, c.key)
    // 缺攻略信息：新记录不生成详情/攻略行。
    assert.equal(written.after.details.some(d => d.collab_id === row.id), false, c.key)
    const op = result.plan.operations.find(o => o.source.original_url === row.url)
    assert.equal(op.after.main.image_url, null, c.key)
    if (c.expect.product) {
      assert.equal(op.pending.length, 1, c.key)
      assert.equal(op.pending[0].name, c.expect.product, c.key)
      assert.equal(op.pending[0].priceText ?? null, c.expect.priceText ?? null, c.key)
      assert.equal(op.pending[0].channel ?? null, c.expect.channel ?? null, c.key)
      assert.equal(written.after.relations.collab_products.some(p => p.collab_id === row.id), false, c.key)
    } else {
      assert.deepEqual(op.pending, [], c.key)
    }
    if (c.expect.eventDate) {
      const v = result.evidence.verification.find(x => x.url === row.url)
      assert.equal(v.scenes[0].events.some(e => e.date === c.expect.eventDate && e.status === 'pending'), true, c.key)
    }
  }
})

// ───────────────────────────── P0-4.3 ─────────────────────────────

test('P0-4.3 场景1-2：一份充分的一手原文独立建档；可信媒体明确报道已公布合作', async t => {
  const db = await database(t)
  const before = await collectionSnapshot(db, now)
  const official = doc({ url: 'https://www.scla.com.cn/Cn/Index/pageView/catid/18/id/110/ip/920.html', sourceId: 'scla',
    title: '星河茶铺 × 雨城 冬雪奇缘联名发布', body: '星河茶铺与雨城正式公布冬雪奇缘联名。' })
  const media = doc({ url: 'https://socialbeta.com/campaign/92001', title: '松风茶社 × 月白星球 雪夜奇缘联名礼盒',
    body: '松风茶社与月白星球正式推出雪夜奇缘联名礼盒。' })
  const trusted = doc({ url: 'https://www.bjnews.com.cn/detail/9200112345678901.html', sourceId: 'so-news',
    title: '云朵剧场 × 风灯邮局 星夜奇缘联名发布', body: '云朵剧场与风灯邮局正式推出星夜奇缘联名礼盒。' })
  trusted.originalMetadata = true
  const cases = [
    { ...official, scenes: [sc({ brand: '星河茶铺', ip: '雨城', issuer: '星河茶铺', announcement: 'claimed', theme: '冬雪奇缘' })] },
    { ...media, scenes: [sc({ brand: '松风茶社', ip: '月白星球', issuer: null, announcement: 'reported', theme: '雪夜奇缘',
      products: [{ name: '联名礼盒', refs: [1] }] })] },
    { ...trusted, scenes: [sc({ brand: '云朵剧场', ip: '风灯邮局', issuer: null, announcement: 'reported', theme: '星夜奇缘',
      products: [{ name: '联名礼盒', refs: [1] }] })] },
  ]
  // 同场媒体稿与一手稿不冲突：改为不同合作方，避免同场误合并
  const result = chain(before, cases, { batch: nextBatch('p43a') })
  assert.equal(result.admission.items.length, 3, JSON.stringify(result.admission.skipped))
  assert.equal(result.review.summary.pass, 3, JSON.stringify(result.review.items))
  assert.equal(result.plan.operations.length, 3, JSON.stringify(result.plan.skipped))
  const written = await writePlan(db, before, result)
  assert.equal(written.res.status, 'completed')
  assert.equal(written.rb.ok, true)
  assert.equal(written.added.length, 3)
  const officialRow = written.added.find(r => r.url === official.url)
  assert.deepEqual([officialRow.brand, officialRow.ip_name, officialRow.region], ['星河茶铺', '雨城', 'unknown'])
  assert.equal(written.after.relations.collab_sources.filter(s => s.collab_id === officialRow.id).length, 1)
})

test('P0-4.3 场景3-4：独立来源互补同场证据；转载不重复计独立证据', async t => {
  const db = await database(t)
  const before = await collectionSnapshot(db, now)
  const a = doc({ url: 'https://socialbeta.com/campaign/92101', title: '云朵剧场 × 风灯邮局 星夜奇缘企划',
    body: '云朵剧场与风灯邮局联名企划名为星夜奇缘。' })
  const b = doc({ url: 'https://www.gamersky.com/news/202612/921002.shtml', sourceId: 'gamersky',
    title: '云朵剧场携手风灯邮局开启星夜奇缘联名', body: '云朵剧场与风灯邮局正式开启星夜奇缘联名活动。' })
  const pair = chain(before, [
    { ...a, scenes: [sc({ brand: '云朵剧场', ip: '风灯邮局', issuer: null, announcement: 'reported', theme: '星夜奇缘' })] },
    { ...b, scenes: [sc({ brand: '云朵剧场', ip: '风灯邮局', issuer: null, announcement: 'reported', theme: '星夜奇缘' })] },
  ], { batch: nextBatch('p43b') })
  assert.equal(pair.admission.items.length, 1)
  assert.equal(pair.admission.skipped.length, 1)
  assert.equal(pair.review.summary.pass, 1, JSON.stringify(pair.review.items))
  assert.equal(pair.plan.operations.length, 1, JSON.stringify(pair.plan.skipped))
  const op = pair.plan.operations[0]
  assert.equal(op.after.sources.length, 2)
  assert.ok(op.after.sources.some(s => s.evidence.peer), '互补证据须保留互证来源')
  assert.equal(pair.review.items[0].sources.length, 2)
  assert.ok(pair.review.items[0].sources.every(s => s.status === 'PASS'))
  const written = await writePlan(db, before, pair)
  assert.equal(written.res.status, 'completed')
  assert.equal(written.rb.ok, true)
  const row = written.added[0]
  const links = written.after.relations.collab_sources.filter(s => s.collab_id === row.id)
  assert.equal(links.length, 2)
  assert.ok(links.some(s => s.evidence.peer), '写入后仍保留互证引用')

  // 转载：同一原文两处发布，不互为独立证据。缺发布动作的转载不建场；完整转载只建一场并保留两个出处。
  const weakBody = '星屿城与云朵剧场联名企划名为云海奇遇。'
  const weak = chain(before, [
    { ...doc({ url: 'https://socialbeta.com/campaign/92103', title: '星屿城 × 云朵剧场 云海奇遇企划', body: weakBody }),
      scenes: [sc({ brand: '星屿城', ip: '云朵剧场', issuer: null, announcement: 'reported', theme: '云海奇遇' })] },
    { ...doc({ url: 'https://www.gamersky.com/news/202612/921004.shtml', sourceId: 'gamersky', title: '星屿城 × 云朵剧场 云海奇遇企划', body: weakBody }),
      scenes: [sc({ brand: '星屿城', ip: '云朵剧场', issuer: null, announcement: 'reported', theme: '云海奇遇' })] },
  ], { batch: nextBatch('p43b2') })
  assert.equal(weak.plan.operations.length, 0, JSON.stringify(weak.plan.operations))

  const strongBody = '星屿城与云朵剧场正式推出云海奇遇联名礼盒。'
  const strong = chain(before, [
    { ...doc({ url: 'https://socialbeta.com/campaign/92105', title: '星屿城 × 云朵剧场 云海奇遇联名礼盒', body: strongBody }),
      scenes: [sc({ brand: '星屿城', ip: '云朵剧场', issuer: '星屿城', announcement: 'claimed', theme: '云海奇遇', products: [{ name: '联名礼盒', refs: [1] }] })] },
    { ...doc({ url: 'https://www.gamersky.com/news/202612/921006.shtml', sourceId: 'gamersky', title: '星屿城 × 云朵剧场 云海奇遇联名礼盒', body: strongBody }),
      scenes: [sc({ brand: '星屿城', ip: '云朵剧场', issuer: '星屿城', announcement: 'claimed', theme: '云海奇遇', products: [{ name: '联名礼盒', refs: [1] }] })] },
  ], { batch: nextBatch('p43b3') })
  assert.equal(strong.plan.operations.length, 1, JSON.stringify(strong.plan.skipped))
  assert.equal(strong.plan.operations[0].after.sources.length, 2)
  assert.ok(strong.plan.operations[0].after.sources.every(s => !s.evidence.peer), '转载不得作为独立互证')
})

test('P0-4.3 场景5-6：主稿不合格时重选合格副稿；同场官宣与传闻并存时官宣正常生效', async t => {
  const db = await database(t)
  const before = await collectionSnapshot(db, now)
  const weak = doc({ url: 'https://socialbeta.com/campaign/92201', title: '冬雪奇缘联名图鉴',
    body: '星河茶铺携手雨城发布冬雪奇缘联名图鉴。' })
  const good = doc({ url: 'https://www.gamersky.com/news/202612/922002.shtml', sourceId: 'gamersky',
    title: '星河茶铺携手雨城公布冬雪奇缘联名', body: '星河茶铺与雨城正式公布冬雪奇缘联名，推出联名礼盒。' })
  const picked = chain(before, [
    { ...weak, scenes: [sc({ brand: '星河茶铺', ip: '雨城', issuer: '星河茶铺', announcement: 'reported', theme: '冬雪奇缘' })] },
    { ...good, scenes: [sc({ brand: '星河茶铺', ip: '雨城', issuer: null, announcement: 'reported', theme: '冬雪奇缘',
      products: [{ name: '联名礼盒', refs: [1] }] })] },
  ], { batch: nextBatch('p43c') })
  assert.equal(picked.review.items.find(i => i.url === weak.url).status, 'REJECT')
  assert.equal(picked.review.items.find(i => i.url === good.url).status, 'PASS')
  assert.equal(picked.plan.operations.length, 1, JSON.stringify(picked.plan.skipped))
  const op = picked.plan.operations[0]
  assert.equal(op.after.main.url, good.url)
  assert.deepEqual(op.after.sources.map(s => s.original_url), [good.url])
  const written = await writePlan(db, before, picked)
  assert.equal(written.res.status, 'completed')
  assert.equal(written.added[0].url, good.url)
  assert.equal(written.after.relations.collab_sources.filter(s => s.collab_id === written.added[0].id).length, 1)

  // 同场一篇官宣、一篇传闻：官宣正常生效，传闻单独隔离。
  const official = doc({ url: 'https://www.scla.com.cn/Cn/Index/pageView/catid/18/id/110/ip/921.html', sourceId: 'scla',
    title: '星屿城 × 雨城 冬雪奇缘联名发布', body: '星屿城与雨城正式公布冬雪奇缘联名。' })
  const rumor = doc({ url: 'https://socialbeta.com/campaign/92203', title: '星屿城雨城冬雪奇缘联名动态',
    body: '网传星屿城与雨城将推出冬雪奇缘联名。' })
  const mixed = chain(before, [
    { ...official, scenes: [sc({ brand: '星屿城', ip: '雨城', issuer: '星屿城', announcement: 'claimed', theme: '冬雪奇缘' })] },
    { ...rumor, scenes: [sc({ brand: '星屿城', ip: '雨城', issuer: null, type: 'rumor', announcement: 'unconfirmed', theme: '冬雪奇缘' })] },
  ], { batch: nextBatch('p43c2') })
  assert.equal(mixed.admission.items.length, 1)
  assert.equal(mixed.plan.operations.length, 1, JSON.stringify(mixed.plan.skipped))
  assert.equal(mixed.plan.operations[0].after.main.url, official.url)
  assert.ok(!JSON.stringify(mixed.plan.operations).includes('网传'))
  assert.equal(mixed.matches.find(m => m.doc.url === rumor.url).decision, 'hold')
})

test('P0-4.3 场景7-10：一文多场缺证/撤回/分波次互不牵连，跨场字段与图片不串用', async t => {
  const db = await database(t)
  const before = await collectionSnapshot(db, now)
  // 7. 同一篇：一场合格、一场传闻缺证
  const multi = doc({ url: 'https://socialbeta.com/campaign/92301', title: '灯塔茶社雨城联名礼盒与星岛月白茶坊动态',
    body: '灯塔茶社携手雨城正式公布联名礼盒。\n另有网传星岛与月白茶坊将推出联名饮品，尚未官宣。' })
  const r7 = chain(before, [{ ...multi, scenes: [
    sc({ frag: 's1', brand: '灯塔茶社', ip: '雨城', issuer: '灯塔茶社', announcement: 'claimed', products: [{ name: '联名礼盒', refs: [1] }] }),
    sc({ frag: 's2', brand: '星岛', ip: '月白茶坊', issuer: null, type: 'rumor', announcement: 'unconfirmed', refs: [2] }),
  ] }], { batch: nextBatch('p43d') })
  assert.equal(r7.plan.operations.length, 1, JSON.stringify(r7.plan.skipped))
  assert.equal(r7.plan.operations[0].after.main.url, multi.url + '#pair-s1')
  assert.equal(r7.matches.find(m => m.doc.fragmentId === 's2').decision, 'hold')
  const w7 = await writePlan(db, before, r7)
  assert.equal(w7.res.status, 'completed')
  assert.equal(w7.added.length, 1)
  assert.deepEqual([w7.added[0].brand, w7.added[0].ip_name], ['灯塔茶社', '雨城'])
  assert.equal(w7.after.relations.collab_participants.filter(p => p.collab_id === w7.added[0].id)
    .some(p => p.original_name === '月白茶坊'), false)

  // 8. 同一篇：一场合格、一场撤回
  const withdrawnDoc = doc({ url: 'https://socialbeta.com/campaign/92302', title: '潮汐茶社雾港联名礼盒与松风月白杯套',
    body: '潮汐茶社携手雾港正式公布联名礼盒。\n松风与月白正式公布联名杯套，但该联名已取消。' })
  const r8 = chain(before, [{ ...withdrawnDoc, scenes: [
    sc({ frag: 's1', brand: '潮汐茶社', ip: '雾港', issuer: '潮汐茶社', announcement: 'claimed', products: [{ name: '联名礼盒', refs: [1] }] }),
    sc({ frag: 's2', brand: '松风', ip: '月白', issuer: '松风', announcement: 'withdrawn', refs: [2],
      products: [{ name: '联名杯套', refs: [2] }], conflicts: [{ text: '但该联名已取消。', refs: [2] }] }),
  ] }], { batch: nextBatch('p43d2') })
  assert.equal(r8.plan.operations.length, 1, JSON.stringify(r8.plan.skipped))
  assert.equal(r8.plan.operations[0].after.main.url, withdrawnDoc.url + '#pair-s1')
  assert.equal(r8.matches.find(m => m.doc.fragmentId === 's2').decision, 'hold')

  // 9. 同主体不同波次：第一波撤回只暂停第一波，第三波按合格一手稿分场
  const part = wave => ({ brand: '喜茶', ip: '原神', theme: '冬雪奇缘', wave,
    body: `喜茶与原神正式公布冬雪奇缘${wave}联名。` })
  const first = part('第一波'), third = part('第三波')
  const bothDoc = doc({ url: 'https://socialbeta.com/campaign/92303', title: '喜茶原神冬雪奇缘活动公告',
    body: first.body + '\n' + third.body })
  const officialDoc = doc({ url: 'https://www.scla.com.cn/Cn/Index/pageView/catid/18/id/110/ip/922.html', sourceId: 'scla',
    title: '喜茶原神冬雪奇缘第三波发布', body: third.body })
  const heldDoc = doc({ url: 'https://socialbeta.com/campaign/92304', title: '喜茶原神第三波联名图鉴',
    body: '喜茶与原神发布冬雪奇缘第三波联名图鉴。' })
  const cancelText = '喜茶与原神宣布冬雪奇缘第一波联名已取消。'
  const cancelDoc = doc({ url: 'https://www.scla.com.cn/Cn/Index/pageView/catid/18/id/110/ip/923.html', sourceId: 'scla',
    title: '喜茶原神冬雪奇缘第一波取消', body: cancelText })
  const r9 = chain(before, [
    { ...bothDoc, scenes: [
      sc({ frag: 's1', brand: '喜茶', ip: '原神', issuer: '喜茶', announcement: 'claimed', theme: '冬雪奇缘', wave: '第一波' }),
      sc({ frag: 's2', brand: '喜茶', ip: '原神', issuer: '喜茶', announcement: 'claimed', theme: '冬雪奇缘', wave: '第三波', refs: [2] }),
    ] },
    { ...officialDoc, scenes: [sc({ brand: '喜茶', ip: '原神', issuer: '喜茶', announcement: 'claimed', theme: '冬雪奇缘', wave: '第三波' })] },
    { ...heldDoc, scenes: [sc({ brand: '喜茶', ip: '原神', issuer: '喜茶', announcement: 'reported', theme: '冬雪奇缘', wave: '第三波' })] },
    { ...cancelDoc, scenes: [sc({ brand: '喜茶', ip: '原神', issuer: '喜茶', announcement: 'withdrawn', theme: '冬雪奇缘', wave: '第一波',
      conflicts: [{ text: cancelText, refs: [1] }] })] },
  ], { batch: nextBatch('p43d3') })
  assert.equal(r9.plan.operations.length, 1, JSON.stringify(r9.plan.skipped))
  const split = r9.plan.operations[0]
  assert.deepEqual([split.kind, split.after.activity.wave, split.after.activity.parent_id], ['split', '第三波', 1])
  assert.equal(split.after.main.url, officialDoc.url)
  assert.deepEqual(split.basis.map(b => [b.url, b.fragmentId]),
    [[officialDoc.url, 's1'], [bothDoc.url, 's2']])
  assert.equal(r9.review.items.find(i => i.url === bothDoc.url && i.fragmentId === 's1').status, 'HOLD')

  // 10. 同篇两场不串用商品、价格、日期、市场、图片或引用
  const beforeCross = await collectionSnapshot(db, now)
  const crossDoc = doc({ url: 'https://socialbeta.com/campaign/92305', title: '南风茶社晨星快车与松林茶社星海剧场联名商品',
    body: '南风茶社携手晨星快车正式公布联名礼盒。\n松林茶社携手星海剧场正式公布联名杯套，售价39元，在杭州门店发售。' })
  const cover = { article: crossDoc.url, url: 'https://socialbeta.oss-cn-hangzhou.aliyuncs.com/upload/93001.jpg',
    sha256: 'a'.repeat(64), checkedAt: CHECKED, sameEvent: true, fragmentId: 's2', basis: 'scene-caption' }
  const cross = chain(beforeCross, [{ ...crossDoc, scenes: [
    sc({ frag: 's1', brand: '南风茶社', ip: '晨星快车', issuer: '南风茶社', announcement: 'claimed',
      products: [{ name: '联名杯套', priceText: '39元', channel: '杭州门店', refs: [2] }],
      events: [{ kind: 'sale', raw: '39元', date: null, scope: '联名杯套', refs: [2] }],
      marketEvidence: [{ scope: '杭州门店', refs: [2] }], market: 'cn' }),
    sc({ frag: 's2', brand: '松林茶社', ip: '星海剧场', issuer: '松林茶社', announcement: 'claimed', refs: [2],
      products: [{ name: '联名杯套', priceText: '39元', channel: '杭州门店', refs: [2] }],
      events: [{ kind: 'sale', raw: '39元', date: null, scope: '联名杯套', refs: [2] }],
      marketEvidence: [{ scope: '杭州门店', refs: [2] }], market: 'cn' }),
  ] }], { batch: nextBatch('p43d4'), covers: [{ url: crossDoc.url, fragmentId: 's2', version: revision(crossDoc), cover }] })
  assert.equal(cross.plan.operations.length, 2, JSON.stringify(cross.plan.skipped))
  const ops = [...cross.plan.operations].sort((a, b) => a.source.fragment_id.localeCompare(b.source.fragment_id))
  const op1 = ops.find(o => o.source.fragment_id === 's1'), op2 = ops.find(o => o.source.fragment_id === 's2')
  assert.deepEqual([op1.after.main.region, op1.after.main.image_url, op1.after.main.start_date], ['unknown', null, null])
  assert.deepEqual(op1.after.sources[0].evidence.quotes, [[1, '南风茶社携手晨星快车正式公布联名礼盒。']])
  assert.deepEqual(op1.pending, [])
  assert.equal(op2.after.main.region, 'cn')
  assert.equal(op2.after.main.image_url, cover.url)
  assert.equal(op2.pending.length, 1)
  assert.equal(op2.pending[0].name, '联名杯套')
  assert.equal(op2.pending[0].priceText, '39元')
  assert.equal(op2.pending[0].channel, '杭州门店')
  const wCross = await writePlan(db, beforeCross, cross)
  assert.equal(wCross.res.status, 'completed')
  assert.equal(wCross.rb.ok, true)
  assert.equal(wCross.added.length, 2)
  const row1 = wCross.added.find(r => r.url.endsWith('#pair-s1'))
  const row2 = wCross.added.find(r => r.url.endsWith('#pair-s2'))
  assert.deepEqual([row1.region, row1.image_url, row1.start_date], ['unknown', null, null])
  assert.deepEqual([row2.region, row2.image_url], ['cn', cover.url])
  const links = wCross.after.relations.collab_sources.filter(s => s.collab_id === row1.id || s.collab_id === row2.id)
  assert.deepEqual(links.find(s => s.fragment_id === 's1').evidence.quotes, [[1, '南风茶社携手晨星快车正式公布联名礼盒。']])
  assert.deepEqual(links.find(s => s.fragment_id === 's2').evidence.quotes, [[2, '松林茶社携手星海剧场正式公布联名杯套，售价39元，在杭州门店发售。']])
})

test('P0-4.3 场景11-12：已有活动只补合格来源沿用原 ID；实质冲突只暂停受影响场次', async t => {
  const db = await database(t)
  const before = await collectionSnapshot(db, now)
  const firstDoc = doc({ url: 'https://socialbeta.com/campaign/92401', title: '星河茶铺 × 雨城 冬雪奇缘联名官宣',
    body: '星河茶铺与雨城正式公布冬雪奇缘联名。' })
  const first = chain(before, [{ ...firstDoc, scenes: [sc({ brand: '星河茶铺', ip: '雨城', issuer: '星河茶铺', announcement: 'claimed', theme: '冬雪奇缘' })] }],
    { batch: nextBatch('p43e1') })
  const w1 = await writePlan(db, before, first)
  assert.equal(w1.res.status, 'completed')
  const id = w1.res.receipts[0].collab_id
  const after1 = await collectionSnapshot(db, now)

  const goodDoc = doc({ url: 'https://www.gamersky.com/news/202612/924002.shtml', sourceId: 'gamersky',
    title: '星河茶铺携手雨城开启冬雪奇缘联名', body: '星河茶铺与雨城正式开启冬雪奇缘联名活动，推出联名礼盒。' })
  const weakDoc = doc({ url: 'https://socialbeta.com/campaign/92403', title: '冬雪奇缘联名图鉴',
    body: '星河茶铺携手雨城发布冬雪奇缘联名图鉴。' })
  const second = chain(after1, [
    { ...goodDoc, scenes: [sc({ brand: '星河茶铺', ip: '雨城', issuer: null, announcement: 'reported', theme: '冬雪奇缘',
      products: [{ name: '联名礼盒', refs: [1] }] })] },
    { ...weakDoc, scenes: [sc({ brand: '星河茶铺', ip: '雨城', issuer: '星河茶铺', announcement: 'reported', theme: '冬雪奇缘' })] },
  ], { batch: nextBatch('p43e2') })
  assert.equal(second.matches.find(m => m.doc.url === goodDoc.url).decision, 'same')
  assert.equal(second.matches.find(m => m.doc.url === goodDoc.url).target, id)
  assert.equal(second.plan.operations.length, 1, JSON.stringify(second.plan.skipped))
  const append = second.plan.operations[0]
  assert.equal(append.kind, 'append')
  assert.equal(append.target.collab_id, id)
  assert.deepEqual(append.after.sources.map(s => s.original_url), [goodDoc.url])
  assert.deepEqual(append.basis.map(b => b.url), [goodDoc.url])
  const w2 = await writePlan(db, after1, second)
  assert.equal(w2.res.status, 'completed')
  assert.equal(w2.res.receipts[0].collab_id, id)
  assert.equal(w2.rb.ok, true)
  const after2 = await collectionSnapshot(db, now)
  assert.equal(after2.items.length, after1.items.length)
  assert.deepEqual(after2.relations.collab_sources.filter(s => s.collab_id === id).map(s => s.original_url).sort(),
    [firstDoc.url, goodDoc.url].sort())
  assert.equal(after2.relations.collection_activities.find(a => a.collab_id === id).revision, 2)
  // 相同材料跨批次重复：unchanged，不刷版本、不重复补来源
  const repeat = chain(after2, [
    { ...goodDoc, scenes: [sc({ brand: '星河茶铺', ip: '雨城', issuer: null, announcement: 'reported', theme: '冬雪奇缘',
      products: [{ name: '联名礼盒', refs: [1] }] })] },
  ], { batch: nextBatch('p43e3') })
  assert.equal(repeat.matches[0].decision, 'unchanged')
  assert.equal(repeat.changes.length, 0)
  assert.equal(repeat.plan.operations.length, 0, JSON.stringify(repeat.plan.operations))
  assert.equal((await collectionSnapshot(db, now)).relations.collection_activities.find(a => a.collab_id === id).revision, 2)

  // 12. 实质冲突只暂停受影响的场次：同篇延期冲突场次暂停日期，另一场照常
  const conflictDoc = doc({ url: 'https://socialbeta.com/campaign/92404', title: '潮汐茶社雾港与松风月白联名动态',
    body: '潮汐茶社携手雾港正式公布联名礼盒，开售日期延期。\n松风与月白正式公布联名杯套。' })
  const conflict = chain(after2, [{ ...conflictDoc, scenes: [
    sc({ frag: 's1', brand: '潮汐茶社', ip: '雾港', issuer: '潮汐茶社', announcement: 'claimed', products: [{ name: '联名礼盒', refs: [1] }],
      events: [{ kind: 'sale', raw: '12月24日', date: '2026-12-24', scope: '联名礼盒', refs: [1] }],
      conflicts: [{ text: '开售日期延期', refs: [1] }] }),
    sc({ frag: 's2', brand: '松风', ip: '月白', issuer: '松风', announcement: 'claimed', refs: [2], products: [{ name: '联名杯套', refs: [2] }] }),
  ] }], { batch: nextBatch('p43e4') })
  assert.equal(conflict.plan.operations.length, 2, JSON.stringify(conflict.plan.skipped))
  const pausedOp = conflict.plan.operations.find(o => o.source.fragment_id === 's1')
  const cleanOp = conflict.plan.operations.find(o => o.source.fragment_id === 's2')
  assert.deepEqual(pausedOp.paused, { dates: true, reason: '延期或更正冲突，暂停日期补入' })
  assert.equal(cleanOp.paused, null)
  assert.deepEqual([pausedOp.after.main.start_date, pausedOp.after.main.end_date], [null, null])
  assert.deepEqual([cleanOp.after.main.start_date, cleanOp.after.main.end_date], [null, null])
  const w3 = await writePlan(db, after2, conflict)
  assert.equal(w3.res.status, 'completed')
  assert.equal(w3.rb.ok, true)
  assert.equal(w3.added.length, 2)

  // 取消/否认类冲突只隔离该场，不牵连同篇另一场
  const cancelDoc = doc({ url: 'https://socialbeta.com/campaign/92405', title: '南风茶社晨星快车与青禾咖啡雾岛联名动态',
    body: '南风茶社携手晨星快车正式公布联名礼盒，但活动取消。\n青禾咖啡与雾岛正式公布联名杯套。' })
  const cancel = chain(after2, [{ ...cancelDoc, scenes: [
    sc({ frag: 's1', brand: '南风茶社', ip: '晨星快车', issuer: '南风茶社', announcement: 'claimed', products: [{ name: '联名礼盒', refs: [1] }],
      conflicts: [{ text: '活动取消', refs: [1] }] }),
    sc({ frag: 's2', brand: '青禾咖啡', ip: '雾岛', issuer: '青禾咖啡', announcement: 'claimed', refs: [2], products: [{ name: '联名杯套', refs: [2] }] }),
  ] }], { batch: nextBatch('p43e5') })
  assert.equal(cancel.plan.operations.length, 1, JSON.stringify(cancel.plan.skipped))
  assert.equal(cancel.plan.operations[0].source.fragment_id, 's2')
})

test('混合批次完整离线链路：模拟信源读取→协议校验→准入→多来源→匹配→逐项审核→受保护计划→PGlite 写入→独立回读→跨批幂等', async t => {
  const config = JSON.parse(readFileSync(new URL('../../sources.json', import.meta.url)))
const specs = [
  // 正例：纯游戏联动
  { sourceId: 'socialbeta-index', url: 'https://socialbeta.com/campaign/88001', title: '王者荣耀官宣喜羊羊与灰太狼联动',
    body: '王者荣耀官宣与喜羊羊与灰太狼联动，游戏内上线限定皮肤和道具。',
    scenes: [sc({ brand: '王者荣耀', ip: '喜羊羊与灰太狼', roleBrand: 'ip', issuer: '王者荣耀', announcement: 'claimed' })] },
  // 正例：主题快闪
  { sourceId: 'socialbeta-index', url: 'https://socialbeta.com/campaign/88002', title: 'Off-White 携手 JISOO 游园主题快闪',
    body: 'Off-White 携手 JISOO 举办以游园为主题的快闪店，开放预约，游客可互动打卡。',
    scenes: [sc({ brand: 'Off-White', ip: 'JISOO', issuer: 'Off-White', announcement: 'reported' })] },
  // 正例：已确认未定档预告（字段缺失）
  { sourceId: 'socialbeta-index', url: 'https://socialbeta.com/campaign/88003', title: '三全喜羊羊与灰太狼联名预告',
    body: '三全发布与喜羊羊与灰太狼的联名预告，将推出联名汤圆，尚未定档。',
    scenes: [sc({ brand: '三全', ip: '喜羊羊与灰太狼', issuer: '三全', announcement: 'claimed' })] },
  // 正例：多场文章（一场合格、一场传闻）
  { sourceId: 'socialbeta-index', url: 'https://socialbeta.com/campaign/88004', title: '灯塔茶社雨城联名礼盒与星岛月白茶坊动态',
    body: '灯塔茶社携手雨城正式公布联名礼盒。\n另有网传星岛与月白茶坊将推出联名饮品，尚未官宣。',
    scenes: [sc({ frag: 's1', brand: '灯塔茶社', ip: '雨城', issuer: '灯塔茶社', announcement: 'claimed', products: [{ name: '联名礼盒', refs: [1] }] }),
      sc({ frag: 's2', brand: '星岛', ip: '月白茶坊', issuer: null, type: 'rumor', announcement: 'unconfirmed', refs: [2] })] },
  // 弱稿：图鉴（与官方稿同场）
  { sourceId: 'socialbeta-index', url: 'https://socialbeta.com/campaign/88005', title: '星河茶铺雨城冬雪奇缘联名图鉴',
    body: '星河茶铺携手雨城发布冬雪奇缘联名图鉴。',
    scenes: [sc({ brand: '星河茶铺', ip: '雨城', issuer: '星河茶铺', announcement: 'reported', theme: '冬雪奇缘' })] },
  // 正例：一手官方稿（同场主稿）
  { sourceId: 'scla', url: 'https://www.scla.com.cn/Cn/Index/pageView/catid/18/id/110/ip/10.html', title: '星河茶铺 × 雨城 冬雪奇缘联名发布',
    body: '星河茶铺与雨城正式公布冬雪奇缘联名。',
    scenes: [sc({ brand: '星河茶铺', ip: '雨城', issuer: '星河茶铺', announcement: 'claimed', theme: '冬雪奇缘' })] },
  // 正例：多来源互补（一稿联名企划、一稿开启活动）
  { sourceId: 'socialbeta-index', url: 'https://socialbeta.com/campaign/88007', title: '云朵剧场风灯邮局星夜奇缘企划',
    body: '云朵剧场与风灯邮局联名企划名为星夜奇缘。',
    scenes: [sc({ brand: '云朵剧场', ip: '风灯邮局', issuer: null, announcement: 'reported', theme: '星夜奇缘' })] },
  { sourceId: 'gamersky', url: 'https://www.gamersky.com/news/202612/880002.shtml', title: '云朵剧场携手风灯邮局开启星夜奇缘联名',
    body: '云朵剧场与风灯邮局正式开启星夜奇缘联名活动。',
    scenes: [sc({ brand: '云朵剧场', ip: '风灯邮局', issuer: null, announcement: 'reported', theme: '星夜奇缘' })] },
  // 正例：转载同文（两个出处，只建一场）
  { sourceId: 'socialbeta-index', url: 'https://socialbeta.com/campaign/88009', title: '星屿城云朵剧场云海奇遇联名礼盒',
    body: '星屿城与云朵剧场正式推出云海奇遇联名礼盒。',
    scenes: [sc({ brand: '星屿城', ip: '云朵剧场', issuer: '星屿城', announcement: 'claimed', theme: '云海奇遇', products: [{ name: '联名礼盒', refs: [1] }] })] },
  { sourceId: 'gamersky', url: 'https://www.gamersky.com/news/202612/880003.shtml', title: '星屿城与云朵剧场联名礼盒发布',
    body: '星屿城与云朵剧场正式推出云海奇遇联名礼盒。',
    scenes: [sc({ brand: '星屿城', ip: '云朵剧场', issuer: '星屿城', announcement: 'claimed', theme: '云海奇遇', products: [{ name: '联名礼盒', refs: [1] }] })] },
  // 正例：单IP授权周边
  { sourceId: 'socialbeta-index', url: 'https://socialbeta.com/campaign/88011', title: '星岛正版授权周边发布',
    body: '星岛正版授权周边正式发布。',
    scenes: [sc({ brand: null, ip: '星岛', type: 'licensing', issuer: null, announcement: 'reported' })] },
  // 正例：主题展览
  { sourceId: 'socialbeta-index', url: 'https://socialbeta.com/campaign/88012', title: '青禾美术馆雾岛工作室雾中花园主题展览',
    body: '青禾美术馆与雾岛工作室联合举办「雾中花园」主题展览，观众可购票入场体验。',
    scenes: [sc({ brand: '青禾美术馆', ip: '雾岛工作室', issuer: '青禾美术馆', announcement: 'reported' })] },
  // 正例：跨作品合作
  { sourceId: 'socialbeta-index', url: 'https://socialbeta.com/campaign/88013', title: '幻境编年史星海剧场版跨作品联动公布',
    body: '幻境编年史与星海剧场版正式公布跨作品联动，双方将共同创作特别篇章。',
    scenes: [sc({ brand: '幻境编年史', ip: '星海剧场版', issuer: '幻境编年史', announcement: 'claimed' })] },
  // 正例：代言专属权益
  { sourceId: 'socialbeta-index', url: 'https://socialbeta.com/campaign/88014', title: '星月咖啡官宣星星代言人专属权益',
    body: '星月咖啡官宣星星为代言人，推出粉丝专属权益。',
    scenes: [sc({ brand: '星月咖啡', ip: '星星', roleIp: 'character', issuer: '星月咖啡', announcement: 'claimed' })] },
  // 正例：多场文章（一场合格、一场撤回）
  { sourceId: 'socialbeta-index', url: 'https://socialbeta.com/campaign/88015', title: '潮汐茶社雾港联名礼盒与松风月白杯套',
    body: '潮汐茶社携手雾港正式公布联名礼盒。\n松风与月白正式公布联名杯套，但该联名已取消。',
    scenes: [sc({ frag: 's1', brand: '潮汐茶社', ip: '雾港', issuer: '潮汐茶社', announcement: 'claimed', products: [{ name: '联名礼盒', refs: [1] }] }),
      sc({ frag: 's2', brand: '松风', ip: '月白', issuer: '松风', announcement: 'withdrawn', refs: [2],
        products: [{ name: '联名杯套', refs: [2] }], conflicts: [{ text: '但该联名已取消。', refs: [2] }] })] },
  // 存量活动补来源：喜茶×原神 第二波
  { sourceId: 'socialbeta-index', url: 'https://socialbeta.com/campaign/88016', title: '喜茶原神第二波联名礼盒上新',
    body: '喜茶与原神正式公布第二波联名礼盒。',
    scenes: [sc({ brand: '喜茶', ip: '原神', issuer: '喜茶', announcement: 'claimed', wave: '第二波', products: [{ name: '联名礼盒', refs: [1] }] })] },
  // 反例
  { sourceId: 'socialbeta-index', url: 'https://socialbeta.com/campaign/88017', title: '品牌A与IPB新春营销活动',
    body: '品牌A与IPB联合推出新春营销活动，门店消费满额可参与抽奖。',
    scenes: [sc({ brand: '品牌A', ip: 'IPB', issuer: '品牌A', announcement: 'claimed' })] },
  { sourceId: 'socialbeta-index', url: 'https://socialbeta.com/campaign/88018', title: '品牌A与IPB联名款新配色补货',
    body: '品牌A与IPB联名款推出新配色，现已补货。',
    scenes: [sc({ brand: '品牌A', ip: 'IPB', issuer: '品牌A', announcement: 'claimed' })] },
  { sourceId: 'socialbeta-index', url: 'https://socialbeta.com/campaign/88019', title: '品牌A与IPB联名合作意向',
    body: '品牌A与IPB宣布达成联名合作意向。',
    scenes: [sc({ brand: '品牌A', ip: 'IPB', issuer: '品牌A', announcement: 'claimed' })] },
  { sourceId: 'socialbeta-index', url: 'https://socialbeta.com/campaign/88020', title: '品牌A与IPB联动皮肤消息',
    body: '网传品牌A与IPB将推出联动皮肤。',
    scenes: [sc({ brand: '品牌A', ip: 'IPB', issuer: null, type: 'rumor', announcement: 'unconfirmed' })] },
  { sourceId: 'socialbeta-index', url: 'https://socialbeta.com/campaign/88021', title: '品牌A与IPB版本更新',
    body: '品牌A与IPB联合发布普通版本更新，优化游戏内画质。',
    scenes: [sc({ brand: '品牌A', ip: 'IPB', issuer: '品牌A', announcement: 'claimed' })] },
  { sourceId: 'socialbeta-index', url: 'https://socialbeta.com/campaign/88022', title: '品牌A官宣IPB代言人拍摄广告大片',
    body: '品牌A官宣IPB为品牌代言人，并拍摄广告大片。',
    scenes: [sc({ brand: '品牌A', ip: 'IPB', roleIp: 'character', issuer: '品牌A', announcement: 'claimed' })] },
  { sourceId: 'socialbeta-index', url: 'https://socialbeta.com/campaign/88023', title: '品牌A与IPB品牌宣传片',
    body: '品牌A与IPB合作发布品牌宣传片。',
    scenes: [sc({ brand: '品牌A', ip: 'IPB', issuer: '品牌A', announcement: 'claimed' })] },
  { sourceId: 'socialbeta-index', url: 'https://socialbeta.com/campaign/88024', title: '品牌A成为IPB官方指定用机',
    body: '品牌A宣布成为IPB官方指定用机，共同参展。',
    scenes: [sc({ brand: '品牌A', ip: 'IPB', issuer: '品牌A', announcement: 'claimed' })] },
  { sourceId: 'socialbeta-index', url: 'https://socialbeta.com/campaign/88025', title: '品牌A与IPB自有新品奶茶',
    body: '品牌A推出自有新品奶茶，此前曾与IPB联名。',
    scenes: [sc({ brand: '品牌A', ip: 'IPB', issuer: '品牌A', announcement: 'claimed' })] },
  { sourceId: 'socialbeta-index', url: 'https://socialbeta.com/campaign/88026', title: '品牌A与IPB联名合作已取消',
    body: '品牌A与IPB联名合作已取消。',
    scenes: [sc({ brand: '品牌A', ip: 'IPB', issuer: '品牌A', announcement: 'claimed' })] },
  { sourceId: 'socialbeta-index', url: 'https://socialbeta.com/campaign/88027', title: '粉丝自制品牌A与IPB联名周边',
    body: '粉丝自制品牌A与IPB联名周边展示。',
    scenes: [sc({ brand: '品牌A', ip: 'IPB', issuer: null, announcement: 'reported' })] },
  { sourceId: 'socialbeta-index', url: 'https://socialbeta.com/campaign/88028', title: '品牌A与IPB维护公告',
    body: '品牌A与IPB联合发布维护公告。',
    scenes: [sc({ brand: '品牌A', ip: 'IPB', issuer: '品牌A', announcement: 'claimed' })] },
]

const byUrl = new Map(specs.map(s => [s.url, s]))
const byTitle = new Map(specs.map(s => [s.title, s]))
const sbDocs = specs.filter(s => s.sourceId === 'socialbeta-index')
const gkDocs = specs.filter(s => s.sourceId === 'gamersky')
const sclaDocs = specs.filter(s => s.sourceId === 'scla')
const esc = s => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const html = s => {
  if (s.sourceId === 'socialbeta-index')
    return `<title>${esc(s.title)}｜SocialBeta</title><div class="info_cam">${DAY}</div><div class="cont_cam"><div class="content">${esc(s.body)}</div></div>`
  if (s.sourceId === 'gamersky')
    return `<title>${esc(s.title)}｜游民星空</title><div class="Mid2L_tit"><h1>${esc(s.title)}</h1><div class="detail">${DAY}</div></div><div class="Mid2L_con">${esc(s.body)}</div>`
  return `<title>${esc(s.title)}</title><div class="l_dtzw"><span class="l_donga">${DAY}</span></div><div class="l_bianjqbox">${esc(s.body)}</div>`
}
const read = async url => {
  if (byUrl.has(url)) return html(byUrl.get(url))
  if (url === 'https://socialbeta.com/campaign')
    return '<ul>' + sbDocs.map(s => `<li><div class="tit"><a href="${s.url}">${esc(s.title)}</a></div><div class="date">${DAY}</div></li>`).join('') + '</ul>'
  if (url.startsWith('https://so.gamersky.com/all/news') && url.includes(encodeURIComponent('联名')) && url.includes('p=1'))
    return '<ul>' + gkDocs.map(s => `<li><div class="t2"><a href="${s.url}">${esc(s.title)}</a></div><div class="time">${DAY}</div></li>`).join('') + '</ul>'
  if (url === 'https://www.scla.com.cn/Cn/Index/listView/catid/18/ip/10/t/1/p/1.html')
    return sclaDocs.map(s => `<a href="/Cn/Index/pageView/catid/18/id/110/ip/10.html"><span class="l_hdlbz">${esc(s.title)}</span><span class="l_sjzh">2026年12月23日</span></a>`).join('')
  return '<html></html>'
}
const titleResult = (spec, docId) => {
  if (spec.scenes.some(s => s.type === 'rumor'))
    return { docId, type: 'rumor', participants: [], announcement: 'unconfirmed', market: 'unknown', needsBody: true, missing: [] }
  const all = spec.scenes.flatMap(s => s.participants)
  const uniq = [...new Map(all.map(p => [p.name + '|' + p.role, { name: p.name, role: p.role, refs: [0] }])).values()]
  const type = spec.scenes.every(s => s.type === 'licensing') ? 'licensing' : 'collab'
  const participants = type === 'licensing' ? [uniq[0]] : uniq
  const missing = []
  if (type === 'collab') {
    if (!participants.some(p => p.role === 'brand')) missing.push('brand')
    if (!participants.some(p => p.role === 'ip')) missing.push('ip')
  }
  return { docId, type, participants, announcement: 'reported', market: 'unknown', needsBody: true, missing }
}
const model = { key: () => 'fake', send: async (_, payload) => {
  if (!payload) return 2000000
  const input = JSON.parse(JSON.parse(payload).messages[1].content)
  const { stage, documents } = input
  const results = documents.flatMap(d => {
    const spec = byTitle.get(d.title)
    if (!spec) throw Error('未知标题：' + d.title)
    if (stage === 'title') return [titleResult(spec, d.docId)]
    return spec.scenes.map(s => ({ ...s, docId: d.docId }))
  })
  return { usage: { input: 100, hit: 0, output: 50 }, rows: [{ schemaVersion: 1, stage, results }] }
} }
const customSources = config.sources.filter(s => ['socialbeta-index', 'gamersky', 'scla'].includes(s.id))
const source = { sourceId: 'socialbeta-index', docs: specs, read, collect: opts => discover({ ...opts, sources: customSources, read, delayMs: 0 }) }


  const mkHarness = async (db, batchId) => {
    const before = await collectionSnapshot(db, now)
    const data = { 'ledger.json': { _meta: { historicalReserved: 488440 } },
      'deepseek.json': { collect: true, recognition: { titles: ['socialbeta-index', 'gamersky', 'scla'], bodies: ['socialbeta-index', 'gamersky', 'scla'] } } }
    const storage = { read: (k, f) => structuredClone(data[k] ?? f), save: (k, v) => { data[k] = JSON.parse(JSON.stringify(v)) } }
    const get = k => storage.read('daily/' + batchId + '/' + k + '.json')
    const activityWrite = { db, permissions: rights, atomic: true, approvals: undefined }
    const run = (mode, ...extra) => execute(['--' + mode, '--batch', batchId, ...extra], {
      storage, clock: () => now, collect: source.collect, readArticle: read, delayMs: 0, model,
      load: () => before, activityWrite })
    return { before, data, storage, get, activityWrite, run }
  }

  // ── 第一轮：完整混合批次真实离线处理链 ──
  const db = await database(t)
  const batch = DAY + '-mix1'
  const h = await mkHarness(db, batch)
  const scan = await h.run('scan', '--managed', 'x')
  assert.equal(scan.received, 28)
  assert.equal(scan.complete, 28)
  assert.equal(scan.pending, 0)
  assert.deepEqual(scan.failedOrEmpty, [])
  const rec = await h.run('recognize')
  assert.equal(rec.calls, 34)
  assert.deepEqual([rec.summary.title.fresh, rec.summary.title.cached, rec.summary.body.fresh, rec.summary.body.cached],
    [28, 0, 28, 0])
  assert.equal(rec.summary.waiting, 0)
  assert.deepEqual(rec.summary.unwired, [])
  await h.run('plan', '--no-images')
  const admission = h.get('admission'), review = h.get('review-plan'), matches = h.get('matches')
  const changes = h.get('changes'), changePlan = h.get('change-plan')
  assert.equal(admission.items.length, 16, JSON.stringify(admission.skipped))
  assert.deepEqual([review.summary.total, review.summary.pass, review.summary.hold, review.summary.reject],
    [17, 13, 0, 4], JSON.stringify(review.items))
  assert.equal(changePlan.status, 'ready')
  assert.equal(changePlan.executable, true)
  assert.equal(changePlan.operations.length, 13, JSON.stringify(changePlan.skipped))
  assert.equal(changePlan.operations.filter(o => o.kind === 'create').length, 12)
  assert.equal(changePlan.operations.filter(o => o.kind === 'append').length, 1)
  assert.equal(changePlan.operations.find(o => o.kind === 'append').target.collab_id, 1)
  assert.equal(changePlan.operations.reduce((n, o) => n + o.after.sources.length, 0), 15)
  const applied = await h.run('apply-changes')
  assert.equal(applied.writes, 13)
  assert.equal(applied.changeStatus, 'complete')
  const receipts = h.get('change-receipts')
  const check = h.get('change-check')
  const after = h.get('change-after')
  assert.equal(receipts.receipts.length, 13)
  assert.ok(receipts.receipts.every(r => r.status === 'written'))
  assert.deepEqual([check.status, check.complete, check.planned, check.actual, check.confirmed],
    ['complete', true, 13, 13, 13], JSON.stringify(check.reasons))
  assert.deepEqual(check.countActual, { inserted: 12, filled: 0, sources: 15, products: 0 })
  const snapshot = await collectionSnapshot(db, now)
  assert.equal(snapshot.digest, after.digest)
  // 独立回读：回执 ID 与主表/关系一致
  const added = after.items.filter(x => !h.before.items.some(b => b.id === x.id))
  assert.equal(added.length, 12)
  assert.equal(after.items.length, h.before.items.length + 12)
  for (const r of receipts.receipts) {
    const row = after.items.find(x => x.id === r.collab_id)
    assert.ok(row, r.operation_id)
    assert.equal(row.url, r.url)
  }
  // 逐场回读关键字段
  const byTail = tail => added.find(r => r.url.endsWith(tail))
  const game = byTail('/88001')
  assert.deepEqual([game.brand, game.ip_name, game.collab_type, game.region, game.start_date, game.end_date, game.image_url],
    ['王者荣耀', '喜羊羊与灰太狼', 'collab', 'unknown', null, null, null])
  assert.deepEqual(after.relations.collab_participants.filter(p => p.collab_id === game.id).map(p => [p.original_name, p.role]).sort(),
    [['喜羊羊与灰太狼', 'ip'], ['王者荣耀', 'ip']])
  assert.equal(statusFor({ ...game, date: game.pub_date }, DAY).events.length, 0)
  const undated = byTail('/88003')
  assert.deepEqual([undated.brand, undated.ip_name, undated.region, undated.product, undated.start_date, undated.end_date,
    undated.phase, undated.date_source, undated.image_url], ['三全', '喜羊羊与灰太狼', 'unknown', null, null, null, 'upcoming', null, null])
  assert.equal(statusFor({ ...undated, date: undated.pub_date }, DAY).events.length, 0)
  assert.equal(after.details.some(d => d.collab_id === undated.id), false)
  const official = byTail('/10.html')
  assert.deepEqual([official.brand, official.ip_name], ['星河茶铺', '雨城'])
  assert.deepEqual(after.relations.collab_sources.filter(s => s.collab_id === official.id).map(s => s.original_url),
    ['https://www.scla.com.cn/Cn/Index/pageView/catid/18/id/110/ip/10.html'])
  const multiSource = byTail('/88007')
  const msLinks = after.relations.collab_sources.filter(s => s.collab_id === multiSource.id)
  assert.deepEqual(msLinks.map(s => s.original_url.split('/').pop()).sort(), ['880002.shtml', '88007'].sort())
  assert.ok(msLinks.some(s => s.evidence.peer), '多源互补写入后保留互证')
  const repost = byTail('/88009')
  const rpLinks = after.relations.collab_sources.filter(s => s.collab_id === repost.id)
  assert.deepEqual(rpLinks.map(s => s.original_url.split('/').pop()).sort(), ['880003.shtml', '88009'].sort())
  assert.ok(rpLinks.every(s => !s.evidence.peer), '转载不互为独立证据')
  const licensing = byTail('/88011')
  assert.deepEqual([licensing.brand, licensing.ip_name, licensing.collab_type], [null, '星岛', 'licensing'])
  const endorsed = byTail('/88014')
  assert.deepEqual([endorsed.brand, endorsed.ip_name], ['星月咖啡', null])
  assert.deepEqual(after.relations.collab_participants.filter(p => p.collab_id === endorsed.id).map(p => [p.original_name, p.role]).sort(),
    [['星星', 'character'], ['星月咖啡', 'brand']])
  assert.ok(byTail('/88004#pair-s1'))
  assert.ok(byTail('/88015#pair-s1'))
  // 存量活动只补来源，沿用原 ID 且不新增行
  const oldRow = after.items.find(x => x.id === 1)
  assert.deepEqual([oldRow.url, oldRow.brand, oldRow.ip_name], ['https://example.test/old', '喜茶', '原神'])
  assert.deepEqual(after.relations.collab_sources.filter(s => s.collab_id === 1).map(s => s.original_url.split('/').pop()).sort(),
    ['88016', 'old'].sort())
  assert.equal(after.relations.collection_activities.find(a => a.collab_id === 1).revision, 2)
  // 反例与弱稿未写入主表/关系
  for (const n of [88005, 88017, 88018, 88019, 88020, 88021, 88022, 88023, 88024, 88025, 88026, 88027, 88028]) {
    assert.equal(after.items.some(r => r.url.includes('/' + n)), false, String(n))
    assert.equal(after.relations.collab_sources.some(s => s.original_url.includes('/' + n)), false, String(n))
  }
  assert.equal(after.relations.collab_products.length, 0)

  // ── 第二轮：相同材料跨批次重复处理，零新增、零重刷版本、命中缓存 ──
  const batch2 = DAY + '-mix2'
  const before2 = snapshot
  const get2 = k => h.storage.read('daily/' + batch2 + '/' + k + '.json')
  const run2 = (mode, ...extra) => execute(['--' + mode, '--batch', batch2, ...extra], {
    storage: h.storage, clock: () => now, collect: source.collect, readArticle: read, delayMs: 0, model,
    load: () => before2, activityWrite: h.activityWrite })
  const scan2 = await run2('scan', '--managed', 'x')
  assert.equal(scan2.received, 0)
  assert.equal(scan2.noNewCandidates, true)
  const rec2 = await run2('recognize')
  assert.equal(rec2.calls, 0)
  assert.deepEqual([rec2.summary.title.cached, rec2.summary.body.cached], [28, 28])
  await run2('plan', '--no-images')
  const matches2 = get2('matches'), cp2 = get2('change-plan')
  assert.equal(cp2.operations.length, 0)
  assert.equal(get2('changes').some(c => ['create', 'append', 'split'].includes(c.kind)), false)
  assert.equal(matches2.some(m => ['new', 'same', 'distinct'].includes(m.decision)), false, JSON.stringify(matches2.filter(m => ['new', 'same', 'distinct'].includes(m.decision))))
  for (const r of added) {
    const base = r.url.split('#')[0]
    const frag = r.url.includes('#pair-') ? r.url.split('#pair-')[1] : null
    const m = matches2.find(x => x.doc.url === base && (!frag || x.doc.fragmentId === frag))
    assert.ok(m, r.url)
    assert.equal(m.decision, 'unchanged', r.url)
  }
  const applied2 = await run2('apply-changes')
  assert.equal(applied2.writes, 0)
  const after2 = await collectionSnapshot(db, now)
  assert.equal(after2.digest, snapshot.digest)
  assert.equal(after2.relations.collection_activities.find(a => a.collab_id === 1).revision, 2)

  // ── 第三轮：事务失败完整回滚，随后重试成功 ──
  const db2 = await database(t)
  const batch3 = DAY + '-mix3'
  const h2 = await mkHarness(db2, batch3)
  await h2.run('scan', '--managed', 'x')
  await h2.run('recognize')
  await h2.run('plan', '--no-images')
  const plan3 = h2.get('change-plan')
  assert.equal(plan3.executable, true)
  assert.equal(plan3.operations.length, 13)
  const frozen3 = { batch: batch3, before: h2.get('before'), raw: h2.get('raw'), scan: h2.get('scan'), checks: undefined,
    recognition: h2.get('recognition'), pin: h2.get('recognition-pin'), queue: h2.get('recognition-queue'),
    covers: h2.get('covers'), decisions: undefined, evidence: h2.get('evidence'), matches: h2.get('matches'),
    changes: h2.get('changes'), review: h2.get('review-plan') }
  await assert.rejects(executeProtectedWrite(db2, plan3, { input: frozen3, permissions: rights, now, failAt: 'relations' }))
  const rolled = await collectionSnapshot(db2, now)
  assert.equal(rolled.digest, h2.before.digest)
  assert.equal(rolled.items.length, h2.before.items.length)
  assert.equal(rolled.relations.collab_sources.length, h2.before.relations.collab_sources.length)
  assert.equal(rolled.relations.collection_operations.length, h2.before.relations.collection_operations.length)
  const retry = await executeProtectedWrite(db2, plan3, { input: frozen3, permissions: rights, now })
  assert.equal(retry.status, 'completed')
  assert.equal(retry.receipts.length, 13)
  const rb = await independentReadback(db2, plan3, { before: h2.before, receipts: retry.file, now })
  assert.equal(rb.ok, true)
  assert.equal(rb.check.confirmed, 13)
})
