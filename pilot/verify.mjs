// 12/18 真实增量回归。仅在试验材料所在机器离线读。考点和分组不参与采集、请求或核验。
import assert from 'node:assert/strict'
import { baseline, read, hash, revision } from './store.mjs'
import { plan } from './analyze.mjs'
import { stats } from './report.mjs'
import { buildReview, prepareWindow } from './review.mjs'
import { project } from './preview.mjs'
import { guideIssue, guideCoverage, info } from '../guide/info.js'

const {rows,summary} = read('report.json',{})
assert.ok(rows,'请先以本地缓存回放 12 月 16 日至 18 日的材料')
const sample = rows.filter(r=>r.date>='2026-12-16' && r.date<='2026-12-18')
assert.equal(hash(sample.map(r=>r.id).sort()),'b5d499d8d1e9502a86c03010ce0be2d8bbad57e7f7a147a10aa344af86f054e6',
  '25 篇材料已变化，不能直接复用本次计分。无需联网或付费。')
const row = id => sample.find(r=>r.url.includes('/'+id+'/') || r.url.endsWith('/'+id))
const passed = r=>r.status==='候选'?r.facts.filter(f=>!f.warning):[]
const has = (id,t,re)=>passed(row(id)).some(f=>f.type===t && re.test(f.evidence.join('')))
for(const r of sample) {
  assert.equal(revision(r),r.id)
  for(const f of passed(r)) {
    assert.deepEqual(f.refs.toSorted((a,b)=>a-b).filter((v,i,a)=>!i||v!==a[i-1]).map(i=>plan(r).lines[i-1]),f.evidence)
    assert.ok(f.evidence.some(s=>s.includes(f.subject)))
    if(f.amount) assert.ok(f.evidence.join('').replace(/\s/g,'').includes(f.amount.replace(/\s/g,'')))
  }
}
const metrics = stats(sample)
assert.equal(metrics.candidates,21)
assert.equal(metrics.channel,12)
assert.equal(metrics.price,5)
assert.equal(metrics.pricedPath,4)
assert.equal(metrics.unmatched,19)
assert.equal(row(29257).market,'cn')
assert.equal(row(1086490).market,'cn')
assert.equal(row(29256).market,'overseas')
assert.equal(row(1086370).market,'unknown')
assert.equal(row(1086721).market,'unknown')
assert.equal(row(1086537).market,'unknown')
for(const id of [29264,29250,29248,29256,29257,1086490,1086370,1086526]) assert.equal(row(id).status,'候选')
for(const id of [29252,1086549,1086519,'000000113.000032126.html']) assert.notEqual(row(id).status,'候选')
assert.ok(has(29264,'商品',/三款复联主题奶昔/))
assert.ok(has(29250,'赠品',/指定套餐.+随机获得/))
assert.ok(!has(29250,'渠道',/氛围店/))
assert.ok(has(29256,'限制',/中国内地暂未上线/))
assert.equal(row(29257).names.length,3)
assert.ok(has(29257,'渠道',/成都店.+NIKE 官方渠道/))
assert.ok(has(1086490,'渠道',/广州快闪店/))
assert.ok(has(1086370,'渠道',/HIDDENPPF\.COM/))
assert.ok(!has(1086370,'限制',/176/))
assert.ok(has(1086526,'渠道',/Awake NY 线下门店及官方网站/))
assert.ok(row(1086398).facts.some(f=>f.type==='抽选' && f.subject.includes('EQL') && f.warning.includes('时间')))
assert.ok(has(1086398,'渠道',/官网进行第二轮发售/))
assert.ok(passed(row(1086398)).filter(f=>f.type==='渠道').every(f=>!f.subject.includes('EQL')))
assert.ok(!passed(row(1086699)).some(f=>f.type.endsWith('价')))
assert.deepEqual(passed(row(1086556)).filter(f=>f.amount).map(f=>f.amount),['1,000 美元','148,500 日元'])
assert.deepEqual(passed(row('000003408.000001304.html')).filter(f=>f.amount).map(f=>f.amount),['¥26,400'])
assert.ok(summary.totals.reserved<=500000)
const base=baseline()
assert.equal(base.count,492)
const current=read('state.json',{})
const ledger=read('ledger.json',{})
const window=()=>prepareWindow(current,baseline(),'2026-12-16','2026-12-18')
const actual=window().resolve(ledger)
assert.deepEqual(actual.map(r=>r.id).sort(),sample.map(r=>r.id).sort())
const review=buildReview(actual)
assert.deepEqual(review.counts,{candidates:21,unmatched:19,compare:2,paused:4,ready:0})
const preview=project(review)
assert.deepEqual(project(review,'compare').items.map(x=>x.url).sort(),[row(29218).url,row(29229).url].sort())
assert.equal(project(review,'new').items.length,19)
assert.equal(project(review,'ready').items.length,0)
assert.equal(preview.items.flatMap(x=>x.guide).length,67)
assert.ok(preview.items.slice(0,4).every(x=>x.region==='cn'))
for (const x of preview.items) {
  assert.equal(guideIssue(x,{[x.url]:{text:current[x.url].body}}),undefined)
  assert.deepEqual(info(x).facts,x.guide)
  assert.ok(!base.known(x.url))
}
const coverage=preview.items.map(x=>guideCoverage(x.guide))
assert.equal(coverage.filter(x=>x.product&&x.path).length,11)
assert.equal(coverage.filter(x=>x.tags.has('价格')).length,5)
assert.equal(coverage.filter(x=>x.tags.has('渠道')).length,11)
assert.doesNotMatch(JSON.stringify(preview),/已于 12 月 17 日通过 EQL|"requestId"|"body"|"ledger"|__biz=/)
// 接口等价性测试，复用旧模型的编号结果，不声称 WorkBuddy 做过真实提取。
const notes=Object.fromEntries(actual.filter(r=>ledger[r.requestId]?.rows)
  .map(r=>[r.id,{requestId:r.requestId,facts:ledger[r.requestId].rows}]))
assert.deepEqual(project(buildReview(window().resolve({},notes))).items.map(x=>x.guide),preview.items.map(x=>x.guide))
assert.equal(buildReview(window().resolve({})).items.length,2)
console.log('本地接入通过，492 条基线、21 篇候选、67 条摘录、11 篇有渠道、5 篇有价格。')
console.log('25 篇实测正文、8 篇参照、限制、渠道及币种回归通过。')
console.table(['商品','渠道','价格','赠品'].map(type=>{
  const candidates=sample.filter(r=>r.status==='候选')
  return {类别:type,原规则:candidates.filter(r=>r.rules.some(f=>f.fields.includes(type))).length,
    试运行:candidates.filter(r=>passed(r).some(f=>type==='价格'?f.type.endsWith('价'):f.type===type)).length}
}))
