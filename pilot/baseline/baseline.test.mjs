import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {read, reader, result, sha, batches, article, out} from './files.mjs'
import {planActivities} from '../match-activity.mjs'

if (!fs.existsSync(out)) {
  test.skip('三日基线需要本机私有材料，未运行验收。参见 pilot/baseline/README.md', () => {})
} else {
  const get = reader()
  const baseline = read(result('baseline-results'))
  const comparison = read(result('baseline-comparison'))
  const eventMap = read(result('baseline-events'))
  const funnel = read(result('baseline-funnel'))
  const {items, summary} = comparison

  test('全部评分输入都能追溯到冻结的回放及未改的原意见', () => {
    for (const name of ['baseline-results','test-repeat','test-remove']) {
      assert.equal(sha(fs.readFileSync(result(name))), read(result(name+'-seal')).sha256)
    }
    assert.equal(summary.resultDigest,read(result('baseline-results-seal')).sha256)
    assert.equal(eventMap.labelsHash,sha(fs.readFileSync(result('scoring-events'))))
    assert.equal(items.length,416)
    assert.equal(new Set(items.map(c=>c.url)).size,416)
    const raw = get('score/human-review-2026-12-26_28.json').items
    assert.deepEqual(items.map(c=>[c.url,c.original,c.note]),raw.map(c=>[c.url,c.status,c.reason]))
    assert.deepEqual(items.filter(c=>c.original!==c.label).map(c=>c.n),[63])
    assert.deepEqual(summary.corrected,{PASS:214,HOLD:37,REJECT:165})
  })

  test('连续三天的输入承接上次独立回读，每项实写都有回执及来源片段', () => {
    assert(baseline.seedVerified)
    assert.deepEqual(baseline.rounds.map(r=>r.batch),batches)
    assert.equal(baseline.seed.items,504)
    assert.equal(baseline.seed.collab_sources,531)
    for(const [i,r] of baseline.rounds.entries()){
      if(i)assert.equal(r.beforeDigest,baseline.rounds[i-1].afterDigest)
      assert.equal(r.afterCounts.items-r.beforeCounts.items,r.writes)
      assert.equal(r.plan.operations.length,r.writes)
      for(const op of r.plan.operations){
        assert(r.readback.complete)
        const row=r.readback.rows.find(x=>x.operation_id===op.operation_id)
        assert.equal(row.status,'confirmed')
        assert(r.receipts.receipts.some(x=>x.operation_id===op.operation_id&&x.collab_id===row.collab_id))
        assert(baseline.final.items.some(x=>x.id===row.collab_id))
        for(const source of op.sources)assert(baseline.final.relations.collab_sources.some(x=>
          x.collab_id===row.collab_id&&x.original_url===source.original_url&&x.fragment_id===source.fragment_id))
      }
    }
    assert.deepEqual(baseline.rounds.map(r=>r.writes),[1,0,4])
    assert.equal(baseline.final.items.length,509)
  })

  test('首损互斥且保留材料不足的意见，HOLD 单列，每场核实记录可回查', () => {
    const pass=items.filter(c=>c.label==='PASS')
    const lost=funnel.funnel.flatMap(s=>s.firstLoss)
    assert.equal(lost.length,new Set(lost).size)
    assert.equal(lost.length,pass.filter(c=>c.outcome!=='完整覆盖').length)
    assert(pass.every(c=>lost.includes(c.n)===(c.loss!==null)))
    assert(items.filter(c=>c.label==='HOLD').every(c=>c.holdEvidence&&c.loss===null))
    for(const stage of funnel.funnel)assert.equal(stage.entered,stage.passed+stage.blocked)
    assert.equal(eventMap.events.length,Object.values(summary.events).reduce((a,b)=>a+b))
    for(const event of eventMap.events.filter(v=>v.validIds.length)){
      for(const id of event.validIds){
        const record=event.candidates.find(r=>r.id===id)
        assert(record.rolesCorrect&&record.sources.length&&record.status==='核实')
        assert(baseline.final.items.some(x=>x.id===id))
      }
    }
    assert.equal(summary.opinions['完整覆盖'],12)
    assert.equal(summary.events['已覆盖'],33)
    assert.equal(summary.newNegative,0)
  })

  test('历史审核可用相同输入重算，二读未留证的模拟新增单列', () => {
    assert.deepEqual(funnel.history.map(h=>h.ids),[[614],[],[615]])
    assert(funnel.history.every(h=>h.reviewDiagnostic.identical&&h.reviewDiagnostic.itemsIdentical))
    for(const n of [36,37]){
      const c=items[n-1]
      assert(c.replay.some(d=>d.readbackIds.length))
      assert.equal(c.loss.stage,5)
      assert(c.expectedEvents.every(i=>!eventMap.events[i-1].validIds.length))
    }
  })

  test('独立重复实验零增量，去除实验区分相同 URL 和完整身份',()=>{
    const {repeat,remove}=summary.tests
    assert(repeat.rounds.every(r=>r.repeat.writes===0&&r.repeat.operations===0&&r.repeat.sameTables))
    assert.equal(remove.removed.length,163)
    assert.deepEqual(remove.rounds.map(r=>r.writes),[24,0,4])
    assert.equal(remove.sourceMatches.filter(x=>x.formerIds.length).length,20)
    assert.deepEqual(remove.sourceMatches.flatMap(x=>x.restoredFullIdentity).sort((a,b)=>a-b),[600,601,604,606,608,610,611])
    assert.equal(baseline.removed.length,0)
  })

  test('相同品牌不同 IP 不并场；真实 MANNER 稿仅选到弱候选，未写入',()=>{
    const before=get('input/initial.json')
    const empty={...before,items:[],details:[],relations:Object.fromEntries(Object.keys(before.relations).map(k=>[k,[]]))}
    function incoming(ip,slug){
      return {url:'https://example.test/'+slug,docId:slug,version:'1',fragmentId:'s1',date:'2026-12-26',admitted:true,
        base:{brand:'样本茶社',ip_name:ip,title:'样本茶社 × '+ip},
        scene:{type:'collab',announcement:'claimed',market:'cn',theme:{text:'冬季茶会'},
          participants:[{name:'样本茶社',role:'brand'},{name:ip,role:'ip'}],events:[],conflicts:[],products:[]}}
    }
    const a=incoming('雪山邮局','snow'),b=incoming('森林车站','forest')
    for(const order of [[a,b],[b,a]]){
      const changes=planActivities(order,empty).changes.filter(c=>c.kind==='create')
      assert.equal(changes.length,2)
      assert(changes.every(c=>c.sources.length===1))
    }
    const actual=items[3]
    assert.equal(actual.wrongCandidate,15)
    assert.equal(actual.wrongCandidateDecision,'ambiguous')
    assert(before.items.some(r=>r.id===15&&/丝芙兰/.test(r.title)))
    assert(!baseline.final.relations.collab_sources.some(s=>article(s.original_url)===article(actual.url)))
  })
}
