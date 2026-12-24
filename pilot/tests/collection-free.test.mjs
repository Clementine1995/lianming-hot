import test from 'node:test'
import assert from 'node:assert/strict'
import { rehearsal, syntheticSource } from '../activity-fixture.mjs'

async function noAdmission({get,run}) {
  assert.equal(get('admission').items.length,0)
  assert.deepEqual(get('matches'),[])
  assert.deepEqual(get('changes'),[])
  assert.deepEqual(get('change-plan').operations,[])
  assert.equal((await run('apply-changes')).writes,0)
}

test('正式批次二次解析成功后通过受保护复算和回读，仍缺另一方的文章只待核',async t=>{
  const r=await rehearsal(t,{scenePatch:(scene,recheck)=>{
    if (!recheck || scene.participants[0].name==='喜茶')
      return {participants:scene.participants.slice(0,1),missing:['second_party']}
  }})
  const summary=r.get('recognition').summary
  assert.equal(summary.calls,5)
  assert.deepEqual([summary.recheck.fresh,summary.recheck.failed],[1,1])
  assert.deepEqual(r.get('change-plan').operations.map(o=>o.kind),['create'])
  assert.deepEqual(r.get('matches').map(m=>m.doc.url),['https://socialbeta.com/campaign/10002'])
  await r.run('plan')
  assert.equal((await r.run('apply-changes')).writes,1)
  assert.equal(r.get('change-check').complete,true)
  assert.equal(r.get('collection-summary').recognition.recheck.calls,2)
  assert.equal((await r.run('apply-changes')).writes,0)
})

test('正式采集只够识别标题时，两篇正文均排队，不能靠标题与报道直接建场',async t=>{
  const r=await rehearsal(t,{maxCalls:1})
  const report=r.get('recognition')
  assert.deepEqual(report.items.map(x=>x.body.status),['deferred','deferred'])
  assert.equal(report.waiting.length,2)
  await noAdmission(r)
  assert.ok(r.get('recognition-queue').every(x=>x.reason.includes('调用次数')))
})

test('正式采集跳过整批识别时，受保护计划拒绝签发',async t=>{
  const r=await rehearsal(t,{recognize:false})
  assert.equal(r.get('change-plan').executable,false)
  await noAdmission(r)
})

test('未授权标题或正文的来源只保留线索',async t=>{
  const {sourceId}=syntheticSource()
  for (const stage of ['titles','bodies']) {
    const scope={titles:[sourceId],bodies:[sourceId],[stage]:['other-source']}
    const r=await rehearsal(t,{scope})
    assert.ok(r.get('recognition-queue').every(x=>x.reason.includes('未启用')))
    await noAdmission(r)
  }
})

test('同批正文部分延期，只允许已完成正文识别的来源参与匹配和写入',async t=>{
  const r=await rehearsal(t,{maxCalls:2})
  const items=r.get('recognition').items
  const done=items.find(x=>x.body.status==='recognized')
  assert.equal(items.filter(x=>x.body.status==='deferred').length,1)
  assert.deepEqual(r.get('matches').map(m=>m.doc.url),[done.url])
  assert.equal((await r.run('apply-changes')).writes,1)
})
