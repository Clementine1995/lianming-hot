// 2026-12-30 验收 P0/P1 反例回归：存量匹配、误收隔离与多场独立。
// 全部离线合成夹具，不使用真实私有材料，不访问网络或数据库。
import test from 'node:test'
import assert from 'node:assert/strict'
import { planActivities } from '../match-activity.mjs'
import { reviewSources } from '../item-review.mjs'
import { hash } from '../store.mjs'

// 构造 v2 快照；participants 显式给 [] 时表示关系表为空，缺省按主表 brand/ip 回退。
function snapshot(rows) {
  const entities = [], aliases = [], activities = [], participants = [], products = [], sources = [], collab_sources = []
  const items = []
  const ent = (name, kind) => {
    const id = hash([kind, name, ''])
    if (!entities.some(e => e.entity_id === id)) entities.push({ entity_id: id, canonical_name: name, kind, scope: '' })
    return id
  }
  for (const r of rows) {
    items.push({ id: r.id, url: r.url, title: r.title, brand: r.brand ?? null, ip_name: r.ip_name ?? null,
      region: r.region ?? 'cn', pub_date: r.pub_date ?? '2026-12-01', start_date: null, end_date: null,
      also_urls: null, collage: undefined, collab_type: r.collab_type ?? 'collab', fingerprint: null, product: null })
    activities.push({ collab_id: r.id, activity_key: r.activity_key ?? 'legacy:' + r.id, parent_id: null,
      theme: r.theme ?? null, wave: r.wave ?? null, market: r.market ?? r.region ?? 'cn', revision: 1 })
    const explicit = Array.isArray(r.participants)
    const list = explicit ? r.participants
      : [...(r.brand ? [{ name: r.brand, role: 'brand' }] : []), ...(r.ip_name ? [{ name: r.ip_name, role: 'ip' }] : [])]
    list.forEach((p, i) => participants.push({ collab_id: r.id, entity_id: ent(p.name, p.role),
      role: p.role, original_name: p.name, position: i + 1 }))
    for (const name of r.products ?? []) products.push({ collab_id: r.id, source_id: 's' + r.id, fragment_id: 's1',
      product_key: hash([name, r.id]), scope: 'cn', price_type: null, product: { name } })
    if (r.quotes?.length || r.url) {
      const sid = 'src' + r.id
      sources.push({ source_id: sid, normalized_url: r.url, version: 'v-legacy' })
      collab_sources.push({ collab_id: r.id, source_id: sid, fragment_id: 'document', doc_id: 'legacy:' + r.id,
        original_url: r.url, published_on: r.pub_date ?? null,
        evidence: r.quotes?.length ? { quotes: r.quotes.map((q, i) => [i + 1, q]) } : { field: 'url' } })
    }
  }
  return { schemaVersion: 2, access: 'management', readAt: '2026-12-20T00:00:00Z', detailsAvailable: true,
    items, details: [], relations: { entities, entity_aliases: aliases, collection_activities: activities,
      collab_participants: participants, sources, collab_sources, collab_products: products,
      collection_operations: [], collection_candidates: [] } }
}

function incoming({ url = 'https://new.example/a', date, title, brand = null, ip = null, parties,
  theme = null, wave = null, market = 'cn', products = [], text = '', events = [], conflicts = [], contextParties = [] }) {
  const list = parties ?? [
    ...(brand ? [{ name: brand, role: 'brand' }] : []),
    ...(ip ? [{ name: ip, role: 'ip' }] : []),
  ]
  return {
    url, date, docId: 'd-' + url, version: 'v1', fragmentId: 's1', admitted: true, text,
    base: { title: title ?? '', brand, ip_name: ip, region: market },
    scene: { type: 'collab', fragmentId: 's1', participants: list.map(p => ({ ...p, refs: [1] })),
      announcement: 'claimed', issuer: null, theme: theme ? { text: theme } : null, wave, market,
      marketEvidence: market === 'overseas' ? [{ scope: '美欧日', refs: [1] }] : [],
      products: products.map(p => typeof p === 'string' ? { name: p, refs: [1] } : p),
      events, conflicts, contextParties },
  }
}

const only = (result, url) => result.matches.find(m => m.doc.url === url)

// ── P0-1 已确认的 5 组重复新增与 1 组疑似重复 ──────────────────────────

test('P0-1 案例1：PlayStation/索尼PlayStation 写法差异 + 同款型号价格 → 沿用 613 不新增', () => {
  const snap = snapshot([{ id: 613, url: 'https://old.example/613', title: 'Lisa联名PS5手柄国行版来了！639元 10月30日发货',
    brand: '索尼PlayStation', ip_name: null, pub_date: '2026-10-17',
    participants: [{ name: '索尼PlayStation', role: 'brand' }, { name: 'LISA', role: 'character' }],
    quotes: ['近日，索尼PlayStation与LISA的联名DualSense无线手柄国行版现已在天猫开启预售，这款颜值辨识度极高的限定手柄定价639元，每位用户限购1件。'] }])
  const u = incoming({ date: '2026-11-07', title: 'PS5全新手柄神似富江联名款',
    parties: [{ name: 'PlayStation', role: 'brand' }, { name: 'LISA', role: 'character' }],
    text: '近日，PlayStation×LISA联名DualSense无线限量手柄正式发售。国行定价639元。' })
  const r = planActivities([u], snap, { batch: 'p0-1' })
  const m = only(r, u.url)
  assert.equal(m.decision, 'same')
  assert.equal(m.target, 613)
  assert.deepEqual(r.changes.map(c => [c.kind, c.target]), [['append', 613]])
  assert.equal(r.changes.some(c => c.kind === 'create'), false, '不得重复新增')
})

test('P0-1 案例2：影之刃零旧记录缺品牌，同期同系列服装仍判同场，不新建', () => {
  const snap = snapshot([{ id: 535, url: 'https://old.example/535', title: '《影之刃零》联名服装新照公开 影境美学上身太惊艳',
    brand: null, ip_name: '影之刃零', pub_date: '2026-10-27', collab_type: 'licensing',
    participants: [{ name: '影之刃零', role: 'ip' }] }])
  const u = incoming({ date: '2026-10-19', title: '《影之刃零》全新联名首发定了 10款重磅单品非常帅',
    brand: '吉考斯工业', ip: '影之刃零', theme: '吉考斯工业 ×《影之刃零》联名系列',
    products: ['吉考斯工业 ×《影之刃零》联名系列'],
    text: '吉考斯工业 ×《影之刃零》联名系列将于核聚变提前线下首发，共推出10款单品，融入服饰设计。' })
  const r = planActivities([u], snap, { batch: 'p0-2' })
  const m = only(r, u.url)
  assert.equal(m.decision, 'same')
  assert.equal(m.target, 535)
  assert.equal(r.changes.some(c => c.kind === 'create'), false)
  const append = r.changes.find(c => c.kind === 'append')
  assert.equal(append.filled.brand, '吉考斯工业', '允许补存量空字段')
})

test('P0-1 案例3：作品续作/别名 + 角色名 + 品类证据，生化危机9×鬼泣5 沿用 513，不吞独立联动', () => {
  const snap = snapshot([{ id: 513, url: 'https://old.example/513', title: '《生化危机9》联动《鬼泣5》里昂但丁战衣',
    brand: '生化危机9', ip_name: '鬼泣5', pub_date: '2026-12-11', participants: [] }])
  const ghost = incoming({ date: '2026-12-12', title: '鬼泣粉丝破防！苦等新消息竟是生9联动：新作呢？',
    parties: [{ name: '卡普空', role: 'brand' }, { name: '生化危机：安魂曲', role: 'ip' }, { name: '鬼泣5', role: 'ip' }],
    contextParties: [{ name: '里昂', role: 'character' }, { name: '但丁', role: 'character' }],
    products: ['周年纪念版', '里昂联动服装'],
    text: '卡普空公布《生化危机9：安魂曲》周年纪念版，里昂将获得《鬼泣5》但丁风格服装。' })
  const r = planActivities([ghost], snap, { batch: 'p0-3' })
  const m = only(r, ghost.url)
  assert.equal(m.decision, 'same')
  assert.equal(m.target, 513)
  assert.equal(r.changes.some(c => c.kind === 'create'), false)

  // 同篇独立 BABYMETAL 联动不得被吞到 513：分开片段时各自判定。
  const baby = incoming({ url: 'https://new.example/multi', date: '2026-12-23', title: '《生化9》联动《鬼泣》与 BABYMETAL',
    parties: [{ name: '生化危机9：安魂曲', role: 'ip' }, { name: 'BABYMETAL', role: 'organization' }],
    text: '格蕾丝获得 BABYMETAL 主题战斗服，周年更新同步上线。' })
  baby.fragmentId = 's2'
  const r2 = planActivities([baby], snap, { batch: 'p0-3b' })
  const m2 = only(r2, baby.url)
  assert.ok(!(m2.decision === 'same' && m2.target === 513), '不得把 BABYMETAL 联动挂到鬼泣联动')
})

test('P0-1 案例4：肯德基×复仇者联盟5 别名及多角色报道，沿用 557 不因全称不同新建', () => {
  const snap = snapshot([{ id: 557, url: 'https://old.example/557', title: '肯德基投靠「复联」反派了？',
    brand: '肯德基', ip_name: '复仇者联盟5', pub_date: '2026-12-16',
    participants: [{ name: '肯德基', role: 'brand' }] }])
  const u = incoming({ date: '2026-11-05', title: '肯德基联动《复联5》！末日套餐 还有Doom手办',
    parties: [{ name: '肯德基', role: 'brand' }, { name: '漫威影业', role: 'organization' },
      { name: '复仇者联盟：毁灭之日', role: 'ip' }],
    products: ['末日汉堡', '末日鸡翅', '末日薯条'],
    text: '肯德基与漫威影业正式宣布展开全球联动，为电影《复仇者联盟：毁灭之日》推出黑绿末日菜单，包括末日汉堡等。' })
  const r = planActivities([u], snap, { batch: 'p0-4' })
  const m = only(r, u.url)
  assert.equal(m.decision, 'same')
  assert.equal(m.target, 557)
  assert.equal(r.changes.some(c => c.kind === 'create'), false)
})

test('P0-1 案例5：匡威×PHANTACi 大小写/中英文写法与近期同系列，沿用 565 不新建', () => {
  const snap = snapshot([{ id: 565, url: 'https://old.example/565', title: '匡威 x PHANTACi 全新联名系列发布',
    brand: '匡威', ip_name: 'PHANTACi', pub_date: '2026-12-14', participants: [] }])
  const u = incoming({ date: '2026-12-22', title: '匡威和周杰伦在上海卖起了奶茶！',
    parties: [{ name: 'PHANTACI', role: 'brand' }, { name: '匡威 CONVERSE', role: 'brand' }],
    theme: '珍珠奶茶', products: ['CHUCK 70 X 高帮鞋', 'Jack Purcell PDM「开口笑」低帮鞋'],
    text: 'PHANTACI 再次携手匡威 CONVERSE 推出全新联名系列，以珍珠奶茶为灵感焕新 CHUCK 70 和 Jack Purcell 两款鞋。' })
  const r = planActivities([u], snap, { batch: 'p0-5' })
  const m = only(r, u.url)
  assert.equal(m.decision, 'same')
  assert.equal(m.target, 565)
  assert.equal(r.changes.some(c => c.kind === 'create'), false)
})

test('P0-1 案例6：喜茶×SKULLPANDA 旧记录带泡泡玛特母品牌与同季主题，沿用 506 不新建', () => {
  const snap = snapshot([{ id: 506, url: 'https://old.example/506', title: '喜茶 × 泡泡玛特 SKULLPANDA「过冬指南」联名',
    brand: '喜茶', ip_name: '泡泡玛特SKULLPANDA', pub_date: '2026-12-11',
    participants: [{ name: '喜茶', role: 'brand' }] }])
  const u = incoming({ date: '2026-12-16', title: '喜茶 × SKULLPANDA 慵懒过冬', brand: '喜茶',
    parties: [{ name: '喜茶', role: 'brand' }, { name: 'SKULLPANDA', role: 'ip' }],
    theme: '慵懒过冬', text: '喜茶与泡泡玛特旗下 SKULLPANDA 的限定联名正式上线，双方以「慵懒过冬」为主题推出波波牛乳茶与周边。' })
  const r = planActivities([u], snap, { batch: 'p0-6' })
  const m = only(r, u.url)
  assert.equal(m.decision, 'same')
  assert.equal(m.target, 506)
  assert.equal(r.changes.some(c => c.kind === 'create'), false)
})

// ── P0-1 分场能力与回归（不能被上述合并误伤） ───────────────────────────

test('P0-1 分场：不同市场、不同波次、不同企划分别分场，不错误合并', () => {
  const base = snapshot([{ id: 700, url: 'https://old.example/700', title: '主机平台 × 画师IP 国行手柄',
    brand: '主机平台', ip_name: '画师IP', theme: '限定手柄', wave: '第一波', market: 'cn', products: ['限定手柄'] }])
  const overseas = incoming({ date: '2026-12-20', brand: '主机平台', ip: '画师IP', theme: '限定手柄', wave: '第一波',
    market: 'overseas', products: ['限定手柄'], text: '越界手柄发售' })
  assert.equal(planActivities([overseas], base, { batch: 'm1' }).matches[0].decision, 'distinct')
  const wave2 = incoming({ date: '2026-12-20', brand: '主机平台', ip: '画师IP', theme: '限定手柄', wave: '第二波',
    products: ['限定手柄'] })
  assert.equal(planActivities([wave2], base, { batch: 'm2' }).matches[0].decision, 'distinct')
  const theme2 = incoming({ date: '2026-12-20', brand: '主机平台', ip: '画师IP', theme: '夏日企划',
    products: ['限定手柄'] })
  assert.equal(planActivities([theme2], base, { batch: 'm3' }).matches[0].decision, 'distinct')
})

test('P0-1 预告/预售/正式开售同系列归并同场，不重复新增', () => {
  const snap = snapshot([{ id: 800, url: 'https://old.example/800', title: '甲 × 乙 冬雪系列联名预告',
    brand: '甲', ip_name: '乙', theme: '冬雪系列', products: ['冬雪礼盒'] }])
  for (const [i, text] of [['预售', '甲 × 乙 冬雪系列今日开启预售。'], ['开售', '甲 × 乙 冬雪系列正式开售。']]) {
    const u = incoming({ url: 'https://new.example/' + i, date: '2026-12-21', brand: '甲', ip: '乙',
      theme: '冬雪系列', products: ['冬雪礼盒'], text })
    const r = planActivities([u], snap, { batch: 'stage-' + i })
    assert.equal(r.matches[0].decision, 'same', text)
    assert.equal(r.changes.some(c => c.kind === 'create'), false, text)
  }
})

test('P0-1 两方简讯与三方完整稿：完整稿为主，简讯作补充来源，同一场只建一次', () => {
  const brief = incoming({ url: 'https://new.example/brief', date: '2026-12-21', brand: '甲', ip: '乙',
    theme: '冬雪系列', text: '甲与乙推出冬雪系列联名礼盒。' })
  const full = incoming({ url: 'https://new.example/full', date: '2026-12-21',
    parties: [{ name: '甲', role: 'brand' }, { name: '乙', role: 'ip' }, { name: '丙工作室', role: 'organization' }],
    theme: '冬雪系列', text: '甲与乙携手丙工作室推出冬雪系列联名礼盒。' })
  const r = planActivities([brief, full], snapshot([]), { batch: 'brief-full' })
  const creates = r.changes.filter(c => c.kind === 'create')
  assert.equal(creates.length, 1)
  assert.equal(creates[0].sources.length, 2)
  assert.equal(creates[0].sources[0].url, full.url, '完整稿优先作主稿')
})

// ── P0-2 误收与游戏联动 ──────────────────────────────────────────────

function reviewOf({ title, quote, brand, ip = null, parties, issuer = null, products = [], body = '',
  url = 'https://socialbeta.com/campaign/99999' }) {
  const list = parties ?? [
    ...(brand ? [{ name: brand, role: 'brand' }] : []),
    ...(ip ? [{ name: ip, role: 'ip' }] : []),
  ]
  const scene = { fragmentId: 's1', type: 'collab', participants: list, issuer: issuer ? { name: issuer, refs: [1] } : null,
    announcement: 'reported', market: 'unknown', theme: null, products: products.map(name => ({ name, refs: [1] })),
    events: [], conflicts: [], refs: [1] }
  const input = { items: [{ url, date: '2026-12-24', title, body, recognition: { version: 'v1', status: 'recognized', results: [scene] } }] }
  const admission = { items: [{ sourceUrl: url, fragmentId: 's1',
    base: { url, title, brand, ip_name: ip, pub_date: '2026-12-24', region: 'cn' }, report: { quote, refs: [1] } }] }
  return [...reviewSources({ input, admission, before: { items: [], relations: { entities: [] } }, checks: { items: [] } }).values()][0]
}

test('P0-2 意见194类：搞笑演示/媒体评论稿中的联动服装与 DLC 顺带提及不得判为已公布联动', () => {
  const quote = '卡普空科幻动作游戏《识质存在》近日推出与合味道（Cup Noodles）的联动内容，免费DLC现已上线。玩家可以为角色换上以经典合味道杯面和海鲜味杯面为灵感设计的特别服装。'
  const common = { title: '《识质存在》联动一秒出戏！戴安娜顶着泡面头演结局', quote, issuer: '卡普空',
    parties: [{ name: '卡普空', role: 'brand' }, { name: '合味道', role: 'brand' }],
    products: ['免费DLC', '特别服装'],
    body: '官方发布了一段新视频。片段展示了游戏结局中的一幕，戴安娜却穿着联动服装登场。官方甚至还专门配文调侃。' }
  const auto = reviewOf(common)
  assert.equal(auto.status, 'HOLD')
  assert.equal(auto.code, 'game-commentary')
  // 即使有作品/角色主体，只要主体是搞笑视频/评论展示，也不能据此签发。
  const withIp = reviewOf({ ...common, parties: [{ name: '识质存在', role: 'ip' }, { name: '合味道', role: 'brand' }] })
  assert.equal(withIp.status, 'HOLD')
  assert.equal(withIp.code, 'game-commentary')
})

test('P0-2 正式公布且真实可获取的游戏联动仍通过，不恢复纯游戏联动一律拒收', () => {
  const ok = reviewOf({ title: '月影官宣星屿城联动限定角色与DLC',
    quote: '月影官宣与星屿城联动，推出联动限定角色与DLC内容。',
    parties: [{ name: '月影', role: 'ip' }, { name: '星屿城', role: 'ip' }], issuer: '月影' })
  assert.equal(ok.status, 'PASS')
  assert.equal(ok.code, 'game-collab')
})

// ── 多场互不干扰 ────────────────────────────────────────────────────

test('同文多场各自匹配与隔离，一个片段被拒不影响其他片段', () => {
  const snap = snapshot([{ id: 901, url: 'https://old.example/901', title: '甲 × 乙 冬雪系列', brand: '甲', ip_name: '乙', theme: '冬雪系列' }])
  const good = incoming({ url: 'https://new.example/2', date: '2026-12-21', brand: '甲', ip: '乙', theme: '冬雪系列', text: '甲与乙冬雪系列联名' })
  good.fragmentId = 's1'
  const bad = incoming({ url: 'https://new.example/2', date: '2026-12-21', brand: '丙', ip: '丁', theme: '夏夜系列', text: '丙与丁夏夜系列联名' })
  bad.fragmentId = 's2'
  const r = planActivities([good, bad], snap, { batch: 'multi' })
  assert.equal(r.matches.find(m => m.doc.fragmentId === 's1').decision, 'same')
  assert.notEqual(r.matches.find(m => m.doc.fragmentId === 's2').target, 901)
  assert.ok(r.changes.some(c => c.target === 901 && c.kind === 'append'))
  assert.ok(r.changes.some(c => c.kind === 'create' || c.kind === 'hold'))
})
