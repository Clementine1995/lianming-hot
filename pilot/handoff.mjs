// 只做离线交接，不持有云端凭证，也不执行生成的语句。
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual, parseArgs } from 'node:util'
import { hash, locked, read, save, shanghai } from './store.mjs'
import { currentWindow, saveReview } from './review.mjs'
import { planInserts } from './insert.mjs'
import { batchSQL } from '../src/migrate-details.js'

export function createPlan(snapshot,ready,now=Date.now()) {
  if (!(Date.parse(snapshot?.readAt)<=now) || shanghai(snapshot.readAt)!==shanghai(now))
    throw Error('请使用当天受信端完整快照，旧快照不能生成新增批次')
  const {statements,skipped}=planInserts(snapshot,ready)
  const items=statements.map(({url,sql})=>{
    const entry=ready.find(x=>x.base.url===url)
    return {url,sql,approval:hash(entry)}
  })
  return {readAt:snapshot.readAt,baseline:hash(snapshot.items),items,skipped}
}

// 只交出本批确实新建的 ID 所对应的同源摘录。旧记录和已有扩展留给原有审核流程。
export function reconcile(before,after,ready,receipts,now=Date.now()) {
  const plan=createPlan(before,ready,now)
  if (receipts.batch!==hash(plan) || !Array.isArray(receipts.items) || !receipts.items.length ||
      receipts.items.length>plan.items.length) throw Error('回执与当前批次或审核版本不符')
  planInserts(after,[])
  if (!(Date.parse(after.readAt)>Date.parse(before.readAt) && Date.parse(after.readAt)<=now) ||
      after.items.length!==before.items.length+receipts.items.length ||
      before.items.some((x,i)=>!isDeepStrictEqual(x,after.items[i]))) throw Error('回读不完整或历史主表有变化')
  const items=[]
  for (const [i,{url,id}] of receipts.items.entries()) {
    const actual=after.items[i+before.items.length]
    const entry=ready.find(x=>x.base.url===url)
    if (url!==plan.items[i].url || id!==actual.id || !entry ||
        Object.entries(entry.base).some(([k,v])=>(v || null)!==actual[k])) throw Error('回执顺序、ID 或基础字段不符')
    if (!entry.guide.length || after.detailsAvailable!==true || !Array.isArray(after.details) ||
        after.details.some(d=>d.collab_id===id)) continue
    const next={collab_id:id,guide:entry.guide,images:[],image_source:null,events:[],checked_at:null,state:'published'}
    // A6 的主行不变保护与条件回退。只为本次新 ID 规划，已有扩展（包括不可见行）永不覆盖。
    const {apply,rollback,tag}=batchSQL([{base:actual,old:null,next}])
    items.push({id,url,date:entry.base.pub_date,guide:entry.guide,version:entry.proof.version,apply,rollback,tag})
  }
  return {batch:receipts.batch,added:receipts.items.length,remaining:plan.items.length-receipts.items.length,
    detailsAvailable:after.detailsAvailable===true,items}
}

async function main() {
  const {values:opt}=parseArgs({options:{since:{type:'string'},plan:{type:'boolean'},snapshot:{type:'string'},
    receipts:{type:'string'},after:{type:'string'}}})
  if (!!opt.plan!==!!opt.snapshot || !!opt.receipts!==!!opt.after || (opt.after && !opt.plan))
    throw Error('规划需 --snapshot 完整快照路径，对账另附 --receipts 回执路径和 --after 回读快照路径')
  const today=shanghai(Date.now())
  const since=opt.since ?? new Date(Date.parse(today)-2*86400000).toISOString().slice(0,10)
  const {rows,count}=currentWindow(since,today)
  const ready=saveReview(rows,since,count)
  if (!opt.plan) return
  const load=file=>JSON.parse(readFileSync(file,'utf8'))
  const before=load(opt.snapshot)
  if (opt.after) {
    const result=reconcile(before,load(opt.after),ready,load(opt.receipts))
    save('receipts/'+result.batch+'.json',result)
    console.log('回读确认新增',result.added,'尚未执行',result.remaining,'交扩展审核',result.items.length)
    return
  }
  const plan=createPlan(before,ready)
  const batch=hash(plan)
  save('plans/'+batch+'.json',{batch,...plan})
  console.log('仅离线生成，未执行',batch,'拟新增',plan.items.length,'对库搁置',plan.skipped.length)
}

if (fileURLToPath(import.meta.url)===process.argv[1]) await locked(main)
