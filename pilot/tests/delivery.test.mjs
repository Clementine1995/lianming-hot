import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { plan } from '../analyze.mjs'
import { index, revision } from '../store.mjs'
import { processBatch } from '../workbuddy.mjs'
import { makeInput } from '../intake.mjs'
import { planDelivery, verifyDelivery, liveView } from '../delivery.mjs'
import { buyingGuide, info } from '../../guide/info.js'
import { publicData } from '../../guide/cloud.js'
import { statusFor } from '../../guide/status.js'

const date='2026-12-19',checkedAt=date+'T01:02:00Z',now=Date.parse(checkedAt)+10_000
const url='https://socialbeta.com/campaign/12345',batch=date+'-test'
const brand='灯塔咖啡',ip_name='星屿城',region='cn'
const doc={url,date,title:'灯塔咖啡 × 星屿城 冬季联名',checkedAt,public:true,
  body:'灯塔咖啡携手星屿城正式推出联名陶瓷杯。联名陶瓷杯售价29元。12月23日在上海门店发售。未审核内部测试原文。'}
const factRows=[['合作',[brand,ip_name],[1]],['商品','联名陶瓷杯',[1]],['单品价','联名陶瓷杯',[2],'29元'],['渠道','上海门店',[3]]]
const official={name:'灯塔咖啡官方',url:'https://brand.example.org/winter',date,product:'陶瓷杯',
  quote:'灯塔咖啡 × 星屿城联名陶瓷杯2026年12月23日在上海门店发售。',quotes:['联名陶瓷杯售价29元。']}
const event={date:'2026-12-23',kind:'start',label:'发售',scope:'上海门店',quote:official.quote}
const table={id:'bigint primary key',title:'text',brand:'text',ip_name:'text',url:'text',pub_date:'date',
  image_url:'text',tier:'text',region:'text',source:'text',product:'text',created_at:'timestamptz',category:'text',
  start_date:'date',end_date:'date',date_source:'text',phase:'text',brand_track:'text',fingerprint:'text',
  also_urls:'text',also_sources:'text',region_scope:'text',cities:'text',channels:'text',completeness:'smallint',
  last_verified_at:'timestamptz',collab_type:'text'}
const base={...Object.fromEntries(Object.keys(table).map(k=>[k,null])),id:87,url,brand,ip_name,region,
  title:doc.title,pub_date:date,source:'SocialBeta·跨界联名',tier:'featured',image_url:'https://cdn.example.org/cup.jpg',
  category:'food',collab_type:'collab'}
const snap={readAt:checkedAt,items:[base],detailsAvailable:true,details:[]}

async function sample({fresh=false,article=doc,facts=factRows,row=base}={}) {
  const before=fresh ? {...snap,items:[{...base,id:86,url:'https://socialbeta.com/campaign/25',title:'已有旧品'}]} :
    {...snap,items:[row]}
  const proposal={...row,official:{...official,action:'已核官宣',checkedAt,region}}
  const input=makeInput({batch,items:[article],proposed:[proposal]},before,now)
  const excerpts={[revision(article)]:{requestId:plan(article).id,facts}}
  const report=await processBatch(input,{batch,now,base:index(before.items),ledger:{},excerpts})
  assert.equal(report.budget.calls,0)
  assert.equal(report.items.length,1)
  const d={id:row.id,url,action:'批准补缺',brand:row.brand,ip_name:row.ip_name,region,checkedAt,
    version:report.items[0].version,official,guide:[1,2,3],events:[event]}
  const delivery={batch,inputHash:report.inputHash,items:[d],receipts:fresh?[{id:row.id,url}]:[]}
  const snapshot={...snap,items:fresh?[...before.items,row]:[row]}
  const build=(patch={},source=snapshot)=>planDelivery(source,report,{...delivery,items:[{...d,...patch}]},now)
  return {report,delivery,build,snapshot}
}

test('本批新增须实际回执，存量精确匹配主 URL，不从主表推断或自动发布',async()=>{
  const {build,report,delivery,snapshot}=await sample({fresh:true})
  assert.equal(report.ready.length,0)
  assert.equal(build().items.length,1)
  assert.equal(planDelivery(snapshot,report,{...delivery,receipts:[]},now).items.length,0)
  for (const patch of [{inputHash:'xxx'},{batch:'X'},{items:delivery.items.concat(delivery.items)}])
    assert.throws(()=>planDelivery(snapshot,report,{...delivery,...patch},now))
  for (const patch of [{readAt:'2026-12-18T12:00:00Z'},{detailsAvailable:false},
    {details:[{collab_id:87,state:'published'}]}]) assert.throws(()=>build({},{...snapshot,...patch}))
  for (const patch of [{url:'https://example.org/a',also_urls:JSON.stringify([url])},{title:'另篇'},
    {brand:'另一家'},{region:'overseas'},{end_date:'2026-12-18'}])
    assert.equal(build({},{...snap,items:[{...base,...patch}]}).items.length,0)
  assert.equal(build({events:[]},{...snap,items:[{...base,start_date:'2027-02-20',date_source:'模糊日期推断'}]})
    .items[0].next.events.length,0)
})

test('仅补节点也不得使旧版绑定攻略失效',async()=>{
  const {build}=await sample()
  const old={collab_id:87,revision:3,state:'published',import_batch:'old',checked_at:null,
    updated_at:checkedAt,guide:[{linked:true,bind:{revision:3}}],images:[],events:[],image_source:null}
  const plan=build({guide:[]},{...snap,details:[old]})
  assert.equal(plan.items.length,0)
  assert.match(plan.skipped[0].reason,/版本绑定/)
})

test('拒绝旧审批、撤回、未核价、伪造公告、非确定日期与错配波次，支持分波一手引文',async()=>{
  const {build}=await sample()
  for (const patch of [{action:'撤回'},{action:'新增'},{guide:[99]},{version:'旧版'},{id:99},{checkedAt:date+'T01:01:59Z'},
    ...[{quotes:[]},{quotes:['套餐售价29元']},{quotes:['售价129元']},{url},{url:'https://www.163.com/dy/news'},
      {url:'https://127.0.0.1/test'},{quote:'活动取消'}].map(o=>({official:{...official,...o}})),
    ...[{kind:'pending'},{date:'2026-12-24'},{label:'第二弹开售'},{kind:'end',label:'截止'},
      {quote:'预计12月23日发售'},{scope:'<img>'}].map(p=>({events:[{...event,...p}]}))])
    assert.equal(build(patch).items.length,0,JSON.stringify(patch))
  for (const quote of ['2026年12月下旬开售','2026年12月23日前后开售','2026年12月23日报道日','12月23日开售']) {
    assert.equal(build({guide:[],official:{...official,quotes:[quote]},events:[{...event,quote}]}).items.length,0)
  }
  const second={...event,date:'2027-01-05',label:'第二弹发售',quote:'第二弹2027年1月5日发售'}
  const good=build({official:{...official,quotes:[...official.quotes,second.quote]},events:[second,event]})
  assert.deepEqual(good.items[0].next.events.map(e=>e.date),['2026-12-23','2027-01-05'])
  assert.equal(good.items[0].next.events[1].sources[0].url,official.url)
})

test('场馆官宣只支持活动区间，不能据此发布未核实的商品或票价',async()=>{
  const row={...base,brand:'上海青木宾馆',title:'上海青木宾馆 × 星屿城三周年联名'}
  const article={...doc,title:row.title,body:'上海青木宾馆携手星屿城正式推出三周年联名活动和限定套餐。'}
  const {build}=await sample({article,row,facts:[['合作',[row.brand,ip_name],[1]],['商品','限定套餐',[1]]]})
  const quote='2026年12月23日-2027年1月5日'
  const proof={name:'星屿城官方',url:'https://island.example.org/news',date,
    city:'上海',venue:'青木宾馆',occasion:'三周年',quote:'星屿城三周年特别活动开启\n上海市花园路青木宾馆\n'+quote}
  const decision={official:proof,guide:[],events:[
    {...event,quote,label:'活动开始',scope:'青木宾馆'},
    {date:'2027-01-05',kind:'end',label:'活动结束',scope:'青木宾馆',quote}
  ]}
  assert.equal(build(decision).items[0].next.events.length,2)
  assert.equal(build({...decision,guide:[1]}).items.length,0)
  assert.equal(build({...decision,official:{...proof,city:'南京'}}).items.length,0)
  assert.equal(build({...decision,events:[{...decision.events[0],label:'门票开售'}]}).items.length,0)
})

test('在内存 PostgreSQL 验证 A6 精确补缺、回读、正式展示、并发、隐藏及条件回退',async t=>{
  const db=new PGlite()
  t.after(()=>db.close())
  await db.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE TABLE collabs ('+
    Object.entries(table).map(([key,type])=>key+' '+type).join(',')+')')
  await db.query('INSERT INTO collabs SELECT * FROM jsonb_populate_record(NULL::collabs,$1)',[JSON.stringify(base)])
  await db.exec(readFileSync(new URL('../../db/details.sql',import.meta.url),'utf8'))
  const records=async table=>(await db.query('SELECT to_jsonb(t) AS row FROM '+table+' t')).rows.map(x=>x.row)
  const current=async()=>({...snap,items:await records('collabs'),details:await records('collab_details')})
  const run=async sql=>(await db.query(sql)).rows.length
  const {build}=await sample()
  const plan=build({},await current())
  const [{apply,rollback}]=plan.items
  assert.doesNotMatch(apply,/未审核内部测试原文|ledger|requestId|inputHash/)
  assert.equal(verifyDelivery(plan,snap,'preflight',now).length,1)
  await db.exec("BEGIN; UPDATE collabs SET tier='archive'")
  assert.equal(await run(apply),0)
  await db.exec('ROLLBACK; BEGIN; INSERT INTO collab_details(collab_id) VALUES (87)')
  assert.equal(await run(apply),0)
  assert.equal(build({},await current()).items.length,0)
  await db.exec('ROLLBACK')
  assert.equal(await run(apply),1)
  assert.equal(await run(apply),0)
  const after=await current()
  assert.deepEqual(verifyDelivery(plan,after,'apply',now),[{id:87,revision:1,featured:true,guide:3,events:1}])
  assert.equal(build({},after).items.length,0)
  assert.throws(()=>verifyDelivery({...plan,digest:'篡改'},after,'apply',now))
  const [x]=publicData(after).items
  assert.deepEqual(buyingGuide({...x,...info(x),status:statusFor(x,date)}).map(([k])=>k),['有什么','单品价','去哪找'])
  assert.equal(liveView(after,now).get(87).events[0].date,event.date)
  await db.exec("BEGIN; UPDATE collab_details SET events='[]',checked_at=NULL")
  assert.equal(build({},await current()).items.length,0)
  assert.equal(await run(rollback),0)
  await db.exec('ROLLBACK')
  assert.equal(await run(rollback),1)
  assert.equal(await run(rollback),0)
  const reverted=await current()
  assert.equal(verifyDelivery(plan,reverted,'rollback',now)[0].events,0)
  assert.equal(reverted.details[0].state,'withheld')
  assert.deepEqual(reverted.items,snap.items)
  assert.equal(build({},reverted).items.length,0)
  await db.exec("UPDATE collab_details SET state='published',import_batch='older',images='[\"https://example.org/image.jpg\"]',image_source='https://example.org'")
  const prior=await current(), fill=build({},prior)
  assert.equal(await run(fill.items[0].apply),1)
  assert.deepEqual((await current()).details[0].images,prior.details[0].images)
  assert.equal(await run(fill.items[0].rollback),1)
  assert.equal(verifyDelivery(fill,await current(),'rollback',now)[0].guide,0)
})
