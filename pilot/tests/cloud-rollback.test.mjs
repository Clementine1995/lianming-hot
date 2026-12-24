import test from 'node:test'
import assert from 'node:assert/strict'
import { now, database, rehearsal, authorization } from '../activity-fixture.mjs'
import { collectionSnapshot } from '../collection-migration.mjs'
import { sameTables } from '../activity-check.mjs'
import { snapshotDigest } from '../collection-snapshot.mjs'
import { rollbackSQL } from '../cloud-rollback.mjs'
import { decodeSnapshot, snapshotSQL } from '../cloud-sql.mjs'

async function fixture(t,{fill=false}={}) {
  const db=await database(t)
  if (fill) await db.exec('UPDATE public.collabs SET brand=NULL WHERE id=1')
  const {get,run,before}=await rehearsal(t,{db})
  await run('apply-changes')
  const {after,receipts,check}=authorization(get)
  const current=decodeSnapshot((await db.query(snapshotSQL)).rows,now).value
  return {db,args:{before,plan:get('change-plan'),after,receipts,check,current,now}}
}

test('B9 条件回退仅隐藏本批新增，反转补字段，保留关联及私有审计',async t=>{
  const {db,args}=await fixture(t,{fill:true})
  const {sql,expected,hiddenIds}=await rollbackSQL(args)
  assert.deepEqual(hiddenIds,[3])
  assert.doesNotMatch(sql,/\b(?:DELETE\s+FROM|DROP\s+TABLE|TRUNCATE\s+)/i)
  await db.exec(sql)
  const actual=decodeSnapshot((await db.query(snapshotSQL)).rows,now).value
  assert.ok(sameTables(actual,expected))
  assert.ok(args.after.items[0].brand)
  assert.equal(actual.items[0].brand,null)
  assert.deepEqual(actual.items,[...args.before.items,args.after.items[2]])
  assert.deepEqual(actual.details,args.before.details)
  assert.deepEqual(actual.relations.collab_sources,args.after.relations.collab_sources)
  assert.deepEqual(actual.relations.collection_activities[0],{...args.before.relations.collection_activities[0],revision:3})
  const audit=actual.relations.collection_operations.filter(x=>x.batch==='rollback:'+args.plan.batch)
  assert.equal(audit.length,2)
  for (const op of args.plan.operations) {
    assert.ok(actual.relations.collection_operations.some(r=>r.operation_id===op.operation_id))
    assert.ok(audit.some(r=>r.changes.reverses===op.operation_id && r.changes.checkDigest===args.check.digest))
  }
  for (const role of ['anon','authenticated']) {
    await db.exec('SET ROLE '+role)
    try {
      assert.deepEqual((await db.query('SELECT id FROM public.collabs ORDER BY id')).rows,[{id:1},{id:2}])
      await assert.rejects(db.query('SELECT * FROM public.collection_operations'),/permission denied/)
    } finally {await db.exec('RESET ROLE')}
  }
  await assert.rejects(db.exec(sql),/rollback snapshot mismatch/)
  assert.ok(sameTables(await collectionSnapshot(db,now),expected))
})

test('B9 无独立证据、异批、摘要被改、写后漂移均不签发回退',async t=>{
  const {args}=await fixture(t)
  for (const mutate of [
    a=>a.check=null,a=>a.check.actual=0,a=>a.receipts.batch='other',
    a=>a.current=a.after,a=>a.plan.operations[0].kind='create-other',
    a=>{a.current.items[0].title='人工修订'; a.current.digest=snapshotDigest(a.current)}
  ]) {
    const copy=structuredClone(args)
    mutate(copy)
    await assert.rejects(rollbackSQL(copy))
  }
})

test('B9 写入窗口内再次核对基线与依赖，审计异常连同字段与策略原子撤销',async t=>{
  const {db,args}=await fixture(t)
  const {sql}=await rollbackSQL(args)
  await db.exec('UPDATE public.collection_activities SET revision=revision+1 WHERE collab_id=1')
  await assert.rejects(db.exec(sql),/rollback snapshot mismatch/)
  await db.exec('UPDATE public.collection_activities SET revision=revision-1 WHERE collab_id=1')
  await db.exec('CREATE TABLE public.other_reference(id bigint REFERENCES public.collabs)')
  await assert.rejects(db.exec(sql),/dependencies outside snapshot/)
  await db.exec('DROP TABLE public.other_reference')
  await db.exec(`CREATE FUNCTION public.alter_audit() RETURNS trigger LANGUAGE plpgsql AS $test$
    BEGIN NEW.changes='{}'::jsonb; RETURN NEW; END $test$;
    CREATE TRIGGER alter_audit BEFORE INSERT ON public.collection_operations
    FOR EACH ROW EXECUTE FUNCTION public.alter_audit();`)
  await assert.rejects(db.exec(sql),/rollback snapshot mismatch/)
  assert.ok(sameTables(await collectionSnapshot(db,now),args.after))
  assert.deepEqual((await db.query("SELECT 1 FROM pg_policies WHERE policyname LIKE 'b9_isolate_%'")).rows,[])
})
