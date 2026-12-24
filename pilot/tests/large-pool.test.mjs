import test from 'node:test'
import assert from 'node:assert/strict'
import {execute} from '../daily.mjs'
import {discover} from '../discover.mjs'
import {historyIndex,processBatch} from '../batch.mjs'

// 只注入合成原稿、原文复测页与内存存储。第 101、201 篇为不同网址的同一场官宣。
const date='2026-12-21',batch=date+'-many',checkedAt=date+'T13:04:00Z',now=Date.parse(checkedAt)
const url=i=>'https://socialbeta.com/campaign/'+(20000+i)
const title='新雨茶馆 × 《风灯邮局》 冬季联名'
const body='新雨茶馆今日官宣携手《风灯邮局》，在上海门店推出联名陶瓷杯。'
const items=Array.from({length:205},(_,i)=>({
  url:url(i+1),title,body:i===100||i===200?body:'等待更多材料。',date,checkedAt,
  public:true,sourceId:'socialbeta-index',source:'SocialBeta'
}))

test('多批原稿共用审核与回读，第二批可新增，第三批同场重复被拦截，冻结后不能改写',async()=>{
  const data=new Map()
  const storage={read:(k,d)=>structuredClone(data.get(k)??d),save:(k,v)=>data.set(k,JSON.parse(JSON.stringify(v)))}
  const listing=items.map(d=>'<li><div class="tit"><a href="'+d.url+'">'+d.title+
    '</a></div><span class="date">'+date+'</span></li>').join('')
  const read=async u=>u==='https://socialbeta.com/campaign'?listing:
    '<title>'+title+'｜SocialBeta</title><div class="info_cam">'+date+'</div>'+
    '<div class="cont_cam"><div class="content">'+items.find(d=>d.url===u).body+'</div></div>'
  const collect=opts=>discover({...opts,sourceIds:['socialbeta-index'],delayMs:0,read})
  const images={delayMs:0,retries:0,imageDigest:async()=>null,fetchHtml:read}
  const run=mode=>execute(['--'+mode,'--batch',batch],{storage,collect,clock:()=>now,images})
  const get=name=>data.get('daily/'+batch+'/'+name+'.json')
  const scan=await run('scan')
  assert.equal(scan.received,205)
  assert.deepEqual(scan.chunks.map(x=>x.read),[100,100,5])
  const plan=await run('plan')
  assert.deepEqual([plan.targets,plan.planned,plan.skipped,plan.calls],[205,1,204,0])
  assert.equal(get('admission').items[0].base.url,url(101))
  assert.match(get('admission').skipped.find(x=>x.url===url(201)).reason,/重复/)
  assert.equal((await run('plan')).inputHash,plan.inputHash)
  assert.equal((await run('apply-local')).actual.inserted,1)
  const report=await run('reconcile')
  assert.deepEqual([report.complete,report.latest,report.calls,report.cloudWrites],[true,1,0,0])
  assert.equal(data.has('ledger.json'),false)
  get('raw').items[200].body='原文变动'
  await assert.rejects(run('plan'),/原稿/)
})

test('超过 100 篇的旧版散稿、快照错配和放大付费上限均拒绝',async()=>{
  const base=historyIndex({local:true,items:[]})
  const run=(patch={},maxCalls=100)=>processBatch({batch,items,...patch},{now,batch,base,ledger:{},maxCalls})
  await assert.rejects(run(),/同批快照/)
  await assert.rejects(run({baseline:'0'.repeat(64),targets:[]}),/同批快照/)
  await assert.rejects(run({baseline:base.snapshotHash,targets:[]},101),/模型调用上限/)
})
