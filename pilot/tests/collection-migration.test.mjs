import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { planMigration, migrateCollection, collectionSnapshot, rehearseScene } from '../collection-migration.mjs'
import { snapshotCounts, snapshotDigest } from '../collection-snapshot.mjs'
import { resolveEntity, participantKey, participantIndex } from '../entities.mjs'
import { fingerprint } from '../../src/collect.js'
import { snapshotForPreview } from '../../src/serve-snapshot.js'
import { checkedSnapshot } from '../calendar.mjs'
import { hash, index } from '../store.mjs'
import { linkedPurchase } from '../../guide/info.js'

const now=Date.parse('2026-12-23T10:00:00Z')
const evidence=(name,data)=>{ if (process.env.B5_EVIDENCE==='1') console.log('B5-EVIDENCE '+JSON.stringify({name,data})) }
const sql=name=>readFileSync(new URL('../../db/'+name+'.sql',import.meta.url),'utf8')
const query=async (db,text,params=[]) => (await db.query(text,params)).rows
const oldTables=async db=>({
  items:(await query(db,'SELECT to_jsonb(c) AS x FROM collabs c ORDER BY id')).map(r=>r.x),
  details:(await query(db,'SELECT to_jsonb(d) AS x FROM collab_details d ORDER BY collab_id')).map(r=>r.x)
})
// B8 整改 · §3 后公开投影新增已核活动(theme/wave/market)与来源署名。基础公开字段仍须逐行不变。
const baseView=proj=>({...proj,items:proj.items.map(({activity,sources,...rest})=>rest)})

async function oldDatabase(t) {
  const db=new PGlite()
  t.after(()=>db.close())
  // 只复用旧 DDL 和真实索引，明确拒绝回填段。
  const ddl=sql('migration').split('-- 回填：')[0]
  assert.doesNotMatch(ddl,/^UPDATE /im)
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated;
    CREATE TABLE collabs (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, title text NOT NULL, url text NOT NULL UNIQUE,
      brand text, ip_name text, product text, source text, pub_date date, created_at timestamptz DEFAULT '2026-12-01Z',
      category text, region text DEFAULT 'cn', image_url text, collab_type text DEFAULT 'collab', tier text);
    ALTER TABLE collabs ENABLE ROW LEVEL SECURITY;
    GRANT SELECT ON collabs TO anon,authenticated;
    CREATE POLICY public_read ON collabs FOR SELECT TO anon,authenticated USING (true);
    ${ddl}
    ${sql('details')}`)
  await db.exec(`INSERT INTO collabs(title,url,brand,ip_name,source,pub_date,fingerprint,also_urls,also_sources,product,end_date,collab_type)
    VALUES ('麦当劳 × EVA 联名','https://news.example.org/a','麦当劳','EVA','报社','2026-12-01','bi:新世纪福音战士|麦当劳|2026-12',
      'https://news.example.org/b#d1','周刊','手工套餐',null,'collab'),
    ('麦当劳 × EVA 联名','https://news.example.org/b#d1','新世纪福音战士','麦当劳','周刊','2026-12-02','t:旧值',
      '["https://news.example.org/a","https://news.example.org/a?utm_source=test","https://news.example.org/b#d2"]',
      '["报社","报社","周刊"]',null,null,'collab'),
    ('柯南授权上新','https://news.example.org/c',null,'柯南','授权方',null,null,'[]',null,null,'2026-10-01','licensing'),
    ('圆谷联动陌生角色','https://news.example.org/d','圆谷','陌生角色',null,null,null,null,null,null,null,'collab'),
    ('小米 × 原神','https://news.example.org/e','小米','原神','杂志','2026-12-03','bis:过时指纹',
      '["https://news.example.org/f","https://news.example.org/g"]','杂志',null,null,'collab');`)
  const [row]=(await oldTables(db)).items
  const guide={linked:true,bind:{id:1,url:row.url,brand:row.brand,ip_name:row.ip_name,title:row.title,
    pub_date:row.pub_date,region:row.region,product:row.product,start_date:null,end_date:null,revision:2},
    url:'https://shop.example.org/meal',text:'手工套餐',fields:['商品'],source:'门店',date:row.pub_date,
    quote:'门店限定手工套餐',label:'套餐',scope:'门店',gap:'库存以门店为准',checkedAt:'2026-12-02'}
  const event={kind:'start',date:'2026-12-02',label:'开售',quote:'12月2日开售',scope:'门店',url:row.url,checkedAt:new Date(now).toISOString()}
  await db.query(`INSERT INTO collab_details(collab_id,state,import_batch) VALUES
    (1,'published','previous'),(2,'published','approved'),(5,'published','existing')`)
  await db.query(`UPDATE collab_details SET guide=$1,events=$2,checked_at=$3,
    images='["https://img.example.org/a.jpg"]',image_source=$4 WHERE collab_id=1`,
    [JSON.stringify([guide]),JSON.stringify([event]),event.checkedAt,row.url])
  await db.query("UPDATE collab_details SET state='withheld',guide=$1 WHERE collab_id=2",
    [JSON.stringify([{...guide,linked:false,bind:null,text:'PRIVATE 已撤回'}])])
  return db
}

test('A19 先只读盘点真实约束、逐行去向和冲突，不执行旧回填',async t=>{
  const db=await oldDatabase(t),before=await oldTables(db)
  const report=await planMigration(db,now)
  assert.deepEqual(await oldTables(db),before)
  assert.equal((await query(db,"SELECT to_regclass('public.entities') AS x"))[0].x,null)
  assert.deepEqual(report.counts,[5,3])
  assert.deepEqual(report.plan.map(p=>p.sources.length),[2,3,1,1,3])
  assert.equal(report.plan[0].computed,report.plan[0].previous)
  assert.equal(report.plan[0].bindings.length,1)
  assert.ok(report.plan[0].issues.includes('人工攻略'))
  assert.equal(report.plan[1].reversed,true)
  assert.ok(report.plan[1].issues.includes('扩展撤回'))
  assert.ok(report.plan[2].issues.includes('已结束'))
  assert.equal(report.plan[3].pending.length,2)
  assert.ok(report.conflicts.some(c=>c.key.startsWith('指纹:') && c.ids.join()==='1,2'))
  assert.equal(report.plan[4].sources[1].publisher,null)
  assert.equal(before.items[0].start_date,null)
  assert.equal(before.items[2].fingerprint,null)
  assert.equal(before.details[0].revision,2)
  assert.equal(before.details[0].import_batch,null)
  await db.exec('DROP INDEX uq_collabs_fingerprint')
  await assert.rejects(planMigration(db,now),/约束/)
})

test('A19 拒绝计划漂移，事务失败恢复，二次增量为零，旧主表、详情、绑定与只读预览逐行不变',async t=>{
  const db=await oldDatabase(t),before=await oldTables(db)
  const v1={...before,readAt:new Date(now).toISOString(),detailsAvailable:true}
  const plan=await planMigration(db,now)
  evidence('只读计划',plan)
  await assert.rejects(migrateCollection(db,{...plan,plan:plan.plan.slice(1)},now),/变动/)
  // 让真实 DDL 在建了数张表后遇到同名索引，检查事务是否留下半套表。
  await db.exec('CREATE INDEX participants_by_entity ON collabs(brand)')
  await assert.rejects(migrateCollection(db,await planMigration(db,now),now),/already exists/)
  assert.equal((await query(db,"SELECT to_regclass('public.entities') AS x"))[0].x,null)
  await db.exec('DROP INDEX participants_by_entity')
  assert.deepEqual(await oldTables(db),before)
  const first=await migrateCollection(db,plan,now)
  assert.deepEqual(await oldTables(db),before)
  const repeated=await planMigration(db,now)
  assert.deepEqual(repeated,plan)
  const second=await migrateCollection(db,repeated,now)
  assert.deepEqual(await oldTables(db),before)
  assert.ok(Object.values(second.delta).every(n=>n===0))
  assert.deepEqual(second.after,first.after)
  const {relations:r}=first.after
  assert.equal(r.collab_participants.length,7)
  assert.equal(r.collab_sources.length,10)
  assert.equal(r.collab_products[0].product.name,'手工套餐')
  assert.equal(r.collection_candidates.length,3)
  const parties=id=>r.collab_participants.filter(p=>p.collab_id===id).sort((a,b)=>a.position-b.position)
  assert.deepEqual(parties(1).map(p=>p.entity_id),parties(2).map(p=>p.entity_id).reverse())
  assert.deepEqual(parties(2).map(p=>p.role),['ip','brand'])
  assert.deepEqual(parties(3).map(p=>p.role),['ip'])
  assert.deepEqual(parties(4),[])
  assert.deepEqual(baseView(snapshotForPreview(first.after)),snapshotForPreview(v1))
  // §3：legacy 迁移后公开记录新增已核来源署名与活动占位（theme/wave 旧库为空，不虚构）。
  const legacyView=snapshotForPreview(first.after)
  assert.ok(legacyView.items[0].sources.length>=1)
  assert.deepEqual(legacyView.items[0].activity,{theme:null,wave:null,market:'cn'})
  assert.ok(linkedPurchase(first.after.items[0],first.after.details[0]))
  assert.doesNotMatch(JSON.stringify(snapshotForPreview(v1)),/PRIVATE|withheld/)
  checkedSnapshot(v1,now)
  assert.throws(()=>checkedSnapshot(v1,now,{collection:true}),/v2/)
  assert.deepEqual(await collectionSnapshot(db,now),first.after)
  assert.equal(hash(await oldTables(db)),hash(before))
  const [orphans]=await query(db,`SELECT
    (SELECT count(*) FROM entities e WHERE NOT EXISTS
      (SELECT 1 FROM collab_participants p WHERE p.entity_id=e.entity_id)) AS entities,
    (SELECT count(*) FROM sources s WHERE NOT EXISTS (SELECT 1 FROM collab_sources l WHERE l.source_id=s.source_id)
      AND NOT EXISTS (SELECT 1 FROM collection_candidates q WHERE q.source_id=s.source_id)) AS sources,
    (SELECT count(*) FROM collabs c LEFT JOIN collection_activities a ON c.id=a.collab_id
      WHERE a.collab_id IS NULL) AS unmapped,
    (SELECT count(*) FROM pg_constraint WHERE contype='f' AND NOT convalidated) AS unchecked`)
  assert.deepEqual(orphans,{entities:0,sources:0,unmapped:0,unchecked:0})
  const summary=({items,details})=>items.map(row=>{
    const detail=details.find(d=>d.collab_id===row.id)
    return {id:row.id,main:hash(row),detail:detail?hash(detail):null,bindings:detail?.guide.filter(g=>g.bind).map(g=>hash(g.bind))??[]}
  })
  evidence('迁移对比',{before:summary(before),first:summary(first.after),second:summary(second.after),
    counts:first.after.counts,delta:[first.delta,second.delta],orphans,fallback:hash(snapshotForPreview(v1)),
    v2:hash(snapshotForPreview(second.after)),rollback:'DDL conflict rolled back'})
})

function sample(id,parties,{type='collab',wave='第一弹',market='cn'}={}) {
  const names=parties.map(([name])=>name).join(' × ')
  const doc={docId:id,title:names+' 联名 '+wave,date:'2026-12-18',publisher:'合成公告',
    body:names+' 官宣'+wave+'上海门店发售。',url:'https://shop.example.org/'+id,
    checkedAt:new Date(now).toISOString(),sections:[{fragmentId:'s1'}]}
  const scene={docId:id,fragmentId:'s1',type,announcement:'claimed',issuer:{name:parties[0][0],refs:[1]},
    participants:parties.map(([name,role])=>({name,role,refs:[1]})),theme:null,wave,market,
    marketEvidence:[{scope:'上海门店',refs:[1]}],events:[],products:[],conflicts:[],missing:[]}
  return {doc,scene}
}
function reviewed({doc,scene},activity,patch={}) {
  return {doc,scene,decision:{kind:'decision',approved:true,basis:hash([doc,scene]),batch:'b5-fixture',activity,...patch}}
}
const put=async (db,input)=>rehearseScene(db,await collectionSnapshot(db,now),input,now)
async function migrated(t) {
  const db=await oldDatabase(t)
  await migrateCollection(db,await planMigration(db,now),now)
  return db
}
const pair=[['麦当劳','brand'],['EVA','ip']]

test('A18 精确可信别名、同名多候选、母子品牌、角色与作品分开，无子串或未审别名自动归并',()=>{
  const ip=name=>resolveEntity({name,role:'ip'}).entity.entity_id
  for (const name of ['eVa','ＥＶＡ','新世纪福音战士']) assert.equal(ip('EVA'),ip(name))
  const known=(name,role,scope='')=>resolveEntity({name,role},{},{verified:true,scope})
  const mother=known('晨光','brand'),child=known('晨光小站','brand')
  assert.equal(known('晨光','ip').entity,undefined) // 现有同名品牌，缺消歧范围
  const work=known('晨光','ip','漫画作品'),a=known('晨光','character','风之岛'),b=known('晨光','character','云之岛')
  assert.equal(new Set([mother,child,work,a,b].map(x=>x.entity.entity_id)).size,5)
  assert.equal(resolveEntity({name:'晨光','role':'ip'}).entity,undefined)
  const r={entities:[a.entity,b.entity],entity_aliases:[a.alias,b.alias]}
  const person={name:'晨光',role:'character'}
  assert.deepEqual(resolveEntity(person,r).candidates,r.entities.map(x=>x.entity_id).sort())
  assert.equal(resolveEntity(person,r).entity,undefined)
  assert.equal(resolveEntity(person,r,{scope:'风之岛'}).entity.entity_id,a.entity.entity_id)
  r.entity_aliases.push({...a.alias,normalized:'晨晨',alias:'晨晨',state:'pending'})
  assert.equal(resolveEntity({...person,name:'晨晨'},r,{scope:'风之岛'}).entity,undefined)
  const her={entities:[mother.entity],entity_aliases:[mother.alias]}
  const role=resolveEntity({name:'晨光',role:'organization'},her,{verified:true,entityId:mother.entity.entity_id})
  assert.deepEqual(role.entity,mother.entity)
  assert.equal(resolveEntity({name:'晨光小站',role:'organization'},her,
    {verified:true,entityId:mother.entity.entity_id}).entity,undefined)
  assert.equal(participantKey([...r.entities,b.entity]),participantKey(r.entities.toReversed()))
})

test('A18 三方、反向、跨场新 IP 仅一次，单 IP 授权不绕过主体核验，歧义原样入私队列',async t=>{
  const db=await migrated(t)
  const cast=[['星雾浮岛','ip'],['喜茶','brand'],['小米','brand']]
  const tri=sample('trio',cast)
  assert.equal((await put(db,tri)).status,'pending')
  assert.equal((await collectionSnapshot(db,now)).relations.entities.some(e=>e.canonical_name==='星雾浮岛'),false)
  const first=await put(db,reviewed(tri,'三方冬季'))
  const second=await put(db,reviewed(sample('reverse',cast.toReversed(),{wave:'第二弹'}),'三方春季'))
  assert.equal(first.status,'created')
  assert.equal(second.status,'created')
  assert.equal(second.delta.entities,0)
  const license=sample('license',[cast[0]],{type:'licensing'})
  assert.equal((await put(db,reviewed(license,'授权上新'))).status,'pending')
  assert.equal((await put(db,reviewed(sample('one',[cast[0]]),'缺一方'))).status,'pending')
  assert.equal((await put(db,reviewed(sample('same',[['EVA','ip'],['新世纪福音战士','ip']]),'同一方'))).status,'pending')
  const authorized=await put(db,reviewed(license,'授权上新',{licensed:true}))
  const role=sample('actor',[['晨光','character'],cast[1]])
  for (const scope of ['云之岛','风之岛']) {
    const actor=sample(scope,[['晨光','character'],cast[1]])
    actor.doc.url='https://shop.example.org/'+encodeURIComponent(scope)
    assert.equal((await put(db,reviewed(actor,scope,{scopes:[scope]}))).status,'created')
  }
  assert.equal((await put(db,reviewed(role,'身份待核'))).status,'pending')
  const {items,relations:r}=await collectionSnapshot(db,now)
  assert.equal(r.collection_candidates.find(c=>c.doc_id==='actor').payload.choices[0].length,2)
  assert.equal(r.entities.filter(e=>e.canonical_name==='星雾浮岛').length,1)
  const members=id=>r.collab_participants.filter(p=>p.collab_id===id)
  assert.equal(members(first.id).length,3)
  assert.equal(participantKey(members(first.id)),participantKey(members(second.id)))
  assert.deepEqual(participantIndex(r.collab_participants).get(participantKey(members(second.id))),[first.id,second.id])
  assert.equal(items.find(x=>x.id===first.id).brand,'喜茶')
  assert.equal(members(authorized.id).length,1)
  assert.equal(items.find(x=>x.id===authorized.id).brand,null)
  assert.equal(items.find(x=>x.id===authorized.id).collab_type,'licensing')
  assert.equal((await put(db,reviewed(sample('brands',cast.slice(1)),'品牌合作'))).status,'created')
  assert.equal((await put(db,reviewed(sample('works',[cast[0],pair[1]]),'作品合作'))).status,'created')
  evidence('多方',{first,second,authorized,participants:members(first.id),ambiguous:2})
})

test('A20 URL 和非空指纹真实拒重，同月同组合两场独立存储，关联上级且重放零增量',async t=>{
  const db=await migrated(t),before=await oldTables(db)
  const rejectConflict=e=>e.code==='23505'
  await assert.rejects(db.query("INSERT INTO collabs(title,url) SELECT '冲突',url FROM collabs WHERE id=1"),rejectConflict)
  await assert.rejects(db.query("INSERT INTO collabs(title,url,fingerprint) SELECT '冲突','https://news.example.org/z',fingerprint FROM collabs WHERE id=1"),rejectConflict)
  const a=reviewed(sample('dec1',pair),'麦当劳冬季第一场')
  const created=await put(db,a)
  const b=reviewed(sample('dec2',pair.toReversed(),{wave:'第二弹'}),'麦当劳冬季第二场',{parentId:created.id})
  const next=await put(db,b)
  assert.deepEqual([created.status,next.status],['created','created'])
  const saved=await collectionSnapshot(db,now)
  const [one,two]=saved.items.slice(-2)
  assert.equal(fingerprint({...one,date:one.pub_date}),fingerprint({...two,date:two.pub_date}))
  assert.notEqual(one.fingerprint,two.fingerprint)
  assert.ok([one,two].every(row=>/^v2:[a-f0-9]{64}$/.test(row.fingerprint)))
  assert.equal(saved.relations.collection_activities.at(-1).parent_id,one.id)
  for (const entry of [b,a]) {
    const again=await put(db,entry)
    assert.equal(again.status,'unchanged')
    assert.ok(Object.values(again.delta).every(n=>n===0))
  }
  const refetched=structuredClone(a)
  refetched.doc.docId=refetched.scene.docId='next-batch'
  refetched.doc.checkedAt='2026-12-23T10:01:00Z'
  refetched.scene.participants.reverse()
  const rerun=await rehearseScene(db,saved,reviewed(refetched,a.decision.activity),now+60000)
  assert.equal(rerun.status,'unchanged')
  assert.deepEqual(await collectionSnapshot(db,now),saved)
  assert.deepEqual((await migrateCollection(db,await planMigration(db,now),now)).after,saved)
  const copy=reviewed(sample('another',pair),'麦当劳冬季第一场')
  assert.equal((await put(db,copy)).status,'pending')
  assert.equal((await oldTables(db)).items.length,before.items.length+2)
  assert.deepEqual((await oldTables(db)).items.slice(0,5),before.items)
  assert.deepEqual((await oldTables(db)).details,before.details)
  evidence('同月异场',{indexes:(await planMigration(db,now)).indexes,duplicateCodes:['23505','23505'],
    legacyFingerprint:fingerprint({...one,date:one.pub_date}),created,next,ids:[one,two].map(x=>[x.id,x.url,x.fingerprint])})
})

function digest() {
  // 模拟程序保留的原站目录。第三段无独立链接，fragmentId 只供引用，不能拿来造 URL。
  const doc={docId:'digest',title:'冬季联名盘点',date:'2026-12-20',publisher:'活动主办方',
    url:'https://news.example.org/winter',checkedAt:new Date(now).toISOString(),
    sections:[{fragmentId:'s1',publicUrl:'https://news.example.org/winter#snow'},
      {fragmentId:'s3',publicUrl:'https://news.example.org/winter#fire'},{fragmentId:'s5'}],
    html:'<article><section id="snow">喜茶与原神官宣初雪系列，上海门店发售。保温杯29元，门店限定。</section>'+
      '<section id="fire">小米与鸣潮官宣暖冬系列，上海门店发售。手机壳99元，线上限定。</section>'+
      '<p>麦当劳与柯南官宣节日系列，上海门店发售。</p></article>',
    body:'喜茶与原神官宣初雪系列，上海门店发售。保温杯29元，门店限定。小米与鸣潮官宣暖冬系列，上海门店发售。手机壳99元，线上限定。麦当劳与柯南官宣节日系列，上海门店发售。'}
  return [['喜茶','原神','初雪系列','保温杯','29元','门店'],['小米','鸣潮','暖冬系列','手机壳','99元','线上'],
    ['麦当劳','柯南','节日系列']].map(([brand,ip,text,name,priceText,channel],i)=>{
    const n=1+2*i,refs=[n]
    const scene={docId:doc.docId,fragmentId:doc.sections[i].fragmentId,type:'collab',announcement:'claimed',
      participants:[{name:brand,role:'brand',refs},{name:ip,role:'ip',refs}],issuer:{name:brand,refs},
      market:'cn',marketEvidence:[{scope:'上海门店',refs}],theme:{text,refs},wave:null,conflicts:[],events:[],
      products:name?[{name,priceText,channel,limits:[channel+'限定'],refs:[n+1]}]:[]}
    return reviewed({doc,scene},text,{priceTypes:['单品价']})
  })
}

test('A20 同文两场独立版本片段与商品，错挂拒绝，无锚点待核，改文留新版本；两类客户端与预览隔离',async t=>{
  const db=await migrated(t),before=await collectionSnapshot(db,now)
  const [snow,fire,missing]=digest()
  const invalid=structuredClone(snow)
  invalid.scene.products=fire.scene.products
  await assert.rejects(put(db,invalid),/片段/)
  const a=await put(db,snow),b=await put(db,fire)
  assert.equal(a.status,'created')
  assert.equal(b.status,'created')
  assert.notEqual(a.id,b.id)
  const held=await put(db,{...missing,rawResponse:{unreviewed:'PRIVATE 原始响应'}})
  assert.equal(held.reason,'缺已核独立主链接')
  const replay=await put(db,missing)
  assert.ok(Object.values(replay.delta).every(n=>n===0))
  const fake=structuredClone(missing)
  fake.doc.sections[2].publicUrl='https://news.example.org/winter#d3'
  assert.equal((await put(db,reviewed(fake,'节日系列'))).reason,'缺已核独立主链接')
  const noUrl=sample('no-link',pair)
  noUrl.doc.url=null
  assert.equal((await put(db,reviewed(noUrl,'缺链接'))).reason,'缺已核独立主链接')
  const edited=structuredClone(fire)
  edited.doc.body+='原活动时间调整。'
  const change=await put(db,reviewed(edited,'暖冬系列'))
  assert.equal(change.reason,'已有活动或链接待比')
  const after=await collectionSnapshot(db,now),r=after.relations
  const links=r.collab_sources.filter(x=>x.doc_id==='digest')
  const pending=r.collection_candidates.find(c=>c.doc_id==='digest' && c.fragment_id==='s5')
  assert.equal(pending.raw_response.unreviewed,'PRIVATE 原始响应')
  assert.equal(pending.source_id,links[0].source_id)
  assert.deepEqual(pending.payload.quotes,[[5,'麦当劳与柯南官宣节日系列，上海门店发售。']])
  assert.equal(r.sources.filter(s=>s.normalized_url===snow.doc.url).length,2)
  assert.equal(links[0].source_id,links[1].source_id)
  assert.deepEqual(links.map(l=>[l.fragment_id,l.evidence.quotes.map(q=>q[0])]),[['s1',[1,2]],['s3',[3,4]]])
  assert.deepEqual(r.collab_products.slice(1).map(p=>[p.collab_id,p.fragment_id,p.product.priceText,p.product.channel]),
    [[a.id,'s1','29元','门店'],[b.id,'s3','99元','线上']])
  assert.deepEqual(after.items.slice(-2).map(x=>x.url),snow.doc.sections.slice(0,2).map(s=>s.publicUrl))
  const lookup=index(after.items)
  assert.equal(lookup.knownReference(snow.doc.url+'?utm_source=abc#snow')?.id,a.id)
  assert.equal(lookup.knownReference(snow.doc.url+'#fire')?.id,b.id)
  assert.equal(lookup.knownReference(snow.doc.url),undefined)
  assert.equal(lookup.knownReference(snow.doc.url+'#d3'),undefined)
  assert.deepEqual(after.items.slice(0,5),before.items)
  assert.deepEqual(after.details,before.details)
  assert.equal(after.items.length,7)
  const fallback=await oldTables(db)
  const view=snapshotForPreview(after)
  assert.deepEqual(baseView(view),snapshotForPreview({...fallback,readAt:after.readAt,detailsAvailable:true}))
  assert.doesNotMatch(JSON.stringify(view),/PRIVATE|候选|单品价|29元|99元|节日系列|withheld|raw_response/)
  assert.deepEqual(await collectionSnapshot(db,now),after)
  const access=[]
  for (const role of ['anon','authenticated']) {
    await db.exec('SET ROLE '+role)
    try {
      await assert.rejects(collectionSnapshot(db,now),/管理角色/)
      const details=await query(db,'SELECT * FROM collab_details ORDER BY collab_id')
      assert.deepEqual(details.map(d=>d.collab_id),[1,5])
      assert.doesNotMatch(JSON.stringify(details),/PRIVATE|withheld/)
      const published=await query(db,'SELECT * FROM collabs')
      assert.equal(published.length,7)
      assert.doesNotMatch(JSON.stringify(published),/PRIVATE|节日系列|29元|99元/)
      for (const table of Object.keys(r))
        await assert.rejects(db.query('SELECT * FROM public.'+table),e=>e.code==='42501')
      await assert.rejects(db.query("UPDATE collab_details SET state='published' WHERE collab_id=2"),e=>e.code==='42501')
      access.push({role,details:details.map(d=>d.collab_id),visible:published.length,denied:Object.keys(r)})
    } finally { await db.exec('RESET ROLE') }
  }
  evidence('同文与可见范围',{links,held,change,access,products:r.collab_products.slice(1),counts:after.counts})
})

test('A19 管理快照缺件、匿名、跨日、漏撤回、孤儿、重复或漂移时拒写；关系失败回滚后重跑',async t=>{
  const db=await migrated(t)
  const s=await collectionSnapshot(db,now)
  const input=reviewed(sample('snapshot',pair),'快照测试')
  await db.exec('GRANT SELECT(raw_response) ON collection_candidates TO authenticated')
  await assert.rejects(rehearseScene(db,s,input,now),/权限/)
  await db.exec('REVOKE SELECT(raw_response) ON collection_candidates FROM authenticated')
  await db.exec('CREATE POLICY wrong ON collab_details FOR SELECT TO anon USING (true)')
  await assert.rejects(rehearseScene(db,s,input,now),/权限/)
  await db.exec('DROP POLICY wrong ON collab_details')
  const broken=[
    x=>{ delete x.relations.collab_products },
    x=>{ x.access='anon' },
    x=>{ x.readAt='2026-12-22T12:00:00Z' },
    x=>{ x.details=x.details.filter(d=>d.state!=='withheld') },
    x=>{ x.relations.collab_participants[0].entity_id='不存在' },
    x=>{ x.relations.collab_products[0].fragment_id='wrong' },
    x=>{ x.relations.sources.reverse() },
    x=>{ x.relations.collab_sources.push(x.relations.collab_sources[0]) },
    x=>{ delete x.relations.entities[0].scope },
    x=>{ x.relations.collection_operations=[] }
  ]
  for (const alter of broken) {
    const bad=structuredClone(s)
    alter(bad)
    bad.counts=snapshotCounts(bad)
    bad.digest=snapshotDigest(bad)
    await assert.rejects(rehearseScene(db,bad,input,now))
  }
  const legacy={...await oldTables(db),detailsAvailable:true,readAt:s.readAt}
  await assert.rejects(rehearseScene(db,legacy,input,now),/v2/)
  await assert.rejects(rehearseScene(db,{...s,digest:'bad'},input,now),/摘要/)
  await assert.rejects(rehearseScene(db,{...s,counts:{}},input,now),/行数/)
  await assert.rejects(put(db,{...input,decision:{...input.decision,parentId:999}}),e=>e.code==='23503')
  assert.deepEqual(await collectionSnapshot(db,now),s)
  const first=await put(db,input)
  assert.equal(first.status,'created')
  await assert.rejects(rehearseScene(db,s,input,now),/基线已变动/)
  assert.equal((await put(db,input)).status,'unchanged')
  evidence('拒写恢复',{invalid:broken.length,rollback:'23503',recovered:first.id})
})

test('A20 市场未知私存，已核全球场保留适用范围，旧展示只投影国内，不签发攻略',async t=>{
  const db=await migrated(t)
  const mixed=sample('global',pair,{market:'mixed'})
  mixed.doc.body+='日本门店同步发售。'
  mixed.scene.marketEvidence.push({scope:'日本门店',refs:[2]})
  assert.equal((await put(db,reviewed(mixed,'全球'))).status,'pending')
  assert.equal((await put(db,reviewed(sample('unknown',pair,{market:'unknown'}),'市场未明'))).status,'pending')
  const added=await put(db,reviewed(mixed,'全球',{regions:['cn','overseas']}))
  const s=await collectionSnapshot(db,now)
  assert.equal(s.items.length,6)
  assert.equal(s.items.at(-1).region,'cn')
  assert.equal(s.relations.collection_activities.at(-1).market,'mixed')
  const link=s.relations.collab_sources.find(x=>x.collab_id===added.id)
  assert.deepEqual(link.evidence.regions,['cn','overseas'])
  assert.deepEqual(link.evidence.scene.marketEvidence.map(e=>e.scope),['上海门店','日本门店'])
  assert.equal(s.details.length,3)
})
