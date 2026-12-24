import test from 'node:test'
import assert from 'node:assert/strict'
import { rehearsal,now } from '../activity-fixture.mjs'
import { reconcileEvidence } from '../reconcile.mjs'

test('实际日采冻结产物可复算，追加与新建同批回读，重放无增量',async t=>{
  const {run,get,before}=await rehearsal(t)
  assert.deepEqual(get('matches').map(m=>m.decision),['same','new'])
  const plan=get('change-plan')
  assert.deepEqual(plan.operations.map(o=>o.kind).sort(),['append','create'])
  await run('apply-changes')
  const read=()=>reconcileEvidence({before,plan,receipts:get('change-receipts'),after:get('change-after'),now})
  assert.equal(read().status,'complete')
  assert.deepEqual(read(),get('change-check'))
  assert.equal((await run('apply-changes')).writes,0)
  const rerun=await import('../match-activity.mjs')
  const second=rerun.planActivities(rerun.collectIncoming({input:get('input'),admission:get('admission')}),get('change-after'))
  assert.deepEqual(second.matches.map(m=>m.decision),['unchanged','unchanged'])
})

import { authorization } from '../activity-fixture.mjs'
import { rollbackProtectedWrite } from '../activity-write.mjs'
import { receiptFile } from '../activity-check.mjs'
import { snapshotDigest,snapshotCounts } from '../collection-snapshot.mjs'
import { diagnoseBatch } from '../baseline-diagnose.mjs'

test('实际写后快照与操作记录允许精确回退，阻止同批重发',async t=>{
  const {run,get,before,db}=await rehearsal(t)
  await run('apply-changes')
  const rolled=await rollbackProtectedWrite(db,get('change-plan'),authorization(get))
  assert.equal(rolled.status,'rolled_back')
  assert.equal(rolled.verification.verified,true)
  assert.equal(rolled.audit.length,2)
  assert.deepEqual(rolled.after,before)
  assert.equal((await run('apply-changes')).changeStatus,'unknown')
})

test('A01 判定明确零与错误回执，汇总不能替代完整证据',()=>{
  const batch='2026-12-23-b7',url='https://example.org/1'
  const files={'scan.json':{batch},'before.json':{items:[]},'raw.json':{items:[{url}]},'queue.json':[{}],
    'discovery.json':{complete:1,posters:0},'admission.json':{batch,items:[{base:{url}}]},
    'after.json':{items:[]},'receipts.json':[],'base-check.json':{batch,planned:{inserted:1},actual:{inserted:0},complete:false}}
  const classify=()=>diagnoseBatch(batch,files)
  assert.equal(classify().conclusion,'zero_write')
  files['after.json'].items=[{id:1,url}]
  files['receipts.json']=[{id:9,url}]
  files['base-check.json'].actual.inserted=1
  files['base-check.json'].complete=true
  assert.equal(classify().actualInserted,null)
  files['receipts.json'][0].id=1
  files['base-check.json'].batch='foreign'
  assert.equal(classify().conclusion,'unknown')
})

function refreshed(snapshot) {
  snapshot.counts=snapshotCounts(snapshot)
  snapshot.digest=snapshotDigest(snapshot)
  return snapshot
}

test('A28 三项成功、超时或错 ID、未发只认连续前缀，缺件与矛盾未知',async t=>{
  const {run,get,before}=await rehearsal(t,{count:3})
  await run('apply-changes')
  const plan=get('change-plan'),after=get('change-after'),receipts=get('change-receipts')
  assert.equal(plan.operations.length,3)
  const check=(extra={})=>reconcileEvidence({before,plan,after,receipts,now,...extra})
  assert.equal(check().status,'complete')
  const [a,b,c]=receipts.receipts
  for (const bad of [{...b,status:'timeout'},{...b,collab_id:999},{...b,url:'https://example.org/wrong'}]) {
    const partial=check({receipts:receiptFile(plan,[a,bad,{operation_id:c.operation_id,status:'unsent'}])})
    assert.deepEqual([partial.confirmed,partial.actual,partial.unsent,partial.status],[1,null,1,'unknown'])
  }
  for (const wrong of [null,{...receipts,batch:'other'},receiptFile(plan,[a,c,b]),receiptFile(plan,[a,b])])
    assert.equal(check({receipts:wrong}).actual,null)
  for (const modify of [s=>s.items[1].title='计划外',s=>s.relations.collab_sources.at(-1).publisher='错来源',
      s=>s.relations.collection_operations.at(-1).batch='错批',s=>s.details[0].revision++]) {
    const changed=structuredClone(after)
    modify(changed)
    assert.equal(check({after:refreshed(changed)}).status,'unknown')
  }
})

import { syntheticSource } from '../activity-fixture.mjs'
test('同一正文两场分别写入，主表链接独立，原稿、版本和片段可复算',async t=>{
  const source=syntheticSource(3)
  const [,a,b]=source.docs
  source.docs.splice(0,3,a)
  a.body+=b.body
  const model={key:()=>'fake',send:async (_,payload)=>{
    if (!payload) return 2000000
    const {stage,documents:[d]}=JSON.parse(JSON.parse(payload).messages[1].content)
    const results=(stage==='title'?[a]:[a,b]).map(({brand,ip},i)=>{
      const n=i*2+1,refs=stage==='title'?[0]:[n]
      const s={docId:d.docId,type:'collab',participants:[{name:brand,role:'brand',refs},{name:ip,role:'ip',refs}],
        announcement:'claimed',market:'unknown',missing:[]}
      return stage==='title'?{...s,needsBody:true}:{...s,fragmentId:'s'+n,issuer:{name:brand,refs},
        products:[{name:'冬雪礼盒',refs:[n+1]}]}
    })
    return {usage:{input:100,hit:0,output:50},rows:[{schemaVersion:1,stage,results}]}
  }}
  const urls=[1,2].map(n=>'https://socialbeta.oss-cn-hangzhou.aliyuncs.com/upload/scene'+n+'.jpg')
  const images={fetchHtml:async url=>(await source.read(url)).replace(a.body,[a,b].map((d,i)=>
    '<p>'+(i?b.body:a.body.slice(0,-b.body.length))+'</p><img src="'+urls[i]+'" alt="'+d.brand+'×'+d.ip+'">').join('')),
    imageDigest:async url=>url===urls[0]?'a'.repeat(64):'b'.repeat(64),retries:0}
  const {run,get,before}=await rehearsal(t,{source,model,images})
  const plan=get('change-plan')
  assert.equal(plan.operations.length,2,JSON.stringify([get('admission').skipped,get('matches'),plan.skipped]))
  assert.deepEqual(plan.operations.map(o=>o.after.main.url).sort(),['s1','s3'].map(f=>a.url+'#pair-'+f))
  await run('apply-changes')
  const after=get('change-after')
  const links=after.relations.collab_sources.filter(s=>s.original_url===a.url)
  assert.deepEqual(links.map(s=>s.fragment_id).sort(),['s1','s3'])
  assert.equal(new Set(links.map(x=>x.source_id)).size,1)
  for (const [i,url] of urls.entries()) {
    const link=links.find(x=>x.fragment_id==='s'+(2*i+1))
    assert.equal(after.items.find(x=>x.id===link.collab_id).image_url,url)
    assert.equal(link.evidence.image,url)
    assert(link.evidence.quotes.every(([ref])=>Math.floor((ref-1)/2)===i))
  }
  assert.equal(reconcileEvidence({before,plan,receipts:get('change-receipts'),after,now}).status,'complete')
  const {planActivities,collectIncoming}=await import('../match-activity.mjs')
  assert.deepEqual(planActivities(collectIncoming({input:get('input'),admission:get('admission')}),after)
    .matches.map(m=>m.decision),['unchanged','unchanged'])
})
