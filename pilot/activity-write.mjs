// 仅注入本地内存 PGlite。日采执行前从冻结材料复算，不把计划自身当作授权。
import { PGlite } from '@electric-sql/pglite'
import { isDeepStrictEqual as equal } from 'node:util'
import { collectionSnapshot, collectionTransaction, snapshotInTransaction, appendRelations } from './collection-migration.mjs'
import { collectionTables } from './collection-snapshot.mjs'
import { validatePlan, assertFrozenChangePlan, management } from './activity-plan.mjs'
import { projectOperation, receiptFile, receiptFor, sameTables } from './activity-check.mjs'
import { reconcileEvidence } from './reconcile.mjs'
import { conditionalRollbackPlan, verifyConditionalRollback } from './repair.mjs'
export { buildChangePlan, freezeChangePlan, assertFrozenChangePlan } from './activity-plan.mjs'

function memory(db) {
  if (!(db instanceof PGlite) || db.dataDir && !db.dataDir.startsWith('memory://'))
    throw Error('仅限本地 PGlite 内存库')
}
const rows=async (tx,sql,args=[]) => (await tx.query(sql,args)).rows
async function update(tx,table,id,data) {
  const entries=Object.entries(data)
  if (!entries.length) return
  const set=entries.map(([k],i)=>k+'=$'+(i+2)).join(',')
  const pk=table==='collabs'?'id':'collab_id'
  await tx.query('UPDATE public.'+table+' SET '+set+' WHERE '+pk+'=$1',[id,...entries.map(([,v])=>v)])
}
async function apply(tx,plan,op,failAt) {
  const {main,activity}=op.after
  let row
  if (op.kind==='append') {
    const id=op.target.collab_id
    await update(tx,'collabs',id,main)
    await update(tx,'collection_activities',id,activity)
    row={...op.expected.main,...main}
  } else {
    const fields=Object.keys(main)
    const params=fields.map((_,i)=>'$'+(i+1))
    const [inserted]=await rows(tx,'INSERT INTO public.collabs AS c ('+fields.join(',')+') VALUES ('+
      params.join(',')+') RETURNING to_jsonb(c) AS value',Object.values(main))
    row=inserted.value
  }
  const {relations}=projectOperation(plan,op,row.id,row.created_at)
  if (failAt==='relations') relations.collab_sources[0].doc_id=null
  await appendRelations(tx,relations)
  return receiptFor(op,row)
}
async function auditRows(tx,batch) {
  if (!(await rows(tx,"SELECT to_regclass('public.collection_operation_audit') AS t"))[0].t) return []
  return (await rows(tx,'SELECT to_jsonb(a) AS r FROM public.collection_operation_audit a WHERE batch=$1 ORDER BY operation_id',[batch])).map(x=>x.r)
}
function authorized(plan,{input,permissions,approvals,now}) {
  validatePlan(plan,now)
  if (!input || !permissions) throw Error('缺执行权限或冻结材料')
  assertFrozenChangePlan(plan,{...input,permissions,approvals,now})
}
export async function executeProtectedWrite(db,original,options={}) {
  const now=options.now??Date.now(),plan=structuredClone(original)
  const args=structuredClone({...options,now})
  authorized(plan,args)
  memory(db)
  const before=args.input.before
  return collectionTransaction(db,false,async tx=>{
    const current=await snapshotInTransaction(tx,now,before.readAt)
    management(current,now)
    if ((await auditRows(tx,plan.batch)).length) throw Error('该批已回退，不得重发')
    const existing=current.relations.collection_operations.filter(x=>x.batch===plan.batch)
    if (existing.length) {
      const repeated=plan.operations.map(o=>{
        const id=existing.find(x=>x.operation_id===o.operation_id)?.collab_id
        const row=current.items.find(x=>x.id===id)
        if (!row) throw Error('中断或异批，先回读，不重发')
        return receiptFor(o,row,'unchanged')
      })
      const after=await snapshotInTransaction(tx,now)
      const result=receiptFile(plan,repeated)
      if (!reconcileEvidence({plan,before,after,receipts:result,now}).complete) throw Error('幂等回放发现写后版本漂移')
      return {...result,status:'unchanged',file:result}
    }
    if (current.digest!==before.digest) throw Error('写前基线漂移，停止写入')
    const receipts=[]
    for (const op of plan.operations) receipts.push(await apply(tx,plan,op,args.failAt))
    const file=receiptFile(plan,receipts)
    const after=await snapshotInTransaction(tx,now)
    const check=reconcileEvidence({plan,before,after,receipts:file,now})
    if (!check.complete) throw Error('写入窗口核验失败 '+check.reasons.join('、'))
    return {...file,status:'completed',file}
  },true)
}

export async function independentReadback(db,plan,{before,receipts,now=Date.now()}={}) {
  try {
    validatePlan(plan,now)
    memory(db)
    const snapshot=await collectionSnapshot(db,now)
    const check=reconcileEvidence({before,plan,receipts,after:snapshot,now})
    return {ok:check.complete,issues:check.reasons.map(reason=>({reason})),snapshot,check}
  } catch(e) {return {ok:false,issues:[{reason:e.message}]}}
}

async function remove(tx,table,record) {
  const pk=(table==='collabs'?'id':collectionTables[table][0]).split(' ')
  await tx.query('DELETE FROM public.'+table+' WHERE '+pk.map((k,i)=>k+'=$'+(i+1)).join(' AND '),pk.map(k=>record[k]))
}
export async function rollbackProtectedWrite(db,original,options={}) {
  const plan=structuredClone(original),args=structuredClone(options),now=args.now??Date.now()
  memory(db)
  // 过期只能撤回有完整写后证据的原批，不能据此重新授权写入。
  const checked=Date.parse(args.after?.readAt)
  if (!(checked<=now)) throw Error('缺独立写后快照或时间异常')
  authorized(plan,{...args,now:checked})
  const before=args.input.before,after=args.after
  const proof=reconcileEvidence({plan,before,after,receipts:args.receipts,now:checked})
  if (!proof.complete || !equal(proof,args.check)) throw Error('独立写后对账不符，拒绝回退')
  const rollback=await collectionTransaction(db,false,async tx=>{
    const current=await snapshotInTransaction(tx,now)
    const undo=conditionalRollbackPlan({batch:plan.batch,before,after,current,plan,now})
    if (!undo.items.length) return undo
    await tx.exec(`CREATE TABLE IF NOT EXISTS public.collection_operation_audit (
      operation_id text PRIMARY KEY,batch text NOT NULL,collab_id bigint NOT NULL,
      changes jsonb NOT NULL,recorded_at timestamptz NOT NULL DEFAULT now());
      ALTER TABLE public.collection_operation_audit ENABLE ROW LEVEL SECURITY;
      REVOKE ALL ON public.collection_operation_audit FROM PUBLIC,anon,authenticated`)
    for (const item of undo.items) {
      await tx.query(`INSERT INTO public.collection_operation_audit(operation_id,batch,collab_id,changes)
        VALUES($1,$2,$3,$4)`,[item.operation_id,plan.batch,item.collab_id,JSON.stringify(item.changes)])
    }
    for (const [table,list] of Object.entries(undo.remove)) for (const row of list) await remove(tx,table,row)
    for (const item of undo.items) {
      const op=plan.operations.find(o=>o.operation_id===item.operation_id)
      if (op.kind!=='append') continue
      for (const [k,table] of [['main','collabs'],['activity','collection_activities']])
        await update(tx,table,item.collab_id,Object.fromEntries(op.whitelistByTable[k].map(f=>[f,op.expected[k][f]])))
    }
    if (!sameTables(undo.expected,await snapshotInTransaction(tx,now))) throw Error('回退窗口核验失败')
    return undo
  },true)
  const {snapshot,audit}=await collectionTransaction(db,true,async tx=>({
    snapshot:await snapshotInTransaction(tx,now),audit:await auditRows(tx,plan.batch)}))
  const verification=verifyConditionalRollback(rollback,snapshot,audit)
  return {status:rollback.skipped.length?'isolated':'rolled_back',receipts:[...rollback.items,...rollback.skipped],
    after:snapshot,audit,verification}
}

