// B1 · 结构化协议与离线校验测试（A03 / A04 / A05）。
// 复用 test/collection-cases.json 的独立预期，不接真实模型、数据库或日采执行路径。
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {dirname, join} from 'node:path'
import {
  SCHEMA_VERSION, STAGES, RESULT_TYPES, ROLES, ANNOUNCEMENTS, MARKETS, EVENT_KINDS,
  validateResult, validateBatch, resolveRefs, factsToProducts, factsToEvents, resultToFacts,
  compareToExpected, validateFragments, validateSnapshot,
} from '../collection-schema.mjs'
import {verify} from '../../test/deepseek-guide/model.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..', '..')
const load = () => JSON.parse(readFileSync(join(root, 'test', 'collection-cases.json'), 'utf8'))

// ── A03：合法样例、场次保留、空值、补正文约束 ─────────────────────────
test('A03 协议常量与 PRD 4.2 枚举一致', () => {
  assert.equal(SCHEMA_VERSION, 1)
  assert.deepEqual(STAGES, ['title', 'body'])
  assert.deepEqual(RESULT_TYPES, ['collab', 'licensing', 'rumor', 'non_collab', 'uncertain'])
  assert.deepEqual(ROLES, ['brand', 'ip', 'character', 'organization', 'unknown'])
  assert.deepEqual(ANNOUNCEMENTS, ['claimed', 'reported', 'unconfirmed', 'withdrawn', 'unknown'])
  assert.deepEqual(MARKETS, ['cn', 'overseas', 'unknown', 'mixed'])
  assert.deepEqual(EVENT_KINDS, ['announce', 'reservation', 'presale', 'sale', 'end', 'shipment'])
})

test('A03 PRD 标题与正文示例均通过校验', () => {
  const t = validateResult({
    docId: 'd002', type: 'collab',
    participants: [
      { name: '联想拯救者', role: 'brand', refs: [0] },
      { name: '鸣潮', role: 'ip', refs: [0] },
    ],
    announcement: 'reported', market: 'unknown', needsBody: true,
    missing: ['issuer', 'market', 'start_date'],
  }, { stage: 'title' })
  assert.equal(t.ok, true, JSON.stringify(t.errors))

  const b = load().bodySamples.docs.find(d => d.docId === 'demo01')
  const r = validateResult(b.expected, { stage: 'body', sentenceCount: b.sentences.length })
  assert.equal(r.ok, true, JSON.stringify(r.errors))
  assert.deepEqual(r.result.participants.map(p => [p.name, p.role]), [['灯塔咖啡', 'brand'], ['星屿城', 'ip']])
})

test('A03 一篇正文拆两场：fragmentId 区分，各自可追溯，标题每篇仍唯一', () => {
  const data = load()
  const d1 = data.bodySamples.docs.find(d => d.docId === 'demo01')
  const d2 = data.bodySamples.docs.find(d => d.docId === 'demo02')
  // 合成一篇：demo01 两句 + demo02 一句，共 3 句。
  const article = { demo01: { url: d1.url, version: d1.version, sentenceCount: 3, hasBody: true } }
  const fieldA = { ...d1.expected, fragmentId: 'f0' }
  const fieldB = { ...d2.expected, docId: 'demo01', fragmentId: 'f1', participants: [{ ...d2.expected.participants[0], refs: [3] }] }
  const r = validateBatch({ schemaVersion: 1, stage: 'body', results: [fieldA, fieldB] }, { context: article })
  assert.equal(r.ok, true, JSON.stringify(r.rejected))
  assert.equal(r.valid.length, 2)
  // 无 fragmentId 时同 docId 判重，两场都被隔离。
  const dup = validateBatch({ schemaVersion: 1, stage: 'body', results: [d1.expected, { ...d2.expected, docId: 'demo01' }] }, { context: article })
  assert.equal(dup.ok, false)
  assert.equal(dup.valid.length, 0)
  // 标题阶段每篇一条：同 docId 仍判重。
  const tt = validateBatch({ schemaVersion: 1, stage: 'title', results: [data.titleExpected.c001, { ...data.titleExpected.c002, docId: 'c001' }] })
  assert.equal(tt.ok, false)
})

test('A03 未知价格 priceText:null 合法，不整篇被拒', () => {
  const d = load().bodySamples.docs.find(d => d.docId === 'demo01')
  const r = validateResult({ ...d.expected, products: [{ name: '陶瓷杯', priceText: null, refs: [2] }] }, { stage: 'body', sentenceCount: d.sentences.length })
  assert.equal(r.ok, true, JSON.stringify(r.errors))
})

test('A03 collab 只认出一方必须标待补正文，不能绕过', () => {
  const c = load().titleExpected.c003
  // 合法：needsBody=true，missing 含 brand。
  assert.equal(validateResult(c, { stage: 'title' }).ok, true)
  // 改成 needsBody=false 且 missing 清空 → 拒。
  const bad = validateResult({ ...c, needsBody: false, missing: [] }, { stage: 'title' })
  assert.equal(bad.ok, false)
  assert.ok(bad.errors.some(e => e.code === 'semantic' && e.path.includes('needsBody')))
  // 改成 needsBody=true 但 missing 不含 brand → 拒。
  const noBrand = validateResult({ ...c, needsBody: true, missing: ['market'] }, { stage: 'title' })
  assert.equal(noBrand.ok, false)
  assert.ok(noBrand.errors.some(e => e.path.includes('missing')))
})

test('A03 单 IP 授权、三方合作、市场 unknown、空商品日期均合法', () => {
  const b = load().bodySamples.docs
  const licensing = b.find(d => d.docId === 'demo02')
  const triple = b.find(d => d.docId === 'demo03')
  assert.equal(validateResult(licensing.expected, { stage: 'body', sentenceCount: licensing.sentences.length }).ok, true)
  assert.equal(validateResult(triple.expected, { stage: 'body', sentenceCount: triple.sentences.length }).ok, true)
  assert.equal(triple.expected.participants.length, 3)
  assert.deepEqual(licensing.expected.products, [])
  assert.deepEqual(licensing.expected.events, [])
  assert.equal(load().cases.find(x => x.docId === 'c002').market, 'unknown')
})

// ── A04：独立预期核对真实输入，隔离受影响项 ───────────────────────────
test('A04 标题正序与逆序分别符合独立预期', () => {
  const data = load()
  const expected = data.titleExpected
  // 输入从 cases 转换（模型产出的候选），预期从 titleExpected（独立标注），两者分离不互相生成。
  const inputs = data.cases.filter(x => expected[x.docId])
    .map(({ docId, expectedType: type, participants, announcement, market, needsBody, missing }) =>
      ({ docId, type, participants, announcement, market, needsBody, missing }))
  assert.equal(compareToExpected(inputs, expected).ok, true)
  const reversed = [...inputs].reverse()
  assert.equal(compareToExpected(reversed, expected).ok, true)
  assert.deepEqual(reversed.map(x => x.docId).sort(), inputs.map(x => x.docId).sort())
})

test('A04 片段错挂、缺失、重复被识别（独立标注核对真实输入）', () => {
  const data = load()
  const expectedDocIds = data.reportFragments.expectedDocIds
  const participants = Object.fromEntries(Object.entries(data.titleExpected).filter(([, v]) => v?.docId)
    .map(([k, v]) => [k, v.participants.map(p => p.name)]))
  const items = data.reportFragments.items
  // 合法：原样通过（顺序无关）。
  assert.equal(validateFragments(items, expectedDocIds, participants).ok, true)
  // 错挂：交换 c001/c002 片段的 docId（按 docId 定位，不依赖顺序）。
  const swapped = items.map(it => it.docId === 'c001' ? { ...it, docId: 'c002' } : it.docId === 'c002' ? { ...it, docId: 'c001' } : it)
  const rSwitch = validateFragments(swapped, expectedDocIds, participants)
  assert.equal(rSwitch.ok, false)
  assert.ok(rSwitch.errors.filter(e => e.code === 'mismatched').length >= 2, JSON.stringify(rSwitch.errors))
  // 缺失：删除 c003 片段（按 docId 定位）。
  const dropped = items.filter(it => it.docId !== 'c003')
  const rMissing = validateFragments(dropped, expectedDocIds, participants)
  assert.equal(rMissing.ok, false)
  assert.ok(rMissing.errors.some(e => e.code === 'missing' && e.message.includes('c003')))
  // 重复：复制 c001 片段（按 docId 定位）。
  const dup = [...items, items.find(it => it.docId === 'c001')]
  const rDup = validateFragments(dup, expectedDocIds, participants)
  assert.equal(rDup.ok, false)
  assert.ok(rDup.errors.some(e => e.code === 'duplicate'))
})

test('A04 快照 ID 缺失、重复被识别', () => {
  const data = load()
  const expectedIds = data.snapshot.expectedIds
  assert.equal(validateSnapshot(data.snapshot.rows, expectedIds).ok, true)
  // 缺失：删第一行 id。
  const noId = data.snapshot.rows.map((r, i) => i === 0 ? { ...r, id: undefined } : r)
  const rNoId = validateSnapshot(noId, expectedIds)
  assert.equal(rNoId.ok, false)
  assert.ok(rNoId.errors.some(e => e.code === 'missing_id'))
  // 重复：第一行 id 改成第二行。
  const dupId = data.snapshot.rows.map((r, i) => i === 0 ? { ...r, id: data.snapshot.rows[1].id } : r)
  const rDupId = validateSnapshot(dupId, expectedIds)
  assert.equal(rDupId.ok, false)
  assert.ok(rDupId.errors.some(e => e.code === 'duplicate_id'))
})

test('A04 批次漏号、错号、冒名被定位，冲突项不进可用集合', () => {
  const data = load()
  const { c001, c002, c003, c004 } = data.titleExpected
  const expected = { c001, c002, c003, c004 }
  // 漏号：只交 c001。
  const missing = validateBatch({ schemaVersion: 1, stage: 'title', results: [c001] }, { expected })
  assert.equal(missing.ok, false)
  assert.deepEqual(missing.missing.sort(), ['c002', 'c003', 'c004'])
  // 错号：c002 换成 c999。
  const wrong = validateBatch({ schemaVersion: 1, stage: 'title', results: [c001, { ...c002, docId: 'c999' }, c003, c004] }, { expected })
  assert.equal(wrong.ok, false)
  assert.ok(wrong.extra.includes('c999'))
  assert.ok(wrong.missing.includes('c002'))
  // 冒名：灯塔咖啡冒充 c001，valid 不保留冒名项，真实 c001 仍可用。
  const imposter = { ...c002, docId: 'c001' } // 灯塔咖啡内容挂 c001 号
  const dup = validateBatch({ schemaVersion: 1, stage: 'title', results: [imposter, c001, c002, c003, c004] }, { expected })
  assert.equal(dup.ok, false)
  assert.ok(!dup.valid.some(v => v.docId === 'c001' && v.participants[0]?.name === '灯塔咖啡'), '冒名项不得进入 valid')
  // 重号（两个 c001）全部隔离。
  const both = validateBatch({ schemaVersion: 1, stage: 'title', results: [c001, { ...c001 }] }, { expected })
  assert.equal(both.valid.filter(v => v.docId === 'c001').length, 0)
})

test('A04 证据隔离：issuer 越界、有价缺 refs、marketEvidence=null 不中断整批', () => {
  const data = load()
  const d1 = data.bodySamples.docs.find(d => d.docId === 'demo01')
  const d2 = data.bodySamples.docs.find(d => d.docId === 'demo02')
  const ctx = { demo01: { sentenceCount: d1.sentences.length, hasBody: true }, demo02: { sentenceCount: d2.sentences.length, hasBody: true } }
  // issuer.refs=[99] 越界 → 拒。
  const rIssuer = validateResult({ ...d1.expected, issuer: { name: '灯塔咖啡', refs: [99] } }, { stage: 'body', sentenceCount: d1.sentences.length })
  assert.equal(rIssuer.ok, false)
  assert.ok(rIssuer.errors.some(e => e.path.includes('issuer') && e.code === 'refs'))
  // 有价格商品缺 refs → 拒。
  const rNoRef = validateResult({ ...d1.expected, products: [{ name: '陶瓷杯', priceText: '单价29元' }] }, { stage: 'body', sentenceCount: d1.sentences.length })
  assert.equal(rNoRef.ok, false)
  assert.ok(rNoRef.errors.some(e => e.path.includes('refs')))
  // marketEvidence=[null] → 隔离该条，不抛异常，其余有效篇（demo02）继续。
  const rBad = validateBatch({ schemaVersion: 1, stage: 'body', results: [{ ...d1.expected, marketEvidence: [null] }, d2.expected] }, { context: ctx })
  assert.equal(rBad.ok, false)
  assert.equal(rBad.valid.length, 1, '有效篇 demo02 应继续可用')
  assert.equal(rBad.valid[0].docId, 'demo02')
  assert.ok(rBad.rejected.some(x => x.docId === 'demo01' && x.errors.some(e => e.path.includes('marketEvidence'))))
})

test('A04 单篇异常（participants:[null]、missing:{}）不中断整批，其余篇继续', () => {
  const data = load()
  const { c001, c002 } = data.titleExpected
  // participants:[null] → 隔离 c001 并指出参与方路径，c002 仍 valid。
  const rNull = validateBatch({ schemaVersion: 1, stage: 'title', results: [{ ...c001, participants: [null] }, c002] })
  assert.equal(rNull.ok, false)
  assert.equal(rNull.valid.length, 1)
  assert.equal(rNull.valid[0].docId, 'c002')
  assert.ok(rNull.rejected.some(x => x.docId === 'c001' && x.errors.some(e => e.path.includes('participants'))),
    JSON.stringify(rNull.rejected))
  // 保留一个品牌方，needsBody:true、missing:{} → 隔离 c001 并指出 missing，c002 可继续。
  const rMissing = validateBatch({ schemaVersion: 1, stage: 'title', results: [{ ...c001, participants: [c001.participants[0]], needsBody: true, missing: {} }, c002] })
  assert.equal(rMissing.ok, false)
  assert.equal(rMissing.valid.length, 1)
  assert.equal(rMissing.valid[0].docId, 'c002')
  assert.ok(rMissing.rejected.some(x => x.docId === 'c001' && x.errors.some(e => e.path.includes('missing'))),
    JSON.stringify(rMissing.rejected))
})

test('A04 纯标题合法，引用丢失不等于未提供正文', () => {
  const data = load()
  for (const id of ['c006', 'c007', 'c008']) {
    const c = data.cases.find(x => x.docId === id)
    assert.equal(c.needsBody, false)
    assert.equal(c.expectedType, 'non_collab')
  }
  const b = data.bodySamples.docs.find(d => d.docId === 'demo05')
  const lost = resolveRefs({ docId: 'demo05', events: [{ kind: 'sale', date: null, raw: 'x', refs: [5] }], products: [] },
    { demo05: { url: b.url, version: b.version, sentenceCount: 4, hasBody: true } })
  assert.equal(lost.status, 'fragment_missing')
  const none = resolveRefs({ docId: 'demo05', events: [], products: [] }, {})
  assert.equal(none.status, 'no_source')
  assert.notEqual(lost.status, none.status)
})

// ── A05：适配前后不改变业务含义 ───────────────────────────────────────
test('A05 预计开售日期为空，发货与预售不变成开售', () => {
  const b = load().bodySamples.docs.find(d => d.docId === 'demo05')
  const r = validateResult(b.expected, { stage: 'body', sentenceCount: b.sentences.length })
  assert.equal(r.ok, true, JSON.stringify(r.errors))
  const kinds = r.result.events.map(e => e.kind)
  assert.ok(kinds.includes('sale') && kinds.includes('presale') && kinds.includes('shipment'))
  assert.equal(r.result.events.find(e => e.kind === 'sale').date, null)
  assert.equal(r.result.events.find(e => e.kind === 'presale').date, '2026-12-20')
  assert.equal(r.result.events.find(e => e.kind === 'shipment').date, null)
})

test('A05 模糊日期带 date 值被拒，赠品不生成单卖价', () => {
  const r = validateResult({
    docId: 'x', type: 'collab', participants: [], announcement: 'reported', market: 'unknown',
    events: [{ kind: 'sale', date: '2026-01-05', raw: '预计明年1月初开售', refs: [1] }],
    products: [], conflicts: [], missing: [],
  }, { stage: 'body', sentenceCount: 1 })
  assert.equal(r.ok, false)
  assert.ok(r.errors.some(e => e.code === 'semantic'))
  // 赠品带 priceText 被拒。
  const b = load().bodySamples.docs.find(d => d.docId === 'demo05')
  const bad = validateResult({ ...b.expected, products: [{ name: '联名徽章', method: '赠品', priceText: '10元', refs: [3] }] }, { stage: 'body', sentenceCount: b.sentences.length })
  assert.equal(bad.ok, false)
  assert.ok(bad.errors.some(e => e.code === 'semantic' && e.path.includes('priceText')))
})

test('A05 factsToEvents 读证据判断动作，裸日期待核不臆造开售', () => {
  // 旧 verify 产出对象形式 facts（含 evidence）。
  const v = verify(['耳机将于2026年12月24日发货。', '2026年12月23日开启预售。'],
    [['时间', '2026年12月24日', '', [1]], ['时间', '2026年12月23日', '', [2]]])
  assert.equal(v.rejected.length, 0)
  const events = factsToEvents(v.facts)
  assert.deepEqual(events.map(e => e.kind), ['shipment', 'presale'], JSON.stringify(events))
  assert.equal(events[0].date, '2026-12-24')
  assert.equal(events[1].date, '2026-12-23')
  // 裸日期无动作 → 待核（kind null）。
  const bare = factsToEvents([['时间', '2026年12月24日', '', [1]]], ['耳机将于2026年12月24日发货。'])
  assert.notEqual(bare[0].kind, 'sale', '裸日期不得臆造开售')
})

test('A05 factsToProducts 赠品与另售分离，出处独立', () => {
  const v = verify(['购买杯子即赠贴纸。', '另售贴纸12元。'],
    [['赠品', '贴纸', '', [1]], ['单品价', '贴纸', '12元', [2]]])
  assert.equal(v.rejected.length, 0)
  const products = factsToProducts(v.facts)
  const gift = products.find(p => p.method === '赠品')
  const sale = products.find(p => p.priceText === '12元')
  assert.ok(gift, '存在赠品')
  assert.ok(sale, '存在另售')
  assert.equal(gift.priceText, undefined, '赠品不带单卖价')
  assert.equal(gift.name, '贴纸')
  assert.equal(sale.name, '贴纸')
  assert.deepEqual(gift.refs, [1])
  assert.deepEqual(sale.refs, [2], '另售出处独立保留')
  assert.notEqual(gift, sale, '赠品与另售为两条独立记录')
})

test('A05 同句赠品与另售不串价，两种顺序均得到两条独立记录', () => {
  // 同句「购买杯子即赠贴纸，另售贴纸12元。」赠品与单卖都引用第 1 句。
  const v = verify(['购买杯子即赠贴纸，另售贴纸12元。'],
    [['赠品', '贴纸', '', [1]], ['单品价', '贴纸', '12元', [1]]])
  assert.equal(v.rejected.length, 0)
  for (const rows of [v.facts, [...v.facts].reverse()]) {
    const products = factsToProducts(rows)
    const gift = products.find(p => p.method === '赠品')
    const sale = products.find(p => p.priceText === '12元')
    assert.ok(gift, '存在赠品记录')
    assert.ok(sale, '存在另售记录')
    assert.notEqual(gift, sale, '赠品与另售独立，不合并')
    assert.equal(gift.priceText, undefined, '赠品不带单卖价')
    assert.equal(sale.method, undefined, '另售不是赠品')
    // 整体通过校验，不被离线误拒。
    const r = validateResult({ docId: 'x', type: 'collab', participants: [], announcement: 'reported', market: 'unknown', events: [], products, conflicts: [], missing: [] }, { stage: 'body', sentenceCount: 1 })
    assert.equal(r.ok, true, JSON.stringify(r.errors))
  }
})

test('A05 resultToFacts 保留 kind 与 method，往返不改含义', () => {
  const data = load()
  const b = data.bodySamples.docs.find(d => d.docId === 'demo05')
  const old = resultToFacts(b.expected)
  // 时间带动作词，往返 kind 不变。
  const kinds = factsToEvents(old, b.sentences).map(e => e.kind)
  assert.ok(kinds.includes('presale'), '预售往返不变成开售')
  assert.ok(kinds.includes('shipment'), '发货往返保留')
  // 赠品往返仍为赠品，不变成普通商品。
  const prods = factsToProducts(old)
  const gift = prods.find(p => p.name === '联名徽章')
  assert.equal(gift.method, '赠品', '赠品往返不变成普通商品')
  assert.equal(gift.priceText, undefined)
  // 排除范围不变成商品：旧 facts 里没有「线上渠道」作为商品。
  assert.ok(!old.some(f => f[0] === '商品' && f[1] === '线上渠道'), '排除范围不得变商品')
  // 否定限制在旧接口往返后仍保留：样本出处 refs=[1,4] 后，限制通过旧 verify，不被丢。
  const roundtrip = verify(b.sentences, old)
  assert.equal(roundtrip.rejected.length, 0, '否定限制应通过旧 verify（出处正确）：' + JSON.stringify(roundtrip.rejected))
  assert.ok(roundtrip.facts.some(f => f.type === '限制' && f.subject === '线上渠道不参与本次预售'), '否定限制保留')
})

test('A05 demo01 单价29元送旧 verify 被拒（无法表达即待核）', () => {
  const data = load()
  const d = data.bodySamples.docs.find(d => d.docId === 'demo01')
  const facts = resultToFacts(d.expected)
  const v = verify(d.sentences, facts)
  assert.ok(v.rejected.length > 0, '带「单价」前缀的金额应被旧流程拒绝（待核），而非静默通过')
})
