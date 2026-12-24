import test from 'node:test'
import assert from 'node:assert/strict'
import { PGlite } from '@electric-sql/pglite'
import { collisions,planAdmissions,projectFingerprint,tierFor } from '../admission.mjs'
import { fingerprint } from '../../src/collect.js'
import { bodyInput } from '../recognition-protocol.mjs'
import { hash } from '../store.mjs'
const date='2026-12-19',readAt=date+'T01:02:00Z',now=Date.parse(readAt),batch=date+'-audit'
function proposal(id='1') {
  const url='https://socialbeta.com/campaign/101'+id
  const brand='灯塔咖啡'+id,ip_name='星屿城'
  const official={name:'灯塔咖啡官方',url:'https://brand.example.org/post/'+id,
    quote:brand+'与星屿城正式推出联名陶瓷杯。',date,checkedAt:readAt,action:'已核官宣',region:'cn'}
  return {url,title:brand+'联动'+ip_name,brand,ip_name,source:'SocialBeta',pub_date:date,
    region:'cn',category:'toy',brand_track:'food',official,
    cover:{url:'https://example.org/photo.jpg',article:url,sameEvent:true,checkedAt:readAt,sha256:'c'.repeat(64)}}
}
const prior={...proposal('old'),id:1,tier:'archive',created_at:readAt,region_scope:null,cities:null,
  channels:null,last_verified_at:null,collab_type:'collab',completeness:5,product:null,phase:null,
  start_date:null,end_date:null,date_source:null,also_urls:null,also_sources:null,image_url:null,fingerprint:'旧指纹'}
const article=r=>({url:r.url,title:r.title,date:r.pub_date,checkedAt:readAt,public:true,
  body:r.brand+'与'+r.ip_name+'正式推出联名陶瓷杯。'})
const poolFor=proposed=>({batch,proposed,items:proposed.map(article)})
const draft=(proposed,items=proposed.map(article))=>planAdmissions({local:true,readAt,items:[prior]},{batch,proposed,items},now)

test('管理快照单独重算准入时，即使附带官宣和原文也不能跳过正文识别',()=>{
  for (const snapshot of [{schemaVersion:2,access:'management',readAt,items:[prior]},
    {readAt,items:[prior],detailsAvailable:true,details:[]}]) {
    const plan=planAdmissions(snapshot,poolFor([proposal()]),now)
    assert.equal(plan.items.length,0)
    assert.match(plan.skipped[0].reason,/正文识别/)
  }
})

test('只为核实且时效有效的记录分级。缺封面不降级，纯游戏联动过滤，媒体、待核、猜测、伪日期不写入',()=>{
  const good=proposal(),o=good.official
  const invalid=[{pending:true},{conflict:true},{withdrawn:true},{ended:true},{title:'网传联名'},
    {official:null},{official:{...o,quote:'两家公司已合作'}},{official:{...o,url:good.url}},
    {official:{...o,checkedAt:'2026-12-18T01:02:00Z'}},{official:{...o,url:'https://127.0.0.1/a'}},
    {official:{...o,start:{date:'2027-02-20',kind:'start',quote:'2027年2月下旬开售',url:o.url}}},
    {official:{...o,end:{date:'2026-12-18',kind:'final',quote:'活动结束于2026年12月18日',url:o.url}}}]
  for (const patch of invalid) assert.equal(draft([{...good,...patch}]).items.length,0,JSON.stringify(patch))
  const result=draft([good,{...proposal('2'),cover:undefined},{...proposal('3'),cover:good.cover}])
  // 召回优先：缺实测封面不再降级，三条均 featured；封面未核验仍 image_url=null（事后补）。
  assert.deepEqual(result.items.map(x=>x.base.tier),['featured','featured','featured'])
  assert.equal(result.items[1].base.image_url,null)
  assert.equal(result.items[2].base.image_url,null)
  assert.equal(tierFor({pub_date:'2026-09-01',image_url:'img'},{date,guideVerified:true},date).tier,'archive')
  assert.equal(draft([{...good,start_date:'2027-02-20',date_source:'推断'}]).items[0].base.start_date,null)
})

test('主链接、反向关联、同批、重算指纹、大小写和角色顺序同时查，标题无分隔符仍走 t:',()=>{
  const one=proposal(),two=proposal('2')
  const alt={...two,brand:one.ip_name,ip_name:one.brand}
  assert.equal(draft([one,alt]).skipped.length,1)
  assert.equal(draft([{...one,also_urls:[prior.url],also_sources:['补充报道']}]).items.length,0)
  assert.equal(collisions(one,[{...prior,also_urls:JSON.stringify([one.url])}]).length,1)
  assert.equal(collisions(one,[{...prior,fingerprint:projectFingerprint(one)}]).length,1)
  assert.equal(projectFingerprint(one),fingerprint({...one,date:one.pub_date}))
  assert.match(projectFingerprint({...one,title:'今日上新'}),/^t:/)
})

test('PostgreSQL 逐条计划只接受基线和已成功前缀，不重复、不混入一手审核资料',async t=>{
  const db=new PGlite()
  t.after(()=>db.close())
  await db.exec('CREATE TABLE collabs ('+
    Object.keys(prior).filter(k=>!['official','cover'].includes(k)).map(k=>k+' '+(
      k==='id'?'int GENERATED ALWAYS AS IDENTITY PRIMARY KEY':
      k.endsWith('_date')?'date':k==='completeness'?'int':k==='url'?'text UNIQUE':'text')).join(',')+
    "); INSERT INTO collabs (url,title,tier) VALUES ('https://example.org/history','历史','archive')")
  const items=(await db.query('SELECT * FROM collabs')).rows
  const a=proposal()
  a.official.start={kind:'start',url:a.official.url,quote:'2026年12月20日正式开售',date:'2026-12-20'}
  const plan=planAdmissions({local:true,readAt,items},poolFor([a,{...proposal('2'),cover:null}]),now)
  const [first,second]=plan.items.map(x=>x.sql)
  assert.doesNotMatch(first,/brand.example.org|已核官宣/)
  assert.equal((await db.query(second)).rows.length,0)
  assert.equal((await db.query(first)).rows.length,1)
  assert.equal((await db.query(first)).rows.length,0)
  assert.equal((await db.query(second)).rows.length,1)
  assert.deepEqual((await db.query('SELECT tier FROM collabs WHERE id>1 ORDER BY id')).rows.map(x=>x.tier),['featured','featured'])
})

test('正式活动期只认对应动作的明确日期，拒绝局部截止、错位日期、冲突和整场终止',()=>{
  const a=proposal(),o=a.official
  const dated=(date,quote,kind='start')=>({date,quote,kind,url:o.url})
  const start=dated('2027-03-30','2027年3月30日正式开售')
  const range='活动时间为2027年3月30日至2027年4月1日'
  const official={...o,start:dated(start.date,range),end:dated('2027-04-01',range,'final')}
  const [{base}]=draft([{...a,official}]).items
  assert.equal(base.start_date,'2027-03-30')
  assert.equal(base.end_date,'2027-04-01')
  for (const patch of [
    {official:{...o,start:dated(start.date,'2027年3月30日预约截止，2027年3月31日正式开售。')}},
    {official:{...o,start:dated(start.date,'2027年3月30日活动结束，3月31日开售')}},
    {official:{...o,start:dated('2027-04-01',range)}},
    {official:{...o,end:dated(start.date,'活动期自2027年3月30日开售','final')}},
    {end_date:'2026-12-18',date_source:'官方结束日'},
    {official,start_date:'2027-04-02'}, {official,end_date:'2027-04-03'},
    {official:{...o,quote:o.quote+'本次合作已终止。'}}
  ]) assert.equal(draft([{...a,...patch}]).items.length,0,JSON.stringify(patch))
})

test('基础新增要求同批主文、双方和商业发布证据，不能拿别篇或不完整材料入库',()=>{
  const a=proposal(),x=article(a)
  assert.equal(draft([a],[]).items.length,0)
  assert.equal(draft([{...a,title:'普通陶瓷杯感想'}]).items.length,0)
  for (const patch of [{url:a.url+'1'},{title:'普通陶瓷杯感想'},{date:'2026-12-18'},{public:false},
    {withdrawn:true},{snippet:true},{truncated:true},{body:'新品今日上市。'},{body:x.body+'本次合作已终止。'},
    {body:'灯塔咖啡1与另一方正式推出联名陶瓷杯。'}])
    assert.equal(draft([a],[{...x,...patch}]).items.length,0,JSON.stringify(patch))
  assert.equal(draft([a],[x,{...x,body:x.body+'公告有变。'}]).items.length,0)
  assert.equal(draft([{...a,official:{...a.official,product:'背包'}}]).items.length,0)
})

test('问句、纯 DLC 过滤、繁中、日语与纯授权均可用公开主文和官宣核实',()=>{
  for (const [brand,ip_name,title,body] of [
    ['灯塔咖啡','星屿城','灯塔咖啡的新搭档？','灯塔咖啡与星屿城正式推出联名杯和周边。'],
    ['月影','星屿城','月影 × 星屿城','月影与星屿城联动皮肤正式上线。'],
    ['月影','星島','月影攜手星島','月影宣布與星島展開聯動。'],
    ['月影','星島','月影 × 星島','月影と星島のコラボグッズを発売。'],
    [null,'星屿城','星屿城限定礼盒','星屿城授权礼盒正式上市。']
  ]) {
    const a=proposal()
    const r={...a,title,brand,ip_name,official:{...a.official,quote:body},collab_type:brand?'collab':'licensing'}
    const report=draft([r],[{...article(r),body}])
    if (body.includes('皮肤')) {
      assert.equal(report.items.length,0,JSON.stringify(report.skipped))
      continue
    }
    assert.equal(report.items.length,1,JSON.stringify(report.skipped))
    assert.equal(report.items[0].base.collab_type,r.collab_type)
  }
})

// 召回优先回归：品牌×品牌、多方、市场未知、无封面经识别报道即可入库（无需 checks.json 一手签发）。
// 此前这些会被 sceneIssue 的「恰好 1 brand+1 ip」、市场必核与封面降级闸挡掉。
function recognized(r,scene,body){
  const x={url:r.url,title:r.title,date:r.pub_date,checkedAt:readAt,public:true,nativeReport:true,body}
  x.recognition={status:'recognized',inputHash:hash(bodyInput(x)),docId:scene.docId,version:'v1',results:[scene]}
  return x
}
const sceneFor=participants=>({docId:'d1',fragmentId:'s1',type:'collab',participants,
  announcement:'reported',issuer:{name:participants[0].name,refs:[1]},market:'unknown',
  products:[{name:'联名T恤',refs:[1]}],events:[],conflicts:[],missing:[]})
const relay=(id,brand,ip_name,title,participants,body)=>{
  const r={url:'https://socialbeta.com/campaign/20'+id,title,brand,ip_name,
    source:'SocialBeta',pub_date:date,region:'cn',category:'fashion',brand_track:'food'}
  return {r,x:recognized(r,sceneFor(participants),body)}
}
const draftOne=({r,x})=>planAdmissions({readAt,items:[prior]},{batch,proposed:[r],items:[x]},now)

test('品牌×品牌（瑞幸×优衣库）经识别报道入库，无封面/市场未知不阻断',()=>{
  const body='瑞幸与优衣库正式推出联名T恤。'
  const plan=draftOne(relay('01','瑞幸','优衣库','瑞幸 × 优衣库 联名T恤',
    [{name:'瑞幸',role:'brand',refs:[1]},{name:'优衣库',role:'brand',refs:[1]}],body))
  assert.equal(plan.items.length,1,JSON.stringify(plan.skipped))
  assert.equal(plan.items[0].base.brand,'瑞幸')
  assert.equal(plan.items[0].base.ip_name,'优衣库')
  assert.equal(plan.items[0].base.tier,'featured')
  assert.equal(plan.items[0].base.image_url,null)
})

test('纯 DLC、游戏内皮肤和游戏道具过滤，实体联名仍保留',()=>{
  const base=relay('virtual','卡普空','合味道','卡普空 × 合味道 DLC 联动',
    [{name:'卡普空',role:'brand',refs:[1]},{name:'合味道',role:'brand',refs:[1]}],
    '卡普空与合味道推出联动 DLC，玩家可获得游戏内皮肤和道具。')
  const virtual=planAdmissions({readAt,items:[prior]},{batch,proposed:[base.r],items:[base.x]},now)
  assert.equal(virtual.items.length,0)
  assert.match(virtual.skipped[0].reason,/仅 DLC/)
  const physical=relay('physical','卡普空','合味道','卡普空 × 合味道 联名陶瓷杯',
    [{name:'卡普空',role:'brand',refs:[1]},{name:'合味道',role:'brand',refs:[1]}],
    '卡普空与合味道推出联名陶瓷杯，并同步上线游戏内皮肤。')
  const kept=planAdmissions({readAt,items:[prior]},{batch,proposed:[physical.r],items:[physical.x]},now)
  assert.equal(kept.items.length,1,JSON.stringify(kept.skipped))
})

test('三方联名（品牌×品牌×IP）任意角色组合可入库',()=>{
  const body='瑞幸与优衣库携手星屿城正式推出联名T恤。'
  const plan=draftOne(relay('02','瑞幸','优衣库','瑞幸 × 优衣库 × 星屿城 联名T恤',
    [{name:'瑞幸',role:'brand',refs:[1]},{name:'优衣库',role:'brand',refs:[1]},{name:'星屿城',role:'ip',refs:[1]}],body))
  assert.equal(plan.items.length,1,JSON.stringify(plan.skipped))
  assert.equal(plan.items[0].base.tier,'featured')
})

test('识别市场 unknown 放行；参与方不足或同名仍待核',()=>{
  const body='瑞幸与优衣库正式推出联名T恤。'
  const parts=[{name:'瑞幸',role:'brand',refs:[1]},{name:'优衣库',role:'brand',refs:[1]}]
  assert.equal(draftOne(relay('03','瑞幸','优衣库','瑞幸 × 优衣库 联名T恤',parts,body)).items.length,1)
  // 只有一个参与方 → 不足，不入库。
  const single=relay('04','瑞幸','瑞幸','瑞幸联名上新',[{name:'瑞幸',role:'brand',refs:[1]}],body)
  assert.equal(draftOne(single).items.length,0)
})
