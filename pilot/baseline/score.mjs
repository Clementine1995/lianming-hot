import fs from 'node:fs'
import assert from 'node:assert/strict'
import {article,read,result,runFile,reader,save,sha,batches} from './files.mjs'
import {stages,traces,matchesRole,confirmedSources} from './trace.mjs'
import {checkCollection} from '../collection-snapshot.mjs'
import {buildReviewPlan} from '../item-review.mjs'
import {hash} from '../store.mjs'
const get=reader()
function sealed(name){
  assert.equal(sha(fs.readFileSync(runFile(name))),read(runFile(name+'-seal')).sha256,'自动输出已变')
  return read(runFile(name))
}
const replay=sealed('baseline-results')
const answers=get('score/human-review-2026-12-26_28.json').items
const labels=read(result('scoring-events'))
const uniq=v=>[...new Set(v)]
const dist=a=>Object.fromEntries([...Map.groupBy(a,x=>x)].map(([k,v])=>[k,v.length]).sort((a,b)=>b[1]-a[1]))
const clean=s=>String(s??'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
const group=(rows,key)=>Map.groupBy(rows,key)
const facts=[],inputs=[],histTrace=[],online=[],offline=[],docs=[]
for(const [i,b] of batches.entries()){
  const h=k=>get('history/'+b+'/'+k+'.json'),input=k=>get('input/'+b+'/'+k+'.json')
  const material={raw:input('raw'),titles:input('titles'),supplement:input('supplement'),discovery:input('discovery')}
  inputs.push(material)
  docs.push(...material.raw.items,...material.supplement)
  const hist={batch:b,recognition:h('recognition'),queue:h('recognition-queue'),matches:h('matches'),admission:h('admission'),review:h('review-plan'),plan:h('change-plan'),changes:h('changes')}
  const before=h('before')
  // Historical diagnostic only. Never pass this reconstruction into the automatic replay.
  const rebuilt=buildReviewPlan({batch:b,before,raw:material.raw,recognition:hist.recognition,
    evidence:h('evidence'),input:h('input'),covers:h('covers'),admission:hist.admission,
    matches:hist.matches,changes:hist.changes,now:Date.parse(hist.review.createdAt)})
  checkCollection(before)
  const cloudPlan=h('cloud-plan-check')
  assert.equal(hist.plan.digest,cloudPlan.digest)
  let after,cloud
  if(hist.plan.operations.length){
    cloud=h('cloud-receipts')
    hist.receipts=h('change-receipts')
    hist.readback=h('change-check')
    after=h('change-after')
    checkCollection(after)
    assert(hist.readback.complete && cloud.planDigest===hist.plan.digest && hist.readback.receiptDigest===hist.receipts.digest && cloud.receiptDigest===hist.receipts.digest && hist.readback.afterDigest===after.digest && cloud.confirmed===hist.readback.confirmed)
  }else{
    after=get('history/'+batches[i+1]+'/before.json')
    assert.deepEqual(after.items,before.items)
    assert.deepEqual(after.relations,before.relations)
    assert.deepEqual(after.details,before.details)
  }
  online.push(after)
  const covers=h('covers')
  offline.push(traces(replay.rounds[i],material,covers))
  histTrace.push(traces(hist,material,covers))
  facts.push({batch:b,begin:before.counts,end:after.counts,raw:material.raw.items.length,titles:material.titles.length,supplement:material.supplement.length,
    beforeDigest:before.digest,afterDigest:after.digest,review:hist.review.summary,plan:hist.plan.operations.length,ids:hist.readback?.rows.map(x=>x.collab_id)??[],
    receipt:hist.receipts?.digest??null,readback:hist.readback?.status??'零计划；次日全表核对一致',simReview:replay.rounds[i].review.summary,
    protocolEqual:hash(replay.rounds[i].recognition.versions)===hash(hist.recognition.versions),scans:material.discovery.stats,
    modelCalls:hist.recognition.summary.calls,simWrites:replay.rounds[i].writes,simReceipt:replay.rounds[i].receipts?.digest??null,
    reviewDiagnostic:{historical:hist.review.digest,uniform:rebuilt.digest,identical:rebuilt.digest===hist.review.digest,
      itemsIdentical:hash(hist.review.items)===hash(rebuilt.items),counts:rebuilt.summary},
    changed:covers.filter(c=>c.articleChanged).map(c=>c.url),provenCovers:covers.filter(c=>c.cover).length})
}
const byDocument=group(docs,d=>article(d.url))
const sourceRows=url=>byDocument.get(article(url))??[]
const initial=get('input/initial.json')
const sourceIds=(db,url)=>uniq(db.relations.collab_sources.filter(s=>article(s.original_url)===article(url)).map(s=>s.collab_id))
const checked=(a,n)=>n===63?'REJECT':a.status
const notes=answers.map((a,i)=>({...a,n:i+1,label:checked(a,i+1)}))
assert.deepEqual(dist(notes.map(a=>a.status)),{PASS:215,REJECT:164,HOLD:37})
assert.deepEqual(dist(notes.map(a=>a.label)),{PASS:214,REJECT:165,HOLD:37})
assert(answers[62].url.includes('/29294')&&answers[62].reason.includes('不属于联动'))
const passes=notes.filter(n=>n.label==='PASS')
const doubtfulBinding=new Set([181,366])
const adverseVersion=new Set(facts.flatMap(f=>f.changed.map(article)))
const onlyDates=s=>s.every(v=>/^\d+月$/.test(v))
function writtenIds(run){
  return new Set(run.rounds.flatMap(day=>(day.readback?.rows??[]).filter(r=>r.status==='confirmed').map(r=>r.collab_id)))
}
function assess(db,newIds=new Set()){
  const rel=db.relations
  const sourceVersions=new Map(rel.sources.map(s=>[s.source_id,s.version]))
  const records=db.items.map(m=>{
    const ac=rel.collection_activities.find(t=>t.collab_id===m.id),sources=rel.collab_sources.filter(s=>s.collab_id===m.id)
    const pp=rel.collab_participants.filter(p=>p.collab_id===m.id)
    return {id:m.id,title:m.title,brand:m.brand,ip:m.ip_name,market:ac?.market,theme:ac?.theme,wave:ac?.wave,
      parties:pp.map(p=>({name:p.original_name,role:p.role})),sources:sources.map(s=>({url:s.original_url,fragment:s.fragment_id,sourceId:s.source_id,version:sourceVersions.get(s.source_id),published:s.published_on,evidenceHash:hash(s.evidence)})),
      content:[m.title,m.product,ac?.theme,ac?.wave,...sources.flatMap(s=>(s.evidence?.quotes??[]).map(q=>q[1]))].join(' ')}
  })
  return labels.events.map((e,k)=>{
    const members=e.members.map(n=>notes[n-1])
    assert(members.every(n=>n.label==='PASS'))
    const urls=new Set(members.map(m=>article(m.url)))
    const candidates=[]
    for(const r of records){
      const linked=r.sources.filter(s=>urls.has(article(s.url)))
      const names=r.parties.map(p=>clean(p.name))
      const subject=e.parties.length===names.length && e.parties.every(g=>g.some(p=>names.includes(clean(p))))
      const rolesCorrect=subject && e.parties.every((g,i)=>r.parties.some(p=>g.some(n=>clean(n)===clean(p.name)) && matchesRole(e.roles[i],p.role)))
      const titlePair=e.parties.every(g=>g.some(p=>clean([r.title,r.brand,r.ip].join(' ')).includes(clean(p))))
      if(!subject&&!linked.length&&!titlePair)continue
      const scope=e.scope.filter(s=>clean(r.content).includes(clean(s)))
      const left=members.filter(n=>linked.some(s=>article(s.url)===article(n.url))).map(n=>n.n)
      const periodOnly=onlyDates(e.scope)
      // Cross-source adjudications require independent publication details, including launch period.
      const crossProof=r.sources.flatMap(s=>{
        const check=labels.crossChecks[article(s.url)]
        if(!check||!check.members.some(n=>e.members.includes(n)))return []
        return sourceRows(s.url).some(d=>d.body?.includes(check.text))||r.title.includes(check.text)?[check.text]:[]
      })
      const crossOK=crossProof.length>0
      const ambiguous=!left.length && (e.inconclusiveCrossSource || !crossOK)
      const marketRequired=({7:'cn',35:'overseas',36:'overseas',37:'overseas',38:'overseas',181:'overseas',183:'overseas',184:'overseas',374:'overseas'})[e.members[0]]
      const wrongMarket=marketRequired&&r.market!==marketRequired
      const lostVersion=newIds.has(r.id)&&r.sources.every(s=>adverseVersion.has(article(s.url)))
      const scoped=scope.length>0 || crossOK
      const ok=rolesCorrect&&r.sources.length>0&&scoped&&!ambiguous&&!wrongMarket&&!lostVersion&&(!periodOnly||crossOK)
      const status=ok?'核实':!subject?'参与方关系不符或不全':!rolesCorrect?'参与角色待核':wrongMarket?'市场不符或缺失':lostVersion?'缺历史二次原文':!scoped||ambiguous?'企划/波次待核':'期间证据待核'
      const {content,...record}=r
      candidates.push({...record,linkedOpinions:left,matchedScope:scope,subject,rolesCorrect,status,extraEvidence:crossProof})
    }
    const valid=candidates.filter(r=>r.status==='核实')
    return {event:k+1,...e,candidates,validIds:valid.map(r=>r.id),linkedOpinions:uniq(valid.flatMap(r=>r.linkedOpinions)),status:valid.length?'已覆盖':
      candidates.some(r=>r.subject&&r.status!=='参与方关系不符或不全')||e.members.some(n=>doubtfulBinding.has(n))?'待核':'未覆盖'}
  })
}
const events=assess(replay.final,writtenIds(replay)),past=assess(online.at(-1))
function opinionOutcome(n,events,hasFull){
  const es=events.filter(e=>e.members.includes(n))
  if(!es.length)return '无法确定场次'
  if(es.every(e=>e.linkedOpinions.includes(n))&&!labels.incomplete[n])return hasFull?'完整覆盖':'已核命名场次，全文未复现'
  return es.some(e=>e.linkedOpinions.includes(n))?'部分覆盖':'未核实覆盖'
}
function negativeReason(a,initialIds){
  if(initialIds.length&&!a.reason)return '已有原链接，检验不重复新增'
  if([58,88].includes(a.n))return '人工标为已有或重复'
  if([325,359,376].includes(a.n))return '已有关联，人工指出报道或消费产出不足'
  if(!a.reason)return '人工判不收，未填写原因'
  if(/打不开|失效|质量|没有标题|标题都没|标题都没有|能正常打开|一个人发布/.test(a.reason))return '信源或报道证据不足'
  if(/未证实|未被证实|不确定|筹备中/.test(a.reason))return '尚待证实'
  if(/不算|不属于|不是联名|并不是联名|并非真正|而非真正|代言|大使|短片|开店|开业|探店|演讲|舞台|没有具体|没有真正|上新|无具体/.test(a.reason))return '合作性质、具体产品或权益不符合'
  return '保留人工不收结论，具体理由见备注'
}
const comparisons=notes.map(a=>{
  const u=article(a.url),days=offline.flatMap(m=>m.has(u)?[m.get(u)]:[]),old=histTrace.flatMap(m=>m.has(u)?[m.get(u)]:[])
  const material=sourceRows(u),hasFull=material.some(d=>d.body&&!d.unavailable)
  const initialIds=sourceIds(initial,u),finalIds=sourceIds(replay.final,u)
  const es=events.filter(e=>e.members.includes(a.n))
  const outcome=a.label==='PASS'?opinionOutcome(a.n,events,hasFull):
    a.label==='HOLD'?'存疑，未设正负真值':initialIds.length?(a.reason?'已有关联，按备注核对':'匹配已有，仅验新增重复'):'不收录'
  const best=days.reduce((acc,d)=>!acc||acc.stop[0]<d.stop[0]?d:acc,null)
  let first=best?.stop??[0,'没有可定位的处理记录']
  const matched=days.flatMap(d=>d.match),wrong=labels.annotations.wrongCandidate[a.n]
  const wrongTarget=matched.find(m=>m.admitted&&wrong===m.target)
  if(a.label==='PASS'&&outcome!=='完整覆盖'){
    if(outcome==='已核命名场次，全文未复现')first=[3,'存量命名场次已核实，缺完整原文核对整篇']
    else if(first[0]===9&&days.some(d=>d.reviews.some(r=>r.code==='match-unresolved')))first=[9,'存量匹配未决或仅重合一方']
    else if(first[0]===14)first=adverseVersion.has(u)?[5,'历史二次原文未冻结，模拟通过无法核实']:[13,'回读活动关系未通过评分']
  }
  const acquisition=material.map(d=>({source:d.sourceId,date:d.date,checkedAt:d.checkedAt,bodyLength:d.body?.length??0,poster:!!d.notice,reason:d.failure,
    title:d.title,digest:d.body?sha(d.body):undefined,links:d.links}))
  return {n:a.n,url:a.url,title:a.title,source:a.source,days:a.days,original:a.status,label:a.label,note:a.reason,reportCategory:a.autoVerdict,reportReason:a.autoWhy,
    expectedEvents:es.map(e=>e.event),initialIds,finalIds,legacyDeficit:!!initialIds.length&&a.label==='PASS'&&es.some(e=>!e.linkedOpinions.includes(a.n)),
    history:old,replay:days,acquisition,outcome,historicalOutcome:a.label==='PASS'?opinionOutcome(a.n,past,hasFull):undefined,
    loss:a.label==='PASS'&&outcome!=='完整覆盖'?{stage:first[0],reason:first[1]}:null,
    otherSourceCovered:es.filter(e=>e.validIds.length&&!e.linkedOpinions.includes(a.n)).map(e=>({event:e.event,ids:e.validIds})),
    missing:uniq([...material.filter(d=>d.unavailable).map(d=>d.failure),...days.flatMap(d=>d.gaps.map(g=>g.stage)),...(adverseVersion.has(u)?['缺二读网页以重算历史换稿/日期冲突']:[]),...(labels.incomplete[a.n]?[labels.incomplete[a.n]]:[])]),
    wrongCandidate:wrongTarget?.target,wrongCandidateDecision:wrongTarget?.decision,weakCandidate:labels.annotations.weakCandidate[a.n],noteOnMapping:labels.annotations.notes[a.n],
    negativeReason:a.label==='REJECT'?negativeReason(a,initialIds):undefined,
    holdEvidence:a.label==='HOLD'?{body:hasFull,verdict:uniq(days.flatMap(d=>d.reviews.map(r=>r.status))),open:uniq(days.flatMap(d=>d.reasons)).slice(0,5),humanQuestion:a.reason??'无备注，保留待核'}:undefined}
})
const pos=comparisons.filter(c=>c.label==='PASS'),unlinked=pos.filter(c=>!c.initialIds.length),histReviewed=unlinked.filter(c=>c.history.some(d=>d.reviews.length))
const disabled=unlinked.filter(c=>c.reportReason.includes('标题来源未启用')),histNoPlan=unlinked.filter(c=>c.reportReason.includes('未形成可执行变更'))
const uniqueDocs=uniq(inputs.flatMap(i=>i.raw.items.map(d=>article(d.url))))
const social=uniqueDocs.filter(u=>u?.startsWith('https://socialbeta.com/'))
const socialLinks=platform=>social.filter(u=>sourceRows(u).some(d=>d.links?.some(l=>platform.test(l))))
const negative=comparisons.filter(c=>c.label==='REJECT')
const created=confirmedSources(replay.rounds,['create','split'])
const appended=confirmedSources(replay.rounds,['append'])
const writtenNegative=negative.filter(c=>created.has(article(c.url)))
const appendedNegative=negative.filter(c=>appended.has(article(c.url))).map(c=>c.n)
const lossDist=dist(pos.filter(c=>c.loss).map(c=>stages[c.loss.stage][0]))
const allDays=offline.flatMap(m=>[...m.values()])
const cMap=new Map(comparisons.map(c=>[article(c.url),c]))
const funnel=stages.map(([stage,code],i)=>{
  const entering=allDays.filter(d=>d.metrics[i]),blocked=entering.filter(d=>!d.metrics[i].pass)
  const positive=uniq(blocked.map(d=>cMap.get(d.url)).filter(c=>c?.label==='PASS'))
  const rescued=positive.filter(c=>c.replay.some(d=>d.metrics[i]?.pass))
  return {stage,code,entered:entering.length,passed:entering.length-blocked.length,blocked:blocked.length,
    blockedPass:positive.length,blockedPassNos:positive.map(c=>c.n),passedOnAnotherDay:rescued.map(c=>c.n),
    alternateEventCoverage:positive.filter(c=>c.otherSourceCovered.length).map(c=>c.n),
    firstLoss:pos.filter(c=>c.loss?.stage===i).map(c=>c.n),reasons:dist(blocked.map(d=>d.metrics[i].reason)),
    examples:positive.slice(0,3).map(c=>({n:c.n,url:c.url,title:c.title})),allExample:blocked[0]?.url}
})
const tests={}
for(const name of ['repeat','remove']){
  const t=sealed('test-'+name)
  tests[name]={removed:t.removed,rounds:t.rounds.map(r=>({batch:r.batch,writes:r.writes,repeat:r.repeat,counts:r.afterCounts}))}
  if(name==='remove'){
    const byRemoved=new Map(t.removed.map(id=>[id,initial.relations.collab_sources.filter(s=>s.collab_id===id).map(s=>article(s.original_url))]))
    const signature=(s,id)=>{
      const a=s.relations.collection_activities.find(x=>x.collab_id===id)
      return {title:s.items.find(m=>m.id===id).title,theme:a.theme,wave:a.wave,market:a.market,
        parties:s.relations.collab_participants.filter(p=>p.collab_id===id).map(p=>[p.original_name,p.role]).sort(),
        sources:s.relations.collab_sources.filter(p=>p.collab_id===id).map(p=>[p.original_url,p.fragment_id]).sort()}
    }
    tests.remove.sourceMatches=t.rounds.flatMap(r=>(r.readback?.rows??[]).map(x=>{
      const formerIds=[...byRemoved].filter(([,urls])=>urls.includes(article(x.url))).map(([id])=>id)
      const actual=signature(t.final,x.collab_id)
      return {newId:x.collab_id,url:x.url,formerIds,restoredFullIdentity:formerIds.filter(id=>actual.parties.length&&hash(actual)===hash(signature(initial,id)))}
    }))
    const held=new Set(t.removed)
    const rebuilt=writtenIds(t),rr=assess(t.final,rebuilt)
    tests.remove.recovered=rr.filter(e=>e.validIds.some(id=>rebuilt.has(id))&&events[e.event-1].validIds.some(id=>held.has(id))).map(e=>({event:e.event,old:events[e.event-1].validIds,readback:e.validIds}))
  }
}
const multi=pos.filter(c=>c.expectedEvents.length>1)
const beforeIds=new Set(initial.items.map(r=>r.id))
const verifiedStock=events.filter(e=>e.validIds.some(id=>beforeIds.has(id)))
const removedIds=new Set(tests.remove.removed)
tests.remove.scoredEventsRemoved=verifiedStock.filter(e=>e.validIds.some(id=>removedIds.has(id))).map(e=>e.event)
const written=replay.rounds.flatMap(r=>r.plan.operations.map(op=>{
  const id=r.readback?.rows.find(x=>x.operation_id===op.operation_id)?.collab_id
  assert(id)
  const names=replay.final.relations.collab_participants.filter(p=>p.collab_id===id).map(p=>clean(p.original_name))
  const other=replay.final.items.filter(m=>m.id<id).filter(m=>{
    const text=clean([m.brand,m.ip_name,m.title,...replay.final.relations.collab_participants.filter(p=>p.collab_id===m.id).map(p=>p.original_name)].join(' '))
    return names.length>0&&names.every(p=>text.includes(p))
  })
  return {id,kind:op.kind,fragments:op.sources.map(s=>[s.original_url,s.fragment_id]),priorCandidates:other.map(m=>m.id)}
}))
const labelsHash=sha(fs.readFileSync(result('scoring-events')))
const summary={resultDigest:read(runFile('baseline-results-seal')).sha256,labelsHash,original:dist(notes.map(n=>n.status)),corrected:dist(notes.map(n=>n.label)),raw:uniqueDocs.length,
  observed:{passLinked:214-unlinked.length,unlinked:unlinked.length,neverReviewed:unlinked.length-histReviewed.length,reviewed:histReviewed.length,
    reviewedStatuses:dist(histReviewed.map(c=>uniq(c.history.flatMap(d=>d.reviews.map(r=>r.status))).sort().join('+'))),disabled:disabled.length,
    disabledWithBody:disabled.filter(c=>c.acquisition.some(d=>d.bodyLength)).length,disabledNos:disabled.map(c=>c.n),noPlan:histNoPlan.length,noPlanNos:histNoPlan.map(c=>c.n),
    checkDisabledFromOutputs:disabled.filter(c=>c.history.some(d=>[...d.excluded,...d.reasons].includes('标题来源未启用'))).length,
    checkNoPlanFromOutputs:histNoPlan.filter(c=>c.history.some(d=>d.reviews.some(r=>r.code==='match-unresolved'))).length,
    unlinkedBody:unlinked.filter(c=>c.acquisition.some(d=>d.bodyLength)).length,unlinkedPoster:unlinked.filter(c=>!c.acquisition.some(d=>d.bodyLength)&&c.acquisition.some(d=>d.poster)).length},
  opinions:dist(pos.map(c=>c.outcome)),historyOpinions:dist(pos.map(c=>c.historicalOutcome)),
  events:dist(events.map(e=>e.status)),identified:events.length,openEventBoundaries:labels.incomplete,historyEvents:dist(past.map(e=>e.status)),
  verifiedStock:{events:verifiedStock.map(e=>e.event),withOpinionSource:verifiedStock.filter(e=>e.linkedOpinions.length).map(e=>e.event),
    withIndependentSourceOnly:verifiedStock.filter(e=>!e.linkedOpinions.length).map(e=>e.event)},
  wrongCandidates:pos.filter(c=>c.wrongCandidate).map(c=>c.n),wrongCandidateEvents:uniq(pos.filter(c=>c.wrongCandidate).flatMap(c=>c.expectedEvents)),
  split:{multiple:multi.map(c=>c.n),incomplete:multi.filter(c=>c.outcome!=='完整覆盖').map(c=>c.n),
    missingSourceSegments:multi.filter(c=>c.expectedEvents.some(id=>!events[id-1].candidates.some(r=>r.linkedOpinions.includes(c.n)&&r.subject&&r.matchedScope.length))).map(c=>c.n)},
  negative:{total:negative.length,startLinked:negative.filter(c=>c.initialIds.length).length,repeatOnly:negative.filter(c=>c.initialIds.length&&!c.note).length,
    newlyWritten:writtenNegative.map(c=>c.n),...(appendedNegative.length?{appended:appendedNegative}:{}),
    rate:writtenNegative.length/negative.length,reasons:dist(negative.map(c=>c.negativeReason))},
  lossDist,missingProof:pos.filter(c=>c.replay.some(d=>d.gaps.length)).map(c=>c.n),
  missingBodies:pos.filter(c=>!c.acquisition.some(d=>d.bodyLength)).map(c=>c.n),versionGaps:pos.filter(c=>adverseVersion.has(article(c.url))).map(c=>c.n),
  links:{social:social.length,weibo:socialLinks(/weibo\.com/).length,weixin:socialLinks(/mp\.weixin\.qq\.com/).length},
  simulation:{operations:written,inserted:written.filter(r=>r.kind==='create'||r.kind==='split').length,
    appended:written.filter(r=>r.kind==='append').length,duplicateCandidates:written.filter(r=>r.priorCandidates.length).map(r=>r.id),
    multiSourceWrites:written.filter(r=>r.fragments.length>1).map(r=>r.id),noOperation:replay.rounds.map(r=>r.plan.skipped.length),
    heldReviews:replay.rounds.map(r=>r.review.summary.hold),rejectedReviews:replay.rounds.map(r=>r.review.summary.reject),
    holdWrites:comparisons.filter(c=>c.label==='HOLD'&&c.replay.some(d=>d.receiptIds.length)).map(c=>c.n)},
  newIds:written.map(r=>r.id),newNegative:writtenNegative.length,tests}
save(runFile('baseline-comparison'),{summary,items:comparisons})
save(runFile('baseline-events'),{labelsHash,unresolved:labels.incomplete,events,history:past.map(e=>({event:e.event,status:e.status,validIds:e.validIds}))})
save(runFile('baseline-funnel'),{unit:'批次×规范文章网址，单阶段同日多入口取任一路通过；各阶段适用对象独立。匹配到存量不要求再写。blockedPass 按意见跨日去重，firstLoss 每篇只归一次。',funnel,lossDist,history:facts,allTraces:allDays})
console.log(JSON.stringify({...summary,tests:undefined,observed:{...summary.observed,disabledNos:undefined,noPlanNos:undefined}},null,1))
