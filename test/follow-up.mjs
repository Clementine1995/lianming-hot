import assert from 'node:assert/strict'
import { followUp, planSearch } from '../src/follow-up.js'
import { buildQueue, selector, recordEvidence } from '../src/review-status.js'
import { mergeHistory, statusFor } from '../guide/status.js'
import { applyDateEvidence } from '../guide/date-evidence.js'
import { buildAudit, markdown } from '../src/audit.js'
import { verified } from '../guide/verified.js'

const today='2026-12-18', now=Date.parse(today+'T05:00Z')
const x={url:'https://socialbeta.com/campaign/demo',brand:'瑞幸',ip_name:'原神',region:'cn',
  title:'瑞幸 × 原神 第一波联名套餐',date:'2026-12-14'}
const first={date:x.date,label:'第一波上新',quote:'第一波12月14日上新',scope:'联名套餐',kind:'start'}
const verification={checkedAt:today,events:[first]}
const rows=buildQueue([{url:x.url,verification}],[],[x],today)
const searchSource={id:'so-news',name:'360资讯·补搜',urlTemplate:'https://news.so.com/ns?q={keyword}',delayMs:0}
const state={today,now,items:[x],rows,selector,recordEvidence,pause:async()=>{},search:searchSource}
const hit=(url,title)=>'<div class="res-list"><a href="'+url+'" title="'+title+'"></a><span class="time">'+today+'</span><p class="summary">官方宣布12月21日开售</p></div>'
const article='https://nowre.com/fashion/demo'
const title='瑞幸 × 原神 第二波联名套餐'
const search=[hit(article,title),hit('https://example.com/1','小米 × 名侦探柯南 联动'),
  hit('https://localhost/1',title),hit('https://user@socialbeta.com/1',title),hit('https://127.0.0.1/1',title),
  hit('https://nowre.com/2',title+'日本限定'),hit('https://news.example.com/3',title)].join('')
const requests=[]
const read=async url=>{
  requests.push(url)
  if(url.startsWith('https://news.so.com/ns?'))return search
  assert.equal(url,article)
  return '<div class="info-common-cont">瑞幸官方宣布与原神联动。第二波联名套餐12月20日正式开售。限定店贴纸售罄，周边补货请看小程序。</div>'
}
const result=await followUp({...state,read})
assert.equal(result.checked,1)
assert.equal(result.errors.length,0)
assert.deepEqual(result.manual.map(x=>x.url).sort(),['https://news.example.com/3','https://nowre.com/2'])
assert.ok(result.searches.length<=8)
assert.equal(requests.at(-1),article)
assert.equal(rows[0].dateReports.length,1)
assert.ok(rows[0].dateReports[0].updates.some(c=>c.tags.includes('售罄')&&c.tags.includes('补货')))
const display=()=>applyDateEvidence(mergeHistory([x],rows))[0]
const dates=r=>statusFor(r,today).events.map(e=>e.date)
assert.deepEqual(dates(display()),[x.date,'2026-12-20'])
assert.equal(display().dateEvidence[0].sources[0].url,article)
assert.deepEqual(dates({...display(),cloudId:1}),[x.date])
assert.deepEqual(dates({...display(),verification:{...verification,events:[]}}),[])
assert.deepEqual(dates({...display(),verification:{...verification,events:[{...first,kind:'final'}]}}),[x.date])
assert.deepEqual(dates({...display(),verification:{...verification,events:[{...first,label:'第二波上线'}]}}),[x.date])
assert.deepEqual(dates({...display(),changedAt:'2026-12-19'}),[])
const report=buildAudit({items:[x]}, {}, {items:rows,tracking:result},{},today)
assert.equal(report.discovery.counts.candidates,1)
assert.equal(report.discovery.counts.confirmed,0)
assert.match(markdown(report),/补货/)
assert.match(markdown(report),/同组合站外线索/)
assert.equal(report.merged.summary.counts.可信节点数,2)
assert.deepEqual(rows[0].verification,verification)
const future={...state,items:[display()],now:now+7*86400000,today:'2026-12-25',previous:result}
assert.ok(planSearch(future).jobs.some(j=>j.query.includes('攻略')))
const fail=await followUp({...future,read:async()=>{throw Error('HTTP 429')}})
assert.ok(fail.errors.some(e=>e.url===article))
assert.ok(rows[0].dateReports[0].dateContext.length)
assert.deepEqual(dates(display()),[x.date])
const retry=await followUp({...future,now:future.now+7*86400000,items:[display()],read:async url=>
  url===article?'<div class="info-common-cont">瑞幸 × 原神 第二波宣布延期。</div>':''})
assert.equal(retry.checked,1)
assert.equal(rows[0].dateReports.length,1)
assert.ok(rows[0].dateReports[0].dateWithdrawn)
assert.deepEqual(dates(display()),[x.date])
const stopped=await followUp({...future,rows:[{...rows[0],reviewDays:null}],read:async()=>''})
assert.ok(stopped.searches.every(j=>!j.owner))
assert.equal(stopped.checked,0)
const example={url:x.url,local:x}
recordEvidence(example,'<div class="content">瑞幸官方宣布与原神联动，12月18日开售。</div>',today)
assert.ok(example.dateContext.length)
recordEvidence(example,'<div class="content">瑞幸联动原神已取消</div>','2026-12-19')
assert.deepEqual(mergeHistory([{...x,dateContext:[first]}],[example])[0].dateContext,[])
assert.ok(example.changedAt)

// 两篇报道只在明确同场时复用时间线，原文撤回、不同区域或新波次不借用。
const main={...x,url:'https://m.163.com/dy/article/LE4P088S0519EGA0.html#d3',start_date:first.date}
const earlier={...main,url:verified[main.url].relatedUrl}
const related=applyDateEvidence([main,earlier])
assert.equal(related[1].relatedEvent.url,main.url)
assert.ok(related[1].relatedEvent.dates.includes('2026-12-21'))
assert.deepEqual(dates(related[1]),[])
assert.equal(buildAudit({items:[main,earlier]}, {}, {},{},today).merged.summary.counts.近期节点待核,0)
for(const change of [{changedAt:today},{region:'overseas'},{start_date:'2026-12-20'},{cloudId:1},
    {verification:{checkedAt:today,events:[]}}]){
  assert.equal(applyDateEvidence([main,{...earlier,...change}])[1].relatedEvent,undefined)
}
assert.equal(applyDateEvidence([{...main,changedAt:'2026-12-19'},earlier])[1].relatedEvent,undefined)

// 真实网络请求由 read 隔离。用超过配额的结果验证下批接续及站外 URL 过滤。
const plenty=Array.from({length:11},(_,i)=>hit('https://nowre.com/fashion/phase'+i,title)).join('')
const limited={...state,rows:buildQueue([],[],[x],today),read:async url=>
  url.startsWith('https://news.so.com/')?plenty:'<div class="info-common-cont">瑞幸 × 原神 周边补货。</div>'}
const one=await followUp(limited)
assert.deepEqual([one.checked,one.waiting],[8,3])
const two=await followUp({...limited,items:mergeHistory([x],limited.rows),previous:one,read:async url=>
  url.startsWith('https://news.so.com/')?'':limited.read(url)})
assert.deepEqual([two.checked,two.waiting],[3,0])
assert.equal(new Set(limited.rows[0].dateReports.map(x=>x.url)).size,11)
console.log('站外补搜、关联正文、同场去重、配额轮转、失败与撤回回归通过')
