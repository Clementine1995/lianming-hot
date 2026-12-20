// 采集后的共同路径。输入、判断和验收均与调度器和存储地址无关。
import { assemble } from './discover.mjs'
import { prepareCovers } from './covers.mjs'
import { planAdmissions } from './admission.mjs'
import { makeInput,select } from './intake.mjs'
import { calendarReview,checkedSnapshot,verifyDelivery } from './delivery.mjs'
import { checkId,historyIndex,processBatch } from './batch.mjs'
import { reconcileRun } from './reconcile.mjs'
import { plan } from './analyze.mjs'
import { shanghai } from './store.mjs'

export function qualify(pool,before,now,decisions) {
  const admission=planAdmissions(before,pool,now)
  if (decisions?.items?.some(d=>['跳过','撤回'].includes(d.action) && admission.items.some(x=>x.base.url===d.url)))
    throw Error('已计划新增被暂停或撤回，请废弃旧计划并另开批次')
  const input=makeInput(pool,before,now)
  const prior=new Map(before.items.map(row=>[row.id,row]))
  const documents=new Map(pool.items.map(x=>[x.url,x]))
  for (const t of input.targets) {
    const normalize=s=>s?.replace(/\/$/,'')
    const same=x=>normalize(x.url)===normalize(t.url)
    if (t.stage==='new' && !admission.items.some(e=>same(e.base)))
      t.blocked=admission.skipped.find(same)?.reason || '未通过本批新增审核'
    if (t.stage==='gap') {
      const row=prior.get(t.id)
      const doc=documents.get(row?.url)??pool.items.find(same)
      if (!t.blocked && doc?.title && !doc.unavailable && row?.title!==doc.title)
        t.blocked='与主表标题不符，待核是否同篇'
      const detail=before.details.find(x=>x.collab_id===t.id)
      if (detail && !detail.import_batch) t.blocked='人工维护，保留原值'
    }
  }
  const calendar=calendarReview(pool,before,now,{decisions})
  return {admission,input,calendar}
}

export async function prepareRun({raw,before,checks,now=Date.now(),native=false,covers={offline:true},
  ledger={},excerpts={},decisions}) {
  checkId(raw.batch,shanghai(now))
  checkedSnapshot(before,now)
  const assembled=assemble(raw,before,checks,now,{native})
  const {pool,results}=await prepareCovers(assembled.pool,before,now,covers)
  const {admission,input,calendar}=qualify(pool,before,now,decisions)
  const review=await processBatch(input,{batch:raw.batch,now,base:historyIndex(before),ledger,excerpts,decisions})
  return {pool,admission,input,calendar,review,covers:results,queue:assembled.queue}
}

export function makeEvidence({input,review,calendar},ledger,now) {
  const pending=[]
  for (const doc of select(input,shanghai(now),now).docs) {
    const {id:requestId,lines}=plan(doc)
    if (requestId && !ledger[requestId])
      pending.push({url:doc.url,id:doc.id,requestId,sentences:lines.map((s,i)=>[i+1,s])})
  }
  const {batch,inputHash,items,paused}=review
  return {batch,inputHash,items,paused,pending,calendar}
}

// 这些函数只返回新对象。实际保存由本地适配器在持锁并复查当前版本后完成。
export function applyLocalBase(before,admission,now=Date.now()) {
  const readAt=new Date(now).toISOString()
  const last=before.items.at(-1)?.id??0
  const rows=admission.items.map(({base},i)=>({...base,id:last+i+1,created_at:readAt,
    region_scope:null,cities:null,channels:null,last_verified_at:null}))
  const receipts=rows.map(({id,url})=>({id,url}))
  const after={...before,readAt,items:before.items.concat(rows)}
  reconcileRun({before,admission,after,receipts,now})
  return {after,receipts}
}

export function applyLocalDetails(snapshot,delivery,now=Date.now()) {
  verifyDelivery(delivery,snapshot,'preflight',now)
  const readAt=new Date(now).toISOString()
  const details=new Map(snapshot.details.map(d=>[d.collab_id,d]))
  for (const e of delivery.items) details.set(e.id,{...e.next,revision:(e.old?.revision??0)+1,
    import_batch:e.tag,updated_at:readAt})
  const after={...snapshot,readAt,details:[...details.values()].sort((a,b)=>a.collab_id-b.collab_id)}
  verifyDelivery(delivery,after,'apply',now)
  return after
}
