import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { hash } from '../store.mjs'
import {
  buildCandidateIndex, resolveParties, retrieveCandidates, matchActivity, planActivities, collectIncoming, offerKeys,
} from '../match-activity.mjs'

// ──────────────────────────────────────────────────────────────────────
// 合成 v2 快照构造器
// ──────────────────────────────────────────────────────────────────────

function v2Snapshot(rows) {
  const entities = [], aliases = [], activities = [], participants = [],
    products = [], sources = [], collab_sources = []
  const items = []
  const seen = new Set()
  const ent = (name, kind) => {
    const id = hash([kind, name, ''])
    if (!seen.has(id)) { seen.add(id); entities.push({ entity_id: id, canonical_name: name, kind, scope: '' }) }
    return id
  }
  for (const r of rows) {
    const ea = ent(r.brand, 'brand'), eb = ent(r.ip_name, 'ip')
    items.push({ id: r.id, url: r.url, title: r.title, brand: r.brand, ip_name: r.ip_name,
      region: r.region ?? 'cn', pub_date: r.pub_date ?? '2026-12-01', start_date: r.start_date ?? null,
      end_date: r.end_date ?? null, also_urls: null, collab_type: 'collab', fingerprint: null })
    activities.push({ collab_id: r.id, activity_key: r.activity_key ?? 'v2:act' + r.id,
      parent_id: r.parent_id ?? null, theme: r.theme ?? null, wave: r.wave ?? null,
      market: r.market ?? r.region ?? 'cn', revision: 1 })
    participants.push({ collab_id: r.id, entity_id: ea, role: 'brand', original_name: r.brand, position: 1 },
      { collab_id: r.id, entity_id: eb, role: 'ip', original_name: r.ip_name, position: 2 })
    for (const p of r.products ?? []) products.push({ collab_id: r.id, source_id: 's' + r.id,
      fragment_id: 's1', product_key: hash([p, r.id]), scope: r.region ?? 'cn', price_type: null,
      product: { name: p } })
  }
  return { schemaVersion: 2, access: 'management', readAt: '2026-12-20T00:00:00Z', detailsAvailable: true,
    items, details: [], relations: { entities, entity_aliases: aliases,
      collection_activities: activities, collab_participants: participants, sources, collab_sources,
      collab_products: products, collection_operations: [], collection_candidates: [] } }
}

// incoming 构造器：一个已确认合作的场次。products 可为字符串数组或对象数组。
function incoming({ url, brand = '新雨茶馆', ip = '风灯邮局', theme = null, wave = null, market = 'cn',
  products = [], events = [], conflicts = [], announcement = 'claimed', type = 'collab',
  base, date = '2026-12-20', docId = 'd1', version = 'v1', fragmentId = 's1', admitted = true }) {
  const normProducts = products.map(p => typeof p === 'string' ? { name: p } : p)
  return { url, date, docId, version, fragmentId, admitted,
    scene: { type, participants: [{ name: brand, role: 'brand' }, { name: ip, role: 'ip' }],
      announcement, theme: theme ? { text: theme } : null, wave, market, products: normProducts, events, conflicts },
    base: base ?? { title: brand + ' × ' + ip, brand, ip_name: ip, region: market === 'cn' ? 'cn' : 'overseas' } }
}

// ──────────────────────────────────────────────────────────────────────
// 候选索引与检索
test('同组合缺依据不靠相同键合并，未知市场不能串联两个市场',()=>{
  const a=incoming({url:'https://a.example/1'}),b=incoming({url:'https://b.example/2'})
  const run=rows=>planActivities(rows,v2Snapshot([]))
  assert.ok(run([a,b]).changes.every(c=>c.sources.length<=1))
  const c=incoming({url:'https://c.example/3',market:'overseas'})
  b.scene.market='unknown'
  for (const x of [a,b,c]) x.scene.theme={text:'冬雪系列'}
  for (const rows of [[a,b,c],[c,a,b]]) {
    const r=run(rows)
    assert.equal(r.changes.filter(x=>x.kind==='create').length,2)
    assert.equal(r.matches.find(x=>x.doc.url===b.url).decision,'ambiguous')
  }
})

test('不同渠道的预告和正式发布可按同一商品优惠归场，不推导活动期',()=>{
  const post=(id,name,priceText='59.9元')=>incoming({url:'https://'+id+'.example/1',market:'unknown',
    products:[{name,priceText,limits:['会员凭券'],method:'购买',refs:[1]}],
    events:[{kind:'sale',scope:name,raw:'12/11-12/16',date:null,refs:[1]}]})
  const a=post('a','联名全家桶'),b=post('b','快乐全家桶')
  b.launched=true
  const [change]=planActivities([a,b],v2Snapshot([])).changes
  assert.equal(change.sources.length,2)
  assert.equal(change.filled.url,b.url)
  assert.equal(change.filled.end_date,undefined)
  const history=v2Snapshot([{id:1,url:a.url,brand:'新雨茶馆',ip_name:'风灯邮局'}])
  history.relations.collab_sources.push({collab_id:1,original_url:a.url,published_on:a.date,evidence:{offers:offerKeys(a.scene)}})
  assert.equal(planActivities([b],history).matches[0].decision,'same')
  assert.ok(planActivities([a,post('b','快乐全家桶','29元')],v2Snapshot([])).changes.every(c=>c.sources.length<=1))
})
// ──────────────────────────────────────────────────────────────────────

test('B6 · 多维度候选检索：主链接、参与方集合、子集、主题、波次、商品均可召回', () => {
  const snap = v2Snapshot([
    { id: 1, url: 'https://socialbeta.com/campaign/101', title: '新雨茶馆 × 《风灯邮局》冬雪系列联名', brand: '新雨茶馆', ip_name: '风灯邮局', theme: '冬雪系列', wave: null, products: ['陶瓷杯'] },
    { id: 2, url: 'https://socialbeta.com/campaign/102', title: '新雨茶馆 × 《风灯邮局》夏日系列联名', brand: '新雨茶馆', ip_name: '风灯邮局', theme: '夏日系列', wave: '第二弹', products: ['背包'] },
  ])
  const idx = buildCandidateIndex(snap)
  assert.equal(idx.v2, true)
  assert.equal(idx.activities.size, 2)

  const u = incoming({ url: 'https://socialbeta.com/campaign/999', theme: '冬雪系列', products: ['陶瓷杯'] })
  u.parties = resolveParties(u.scene, idx)
  const byTheme = retrieveCandidates(u, idx)
  assert.ok(byTheme.some(c => c.collab_id === 1 && c.why.includes('主题')))
  // 主链接命中
  const byUrlU = incoming({ url: 'https://socialbeta.com/campaign/101' }); byUrlU.parties = resolveParties(byUrlU.scene, idx)
  const byUrl = retrieveCandidates(byUrlU, idx)
  assert.ok(byUrl.some(c => c.collab_id === 1 && c.why.includes('主链接或关联链接')))
  // 参与方集合命中（两个活动同组合）
  const bySetU = incoming({ url: 'https://x.example/1' }); bySetU.parties = resolveParties(bySetU.scene, idx)
  const bySet = retrieveCandidates(bySetU, idx)
  assert.deepEqual(bySet.map(c => c.collab_id).sort(), [1, 2])
  // 商品命中
  const byProdU = incoming({ url: 'https://x.example/2', products: ['背包'] }); byProdU.parties = resolveParties(byProdU.scene, idx)
  const byProd = retrieveCandidates(byProdU, idx)
  assert.ok(byProd.some(c => c.collab_id === 2 && c.why.includes('商品')))
})

test('B6 · 参与方反向不改变集合，名称回退可召回 legacy 无实体 ID 的活动', () => {
  const snap = { readAt: '2026-12-20T00:00:00Z', detailsAvailable: true, items: [
    { id: 9, url: 'https://a.example/9', title: '反向标题', brand: '风灯邮局', ip_name: '新雨茶馆',
      region: 'cn', pub_date: '2026-12-01', start_date: null, end_date: null, also_urls: null, collab_type: 'collab', fingerprint: null },
  ], details: [] }
  const idx = buildCandidateIndex(snap)
  const u = incoming({ url: 'https://b.example/1' })
  u.parties = resolveParties(u.scene, idx)
  const c = retrieveCandidates(u, idx)
  assert.ok(c.some(x => x.collab_id === 9), 'legacy 活动应被名称/集合召回')
})

// ──────────────────────────────────────────────────────────────────────
// A21 · 历史活动召回
// ──────────────────────────────────────────────────────────────────────

test('A21 · 带同场依据时命中旧活动，保留旧 ID 和主链接，来源只加一次', () => {
  const snap = v2Snapshot([
    { id: 176, url: 'https://www.scla.com.cn/Cn/Index/pageView/catid/18/id/4826/ip/13.html',
      title: '小杨生煎 x 新世纪福音战士 使徒“煎”灭计划！', brand: '小杨生煎', ip_name: '新世纪福音战士',
      theme: '使徒“煎”灭计划' },
  ])
  const mk = () => incoming({ url: 'https://www.scla.com.cn/Cn/Index/pageView/catid/18/id/9999/ip/13.html',
    brand: '小杨生煎', ip: '新世纪福音战士', theme: '使徒“煎”灭计划', products: ['联名生煎套餐'] })
  const r = planActivities([mk()], snap, { now: Date.now(), batch: 'b1' })
  assert.equal(r.matches[0].decision, 'same')
  assert.equal(r.matches[0].target, 176)
  const change = r.changes.find(c => c.target === 176)
  assert.equal(change.kind, 'append')
  assert.ok(change.actions.includes('append_source'))
  assert.equal(change.before.url, 'https://www.scla.com.cn/Cn/Index/pageView/catid/18/id/4826/ip/13.html')
  // 再重放同一 incoming：来源去重，不重复追加。
  const r2 = planActivities([mk(), mk()], snap, { now: Date.now(), batch: 'b2' })
  const c2 = r2.changes.find(c => c.target === 176)
  assert.equal(c2.sources.length, 1, '同版本来源只加一次')
  assert.equal(r2.matches.filter(m => m.decision === 'same').length, 2)
})

test('A21 · 真实 cloud-snapshot 候选召回：命中 176 与 384，缺 589 不伪造', () => {
  const file = new URL('../../data/cloud-snapshot.json', import.meta.url)
  if (!existsSync(file)) { test.skip && assert.ok(true); return }
  const snap = JSON.parse(readFileSync(file, 'utf8'))
  const idx = buildCandidateIndex(snap)
  // 176 = 小杨生煎 × 新世纪福音战士；384 = 逆战未来 × 灵笼。
  const hit176 = incoming({ url: 'https://www.scla.com.cn/Cn/Index/pageView/catid/16/id/1121/ip/13.html',
    brand: '小杨生煎', ip: '新世纪福音战士' })
  hit176.parties = resolveParties(hit176.scene, idx)
  assert.ok(retrieveCandidates(hit176, idx).some(c => c.collab_id === 176), '召回 176')
  const hit384 = incoming({ url: 'https://ol.gamersky.com/news/202612/2271459.shtml',
    brand: '逆战未来', ip: '灵笼' })
  hit384.parties = resolveParties(hit384.scene, idx)
  assert.ok(retrieveCandidates(hit384, idx).some(c => c.collab_id === 384), '召回 384')
  // 589 不在快照：不伪造。
  assert.equal(idx.activities.has(589), false)
})

// ──────────────────────────────────────────────────────────────────────
// A22 · 同企划不同商品
// ──────────────────────────────────────────────────────────────────────

test('A22 · 同企划不同商品：同场追加商品，不同场分别建立，证据不足待比', () => {
  // 历史活动：ROG × 影之刃零，主板（主题「影境江湖」）。
  const snap = v2Snapshot([
    { id: 589, url: 'https://www.gamersky.com/hardware/202610/2237297.shtml',
      title: 'ROG×影之刃零联名主板开售', brand: 'ROG', ip_name: '影之刃零', theme: '影境江湖', products: ['联名主板'] },
  ])
  // 主板预约：同一商品（主板）+ 同主题 → 同场追加来源（预约不是新商品，只加来源/补动作）。
  const reserve = incoming({ url: 'https://a.example/reserve', brand: 'ROG', ip: '影之刃零',
    theme: '影境江湖', products: ['联名主板'] })
  const rReserve = planActivities([reserve], snap, { batch: 'a22' })
  assert.equal(rReserve.matches[0].decision, 'same')
  assert.equal(rReserve.matches[0].target, 589)

  // 主机：不同商品（主机≠主板），但同主题 → 需看是否有共同企划依据。
  // 商品严格匹配不串价：主机价不挂主板。这里主机是不同商品，若主题一致仍判同场但商品独立追加。
  const host = incoming({ url: 'https://a.example/host', brand: 'ROG', ip: '影之刃零',
    theme: '影境江湖', products: ['联名主机'] })
  const rHost = planActivities([host], snap, { batch: 'a22b' })
  assert.equal(rHost.matches[0].decision, 'same') // 同主题同组合 → 同场
  const hostChange = rHost.changes.find(c => c.target === 589)
  assert.deepEqual(hostChange.products.map(p => p.name), ['联名主机']) // 主机独立追加，不挂主板价

  // 独立企划：不同主题 → 分场（distinct）。
  const other = incoming({ url: 'https://a.example/other', brand: 'ROG', ip: '影之刃零', theme: '暗影系列' })
  const rOther = planActivities([other], snap, { batch: 'a22c' })
  assert.equal(rOther.matches[0].decision, 'distinct')
  assert.equal(rOther.changes.find(c => c.kind === 'split')?.parent, 589)
})

test('A22 · 证据不足（同组合但无主题/波次/商品）→ ambiguous，不自动合并', () => {
  const snap = v2Snapshot([
    { id: 1, url: 'https://a.example/1', title: '甲 × 乙', brand: '甲', ip_name: '乙', theme: '星河企划' },
  ])
  const u = incoming({ url: 'https://a.example/2', brand: '甲', ip: '乙', theme: null })
  const r = planActivities([u], snap, { batch: 'a22d' })
  assert.equal(r.matches[0].decision, 'ambiguous')
  assert.equal(r.changes.find(c => c.target === 1)?.kind, 'hold')
})

// ──────────────────────────────────────────────────────────────────────
// A23 · 不同波次与市场
// ──────────────────────────────────────────────────────────────────────

test('A23 · 第一波/第二波、不同市场明确分场，三方缺一方待比', () => {
  const snap = v2Snapshot([
    { id: 1, url: 'https://a.example/1', title: 'EXO × 泡泡玛特 第一弹', brand: '泡泡玛特', ip_name: 'EXO', theme: '星河企划', wave: '第一弹' },
  ])
  // 第二弹 vs 第一弹 → distinct。
  const wave2 = incoming({ url: 'https://a.example/w2', brand: '泡泡玛特', ip: 'EXO', theme: '星河企划', wave: '第二弹' })
  const rWave = planActivities([wave2], snap, { batch: 'a23' })
  assert.equal(rWave.matches[0].decision, 'distinct')
  assert.match(rWave.matches[0].hit.join(','), /波次/)

  // 日本限定（overseas）vs 国内活动（cn）→ distinct。
  const jp = incoming({ url: 'https://a.example/jp', brand: '泡泡玛特', ip: 'EXO', theme: '星河企划', wave: '第一弹', market: 'overseas' })
  const rJp = planActivities([jp], snap, { batch: 'a23b' })
  assert.equal(rJp.matches[0].decision, 'distinct')
  assert.match(rJp.matches[0].hit.join(','), /市场/)

  // 同组合不同年度企划：theme 不同 → distinct。
  const year = incoming({ url: 'https://a.example/y', brand: '泡泡玛特', ip: 'EXO', theme: '2027 年度企划', wave: '第一弹' })
  const rYear = planActivities([year], snap, { batch: 'a23c' })
  assert.equal(rYear.matches[0].decision, 'distinct')

  // 三方缺一方：incoming 只有 EXO（缺泡泡玛特）→ 子集召回 → ambiguous，不合并。
  const partial = { url: 'https://a.example/p', date: '2026-12-20', docId: 'd1', version: 'v1',
    fragmentId: 's1', admitted: true,
    scene: { type: 'collab', participants: [{ name: 'EXO', role: 'ip' }], announcement: 'claimed',
      theme: { text: '星河企划' }, wave: '第一弹', market: 'cn', products: [], events: [], conflicts: [] },
    base: null }
  const rPart = planActivities([partial], snap, { batch: 'a23d' })
  assert.equal(rPart.matches[0].decision, 'ambiguous')
})

// ──────────────────────────────────────────────────────────────────────
// A24 · 连续信息补充
// ──────────────────────────────────────────────────────────────────────

test('A24 · 官宣→商品→开售日→门店→延期，始终一个活动，逆序/重复不新增', () => {
  const snap = v2Snapshot([
    { id: 77, url: 'https://brand.example/post/1', title: '新雨茶馆 × 《风灯邮局》冬雪系列联名', brand: '新雨茶馆', ip_name: '风灯邮局', theme: '冬雪系列' },
  ])
  // 依次补充：官宣（无商品）→ 商品 → 开售日 → 门店 → 延期。
  const steps = [
    incoming({ url: 'https://brand.example/post/2', theme: '冬雪系列' }),
    incoming({ url: 'https://media.example/a', theme: '冬雪系列', products: [{ name: '陶瓷杯' }] }),
    incoming({ url: 'https://media.example/b', theme: '冬雪系列', products: [{ name: '陶瓷杯' }], events: [{ kind: 'sale', date: '2026-12-24', raw: '12月24日', scope: '陶瓷杯', refs: [1] }], base: { title: 'x', brand: '新雨茶馆', ip_name: '风灯邮局', region: 'cn', start_date: '2026-12-24', end_date: null } }),
    incoming({ url: 'https://media.example/c', theme: '冬雪系列', products: [{ name: '陶瓷杯', channel: '上海门店' }] }),
    incoming({ url: 'https://brand.example/post/3', theme: '冬雪系列', conflicts: [{ text: '开售延期至 1 月', refs: [1] }] }),
  ]
  // 正序
  const r = planActivities(steps, snap, { batch: 'a24' })
  assert.equal(r.matches.every(m => m.decision === 'same'), true)
  assert.equal(new Set(r.matches.map(m => m.target)).size, 1, '所有补充都指向同一活动 77')
  const change = r.changes.find(c => c.target === 77)
  assert.equal(change.actions.includes('append_source'), true)
  assert.equal(change.actions.includes('append_product'), true)
  assert.equal(change.sources.length, 5, '5 个来源都追加')
  assert.equal(change.products.length, 1, '商品去重为 1（陶瓷杯）')
  // 整改新增断言：同商品逐字段合并 + 延期实际暂停日期补入（顺序无关）。
  assert.equal(change.products[0].channel, '上海门店', '陶瓷杯 channel 逐字段合并，不因商品名去重丢字段')
  assert.equal(change.filled.start_date, undefined, '官方延期后 start_date 不再补入')
  assert.equal(change.conflicts.length, 1, '延期依据保留在 conflicts')
  assert.equal(change.actions.includes('fill_field'), false, '日期已暂停，无 fill_field')
  assert.ok(change.paused?.dates, '日期补入被标记为暂停')
  // 逆序：结果稳定（同一活动 ID），字段同样一致。
  const rRev = planActivities([...steps].reverse(), snap, { batch: 'a24rev' })
  assert.equal(new Set(rRev.matches.map(m => m.target)).size, 1)
  const rRevChange = rRev.changes.find(c => c.target === 77)
  assert.equal(rRevChange.sources.length, 5)
  assert.equal(rRevChange.products[0].channel, '上海门店', '逆序下商品字段仍一致')
  assert.equal(rRevChange.filled.start_date, undefined, '逆序下延期仍暂停日期')
  // 重复重放：不新增活动，来源/商品增量为零。
  const rDup = planActivities([...steps, ...steps], snap, { batch: 'a24dup' })
  assert.equal(rDup.changes.some(c => c.kind === 'create'), false)
  assert.equal(rDup.changes.find(c => c.target === 77).sources.length, 5, '重复重放来源仍为 5')
})

// ──────────────────────────────────────────────────────────────────────
// A25 · 改稿、补证与冲突
// ──────────────────────────────────────────────────────────────────────

test('A25 · 同 URL 改文、官方更正与撤回产生 review_change，不覆盖历史事实', () => {
  const snap = v2Snapshot([
    { id: 5, url: 'https://brand.example/post/9', title: '新雨茶馆 × 《风灯邮局》冬雪系列联名', brand: '新雨茶馆', ip_name: '风灯邮局', theme: '冬雪系列', start_date: '2026-12-24' },
  ])
  // 撤回：同 URL 出现撤回 → review_change。
  const withdrawn = incoming({ url: 'https://brand.example/post/9', theme: '冬雪系列', announcement: 'withdrawn' })
  const rW = planActivities([withdrawn], snap, { batch: 'a25' })
  assert.equal(rW.matches[0].decision, 'review_change')
  assert.equal(rW.changes.find(c => c.target === 5)?.kind, 'review_change')

  // 传闻（未证实）：同 URL → recheck，不污染历史。
  const rumor = incoming({ url: 'https://brand.example/post/9', theme: '冬雪系列', announcement: 'unconfirmed', type: 'rumor' })
  const rR = planActivities([rumor], snap, { batch: 'a25b' })
  assert.equal(rR.matches[0].decision, 'recheck')
  assert.equal(rR.changes.some(c => c.kind === 'create'), false)
  assert.equal(rR.changes.some(c => c.kind === 'append'), false)

  // 官方更正（conflicts 非空）→ review_change。
  const corrected = incoming({ url: 'https://brand.example/post/9', theme: '冬雪系列', conflicts: [{ text: '开售日更正为 1 月', refs: [1] }] })
  const rC = planActivities([corrected], snap, { batch: 'a25c' })
  assert.equal(rC.matches[0].decision, 'review_change')
})

test('A25 · 非传递合并：A~B 似同、B~C 似同，但 A 与 C 冲突时不合成一场', () => {
  // 历史 A（第一弹）、B（第二弹）、C（第三弹）各自独立；incoming 与 A 同波次、与 B 主题同。
  const snap = v2Snapshot([
    { id: 1, url: 'https://a.example/a', title: '甲 × 乙 第一弹', brand: '甲', ip_name: '乙', theme: '星河企划', wave: '第一弹' },
    { id: 2, url: 'https://a.example/b', title: '甲 × 乙 第二弹', brand: '甲', ip_name: '乙', theme: '星河企划', wave: '第二弹' },
    { id: 3, url: 'https://a.example/c', title: '甲 × 乙 第三弹', brand: '甲', ip_name: '乙', theme: '星河企划', wave: '第三弹' },
  ])
  // incoming 第一弹：只 match A（波次一致），不因主题同而合并到 B/C。
  const u = incoming({ url: 'https://x.example/1', brand: '甲', ip: '乙', theme: '星河企划', wave: '第一弹' })
  const r = planActivities([u], snap, { batch: 'a25d' })
  const sameTargets = r.matches.filter(m => m.decision === 'same').map(m => m.target)
  assert.deepEqual(sameTargets, [1], '只合并到第一弹，不传递到第二/三弹')
})

test('A25 · 市场待核后官方补证可重新同场；低等级/空字段不覆盖可靠事实', () => {
  const snap = v2Snapshot([
    { id: 6, url: 'https://brand.example/post/6', title: '甲 × 乙', brand: '甲', ip_name: '乙', theme: '星河企划', market: 'cn', start_date: '2026-12-24' },
  ])
  // 官方补证：同场 + 同主题 → same，补充来源，不覆盖已有 start_date。
  const supplement = incoming({ url: 'https://brand.example/post/7', brand: '甲', ip: '乙', theme: '星河企划', events: [{ kind: 'sale', date: '2027-01-10', raw: '1月10日', scope: '徽章', refs: [1] }], base: { title: 'x', brand: '甲', ip_name: '乙', region: 'cn', start_date: '2027-01-10', end_date: null } })
  const r = planActivities([supplement], snap, { batch: 'a25e' })
  assert.equal(r.matches[0].decision, 'same')
  const change = r.changes.find(c => c.target === 6)
  assert.equal(change.filled.start_date, undefined, '已有 start_date 不被覆盖')
  // 空字段不覆盖：incoming 无 region/start_date 时，不产生 filled 覆盖。
  const empty = incoming({ url: 'https://brand.example/post/8', brand: '甲', ip: '乙', theme: '星河企划' })
  const rEmpty = planActivities([empty], snap, { batch: 'a25f' })
  const cEmpty = rEmpty.changes.find(c => c.target === 6)
  assert.equal(cEmpty.filled.start_date, undefined)
})

// ──────────────────────────────────────────────────────────────────────
// 同文多片段与换序、跨日
// ──────────────────────────────────────────────────────────────────────

test('B6 · 同文多片段分别核验，换序与跨日结果稳定', () => {
  const snap = v2Snapshot([
    { id: 10, url: 'https://a.example/10', title: '甲 × 乙 第一弹', brand: '甲', ip_name: '乙', theme: '星河企划', wave: '第一弹' },
  ])
  const s1 = { ...incoming({ url: 'https://a.example/multi', brand: '甲', ip: '乙', theme: '星河企划', wave: '第一弹' }), fragmentId: 's1' }
  const s2 = { ...incoming({ url: 'https://a.example/multi', brand: '甲', ip: '乙', theme: '星河企划', wave: '第二弹' }), fragmentId: 's3' }
  const r1 = planActivities([s1, s2], snap, { batch: 'multi' })
  const r2 = planActivities([s2, s1], snap, { batch: 'multi' })
  assert.equal(r1.matches.find(m => m.doc.fragmentId === 's1').decision, 'same')
  assert.equal(r1.matches.find(m => m.doc.fragmentId === 's3').decision, 'distinct')
  assert.equal(r2.matches.find(m => m.doc.fragmentId === 's3').decision, 'distinct')
  assert.equal(r2.matches.find(m => m.doc.fragmentId === 's1').decision, 'same')
})

// ──────────────────────────────────────────────────────────────────────
// collectIncoming 接入（从 admission + input 构造）
// ──────────────────────────────────────────────────────────────────────

test('B6 · collectIncoming 从准入产物构造场次单元，含 admitted 与 skip 状态', () => {
  const scene = { type: 'collab', fragmentId: 's1',
    participants: [{ name: '甲', role: 'brand' }, { name: '乙', role: 'ip' }],
    announcement: 'claimed', theme: null, wave: null, market: 'cn', products: [], events: [], conflicts: [] }
  const input = { batch: 'b', items: [{ url: 'https://a.example/1', date: '2026-12-20',
    recognition: { status: 'recognized', docId: 'd1', version: 'v1', results: [scene] } }] }
  const admission = { items: [{ base: { url: 'https://a.example/1', start_date: '2026-12-24' }, startScope: '陶瓷杯' }], skipped: [] }
  const inc = collectIncoming({ input, admission, pool: {} })
  assert.equal(inc.length, 1)
  assert.equal(inc[0].admitted, true)
  assert.equal(inc[0].base.start_date, '2026-12-24')
  // skip 场景
  const skip = collectIncoming({ input, admission: { items: [], skipped: [{ url: 'https://a.example/1', reason: '缺依据' }] }, pool: {} })
  assert.equal(skip[0].admitted, false)
  assert.equal(skip[0].skipReason, '缺依据')
})

test('B6 · makeMatch 从准入与快照生成 matches/changes（接入 pipeline）', async () => {
  const { makeMatch } = await import('../pipeline.mjs')
  const before = v2Snapshot([
    { id: 77, url: 'https://brand.example/post/1', title: '新雨茶馆 × 《风灯邮局》冬雪系列联名', brand: '新雨茶馆', ip_name: '风灯邮局', theme: '冬雪系列' },
  ])
  const scene = { type: 'collab', fragmentId: 's1',
    participants: [{ name: '新雨茶馆', role: 'brand', refs: [1] }, { name: '风灯邮局', role: 'ip', refs: [1] }],
    announcement: 'claimed', theme: { text: '冬雪系列', refs: [1] }, wave: null, market: 'cn',
    products: [{ name: '陶瓷杯', refs: [1] }], events: [], conflicts: [] }
  const input = { batch: '2026-12-20-x', items: [{ url: 'https://media.example/a', date: '2026-12-20',
    body: '新雨茶馆携手风灯邮局推出冬雪系列联名陶瓷杯。',
    recognition: { status: 'recognized', docId: 'd1', version: 'v1', results: [scene] } }] }
  const admission = { items: [{ base: { url: 'https://media.example/a', brand: '新雨茶馆', ip_name: '风灯邮局', region: 'cn' } }], skipped: [] }
  const { matches, changes } = makeMatch({ input, admission, pool: {}, before }, Date.parse('2026-12-20T12:00:00Z'))
  assert.equal(matches[0].decision, 'same')
  assert.equal(matches[0].target, 77)
  assert.ok(changes.some(c => c.target === 77 && c.actions.includes('append_source')))
  const missing = makeMatch({ input: { ...input, items: [{ ...input.items[0], body: '' }] }, admission, before })
  assert.equal(missing.matches[0].decision, 'hold')
  assert.ok(!missing.changes.some(c => c.kind === 'append'))
})

// ──────────────────────────────────────────────────────────────────────
// 日采完整流程接入：scan → recognize → plan 后输出 matches.json / changes.json
// ──────────────────────────────────────────────────────────────────────

test('B6 · 日采 plan 流程写入 matches/changes，历史活动被召回为候选', async () => {
  const { execute } = await import('../daily.mjs')
  const { discover } = await import('../discover.mjs')
  const { fingerprint } = await import('../../src/collect.js')

  const date = '2026-12-20', checkedAt = date + 'T12:00:00Z', now = Date.parse(checkedAt)
  const site = 'https://socialbeta.com/campaign/'
  const sourceId = 'socialbeta-index'
  // v1 历史活动：新雨茶馆 × 风灯邮局（仅有标题/双方，无结构化主题）。
  const legacyRow = {
    id: 1, url: site + '99999', title: '新雨茶馆 × 《风灯邮局》冬雪系列联名', brand: '新雨茶馆', ip_name: '风灯邮局',
    source: 'SocialBeta', pub_date: '2026-12-01', region: 'cn', category: 'toy', brand_track: null,
    collab_type: 'collab', completeness: 5, product: null, start_date: null, end_date: null,
    date_source: null, phase: null, image_url: null, also_urls: null, also_sources: null,
    created_at: '2026-12-01T00:00:00Z', region_scope: null, cities: null, channels: null,
    last_verified_at: null, tier: 'archive',
  }
  legacyRow.fingerprint = fingerprint({ ...legacyRow, date: legacyRow.pub_date })
  const before = { readAt: checkedAt, items: [legacyRow], detailsAvailable: true, details: [] }

  // 新报道：同组合 + 主题（识别为 claimed，主题「冬雪系列」）。
  const newUrl = site + '10001'
  const title = '新雨茶馆 × 《风灯邮局》冬雪系列第二波官宣'
  const body = '新雨茶馆今日官宣携手《风灯邮局》推出冬雪系列第二波。该系列将于上海门店开售。'
  const data = {
    'ledger.json': { _meta: { historicalReserved: 488440 } },
    'deepseek.json': { collect: true, recognition: { titles: [sourceId], bodies: [sourceId] } },
  }
  const storage = { read: (k, f) => structuredClone(data[k] ?? f), save: (k, v) => { data[k] = JSON.parse(JSON.stringify(v)) } }
  const listing = '<li><div class="tit"><a href="' + newUrl + '">' + title + '</a></div><div class="date">' + date + '</div></li>'
  const read = async url => {
    if (url === site.slice(0, -1)) return listing
    if (url === newUrl) return '<title>' + title + '｜SocialBeta</title><div class="info_cam">' + date + '</div>' +
      '<div class="cont_cam"><div class="content">' + body + '</div></div>'
    throw Error('无法取得页面')
  }
  let batch
  const clock = () => now
  const collect = opts => discover({ ...opts, sourceIds: [sourceId], read, delayMs: 0 })
  const model = { key: () => 'fake', send: async (_, p) => {
    if (!p) return 2000000   // 余额查询，返回足够余额
    const request = JSON.parse(p)
    const input = JSON.parse(request.messages[1].content)
    // 标题返回 claimed，正文返回结构化场次。
    const object = input.stage === 'title'
      ? { schemaVersion: 1, stage: 'title', results: input.documents.map(d => ({ docId: d.docId, type: 'collab', participants: [{ name: '新雨茶馆', role: 'brand', refs: [0] }, { name: '风灯邮局', role: 'ip', refs: [0] }], announcement: 'claimed', market: 'cn', needsBody: true, missing: [] })) }
      : { schemaVersion: 1, stage: 'body', results: input.documents.map(d => ({ docId: d.docId, fragmentId: 's1', type: 'collab', participants: [{ name: '新雨茶馆', role: 'brand', refs: [1] }, { name: '风灯邮局', role: 'ip', refs: [1] }], announcement: 'claimed', issuer: { name: '新雨茶馆', refs: [1] }, theme: { text: '冬雪系列', refs: [1] }, wave: '第二波', market: 'cn', marketEvidence: [{ scope: '上海门店', refs: [2] }], products: [], events: [], conflicts: [], missing: [] })) }
    return { usage: { input: 100, hit: 0, output: 50 }, rows: [object] }
  } }
  const run = (mode, ...extra) => execute(['--' + mode, '--batch', batch, ...extra], { storage, clock, collect, readArticle: read, delayMs: 0, model, load: () => before })
  batch = date + '-b6int'
  await run('scan', '--managed', 'x')
  await run('recognize')
  const plan = await run('plan')
  assert.equal(typeof plan.planned, 'number')
  const matches = data['daily/' + batch + '/matches.json']
  const changes = data['daily/' + batch + '/changes.json']
  assert.ok(Array.isArray(matches), 'matches.json 已写入')
  assert.ok(Array.isArray(changes), 'changes.json 已写入')
  // 历史活动 id=1 被召回为候选（v1 仅有标题，判 ambiguous 或 distinct，不误合）。
  const m = matches.find(x => x.doc.url === newUrl)
  assert.ok(m, '新稿有匹配记录')
  assert.ok(m.candidates.some(c => c.collab_id === 1), '召回历史活动 id=1')
})

// ──────────────────────────────────────────────────────────────────────
// B6 整改 · 问题一：未通过证据核实的内容不生成新建/补充动作
// ──────────────────────────────────────────────────────────────────────

test('B6整改 · 证据不足的已确认内容 → hold，不生成 create/append（区分证据不足与旧查重）', () => {
  const snap = v2Snapshot([])
  const scene = { type: 'collab', fragmentId: 's1',
    participants: [{ name: '新雨茶馆', role: 'brand' }, { name: '风灯邮局', role: 'ip' }],
    announcement: 'claimed', theme: null, wave: null, market: 'cn', products: [], events: [], conflicts: [] }
  const input = { batch: 'b', items: [{ url: 'https://lead.example/1', date: '2026-12-20',
    recognition: { status: 'recognized', docId: 'd1', version: 'v1', results: [scene] } }] }
  // 渠道账号 / 线索账号 / 市场待核：admission 拒绝，证据不足 → 不建新、不补充。
  for (const reason of ['渠道上新，须补品牌或版权方依据', '缺本日核实的一手依据、双方或活动市场', '本场市场待核']) {
    const admission = { items: [], skipped: [{ url: 'https://lead.example/1', reason }] }
    const inc = collectIncoming({ input, admission, pool: {} })
    assert.equal(inc[0].admitted, false, reason)
    const r = planActivities(inc, snap, { batch: 'p1' })
    assert.equal(r.matches[0].decision, 'hold', reason)
    assert.equal(r.matches[0].admitted, false)
    assert.equal(r.matches[0].needsReview[0], reason, '保留待核原因')
    assert.equal(r.changes.some(c => c.kind === 'create'), false, '不生成 create')
    assert.equal(r.changes.some(c => c.kind === 'append'), false, '不生成 append')
  }
})

test('B6整改 · 旧查重跳过（重复或同组合待比）不拦截真实历史补充', () => {
  const snap = v2Snapshot([
    { id: 77, url: 'https://brand.example/post/1', title: '新雨茶馆 × 《风灯邮局》冬雪系列联名', brand: '新雨茶馆', ip_name: '风灯邮局', theme: '冬雪系列' },
  ])
  const scene = { type: 'collab', fragmentId: 's1',
    participants: [{ name: '新雨茶馆', role: 'brand' }, { name: '风灯邮局', role: 'ip' }],
    announcement: 'claimed', theme: { text: '冬雪系列' }, wave: null, market: 'cn',
    products: [{ name: '陶瓷杯' }], events: [], conflicts: [] }
  const input = { batch: 'b', items: [{ url: 'https://media.example/a', date: '2026-12-20',
    recognition: { status: 'recognized', docId: 'd1', version: 'v1', results: [scene] } }] }
  const admission = { items: [], skipped: [{ url: 'https://media.example/a', reason: '重复或同组合待比' }] }
  const inc = collectIncoming({ input, admission, pool: {} })
  const r = planActivities(inc, snap, { batch: 'p1b' })
  assert.equal(r.matches[0].decision, 'same', '旧查重跳过不影响同场补充')
  assert.equal(r.matches[0].target, 77)
  const change = r.changes.find(c => c.target === 77)
  assert.equal(change.kind, 'append')
  assert.ok(change.actions.includes('append_source'))
  assert.ok(change.actions.includes('append_product'))
})

test('B6整改 · makeMatch（pipeline 入口）证据不足不生成 create', async () => {
  const { makeMatch } = await import('../pipeline.mjs')
  const before = v2Snapshot([])
  const scene = { type: 'collab', fragmentId: 's1',
    participants: [{ name: '新雨茶馆', role: 'brand' }, { name: '风灯邮局', role: 'ip' }],
    announcement: 'claimed', theme: null, wave: null, market: 'cn', products: [], events: [], conflicts: [] }
  const input = { batch: '2026-12-20-x', items: [{ url: 'https://lead.example/1', date: '2026-12-20',
    recognition: { status: 'recognized', docId: 'd1', version: 'v1', results: [scene] } }] }
  const admission = { items: [], skipped: [{ url: 'https://lead.example/1', reason: '本场市场待核' }] }
  const { matches, changes } = makeMatch({ input, admission, pool: {}, before }, Date.parse('2026-12-20T12:00:00Z'))
  assert.equal(matches[0].decision, 'hold')
  assert.equal(matches[0].admitted, false)
  assert.equal(changes.some(c => c.kind === 'create'), false)
})

// ──────────────────────────────────────────────────────────────────────
// B6 整改 · 问题二：同批国内与海外不误合
// ──────────────────────────────────────────────────────────────────────

test('B6整改 · 同批国内与海外公告分别建档，正序/逆序/重复结果一致', () => {
  const snap = v2Snapshot([])
  const mkCn = () => incoming({ url: 'https://brand.example/cn', brand: '泡泡玛特', ip: '星屿邮局', theme: '联名合作', market: 'cn' })
  const mkOverseas = () => incoming({ url: 'https://brand.example/jp', brand: '泡泡玛特', ip: '星屿邮局', theme: '联名合作', market: 'overseas' })

  const r = planActivities([mkCn(), mkOverseas()], snap, { batch: 'p2' })
  const creates = r.changes.filter(c => c.kind === 'create')
  assert.equal(creates.length, 2, '国内与海外两份独立建档')
  const byMarket = new Map(creates.map(c => [c.filled.market, c]))
  assert.equal(byMarket.get('cn').filled.region, 'cn')
  assert.equal(byMarket.get('cn').filled.url, 'https://brand.example/cn')
  assert.equal(byMarket.get('overseas').filled.region, 'overseas')
  assert.equal(byMarket.get('overseas').filled.url, 'https://brand.example/jp')

  // 逆序：主链接/市场/地区各自对应，不随输入顺序翻转。
  const rRev = planActivities([mkOverseas(), mkCn()], snap, { batch: 'p2rev' })
  const revByMarket = new Map(rRev.changes.filter(c => c.kind === 'create').map(c => [c.filled.market, c]))
  assert.equal(revByMarket.get('cn').filled.url, 'https://brand.example/cn')
  assert.equal(revByMarket.get('cn').filled.region, 'cn')
  assert.equal(revByMarket.get('overseas').filled.url, 'https://brand.example/jp')
  assert.equal(revByMarket.get('overseas').filled.region, 'overseas')

  // 重复输入：仍两份，不因重复翻倍。
  const rDup = planActivities([mkCn(), mkOverseas(), mkCn(), mkOverseas()], snap, { batch: 'p2dup' })
  assert.equal(rDup.changes.filter(c => c.kind === 'create').length, 2, '重复输入仍两份')
})

test('B6整改 · 同批多篇指向同一新活动只生成一份合并建档', () => {
  const snap = v2Snapshot([])
  const a = incoming({ url: 'https://brand.example/1', brand: '泡泡玛特', ip: '星屿邮局', theme: '联名合作', market: 'cn', products: ['盲盒'] })
  const b = incoming({ url: 'https://media.example/2', brand: '泡泡玛特', ip: '星屿邮局', theme: '联名合作', market: 'cn' })
  const r = planActivities([a, b], snap, { batch: 'p2b' })
  const creates = r.changes.filter(c => c.kind === 'create')
  assert.equal(creates.length, 1, '同场多篇合并为一份建档')
  assert.equal(creates[0].sources.length, 2, '两份来源都保留')
  assert.deepEqual(creates[0].products.map(p => p.name), ['盲盒'])
})

// ──────────────────────────────────────────────────────────────────────
// B6 整改 · 问题三：多历史候选不随意选中
// ──────────────────────────────────────────────────────────────────────

test('B6整改 · 多历史候选缺少区分依据 → ambiguous，补充波次后正确归属', () => {
  const snap = v2Snapshot([
    { id: 77, url: 'https://a.example/77', title: '新雨茶馆 × 风灯邮局 冬雪系列 第一弹', brand: '新雨茶馆', ip_name: '风灯邮局', theme: '冬雪系列', wave: '第一弹' },
    { id: 78, url: 'https://a.example/78', title: '新雨茶馆 × 风灯邮局 冬雪系列 第二弹', brand: '新雨茶馆', ip_name: '风灯邮局', theme: '冬雪系列', wave: '第二弹' },
  ])
  // 只说明冬雪系列陶瓷杯 29 元，未说明哪一弹 → ambiguous，不自动合并。
  const u = incoming({ url: 'https://media.example/x', brand: '新雨茶馆', ip: '风灯邮局', theme: '冬雪系列', products: [{ name: '陶瓷杯', priceText: '29元' }] })
  const r = planActivities([u], snap, { batch: 'p3' })
  assert.equal(r.matches[0].decision, 'ambiguous')
  assert.deepEqual(r.matches[0].candidateIds, [77, 78], '保留所有候选 ID')
  assert.equal(r.changes.filter(c => c.kind === 'create' || c.kind === 'append').length, 0, '不建新也不合并')
  // 补充明确第二弹证据 → 正确命中 78。
  const u2 = incoming({ url: 'https://media.example/y', brand: '新雨茶馆', ip: '风灯邮局', theme: '冬雪系列', wave: '第二弹', products: [{ name: '陶瓷杯', priceText: '29元' }] })
  const r2 = planActivities([u2], snap, { batch: 'p3b' })
  assert.equal(r2.matches[0].decision, 'same')
  assert.equal(r2.matches[0].target, 78)
})

// ──────────────────────────────────────────────────────────────────────
// B6 整改 · 问题五（合成快照）：跨日重放 unchanged、同 URL 改稿记录新版本
// ──────────────────────────────────────────────────────────────────────

test('B6整改 · 同版本重放 unchanged（零增量），改稿新版本记录新来源', () => {
  const ea = hash(['brand', '新雨茶馆', '']), eb = hash(['ip', '风灯邮局', ''])
  const url = 'https://brand.example/post/1'
  const v1 = hash(['v1'])
  const snap = {
    schemaVersion: 2, access: 'management', readAt: '2026-12-20T00:00:00Z', detailsAvailable: true,
    items: [{ id: 1, url, title: '新雨茶馆 × 《风灯邮局》冬雪系列联名', brand: '新雨茶馆', ip_name: '风灯邮局', region: 'cn', pub_date: '2026-12-01', start_date: null, end_date: null, also_urls: null, collab_type: 'collab', fingerprint: null }],
    details: [],
    relations: {
      entities: [{ entity_id: ea, canonical_name: '新雨茶馆', kind: 'brand', scope: '' }, { entity_id: eb, canonical_name: '风灯邮局', kind: 'ip', scope: '' }],
      entity_aliases: [],
      collection_activities: [{ collab_id: 1, activity_key: 'v2:act1', parent_id: null, theme: '冬雪系列', wave: null, market: 'cn', revision: 1 }],
      collab_participants: [{ collab_id: 1, entity_id: ea, role: 'brand', original_name: '新雨茶馆', position: 1 }, { collab_id: 1, entity_id: eb, role: 'ip', original_name: '风灯邮局', position: 2 }],
      sources: [{ source_id: 's1', normalized_url: url, version: v1 }],
      collab_sources: [{ collab_id: 1, source_id: 's1', fragment_id: 's1', doc_id: 'd1', original_url: url }],
      collab_products: [], collection_operations: [], collection_candidates: [],
    },
  }
  const mk = (version, products = []) => incoming({ url, brand: '新雨茶馆', ip: '风灯邮局', theme: '冬雪系列', products, version })
  // 同版本重放 → unchanged，零增量。
  const r1 = planActivities([mk(v1)], snap, { batch: 'p5' })
  assert.equal(r1.matches[0].decision, 'unchanged')
  assert.equal(r1.changes.length, 0)
  // 新版本 + 商品 → same + append_product + 新版本来源（改稿不丢证据）。
  const v2 = hash(['v2'])
  const r2 = planActivities([mk(v2, [{ name: '陶瓷杯', priceText: '29元' }])], snap, { batch: 'p5b' })
  assert.equal(r2.matches[0].decision, 'same')
  const c = r2.changes.find(x => x.target === 1)
  assert.ok(c.actions.includes('append_product'))
  assert.ok(c.sources.some(s => s.version === v2), '新版本来源被记录')
  assert.equal(c.products[0].priceText, '29元')
})

// ──────────────────────────────────────────────────────────────────────
// B6 整改 · 问题五（PGlite 真实快照）：跨日重放与同 URL 改稿
// ──────────────────────────────────────────────────────────────────────

test('B6整改 · B5 PGlite 内存库跨日重放 unchanged、同URL改稿识别新版本', async (t) => {
  const { PGlite } = await import('@electric-sql/pglite')
  const { planMigration, migrateCollection, collectionSnapshot, rehearseScene } = await import('../collection-migration.mjs')
  const { revision } = await import('../store.mjs')

  const now = Date.parse('2026-12-23T10:00:00Z')
  const sql = name => readFileSync(new URL('../../db/' + name + '.sql', import.meta.url), 'utf8')

  const db = new PGlite()
  t.after(() => db.close())
  const ddl = sql('migration').split('-- 回填：')[0]
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated;
    CREATE TABLE collabs (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, title text NOT NULL, url text NOT NULL UNIQUE,
      brand text, ip_name text, product text, source text, pub_date date, created_at timestamptz DEFAULT '2026-12-01Z',
      category text, region text DEFAULT 'cn', image_url text, collab_type text DEFAULT 'collab', tier text);
    ALTER TABLE collabs ENABLE ROW LEVEL SECURITY;
    GRANT SELECT ON collabs TO anon,authenticated;
    CREATE POLICY public_read ON collabs FOR SELECT TO anon,authenticated USING (true);
    ${ddl} ${sql('details')}`)
  // 旧库需至少一行有效数据，快照校验才通过（字典内实体，迁移可解析）。
  await db.exec(`INSERT INTO collabs(title,url,brand,ip_name,source,pub_date,region,category,collab_type,tier)
    VALUES ('麦当劳 × EVA 联名','https://news.example.org/a','麦当劳','EVA','报社','2026-12-01','cn','toy','collab','archive')`)
  await migrateCollection(db, await planMigration(db, now), now)

  const docId = 'd1'
  const url = 'https://brand.example/post/1'
  const mkDoc = body => ({ docId, title: '麦当劳 × EVA 冬雪系列联名', date: '2026-12-20',
    publisher: '品牌官方', body, url, checkedAt: '2026-12-23T10:00:00Z', sections: [{ fragmentId: 's1' }] })
  const baseScene = { docId, fragmentId: 's1', type: 'collab', announcement: 'claimed',
    issuer: { name: '麦当劳', refs: [1] },
    participants: [{ name: '麦当劳', role: 'brand', refs: [1] }, { name: 'EVA', role: 'ip', refs: [1] }],
    theme: { text: '冬雪系列', refs: [1] }, wave: null, market: 'cn',
    marketEvidence: [{ scope: '上海门店', refs: [2] }], events: [], products: [], conflicts: [], missing: [] }
  const doc = mkDoc('麦当劳官宣携手 EVA 推出冬雪系列联名。上海门店发售。')
  const decision = { kind: 'decision', approved: true, basis: hash([doc, baseScene]), batch: 'b6-p5', activity: '冬雪系列' }
  await rehearseScene(db, await collectionSnapshot(db, now), { doc, scene: baseScene, decision }, now)
  const snap = await collectionSnapshot(db, now)
  const src = snap.relations.sources.find(s => s.normalized_url === url)
  const item = snap.items.find(x => x.url === url)

  // 构造次日 incoming（同 URL、同片段、同版本 → unchanged）。
  const mkIncoming = (version, products = []) => ({
    url, date: '2026-12-23', docId, version, fragmentId: 's1', admitted: true,
    scene: { ...baseScene, products }, base: null,
  })

  const r1 = planActivities([mkIncoming(src.version)], snap, { batch: 'day2' })
  assert.equal(r1.matches[0].decision, 'unchanged')
  assert.equal(r1.changes.length, 0, 'unchanged 零增量')

  // 同 URL 正文增加商品，计算真实新版本 → same + append_product + 新版本来源。
  const newBody = '麦当劳官宣携手 EVA 推出冬雪系列联名。上海门店发售。新增陶瓷杯，售价29元。'
  const newDoc = mkDoc(newBody)
  const newVersion = revision({ ...newDoc, url })
  const newProducts = [{ name: '陶瓷杯', priceText: '29元', channel: '上海门店', method: '购买', limits: [], refs: [3] }]
  const r2 = planActivities([mkIncoming(newVersion, newProducts)], snap, { batch: 'day3' })
  assert.equal(r2.matches[0].decision, 'same')
  assert.equal(r2.matches[0].target, item.id)
  const c2 = r2.changes.find(x => x.target === item.id)
  assert.ok(c2.actions.includes('append_product'))
  assert.ok(c2.sources.some(s => s.version === newVersion), '新版本来源被记录')
  assert.equal(c2.products[0].priceText, '29元')
})

// ──────────────────────────────────────────────────────────────────────
// B6 交接阻断定点修复 · 商品字段跨来源冲突检测
// ──────────────────────────────────────────────────────────────────────

const snap77 = () => v2Snapshot([
  { id: 77, url: 'https://brand.example/post/1', title: '新雨茶馆 × 《风灯邮局》冬雪系列联名', brand: '新雨茶馆', ip_name: '风灯邮局', theme: '冬雪系列' },
])

test('B6交接 · 同商品 29/39 元价格冲突待核，正序逆序结果一致，不取首值', () => {
  const mk29 = () => incoming({ url: 'https://a.example/29', brand: '新雨茶馆', ip: '风灯邮局', theme: '冬雪系列', products: [{ name: '徽章', priceText: '29元', refs: [1] }] })
  const mk39 = () => incoming({ url: 'https://a.example/39', brand: '新雨茶馆', ip: '风灯邮局', theme: '冬雪系列', products: [{ name: '徽章', priceText: '39元', refs: [2] }] })
  const pick = r => r.changes.find(c => c.target === 77).products.find(p => p.name === '徽章')
  const pA = pick(planActivities([mk29(), mk39()], snap77(), { batch: 'jx1a' }))
  const pB = pick(planActivities([mk39(), mk29()], snap77(), { batch: 'jx1b' }))
  for (const p of [pA, pB]) {
    assert.equal(p.priceText, null, '冲突价格不写入有效 priceText')
    assert.ok(p.pending.includes('priceText'), 'priceText 标记待核')
    const c = p.conflicts.find(x => x.field === 'priceText')
    assert.deepEqual(c.values.sort(), ['29元', '39元'], '保留双方价格')
    assert.equal(c.sources.length, 2, '保留两个来源')
    assert.equal(c.refs.length, 2, '保留双方 refs')
  }
  assert.deepEqual(JSON.stringify(pA), JSON.stringify(pB), '顺序无关')
})

test('B6交接 · 同商品不同门店（适用范围明确）分别保留各自价格', () => {
  const sh = incoming({ url: 'https://a.example/sh', brand: '新雨茶馆', ip: '风灯邮局', theme: '冬雪系列', market: 'cn', products: [{ name: '徽章', priceText: '29元', channel: '上海门店' }] })
  const bj = incoming({ url: 'https://a.example/bj', brand: '新雨茶馆', ip: '风灯邮局', theme: '冬雪系列', market: 'cn', products: [{ name: '徽章', priceText: '39元', channel: '北京门店' }] })
  const r = planActivities([sh, bj], snap77(), { batch: 'jx2' })
  const prods = r.changes.find(c => c.target === 77).products.filter(p => p.name === '徽章')
  assert.equal(prods.length, 2, '不同门店分别保留')
  const byChannel = new Map(prods.map(p => [p.channel, p.priceText]))
  assert.equal(byChannel.get('上海门店'), '29元')
  assert.equal(byChannel.get('北京门店'), '39元')
})

test('B6交接 · 同商品渠道冲突且范围不明（market unknown）→ 待核，价格与渠道均不入有效值', () => {
  const a = incoming({ url: 'https://a.example/a', brand: '新雨茶馆', ip: '风灯邮局', theme: '冬雪系列', market: 'unknown', products: [{ name: '徽章', priceText: '29元', channel: '上海门店' }] })
  const b = incoming({ url: 'https://a.example/b', brand: '新雨茶馆', ip: '风灯邮局', theme: '冬雪系列', market: 'unknown', products: [{ name: '徽章', priceText: '39元', channel: '北京门店' }] })
  const r = planActivities([a, b], snap77(), { batch: 'jx3' })
  const p = r.changes.find(c => c.target === 77).products.find(x => x.name === '徽章')
  assert.equal(p.priceText, null)
  assert.equal(p.channel, null)
  assert.ok(p.pending.includes('priceText'))
  assert.ok(p.pending.includes('channel'))
  assert.ok(p.scopeUnclear, '范围不明标记')
  assert.equal(p.conflicts.filter(c => c.field === 'priceText')[0].values.length, 2)
  assert.equal(p.conflicts.filter(c => c.field === 'channel')[0].values.length, 2)
})

test('B6交接 · 无冲突时非空字段正常补全（空价补价、空渠道补渠道）', () => {
  const a = incoming({ url: 'https://a.example/a', brand: '新雨茶馆', ip: '风灯邮局', theme: '冬雪系列', products: [{ name: '徽章', priceText: null, channel: null }] })
  const b = incoming({ url: 'https://a.example/b', brand: '新雨茶馆', ip: '风灯邮局', theme: '冬雪系列', products: [{ name: '徽章', priceText: '29元', channel: '上海门店' }] })
  const r = planActivities([a, b], snap77(), { batch: 'jx4' })
  const p = r.changes.find(c => c.target === 77).products.find(x => x.name === '徽章')
  assert.equal(p.priceText, '29元')
  assert.equal(p.channel, '上海门店')
  assert.equal(p.pending, undefined)
  assert.equal(p.conflicts, undefined)
})

test('B6 版本追溯 · 同址同片段改价，新增、补充和分场均按版本绑定价格与原句', () => {
  const url = 'https://brand.example/post/1'
  const make = (version, priceText, theme) => incoming({ url, version, docId: 'doc-' + version, theme,
    products: [{ name: '徽章', priceText, refs: [1] }] })
  for (const [kind, snap, theme] of [
    ['append', snap77(), '冬雪系列'], ['create', v2Snapshot([]), '冬雪系列'], ['split', snap77(), '夏日系列'],
  ]) {
    // 两个版本的价格都在第 1 句，价格排序与版本相反，不能按数组下标推测出处。
    const a = make('v1', '39元', theme), b = make('v2', '29元', theme)
    const run = rows => planActivities(rows, snap).changes
    const [change] = run([a, b])
    assert.equal(change.kind, kind)
    const [p] = change.products
    const conflict = p.conflicts.find(c => c.field === 'priceText')
    assert.equal(p.priceText, null)
    assert.deepEqual(p.pending, ['priceText'])
    for (const rows of [change.sources, change.basis, p.sources, conflict.sources]) {
      assert.deepEqual(rows.map(s => [s.url, s.version, s.fragmentId]), [[url, 'v1', 's1'], [url, 'v2', 's1']])
    }
    assert.deepEqual(change.basis.map(s => s.docId), ['doc-v1', 'doc-v2'])
    assert.deepEqual(conflict.sources.map(s => [s.version, s.value, s.refs]), [['v1', '39元', [1]], ['v2', '29元', [1]]])
    assert.deepEqual(run([b, a, b]), [change], '换序和同版本重放不改变完整差异')
  }
})

test('B6 版本追溯 · 已交付的 s1 不跳过同文同版本的 s3', () => {
  const snap = snap77(), url = snap.items[0].url
  snap.relations.sources.push({ source_id: 'src', normalized_url: url, version: 'v1' })
  snap.relations.collab_sources.push({ collab_id: 77, source_id: 'src', original_url: url, fragment_id: 's1' })
  const make = fragmentId => incoming({ url, fragmentId, theme: '冬雪系列', products: [{ name: '徽章', refs: [3] }] })
  const result = planActivities([make('s1'), make('s3')], snap)
  assert.deepEqual(result.matches.map(m => m.decision), ['unchanged', 'same'])
  assert.deepEqual(result.changes[0].products[0].sources, [{ url, version: 'v1', fragmentId: 's3' }])
})

test('B6 版本追溯 · 同一片段的两处价格各自保留原句，重复处理不增加来源', () => {
  const row = incoming({ url: 'https://brand.example/post/1', theme: '冬雪系列', products: [
    { name: '徽章', priceText: '39元', refs: [1] }, { name: '徽章', priceText: '29元', refs: [3] },
  ] })
  const [p] = planActivities([row, row], snap77()).changes[0].products
  assert.equal(p.priceText, null)
  assert.equal(p.sources.length, 1)
  assert.deepEqual(p.conflicts[0].sources.map(s => [s.version, s.value, s.refs]),
    [['v1', '29元', [3]], ['v1', '39元', [1]]])
})

test('B6 版本追溯 · 同范围限制不一致时单独待核，缺失或一致的限制仍可补全', () => {
  const make = (version, limits) => incoming({ url: 'https://brand.example/post/1', theme: '冬雪系列', version,
    products: [{ name: '徽章', priceText: '29元', limits, refs: [2] }] })
  const product = rows => planActivities(rows, snap77()).changes[0].products[0]
  const a = make('v1', ['仅线上']), b = make('v2', ['仅线下'])
  const p = product([a, b])
  assert.deepEqual(p, product([b, a, b]))
  assert.equal(p.priceText, '29元')
  assert.deepEqual(p.limits, [])
  assert.deepEqual(p.pending, ['limits'])
  assert.deepEqual(p.conflicts[0].sources.map(s => [s.version, s.value, s.refs]),
    [['v1', ['仅线上'], [2]], ['v2', ['仅线下'], [2]]])
  const valid = product([make('v1', []), make('v2', ['限一件', '仅线上']), make('v3', ['仅线上', '限一件'])])
  assert.deepEqual(valid.limits, ['仅线上', '限一件'])
  assert.equal(valid.pending, undefined)
})

test('R6 型号与系列总览逐一对应，缺依据、异期和境外专场不跟随',()=>{
  const unit=(i,text,options={})=>({...incoming({url:'https://a.example/'+i,market:'unknown',...options}),text})
  const anchor=unit(1,'联名系列包括主板 M8000PROSHINING12345、鼠标、键盘、耳机、显示器和迷你主机。')
  const board=unit(2,'主板 M8000 PRO SHINING12345 开售')
  const kit=unit(3,'显示器、键盘、耳机和鼠标')
  const weak=unit(4,'仅有耳机')
  const old=unit(5,kit.text,{date:'2026-08-01'})
  const market=unit(6,kit.text,{market:'overseas'})
  const rows=[anchor,board,kit,weak,old,market]
  for (const list of [rows,rows.toReversed()]) {
    const group=planActivities(list,v2Snapshot([])).changes.find(c=>c.kind==='create' && c.sources.some(s=>s.url===anchor.url))
    assert.deepEqual(group.sources.map(s=>s.url).sort(),rows.slice(0,3).map(s=>s.url))
  }
})

test('R6 疑似简称只待比，不写入永久别名，角色冲突不能新增重复记录',()=>{
  const a=incoming({url:'https://a.example/1',brand:'星河茶铺'})
  const b=incoming({url:'https://a.example/2',brand:'茶铺'})
  const c=structuredClone(a)
  c.url='https://a.example/3'
  c.scene.participants[0].role='organization'
  for (const item of [b,c]) {
    const result=planActivities([a,item],v2Snapshot([]))
    assert.equal(result.changes.filter(r=>r.kind==='create').length,1)
    assert(result.matches.some(m=>m.decision==='ambiguous'))
  }
})
