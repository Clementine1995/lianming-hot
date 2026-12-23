// 仅生成事故回退计划。受信端另行授权执行，日采不得自动调用。
import { isDeepStrictEqual as equal } from 'node:util'
import { ACTIVITY_FIELDS, MAIN_FIELDS, management } from './activity-plan.mjs'
import { reconcileChanges, sameTables } from './activity-check.mjs'
import { snapshotCounts, snapshotDigest } from './collection-snapshot.mjs'
import { hash } from './store.mjs'
import { accessSQL, lockSQL, guardSQL, baselineHash } from './cloud-sql.mjs'

const json=value=>"convert_from(decode('"+Buffer.from(JSON.stringify(value)).toString('hex')+"','hex'),'UTF8')::jsonb"
const guard=digest=>`IF (${guardSQL.trim().replace(/;$/,'')}) IS DISTINCT FROM '${digest}' THEN RAISE EXCEPTION 'rollback snapshot mismatch'; END IF;`

// 只允许反转 B7 填入的空字段。列名由常量白名单提供，其他值从不直接拼进 SQL。
function restore(op,table,row,allowed) {
  const patch=op.after[table], old=op.expected[table]
  const fields=allowed.filter(k=>Object.hasOwn(patch,k))
  const keys=table==='activity'?[...fields,'revision']:fields
  if (!equal(Object.keys(patch).sort(),keys.sort()) ||
      !equal(op.whitelistByTable[table],Object.keys(patch)) ||
      fields.some(k=>old[k]!==null || typeof patch[k]!=='string' || !patch[k].trim() || row[k]!==patch[k]))
    throw Error('回退字段或旧值不符')
  for (const k of fields) row[k]=null
  return fields.map(k=>k+'=NULL')
}

export async function rollbackSQL({before,plan,after,check,receipts,current,now=Date.now()}) {
  // 过期后允许核验原写入时点的证据，不能以此重新签发写入。
  const checked=Date.parse(check?.checkedAt)
  if (!(Date.parse(after?.readAt)<=checked && checked<=Date.parse(current?.readAt) && checked<=now) ||
      current===after || plan?.schemaVersion!==2) throw Error('缺独立回读或回退时间异常')
  const proof=reconcileChanges({before,plan,after,receipts,now:checked})
  if (!proof.complete || proof.status!=='complete' || !equal(proof,check) ||
      receipts.receipts.some(r=>r.status!=='written') || !plan.permissions?.relations)
    throw Error('缺完整同批写入证据，拒绝回退')
  management(current,now)
  if (!sameTables(current,after)) throw Error('写后发生其他变化，隔离本批')

  // 全批一起回退。任何人工维护、撤回、已有攻略、后续引用均整批隔离。
  const expected=structuredClone(current), r=expected.relations
  const hiddenIds=[], seen=new Set(), audit=[], statements=[]
  for (const [i,op] of plan.operations.entries()) {
    const id=receipts.receipts[i].collab_id
    const record=r.collection_operations.find(x=>x.operation_id===op.operation_id)
    const adding=['create','split'].includes(op.kind)
    if (!Number.isSafeInteger(id) || id<1 || seen.has(id) || !record ||
        record.collab_id!==id || record.batch!==plan.batch || record.changes.planDigest!==plan.digest ||
        (adding?!plan.permissions.baseInsert:op.kind!=='append' || !plan.permissions.baseUpdate) ||
        expected.details.some(d=>d.collab_id===id) || r.collection_activities.some(a=>a.parent_id===id))
      throw Error('操作范围、撤回状态、已发布攻略或引用不允许回退')
    seen.add(id)
    if (adding) {
      hiddenIds.push(id)
    } else {
      const main=expected.items.find(x=>x.id===id)
      const activity=r.collection_activities.find(x=>x.collab_id===id)
      if (activity.revision!==op.expected.revision+1 || !Number.isSafeInteger(activity.revision+1))
        throw Error('回退版本不符')
      const m=restore(op,'main',main,MAIN_FIELDS)
      const a=restore(op,'activity',activity,ACTIVITY_FIELDS)
      if (m.length) statements.push(`UPDATE public.collabs SET ${m.join(',')} WHERE id=${id};`)
      a.push('revision=revision+1')
      statements.push(`UPDATE public.collection_activities SET ${a.join(',')} WHERE collab_id=${id} AND revision=${activity.revision};`)
      activity.revision++
    }
    audit.push({operation_id:hash(['rollback',op.operation_id]),batch:'rollback:'+plan.batch,
      collab_id:id,source_id:record.source_id,fragment_id:record.fragment_id,
      changes:{kind:'rollback',reverses:op.operation_id,hidden:adding,planDigest:plan.digest,
        receiptDigest:receipts.digest,checkDigest:check.digest,preparedAt:new Date(now).toISOString()}})
  }
  r.collection_operations.push(...audit)
  r.collection_operations.sort((a,b)=>Buffer.compare(Buffer.from(a.operation_id),Buffer.from(b.operation_id)))
  expected.counts=snapshotCounts(expected)
  expected.digest=snapshotDigest(expected)
  management(expected,now)

  // 保留原行、关联与操作审计。隐藏只收窄客户端 SELECT，管理端仍能独立回读。
  const policy='b9_isolate_'+plan.digest.slice(0,40)
  const hide=hiddenIds.length?`
  CREATE POLICY ${policy} ON public.collabs AS RESTRICTIVE FOR SELECT
    TO anon, authenticated USING (id NOT IN (${hiddenIds.join(',')}));`:''
  const sql=`DO $b9_rollback$
BEGIN
  SET LOCAL search_path = pg_catalog, pg_temp;
  SET LOCAL TIME ZONE 'UTC';
  SET LOCAL row_security = off;
  SET LOCAL lock_timeout = '2s';
  ${lockSQL}
  IF (${accessSQL}) IS NOT TRUE OR EXISTS (
    SELECT 1 FROM pg_class c CROSS JOIN pg_roles r
    WHERE c.oid IN ('public.collection_operations'::regclass,'public.collabs'::regclass)
      AND r.rolname IN ('anon','authenticated')
      AND (NOT c.relrowsecurity OR r.rolbypassrls OR r.rolsuper OR pg_has_role(r.oid,c.relowner,'USAGE')
        OR (c.oid='public.collection_operations'::regclass AND has_any_column_privilege(r.oid,c.oid,'SELECT')))
  ) THEN RAISE EXCEPTION 'rollback client permissions invalid'; END IF;
  IF EXISTS (
    SELECT 1 FROM pg_constraint WHERE contype='f'
      AND confrelid IN ('public.collabs'::regclass,'public.collection_activities'::regclass)
      AND conrelid NOT IN ('public.collab_details'::regclass,'public.collection_activities'::regclass,
        'public.collab_participants'::regclass,'public.collab_sources'::regclass,'public.collection_candidates'::regclass)
  ) THEN RAISE EXCEPTION 'rollback dependencies outside snapshot'; END IF;
  ${guard(await baselineHash(current))}
  ${statements.join('\n  ')}${hide}
  INSERT INTO public.collection_operations
    SELECT * FROM jsonb_populate_recordset(NULL::public.collection_operations,${json(audit)});
  ${guard(await baselineHash(expected))}
END
$b9_rollback$;`
  return {sql,expected,hiddenIds}
}
