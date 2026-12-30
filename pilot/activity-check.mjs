// 从计划推导应有的主表和全部关系。数据库只提供自增 ID 与创建时间。
import { isDeepStrictEqual as equal } from 'node:util'
import { hash } from './store.mjs'
import { collectionTables } from './collection-snapshot.mjs'
import { checkSeal, management, validatePlan, seal } from './activity-plan.mjs'

export const keyOf=(table,row)=>JSON.stringify(collectionTables[table][0].split(' ').map(k=>row[k]))
export function projectOperation(plan,op,id,created_at) {
  const {after,expected,operation_id,batch}=op
  const main=expected.main?{...expected.main,...after.main}:
    {id,created_at,region_scope:null,cities:null,channels:null,last_verified_at:null,...after.main}
  const activity={...expected.activity,collab_id:id,...after.activity}
  const relations=Object.fromEntries(Object.keys(collectionTables).map(k=>[k,[]]))
  relations.collection_activities.push(activity)
  for (const [i,p] of after.participants.entries()) {
    relations.entities.push(p.entity)
    relations.entity_aliases.push(p.alias)
    relations.collab_participants.push({collab_id:id,entity_id:p.entity.entity_id,role:p.role,original_name:p.name,position:p.position??i+1})
  }
  for (const s of after.sources) {
    const {source_id,normalized_url,version,...link}=s
    relations.sources.push({source_id,normalized_url,version})
    const binding={collab_id:id,source_id,fragment_id:s.fragment_id}
    relations.collab_sources.push({...binding,...link})
    for (const product of after.products) {
      if (!product.sources.some(x=>x.url===s.original_url && x.version===version && x.fragmentId===s.fragment_id)) continue
      relations.collab_products.push({...binding,product_key:hash([product.name,activity.market,product.channel]),
        scope:activity.market,price_type:null,product})
    }
  }
  const changes={planDigest:plan.digest,before:{main:expected.main,activity:expected.activity},
    after:{main,activity,sources:after.sources,products:after.products,participants:after.participants},
    basis:op.basis,pending:op.pending,paused:op.paused,conflicts:op.conflicts,
    ...(op.isolated?.length?{isolated:op.isolated}:{})}
  relations.collection_operations.push({operation_id,batch,collab_id:id,source_id:op.source.source_id,
    fragment_id:op.source.fragment_id,changes})
  return {main,relations}
}

export function receiptFor(op,main,status='written') {
  return {operation_id:op.operation_id,collab_id:main.id,url:main.url,created_at:main.created_at,status}
}
export const receiptFile=(plan,receipts)=>seal({schemaVersion:2,batch:plan.batch,planDigest:plan.digest,receipts})
const counts=ops=>({
  inserted:ops.filter(o=>o.kind!=='append').length,
  filled:ops.filter(o=>o.kind==='append' && (Object.keys(o.after.main).length || Object.keys(o.after.activity).length>1)).length,
  sources:ops.reduce((n,o)=>n+o.after.sources.length,0),
  products:ops.reduce((n,o)=>n+o.after.products.length,0)
})
export const writeStatus=(planned,actual)=>actual==null?'unknown':actual===0?'zero':actual<planned?'partial':'complete'
// B8/A33：导出存储层计数口径，供日报与对账案例复用（建档/更新/仅补来源/来源/商品）。
export { counts as collectionCounts }
export function sameTables(a,b) {
  return equal(a.items,b.items) && equal(a.details,b.details) && Object.keys(collectionTables).every(k=>
    equal(new Map(a.relations[k].map(x=>[keyOf(k,x),x])),new Map(b.relations[k].map(x=>[keyOf(k,x),x]))))
}
function expectRow(expected,after,table,row,update=false) {
  const key=keyOf(table,row)
  const old=expected.relations[table].findIndex(x=>keyOf(table,x)===key)
  if (old===-1) expected.relations[table].push(row)
  else if (update) expected.relations[table][old]=row
  else if (!equal(expected.relations[table][old],row)) throw Error('关系键冲突 '+table)
  if (!after.relations[table].some(x=>equal(x,row))) throw Error('写后关系不符 '+table)
}

export function reconcileChanges({before,plan,receipts,after,now=Date.now()}) {
  const ops=Array.isArray(plan?.operations)?plan.operations:[]
  const rows=ops.map(o=>({operation_id:o.operation_id,status:'unknown'}))
  const reasons=[],confirmed=[]
  let countPlan=null
  try {
    validatePlan(plan,now)
    management(before,now)
    management(after,now)
    if (before.digest!==plan.baseline.digest || Date.parse(after.readAt)<Date.parse(plan.createdAt))
      throw Error('写前基线或写后时间不符')
    countPlan=counts(ops)
    checkSeal(receipts)
    if (receipts.schemaVersion!==2 || receipts.batch!==plan.batch || receipts.planDigest!==plan.digest ||
        !Array.isArray(receipts.receipts) || receipts.receipts.length>ops.length)
      throw Error('回执批次、版本或数量不符')
    const expected=structuredClone(before)
    let stopped=false
    for (const [i,op] of ops.entries()) {
      const r=receipts.receipts[i]
      try {
        if (op.batch!==plan.batch || r?.operation_id!==op.operation_id) throw Error('缺回执或顺序异常')
        if (['unsent','zero'].includes(r.status) && equal(r,{operation_id:op.operation_id,status:r.status})) {
          rows[i].status=r.status
          stopped=true
          continue
        }
        const id=r.collab_id
        const main=after.items.find(x=>x.id===id)
        if (stopped || !['written','unchanged'].includes(r.status) || !main ||
            !equal(receiptFor(op,main,r.status),r)) throw Error('中断、超时、错 ID 或网址')
        const idx=expected.items.findIndex(x=>x.id===id)
        if (op.kind==='append' ? op.target.collab_id!==id || !equal(expected.items[idx],op.expected.main) :
            idx!==-1 || id<=expected.items.at(-1).id) throw Error('主键或旧值不符')
        const projection=projectOperation(plan,op,id,main.created_at)
        if (!equal(projection.main,main)) throw Error('主表字段漂移')
        if (idx===-1) expected.items.push(main)
        else expected.items[idx]=main
        for (const [table,list] of Object.entries(projection.relations))
          for (const row of list) expectRow(expected,after,table,row,table==='collection_activities' && idx!==-1)
        confirmed.push(op)
        rows[i]={...rows[i],status:'confirmed',collab_id:id,url:main.url}
      } catch(e) {
        stopped=true
        reasons.push('第'+(i+1)+'项 '+e.message)
      }
    }
    if (!sameTables(expected,after)) reasons.push('存在计划外变化')
  } catch(e) { reasons.push(e.message) }
  const actual=reasons.length?null:confirmed.length
  const status=writeStatus(ops.length,actual)
  return seal({schemaVersion:2,batch:plan?.batch??null,planDigest:plan?.digest??null,receiptDigest:receipts?.digest??null,
    beforeDigest:before?.digest??null,afterDigest:after?.digest??null,status,complete:actual===ops.length,
    planned:ops.length,actual,confirmed:confirmed.length,unsent:rows.filter(x=>x.status==='unsent').length,
    countPlan,countActual:actual===null?null:counts(confirmed),countConfirmed:counts(confirmed),
    rows,reasons,checkedAt:new Date(now).toISOString()})
}
