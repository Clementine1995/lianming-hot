import test from 'node:test'
import assert from 'node:assert/strict'
import { hash,revision } from '../store.mjs'
import { database,rehearsal,material,authorization,now,rights,batch } from '../activity-fixture.mjs'
import { collectionSnapshot } from '../collection-migration.mjs'
import { snapshotDigest,snapshotCounts } from '../collection-snapshot.mjs'
import { planActivities } from '../match-activity.mjs'
import { reconcileEvidence } from '../reconcile.mjs'
import { receiptFile } from '../activity-check.mjs'
import { buildChangePlan,executeProtectedWrite,independentReadback,rollbackProtectedWrite,
  freezeChangePlan,assertFrozenChangePlan } from '../activity-write.mjs'

const args=get=>({...material(get),permissions:rights,now})
const read=db=>collectionSnapshot(db,now)
const refresh=s=>{s.counts=snapshotCounts(s);s.digest=snapshotDigest(s);return s}
const copy=structuredClone

test('A26 匿名、分页、缺关系、撤回缺列、引用冲突、版本与计数异常均拒绝',async t=>{
  const {get}=await rehearsal(t)
  for (const alter of [s=>s.access='anon',s=>s.page=2,s=>s.items.reverse(),s=>s.detailsAvailable=false,
    s=>delete s.details[0].state,s=>s.relations.sources[0].version='',s=>s.relations.collection_activities[0].revision=0,
    s=>s.relations.collab_sources[0].source_id='bad',s=>s.relations.sources.push(s.relations.sources[0]),
    s=>s.readAt='2026-12-21T00:00:00Z']) {
    const input=copy(args(get))
    alter(input.before)
    refresh(input.before)
    assert.throws(()=>buildChangePlan(input))
  }
  for (const alter of [s=>delete s.relations.sources,s=>s.counts.details=0,s=>s.digest='bad']) {
    const input=copy(args(get))
    alter(input.before)
    assert.throws(()=>buildChangePlan(input))
  }
})

test('A27 稳定操作 ID、版本、白名单、B5 键与 B6 依据',async t=>{
  const {get}=await rehearsal(t)
  const plan=buildChangePlan(args(get))
  assert.equal(plan.schemaVersion,2)
  assert.deepEqual(plan,get('change-plan'))
  assert.equal(plan.operations.length,2)
  assert.ok(plan.baseline.digest)
  for (const op of plan.operations) {
    assert.match(op.operation_id,/^[a-f0-9]{64}$/)
    assert.ok(op.whitelist.includes('collabs'))
    assert.equal(op.source.version,revision(get('raw').items.find(x=>x.url===op.source.original_url)))
    assert.equal(op.source.version,op.basis[0].version)
    assert.equal(op.source.fragment_id,op.basis[0].fragmentId)
    assert.equal(op.whitelist.includes('collab_details'),false)
  }
  const create=plan.operations.find(o=>o.kind==='create')
  assert.match(create.after.main.fingerprint,/^v2:[a-f0-9]{64}$/)
  assert.equal(create.after.main.tier,get('admission').items[0].base.tier)
})

test('A27 并发同场仅一次成功，重放零增量，人工写后漂移停止',async t=>{
  const {db,get,before}=await rehearsal(t)
  const plan=get('change-plan'),auth=authorization(get)
  const write=()=>executeProtectedWrite(db,plan,auth)
  const both=await Promise.allSettled([write(),write()])
  assert.deepEqual(both.map(x=>x.value?.status).sort(),['completed','unchanged'])
  const first=both.find(x=>x.value.status==='completed').value
  assert.equal(first.receipts.filter(x=>x.status==='written').length,2)
  const snapshot=await read(db)
  assert.equal(snapshot.items.length,3)
  assert.equal(snapshot.relations.collection_operations.length,4)
  assert.equal((await independentReadback(db,plan,{before,now,receipts:first.file})).ok,true)
  await db.exec("UPDATE collabs SET title='人工改动' WHERE id=3")
  await assert.rejects(write(),/幂等回放|漂移/)
  assert.equal((await independentReadback(db,plan,{before,now,receipts:first.file})).ok,false)
})

test('A27 真实关系约束中途失败，主记录和全部关系原子回滚',async t=>{
  const {db,before,get}=await rehearsal(t)
  await assert.rejects(executeProtectedWrite(db,get('change-plan'),{...authorization(get),failAt:'relations'}),/doc_id/)
  assert.deepEqual(await read(db),before)
})

test('A27 写前人工修改和修订漂移均不覆盖，空值不清历史',async t=>{
  const {db,get}=await rehearsal(t)
  const op=get('change-plan').operations.find(o=>o.kind==='append')
  assert.deepEqual(op.after.main,{})
  assert.deepEqual(op.after.activity,{theme:'冬雪系列',revision:2})
  await db.exec("UPDATE collection_activities SET revision=2,theme='保留' WHERE collab_id=1")
  await assert.rejects(executeProtectedWrite(db,get('change-plan'),authorization(get)),/漂移|修订|基线/)
  assert.equal((await read(db)).relations.collection_activities[0].theme,'保留')
  await db.exec("UPDATE collection_activities SET revision=1,theme=null WHERE collab_id=1; UPDATE collabs SET title='人工' WHERE id=1")
  await assert.rejects(executeProtectedWrite(db,get('change-plan'),authorization(get)),/漂移/)
  assert.equal((await read(db)).items[0].title,'人工')
})

test('A29 人工、后续引用、修订、撤回、攻略、linked 逐项隔离并撤其余操作',async t=>{
  const db=await database(t)
  const guide=linked=>JSON.stringify([{linked,text:'已发布',source:'合成',fields:['商品'],url:'https://example.org/guide',date:'2026-12-23'}])
  const changes=[
    "UPDATE collabs SET title='人工修改' WHERE id=3",
    "INSERT INTO collection_candidates(candidate_id,collab_id,source_id,doc_id,fragment_id,reason,payload) SELECT 'later',3,source_id,doc_id,fragment_id,'新引用','{}' FROM collab_sources WHERE collab_id=3",
    'UPDATE collection_activities SET revision=2 WHERE collab_id=3',
    "INSERT INTO collab_details(collab_id,state) VALUES(3,'withheld')",
    ...[false,true].map(linked=>"INSERT INTO collab_details(collab_id,state,guide) VALUES(3,'published','"+guide(linked)+"')")]
  const seed=await db.dumpDataDir()
  for (const [i,sql] of changes.entries()) {
    const next=await import('@electric-sql/pglite')
    const local=new next.PGlite({loadDataDir:seed})
    try {
      const {get,run}=await rehearsal(t,{db:local})
      await run('apply-changes')
      await local.exec(sql)
      const current=await read(local)
      const rolled=await rollbackProtectedWrite(local,get('change-plan'),authorization(get))
      assert.equal(rolled.status,'isolated')
      assert.deepEqual(rolled.after.items.at(-1),current.items.at(-1))
      assert.equal(rolled.verification.rolledBack,1)
      assert.equal(rolled.verification.isolated,1)
      assert.equal(rolled.audit.length,1)
      if (i===0) assert.equal(rolled.after.items.at(-1).title,'人工修改')
      if (i===5) assert.match(rolled.receipts.at(-1).reason,/linked/)
    } finally {await local.close()}
  }
})

test('A26 冻结阻断计划保留原因，复核正确摘要',()=>{
  for (const before of [{schemaVersion:2,access:'anon'},{schemaVersion:2,access:'management',detailsAvailable:false}]) {
    const input={before,batch,now},blocked=freezeChangePlan(input)
    assert.equal(blocked.status,'blocked')
    assert.equal(blocked.executable,false)
    assert.match(blocked.reason,/管理快照/)
    assertFrozenChangePlan(blocked,input)
  }
})

test('A26 禁止执行阻断、未授权和过期计划，拒绝自签篡改',async t=>{
  const {get,db,before}=await rehearsal(t)
  const blocked=freezeChangePlan({...args(get),evidence:undefined})
  assert.equal(blocked.status,'blocked')
  await assert.rejects(executeProtectedWrite(db,blocked,{now}),/不可执行/)
  const plan=copy(get('change-plan'))
  await assert.rejects(executeProtectedWrite(db,plan,{now}),/权限/)
  await assert.rejects(executeProtectedWrite(db,plan,{...authorization(get),now:now+86400000}),/过期/)
  await assert.rejects(executeProtectedWrite(db,plan,authorization(get,{baseInsert:true})),/权限/)
  plan.operations[0].after.main.title='越权'
  delete plan.digest
  plan.digest=hash(plan)
  await assert.rejects(executeProtectedWrite(db,plan,authorization(get)),/复算/)
  assert.deepEqual(await read(db),before)
})

test('A26 缺件、错批、原稿、版本、依据和识别结果篡改均拒绝',async t=>{
  const {get,run}=await rehearsal(t)
  assert.throws(()=>buildChangePlan({...args(get),evidence:undefined}),/冻结原始输入或证据/)
  for (const mutate of [x=>x.raw.batch='错批',x=>x.scan.batch='错批',x=>x.raw.items[0].body+='错误',
    x=>x.changes[0].sources[0].version='tampered',x=>x.evidence.candidates[0].version='tampered',
    x=>x.matches[0].input.participants[0].role='unknown',x=>x.changes[0].basis[0].fragmentId='s2',
    x=>x.changes[0].filled.theme=null,x=>x.changes[0].filled.brand=[],x=>x.recognition.items[0].docId='错稿']) {
    const input=copy(args(get))
    mutate(input)
    assert.throws(()=>buildChangePlan(input))
    assert.equal(freezeChangePlan(input).operations.length,0)
  }
  get('changes')[0].products[0].priceText='99元'
  await assert.rejects(run('apply-changes'),/已变/)
  await assert.rejects(run('plan','--no-images'),/变动/)
})

test('A26 权限分开，不得用新增绕过更新，非原子平台停在计划',async t=>{
  const {get,db,run,before}=await rehearsal(t,{atomic:false})
  for (const permissions of [{baseInsert:true},{relations:true},{extensions:true,a6:true},{}]) {
    const blocked=buildChangePlan({...args(get),permissions})
    assert.equal(blocked.operations.length,0)
    assert.match(blocked.skipped[0].reason,/权限/)
  }
  const limited=buildChangePlan({...args(get),permissions:{baseInsert:true,relations:true}})
  assert.deepEqual(limited.operations.map(o=>o.kind),['create'])
  assert.equal(limited.operations[0].pending.length,1)
  assert.deepEqual(limited.operations[0].after.products,[])
  assert.equal((await run('apply-changes')).changeStatus,'plan-only')
  assert.deepEqual(await read(db),before)
})

test('A27 A29 已有活动只补缺，不重置日期与旧值，回退恢复原来源',async t=>{
  const {get,run,db,before}=await rehearsal(t,{count:1})
  const plan=get('change-plan')
  assert.equal(plan.operations.length,1)
  assert.equal((await run('apply-changes')).changeStatus,'complete')
  const after=await read(db)
  assert.equal(after.relations.collection_activities[0].theme,'冬雪系列')
  assert.deepEqual(after.items,before.items)
  assert.equal(after.relations.collab_sources.length,3)
  const rolled=await rollbackProtectedWrite(db,plan,authorization(get))
  assert.equal(rolled.status,'rolled_back')
  assert.deepEqual(rolled.after,before)
  await assert.rejects(executeProtectedWrite(db,plan,authorization(get)),/已回退/)
})

test('A28 计划一确认零、计划二确认一、先查后判不重发',async t=>{
  const {get,before,run,data,path,db}=await rehearsal(t)
  const plan=get('change-plan')
  const single=buildChangePlan({...args(get),permissions:{baseUpdate:true,relations:true}})
  const check=(plan,after,list)=>reconcileEvidence({before,after,plan,receipts:receiptFile(plan,list),now})
  const zero=check(single,before,[{operation_id:single.operations[0].operation_id,status:'zero'}])
  assert.equal(zero.status,'zero')
  assert.equal(zero.actual,0)
  await run('apply-changes')
  const after=copy(get('change-after'))
  const [first,last]=get('change-receipts').receipts
  assert.equal(first.collab_id,1)
  after.items.pop()
  for (const [name,list] of Object.entries(after.relations))
    after.relations[name]=list.filter(x=>x.collab_id!==last.collab_id &&
      !plan.operations[1].after.participants.some(p=>x.entity_id===p.entity.entity_id) &&
      x.source_id!==plan.operations[1].source.source_id)
  const partial=check(plan,refresh(after),[first,{operation_id:last.operation_id,status:'unsent'}])
  assert.equal(partial.status,'partial')
  assert.deepEqual(partial.countActual,{inserted:0,filled:1,sources:1,products:0})
  const saved=await read(db)
  delete data[path+'change-receipts.json']
  assert.equal((await run('apply-changes')).changeStatus,'unknown')
  assert.deepEqual(await read(db),saved)
})

function reviewed(before,{license=false,multi=false,conflict=false}={}) {
  const docs=[],scenes=[],units=[],approvals=[]
  for (const i of multi||conflict?[1,2]:[1]) {
    const docId='d'+i,fragmentId='s1'
    const url='https://shop.example.org/'+(license?'licensing':conflict?'same':i)
    const names=license?'新 IP':'新品牌 × 新 IP',priceText=conflict&&i===2?'39元':'29元'
    const limits=conflict?[i===2?'限两件':'限一件']:[]
    const doc={docId,url,title:names+' 官方上新',date:'2026-12-23',publisher:'合成公告',
      checkedAt:new Date(now).toISOString(),sections:[{fragmentId}],
      body:names+' 官宣冬雪第二波。上海门店发售第二来源商品，售价'+priceText+limits.join('')+'。'}
    const scene={docId,fragmentId,type:license?'licensing':'collab',announcement:'claimed',issuer:{name:'新 IP',refs:[1]},
      participants:[...(license?[]:[{name:'新品牌',role:'brand',refs:[1]}]),{name:'新 IP',role:'ip',refs:[1]}],
      theme:{text:'冬雪',refs:[1]},wave:'第二波',market:'cn',marketEvidence:[{scope:'上海门店',refs:[2]}],
      products:conflict || i===2?[{name:'第二来源商品',priceText,channel:'上海门店',limits,refs:[2]}]:[],
      events:[],conflicts:[],missing:[]}
    docs.push(doc)
    scenes.push(scene)
    approvals.push({kind:'decision',batch,activity:'冬雪',approved:true,licensed:license,basis:hash([doc,scene])})
    units.push({docId,fragmentId,url,version:revision(doc),scene,date:doc.date,admitted:true,base:{
      title:doc.title,brand:license?null:'新品牌',ip_name:'新 IP',region:'cn',source:doc.publisher,category:'other'}})
  }
  const {matches,changes}=planActivities(units,before,{now,batch})
  if (changes[0].products.length) approvals.push({approved:true,batch,product:changes[0].products[0]})
  const input={batch,before,matches,changes,raw:{batch,items:docs},evidence:{batch,kind:'reviewed-scenes',items:scenes}}
  return {input,options:{now,input,permissions:rights,approvals},args:{...input,now,permissions:rights,approvals}}
}

test('A26 独立核准单 IP 授权，不编造品牌',async t=>{
  const db=await database(t),before=await read(db)
  const {args,options}=reviewed(before,{license:true})
  const plan=buildChangePlan(args)
  assert.equal(plan.operations.length,1)
  const result=await executeProtectedWrite(db,plan,options)
  assert.equal(result.status,'completed')
  const {brand,ip_name,collab_type}=(await read(db)).items.find(x=>x.url==='https://shop.example.org/licensing')
  assert.deepEqual({brand,ip_name,collab_type},{brand:null,ip_name:'新 IP',collab_type:'licensing'})
  args.approvals[0].licensed=false
  assert.equal(freezeChangePlan(args).operations.length,0)
})

test('A26 角色不明和错误片段不可执行',async t=>{
  const before=await read(await database(t))
  for (const change of [s=>s.participants[0].role='unknown',s=>s.fragmentId='s2']) {
    const {args}=reviewed(before)
    change(args.evidence.items[0])
    args.approvals[0].basis=hash([args.raw.items[0],args.evidence.items[0]])
    const plan=freezeChangePlan(args)
    assert.equal(plan.operations.length,0)
    assert.match(plan.reason,/角色|片段|身份|编号/)
  }
})

test('A27 同场多来源，商品只挂第二版本，回退连同本批来源',async t=>{
  const db=await database(t),before=await read(db)
  const {args,options}=reviewed(before,{multi:true})
  const plan=buildChangePlan(args)
  assert.equal(plan.operations.length,1)
  assert.equal(plan.operations[0].after.sources.length,2)
  const {file:receipts}=await executeProtectedWrite(db,plan,options)
  const {ok,check,snapshot:after}=await independentReadback(db,plan,{before,receipts,now})
  assert.equal(ok,true)
  assert.equal(after.relations.collab_sources.filter(x=>x.collab_id===3).length,2)
  const version=revision(args.raw.items[1])
  assert.equal(after.relations.collab_products.filter(x=>x.source_id===after.relations.sources.find(y=>y.version===version).source_id).length,1)
  assert.deepEqual(check.countActual,{inserted:1,filled:0,sources:2,products:1})
  const rolled=await rollbackProtectedWrite(db,plan,{...options,receipts,after,check})
  assert.equal(rolled.status,'rolled_back')
  assert.deepEqual(rolled.after,before)
})

test('A26 同网址同 s1 两版 29 元/39 元及互斥限购均保留原句，不正式写入',async t=>{
  const db=await database(t),before=await read(db)
  const {args,options}=reviewed(before,{conflict:true})
  const plan=buildChangePlan(args),op=plan.operations[0]
  const product=op.pending[0]
  assert.deepEqual(product.pending,['priceText','limits'])
  assert.deepEqual(product.conflicts[0].sources.map(x=>x.value).sort(),['29元','39元'])
  assert.deepEqual(product.conflicts[1].sources.map(x=>x.value).sort(),[['限一件'],['限两件']])
  assert.deepEqual(op.after.products,[])
  for (const doc of args.raw.items) {
    const v=revision(doc)
    assert.ok(op.basis.some(x=>x.version===v && x.fragmentId==='s1'))
    for (const c of product.conflicts) {
      const source=c.sources.find(x=>x.version===v)
      assert.deepEqual(source.refs,[2])
      assert.ok(doc.body.includes(String(source.value)))
    }
  }
  await executeProtectedWrite(db,plan,options)
  const after=await read(db)
  assert.equal(after.relations.collab_products.length,0)
  assert.equal(after.relations.collab_sources.length,before.relations.collab_sources.length+2)
  assert.deepEqual(after.relations.collection_operations.find(x=>x.batch===batch).changes.pending,[product])
})

test('A26 关闭入口不生成关系或更新，已审商品缺适用范围仍待核',async t=>{
  const {get,run,db,before}=await rehearsal(t,{permissions:{}})
  assert.equal(get('change-plan').operations.length,0)
  assert.equal((await run('apply-changes')).writes,0)
  assert.deepEqual(await read(db),before)
  const {args}=reviewed(before,{multi:true})
  const scene=args.evidence.items[1]
  delete scene.products[0].channel
  scene.conflicts=[{text:'延期',refs:[2]}]
  args.approvals[1].basis=hash([args.raw.items[1],scene])
  const {reviewedIncoming}=await import('../activity-plan.mjs')
  const {matches,changes}=planActivities(reviewedIncoming(args),before,{now,batch})
  args.approvals.at(-1).product=changes[0].products[0]
  const op=buildChangePlan({...args,matches,changes}).operations[0]
  assert.equal(op.paused.dates,true)
  assert.equal(op.pending[0].scopeUnclear,true)
  assert.equal(op.after.main.start_date,null)
  assert.deepEqual(op.after.products,[])
})

