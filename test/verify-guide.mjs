// 离线回放同一批采集结果，不刷新正文缓存或改写快照。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { extractGuide } from '../src/guide.js'
import { validGuideFact, guideCoverage, info, buyingGuide } from '../guide/info.js'
import { buildAudit } from '../src/audit.js'
import { mergeHistory,statusFor,verifiedAdditions } from '../guide/status.js'
import { applyDateEvidence,applyGuideEvidence } from '../guide/date-evidence.js'
import { purchases } from '../guide/purchase-notes.js'

const read = path => JSON.parse(readFileSync(new URL('../' + path, import.meta.url), 'utf8'))
const { items, collectedAt } = read('data/lianming.json')
const cache = read('data/guide-cache.json')
const types = new Map(read('sources.json').sources.map(s => [s.id, s.type]))
const snapshot = { covered: 0, sentences: 0, fields: {} }
const replay = { covered: 0, sentences: 0, fields: {} }
const removed = [], prices = []
const replayed=[]

for (const item of items) {
  const type = types.get(item.sourceId)
  assert.ok(type, '缺少信源配置 ' + item.sourceId)
  // collect 只缓存指定正文容器的内容。盘点文只认本条小节，保留 URL 的 #dN。
  const body = type === 'digest' ? '' : cache[item.url]?.text || ''
  const raw = type === 'digest' ? item.snippet || '' : body
  const quotes = new Set(raw.split(/[。；;\n]/).map(s => s.replace(/\s+/g, ' ').trim()))
  const previous = item.guide || []
  const facts = extractGuide(item, body, type)
  replayed.push({...item,guide:facts})
  for (const [stats, entries] of [[snapshot, previous], [replay, facts]]) {
    if (!entries.length) continue
    stats.covered++
    stats.sentences += entries.length
    for (const fact of entries) {
      const context = item.url + ' ' + fact.text
      assert.ok(fact.text && quotes.has(fact.text), '找不到原句 ' + context)
      assert.equal(fact.url, item.url, context)
      assert.equal(fact.source, type === 'digest' ? '摘要' : '正文', context)
      assert.equal(fact.date, item.date, context)
      assert.ok(validGuideFact(item, fact), context)
    }
    for (const field of new Set(entries.flatMap(f => f.fields))) {
      stats.fields[field] = (stats.fields[field] || 0) + 1
    }
  }
  for (const old of previous) {
    if (!facts.some(f => f.text === old.text)) removed.push([item.url, old.text])
  }
  for (const fact of facts) {
    if (fact.fields.includes('价格') && !previous.some(f => f.text === fact.text && f.fields.includes('价格'))) {
      prices.push([item.url, fact.text])
    }
  }
}

console.log('采集时间', collectedAt, '总条数', items.length)
for (const [name, stats] of [['快照', snapshot], ['离线回放', replay]]) {
  console.log(name, '有攻略', stats.covered, '原句', stats.sentences, '各字段覆盖条数', stats.fields)
}
for (const [name, rows] of [['未再提取的旧句', removed], ['新增价格句', prices]]) {
  console.log(name, rows.length)
  for (const [url, text] of rows) console.log(url, text)
}

// 固定复核日。原始快照、通用提取、经人工补证的结果分开，绝不把购买小笺行数当原句数。
const today='2026-12-18'
const review=read('data/status-review.json'), coverage=read('data/coverage.json'), leads=read('data/review-queue.json')
const check=(rows,reviewed)=>buildAudit({items:rows,collectedAt},coverage,review,{},today,{bodies:cache,leads,reviewed})
const baseline=check(items,false),auto=check(replayed,false),combined=check(replayed,true)
for (const [name,a] of [['原始快照',baseline],['通用回放',auto],['回放及补证',combined]]) {
  assert.deepEqual(a.quality.errors,[])
  for(const section of ['current','merged']){
    const {counts:c,fields}=a[section].summary
    console.log(name,section,c.记录,'攻略',c.有攻略,'购买路径',c.有购买路径,'售价',fields.价格||0,'近期缺攻略',c.近期缺购买攻略,
      '关联正文',c.关联正文补充攻略||0,'人工',c.人工补充攻略||0,'节点',c.可信节点数)
  }
}
const merged=mergeHistory(replayed,review.items)
const rows=applyGuideEvidence(applyDateEvidence([...merged,...verifiedAdditions(merged)],{bodies:cache}),{bodies:cache})
const details=rows.map(x=>({...x,...info(x),status:statusFor(x,today)}))
console.log('预览',rows.length,'节点',details.reduce((n,x)=>n+x.status.events.length,0))
if(collectedAt==='2026-12-15T08:41:01.037Z'){
  const sample=baseline.merged.manual.filter(x=>x.missingGuide)
  assert.equal(sample.length,11)
  assert.equal(sample.filter(x=>cache[x.url]?.text).length,3)
  assert.equal(baseline.current.summary.counts.近期缺购买攻略,4)
  assert.equal(merged.length,491)
  assert.equal(rows.length,492)
  assert.equal(details.reduce((n,x)=>n+x.status.events.length,0),132)
  assert.equal(combined.merged.summary.counts.日历疑似重复组,0)
  const visible=details.filter(x=>merged.some(y=>x.url===y.url))
  const stats=combined.merged.summary
  assert.equal(visible.filter(x=>x.facts.length).length,stats.counts.有攻略)
  assert.equal(visible.filter(x=>{const c=guideCoverage(x.facts);return c.product&&c.path}).length,stats.counts.有购买路径)
  assert.equal(visible.filter(x=>guideCoverage(x.facts).tags.has('价格')).length,stats.fields.价格)
  for(const {url} of sample){
    const x=details.find(r=>r.url===url)
    assert.ok(x.purchase && x.purchase===purchases[url],url)
    assert.ok(buyingGuide(x).some(([label])=>label==='待核'))
    const c=guideCoverage(x.facts)
    assert.equal(c.product&&c.path,x.brand!=='名创优品')
    console.log(x.title,c.path?'有路径':'待核路径',x.purchase.sources.length,'项依据')
  }
  const tea=details.filter(x=>x.facts.some(f=>f.text.includes('四杯预存')||f.label==='四杯预存')&&x.ip_name==='原神')
  assert.equal(tea.length,2)
  assert.equal(tea.filter(x=>x.status.events.some(e=>e.date==='2026-12-21')).length,1)
  assert.equal(combined.merged.summary.counts.近期缺购买攻略,1)
}
