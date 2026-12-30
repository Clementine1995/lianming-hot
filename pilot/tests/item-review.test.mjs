import test from 'node:test'
import assert from 'node:assert/strict'
import { buildReviewPlan, checkReviewPlan, assertReviewPlan, reviewItems, reviewBindings, REVIEW_KIND } from '../item-review.mjs'
import { buildChangePlan } from '../activity-plan.mjs'
import { assemble } from '../discover.mjs'
import { executeProtectedWrite, independentReadback } from '../activity-write.mjs'
import { collectionSnapshot } from '../collection-migration.mjs'
import { hash, revision } from '../store.mjs'
import { bodyInput } from '../recognition-protocol.mjs'
import { now, database, rehearsal, material, rights } from '../activity-fixture.mjs'
import { qualify, makeMatch, makeEvidence } from '../pipeline.mjs'
import { statusFor } from '../../guide/status.js'

const DAY = '2026-12-25'
const T = Date.parse(DAY + 'T12:00:00Z')
const URL0 = 'https://socialbeta.com/campaign/90001'

function fixture({ quote, title = '品牌A携手IPB推出联名礼盒', brand = '品牌A', ip = 'IPB', products = [],
  parties, issuer = brand, date = DAY, before = { items: [], relations: { entities: [] } }, checks = { items: [] }, url = URL0 }) {
  const scene = { fragmentId: 's1', participants: parties ?? [{ name: brand, role: 'brand' }, { name: ip, role: 'ip' }],
    issuer: { name: issuer }, products: products.map(name => ({ name })) }
  const input = { items: [{ url, date, title, body: '', recognition: { version: 'ver1', status: 'recognized', results: [scene] } }] }
  const admission = { items: [{ sourceUrl: url, fragmentId: 's1', base: { url, brand, ip_name: ip, pub_date: date },
    report: { quote, refs: [] } }] }
  const changes = [{ key: 'k1', kind: 'create', sources: [{ url, version: 'ver1', fragmentId: 's1' }],
    filled: { title, brand, ip_name: ip }, products: products.map(name => ({ name })), before: {} }]
  const args = { batch: DAY + '-review', before, checks, admission, input, changes, now: T, raw: {}, recognition: {}, evidence: {}, matches: [] }
  return { args, items: reviewItems(args) }
}

const summarize = items => ({
  total: items.length,
  pass: items.filter(i => i.status === 'PASS').length,
  hold: items.filter(i => i.status === 'HOLD').length,
  reject: items.filter(i => i.status === 'REJECT').length,
  manual: items.filter(i => i.origin === 'manual').length,
})
function reseal(plan, items) {
  const { digest, ...rest } = plan
  const body = { ...rest, items, summary: summarize(items) }
  return { ...body, digest: hash(body) }
}

test('逐项审核覆盖典型合格、存疑、不合格类型，不用关键词一刀切', () => {
  const cases = [
    ['合格联名商品', { quote: '品牌A携手IPB推出联名礼盒，售价99元。', products: ['联名礼盒'] }, 'PASS', 'verified-offering'],
    ['合格联名空间', { quote: '双方打造「品牌A｜品牌B概念网吧」，以联名空间连接线下。', brand: '品牌A', ip: '品牌B',
      parties: [{ name: '品牌A', role: 'brand' }, { name: '品牌B', role: 'ip' }], products: [] }, 'PASS', 'co-branded-space'],
    ['占位身份词', { quote: '茉莉奶白携手歌曲IP推出全新特调系列。', title: '茉莉奶白静候葡萄熟', brand: '茉莉奶白',
      ip: '歌曲 IP', products: ['葡萄特调'] }, 'HOLD', 'placeholder-party'],
    ['别名写法差异归一后可入库', { quote: 'PHANTACI 携手 CONVERSE 推出联名鞋款，售价 999 元。', brand: 'PHANTACI', ip: 'CONVERSE',
      parties: [{ name: 'PHANTACI', role: 'brand' }, { name: 'CONVERSE', role: 'brand' }], products: ['联名鞋款'],
      before: { items: [{ brand: 'PHANTACi', ip_name: null }], relations: { entities: [] } } }, 'PASS', 'verified-offering'],
    ['未审别名仍待核', { quote: 'PHANTACI 携手 CONVERSE 推出联名鞋款，售价 999 元。', brand: 'PHANTACI', ip: 'CONVERSE',
      parties: [{ name: 'PHANTACI', role: 'brand' }, { name: 'CONVERSE', role: 'brand' }], products: ['联名鞋款'],
      before: { items: [{ brand: 'PHANTACi', ip_name: null }], relations: { entities: [
        { entity_id: 'e-phantaci', canonical_name: 'PHANTACi', kind: 'brand', scope: '' }],
        entity_aliases: [{ entity_id: 'e-phantaci', alias: 'PHANTACI', normalized: 'phantaci', scope: '', origin: 'review', state: 'pending' }] } } },
      'HOLD', 'alias-variant'],
    ['同名多实体仍待核', { quote: 'A.B 携手 品牌A 推出联名礼盒。', brand: 'A.B', ip: '品牌A',
      parties: [{ name: 'A.B', role: 'brand' }, { name: '品牌A', role: 'brand' }], products: ['联名礼盒'],
      before: { items: [{ brand: 'A-B', ip_name: null }], relations: { entities: [
        { entity_id: 'e-ab-1', canonical_name: 'A-B', kind: 'brand', scope: '文具' },
        { entity_id: 'e-ab-2', canonical_name: 'AB', kind: 'brand', scope: '餐饮' }] } } },
      'HOLD', 'alias-variant'],
    ['销售成绩回顾', { quote: '万灵竞记与TheShy联名鼠标销量突破两千万，粉丝购买力惊人。', title: 'TheShy联名鼠标狂卖2000万',
      brand: '万灵竞记', ip: 'TheShy', products: ['联名鼠标'] }, 'HOLD', 'sales-report'],
    ['大促汇总稿', { quote: '影驰携手漫步者花再推出联名音箱，双十一速览限时抢购。', title: '影驰双十一速览：联名音箱开售',
      brand: '影驰', ip: '漫步者花再', products: ['联名音箱'] }, 'HOLD', 'promo-roundup'],
    ['展览附随商品', { quote: 'Burberry与东华大学师生合作，推出大型沉浸式展览，重新设计联名风衣。', title: 'Burberry 170周年典藏展',
      brand: 'Burberry', ip: '东华大学师生', products: ['联名风衣'] }, 'HOLD', 'exhibition-ancillary'],
    ['线下体验无商品', { quote: 'VITURE与赛博朋克 2077亮相REDLAND 2026，在活动现场推出体验区。', title: 'VITURE亮相REDLAND',
      brand: 'VITURE', ip: '赛博朋克 2077', products: [] }, 'HOLD', 'experience-only'],
    ['纯游戏联动', { quote: '征途携手敦煌艺术馆，将敦煌之美融入游戏世界，推出联动BOSS、神话外观与主题玩法。',
      title: '征途21周年庆联动开启', brand: '征途', ip: '敦煌艺术馆', products: [] }, 'PASS', 'game-collab'],
    ['冠名或仅参展', { quote: '小米携手哈尔滨冰雪大世界成为官方指定用机，共同参展。', title: '小米成为官方指定用机',
      brand: '小米', ip: '哈尔滨冰雪大世界', products: [] }, 'REJECT', 'sponsorship-only'],
    ['公益宣传', { quote: '淘宝闪购携手湾仔码头推出公益快闪，免费发放爱心物资。', title: '淘宝闪购公益快闪',
      brand: '淘宝闪购', ip: '湾仔码头', products: [] }, 'REJECT', 'public-welfare'],
    ['广告宣传片', { quote: '大宝与保洁大叔合作发布宣传广告片，展现品牌魅力。', title: '大宝保洁大叔大片',
      brand: '大宝', ip: '保洁大叔', parties: [{ name: '大宝', role: 'brand' }, { name: '保洁大叔', role: 'character' }], products: [] },
      'REJECT', 'advertising-only'],
    ['纯内容合作', { quote: '图拉斯携手品牌星球发布《超级创造者生活方式图鉴》，免费取阅。', title: '图拉斯发布图鉴',
      brand: '图拉斯', ip: '品牌星球', products: [] }, 'REJECT', 'content-only'],
    ['仅单方发布', { quote: 'PolyphonyDigital推出全新联名手柄，采用赛车元素设计。', title: '《GT赛车》30周年联名PS5手柄开箱',
      brand: 'PolyphonyDigital', ip: 'PS5', parties: [{ name: 'PolyphonyDigital', role: 'brand' }, { name: 'PS5', role: 'organization' }],
      products: ['联名手柄'] }, 'REJECT', 'single-party'],
    ['历史旧闻', { quote: '2025年该联名限量10000台，上线即告罄。', title: '去年联名回顾', date: '2026-10-09', products: ['联名礼盒'] },
      'REJECT', 'historical-only'],
  ]
  for (const [name, spec, status, code] of cases) {
    const { items } = fixture(spec)
    assert.equal(items.length, 1, name)
    assert.deepEqual([items[0].status, items[0].code], [status, code], name + '：' + items[0].reason)
  }
})

// 合成同版正文识别结果，经过日采的准入、匹配、逐项审核和受保护计划复算，不签发人工结论。
function planScene(before, body, names, { roles = ['brand', 'ip'], type = 'collab', official = false,
  announcement = official ? 'claimed' : 'reported', date = '2026-12-23', refs = [1] } = {}) {
  const url = official ? 'https://www.scla.com.cn/Cn/Index/pageView/catid/18/id/110/ip/910.html' : URL0
  const doc = { url, title: names.join(' × '), body, sourceId: official ? 'scla' : 'socialbeta-index',
    date, checkedAt: before.readAt, public: true }
  const scene = { type, fragmentId: 's1', announcement, market: 'unknown', missing: [],
    participants: names.map((name, i) => ({ name, role: roles[i], refs })),
    issuer: official ? { name: names[0], refs } : null, events: [], products: [], conflicts: [] }
  return planBatch(before, [{ doc, scenes: [scene] }])
}

function planBatch(before, articles) {
  const batch = '2026-12-23-intake'
  const raw = { batch, items: articles.map(a => a.doc) }
  const recognition = { batch, version: 1, supplement: [], items: articles.map(({ doc, scenes }, i) => {
    const docId = 'd' + (i + 1)
    return { url: doc.url, docId, version: revision(doc), body: { status: 'recognized',
      inputHash: hash(bodyInput(doc)), results: scenes.map(s => ({ ...s, docId })) } }
  }) }
  const { pool, queue } = assemble(raw, before, null, now, { native: true, recognition })
  const covers = []
  for (const { doc, image } of articles) if (image) {
    const cover = { article: doc.url, url: image, sha256: hash(image), checkedAt: doc.checkedAt, sameEvent: true }
    pool.proposed.find(p => p.url === doc.url).cover = cover
    covers.push({ stage: 'new', url: doc.url, version: revision(doc), cover, candidates: [cover] })
  }
  const qualified = qualify(pool, before, now)
  const { admission, input } = qualified
  const scan = { batch, native: true, local: false, source: hash({ before, raw }) }
  const pin = { source: hash(scan), queue: hash(queue), result: hash(recognition) }
  const evidence = makeEvidence({ ...qualified, pool, review: { batch, items: [] } }, {}, now)
  const args = { batch, before, raw, recognition, admission, input, now, scan, pin, queue, covers,
    evidence, permissions: rights, ...makeMatch({ input, admission, before }, now) }
  const review = buildReviewPlan(args)
  const frozen = JSON.parse(JSON.stringify({ ...args, review }))
  const plan = buildChangePlan(frozen)
  return { ...frozen, plan, pool }
}

function article(id, title, parts, official = false) {
  const url = official ? 'https://www.scla.com.cn/Cn/Index/pageView/catid/18/id/110/ip/' + id + '.html'
    : 'https://socialbeta.com/campaign/' + id
  const doc = { url, title, body: parts.map(p => p.text).join(''), public: true, date: '2026-12-23',
    checkedAt: new Date(now).toISOString(), sourceId: official ? 'scla' : 'socialbeta-index' }
  const scenes = parts.map(({ brand = '灯塔茶社', ip = '雨城', theme = '冬雪奇缘', product, wave, ...p }, i) => {
    const refs = [i + 1]
    return { type: 'collab', fragmentId: 's' + refs[0], announcement: official ? 'claimed' : 'reported',
      participants: [{ name: brand, role: 'brand', refs }, { name: ip, role: 'ip', refs }],
      theme: { text: theme, refs }, wave: wave ?? null, issuer: official ? { name: brand, refs } : null,
      products: product ? [{ name: product, refs }] : [], market: 'unknown', missing: [], events: [],
      conflicts: [], ...p.scene }
  })
  return { doc, scenes }
}

test('同场先隔离开箱与纯图鉴，再选主稿；被旧指纹拦过的合格来源可独立建档', async t => {
  const db = await database(t), before = await collectionSnapshot(db, now)
  const hold = article(91001, '冬雪奇缘开箱测评', [{ text: '灯塔茶社携手雨城推出冬雪奇缘联名徽章，在上海门店发售。',
    product: '联名徽章', scene: { market: 'cn', marketEvidence: [{ scope: '上海门店', refs: [1] }] } }])
  hold.image = 'https://socialbeta.oss-cn-hangzhou.aliyuncs.com/upload/91001.jpg'
  const reject = article(91002, '冬雪奇缘图鉴', [{ text: '灯塔茶社携手雨城发布冬雪奇缘联名图鉴。' }])
  const good = article(91003, '冬雪奇缘联名预告', [{ text: '灯塔茶社与雨城官宣冬雪奇缘联名，尚未定档。' }])
  for (const docs of [[hold, reject, good], [good, reject, hold]]) {
    const { plan, review, changes, ...input } = planBatch(before, docs)
    const weakProof = input.admission.items.find(i => i.base.url === hold.doc.url)?.base ??
      input.admission.skipped.find(i => i.url === hold.doc.url).activityBase
    assert.equal(weakProof.image_url, hold.image)
    assert.deepEqual(review.summary, { total: 3, pass: 1, hold: 1, reject: 1, manual: 0 })
    assert.equal(review.items.find(i => i.url === hold.doc.url).code, 'unboxing')
    assert.equal(review.items.find(i => i.url === reject.doc.url).code, 'content-only')
    const pass = review.items.find(i => i.status === 'PASS')
    assert.deepEqual([pass.url, pass.quote], [good.doc.url, good.doc.body])
    assert.equal(pass.sources.length, 1)
    assert.equal(plan.operations.length, 1, JSON.stringify(plan.skipped))
    const [op] = plan.operations
    assert.equal(op.after.main.url, good.doc.url)
    assert.deepEqual([op.after.main.image_url, op.after.main.region], [null, 'unknown'])
    assert.deepEqual(op.basis.map(b => b.url), [good.doc.url])
    assert.deepEqual(op.after.sources.map(s => s.original_url), [good.doc.url])
    assert.deepEqual(op.pending, [])
    assert.doesNotMatch(JSON.stringify([op, changes.find(c => c.kind === 'create')]), /91001|91002|徽章|图鉴/)
    const forged = structuredClone(changes)
    forged.find(c => c.kind === 'create').filled.url = reject.doc.url
    assert.throws(() => buildChangePlan({ ...input, review, changes: forged }), /独立复算/)
  }
  assert.equal(planBatch(before, [hold, reject]).plan.operations.length, 0)
  const official = article(91004, '冬雪奇缘发布', [{ text: '灯塔茶社与雨城正式公布冬雪奇缘联名。' }], true)
  const { plan, ...input } = planBatch(before, [good, hold, official])
  const [op] = plan.operations
  assert.equal(op.after.main.url, official.doc.url)
  assert.equal(op.source.original_url, official.doc.url)
  assert.equal(input.review.items.find(i => i.status === 'PASS').quote, official.doc.body)
  assert.equal(op.sources.length, 2)
  const res = await executeProtectedWrite(db, plan, { input, permissions: rights, now })
  assert.equal((await independentReadback(db, plan, { before, receipts: res.file, now })).ok, true)
  const after = await collectionSnapshot(db, now)
  assert.deepEqual(after.relations.collab_sources.filter(s => s.collab_id === res.receipts[0].collab_id)
    .map(s => s.original_url).sort(), [good.doc.url, official.doc.url])
})

test('同一历史活动的待核报道不混进可追加来源和依据', async t => {
  const before = await collectionSnapshot(await database(t), now)
  const part = { brand: '喜茶', ip: '原神', wave: '第二波', text: '喜茶与原神官宣冬雪奇缘第二波联名。' }
  const good = article(92001, '第二波正式公布', [part])
  const weak = article(92002, '合作猜测', [{ ...part, text: '网传喜茶与原神将推出冬雪奇缘第二波联名。' }])
  const held = article(92003, '联名开箱', [part])
  for (const other of [weak, held]) {
    const { plan } = planBatch(before, [other, good])
    assert.equal(plan.operations.length, 1, JSON.stringify(plan.skipped))
    const [op] = plan.operations
    assert.deepEqual([op.kind, op.target.collab_id], ['append', 1])
    assert.deepEqual(op.basis.map(b => b.url), [good.doc.url])
    assert.deepEqual(op.sources.map(s => s.original_url), [good.doc.url])
  }
})

test('同篇开箱、官宣按各场原句判断；另一篇有同场撤回实据只暂停该场', async t => {
  const before = await collectionSnapshot(await database(t), now)
  const a = { text: '灯塔茶社携手雨城正式公布冬雪奇缘联名。' }
  const b = { ip: '星岛', theme: '盛夏光年', text: '灯塔茶社与星岛正式公布盛夏光年联名。' }
  const both = article(93001, '冬雪奇缘开箱与盛夏光年官宣', [{ ...a, text: '灯塔茶社携手雨城发布冬雪奇缘联名，本次开箱测评。' }, b])
  const mixed = planBatch(before, [both])
  assert.deepEqual(mixed.plan.operations.map(o => o.source.fragment_id), ['s2'])
  assert.deepEqual(mixed.plan.operations[0].source.evidence.quotes, [[2, b.text]])
  const release = article(93002, '冬雪奇缘与盛夏光年', [a, b])
  const text = '灯塔茶社与雨城宣布冬雪奇缘联名已取消。'
  const withdrawal = article(93003, '冬雪奇缘取消', [{ text,
    scene: { announcement: 'withdrawn', conflicts: [{ text, refs: [1] }] } }], true)
  const paused = planBatch(before, [release, withdrawal])
  assert.deepEqual(paused.plan.operations.map(o => o.source.fragment_id), ['s2'])
  assert.equal(paused.review.items.find(i => i.url === release.doc.url && i.fragmentId === 's1').status, 'HOLD')
  // 一稿标了企划和波次，另一稿只标同一波。不能因前一稿被暂停，后一稿就重新建场。
  const full = article(93006, '冬雪奇缘第一波', [{ text: '灯塔茶社和雨城官宣冬雪奇缘第一波联名。', wave: '第一波' }])
  const brief = article(93007, '第一波联名', [{ text: '灯塔茶社和雨城第一波联名正式发布。', wave: '第一波', scene: { theme: null } }])
  assert.equal(planBatch(before, [full, brief]).plan.operations[0].sources.length, 2)
  assert.equal(planBatch(before, [full, brief, withdrawal]).plan.operations.length, 0)
  const rumor = article(93004, '未经证实', [{ text: '网传灯塔茶社与雨城冬雪奇缘联名已取消。',
    scene: { type: 'rumor', announcement: 'unconfirmed' } }])
  assert.equal(planBatch(before, [release, rumor]).plan.operations.length, 2)
  const uncertain = '网传灯塔茶社与雨城冬雪奇缘联名已取消。'
  const mislabeled = article(93005, '撤回传言', [{ text: uncertain,
    scene: { announcement: 'withdrawn', conflicts: [{ text: uncertain, refs: [1] }] } }])
  assert.equal(planBatch(before, [release, mislabeled]).plan.operations.length, 2)
})

test('同主体同企划分波：第一波撤回只暂停第一波，第三波按合格一手稿分场', async t => {
  const before = await collectionSnapshot(await database(t), now)
  const part = wave => ({ brand: '喜茶', ip: '原神', wave, text: '喜茶与原神正式公布冬雪奇缘' + wave + '联名。' })
  const first = part('第一波'), third = part('第三波')
  const both = article(94001, '冬雪奇缘活动公告', [first, third])
  const official = article(94002, '第三波发布', [third], true)
  const text = '喜茶与原神宣布冬雪奇缘第一波联名已取消。'
  const withdrawn = article(94003, '取消第一波', [{ ...first, text,
    scene: { announcement: 'withdrawn', conflicts: [{ text, refs: [1] }] } }], true)
  const held = article(94004, '第三波开箱', [third])
  for (const docs of [[both, official, held, withdrawn], [withdrawn, held, official, both]]) {
    const { plan, review } = planBatch(before, docs)
    assert.equal(plan.operations.length, 1)
    const [op] = plan.operations
    assert.deepEqual([op.kind, op.after.activity.wave, op.after.activity.parent_id], ['split', '第三波', 1])
    assert.equal(op.after.main.url, official.doc.url)
    assert.deepEqual(op.basis.map(b => [b.url, b.fragmentId]), [[official.doc.url, 's1'], [both.doc.url, 's2']])
    assert.deepEqual(op.sources[1].evidence.quotes, [[2, third.text]])
    assert.equal(review.items.find(i => i.status === 'PASS').url, official.doc.url)
  }
})

test('已公布的联动、体验、授权和预告均可仅凭一篇原文建基础记录', async t => {
  const before = await collectionSnapshot(await database(t), now)
  const games = { roles: ['ip', 'ip'] }
  const license = { type: 'licensing', roles: ['ip'] }
  const cases = [
    ['王者荣耀官宣与喜羊羊与灰太狼联动，游戏内上线限定皮肤和道具。', ['王者荣耀', '喜羊羊与灰太狼'], games],
    ['火炬之光：无限携手刺客信条，首个联动赛季正式定档，新增游戏内玩法。', ['火炬之光：无限', '刺客信条'], games],
    ['月影与星屿城发布版本更新，正式推出联动限定角色。', ['月影', '星屿城'], { ...games, official: true }],
    ['Off-White 携手 JISOO 举办以游园为主题的快闪店，开放预约，游客可互动打卡。', ['Off-White', 'JISOO']],
    ['风灯邮局与云朵剧场联合举办星空主题展览，观众可入场体验投影互动。', ['风灯邮局', '云朵剧场']],
    ['三全发布与喜羊羊与灰太狼的联名预告，将推出联名汤圆，尚未定档。', ['三全', '喜羊羊与灰太狼']],
    ['灯塔茶社官方确认与雨城联名，具体内容及开售时间尚未公布。', ['灯塔茶社', '雨城']],
    ['灯塔茶社发布与雨城的联名预告，日期未官宣。', ['灯塔茶社', '雨城']],
    ['灯塔茶社正式官宣与雨城联名合作，价格及日期暂未公布。', ['灯塔茶社', '雨城'], { official: true, phase: 'upcoming' }],
    ['星岛官宣正版授权周边，发售日期待定。', ['星岛'], { ...license, official: true }],
    ['星岛正版授权周边正式发布。', ['星岛'], license],
    ['柯南正版授权周边上新。', ['柯南'], { ...license, roles: ['character'] }],
    ['小河玩具官宣白小纯为代言人，同步推出代言人专属周边。', ['小河玩具', '白小纯'], { roles: ['brand', 'character'] }],
    ['星月咖啡官宣星星为代言人，推出粉丝专属权益。', ['星月咖啡', '星星'], { roles: ['brand', 'character'] }],
  ]
  for (const [body, names, options] of cases) await t.test(body, () => {
    const { admission, review, plan, pool, evidence } = planScene(before, body, names, options)
    assert.equal(admission.items.length, 1, JSON.stringify(admission.skipped))
    assert.equal(review.items[0]?.status, 'PASS', review.items[0]?.code)
    assert.equal(review.items[0].origin, 'auto')
    assert.equal(plan.operations.length, 1, JSON.stringify(plan.skipped))
    const { main, participants, products, sources } = plan.operations[0].after
    assert.deepEqual(participants.map(p => p.name), names)
    if (options?.roles) assert.deepEqual(participants.map(p => p.role), options.roles)
    assert.deepEqual(sources[0].evidence.quotes, [[1, body]])
    assert.deepEqual(review.items[0].sources[0].refs, [1])
    assert.equal(sources.length, 1)
    if (options?.official) assert.equal(pool.proposed[0].official.name, '新创华')
    if (options?.type === 'licensing') assert.deepEqual([main.collab_type, main.brand, main.ip_name], ['licensing', null, names[0]])
    assert.deepEqual([main.region, main.start_date, main.end_date, main.phase, main.date_source, main.product, main.image_url],
      ['unknown', null, null, options?.phase ?? null, null, null, null])
    assert.deepEqual(products, [])
    assert.deepEqual(evidence.verification[0].scenes[0].events, [])
    assert.deepEqual(statusFor({ ...main, date: main.pub_date }, main.pub_date).events, [])
  })
})

test('合作意向须有后续针对本场的正式发布，不能借用无关发布动作', async t => {
  const before = await collectionSnapshot(await database(t), now)
  for (const [body, pass] of [
    ['品牌A与IPB宣布达成联名合作意向。', false],
    ['品牌A与IPB正式公布联名合作仍处于意向阶段。', false],
    ['品牌A与IPB仍在洽谈联名礼盒。品牌A今日推出常规新品。', false],
    ['品牌A与IPB洽谈联名礼盒，品牌A同时发布常规新品。', false],
    ['品牌A与IPB仅达成合作意向。品牌A宣布与星岛推出联名礼盒。', false],
    ['品牌A与IPB达成合作意向。双方计划推出联名礼盒。', false],
    ['品牌A与IPB曾洽谈联名。品牌A正式公布本次联名企划。', true],
    ['品牌A与IPB此前达成合作意向，双方今日正式发布联名预告。', true],
  ]) await t.test(body, () => {
    const refs = bodyInput({ body }).sentences.map(([n]) => n)
    for (const official of [true, false]) {
      const { admission, review, plan } = planScene(before, body, ['品牌A', 'IPB'], { official, refs })
      assert.deepEqual([admission.items.length, review.summary.pass, plan.operations.length], Array(3).fill(Number(pass)))
    }
    assert.equal(fixture({ quote: body }).items[0].status === 'PASS', pass)
  })
})

test('有发布字样或识别标签也不能把普通更新、传闻、宣传或不明授权当成联名', async t => {
  const before = await collectionSnapshot(await database(t), now)
  for (const body of [
    '品牌A与IPB联合发布普通版本更新，优化游戏内画质。', '品牌A与IPB正式上线账号联动功能，支持数据互通。',
    '品牌A与IPB联合发布版本更新，修复游戏内皮肤显示异常。', '品牌A与IPB联合发布品牌宣传海报。',
    '品牌A和IPB宣布联动，支持游戏内账号互通。', '品牌A与IPB仅有合作意向，计划发布联名预告。',
    '网传品牌A与IPB将推出联动皮肤。', '品牌A与IPB即将官宣联名。', '品牌A与IPB尚未公布具体联动内容。',
    '品牌A与IPB合作推出宣传片。', '品牌A与IPB正式发布联名短片。', '品牌A与IPB宣布赞助合作，仅在现场贴标。',
    '品牌A与IPB合作发布宣传片。', '品牌A官宣IPB成为代言人，仅拍摄广告大片。',
    '品牌A官宣IPB为品牌大使，推出限定礼盒。', '品牌A与IPB联名合作已取消。',
    '品牌A官宣IPB代言，没有专属周边或权益。', '品牌A与IPB的合作尚未确认，计划推出联名皮肤。'
  ]) {
    const names = ['品牌A', 'IPB']
    for (const official of [true, false]) {
      const { admission, plan } = planScene(before, body, names, { official })
      assert.equal(admission.items.length, 0, body)
      assert.equal(plan.operations.length, 0, body)
    }
    assert.notEqual(fixture({ quote: body }).items[0].status, 'PASS', body)
  }
  const license = { type: 'licensing', roles: ['ip'] }
  for (const [body, options] of [
    ['星岛正版授权周边正式发布。', { roles: ['ip'] }],
    ['星岛正版授权周边正式发布。', { ...license, roles: ['brand'] }],
    ['星岛正式推出普通新品。', license],
    ['星岛正式发布授权招商公告。', license],
    ['星岛推出授权周边。', { ...license, announcement: 'withdrawn' }],
    ['星岛推出授权周边。', { ...license, date: '2026-08-01' }]
  ]) assert.equal(planScene(before, body, ['星岛'], options).admission.items.length, 0, body)
})

test('人工逐场裁决可覆盖自动结论并保留来源', () => {
  const args = {
    batch: DAY + '-review', before: { items: [], relations: { entities: [] } },
    checks: { items: [{ url: URL0, fragmentId: 's1', status: 'REJECT', reason: '人工确认广告' }] },
  }
  const { items } = fixture({ quote: '品牌A携手IPB推出联名礼盒，售价99元。', products: ['联名礼盒'], ...args })
  assert.equal(items[0].status, 'REJECT')
  assert.equal(items[0].code, 'manual-reject')
  assert.equal(items[0].origin, 'manual')
  assert.equal(items[0].reason, '人工确认广告')
  // 人工绑定必须匹配原稿版本，否则拒绝复用
  const raw = { batch: DAY + '-t', items: [{ url: URL0, title: '品牌A × IPB', date: DAY, public: true, checkedAt: DAY + 'T01:00:00Z', body: '品牌A携手IPB推出联名礼盒。' }] }
  const before = { local: true, readAt: DAY + 'T01:00:00.000Z', items: [], details: [], detailsAvailable: true }
  const nowMs = Date.parse(DAY + 'T01:00:00Z')
  const version = assemble(raw, before, null, nowMs).queue[0].version
  const ok = assemble(raw, before, { batch: raw.batch, items: [{ url: URL0, fragmentId: 's1', version, status: 'REJECT' }] }, nowMs)
  assert.equal(ok.pool.items.length, 0)
  assert.match(ok.queue[0].reason, /逐项审核 REJECT/)
  assert.throws(() => assemble(raw, before, { batch: raw.batch, items: [{ url: URL0, fragmentId: 's1', version: '旧版本', status: 'REJECT' }] }, nowMs), /版本/)
})

test('同篇多场分别审核：一场不合格不影响另一场通过', () => {
  const url = 'https://www.gamersky.com/hardware/202610/2221628.shtml'
  const scenes = [
    { fragmentId: 's1', participants: [{ name: '品牌A', role: 'brand' }, { name: 'IPB', role: 'ip' }], issuer: { name: '品牌A' }, products: [{ name: '联名礼盒' }] },
    { fragmentId: 's2', participants: [{ name: '品牌A', role: 'brand' }, { name: 'IPC', role: 'ip' }], issuer: { name: '品牌A' }, products: [] },
  ]
  const input = { items: [{ url, date: DAY, title: '同篇双场', body: '', recognition: { version: 'ver1', status: 'recognized', results: scenes } }] }
  const admission = { items: [
    { sourceUrl: url, fragmentId: 's1', base: { url, brand: '品牌A', ip_name: 'IPB', pub_date: DAY }, report: { quote: '品牌A携手IPB推出联名礼盒，售价99元。', refs: [] } },
    { sourceUrl: url, fragmentId: 's2', base: { url, brand: '品牌A', ip_name: 'IPC', pub_date: DAY }, report: { quote: '品牌A携手IPC，在活动现场推出体验区。', refs: [] } },
  ] }
  const changes = [
    { key: 'k1', kind: 'split', sources: [{ url, version: 'ver1', fragmentId: 's1' }], filled: { title: '同篇双场', brand: '品牌A', ip_name: 'IPB' }, products: [{ name: '联名礼盒' }], before: {} },
    { key: 'k2', kind: 'split', sources: [{ url, version: 'ver1', fragmentId: 's2' }], filled: { title: '同篇双场', brand: '品牌A', ip_name: 'IPC' }, products: [], before: {} },
  ]
  const args = { batch: DAY + '-split', before: { items: [], relations: { entities: [] } }, checks: { items: [] }, admission, input, changes, now: T }
  const items = reviewItems(args)
  assert.deepEqual(items.map(i => [i.fragmentId, i.status, i.code]), [['s1', 'PASS', 'verified-offering'], ['s2', 'HOLD', 'experience-only']])
  assert.equal(items[0].split, true)
})

test('场次级 checks.json 按原文版本与 fragmentId 隔离，PASS 不被其他场 HOLD 阻断', () => {
  const url = 'https://www.gamersky.com/hardware/202610/2221628.shtml'
  const title = 'VITURE 携手亮相 REDLAND 2026 全新联名XR眼镜年底发售'
  const body = 'VITURE 携手《赛博朋克 2077》亮相活动现场。VITURE 与《赛博朋克：边缘行者》第二季推出全新联名 XR 眼镜。'
  const d = { url, title, date: DAY, public: true, checkedAt: DAY + 'T01:00:00Z', body, sourceId: 'gamersky' }
  const mk = (fragmentId, name, ref) => ({ docId: 'd1', type: 'collab', fragmentId,
    participants: [{ name: 'VITURE', role: 'brand', refs: [ref] }, { name, role: 'ip', refs: [ref] }],
    issuer: { name: 'VITURE', refs: [ref] }, announcement: 'claimed', market: 'unknown', missing: [], products: [], events: [], conflicts: [], theme: null, wave: null })
  const scenes = [mk('s1', '赛博朋克 2077', 1), mk('s2', '赛博朋克：边缘行者第二季', 2)]
  const recognition = { batch: DAY + '-s', version: 1, supplement: [], items: [{ url, docId: 'd1', version: revision(d), origin: 'live',
    body: { status: 'recognized', inputHash: hash(bodyInput(d)), results: scenes } }] }
  const before = { local: true, readAt: DAY + 'T01:00:00.000Z', items: [], details: [], detailsAvailable: true }
  const nowMs = Date.parse(DAY + 'T01:00:00Z')
  const batch = DAY + '-s'
  const base = assemble({ batch, items: [d] }, before, null, nowMs, { native: true, recognition })
  assert.equal(base.pool.items.length, 2)
  const version = base.queue[0].version
  const holdPass = assemble({ batch, items: [d] }, before, { batch, items: [
    { url, fragmentId: 's1', status: 'HOLD', version, reason: '人工待核s1' }, { url, fragmentId: 's2', status: 'PASS', version, reason: '人工通过s2' }] }, nowMs, { native: true, recognition })
  assert.deepEqual(holdPass.pool.items.map(x => [x.fragmentId, x.conflict]), [['s1', true], ['s2', false]])
  const rejectPass = assemble({ batch, items: [d] }, before, { batch, items: [
    { url, fragmentId: 's1', status: 'REJECT', version, reason: '人工排除s1' }, { url, fragmentId: 's2', status: 'PASS', version, reason: '人工通过s2' }] }, nowMs, { native: true, recognition })
  assert.deepEqual(rejectPass.pool.items.map(x => x.fragmentId), ['s2'])
  assert.match(rejectPass.queue.find(x => x.fragmentId === 's1').reason, /逐项审核 REJECT/)
  assert.match(rejectPass.queue.find(x => x.fragmentId === 's1').reason, /人工排除s1/)
  assert.throws(() => assemble({ batch, items: [d] }, before, { batch, items: [{ url, fragmentId: 's1', status: 'HOLD', version: 'bad', reason: 'x' }] }, nowMs, { native: true, recognition }), /版本/)
  assert.throws(() => assemble({ batch, items: [d] }, before, { batch, items: [
    { url, fragmentId: 's1', status: 'HOLD', version }, { url, fragmentId: 's1', status: 'PASS', version }] }, nowMs, { native: true, recognition }), /重复/)
  assert.throws(() => assemble({ batch, items: [d] }, before, { batch, items: [{ url, fragmentId: 'bad', status: 'HOLD', version }] }, nowMs, { native: true, recognition }), /场次格式/)
})

test('审核清单摘要、批次与材料绑定可独立复核，篡改即拒绝', () => {
  const { args } = fixture({ quote: '品牌A携手IPB推出联名礼盒，售价99元。', products: ['联名礼盒'] })
  const plan = buildReviewPlan(args)
  assert.equal(plan.kind, REVIEW_KIND)
  assert.deepEqual(Object.keys(reviewBindings(args)).sort(), ['before', 'changes', 'checks', 'evidence', 'matches', 'raw', 'recognition'])
  checkReviewPlan(plan)
  assert.equal(assertReviewPlan(plan, args), plan)
  const tampered = structuredClone(plan); tampered.items[0].status = 'REJECT'
  assert.throws(() => checkReviewPlan(tampered), /摘要不符/)
  assert.throws(() => assertReviewPlan(plan, { ...args, raw: { changed: true } }), /冻结材料不符/)
  assert.throws(() => assertReviewPlan(plan, { ...args, changes: [] }), /冻结材料不符/)
  const otherBatch = { ...plan, batch: 'other' }
  delete otherBatch.digest
  otherBatch.digest = hash(otherBatch)
  assert.throws(() => assertReviewPlan(otherBatch, args), /批次不符/)
})

test('正式计划逐项只接纳 PASS：HOLD/REJECT/缺审核项单独隔离，其他合格项照常成计划', async t => {
  const { get } = await rehearsal(t)
  const base = { ...material(get), permissions: rights, now }
  const review = get('review-plan')
  assert.equal(review.summary.pass, 2)
  const full = buildChangePlan({ ...base, review })
  assert.equal(full.operations.length, 2)
  const target = review.items.find(i => i.scope === 'change')
  const tamperedItems = structuredClone(review.items)
  Object.assign(tamperedItems.find(i => i.key === target.key), { status: 'HOLD', code: 'manual-hold', reason: '测试挂起' })
  const heldReview = reseal(review, tamperedItems)
  const held = buildChangePlan({ ...base, review: heldReview })
  assert.equal(held.operations.length, 1)
  assert.ok(held.skipped.some(s => s.key === target.key && /逐项审核 HOLD：测试挂起/.test(s.reason) && s.review?.status === 'HOLD'))
  assert.deepEqual(held.operations.map(o => o.operation_id), full.operations.filter(o => o.basis.every(b => b.url !== target.url || b.fragmentId !== target.fragmentId)).map(o => o.operation_id))
  assert.equal(held.status, 'ready')
  // 删除审核项：缺审核依据不猜测放行
  const missing = buildChangePlan({ ...base, review: reseal(review, review.items.filter(i => i.key !== target.key)) })
  assert.ok(missing.skipped.some(s => s.key === target.key && /缺逐项审核结果/.test(s.reason)))
  assert.equal(missing.operations.length, 1)
  // 摘要篡改拒绝
  const bad = structuredClone(review); bad.items[0].status = 'REJECT'
  assert.throws(() => buildChangePlan({ ...base, review: bad }), /摘要不符/)
  // 审核清单与冻结材料不符拒绝（空 checks 不改变复算结果，只改变绑定材料）
  assert.throws(() => buildChangePlan({ ...base, checks: { batch: get('raw').batch, items: [] }, review }), /冻结材料不符/)
})

test('混合批隔离写入：仅 PASS 落库，存疑不写，重跑幂等，事务失败完整回滚', async t => {
  const { db, before, get } = await rehearsal(t)
  const base = { ...material(get), permissions: rights, now }
  const review = get('review-plan')
  const target = review.items.find(i => i.scope === 'change')
  const items = structuredClone(review.items)
  Object.assign(items.find(i => i.key === target.key), { status: 'REJECT', code: 'manual-reject', reason: '测试排除' })
  const mixedReview = reseal(review, items)
  const plan = buildChangePlan({ ...base, approvals: [], review: mixedReview })
  assert.equal(plan.executable, true)
  assert.equal(plan.operations.length, 1)
  const input = { ...base, review: mixedReview }
  const write = extra => executeProtectedWrite(db, plan, { input, permissions: rights, approvals: [], now, ...extra })
  const res = await write({})
  assert.equal(res.status, 'completed')
  assert.equal(res.receipts.length, 1)
  const after = await collectionSnapshot(db, now)
  assert.equal(after.items.length, before.items.length + 1)
  const rb = await independentReadback(db, plan, { before, receipts: res.file, now })
  assert.equal(rb.ok, true)
  assert.equal(rb.check.confirmed, 1)
  assert.equal(rb.check.rows[0].collab_id, res.receipts[0].collab_id)
  // 排除项没有以任何形式进入主表
  const added = after.items.find(x => !before.items.some(b => b.id === x.id))
  assert.notEqual(added.url, target.url)
  // 重跑幂等
  const again = await write({})
  assert.equal(again.status, 'unchanged')
  assert.ok(again.receipts.every(r => r.status === 'unchanged'))
  assert.equal((await collectionSnapshot(db, now)).items.length, after.items.length)

  // 独立库：真实关系约束失败导致全部回滚，随后可正常重试
  const second = await rehearsal(t)
  const review2 = second.get('review-plan')
  const target2 = review2.items.find(i => i.scope === 'change')
  const items2 = structuredClone(review2.items)
  Object.assign(items2.find(i => i.key === target2.key), { status: 'REJECT', code: 'manual-reject', reason: '测试排除' })
  const mixed2 = reseal(review2, items2)
  const plan2 = buildChangePlan({ ...material(second.get), permissions: rights, approvals: [], now, review: mixed2 })
  const input2 = { ...material(second.get), permissions: rights, now, review: mixed2 }
  await assert.rejects(executeProtectedWrite(second.db, plan2, { input: input2, permissions: rights, approvals: [], now, failAt: 'relations' }), /doc_id/)
  const rolled = await collectionSnapshot(second.db, now)
  assert.equal(rolled.items.length, second.before.items.length)
  assert.equal(rolled.relations.collection_operations.length, second.before.relations.collection_operations.length)
  const retry = await executeProtectedWrite(second.db, plan2, { input: input2, permissions: rights, approvals: [], now })
  assert.equal(retry.status, 'completed')
  assert.equal((await collectionSnapshot(second.db, now)).items.length, second.before.items.length + 1)
})
