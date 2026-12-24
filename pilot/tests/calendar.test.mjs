import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { calendarCandidates, calendarReview, planDelivery, verifyDelivery } from '../delivery.mjs'
import { makeInput, select } from '../intake.mjs'

const date='2026-12-19',batch=date+'-independent',checkedAt=date+'T02:00:00Z',now=Date.parse(checkedAt)+1000
const url='https://www.gamersky.com/news/202612/1234.shtml'
const row={id:701,url,title:'月影 × 星屿城冬季游戏联动',brand:'月影',ip_name:'星屿城',region:'cn',pub_date:date,
  product:null,start_date:null,end_date:null,date_source:null,phase:null,category:'game',brand_track:null,
  collab_type:'collab',source:'游民星空',created_at:null,last_verified_at:null,fingerprint:'旧指纹',
  also_urls:null,also_sources:null,cities:null,channels:null,region_scope:null,completeness:5,image_url:null,tier:'archive'}
const doc={title:row.title,url,date,checkedAt,public:true,body:'月影携手星屿城正式宣布游戏内联动皮肤，冬季活动即将开始。'}
const pool={batch,proposed:[],items:[doc]}
const before={readAt:checkedAt,items:[row],detailsAvailable:true,details:[]}
const text='月影与星屿城联动，游戏内活动时间为2026年12月23日至2027年1月5日。'
const official={url:'https://games.example.org/news',name:'月影官方',region:'cn',date,quote:text}
const events=[
  {date:'2026-12-23',kind:'start',label:'游戏联动开始',scope:'游戏内',quote:text},
  {date:'2027-01-05',kind:'final',label:'游戏联动结束',scope:'游戏内',quote:text,whole:true}
]
const d={id:row.id,url,kind:'calendar',action:'批准补缺',brand:row.brand,ip_name:row.ip_name,
  checkedAt,region:'cn',guide:[],official,events}
function example(b=before,p=pool) {
  const {inputHash,items}=calendarReview(p,b,now)
  const item={...d,version:items[0]?.version}
  const delivery={batch,inputHash,receipts:[],items:[item]}
  const build=(patch={},after=b,extra={})=>planDelivery(after,null,
    {...delivery,items:[{...item,...patch}],...extra},now,{before:b,pool:p})
  return {delivery,build}
}

test('纯游戏不送商品模型，独立交付日历不依赖模型、攻略或商品候选',()=>{
  assert.equal(select(makeInput(pool,before,now),date,now).docs.length,0)
  const [item]=calendarCandidates(pool,before,now)
  assert.equal(item.id,row.id)
  const {build,delivery}=example()
  const plan=build()
  assert.equal(plan.items.length,1)
  assert.equal(plan.items[0].next.events.length,2)
  assert.deepEqual(plan.items[0].next.guide,[])
  assert.doesNotMatch(plan.items[0].apply,/冬季活动即将开始|inputHash|requestId/)
  const report={batch,live:false,inputHash:'other',coverage:{results:[]},items:[]}
  assert.equal(planDelivery(before,report,{...delivery,inputHash:'other'},now,{pool,before}).items.length,1)
  for (const status of ['已跳过','已撤回','等待模型']) {
    const paused={...report,paused:[{url,status}]}
    assert.equal(planDelivery(before,paused,{...delivery,inputHash:'other'},now,{pool,before}).items.length,
      status==='等待模型'?1:0)
  }
  assert.equal(planDelivery(before,null,delivery,now,{pool,before,
    decisions:{batch,items:[{url,action:'撤回'}]}}).items.length,0)
  assert.throws(()=>planDelivery(before,null,delivery,now,{before,pool:{...pool,items:[{...doc,body:doc.body+'已更正。'}]}}))
  assert.equal(build({version:'旧版'}).items.length,0)
  assert.equal(build({},{...before,items:[{...row,product:'人工补全'}]}).items.length,0)
  assert.equal(build({},{...before,items:[{...row,id:702}]}).items.length,0)
})

test('空本地库的拟新增须核实真实 ID 与同一主链接，不能冒领存量回执',()=>{
  const b={...before,local:true,items:[]},p={...pool,proposed:[{...row,id:undefined}]}
  const snap={...before,local:true}
  const {build}=example(b,p)
  for (const receipts of [[],[{id:702,url}],[{id:row.id,url:url+'x'}]])
    assert.equal(build({},snap,{receipts}).items.length,0)
  assert.equal(build({},snap,{receipts:[{id:row.id,url}]}).items.length,1)
  assert.throws(()=>calendarReview(pool,{...b,local:false},now))
})

test('日历只保留纯文本，完整核读、真实关联、待审、撤回和版本绑定逐项检查',()=>{
  const [item]=calendarCandidates({...pool,items:[{...doc,html:'<div>测试正文</div>',secret:'private'}]},before,now)
  assert.doesNotMatch(JSON.stringify(item),/"html"|测试正文|private/)
  for(const patch of [{dateConflict:true},{withdrawn:true},{truncated:true},{public:false},
      {checkedAt:'2026-12-17T01:00:00Z'}, {body:doc.body+'<div>正文</div>'},{body:doc.body+' 网传合作。'},
      {body:doc.body+' 密钥=bad'},{title:'另篇报道'}])
    assert.equal(calendarCandidates({...pool,items:[{...doc,...patch}]},before,now).length,0)
  const old={collab_id:row.id,state:'published',revision:1,import_batch:'previous',checked_at:null,
    updated_at:checkedAt,guide:[],events:[],images:[],image_source:null}
  for(const patch of [{state:'withheld'},{import_batch:null},{guide:[{linked:true}]},{checked_at:checkedAt},
      {events:[events[0]],checked_at:checkedAt}])
    assert.equal(calendarCandidates(pool,{...before,details:[{...old,...patch}]},now).length,0)
})

test('一手证据逐条核对真实动作、时效、地区、范围与整场，模型和推定不能补日期',()=>{
  const {build}=example()
  for (const patch of [{kind:'model'},{basis:'模型输出'},{action:'建议补缺'},{guide:[1]},{events:[]},
    {region:'overseas'},{checkedAt:'2026-12-18T01:00:00Z'},
    ...[{quote:'月影联动活动'}, {region:'overseas'}, {url}, {url:'https://127.0.0.1/'},
      {quote:text+'延期。'}, {source:'DeepSeek'}, {aliasConfirmed:false,aliases:{brand:'月影'}}]
      .map(o=>({official:{...official,...o}})),
    ...[{date:'2026-12-21'}, {quote:'2026年12月23日'}, {label:'正式开售'}, {label:'第二波开启'},
      {scope:'日本游戏内'}, {scope:'上海门店'}, {basis:'模型输出'}, {estimated:true}, {kind:'pending'}]
      .map(e=>({events:[{...events[0],...e}]})),{events:[{...events[1],whole:false}]}])
    assert.equal(build(patch).items.length,0,JSON.stringify(patch))
  for (const q of ['2026年12月23日预计开始','2026年12月下旬开始','2026年12月23日预约截止',
      '2026年12月23日前后开始','2026年12月23日发布于此','2026年12月23日线下门店活动开始',
      '2026年12月23日游戏内活动开始，但已取消','12月23日游戏内活动开始']) {
    const o={...official,quote:'月影与星屿城联动。',quotes:[q]}
    assert.equal(build({official:o,events:[{...events[0],quote:q}]}).items.length,0,q)
  }
})

test('多一手来源、异名核准、英文开售和日文跨旬日期需逐个核对，不移植别场',()=>{
  const overseas={...row,region:'overseas'}
  const {build}=example({...before,items:[overseas]})
  const quote='Available From: December 23rd, 2026, at 02:00:00 (UTC)'
  const o={...official,region:'overseas',aliasConfirmed:true,aliases:{brand:'Moon',ip_name:'Island'},
    quote:'Moon × Island Winter Bundle',quotes:[quote]}
  const q='月影と星屿城のコラボ、2026年12月23日（水）から12月31日（木）まで開催。'
  const second={...official,region:'overseas',url:'https://island.example.org/notice',quote:q}
  const first={...events[0],quote},last={...events[1],date:'2026-12-31',official:second,quote:q,yearConfirmed:true}
  const patch={region:'overseas',official:o,events:[first,last]}
  assert.deepEqual(build(patch).items[0].next.events.map(e=>e.url),[o.url,second.url])
  const friends='Winter Friends Bundle '+quote
  assert.equal(build({...patch,official:{...o,quotes:[friends]},events:[{...first,quote:friends}]}).items.length,1)
  assert.equal(build({...patch,official:{...o,aliasConfirmed:false}}).items.length,0)
  assert.equal(build({...patch,events:[first,{...last,yearConfirmed:false}]}).items.length,0)
  assert.equal(build({...patch,events:[first,{...last,official:{...second,region:'cn'}}]}).items.length,0)
})

test('已导入的原文攻略可独立补空日历，PGlite 回读、重跑与逆向回退均不改攻略',async t=>{
  const db=new PGlite()
  t.after(()=>db.close())
  const schema=Object.keys(row).map(k=>k+' '+(k==='id'?'bigint primary key':k==='completeness'?'int':'text'))
  await db.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE TABLE collabs ('+schema.join(',')+')')
  await db.exec(readFileSync(new URL('../../db/details.sql',import.meta.url),'utf8'))
  await db.query('INSERT INTO collabs SELECT * FROM jsonb_populate_record(NULL::collabs,$1)',[JSON.stringify(row)])
  const oldGuide=[{text:'冬季联名杯仅限线下门店',fields:['商品'],source:'正文',url,date}]
  await db.query("INSERT INTO collab_details(collab_id,state,guide,import_batch) VALUES ($1,'published',$2,'original')",
    [row.id,JSON.stringify(oldGuide)])
  const snapshot=async()=>({...before,details:(await db.query('SELECT to_jsonb(d) AS d FROM collab_details d')).rows.map(r=>r.d)})
  const b=await snapshot()
  const {build}=example(b)
  const plan=build()
  assert.equal(select(makeInput(pool,b,now),date,now).docs.length,0)
  const [entry]=plan.items
  assert.deepEqual(entry.next.guide,oldGuide)
  assert.equal(verifyDelivery(plan,b,'preflight',now)[0].events,0)
  assert.equal((await db.query(entry.apply)).rows.length,1)
  assert.equal((await db.query(entry.apply)).rows.length,0)
  assert.equal(verifyDelivery(plan,await snapshot(),'apply',now)[0].events,2)
  assert.equal((await db.query(entry.rollback)).rows.length,1)
  assert.equal(verifyDelivery(plan,await snapshot(),'rollback',now)[0].events,0)
  assert.deepEqual((await snapshot()).details[0].guide,oldGuide)
})
