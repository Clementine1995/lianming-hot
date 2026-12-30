import {article} from './files.mjs'
import {ROLES} from '../collection-schema.mjs'
// An explicit null in the scoring map means no reference role was supplied.
export function matchesRole(expected,actual){
  return ROLES.includes(actual)&&actual!=='unknown'&&(expected===null||expected===actual)
}

export function confirmedSources(rounds,kinds){
  const urls=new Set()
  for(const r of rounds){
    const confirmed=new Set((r.readback?.rows??[]).filter(row=>row.status==='confirmed').map(row=>row.operation_id))
    for(const op of r.plan.operations){
      if(!kinds.includes(op.kind)||!confirmed.has(op.operation_id))continue
      for(const s of op.sources?.length?op.sources:[op.source])urls.add(article(s.original_url))
    }
  }
  return urls
}
export const stages=[
  ['发现与采集','pilot/discover.mjs:262'],['标题过滤与报道窗口','pilot/recognition.mjs:225'],
  ['标题来源启用','pilot/recognition.mjs:247'],['正文获取及解析','pilot/discover.mjs:191'],
  ['正文来源启用','pilot/recognition.mjs:446'],['原文版本及主链接','pilot/recognition.mjs:51；pilot/covers.mjs'],
  ['模型识别','pilot/recognition.mjs:283'],['主体及合作内容','pilot/recognition-protocol.mjs，bindResult；pilot/admission.mjs，participantIssue'],
  ['准入','pilot/pipeline.mjs，qualify；pilot/admission.mjs'],['存量匹配与去重','pilot/match-activity.mjs，decide / planActivities'],
  ['逐项审核','pilot/item-review.mjs，buildReviewPlan'],['变更计划','pilot/activity-plan.mjs，freezeChangePlan'],
  ['模拟写入','pilot/activity-write.mjs，executeProtectedWrite'],['独立回读','pilot/activity-write.mjs，independentReadback']
]
const usable=s=>['recognized','cached'].includes(s?.status)
const distinct=a=>[...new Set(a.filter(x=>x!=null))]
function byUrl(list,key){
  const index=new Map()
  for(const x of list){
    const u=article(key(x))
    if(!u)continue
    if(!index.has(u))index.set(u,[])
    index.get(u).push(x)
  }
  return index
}
export function traces(round,{titles,raw,supplement,discovery},historicalCovers=[]){
  // A grouped request carries document IDs, not URLs. Resolve them only
  // against the same round, so gaps cannot disappear from per-article traces.
  const urls=new Map(round.recognition.items.map(i=>[i.docId,i.url]))
  const gaps=(round.gaps??[]).flatMap(g=>g.stage==='new-request'
    ?g.documents.map(({docId,key})=>({stage:g.stage,id:g.id,docId,key,url:urls.get(docId),
      ...(g.phase?{phase:g.phase,reason:g.reason}:{})}))
    :[g])
  const index={
    titles:byUrl(titles,t=>t.url),raw:byUrl(raw.items,d=>d.url),issues:byUrl(raw.issues??[],d=>d.url),supplement:byUrl(supplement,d=>d.url),
    excluded:byUrl(round.recognition.excluded,x=>x.url),items:byUrl(round.recognition.items,x=>x.url),
    skipped:byUrl(round.admission.skipped,x=>x.url),admit:byUrl(round.admission.items,x=>x.report?.url??x.base.url),
    matches:byUrl(round.matches,x=>x.doc.url),queue:byUrl(round.queue,x=>x.url),pending:byUrl(discovery.pending??[],x=>x.url),
    reviews:byUrl(round.review.items.flatMap(r=>distinct([r.url,...(r.sources??[]).map(s=>s.url)]).map(url=>({...r,url}))),r=>r.url),
    plans:byUrl(round.plan.operations.flatMap(op=>(op.sources?.length?op.sources:[op.source]).map(s=>({url:s.original_url,op}))),x=>x.url),
    covers:byUrl(historicalCovers,x=>x.url),gaps:byUrl(gaps,x=>x.url)
  }
  const entries=[...new Set(Object.values(index).flatMap(m=>[...m.keys()]))]
  return new Map(entries.map(url=>{
    const t=Object.fromEntries(Object.entries(index).map(([k,v])=>[k,v.get(url)??[]]))
    const {items,excluded,reviews,matches}=t
    const docs=[...t.raw,...t.supplement],withBody=docs.some(d=>d.body&&!d.unavailable),poster=docs.some(d=>d.notice&&!d.unavailable)
    const attempts=items.map(r=>r.body??{}), enabled=items.filter(i=>!i.archived)
    const readIssues=distinct([...docs,...t.issues].filter(d=>d.unavailable).map(d=>d.failure))
    const model=items.some(i=>usable(i.body)),scenes=items.flatMap(i=>i.body?.results??[])
    const collab=scenes.filter(s=>s.type==='collab'&&s.participants?.length>=2)
    const verdicts=reviews.map(r=>({status:r.status,scope:r.scope,code:r.code,reason:r.reason,fragment:r.fragmentId,target:r.target}))
    const planned=t.plans.map(p=>p.op.operation_id)
    const receipts=(round.receipts?.receipts??[]).filter(r=>planned.includes(r.operation_id))
    const readback=(round.readback?.rows??[]).filter(r=>receipts.some(p=>p.operation_id===r.operation_id&&p.collab_id===r.collab_id)&&r.status==='confirmed')
    const admitted=t.admit.length>0,scoped=t.titles.some(x=>x.title&&!x.reason)||items.length>0
    const changed=t.covers.some(c=>c.articleChanged),versionIssue=attempts.some(x=>/版本|主链接/.test(x.reason??''))
    const metrics={}
    function measure(i,enter,pass,reason){
      if(enter)metrics[i]={pass:!!pass,...(!pass?{reason:reason||'材料未记录具体原因'}:{})}
    }
    const missing=t.gaps.length>0
    const skippedReasons=distinct(t.skipped.map(s=>s.reason))
    const qReasons=distinct(t.queue.map(s=>s.reason))
    const reasons=distinct([...attempts.map(s=>s.reason),...excluded.map(s=>s.reason),...readIssues,...skippedReasons,...qReasons])
    const allReasons=reasons.join('；')
    measure(0,true,t.titles.length||docs.length||items.length,'仅留下候排/来源失败记录')
    measure(1,t.titles.length||items.length,scoped&&(!items.length||items.some(x=>!x.archived)),'标题不可用或超过报道窗口')
    measure(2,scoped||withBody,items.length,excluded[0]?.reason??'无可识别标题入口')
    measure(3,docs.length||t.issues.length||items.some(i=>i.origin),withBody,poster?'纯图公告':readIssues[0]??'没有完整正文')
    measure(4,attempts.some(x=>x.disabled||x.key),attempts.some(x=>x.key),attempts.find(x=>x.disabled)?.reason)
    const wrongLink=readIssues.includes('主链接不符')
    measure(5,wrongLink||versionIssue||attempts.some(x=>x.key),attempts.some(x=>x.key),
      wrongLink?'主链接不符':attempts.find(x=>/版本|主链接/.test(x.reason??''))?.reason)
    measure(6,items.some(i=>i.body?.key||i.title?.key&&!usable(i.title)),model,missing?'完整历史请求无法验证':attempts.find(x=>x.reason)?.reason)
    measure(7,model,collab.length,scenes.map(s=>s.type+'/'+s.announcement).join('、')||allReasons)
    measure(8,admitted||t.skipped.length,admitted,skippedReasons.join('；'))
    measure(9,matches.some(m=>m.admitted)||admitted,matches.some(m=>m.admitted&&['new','distinct','same','unchanged'].includes(m.decision)),distinct(matches.map(m=>m.decision+' '+(m.needsReview??[]).join('、'))).join('；'))
    measure(10,reviews.length,reviews.some(r=>r.status==='PASS'),distinct(reviews.map(r=>r.reason)).join('；'))
    measure(11,reviews.some(r=>r.status==='PASS')||planned.length,planned.length,'审核通过后无可执行计划')
    measure(12,planned.length,receipts.length,'无写入回执')
    measure(13,receipts.length,readback.length,'无独立回读')
    // Furthest viable route wins across alternative entries/days. Decide the cause inside that route.
    let stop
    if(readback.length)stop=[14,'实际回读']
    else if(planned.length)stop=[receipts.length?13:12,'计划未独立回读']
    else if(reviews.some(r=>r.status==='PASS'))stop=[11,'审核通过后仍无变更']
    else if(reviews.length){
      const noop=reviews.find(r=>r.code==='no-change'||/未形成可执行变更/.test(r.reason))
      stop=noop?[9,noop.reason]:[10,reviews[0].reason]
    }else if(admitted)stop=[9,'准入通过后无可执行变更']
    else if(model&&collab.length)stop=[8,skippedReasons[0]??qReasons[0]??'已识别合作，未获准入']
    else if(model)stop=[7,scenes.map(s=>s.type+'/'+s.announcement).join('、')||'未提取具名合作']
    else if(missing)stop=[6,'离线缺可验证的完整原请求']
    else if(attempts.some(x=>x.disabled))stop=[4,'正文来源未启用']
    else if(versionIssue||readIssues.includes('主链接不符'))stop=[5,'版本、日期或主链接不符']
    else if(attempts.some(x=>x.key))stop=[6,attempts.find(x=>x.key)?.reason??'模型未完成']
    else if(attempts.some(x=>/明确无关/.test(x.reason)))stop=[1,'标题判无关且无相反线索']
    else if(enabled.length && !withBody)stop=[3,poster?'只有图文公告':readIssues[0]??'未取得可用正文']
    else if(excluded.length&&!items.length)stop=[2,excluded[0].reason]
    else if(!items.length && /标题来源未启用/.test(allReasons))stop=[2,'标题来源未启用']
    else if(!items.length && !withBody && docs.length)stop=[3,readIssues[0]??'图文公告']
    else if(!items.length && withBody)stop=[2,'有正文，无可识别标题入口']
    else stop=[1,reasons[0]??'标题未进入识别']
    return [url,{day:round.batch.slice(0,10),url,raw:t.raw.length,listed:t.titles.length,withBody,poster,readIssues,excluded:distinct(excluded.map(e=>e.reason)),title:distinct(items.map(i=>i.title?.status)),body:distinct(attempts.map(i=>i.status)),
      reasons,gaps:t.gaps,changed,admitted,skippedReasons,match:matches.map(m=>({decision:m.decision,target:m.target,fragment:m.doc.fragmentId,reason:m.needsReview,admitted:m.admitted})),
      reviews:verdicts,planned,receiptIds:receipts.map(x=>x.collab_id),readbackIds:readback.map(x=>x.collab_id),metrics,stop}]
  }))
}
