import test from 'node:test'
import assert from 'node:assert/strict'
import { planAdmissions } from '../admission.mjs'
import { reconcileRun } from '../reconcile.mjs'
import { bodyInput } from '../recognition-protocol.mjs'
import { hash } from '../store.mjs'
import { batchSQL } from '../../src/migrate-details.js'

const day='2026-12-19', readAt=day+'T02:00:00Z', now=Date.parse(readAt)+60000
const batch=day+'-reconcile'
function source(id) {
  const brand='石桥咖啡'+id, ip_name='未知星球', url='https://socialbeta.com/campaign/1030'+id
  const title=brand+' × '+ip_name+' 周边上市'
  const official={url:'https://shop.example.org/article/'+id,action:'已核官宣',name:brand,
    quote:brand+'与'+ip_name+'推出联名陶瓷杯。',checkedAt:readAt,date:day,region:'cn'}
  const base={title,brand,ip_name,url,pub_date:day,region:'cn',category:'toy',brand_track:'food',source:'SocialBeta'}
  const proposed={...base,official,cover:{url:'https://image.example.org/cup'+id+'.jpg',article:url,
    sameEvent:true,checkedAt:readAt,sha256:'a'.repeat(64)}}
  const doc={url,title,body:official.quote,date:day,public:true,checkedAt:readAt}
  return {proposed,doc}
}
function recognizedSource(id) {
  const {proposed,doc}=source(id)
  const {brand,ip_name}=proposed
  const docId='d'+id
  doc.recognition={status:'recognized',docId,inputHash:hash(bodyInput(doc)),results:[{
    docId,fragmentId:'s1',type:'collab',announcement:'claimed',market:'cn',issuer:{name:brand,refs:[1]},
    participants:[{name:brand,role:'brand',refs:[1]},{name:ip_name,role:'ip',refs:[1]}],
    products:[{name:'陶瓷杯',refs:[1]}],events:[],conflicts:[],missing:[]}]}
  return {proposed,doc}
}
const stored=(base,id)=>({...base,id,created_at:readAt,cities:null,channels:null,region_scope:null,last_verified_at:null})
function run() {
  const {official,cover,...base}=source(1).proposed
  const old=stored({...base,tier:'archive',fingerprint:'旧值',product:null,start_date:null,end_date:null,phase:null,
    date_source:null,also_urls:null,also_sources:null,image_url:null,collab_type:'collab',completeness:5},10)
  const before={readAt,items:[old],detailsAvailable:true,details:[]}
  const [a,b,c]=[2,3,4].map(recognizedSource)
  b.proposed.cover=null
  c.proposed.pending=true
  const pool={batch,items:[a.doc,b.doc,c.doc],proposed:[a.proposed,b.proposed,c.proposed]}
  const admission=planAdmissions(before,pool,now)
  assert.equal(admission.items.length,2)
  const additions=admission.items.map(({base},i)=>stored(base,15+i))
  const after={...structuredClone(before),items:[structuredClone(old),...additions]}
  return {before,admission,after,receipts:additions.map(({id,url})=>({id,url})),now}
}

test('同批全列回读，实际推荐和图片按正式页面计数，空扩展未误报交付',()=>{
  const r=run()
  const report=reconcileRun(r)
  // 召回优先：b 缺封面仍 featured，推荐计数含无图条目。
  assert.deepEqual(report.actual,{inserted:2,featured:2,details:0})
  assert.equal(report.complete,true)
  assert.deepEqual(report.rows.map(x=>[x.status,x.featured,x.images,x.detailStatus]),[
    ['已交付',true,1,'未批准'],['已交付',true,0,'未批准'],['未批准',false,0,'未批准']])
  r.receipts.pop()
  r.after.items.pop()
  const part=reconcileRun(r)
  assert.equal(part.complete,false)
  assert.equal(part.rows[1].status,'未交付')
  assert.equal(part.actual.inserted,1)
  assert.equal(part.planned.inserted,2)
})

test('明确的本地初始空快照可增量写入，云空库依然拒绝',()=>{
  const before={readAt,local:true,items:[],detailsAvailable:true,details:[]}
  const {doc,proposed}=source(2)
  const admission=planAdmissions(before,{batch,proposed:[proposed],items:[doc]},now)
  const after={...before,items:[stored(admission.items[0].base,1)]}
  const data={before,admission,receipts:[{id:1,url:doc.url}],after,now}
  assert.equal(reconcileRun(data).actual.inserted,1)
  assert.throws(()=>reconcileRun({...data,before:{...before,local:false}}))
  assert.throws(()=>reconcileRun({...data,after:{...after,local:false}}))
})

test('早官宣的主表回执完整仍须区分实际推荐，未来节点审核后可补足展示资格',()=>{
  const before={readAt,local:true,items:[],detailsAvailable:true,details:[]}
  const {doc,proposed}=source(2)
  doc.date=proposed.pub_date='2026-10-07'
  proposed.official.start={date:'2026-12-22',kind:'start',quote:'2026年12月22日联名杯上市',url:proposed.official.url}
  const admission=planAdmissions(before,{batch,proposed:[proposed],items:[doc]},now)
  const after={...before,items:[stored(admission.items[0].base,1)]}
  const data={before,admission,receipts:[{id:1,url:doc.url}],after,now}
  const report=reconcileRun(data)
  assert.ok(report.complete)
  assert.equal(report.planned.featured,1)
  assert.equal(report.actual.featured,0)
  assert.equal(report.displayMatches,false)
  assert.match(report.rows[0].visibilityReason,/已发布节点/)
  const final=reconcileRun(deliver(data,0))
  assert.ok(final.displayMatches)
  assert.equal(final.actual.featured,1)
})

test('批次错位、冒认新增、少回执、变更旧值、伪造语句及未授权扩展均中止',()=>{
  for (const change of [
    r=>r.admission.baseline='fake', r=>r.admission.batch='2026-12-18-test',
    r=>r.after.local=true, r=>r.after.detailsAvailable=false,
    r=>r.after.items[0].product='另一件商品', r=>r.after.items[1].region_scope='city',
    r=>r.after.items[1].tier='archive', r=>r.after.items[1].also_urls='[]',
    r=>r.receipts.reverse(), r=>r.receipts[0].id=10, r=>r.receipts.pop(),
    r=>r.after.items.pop(), r=>r.admission.items[0].sql+=' -- changed',
    r=>r.admission.items[0].base.tier='archive',
    r=>r.after.details.push({collab_id:10,state:'withheld',updated_at:readAt,checked_at:null,
      revision:1,import_batch:null,image_source:null,images:[],guide:[],events:[]})
  ]) {
    const r=run()
    change(r)
    assert.throws(()=>reconcileRun(r),String(change))
  }
})

function deliver(r,idx=1) {
  const base=r.after.items[idx], id=base.id
  const old=r.before.details.find(x=>x.collab_id===id)||null
  const quote='2026年12月22日联名杯上市'
  const url='https://brand.example.org/post'
  const event={date:'2026-12-22',kind:'start',label:'上市',scope:'南京',quote,checkedAt:readAt,
    url,sources:[{name:'官方',url,quote}]}
  const guide=[{fields:['商品'],url:base.url,source:'正文',date:base.pub_date,text:'现场有联名杯出售'}]
  const next={collab_id:id,state:'published',guide,images:[],image_source:null,events:[event],checked_at:readAt}
  const entry={id,base,old,next,approval:hash({id})}
  const sql=batchSQL([entry])
  const plan={batch,inputHash:hash('sample'),readAt,items:[{...entry,...sql}],skipped:[]}
  const delivery={...plan,digest:hash(plan)}
  const d={...next,revision:(old?.revision||0)+1,import_batch:sql.tag,updated_at:readAt}
  return {...r,delivery,after:{...r.after,details:[structuredClone(d)]}}
}

test('同批主表和 A6 计划按真实 ID 与原值验收，历史空缺可补，人工和撤回不可覆盖',()=>{
  for (const idx of [0,1]) {
    const report=reconcileRun(deliver(run(),idx))
    assert.equal(report.actual.details,1)
    const row=report.rows.find(x=>x.detailStatus==='已交付')
    assert.equal(row.stage,idx?'new':'gap')
    assert.equal(row.guide,1)
    assert.equal(row.events,1)
  }
  for (const change of [r=>r.after.details.pop(),r=>r.after.details[0].events=[],
    r=>r.after.details[0].revision++,r=>r.delivery.digest='篡改']) {
    const r=deliver(run())
    change(r)
    assert.throws(()=>reconcileRun(r))
  }
  for (const patch of [{state:'withheld'},{import_batch:null},{guide:[{text:'已审核'}]}]) {
    const r=run()
    r.before.details=[{collab_id:10,state:'published',revision:3,import_batch:'old',images:[],guide:[],
      events:[],checked_at:null,image_source:null,updated_at:readAt,...patch}]
    assert.throws(()=>reconcileRun(deliver(r,0)),/覆盖/)
  }
})
