// 存量匹配与去重专项回归：关系残缺、单方重合、别名、多来源同场、多方、漏场、波次与市场、存量错record。
// 全部离线：合成 v2 快照 + planActivities，另有 PGlite 隔离库跑完整链路与幂等重跑。
import test from 'node:test'
import assert from 'node:assert/strict'
import { hash } from '../store.mjs'
import { buildCandidateIndex, matchActivity, planActivities } from '../match-activity.mjs'
import { database, now, rights } from '../activity-fixture.mjs'
import { collectionSnapshot } from '../collection-migration.mjs'
import { assemble } from '../discover.mjs'
import { qualify, makeMatch, makeEvidence } from '../pipeline.mjs'
import { buildReviewPlan } from '../item-review.mjs'
import { buildChangePlan } from '../activity-plan.mjs'
import { executeProtectedWrite, independentReadback } from '../activity-write.mjs'
import { revision, urlKey } from '../store.mjs'
import { bodyInput, bindResult } from '../recognition-protocol.mjs'

const DAY = '2026-12-23'
const CHECKED = new Date(now).toISOString()

// ───────────────────────────── 一、匹配层合成存量 ─────────────────────────────

// relations 为 false 的场次不落参与方关系，用于复现存量关系残缺。
function stock(rows) {
  const entities = [], items = [], activities = [], participants = [], products = [], collab_sources = [], sources = []
  const ent = (name, kind) => {
    const id = hash([kind, name, ''])
    if (!entities.some(e => e.entity_id === id)) entities.push({ entity_id: id, canonical_name: name, kind, scope: '' })
    return id
  }
  for (const r of rows) {
    items.push({ id: r.id, url: r.url, title: r.title ?? '存量标题' + r.id, brand: r.brand ?? null,
      ip_name: r.ip_name ?? null, region: r.region ?? 'cn', pub_date: r.pub_date ?? '2026-12-01',
      start_date: null, end_date: null, also_urls: null, collab_type: r.type ?? 'collab', fingerprint: null })
    activities.push({ collab_id: r.id, activity_key: 'v2:act' + r.id, parent_id: null, theme: r.theme ?? null,
      wave: r.wave ?? null, market: r.market ?? r.region ?? 'cn', revision: 1 })
    for (const [i, p] of (r.parties ?? []).entries())
      participants.push({ collab_id: r.id, entity_id: ent(p.name, p.role), role: p.role,
        original_name: p.name, position: i + 1 })
    for (const name of r.products ?? []) products.push({ collab_id: r.id, source_id: 's' + r.id, fragment_id: 's1',
      product_key: hash([name, r.id]), scope: 'cn', price_type: null, product: { name } })
    if (r.source) {
      const version = r.source.version ?? 'v1'
      sources.push({ source_id: 'src' + r.id, normalized_url: urlKey(r.source.url, true), version })
      collab_sources.push({ collab_id: r.id, source_id: 'src' + r.id, fragment_id: r.source.fragmentId ?? 's1',
        doc_id: 'd' + r.id, original_url: r.source.url,
        evidence: r.source.quotes ? { quotes: r.source.quotes } : null })
    }
  }
  return { schemaVersion: 2, access: 'management', readAt: CHECKED, detailsAvailable: true, items, details: [],
    relations: { entities, entity_aliases: [], collection_activities: activities, collab_participants: participants,
      sources, collab_sources, collab_products: products, collection_operations: [], collection_candidates: [] } }
}

// 一条已确认合作的报道场次。parties 为 [名称, 角色]，缺省按品牌、IP 顺序。
function report({ url, parties, theme = null, wave = null, market = 'cn', products = [], version = 'v1',
  fragmentId = 's1', date = DAY }) {
  const list = parties.map(p => Array.isArray(p) ? { name: p[0], role: p[1] } : { name: p, role: 'brand' })
  return { url, date, docId: 'doc-' + url, version, fragmentId, admitted: true,
    base: { title: '报道标题', brand: list.find(p => p.role === 'brand')?.name ?? null,
      ip_name: list.find(p => p.role === 'ip')?.name ?? null, region: market },
    scene: { type: 'collab', participants: list.map(p => ({ ...p, refs: [1] })), announcement: 'claimed',
      issuer: { name: list[0].name, refs: [1] }, theme: theme ? { text: theme, refs: [1] } : null, wave, market,
      marketEvidence: [{ scope: '上海门店', refs: [1] }],
      products: products.map(p => typeof p === 'string' ? { name: p, refs: [1] } : { ...p, refs: [1] }),
      events: [], conflicts: [] } }
}
const verdicts = r => Object.fromEntries(r.matches.map(m => [m.doc.url.split('/').pop(), m]))

// ── 场景 1：存量参与方关系不完整 ──

test('存量关系缺失或仅一方时回查主表与标题还原主体，沿用旧 ID 不盲建新记录', () => {
  const noRelation = stock([{ id: 519, url: 'https://a.example/519', brand: '云茶', ip_name: '星屿城', theme: '冬雪系列' }])
  const oneRelation = stock([{ id: 519, url: 'https://a.example/519', brand: '云茶', ip_name: '星屿城', theme: '冬雪系列',
    parties: [{ name: '云茶', role: 'brand' }] }])
  const unit = () => report({ url: 'https://a.example/new', parties: ['云茶', ['星屿城', 'ip']], theme: '冬雪系列' })
  for (const [label, snap] of [['无关系', noRelation], ['仅一方关系', oneRelation]]) {
    const r = planActivities([unit()], snap, { batch: label })
    assert.equal(r.matches[0].decision, 'same', label + '：还原主体后应判同场')
    assert.equal(r.matches[0].target, 519, label)
    assert.deepEqual(r.changes.map(c => [c.kind, c.target]), [['append', 519]], label + '：只补来源，不新建')
  }

  // 主表也缺主体时，用存量自己的标题和已核原句还原，仍不改写历史 ID。
  const titleOnly = stock([{ id: 519, url: 'https://a.example/519', title: '云茶 × 星屿城 冬雪系列官宣',
    brand: '云茶', ip_name: null, theme: '冬雪系列', parties: [{ name: '云茶', role: 'brand' }] }])
  const byTitle = planActivities([unit()], titleOnly, { batch: 'title' })
  assert.equal(byTitle.matches[0].decision, 'same')
  assert.equal(byTitle.matches[0].target, 519)
  assert.deepEqual(byTitle.changes.map(c => [c.kind, c.target]), [['append', 519]])

  const byQuote = stock([{ id: 519, url: 'https://a.example/519', title: '上新汇总', brand: '云茶', ip_name: null,
    theme: '冬雪系列', parties: [], source: { url: 'https://a.example/519', quotes: [[1, '云茶携手星屿城推出冬雪系列。']] } }])
  assert.equal(planActivities([unit()], byQuote, { batch: 'quote' }).matches[0].target, 519, '已核原句也能还原主体')

  // 主体无法还原、存量自身也对不上企划时不强行合并，也不当作待核无限挂起：
  // 独立建档，但候选与排除理由逐条留在 matches 里可回查。
  const unknown = stock([{ id: 519, url: 'https://a.example/519', title: '上新汇总', brand: '云茶', ip_name: null,
    parties: [{ name: '云茶', role: 'brand' }] }])
  const held = planActivities([unit()], unknown, { batch: 'unknown' })
  assert.equal(held.matches[0].decision, 'new')
  assert.deepEqual(held.matches[0].candidates.map(c => [c.collab_id, c.verdict, c.attach]), [[519, 'distinct', false]])

  // 存量自身还能对上企划、但少一方主体时保留待核，不无依据重复新建。
  const partial = stock([{ id: 519, url: 'https://a.example/519', title: '云茶 冬夜系列上新', brand: '云茶',
    ip_name: null, parties: [{ name: '云茶', role: 'brand' }] }])
  const pending = planActivities([report({ url: 'https://a.example/new', parties: ['云茶', ['星屿城', 'ip']], theme: '冬夜系列' })],
    partial, { batch: 'pending' })
  assert.equal(pending.matches[0].decision, 'ambiguous')
  assert.deepEqual(pending.changes.map(c => c.kind), ['hold'])
})

// ── 场景 2：只重合一个主体 ──

test('只重合一方不挂靠为已有活动的子场，独立建档并逐个说明候选', () => {
  const snap = stock([{ id: 519, url: 'https://a.example/519', brand: '云茶', ip_name: '旧岛乐团', theme: '旧企划',
    parties: [{ name: '云茶', role: 'brand' }, { name: '旧岛乐团', role: 'ip' }] }])
  const r = planActivities([report({ url: 'https://a.example/new', parties: ['云茶', ['新星乐团', 'ip']], theme: '新春企划' })],
    snap, { batch: 'one-side' })
  assert.equal(r.matches[0].decision, 'new', '仅重合品牌时是新活动')
  assert.equal(r.matches[0].target, null)
  assert.equal(r.changes[0].kind, 'create')
  assert.equal(r.changes[0].parent, null, '不得把无关存量记成父活动')
  assert.deepEqual(r.matches[0].candidates.map(c => [c.collab_id, c.verdict, c.attach]), [[519, 'distinct', false]])

  // 弱候选只帮召回，不遮挡真正同场的记录。
  const two = stock([
    { id: 100, url: 'https://a.example/100', brand: '云茶', ip_name: '旧岛乐团', theme: '旧企划' },
    { id: 200, url: 'https://a.example/200', brand: '云茶', ip_name: '新星乐团', theme: '新春企划' },
  ])
  const picked = planActivities([report({ url: 'https://a.example/new', parties: ['云茶', ['新星乐团', 'ip']], theme: '新春企划' })],
    two, { batch: 'masked' })
  assert.equal(picked.matches[0].decision, 'same')
  assert.equal(picked.matches[0].target, 200, '排除仅同品牌的候选后命中真候选')
  assert.deepEqual(picked.matches[0].candidates.map(c => [c.collab_id, c.verdict]).sort(), [[100, 'distinct'], [200, 'same']])
})

// ── 场景 3：实体别名与名称差异 ──

test('别名差异归一主体后仍独立判断企划、波次和市场', () => {
  const snap = stock([{ id: 300, url: 'https://a.example/300', brand: '云茶', ip_name: '喜羊羊与灰太狼', theme: '汤圆系列' }])
  const same = planActivities([report({ url: 'https://a.example/new', parties: ['云茶', ['喜羊羊和灰太狼', 'ip']], theme: '汤圆系列' })],
    snap, { batch: 'alias-same' })
  assert.deepEqual(same.changes.map(c => [c.kind, c.target]), [['append', 300]], '同一企划归回原场')

  const other = planActivities([report({ url: 'https://a.example/new2', parties: ['云茶', ['喜羊羊和灰太狼', 'ip']], theme: '奶茶鞋款' })],
    snap, { batch: 'alias-new' })
  assert.notEqual(other.matches[0].decision, 'same', '主体一致但企划不同，不整场判重')
  assert.notEqual(other.changes[0].kind, 'append')

  const wave = stock([{ id: 300, url: 'https://a.example/300', brand: 'POP MART', ip_name: '星屿城', theme: '潮玩系列', wave: '第一波' }])
  const second = planActivities([report({ url: 'https://a.example/new', parties: ['POPMART', ['星屿城', 'ip']], theme: '潮玩系列', wave: '第二波' })],
    wave, { batch: 'alias-wave' })
  assert.equal(second.matches[0].decision, 'distinct')
  assert.equal(second.changes[0].parent, 300, '同一组合的下一波仍按分场挂靠')
})

// ── 场景 4/5：同场多来源与多方参与 ──

test('同场多篇报道归到同一存量并保留多个来源，三方活动不因少报一方而拆场', () => {
  const snap = stock([
    { id: 68, url: 'https://a.example/68', brand: '丙茶饮', ip_name: 'EVA', theme: 'EVA 联名' },
    { id: 259, url: 'https://a.example/259', brand: '甲快餐', ip_name: 'EVA', theme: 'EVA 联名', products: ['变形玩具'] },
  ])
  const mk = url => report({ url, parties: ['甲快餐', ['EVA', 'ip']], theme: 'EVA 联名', products: ['变形玩具'] })
  const r = planActivities([mk('https://a.example/m1'), mk('https://a.example/m2')], snap, { batch: 'multi-source' })
  assert.deepEqual(r.matches.map(m => [m.decision, m.target]), [['same', 259], ['same', 259]])
  assert.equal(r.changes.length, 1, '同场只生成一份变更')
  assert.equal(r.changes[0].sources.length, 2, '两个来源都保留')

  const three = stock([{ id: 9, url: 'https://a.example/9', brand: '甲商店', ip_name: '乙茶饮', theme: '打卡活动',
    parties: [{ name: '甲商店', role: 'brand' }, { name: '乙茶饮', role: 'ip' }, { name: '丙小铺', role: 'organization' }] }])
  const twoOfThree = planActivities([report({ url: 'https://a.example/new', parties: ['甲商店', ['乙茶饮', 'ip']], theme: '打卡活动' })],
    three, { batch: 'three-party' })
  assert.deepEqual(twoOfThree.changes.map(c => [c.kind, c.target]), [['append', 9]], '沿用三方活动 ID 补来源')

  // 只重合一方时不得归场，也不得建成子场。
  const single = planActivities([report({ url: 'https://a.example/new', parties: [['乙茶饮', 'ip']], theme: '打卡活动' })],
    three, { batch: 'single-party' })
  assert.equal(single.matches[0].decision, 'ambiguous', '仅一方重合只作候选')
  assert.equal(single.changes[0].kind, 'hold')
})

// ── 场景 6：存量文章漏场 ──

test('同一存量文章的新场次独立建档，旧场次沿用原 ID 且不重复新增', () => {
  const url = 'https://socialbeta.com/campaign/95100'
  const snap = stock([{ id: 513, url, brand: '甲服饰', ip_name: '鬼泣', theme: '鬼泣服装',
    source: { url, version: 'v2', fragmentId: 's1' } }])
  const old = report({ url, version: 'v2', fragmentId: 's1', parties: ['甲服饰', ['鬼泣', 'ip']], theme: '鬼泣服装' })
  const fresh = report({ url, version: 'v2', fragmentId: 's3', parties: ['甲服饰', ['乐队乐团', 'ip']], theme: '乐队服装' })
  const r = planActivities([old, fresh], snap, { batch: 'missed-scene' })
  assert.deepEqual(r.matches.map(m => [m.doc.fragmentId, m.decision, m.target]),
    [['s1', 'unchanged', 513], ['s3', 'new', null]], '旧场零增量，新场独立建档')
  assert.equal(r.changes.length, 1)
  assert.deepEqual([r.changes[0].kind, r.changes[0].parent], ['create', null], '新场不挂靠到无关存量')

  // 同一片段被两篇报道覆盖时仍只建一次。
  const twice = planActivities([old, fresh, report({ url: 'https://a.example/other', parties: ['甲服饰', ['乐队乐团', 'ip']], theme: '乐队服装' })],
    snap, { batch: 'missed-twice' })
  const created = twice.changes.filter(c => c.kind === 'create')
  assert.equal(created.length, 1, '同一新场只建一次')
  assert.equal(created[0].sources.length, 2, '保留两个来源')
})

// ── 场景 7：不同波次与市场 ──

test('同企划多个波次分别归回原场，境外不同适用地区独立建档', () => {
  const snap = stock([
    { id: 176, url: 'https://a.example/176', brand: '甲生煎', ip_name: 'EVA', theme: '使徒煎灭计划', wave: '第一波' },
    { id: 449, url: 'https://a.example/449', brand: '甲生煎', ip_name: 'EVA', theme: '使徒煎灭计划', wave: '第二波' },
  ])
  const mk = (url, wave) => report({ url, parties: ['甲生煎', ['EVA', 'ip']], theme: '使徒煎灭计划', wave })
  for (const rows of [[mk('https://a.example/w1', '第一波'), mk('https://a.example/w2', '第二波')],
    [mk('https://a.example/w2', '第二波'), mk('https://a.example/w1', '第一波')]]) {
    const r = planActivities(rows, snap, { batch: 'waves' })
    assert.deepEqual(r.matches.map(m => [m.doc.url.slice(-2), m.decision, m.target]).sort(),
      [['w1', 'same', 176], ['w2', 'same', 449]])
    assert.equal(r.changes.length, 2)
  }

  // 一份全球统一公告不按国家拆行；有独立发售安排的国行与海外仍分场。
  const global = report({ url: 'https://a.example/g', parties: ['主机平台', ['画师IP', 'ip']], theme: '限定手柄',
    market: 'overseas' })
  global.scene.marketEvidence = [{ scope: '日本、美国、欧洲同步发售', refs: [1] }]
  const r2 = planActivities([global, structuredClone(global)], stock([]), { batch: 'global' })
  assert.equal(r2.changes.length, 1, '全球统一公告只建一场，重复报道不拆国家')

  const cn = stock([{ id: 613, url: 'https://a.example/613', brand: '主机平台', ip_name: '画师IP', theme: '限定手柄',
    market: 'cn', parties: [{ name: '主机平台', role: 'brand' }, { name: '画师IP', role: 'ip' }] }])
  const overseas = report({ url: 'https://a.example/g2', parties: ['主机平台', ['画师IP', 'ip']], theme: '限定手柄',
    market: 'overseas' })
  overseas.scene.marketEvidence = [{ scope: '美欧日独立发售', refs: [1] }]
  const r3 = planActivities([overseas], cn, { batch: 'market' })
  assert.deepEqual([r3.matches[0].decision, r3.changes[0].kind, r3.changes[0].parent], ['distinct', 'split', 613],
    '国行与海外按实际发售分场')
})

// ── 场景 8：存量错误记录不新增第三条 ──

test('存量主体拆错的疑似重复记录不再新增第三条，也不自动删除或合并历史 ID', () => {
  const snap = stock([
    { id: 281, url: 'https://a.example/281', title: '影刃云茶 详情', brand: '影刃云茶', ip_name: '详情', theme: '江湖宴' },
    { id: 298, url: 'https://a.example/298', brand: '云茶', ip_name: '影刃零', theme: '江湖宴' },
  ])
  const r = planActivities([report({ url: 'https://a.example/new', parties: ['云茶', ['影刃零', 'ip']], theme: '江湖宴' })],
    snap, { batch: 'legacy-error' })
  assert.deepEqual(r.matches.map(m => [m.decision, m.target]), [['same', 298]])
  assert.equal(r.changes.some(c => c.kind === 'create'), false, '不再新增第三条重复记录')
  const index = buildCandidateIndex(snap)
  assert.ok(index.activities.has(281) && index.activities.has(298), '两条历史记录都保留在库中')
})

// ── 场景 9：单个候选异常不阻断其他活动 ──

test('单个候选的结论异常不影响无关活动照常建档', () => {
  const snap = stock([{ id: 700, url: 'https://a.example/700', brand: '云茶', ip_name: '旧岛乐团', theme: '旧企划' }])
  const weak = report({ url: 'https://a.example/weak', parties: ['云茶', ['旧岛乐团', 'ip']] })
  const unrelated = report({ url: 'https://a.example/free', parties: ['独立品牌', ['陌生IP', 'ip']], theme: '新企划' })
  const r = planActivities([weak, unrelated], snap, { batch: 'isolated' })
  assert.equal(verdicts(r).weak.decision, 'ambiguous', '缺企划依据的同组合只待比')
  assert.equal(verdicts(r).free.decision, 'new', '无关活动不受影响')
  assert.ok(r.changes.some(c => c.kind === 'create' && c.filled.brand === '独立品牌'))
})

// ── 场景 10：同批多篇同一新波次只分一场（第一波已在库） ──

const waveStock = [{ id: 176, url: 'https://a.example/176', brand: '云帆咖啡', ip_name: '夜航星船',
  theme: '冬夜系列', wave: '第一波' }]
const waveUnit = (url, { theme = '冬夜系列', wave, products = [], text = '正文' } = {}) =>
  ({ ...report({ url, parties: ['云帆咖啡', ['夜航星船', 'ip']], theme, wave, products, text }), text })

test('已有第一波时同批多篇第二波只分一场，主题或商品完整度差异不产生重复活动', () => {
  const briefA = () => waveUnit('https://a.example/A', { theme: '冬夜系列', wave: '第二波', text: '云帆咖啡与夜航星船推出冬夜系列第二波联名礼盒。' })
  const briefB = () => waveUnit('https://a.example/B', { theme: null, wave: '第二波', text: '云帆咖啡与夜航星船的第二波已公布。' })
  const run = units => planActivities(units, stock(waveStock), { batch: 'same-wave' })
  const forward = run([briefA(), briefB()])
  assert.equal(forward.matches.every(m => m.decision === 'distinct'), true)
  assert.equal(forward.changes.length, 1, JSON.stringify(forward.changes.map(c => [c.kind, c.key])))
  assert.deepEqual([forward.changes[0].kind, forward.changes[0].parent], ['split', 176])
  assert.deepEqual(forward.changes[0].sources.map(s => s.url.split('/').pop()).sort(), ['A', 'B'], '两篇都保留为来源')
  assert.equal(forward.changes[0].filled.theme, '冬夜系列', '企划取自证据更全的一篇，不删除主题')
  assert.equal(forward.changes[0].filled.wave, '第二波')

  // 交换顺序结果一致。
  const reverse = run([briefB(), briefA()])
  assert.deepEqual(JSON.stringify(reverse.changes), JSON.stringify(forward.changes), '换序后完整差异一致')
  assert.equal(reverse.changes[0].sources[0].url, forward.changes[0].sources[0].url, '主稿来源顺序稳定')

  // 相同波次、商品描述完整度不同仍是一场。
  const productPair = run([
    waveUnit('https://a.example/P', { wave: '第二波', products: ['联名礼盒', '徽章'] }),
    waveUnit('https://a.example/Q', { wave: '第二波', products: ['联名礼盒'] }),
  ])
  assert.equal(productPair.changes.length, 1)
  assert.deepEqual(productPair.changes[0].sources.map(s => s.url.split('/').pop()).sort(), ['P', 'Q'])
  assert.deepEqual(productPair.changes[0].products.map(p => p.name), ['徽章', '联名礼盒'], '商品合并不丢项')

  // 三篇以上同场报道仍只分一场。
  const many = run([briefA(), briefB(), waveUnit('https://a.example/C', { wave: '第二波', theme: '冬夜系列' })])
  assert.equal(many.changes.length, 1)
  assert.equal(many.changes[0].sources.length, 3)

  // 同一组合、相同波次但企划明确不同 → 各自成场，不得靠删字段合并。
  const rival = run([
    waveUnit('https://a.example/A', { theme: '冬夜系列', wave: '第二波' }),
    waveUnit('https://a.example/B', { theme: '夏日系列', wave: '第二波' }),
  ])
  assert.equal(rival.changes.length, 2, '不同企划仍分两场')
  assert.deepEqual(rival.changes.map(c => c.filled.theme).sort(), ['冬夜系列', '夏日系列'])

  // 第一波、第二波、第三波同批：已入库的归回原 ID，未入库的分场。
  const three = planActivities([
    waveUnit('https://a.example/W1', { wave: '第一波' }),
    waveUnit('https://a.example/W2', { theme: null, wave: '第二波' }),
    waveUnit('https://a.example/W3', { wave: '第二波' }),
    waveUnit('https://a.example/W4', { wave: '第三波' }),
    waveUnit('https://a.example/W5', { theme: null, wave: '第三波' }),
  ], stock(waveStock), { batch: 'three-waves' })
  assert.deepEqual(three.matches.filter(m => m.decision === 'same').map(m => [m.doc.url.split('/').pop(), m.target]),
    [['W1', 176]], '只有第一波归回原场')
  const splitChanges = three.changes.filter(c => c.kind === 'split')
  assert.equal(splitChanges.length, 2, '第二波与第三波各建一场')
  assert.deepEqual(splitChanges.map(c => c.filled.wave).sort(), ['第三波', '第二波'])
  assert.equal(splitChanges.every(c => c.parent === 176), true, '新波次都挂靠到同一第一波')
})

// ── 场景 11：同文仅短链变化的重复报道 ──

test('同一天同主体的转载只建一场并保留出处，正文有实质差异时不并场', () => {
  const body = '晨光面包携手深夜电台推出联名面包礼盒。'
  const mk = (url, suffix) => ({ ...report({ url, parties: ['晨光面包', ['深夜电台', 'ip']] }),
    text: body + '详情 ' + suffix })
  const r = planActivities([mk('https://a.example/p1', 'https://t.cn/A1'), mk('https://a.example/p2', 'https://t.cn/A2')],
    stock([]), { batch: 'shortlink' })
  assert.equal(r.changes.length, 1, JSON.stringify(r.changes.map(c => [c.kind, c.holdReason])))
  assert.equal(r.changes[0].kind, 'create')
  assert.deepEqual(r.changes[0].sources.map(s => s.url.split('/').pop()).sort(), ['p1', 'p2'])
  assert.ok(r.changes[0].basis.some(b => b.hit.includes('同场重复报道（正文一致，仅链接差异）')),
    '重复报道关系记入依据，不当作独立官宣')
  assert.equal(r.changes[0].basis.every(b => b.decision === 'new'), true)

  // 换序一致。
  const rev = planActivities([mk('https://a.example/p2', 'https://t.cn/A2'), mk('https://a.example/p1', 'https://t.cn/A1')],
    stock([]), { batch: 'shortlink-rev' })
  assert.deepEqual(rev.changes[0].sources.map(s => s.url.split('/').pop()).sort(), ['p1', 'p2'])

  // 商品、市场或时间有实质差异时不得并场。
  const domestic = mk('https://a.example/q1', 'https://t.cn/A1')
  const overseas = structuredClone(domestic)
  overseas.url = 'https://a.example/q2'
  overseas.docId = 'doc-https://a.example/q2'
  overseas.date = '2026-12-20'
  overseas.text = body + '详情 https://t.cn/A2'
  overseas.scene.market = 'overseas'
  overseas.base.region = 'overseas'
  const differs = planActivities([domestic, overseas], stock([]), { batch: 'differs' })
  assert.equal(differs.changes.some(c => c.sources.length === 2), false, '市场或日期不同不并场')
  assert.equal(differs.changes.filter(c => c.kind === 'create').length, 2)

  // 不同主体仍分两场。
  const other = planActivities([
    mk('https://a.example/p1', 'https://t.cn/A1'),
    { ...report({ url: 'https://a.example/p9', parties: ['晨光面包', ['另一电台', 'ip']] }), text: body + '详情 https://t.cn/A9' },
  ], stock([]), { batch: 'other-party' })
  assert.equal(other.changes.filter(c => c.kind === 'create').length, 2)
})

// ── 场景 12：候选主体残缺不遮挡完整报道 ──

test('两方简讯与三方完整稿同批时以完整稿决定主体，简讯只补来源', () => {
  const two = report({ url: 'https://a.example/two', parties: ['松林茶社', ['星海剧场', 'ip']], theme: '星空' })
  const three = report({ url: 'https://a.example/three',
    parties: ['松林茶社', ['星海剧场', 'ip'], ['云上美术馆', 'organization']], theme: '星空' })
  for (const units of [[two, three], [three, two]]) {
    const r = planActivities(units, stock([]), { batch: 'party-complete' })
    assert.equal(r.changes.length, 1, '同场只建一场')
    assert.deepEqual(r.changes[0].sources.map(s => s.url.split('/').pop()), ['three', 'two'], '主体更全的一篇作主稿')
  }
})

// ───────────────────────────── 二、完整链路与隔离库 ─────────────────────────────

function sc({ frag = 's1', brand, ip, org, issuer = brand, announcement = 'claimed', market = 'unknown',
  marketEvidence = [], theme = null, wave = null, products = [], refs = [1] }) {
  const participants = [
    { name: brand, role: 'brand', refs },
    { name: ip, role: 'ip', refs },
    ...(org ? [{ name: org, role: 'organization', refs }] : []),
  ]
  return { fragmentId: frag, type: 'collab', announcement, market, participants,
    issuer: { name: issuer, refs }, theme: theme ? { text: theme, refs } : null, wave: wave ?? null,
    marketEvidence, products: products.map(name => ({ name, refs })), events: [], conflicts: [], missing: [] }
}

let serial = 0
function chain(before, cases, { batch = `${DAY}-stock${++serial}` } = {}) {
  const docs = cases.map((c, i) => ({ url: c.url ?? `https://socialbeta.com/campaign/${96000 + serial * 10 + i}`,
    title: c.title, body: c.body, public: true, date: DAY, checkedAt: CHECKED, sourceId: 'socialbeta-index' }))
  const recognition = { batch, version: 1, supplement: [], items: cases.map((c, i) => {
    const d = docs[i], docId = 'd' + (i + 1), inputHash = hash(bodyInput(d))
    const bound = bindResult({ usage: {}, recognition: { stage: 'body', documents: [{ docId, key: 'k' }] },
      object: { schemaVersion: 1, stage: 'body', results: c.scenes.map(s => ({ ...s, docId })) } },
      { input: bodyInput(d), stage: 'body', key: 'k', docId })
    if (bound.reason) throw Error('协议校验失败：' + c.title + ' ' + bound.reason)
    return { url: d.url, docId, version: revision(d), origin: 'live', body: { status: 'recognized', inputHash, ...bound } }
  }) }
  const raw = { batch, items: docs }
  const assembled = assemble(raw, before, null, now, { native: true, recognition })
  const qualified = qualify(assembled.pool, before, now)
  const scan = { batch, native: true, local: false, source: hash({ before, raw }) }
  const evidence = makeEvidence({ ...qualified, pool: assembled.pool, review: { batch, items: [] } }, {}, now)
  const args = { batch, before, raw, recognition, admission: qualified.admission, input: qualified.input, now,
    scan, pin: { source: hash(scan), queue: hash(assembled.queue), result: hash(recognition) },
    queue: assembled.queue, covers: [], evidence, permissions: rights,
    ...makeMatch({ input: qualified.input, admission: qualified.admission, before }, now) }
  const review = buildReviewPlan(args)
  const plan = buildChangePlan(JSON.parse(JSON.stringify({ ...args, review })))
  return { batch, plan, review, matches: args.matches, changes: args.changes, frozen: JSON.parse(JSON.stringify({ ...args, review })) }
}

async function write(db, before, result) {
  const res = await executeProtectedWrite(db, result.plan, { input: result.frozen, permissions: rights, now })
  const rb = await independentReadback(db, result.plan, { before, receipts: res.file, now })
  return { res, rb, after: await collectionSnapshot(db, now) }
}

test('隔离库 · 关系残缺的存量仍沿用旧 ID 只补来源，重跑零增量', async t => {
  const db = await database(t)
  const seed = chain(await collectionSnapshot(db, now), [
    { url: 'https://socialbeta.com/campaign/96101', title: '云帆咖啡 × 夜航星船 冬夜系列第二波',
      body: '云帆咖啡今日官宣携手夜航星船推出冬夜系列第二波。',
      scenes: [sc({ brand: '云帆咖啡', ip: '夜航星船', theme: '冬夜系列', wave: '第二波' })] }])
  const first = await write(db, await collectionSnapshot(db, now), seed)
  assert.equal(first.res.status, 'completed')
  const prior = await collectionSnapshot(db, now)
  const old = prior.items.find(x => x.url === 'https://socialbeta.com/campaign/96101')
  assert.ok(old?.ip_name, '建档时双方齐全')

  // 复现存量关系表只有一方（38 例）。
  await db.query('DELETE FROM collab_participants WHERE collab_id=$1 AND role=$2', [old.id, 'ip'])
  const broken = await collectionSnapshot(db, now)
  assert.equal(broken.relations.collab_participants.filter(p => p.collab_id === old.id).length, 1)

  const again = chain(broken, [
    { url: 'https://socialbeta.com/campaign/96102', title: '云帆咖啡 夜航星船 第二波周边公布',
      body: '云帆咖啡携手夜航星船公布冬夜系列第二波联名周边。',
      scenes: [sc({ brand: '云帆咖啡', ip: '夜航星船', theme: '冬夜系列', wave: '第二波' })] }])
  assert.deepEqual(again.matches.map(m => [m.decision, m.target]), [['same', old.id]], JSON.stringify(again.matches))
  assert.equal(again.plan.operations.length, 1, JSON.stringify(again.plan.skipped))
  const [op] = again.plan.operations
  assert.equal(op.kind, 'append')
  assert.equal(op.target.collab_id, old.id, '旧活动 ID 不变')
  const second = await write(db, broken, again)
  assert.equal(second.res.status, 'completed')
  assert.equal(second.rb.ok, true, JSON.stringify(second.rb.issues))
  assert.equal(second.after.items.length, broken.items.length, '不新增第二条')
  assert.equal(second.after.items.find(x => x.id === old.id).url, old.url, '主链接不变')
  assert.equal(second.after.relations.collab_sources.filter(s => s.collab_id === old.id).length,
    broken.relations.collab_sources.filter(s => s.collab_id === old.id).length + 1)

  // 关系完全缺失（36 例）时同样只补来源。
  await db.query('DELETE FROM collab_participants WHERE collab_id=$1', [old.id])
  const empty = await collectionSnapshot(db, now)
  const all = chain(empty, [
    { url: 'https://socialbeta.com/campaign/96103', title: '云帆咖啡 夜航星船 冬夜系列返图',
      body: '云帆咖啡今日官宣携手夜航星船推出冬夜系列第二波返场周边。',
      scenes: [sc({ brand: '云帆咖啡', ip: '夜航星船', theme: '冬夜系列', wave: '第二波' })] }])
  assert.deepEqual(all.matches.map(m => [m.decision, m.target]), [['same', old.id]], JSON.stringify(all.matches))
  assert.equal(all.plan.operations.length, 1, JSON.stringify(all.plan.skipped))

  // 相同材料重跑：无增量、不刷版本。
  const repeat = chain(second.after, [
    { url: 'https://socialbeta.com/campaign/96102', title: '云帆咖啡 夜航星船 第二波周边公布',
      body: '云帆咖啡携手夜航星船公布冬夜系列第二波联名周边。',
      scenes: [sc({ brand: '云帆咖啡', ip: '夜航星船', theme: '冬夜系列', wave: '第二波' })] }])
  assert.equal(repeat.plan.operations.length, 0, JSON.stringify(repeat.matches.map(m => m.decision)))
})

test('隔离库 · 已有第一波时同批两篇第二波只新增一个活动 ID，跨批重跑零增量', async t => {
  const db = await database(t)
  const first = chain(await collectionSnapshot(db, now), [
    { url: 'https://socialbeta.com/campaign/96401', title: '云帆咖啡 × 夜航星船 冬夜系列第一波',
      body: '云帆咖啡今日官宣携手夜航星船推出冬夜系列第一波联名礼盒。',
      scenes: [sc({ brand: '云帆咖啡', ip: '夜航星船', theme: '冬夜系列', wave: '第一波', products: ['联名礼盒'] })] }])
  const seeded = await write(db, await collectionSnapshot(db, now), first)
  const prior = seeded.after
  const wave1 = prior.items.find(x => x.url === 'https://socialbeta.com/campaign/96401')
  assert.ok(wave1, '第一波已建档')

  // A 稿有企划名，B 稿只有波次；两篇都够建档。
  const briefA = { url: 'https://socialbeta.com/campaign/96402', title: '云帆咖啡 夜航星船 冬夜系列第二波',
    body: '云帆咖啡今日官宣携手夜航星船推出冬夜系列第二波联名礼盒。',
    scenes: [sc({ brand: '云帆咖啡', ip: '夜航星船', theme: '冬夜系列', wave: '第二波', products: ['联名礼盒', '徽章'] })] }
  const briefB = { url: 'https://socialbeta.com/campaign/96403', title: '云帆咖啡 夜航星船 第二波开卖',
    body: '云帆咖啡携手夜航星船的第二波联名礼盒开卖。',
    scenes: [sc({ brand: '云帆咖啡', ip: '夜航星船', theme: null, wave: '第二波', products: ['联名礼盒'] })] }

  const shapes = []
  for (const docs of [[briefA, briefB], [briefB, briefA]]) {
    const result = chain(prior, docs)
    assert.deepEqual(result.matches.map(m => m.decision), ['distinct', 'distinct'], JSON.stringify(result.matches))
    assert.equal(result.plan.operations.length, 1, JSON.stringify(result.plan.skipped))
    const [op] = result.plan.operations
    assert.equal(op.kind, 'split')
    assert.equal(op.after.activity.parent_id, wave1.id, '第二波挂靠第一波')
    assert.deepEqual(op.sources.map(s => s.original_url).sort(), [briefA.url, briefB.url])
    shapes.push(JSON.stringify(op.sources.map(s => [s.original_url, s.version, s.fragment_id])))
  }
  assert.equal(shapes[0], shapes[1], '交换来源顺序后的计划一致')

  const written = await write(db, prior, chain(prior, [briefA, briefB]))
  assert.equal(written.rb.ok, true, JSON.stringify(written.rb.issues))
  const added = written.after.items.filter(x => !prior.items.some(p => p.id === x.id))
  assert.equal(added.length, 1, '同批两篇只新增一个活动 ID')
  assert.equal(added[0].ip_name, '夜航星船')
  const activity = written.after.relations.collection_activities.find(a => a.collab_id === added[0].id)
  assert.deepEqual([activity.wave, activity.theme, activity.parent_id], ['第二波', '冬夜系列', wave1.id])
  assert.equal(written.after.relations.collab_sources.filter(s => s.collab_id === added[0].id).length, 2)

  // 跨批复用同样材料：已入库不再新增，也不重复补来源。
  const rerun = chain(written.after, [briefA, briefB])
  assert.equal(rerun.plan.operations.length, 0, JSON.stringify(rerun.matches.map(m => m.decision)))
  const repeat = await write(db, written.after, rerun)
  assert.equal(repeat.after.items.length, written.after.items.length, '重跑零增量')
})

test('隔离库 · 主表与关系都缺主体但标题完整的存量不再重复新增', async t => {
  const db = await database(t)
  const seed = chain(await collectionSnapshot(db, now), [
    { url: 'https://socialbeta.com/campaign/96501', title: '松林茶社 × 星海剧场 星空联名',
      body: '松林茶社今日官宣携手星海剧场推出星空联名礼盒。',
      scenes: [sc({ brand: '松林茶社', ip: '星海剧场', theme: '星空', products: ['联名礼盒'] })] }])
  const first = await write(db, await collectionSnapshot(db, now), seed)
  const old = first.after.items.find(x => x.url === 'https://socialbeta.com/campaign/96501')
  assert.ok(old)

  // 复现存量既无参与方关系、主表双方字段为空、也没有结构化企划，只剩标题与已核原句。
  await db.query('DELETE FROM collab_participants WHERE collab_id=$1', [old.id])
  await db.query('UPDATE collabs SET brand=NULL, ip_name=NULL WHERE id=$1', [old.id])
  await db.query('UPDATE collection_activities SET theme=NULL, wave=NULL WHERE collab_id=$1', [old.id])
  const broken = await collectionSnapshot(db, now)
  const row = broken.items.find(x => x.id === old.id)
  assert.deepEqual([row.brand, row.ip_name], [null, null])
  assert.equal(broken.relations.collab_participants.some(p => p.collab_id === old.id), false)
  assert.equal(broken.relations.collection_activities.find(a => a.collab_id === old.id).theme, null)

  const again = chain(broken, [
    { url: 'https://socialbeta.com/campaign/96502', title: '松林茶社 星海剧场 星空联名上线',
      body: '松林茶社今日官宣携手星海剧场推出星空联名礼盒。',
      scenes: [sc({ brand: '松林茶社', ip: '星海剧场', theme: '星空', products: ['联名礼盒'] })] }])
  assert.ok(again.matches[0].candidates.some(c => c.collab_id === old.id),
    '仅凭标题与原句也应召回该存量：' + JSON.stringify(again.matches[0].candidates))
  assert.deepEqual(again.matches.map(m => [m.decision, m.target]), [['same', old.id]], JSON.stringify(again.matches))
  assert.equal(again.plan.operations.length, 1, JSON.stringify(again.plan.skipped))
  const written = await write(db, broken, again)
  assert.equal(written.rb.ok, true, JSON.stringify(written.rb.issues))
  assert.equal(written.after.items.length, broken.items.length, '不产生重复活动 ID')
  assert.equal(written.after.items.find(x => x.id === old.id).url, old.url, '主链接不变')
  assert.deepEqual([written.after.items.find(x => x.id === old.id).brand,
    written.after.items.find(x => x.id === old.id).ip_name], ['松林茶社', '星海剧场'], '主表主体按已核证据补回')
})

test('隔离库 · 三方完整稿与两方简讯同批只建一场，主体按完整稿落库', async t => {
  const db = await database(t)
  const before = await collectionSnapshot(db, now)
  const two = { url: 'https://socialbeta.com/campaign/96601', title: '松林茶社 × 星海剧场 星空礼盒',
    body: '松林茶社今日官宣携手星海剧场推出星空联名礼盒。',
    scenes: [sc({ brand: '松林茶社', ip: '星海剧场', theme: '星空', products: ['联名礼盒'] })] }
  const three = { url: 'https://socialbeta.com/campaign/96602', title: '松林茶社 星海剧场 云上美术馆星空联名',
    body: '松林茶社今日官宣与星海剧场、云上美术馆联合推出星空联名礼盒。',
    scenes: [sc({ brand: '松林茶社', ip: '星海剧场', org: '云上美术馆', theme: '星空', products: ['联名礼盒'] })] }
  for (const docs of [[two, three], [three, two]]) {
    const result = chain(before, docs)
    const [item] = result.review.items.filter(i => i.scope === 'change')
    assert.equal(result.review.items.filter(i => i.scope === 'change').length, 1, JSON.stringify(result.review.items))
    assert.deepEqual(item.sources.map(s => s.status), ['PASS', 'PASS'], '两篇各自逐来源通过')
    assert.equal(result.plan.operations.length, 1, JSON.stringify(result.plan.skipped))
    const [op] = result.plan.operations
    assert.equal(op.kind, 'create')
    assert.deepEqual(op.after.participants.map(p => p.name).sort(), ['云上美术馆', '星海剧场', '松林茶社'],
      '完整稿决定参与方关系')
    assert.equal(op.sources.length, 2, '简讯仍作为来源保留')
  }
})

test('隔离库 · 同文仅末尾短链不同的两篇报道只建一场并保留两个出处', async t => {
  const db = await database(t)
  const before = await collectionSnapshot(db, now)
  const body = link => '晨光面包今日官宣携手深夜电台推出联名面包。详情 ' + link
  const a = { url: 'https://socialbeta.com/campaign/96701', title: '晨光面包 × 深夜电台 联名面包',
    body: body('https://t.cn/A1'), scenes: [sc({ brand: '晨光面包', ip: '深夜电台', products: ['联名面包'] })] }
  const b = { url: 'https://socialbeta.com/campaign/96702', title: '晨光面包 深夜电台 联名面包上架',
    body: body('https://t.cn/A2'), scenes: [sc({ brand: '晨光面包', ip: '深夜电台', products: ['联名面包'] })] }
  const result = chain(before, [a, b])
  assert.equal(result.plan.operations.length, 1, JSON.stringify(result.plan.skipped))
  const [op] = result.plan.operations
  assert.equal(op.kind, 'create')
  assert.deepEqual(op.sources.map(s => s.original_url).sort(), [a.url, b.url], '两个出处都保留')
  const written = await write(db, before, result)
  const added = written.after.items.filter(x => !before.items.some(b => b.id === x.id))
  assert.equal(added.length, 1, '同场两篇只建一场')
  assert.equal(written.rb.ok, true, JSON.stringify(written.rb.issues))
  assert.equal(written.after.relations.collab_sources.filter(s => s.collab_id === added[0].id).length, 2)
})

test('隔离库 · 三方活动收到两方报道仍只补来源，三方关系保持不变', async t => {
  const db = await database(t)
  const seed = chain(await collectionSnapshot(db, now), [
    { url: 'https://socialbeta.com/campaign/96201', title: '甲商店 × 乙茶饮 打卡活动',
      body: '甲商店今日官宣携手乙茶饮开启打卡活动。',
      scenes: [sc({ brand: '甲商店', ip: '乙茶饮', theme: '打卡活动' })] }])
  const first = await write(db, await collectionSnapshot(db, now), seed)
  const prior = first.after
  const target = prior.items.find(x => x.url === 'https://socialbeta.com/campaign/96201')

  // 补上第三方，复现库内已有三方关系、本批报道只提到两方。
  const third = prior.relations.collab_participants.find(p => p.role === 'ip')
  await db.query('INSERT INTO entities(entity_id,canonical_name,kind,scope) VALUES($1,$2,$3,$4)',
    ['entity-third', '丙小铺', 'organization', ''])
  await db.query('INSERT INTO collab_participants(collab_id,entity_id,role,original_name,position) VALUES($1,$2,$3,$4,$5)',
    [target.id, 'entity-third', 'organization', '丙小铺', 3])
  const three = await collectionSnapshot(db, now)
  assert.equal(three.relations.collab_participants.filter(p => p.collab_id === target.id).length, 3)
  assert.ok(three.relations.entities.some(e => e.entity_id === third.entity_id))

  const result = chain(three, [
    { url: 'https://socialbeta.com/campaign/96202', title: '甲商店 乙茶饮 打卡活动上新',
      body: '甲商店携手乙茶饮的打卡活动新增联名杯套。',
      scenes: [sc({ brand: '甲商店', ip: '乙茶饮', theme: '打卡活动' })] }])
  assert.deepEqual(result.matches.map(m => [m.decision, m.target]), [['same', target.id]], JSON.stringify(result.matches))
  const written = await write(db, three, result)
  assert.equal(written.rb.ok, true)
  assert.equal(written.after.items.length, three.items.length, '不拆成多场')
  assert.deepEqual(written.after.relations.collab_participants.filter(p => p.collab_id === target.id)
    .map(p => p.original_name).sort(), ['丙小铺', '乙茶饮', '甲商店'], '三方真实关系保留')
})
