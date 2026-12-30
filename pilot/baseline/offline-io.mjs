// Imported only by the dedicated replay process. Keep production decision functions intact.
import assert from 'node:assert/strict'
import {makeRequest,bindResult as bind} from '../recognition-protocol.mjs'
import {complete as settle,totals} from '../ledger.mjs'
import {articleKey} from '../discover.mjs'
import {hash} from '../store.mjs'
export * from '../discover.mjs'
export * from '../recognition-protocol.mjs'
export * from '../ledger.mjs'
export const io={}
export function articleReader(){
  return async row=>{
    const doc=io.supplements.get(articleKey(row.url))
    if(doc && doc.sourceId===row.sourceId) return structuredClone(doc)
    io.gaps.push({stage:'article',url:row.url,source:row.sourceId})
    return {...row,unavailable:true,failure:'离线缺本批补读原稿',checkedAt:io.cutoff}
  }
}
export function bindResult(receipt,part){
  const {batch,stage,documents}=receipt.recognition
  const keyInputs=io.titleInputs
  const parts=documents.map(d=>({...d,input:d.key===part.key?part.input:keyInputs[d.key],recheck:part.recheck}))
  const id=io.ids.get(receipt)??io.idByKey.get(part.key)
  const reason=!receipt.usage||!receipt.settledAt?'未结算':
    Date.parse(receipt.settledAt)>Date.parse(io.cutoff)?'超出本日截止时刻':
    parts.some(p=>!p.input)?'缺同组输入':
    makeRequest(batch,stage,parts).id!==id?'完整请求摘要不符':
    receipt.responseHash && hash(receipt.object??null)!==receipt.responseHash?'响应摘要不符':null
  if(reason){
    io.gaps.push({stage:'request-proof',url:part.item.url,key:part.key,id,
      ...(process.argv.includes('--candidate')?{reason,phase:stage}:{})})
    return {reason:'离线缺可验证的完整原请求'}
  }
  io.verified.add(id)
  return bind(receipt,part)
}
export async function complete(jobs,live,ledger,options){
  complete.missing=new Set()
  const due=jobs.filter(j=>!ledger[j.id]),proof=new Map()
  for(const job of due){
    const row=io.settlements[job.id]
    if(row?.usage && row.settledAt<=io.cutoff && hash(row.recognition)===hash(job.recognition)){
      proof.set(job.payload,row)
    }else {
      for(const doc of job.recognition.documents)complete.missing.add(doc.key)
      io.gaps.push({stage:'new-request',id:job.id,documents:job.recognition.documents,
        ...(process.argv.includes('--candidate')?{phase:job.recognition.stage,
          reason:!row?'当日无相同请求':!row.usage?'无结算用量':row.settledAt>io.cutoff?'超出本日截止时刻':'识别请求元数据不符'}:{})})
    }
  }
  // Original reserve, cost, cap, pending and call-limit checks, in memory only.
  const available=totals(ledger,options.clock(),options.config).daily.remaining
  const budget=await settle(due.filter(j=>proof.has(j.payload)),live,ledger,{...options,
    key:()=>'offline',send:async (_,payload)=>{
      if(!payload)return Math.max(1,available)
      const row=proof.get(payload)
      assert(row)
      return {usage:row.usage,rows:row.object?[row.object]:[]}
    }})
  for(const j of due)if(ledger[j.id]){
    ledger[j.id]=structuredClone(io.settlements[j.id])
    io.ids.set(ledger[j.id],j.id)
    for(const d of j.recognition.documents)io.idByKey.set(d.key,j.id)
    io.opened.add(j.id)
  }
  options.persist()
  return budget
}
