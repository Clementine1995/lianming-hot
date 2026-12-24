// B8 二次整改 · 验收手册 §4 第178行固定六网址案例的真实端到端。
// 旧库已有活动甲（喜茶×原神，id1）。本次 6 网址：1 读取失败、1 缺图有官宣、4 完整正文
// （2 篇共同证明新活动乙、1 篇给甲补商品+来源、1 篇普通代言）。
// 从合成原始输入经实际采集→模拟识别→核验→匹配→规划→受保护写入→独立回读→日报生成。
// 禁止手工构造最终 create/append 操作再调统计函数冒充端到端；商品审核保护不取消。
import test from 'node:test'
import assert from 'node:assert/strict'
import { discover } from '../discover.mjs'
import { rehearsal, now } from '../activity-fixture.mjs'
import { reconcileEvidence } from '../reconcile.mjs'
import { receiptFile } from '../activity-check.mjs'
import { collectionSummary } from '../report.mjs'

const S = 'https://socialbeta.com/campaign/'
const date = '2026-12-23'

// 六网址规格：4 完整正文（乙两稿+甲补商品+代言）、1 缺图有官宣（缺商品与市场依据）、1 读取失败。
// 代言稿使用符合实际语义的正文（出任代言人，非联名），模型判 non_collab。
const specs = [
  { url: S + '10001', fail: true, title: '甲品牌 × 《某IP》 联名官宣', brand: '甲品牌', ip: '某IP' },
  { url: S + '10002', brand: '戊咖啡', ip: '己漫画', theme: '新春系列', wave: '第一波', imageOnly: true,
    title: '戊咖啡 × 《己漫画》新春系列第一波联名官宣',
    body: '戊咖啡今日官宣携手《己漫画》推出新春系列第一波联名。' },
  { url: S + '10003', brand: '丙茶饮', ip: '丁游记', theme: '新春系列', wave: '第一波', product: '新春礼盒',
    title: '丙茶饮 × 《丁游记》新春系列第一波联名官宣',
    body: '丙茶饮今日官宣携手《丁游记》推出新春系列第一波联名。上海门店开售新春礼盒，售价29元。' },
  { url: S + '10004', brand: '丙茶饮', ip: '丁游记', theme: '新春系列', wave: '第一波', product: '新春礼盒',
    title: '丙茶饮 × 《丁游记》新春系列第一波联名官宣（多家媒体跟进）',
    body: '丙茶饮今日官宣携手《丁游记》推出新春系列第一波联名。上海门店开售新春礼盒，售价29元。' },
  { url: S + '10005', brand: '喜茶', ip: '原神', theme: '冬雪系列', wave: '第二波', product: '冬雪礼盒',
    title: '喜茶 × 《原神》冬雪系列第二波联名官宣',
    body: '喜茶今日官宣携手《原神》推出冬雪系列第二波联名。上海门店开售冬雪礼盒，售价29元。' },
  { url: S + '10006', brand: '庚品牌', ip: '辛动漫', nonCollab: true,
    title: '庚品牌官宣《辛动漫》出任品牌代言人',
    body: '庚品牌今日官宣《辛动漫》出任品牌代言人，代言合约即日起生效。' },
]

function makeSource({ denial = false } = {}) {
  const site = S, sourceId = 'socialbeta-index'
  const read = async url => {
    if (url === site.slice(0, -1))
      return specs.map(d => '<li><div class="tit"><a href="' + d.url + '">' + d.title + '</a></div><div class="date">' + date + '</div></li>').join('')
    const d = specs.find(d => d.url === url)
    if (!d || d.fail) throw Error('读取失败')
    const body = denial && d.nonCollab ? d.body.slice(0, -1) + '，不涉及联名商品。' : d.body
    return '<title>' + d.title + '｜SocialBeta</title><div class="info_cam">' + date + '</div><div class="cont_cam"><div class="content">' + body + '</div></div>'
  }
  const collect = opts => discover({ ...opts, sourceIds: [sourceId], read, delayMs: 0 })
  return { site, sourceId, date, docs: specs, read, collect }
}

// 模拟模型按网址精确返回受控场景：代言稿 non_collab；缺图有官宣稿 collab 但缺商品/市场依据。
function makeModel() {
  return { key: () => 'fake', send: async (_, p) => {
    if (!p) return 2000000
    const { stage, documents } = JSON.parse(JSON.parse(p).messages[1].content)
    const results = documents.map(d => {
      const x = specs.find(s => s.url === d.url) ?? specs.find(s => JSON.stringify(d).includes(s.brand))
      if (x.nonCollab) return { docId: d.docId, type: 'non_collab', participants: [],
        announcement: 'unknown', market: 'unknown', missing: [],
        ...(stage === 'title' ? { needsBody: false } : { fragmentId: 's1', issuer: null, theme: null,
          wave: null, marketEvidence: [], products: [], events: [], conflicts: [] }) }
      const refs = stage === 'title' ? [0] : [1]
      const base = { docId: d.docId, type: 'collab',
        participants: [{ name: x.brand, role: 'brand', refs }, { name: x.ip, role: 'ip', refs }],
        announcement: 'claimed', market: 'cn', missing: [] }
      if (stage === 'title') return { ...base, needsBody: true }
      if (x.imageOnly) return { ...base, fragmentId: 's1', issuer: { name: x.brand, refs },
        theme: { text: x.theme, refs }, wave: x.wave, marketEvidence: [], products: [], events: [], conflicts: [] }
      return { ...base, fragmentId: 's1', issuer: { name: x.brand, refs },
        theme: { text: x.theme, refs }, wave: x.wave,
        marketEvidence: [{ scope: '上海门店', refs: [2] }],
        products: [{ name: x.product, priceText: '29元', channel: '上海门店', limits: [], refs: [2] }],
        events: [], conflicts: [] }
    })
    return { usage: { input: 100, hit: 0, output: 50 }, rows: [{ schemaVersion: 1, stage, results }] }
  } }
}

const q = async (db, sql) => (await db.query(sql)).rows
function filesOf(r) {
  const out = {}
  for (const [k, v] of Object.entries(r.data)) out[k.startsWith(r.path) ? k.slice(r.path.length) : k] = v
  return out
}

test('B8二次整改·六网址：建档2/更新1/仅补来源0/待补图1/非合作1/失败1，未审核商品不入库', async t => {
  const r = await rehearsal(t, { recognize: true, id: '2026-12-23-six1', source: makeSource(), model: makeModel() })
  await r.run('apply-changes')

  // 上游：6 网址均尝试，1 读取失败、1 缺图有官宣。
  const raw = r.get('raw').items
  assert.equal(raw.length, 6)
  assert.equal(raw.filter(x => x.unavailable).length, 1)
  assert.ok(raw.find(x => x.url === S + '10001').unavailable)

  // 决策：乙两稿新建并聚合，甲同场追加；代言排除，缺图官宣保留基础记录。
  const matches = r.get('matches')
  assert.equal(matches.find(m => m.doc.url === S + '10005').decision, 'same')
  assert.deepEqual(matches.filter(m => m.decision === 'new').map(m => m.doc.url).sort(), [S + '10002', S + '10003', S + '10004'])
  const skipped = r.get('admission').skipped
  const basic = r.get('admission').items.find(x=>x.base.url===S+'10002').base
  assert.equal(basic.region,'unknown')
  assert.equal(basic.image_url,null)
  assert.ok(skipped.some(s => s.url === S + '10006'), '代言应被排除，不写入')
  assert.ok(!r.get('changes').some(c => (c.sources || []).some(s => s.url === S + '10006')))

  // 变更：2 个 create（乙两稿和缺图官宣）+ 1 个 append（甲，补商品+来源）。
  const changes = r.get('changes')
  const creates = changes.filter(c => c.kind === 'create')
  const appends = changes.filter(c => c.kind === 'append')
  assert.equal(creates.length, 2)
  assert.deepEqual(creates.find(c=>c.sources.length===2).sources.map(s => s.url).sort(), [S + '10003', S + '10004'])
  assert.equal(appends.length, 1)
  assert.ok(appends[0].sources.some(s => s.url === S + '10005'))
  assert.ok(appends[0].products.some(p => p.name === '冬雪礼盒'), '商品提案在私有变更中保留')

  // 未审核商品保持待核：直接查询关系表，collab_products 无甲的冬雪礼盒。
  assert.deepEqual(await q(r.db, 'SELECT product FROM collab_products WHERE collab_id=1'), [],
    '未经独立审核的商品不得写入 collab_products')

  // 存储：独立回读，计划=实际，新增2/更新1/来源4/商品0（商品待核未入关系表）。
  const check = reconcileEvidence({ before: r.before, plan: r.get('change-plan'),
    receipts: r.get('change-receipts'), after: r.get('change-after'), now })
  assert.equal(check.complete, true)
  assert.deepEqual(check.countPlan, { inserted: 2, filled: 1, sources: 4, products: 0 })
  assert.deepEqual(check.countActual, check.countPlan)

  // 日报正确区分六类：建档/更新/仅补来源/待补图/非合作/失败。
  const s = r.get('collection-summary')
  assert.equal(s.execution.conclusion, 'complete')
  assert.deepEqual(s.storage.countActual, { inserted: 2, filled: 1, sources: 4, products: 0 })
  assert.deepEqual(s.decisions.changes, { create: 2, append: 1 })   // 建档2、更新1
  assert.deepEqual(s.decisions.matches, { new: 3, same: 1 })
  assert.equal(s.read.failed, 1)                                    // 失败1（10001）
  // 待补图(10002)与非合作(10006)在准入跳过中按不同原因区分；10004/10005 为同场聚合的重复待比。
  const sk = r.get('admission').skipped
  assert.ok(!sk.some(x => x.url === S + '10002'))
  assert.equal(sk.find(x => x.url === S + '10006').reason, '明确无关，无相反线索')
  assert.equal(Object.values(s.decisions.skipped).reduce((a, b) => a + b, 0), 4)
  assert.equal(s.decisions.nonCollab, 1)
  const endorsement = r.get('recognition').items.find(i => i.url === S + '10006')
  assert.equal(endorsement.title.status, 'recognized')
  assert.equal(endorsement.body.status, 'skipped')
  assert.equal(s.experience.pendingReview, 3)

  // 同输入完整重跑：新增/更新/来源均零增量。
  const r2 = await rehearsal(t, { recognize: true, id: '2026-12-23-six2', db: r.db, source: makeSource(), model: makeModel() })
  assert.equal(r2.get('change-plan').operations.length, 0)
  assert.equal((await r2.run('apply-changes')).writes, 0)
  const check2 = reconcileEvidence({ before: r2.before, plan: r2.get('change-plan'),
    receipts: r2.get('change-receipts'), after: r2.get('change-after'), now })
  assert.deepEqual(check2.countActual, { inserted: 0, filled: 0, sources: 0, products: 0 })

  // 同样的代言稿若明写“不涉及联名商品”，出现关键词后仍须核读正文。只余 hold 时不能报安全空跑。
  const r3 = await rehearsal(t, { recognize: true, id: '2026-12-23-six3', db: r.db,
    source: makeSource({ denial: true }), model: makeModel() })
  assert.equal(r3.get('recognition').items.find(i => i.url === S + '10006').body.status, 'recognized')
  assert.equal(r3.get('changes').find(c => c.kind === 'hold').basis[0].url, S + '10006')
  assert.equal(r3.get('change-plan').status, 'blocked')
  assert.equal(r3.get('collection-summary').decisions.nonCollab, 1)
  assert.notEqual(r3.get('collection-summary').execution.conclusion, 'zero_write')
})

test('B8二次整改·六网址：独立模拟审核后冬雪礼盒29元写入 collab_products，重跑零增量', async t => {
  // 先取未审核批次私有变更中的商品对象（审核须精确绑定完整商品及批次）。
  const r1 = await rehearsal(t, { recognize: true, id: '2026-12-23-sixA', source: makeSource(), model: makeModel() })
  await r1.run('apply-changes')
  const product = r1.get('changes').find(c => c.kind === 'append').products[0]
  assert.equal(product.name, '冬雪礼盒')
  assert.equal(product.priceText, '29元')

  // 提供独立模拟审核（approved=true，product 精确匹配）→ 商品正式入关系表。
  const id = '2026-12-23-sixB'
  const r = await rehearsal(t, { recognize: true, id, source: makeSource(), model: makeModel(),
    approvals: [{ batch: id, approved: true, product }] })
  const res = await r.run('apply-changes')
  assert.equal(res.changeStatus, 'complete')
  const rows = await q(r.db, "SELECT collab_id, product->>'name' AS name, product->>'priceText' AS price FROM collab_products WHERE collab_id=1")
  assert.deepEqual(rows, [{ collab_id: 1, name: '冬雪礼盒', price: '29元' }], '独立审核后商品成功写入关系表')
  const check = r.get('change-check')
  assert.deepEqual(check.countActual, { inserted: 2, filled: 1, sources: 4, products: 1 })
  assert.equal(r.get('collection-summary').storage.countActual.products, 1)

  // 已审核输入完整重跑：零增量，关系表不重复。
  const id2 = '2026-12-23-sixC'
  const r2 = await rehearsal(t, { recognize: true, id: id2, db: r.db, source: makeSource(), model: makeModel(),
    approvals: [{ batch: id2, approved: true, product }] })
  assert.equal((await r2.run('apply-changes')).writes, 0)
  assert.equal((await q(r2.db, 'SELECT count(*)::int AS n FROM collab_products WHERE collab_id=1'))[0].n, 1)
})

test('B8二次整改·六网址：仅收乙回执经真实对账，甲更新未确认，不把计划更新1报成实际更新1', async t => {
  const r = await rehearsal(t, { recognize: true, id: '2026-12-23-sixD', source: makeSource(), model: makeModel() })
  await r.run('apply-changes')
  const plan = r.get('change-plan'), before = r.before, after = r.get('change-after'), receipts = r.get('change-receipts')
  // 仅确认乙新建回执（排除甲追加），重新封签后走真实 reconcileEvidence，而非过滤计划数组。
  const createOp = plan.operations.find(o => o.sources.length===2)
  const partial = receiptFile(plan, receipts.receipts.filter(x => x.operation_id === createOp.operation_id))
  const check = reconcileEvidence({ before, plan, receipts: partial, after, now })
  assert.equal(check.countPlan.filled, 1, '计划更新 1')
  assert.notEqual(check.status, 'complete')
  assert.ok(check.countActual == null || check.countActual.filled !== 1, '实际更新不得报成 1')

  // 日报同口径：用仅乙回执的材料生成，结论不得 complete，实际更新不得为 1。
  const files = filesOf(r)
  files['change-receipts.json'] = partial
  const s = collectionSummary('2026-12-23-sixD', files, { mode: 'model', now })
  assert.notEqual(s.execution.conclusion, 'complete')
  assert.ok(s.storage.countActual == null || s.storage.countActual.filled !== 1)
})
