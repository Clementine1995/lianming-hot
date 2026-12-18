import assert from 'node:assert/strict'
import { applyDateEvidence, applyGuideEvidence, pickDateContext } from '../guide/date-evidence.js'
import { info, validGuideFact, validPurchase, buyingGuide, guideCoverage } from '../guide/info.js'
import { statusFor,mergeHistory } from '../guide/status.js'
import { extractGuide } from '../src/guide.js'
import { buildQueue,recordEvidence } from '../src/review-status.js'
import { buildAudit } from '../src/audit.js'
import { purchases } from '../guide/purchase-notes.js'

// 一组虚构的新联名，由原文产生节点，不预置日期或补证。
const today='2026-12-18'
const title='松果铺 × 星际花房 第二波「夜航」礼盒'
const raw=title+'官方宣布12月21日正式开售'
const more=title+'将于12月21日正式开售，官网礼盒售价129元'
const x={url:'https://socialbeta.com/campaign/new',title,brand:'松果铺',ip_name:'星际花房',region:'cn',date:today}
x.guide=extractGuide(x,raw)
x.dateContext=pickDateContext(x,raw)
const report={...x,date:'2026-12-17',url:'https://nowre.com/fashion/new'}
const read=(text,changes={})=>{
  const r={...report,...changes}
  recordEvidence(r,'<div class="info-common-cont">'+text+'</div>',today)
  return {...r,dateContextAt:today}
}
const linked=read(more)
const main={...x,also_urls:[linked.url],dateReports:[linked]}
const view=(r=linked,change={})=>applyGuideEvidence(applyDateEvidence([{...main,dateReports:[r],...change}]))[0]
const shown=view()
const [source]=shown.relatedGuide
assert.equal(source?.url,report.url)
assert.equal(source.date,report.date)
assert.equal(source.quote,more)
assert.ok(source.fields.includes('价格') && source.fields.includes('渠道'))
assert.ok(!validGuideFact(x,source))
assert.deepEqual(shown.guide,x.guide)
assert.equal(statusFor(shown,today).events.length,1)
assert.ok(new Map(buyingGuide({...shown,...info(shown),status:statusFor(shown,today)})).get('单品价').includes('129元'))
const audit=buildAudit({items:[main]},{},{},{},today,{bodies:{[x.url]:{text:raw}}})
assert.equal(audit.current.summary.counts.关联正文补充攻略,1)
assert.equal(audit.merged.summary.counts.近期缺购买攻略,0)
for (const change of [{brand:'另一家'},{ip_name:'另一部'},{region:'overseas'},{product:'另一款'},
    {date:'2026-12-16'},{dateWithdrawn:true},{changedAt:today},{error:'429'},{guide:[]},
    {guide:[{...linked.guide[0],text:more.replace('129','19')}]},{dateContext:[]}]) {
  assert.deepEqual(view({...linked,...change}).relatedGuide,[],JSON.stringify(change))
}
for (const [before,after] of [['第二波','第一波'],['夜航','晨曦'],['12月21日','12月22日'],['礼盒','套装'],
    ['官网','日本官网'],['正式开售','开启预约'],['129元','129元，活动取消']]) {
  assert.deepEqual(view(read(more.replaceAll(before,after))).relatedGuide,[],after)
}
for(const change of [{also_urls:[]},{cloudId:1},{verification:{checkedAt:today,events:[]}},
    {changedAt:today},{dateWithdrawn:true},{dateContext:[]},{dateContext:pickDateContext(x,raw+'，仅限京东')},
    {guide:extractGuide(x,raw+'，礼盒售价99元')}]) assert.deepEqual(view(linked,change).relatedGuide,[])
assert.deepEqual(view({...linked,guide:[{...linked.guide[0],url:x.url}]}).relatedGuide,[])
const otherCity=view(read(more.replace('将于','在重庆将于')),{dateContext:pickDateContext(x,raw.replace('官方宣布','官方宣布在南京'))})
assert.deepEqual(otherCity.relatedGuide,[])
const reservation={checkedAt:today,events:[{kind:'start',label:'第二波预约开始',scope:'官网',date:'2026-12-21',quote:raw}]}
assert.deepEqual(view(linked,{verification:reservation}).relatedGuide,[])
const mixed='松果铺 × 星际花房首波联名礼盒12月14日亮相。第二波联名礼盒12月21日开售。'
assert.deepEqual(view(read(mixed.replace('亮相','亮相，限购1件')),{dateContext:pickDateContext(x,mixed.replace('首波','官方宣布首波'))}).relatedGuide,[])
const cleared=buildQueue([{url:main.url,local:main}],[],[{...x,guide:[]}],today)
assert.deepEqual(cleared[0].local.guide,[])
assert.deepEqual(info(mergeHistory([],cleared)[0]).facts,[])
const earlier=extractGuide(x,'第一波联名礼盒在官网开售。第二波推出联名礼盒。')
assert.ok(!guideCoverage(earlier,{label:'第二弹上新',scope:'礼盒'}).path)
assert.ok(guideCoverage(earlier,{label:'第一弹上新',scope:'礼盒'}).path)
assert.deepEqual(info({...main,pending:true}).facts,[])
assert.deepEqual(info({...main,verification:{events:[]}}).facts,[])
assert.deepEqual(info({...main,cloudId:1,verification:{events:[]}}).facts,x.guide)

for(const [url,note] of Object.entries(purchases)){
  const item={url,title:note.title,brand:note.brand,ip_name:note.ip,region:note.region,product:note.product}
  const select=change=>applyGuideEvidence([{...item,...change}])[0].purchase
  assert.equal(select({}),note)
  for(const invalid of [{source:''},{quote:''},{date:'2026-02-30'},{date:'2099-01-01'},
    {checkedAt:''},{url:'javascript:alert(1)'},{url:'https://admin:pw@example.org/'}]){
    assert.ok(!validPurchase({...note,sources:[{...note.sources[0],...invalid},...note.sources.slice(1)]}))
  }
  for (const change of [{title:note.title+' 新款'},{product:'新商品'},{cloudId:42},{region:'unknown'},
    {changedAt:today},{dateWithdrawn:true},{verification:{events:[],checkedAt:today}},
    {dateReports:[{url:note.sources[0].url,error:'失效'}]}]) assert.equal(select(change),undefined)
}
console.log('购买依据：新组合正文补充、原句、渠道与波次隔离、撤回和历史覆盖通过')
