// B8 整改 · 同批同场多稿聚合。复现：syntheticSource(3) 第三篇改与第二篇同品牌IP企划波次市场、
// 不同网址、标题正文有合理差异 → 旧查重 hold，新活动只 1 来源。修复后应建档一次、两来源。
// 保护不放松：不同波次/企划/市场不误合并；证据不足保留待核；重跑零增量。
import test from 'node:test'
import assert from 'node:assert/strict'
import { discover } from '../discover.mjs'
import { rehearsal, now } from '../activity-fixture.mjs'
import { reconcileEvidence } from '../reconcile.mjs'

// 合成一篇：sentence1 含双方+主题+波次，sentence2 含市场+商品+价（refs 可逐句定位）。
function doc(o) {
  const { url, brand, ip, theme = '冬雪系列', wave = '第二波', market = 'cn',
    product = '冬雪礼盒', scope = '上海门店', price = '29元', tail = '' } = o
  const title = `${brand} × 《${ip}》${theme}${wave}联名官宣${tail}`
  const body = `${brand}今日官宣携手《${ip}》推出${theme}${wave}联名。${scope}开售${product}，售价${price}。`
  return { url, brand, ip, theme, wave, market, product, scope, price, title, body }
}

function makeSource(docs) {
  const site = 'https://socialbeta.com/campaign/', sourceId = 'socialbeta-index', date = '2026-12-23'
  const read = async url => {
    if (url === site.slice(0, -1)) return docs.map(d => '<li><div class="tit"><a href="' + d.url + '">' + d.title + '</a></div><div class="date">' + date + '</div></li>').join('')
    const d = docs.find(d => d.url === url)
    if (!d) throw Error('无此合成页面')
    return '<title>' + d.title + '｜SocialBeta</title><div class="info_cam">' + date + '</div><div class="cont_cam"><div class="content">' + d.body + '</div></div>'
  }
  const collect = opts => discover({ ...opts, sourceIds: [sourceId], read, delayMs: 0 })
  return { site, sourceId, date, docs, read, collect }
}

// 模型按标题精确匹配 doc，返回受控场景（主题/波次/市场/商品取自 doc 规格）。
function makeModel(docs) {
  return { key: () => 'fake', send: async (_, p) => {
    if (!p) return 2000000
    const { stage, documents } = JSON.parse(JSON.parse(p).messages[1].content)
    const results = documents.map(d => {
      // 国内与海外报道同题，正文响应必须按实际输入区分。
      const x = docs.find(x => x.title === d.title && (stage==='title' || d.sentences.some(([,line])=>line.includes(x.scope))))
      const refs = stage === 'title' ? [0] : [1]
      const base = { docId: d.docId, type: 'collab',
        participants: [{ name: x.brand, role: 'brand', refs }, { name: x.ip, role: 'ip', refs }],
        announcement: 'claimed', market: x.market, missing: [] }
      if (stage === 'title') return { ...base, needsBody: true }
      return { ...base, fragmentId: 's1', issuer: { name: x.brand, refs },
        theme: { text: x.theme, refs }, wave: x.wave,
        marketEvidence: [{ scope: x.scope, refs: [2] }],
        products: [{ name: x.product, priceText: x.price, channel: x.scope, limits: [], refs: [2] }],
        events: [], conflicts: [] }
    })
    return { usage: { input: 100, hit: 0, output: 50 }, rows: [{ schemaVersion: 1, stage, results }] }
  } }
}

const S = 'https://socialbeta.com/campaign/'
const run = (t, docs, id) => rehearsal(t, { recognize: true, id, source: makeSource(docs), model: makeModel(docs) })

test('同批同场不同网址：建档一次、两来源、版本依据完整、重跑零增量', async t => {
  const docs = [
    doc({ url: S + '10001', brand: '喜茶', ip: '原神' }),                       // 与历史活动1同场 → append
    doc({ url: S + '10002', brand: '夏日茶社', ip: '晨星快车' }),                 // 新活动
    doc({ url: S + '10003', brand: '夏日茶社', ip: '晨星快车', tail: '（多家媒体跟进）' }), // 同场不同网址
  ]
  const r = await run(t, docs, '2026-12-23-merge1')
  await r.run('apply-changes')
  const matches = r.get('matches')
  const creates = r.get('changes').filter(c => c.kind === 'create')
  // 夏日茶社新活动只建档一次，携带两篇报道作为独立来源。
  assert.equal(creates.length, 1)
  const create = creates[0]
  assert.deepEqual(create.sources.map(s => s.url).sort(), [S + '10002', S + '10003'])
  assert.equal(create.sources.length, 2)
  // 来源版本与依据完整。
  for (const s of create.sources) assert.ok(s.version && s.fragmentId)
  assert.equal(create.basis.length, 2)
  assert.ok(create.basis.every(b => b.version && b.docId))
  // 第一篇喜茶×原神同场追加历史活动1。
  assert.equal(matches.find(m => m.doc.url === S + '10001').decision, 'same')
  // 第三篇不再被旧查重 hold。
  assert.notEqual(matches.find(m => m.doc.url === S + '10003').decision, 'hold')
  const check = reconcileEvidence({ before: r.before, plan: r.get('change-plan'),
    receipts: r.get('change-receipts'), after: r.get('change-after'), now })
  assert.equal(check.complete, true)
  assert.equal(check.countPlan.inserted, 1)
  assert.equal(check.countPlan.sources, 3) // 喜茶追加1 + 新活动2
  // 同输入重跑零增量。
  const r2 = await rehearsal(t, { recognize: true, id: '2026-12-23-merge2', db: r.db,
    source: makeSource(docs), model: makeModel(docs) })
  assert.equal(r2.get('change-plan').operations.length, 0)
  assert.equal((await r2.run('apply-changes')).writes, 0)
})

test('同品牌同IP不同波次/不同市场：不误合并', async t => {
  const docs = [
    doc({ url: S + '20001', brand: '夏日茶社', ip: '晨星快车', wave: '第二波' }),
    doc({ url: S + '20002', brand: '夏日茶社', ip: '晨星快车', wave: '第二波', tail: '（跟进）' }),
    doc({ url: S + '20003', brand: '夏日茶社', ip: '晨星快车', wave: '第三波' }),   // 不同波次
    doc({ url: S + '20004', brand: '夏日茶社', ip: '晨星快车', wave: '第二波', market: 'overseas', scope: '东京门店' }), // 不同市场
  ]
  const r = await run(t, docs, '2026-12-23-merge3')
  await r.run('apply-changes')
  const creates = r.get('changes').filter(c => c.kind === 'create')
  // 第二波两稿合并为一个 create（2 来源）；第三波/海外不得并入其中。
  const second = creates.find(c => c.sources.some(s => s.url === S + '20001'))
  assert.ok(second)
  assert.deepEqual(second.sources.map(s => s.url).sort(), [S + '20001', S + '20002'])
  assert.ok(!second.sources.some(s => s.url === S + '20003' || s.url === S + '20004'))
  // 第三波与海外各自分离，不与第二波同键。第三波独立 hold（缺已准入主记录）；
  // 海外稿因市场与主记录地区冲突在准入层待核，不进入合并。
  const m3 = r.get('matches').find(m => m.doc.url === S + '20003')
  assert.ok(m3 && m3.decision !== 'same')
  const m4 = r.get('matches').find(m => m.doc.url === S + '20004')
  if (m4) assert.notEqual(m4.decision, 'same')
  else assert.ok(r.get('admission').skipped.some(s => s.url === S + '20004')) // 市场待核被隔离
  assert.ok(!second.sources.some(s => s.url === S + '20004'))
})

test('证据不足（仅参与方相同、缺共同企划）保留待核，不自动新增', async t => {
  // 喜茶×原神 与历史活动1同参与方，但模型未给主题/波次 → ambiguous 待比。
  const docs = [doc({ url: S + '30001', brand: '喜茶', ip: '原神' })]
  const model = makeModel(docs)
  const origSend = model.send
  model.send = async (k, p) => {
    const res = await origSend(k, p)
    if (!p) return res
    const { stage } = JSON.parse(JSON.parse(p).messages[1].content)
    if (stage === 'body') for (const row of res.rows) for (const x of row.results) { delete x.theme; delete x.wave }
    return res
  }
  const r = await rehearsal(t, { recognize: true, id: '2026-12-23-merge4', source: makeSource(docs), model })
  const m = r.get('matches').find(m => m.doc.url === S + '30001')
  assert.equal(m.decision, 'ambiguous')
  assert.equal(r.get('change-plan').operations.length, 0) // 待核不产生可执行写入
})