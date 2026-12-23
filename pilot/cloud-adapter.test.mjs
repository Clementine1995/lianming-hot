import test from 'node:test'
import assert from 'node:assert/strict'
import {now,rehearsal,material} from './activity-fixture.mjs'
import {sameTables} from './activity-check.mjs'
import {writer,checkAccess,commitCloud,cloudSnapshot,rights} from './cloud-adapter.mjs'
import {installSQL,inspectSQL} from './cloud-sql.mjs'
import {createHash} from 'node:crypto'

// 仅固定隔离数据库的时钟，生产命令不开放时间覆盖参数。
const testDDL=installSQL.replaceAll('clock_timestamp()',"'2026-12-23T12:00:00Z'::timestamptz")
const digest=s=>createHash('sha256').update(s).digest('hex')
const source=ddl=>ddl.split('$writer$')[1]
const testInspect=inspectSQL.replace(digest(source(installSQL)),digest(source(testDDL)))
async function setup(t,count=2) {
  const batch='2026-12-23-daily213456'
  const {db,get,data,path,run}=await rehearsal(t,{id:batch,permissions:rights,approvals:[],count})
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
