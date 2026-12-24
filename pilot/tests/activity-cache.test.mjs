import test from 'node:test'
import assert from 'node:assert/strict'
import { execute } from '../daily.mjs'
import { material, now, rehearsal, rights, syntheticSource } from '../activity-fixture.mjs'
import { buildChangePlan, assertFrozenChangePlan } from '../activity-plan.mjs'

// 只带入上批合成缓存，重新获取同一组文章，独立生成本批原稿、识别绑定与证据。
async function cachedPlan(first, corrupt=false, hold=false) {
  const batch='2026-12-23-cache'
  const data=structuredClone({'ledger.json':first.data['ledger.json'],'deepseek.json':first.data['deepseek.json']})
  if (corrupt) {
    for (const row of Object.values(data['ledger.json'])) {
      if (row.recognition?.stage==='body') row.object.results[0].participants[0].refs=[999]
    }
  }
  const storage={read:(k,f)=>structuredClone(data[k]??f),save:(k,v)=>{data[k]=JSON.parse(JSON.stringify(v))}}
  const get=k=>data['daily/'+batch+'/'+k+'.json']
  const {collect,read,docs}=syntheticSource(hold?3:2)
  const run=(...args)=>execute([...args,'--batch',batch],{
    storage,clock:()=>now,load:()=>first.before,collect,readArticle:read,delayMs:0,
    model:{send:async()=>assert.fail('同输入缓存不应重发')},activityWrite:first.activityWrite
  })
  await run('--scan','--managed','fixture')
  const result=await run('--recognize')
  assert.equal(result.calls,0)
  if (hold) {
    const {url,version}=get('recognition-queue').find(x=>x.url===docs[1].url)
    storage.save('daily/'+batch+'/checks.json',{batch,items:[{url,version,pending:true,reason:'核对原文后合作方身份仍存疑'}]})
  }
  await run('--plan','--no-images')
  if (hold) {
    const digest=get('change-plan').digest
    await run('--plan','--no-images')
    assert.equal(get('change-plan').digest,digest)
    assert.equal((await run('--apply-changes')).changeStatus,'complete')
  }
  return get
}

test('首次规划前标记单篇待核，其余可信场次在隔离库写入并独立回读',async t=>{
  const get=await cachedPlan(await rehearsal(t,{count:3}),false,true)
  const {docs}=syntheticSource(3)
  const urls=get('change-after').items.map(i=>i.url)
  assert(!urls.includes(docs[1].url))
  assert(urls.includes(docs[2].url))
  assert.equal(get('change-check').countActual.inserted,1)
  assert.equal(get('change-check').status,'complete')
  assert(!get('change-plan').operations.some(o=>o.basis.some(x=>x.url===docs[1].url)))
})

test('有效正文缓存重新核验后允许新增和补证，仍核对权限、版本与批次',async t=>{
  const first=await rehearsal(t)
  const get=await cachedPlan(first)
  assert.equal(get('recognition').summary.body.cached,2)
  assert.ok(get('input').items.every(x=>x.recognition.status==='cached'))
  const plan=get('change-plan')
  assert.deepEqual(plan.operations.map(x=>x.kind).sort(),['append','create'])
  const args={...material(get),permissions:rights,now}
  assert.ok(assertFrozenChangePlan(plan,args))
  assert.equal(buildChangePlan({...args,permissions:{}}).operations.length,0)
  assert.throws(()=>buildChangePlan({...args,batch:first.get('raw').batch}),/冻结原始输入/)
  args.recognition.items[0].version='changed'
  assert.throws(()=>buildChangePlan(args),/冻结版本/)
  assert.throws(()=>assertFrozenChangePlan(plan,args),/输入已变/)
})

test('缓存原句引用失效时不重发、不纳入写入计划',async t=>{
  const get=await cachedPlan(await rehearsal(t),true)
  assert.equal(get('recognition').summary.body.failed,2)
  assert.equal(get('change-plan').operations.length,0)
})
