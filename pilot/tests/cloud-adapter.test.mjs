import test from 'node:test'
import assert from 'node:assert/strict'
import {now,rehearsal,material,syntheticSource} from '../activity-fixture.mjs'
import {buildChangePlan} from '../activity-plan.mjs'
import {discover} from '../discover.mjs'
import {rollbackSQL} from '../cloud-rollback.mjs'
import {sameTables} from '../activity-check.mjs'
import {writer,checkAccess,commitCloud,cloudSnapshot,rights} from '../cloud-adapter.mjs'
import {installSQL,inspectSQL} from '../cloud-sql.mjs'
import {createHash} from 'node:crypto'

// 仅固定隔离数据库的时钟，生产命令不开放时间覆盖参数。
const testDDL=installSQL.replaceAll('clock_timestamp()',"'2026-12-23T12:00:00Z'::timestamptz")
const digest=s=>createHash('sha256').update(s).digest('hex')
const source=ddl=>ddl.split('$writer$')[1]
const testInspect=inspectSQL.replace(digest(source(installSQL)),digest(source(testDDL)))
async function setup(t,count=2,options={}) {
  const batch='2026-12-23-daily213456'
  const {db,get,data,path,run}=await rehearsal(t,{id:batch,permissions:rights,approvals:[],count,...options})
  const plan=get('change-plan'),input=material(get)
  let writes=0
  const query=async (mode,sql,args)=>{
    if (mode==='write') writes++
    if (mode==='migrate') {
      assert.equal(sql,installSQL)
      return db.exec(testDDL)
    }
    return (await db.query(sql===inspectSQL?testInspect:sql,args)).rows
  }
  await checkAccess(query)
  const oid=await writer(query,true)
  assert.equal(await writer(query,true),oid)
  const put=(k,v)=>{
    assert.equal(get(k),undefined)
    data[path+k+'.json']=structuredClone(v)
  }
  const opts={query,plan,input,get,put,clock:()=>now}
  return {opts,get,query,db,writes:()=>writes,run}
}
test('B9 长文、双品牌与市场未注明可建场，主表不伪造 IP，关系保留双方',async t=>{
  const source=syntheticSource()
  source.docs[1].body+='文'.repeat(5300)
  const {opts,get}=await setup(t,2,{source,scenePatch:base=>base.participants[0].name==='夏日茶社'?
    {participants:base.participants.map(p=>({...p,role:'brand'})),market:'unknown'}:{}})
  const op=get('change-plan').operations.find(x=>x.kind==='create')
  assert.ok(op)
  assert.deepEqual([op.after.main.region,op.after.main.ip_name],['unknown',null])
  assert.deepEqual(op.after.participants.map(x=>x.role),['brand','brand'])
  await commitCloud(opts)
  assert.equal(get('change-check').complete,true)
})

test('B9 同场补图、新建带图及旧主稿独立补图，回读、幂等与条件回退',async t=>{
  const source=syntheticSource(3)
  const image=i=>'https://socialbeta.oss-cn-hangzhou.aliyuncs.com/upload/123456-'+i+'.jpg'
  let all=false
  const read=async url=>{
    const html=await source.read(url),i=source.docs.findIndex(d=>d.url===url)
    if (i<0) return all?'':html
    if (i===2 && !all) return html
    return html.replace('。上海','。<img src="'+image(i)+'">上海')
  }
  const images={fetchHtml:read,imageDigest:async url=>digest(url),retries:0}
  const collect=opts=>discover({...opts,sources:[{type:'socialbeta',id:source.sourceId,url:source.site.slice(0,-1),
    name:'SocialBeta'}],includeGaps:true,read,delayMs:0})
  const options={source:{...source,read,collect},images,scenePatch:base=>base.participants[0].name==='小河工坊'?
    {participants:base.participants.map(p=>({...p,role:'brand'}))}:{}}
  const first=await setup(t,3,options)
  const rebuild=(input,covers)=>buildChangePlan({...input,covers,now,permissions:rights,approvals:[]})
  const tampered=structuredClone(first.opts.input.covers)
  tampered.find(c=>c.cover).cover.url=image(99)
  assert.throws(()=>rebuild(first.opts.input,tampered),/封面/)
  await commitCloud(first.opts)
  const rows=first.get('change-after').items
  assert.equal(rows[0].image_url,image(0))
  assert.equal(rows.find(x=>x.url===source.docs[1].url).image_url,image(1))
  const old=rows.find(x=>x.url===source.docs[2].url)
  assert.equal(old.image_url,null)
  assert.equal(old.ip_name,null)
  all=true
  const {opts,get,query,db}=await setup(t,3,{...options,db:first.db,id:'2026-12-23-daily214000'})
  assert.ok(get('titles').some(x=>x.url===old.url && x.existing && x.sourceId===source.sourceId))
  const [op]=opts.plan.operations
  assert.deepEqual(op?.after.main,{image_url:image(2)},JSON.stringify(get('covers')))
  assert.equal(op.after.sources.length,0)
  const wrong=structuredClone(opts.input.covers)
  const proof=wrong.find(c=>c.cover)
  proof.cover.url=proof.candidates[0].url=image(99)
  assert.equal(rebuild(opts.input,wrong).operations.length,0)
  assert.equal((await commitCloud(opts)).counts.filled,1)
  assert.equal((await commitCloud(opts)).writes,0)
  const after=get('change-after')
  assert.equal(after.items.find(x=>x.id===old.id).image_url,image(2))
  assert.deepEqual(after.relations.collab_sources,first.get('change-after').relations.collab_sources)
  const rollback=await rollbackSQL({before:opts.input.before,plan:opts.plan,after,check:get('change-check'),
    receipts:get('change-receipts'),current:(await cloudSnapshot(query,opts.clock)).value,now})
  await db.exec(rollback.sql)
  assert.equal((await cloudSnapshot(query,opts.clock)).value.items.find(x=>x.id===old.id).image_url,null)
})

test('B9 相同材料二次冻结，受信事务同时新增、补证，独立回读后才确认，重放不重发',async t=>{
  const {opts,get,writes,db,run}=await setup(t)
  await run('plan')
  assert.equal(get('change-plan').digest,opts.plan.digest)
  await db.exec("SET TIME ZONE 'Asia/Shanghai'")
  const result=await commitCloud(opts)
  assert.equal(result.writes,2)
  assert.deepEqual(result.counts,{inserted:1,filled:1,products:0,sources:2})
  assert.equal(get('cloud-receipts').confirmed,2)
  assert.equal(get('change-check').complete,true)
  assert.equal(get('change-after').details[0].state,'withheld')
  assert.equal((await commitCloud(opts)).writes,0)
  assert.equal(writes(),1)
  await db.exec("UPDATE public.collabs SET title='changed' WHERE id=1")
  await assert.rejects(commitCloud(opts),/禁止重发/)
})
test('B9 关系写入中途失败，整批主记录、关系和审计均回滚，不能补发',async t=>{
  const {opts,get,db,writes,query}=await setup(t)
  await db.exec(`ALTER TABLE public.collab_sources ADD CONSTRAINT stop_test CHECK (collab_id<3)`)
  await assert.rejects(commitCloud(opts),/stop_test/)
  assert.equal(get('cloud-receipts'),undefined)
  assert.ok(sameTables(opts.input.before,(await cloudSnapshot(query,opts.clock)).value))
  await assert.rejects(commitCloud(opts),/禁止重发/)
  assert.equal(writes(),1)
})
test('B9 写前到锁定间发生版本漂移，云端拦截，篡改计划与权限漂移也拦截',async t=>{
  const {opts,db,writes,query}=await setup(t)
  await assert.rejects(commitCloud({...opts,plan:{...opts.plan,operations:[]}}),/摘要/)
  await db.exec('GRANT INSERT ON collabs TO authenticated')
  await assert.rejects(commitCloud(opts),/访问策略/)
  await db.exec('REVOKE INSERT ON collabs FROM authenticated')
  assert.equal(writes(),0)
  await assert.rejects(commitCloud({...opts,query:async (mode,...args)=>{
    if (mode==='write') await db.exec("UPDATE collection_activities SET revision=revision+1 WHERE collab_id=1")
    return query(mode,...args)
  }}),/B9 baseline/)
  assert.equal(writes(),1)
  assert.equal((await cloudSnapshot(query,opts.clock)).value.items.length,2)
})
test('B9 提交回执丢失，保持未知，不用回读替代 RETURNING 或再次写入',async t=>{
  const {opts,query,writes,get}=await setup(t)
  await assert.rejects(commitCloud({...opts,query:async (mode,...args)=>{
    const result=await query(mode,...args)
    return mode==='write'?[]:result
  }}),/RETURNING/)
  await assert.rejects(commitCloud(opts),/禁止重发/)
  assert.equal(writes(),1)
  assert.equal(get('cloud-receipts'),undefined)
})
test('B9 真正空计划只读核实，不发写请求',async t=>{
  const {opts,writes,get}=await setup(t,0)
  const result=await commitCloud(opts)
  assert.equal(result.status,'zero')
  assert.equal(writes(),0)
  assert.equal(get('cloud-receipts').readback.confirmed,0)
})
