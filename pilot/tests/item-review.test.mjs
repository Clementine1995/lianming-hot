import test from 'node:test'
import assert from 'node:assert/strict'
import { buildReviewPlan, checkReviewPlan, assertReviewPlan, reviewItems, reviewBindings, REVIEW_KIND } from '../item-review.mjs'
import { buildChangePlan } from '../activity-plan.mjs'
import { assemble } from '../discover.mjs'
import { executeProtectedWrite, independentReadback } from '../activity-write.mjs'
import { collectionSnapshot } from '../collection-migration.mjs'
import { hash, revision } from '../store.mjs'
import { bodyInput } from '../recognition-protocol.mjs'
import { now, rehearsal, material, rights } from '../activity-fixture.mjs'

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
    ['别名重复', { quote: 'PHANTACI 携手 CONVERSE 推出联名鞋款，售价 999 元。', brand: 'PHANTACI', ip: 'CONVERSE',
      parties: [{ name: 'PHANTACI', role: 'brand' }, { name: 'CONVERSE', role: 'brand' }], products: ['联名鞋款'],
      before: { items: [{ brand: 'PHANTACi', ip_name: null }], relations: { entities: [] } } }, 'HOLD', 'alias-variant'],
    ['销售成绩回顾', { quote: '万灵竞记与TheShy联名鼠标销量突破两千万，粉丝购买力惊人。', title: 'TheShy联名鼠标狂卖2000万',
      brand: '万灵竞记', ip: 'TheShy', products: ['联名鼠标'] }, 'HOLD', 'sales-report'],
    ['大促汇总稿', { quote: '影驰携手漫步者花再推出联名音箱，双十一速览限时抢购。', title: '影驰双十一速览：联名音箱开售',
      brand: '影驰', ip: '漫步者花再', products: ['联名音箱'] }, 'HOLD', 'promo-roundup'],
    ['展览附随商品', { quote: 'Burberry与东华大学师生合作，推出大型沉浸式展览，重新设计联名风衣。', title: 'Burberry 170周年典藏展',
      brand: 'Burberry', ip: '东华大学师生', products: ['联名风衣'] }, 'HOLD', 'exhibition-ancillary'],
    ['线下体验无商品', { quote: 'VITURE与赛博朋克 2077亮相REDLAND 2026，在活动现场推出体验区。', title: 'VITURE亮相REDLAND',
      brand: 'VITURE', ip: '赛博朋克 2077', products: [] }, 'HOLD', 'experience-only'],
    ['仅游戏内虚拟内容', { quote: '征途携手敦煌艺术馆，将敦煌之美融入游戏世界，推出联动BOSS、神话外观与主题玩法。',
      title: '征途21周年庆联动开启', brand: '征途', ip: '敦煌艺术馆', products: [] }, 'REJECT', 'virtual-only'],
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
