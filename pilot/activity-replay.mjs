// 离线交付重放。新目录只写一次，已存在目录只读复核，绝不覆盖原件。
import assert from 'node:assert/strict'
import { existsSync,mkdirSync,readFileSync,writeFileSync } from 'node:fs'
import { rehearsal,now,rights,material } from './activity-fixture.mjs'
import { assertFrozenChangePlan,rollbackProtectedWrite,independentReadback } from './activity-write.mjs'
import { reconcileEvidence } from './reconcile.mjs'
import { conditionalRollbackPlan,verifyConditionalRollback } from './repair.mjs'
import { snapshotForPreview } from '../src/serve-snapshot.js'
import { hash } from './store.mjs'

const name=process.argv[2]
if (!/^B7-\d{8}-\d{2}$/.test(name)) throw Error('需要 B7-年月日-序号')
const folder=new URL('./local/baseline/'+name+'/',import.meta.url)
const put=(key,x)=>writeFileSync(new URL(key+'.json',folder),JSON.stringify(x,null,2)+'\n',{flag:'wx'})
const get=key=>JSON.parse(readFileSync(new URL(key+'.json',folder),'utf8'))
function verify() {
  const before=get('before'),plan=get('change-plan'),after=get('change-after'),receipts=get('change-receipts')
  const input={...get('frozen'),before}
  assertFrozenChangePlan(plan,{...input,now,permissions:rights})
  const check=reconcileEvidence({before,plan,after,receipts,now})
  assert.deepEqual(check,get('change-check'))
  assert.equal(check.status,'complete')
  return {plan,input,now,permissions:rights,after,receipts,check}
}
if (!existsSync(folder)) {
  const cleanup=[]
  try {
    const {get:daily,run,db}=await rehearsal({after:f=>cleanup.push(f)})
    const {before,...frozen}=material(daily)
    assert.equal((await run('apply-changes')).writes,2)
    assert.equal((await run('apply-changes')).writes,0)
    mkdirSync(folder)
    put('before',before)
    put('frozen',frozen)
    for (const key of ['change-plan','change-receipts','change-after','change-check']) put(key,daily(key))
    const opts=verify()
    const read=await independentReadback(db,opts.plan,{now,before,receipts:opts.receipts})
    assert.deepEqual(read.check,opts.check)
    const rolled=await rollbackProtectedWrite(db,opts.plan,opts)
    put('rollback',rolled)
    const conflicts=opts.plan.operations.flatMap(x=>x.pending)
    put('diff',{before:before.counts,plan:opts.plan.operations.map(op=>({kind:op.kind,target:op.target,
      before:op.expected,main:op.after.main,activity:op.after.activity,sourceCount:op.sources.length})),
      after:opts.after.counts,rollback:rolled.after.counts,pending:conflicts,
      preview:[before,opts.after,rolled.after].map(x=>hash(snapshotForPreview(x)))})
  } finally { for (const f of cleanup) await f() }
}
const {input,plan,after,check}=verify(),rolled=get('rollback')
const undo=conditionalRollbackPlan({batch:plan.batch,plan,before:input.before,after,current:after,now})
assert.deepEqual(verifyConditionalRollback(undo,rolled.after,rolled.audit),rolled.verification)
assert.deepEqual(rolled.after,input.before)
console.log({batch:plan.batch,status:check.status,actual:check.countActual,rollback:rolled.verification})
