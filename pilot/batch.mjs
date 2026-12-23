// 只接收本轮已读的公开正文。没有抓取入口、云凭证或写库操作。
import { existsSync, readFileSync } from 'node:fs'
import { allowed, select } from './intake.mjs'
import { callLimit, complete, loadLedger, totals } from './ledger.mjs'
import { buildReview, hasExcerpt, prepareArticles } from './review.mjs'
import { baseline, hash, index, save, shanghai } from './store.mjs'

export function checkId(batch,today) {
  if (typeof batch!=='string' || !/^\d{4}-\d\d-\d\d-[a-zA-Z0-9_-]{1,40}$/.test(batch) ||
      batch.slice(0,10)!==today) throw Error('批次号须为上海当天 YYYY-MM-DD-标识')
}

export async function processBatch(input,{batch,now=Date.now(),base,ledger,excerpts={},
  live=false,maxCalls=100,model={},decisions}={}) {
  const today=shanghai(now)
  checkId(batch,today)
  if (input?.batch!==batch || !Array.isArray(input.items)) throw Error('请核对批次号及 items 数组')
  // 日采按同一快照汇总多批正文，重复与冲突在整批判断。旧入口的散稿仍限制 100 篇。
  if (input.items.length>100 && (!Array.isArray(input.targets) || !base?.snapshotHash ||
      input.baseline!==base.snapshotHash)) throw Error('超过 100 篇须有同批快照和日采目标')
  callLimit({},maxCalls)
  const inputHash=hash(input)
  if (decisions && (live || decisions.batch!==batch || decisions.inputHash!==inputHash))
    throw Error('核验只允许离线读取同批相同正文，请核对批次及摘要')
  loadLedger(live,ledger)
  const {docs,skipped,results}=select(input,today,now)
  const {jobs,resolve}=prepareArticles(docs,base)
  const queue=jobs.filter(j=>j.id && (ledger[j.id] || !hasExcerpt(j,excerpts[j.articleId])))
  const budget=await complete(queue,live,ledger,{...model,maxCalls,day:today})
  const rows=resolve(ledger,excerpts)
  for (const row of rows) {
    if (row.kind==='已有网址') row.reference=base.knownReference(row.url)
  }
  // 已有网址只交对照，不给模型结果开辟独立的新增或覆盖路径。
  const review=buildReview(rows,decisions,now,allowed)
  const methods=new Map(rows.map(r=>[r.url,r.method]))
  for (const item of review.items) item.method=methods.get(item.url)
  for (const result of results) {
    if (result.reason) continue
    const row=rows.find(r=>r.url===result.url)
    result.status=row?.status
    result.reviewed=!!row && !row.needsExcerpt && (row.recognition?!!row.recognition.results:!!ledger[row.requestId]?.usage) ||
      row?.method==='外部摘录与原文核对'
  }
  const selected=results.filter(x=>!x.reason).length
  const coverage={targets:results.length,selected,rate:results.length?selected/results.length:null,
    reviewed:results.filter(x=>x.reviewed).length,unrelated:input.unrelated??0,results}
  return {batch,inputHash,live,received:input.items.length,skipped,coverage,budget,totals:totals(ledger,now,model.config),...review}
}

// 重放按正文请求指纹去重，同日新批次仍可在预算内补缺。
export async function dailyBatch(input,options,storage={save}) {
  const persist=()=>storage.save('ledger.json',options.ledger)
  const result=await processBatch(input,{...options,model:{...options.model,persist}})
  return {...result,replay:!!options.live && !result.budget.calls && result.budget.cached>0}
}

export function historyIndex(snapshot) {
  // 正式选稿和离线复核始终使用同批原始快照，避免旧基线把刚入库的主文判作新增。
  if (snapshot!==undefined) {
    if (!Array.isArray(snapshot?.items) || (!snapshot.items.length && snapshot.local!==true)) throw Error('同批主表基线缺失')
    return {...index(snapshot.items),snapshotHash:hash(snapshot)}
  }
  const base=baseline()
  if (!base.count) throw Error('缺少本机历史基线，不能按空库运行')
  // 仅作已有记录提示，绝不凭旧快照断定可新增。正式查重仍由原任务读当日云库。
  const file=new URL('../data/cloud-snapshot.json',import.meta.url)
  if (existsSync(file)) {
    for (const row of JSON.parse(readFileSync(file,'utf8')).items) base.add(row)
  }
  return base
}
