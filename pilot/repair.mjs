// 受信端逐条复核后的存量变更。只生成条件语句，既有扩展一律移交单独审核。
import { isDeepStrictEqual as equal } from 'node:util'
import { batchSQL } from '../src/migrate-details.js'
import { collisions, projectFingerprint } from './admission.mjs'
import { planInserts } from './insert.mjs'
import { publicData } from '../guide/cloud.js'
import { info } from '../guide/info.js'
import { statusFor } from '../guide/status.js'
import { publicImage, isJunkImgUrl, SKIP_IMG_RE } from '../src/imgcheck.js'
import { day, hash, shanghai } from './store.mjs'
import { snapshotForPreview } from '../src/serve-snapshot.js'
import { keyOf, sameTables } from './activity-check.mjs'
import { snapshotCounts, snapshotDigest } from './collection-snapshot.mjs'

const q=s=>"E'"+s.replaceAll('\\','\\\\').replaceAll("'","''")+"'"
const json=x=>q(JSON.stringify(x))+'::jsonb'
const allowed=['image_url','tier','start_date','end_date','phase','date_source','fingerprint','completeness']
const match=(alias,x)=>'to_jsonb('+alias+')=to_jsonb(jsonb_populate_record(NULL::public.collabs,'+json(x)+'))'
const empty='NOT EXISTS (SELECT 1 FROM public.collab_details d WHERE d.collab_id=c.id)'
function validateSnapshot(snapshot) {
  planInserts(snapshot,[])
  const ids=new Set(snapshot.items.map(r=>r.id))
  if (snapshot.detailsAvailable!==true || !Array.isArray(snapshot.details) ||
      snapshot.details.some(d=>!ids.has(d?.collab_id) || !['published','withheld'].includes(d.state)) ||
      new Set(snapshot.details.map(d=>d.collab_id)).size!==snapshot.details.length)
    throw Error('扩展不可见、状态异常或主键不匹配')
}
function visible(base,d) {
  const x=publicData({items:[base],details:[d],detailsAvailable:true}).items[0]
  const count=d.guide.filter(g=>g.linked).length
  const facts=info(x).facts
  // 同样条数的正文可能掩盖补证失效，需确认展示的确是这一组补证。
  if (x.omit || x.guide.length+count!==d.guide.length ||
      (count && (facts!==x.purchase?.facts || facts.length!==count || !facts.every(f=>f.linked))))
    throw Error('攻略绑定或正式展示未通过 #'+base.id)
  return x
}
function change(from,to,keys,afterRollback=false) {
  const guard=afterRollback?'('+empty+" OR EXISTS (SELECT 1 FROM public.collab_details d WHERE d.collab_id=c.id AND d.state='withheld' AND d.revision=2 AND d.import_batch IS NULL AND d.events='[]' AND d.guide='[]' AND d.images='[]' AND d.image_source IS NULL AND d.checked_at IS NULL))":empty
  return `UPDATE public.collabs c SET ${keys.map(k=>k+'=dest.'+k).join(',')}
FROM jsonb_populate_record(NULL::public.collabs,${json(to)}) dest
WHERE c.id=dest.id AND ${match('c',from)} AND ${guard}
AND NOT EXISTS (SELECT 1 FROM public.collabs z WHERE z.id<>c.id AND z.fingerprint=dest.fingerprint)
RETURNING c.id,c.url,c.fingerprint,c.tier,c.image_url,c.start_date,c.end_date;`
}

export function repairPlan(snapshot,edits,checkedAt) {
  validateSnapshot(snapshot)
  if (!Number.isFinite(Date.parse(checkedAt)) || shanghai(snapshot.readAt)!==shanghai(checkedAt) ||
      new Set(edits.map(x=>x.id)).size!==edits.length) throw Error('快照或核验批次异常')
  const rows=snapshot.items.slice(),entries=[]
  for (const {id,url,patch,detail,reason} of edits) {
    const i=rows.findIndex(x=>x.id===id)
    const old=rows[i]
    if (!old || old.url!==url || !reason || snapshot.details.some(d=>d.collab_id===id) ||
        Object.keys(patch).some(k=>!allowed.includes(k))) throw Error('主记录变化、已有扩展或越界 #'+id)
    const base={...old,...patch}
    base.fingerprint=projectFingerprint(base)
    base.completeness=(base.brand?2:0)+(base.ip_name?2:0)+(base.pub_date?1:0)+
      (base.start_date?2:0)+(base.end_date?1:0)+(base.product?1:0)
    const hits=collisions(base,rows)
    if (hits.length || !['archive','featured'].includes(base.tier) || base.tier==='featured' && !base.image_url ||
        base.image_url && (base.tier==='featured' || base.image_url!==old.image_url) &&
          (!publicImage(base.image_url) || isJunkImgUrl(base.image_url) || SKIP_IMG_RE.test(base.image_url)) ||
        base.start_date && base.end_date && base.end_date<base.start_date ||
        [base.start_date,base.end_date].some(d=>d!=null && !day(d))) throw Error('存在碰撞或主字段异常 #'+id)
    rows[i]=base
    const keys=allowed.filter(k=>old[k]!==base[k])
    const entry={id,old,base,reason,hits,keys}
    if (keys.length) {
      entry.apply=change(old,base,keys)
      entry.rollback=change(base,old,keys,!!detail)
    }
    if (detail) {
      const next={collab_id:id,state:'published',guide:detail.guide,images:detail.images||[],
        image_source:detail.image_source||null,events:detail.events,checked_at:detail.events.length?checkedAt:null}
      const d={...next,revision:1,updated_at:checkedAt}
      const x=visible(base,d)
      if (statusFor(x,shanghai(checkedAt)).events.length!==next.events.length ||
          next.events.some(e=>!e.sources?.length || e.checkedAt!==checkedAt || e.url!==e.sources[0].url ||
            e.quote!==e.sources[0].quote || /推定|预计|下旬|中旬|上旬|月底/.test(e.quote)))
        throw Error('扩展证据或正式展示未通过 #'+id)
      entry.detail={next,...batchSQL([{base,old:null,next}])}
    }
    entries.push(entry)
  }
  return entries
}

export function repairPreflight(entries) {
  return 'WITH p AS (SELECT * FROM jsonb_to_recordset('+json(entries.map(x=>({before_row:x.old,fp:x.base.fingerprint})))+
    `) AS j(before_row jsonb,fp text))
SELECT c.id,c.url, to_jsonb(c)=to_jsonb(jsonb_populate_record(NULL::public.collabs,p.before_row)) AS unchanged,
${empty} AS no_detail, NOT EXISTS(SELECT 1 FROM public.collabs z WHERE z.id<>c.id AND z.fingerprint=p.fp) AS no_collision
FROM p LEFT JOIN public.collabs c ON c.id=(p.before_row->>'id')::bigint ORDER BY c.id;`
}

// 完整快照复算语义碰撞，并检查主表全部列和扩展全部公开字段。管理端须能看到 withheld。
export function checkRepair(entries,snapshot,mode) {
  validateSnapshot(snapshot)
  if (!['before','base','apply','rollback'].includes(mode))
    throw Error('验收阶段或扩展权限异常')
  for (const {id,old,base,detail} of entries) {
    const actual=snapshot.items.find(r=>r.id===id)
    const d=snapshot.details.find(r=>r.collab_id===id)
    const expected=['apply','base'].includes(mode)?base:old
    if (!equal(actual,expected) || collisions(base,snapshot.items).length) throw Error('主表变化或碰撞 #'+id)
    if (!detail || ['before','base'].includes(mode)) {
      if (d) throw Error('扩展非空 #'+id)
    } else if (mode==='apply') {
      if (d?.revision!==1 || d.import_batch!==detail.tag || Object.entries(detail.next).some(([k,v])=>
        k==='checked_at' ? !Object.is(Date.parse(v),Date.parse(d[k])) : !equal(v,d[k]))) throw Error('扩展不匹配 #'+id)
      visible(base,d)
    } else if (d?.state!=='withheld' || d.revision!==2 || d.import_batch || d.checked_at || d.image_source ||
        ![d.guide,d.events,d.images].every(x=>equal(x,[]))) throw Error('撤回不完整 #'+id)
  }
  return true
}

const operationIdOf = operation => operation?.operation_id ?? operation?.operationId ?? operation?.id ?? null
const rowIdOf = row => row?.collab_id ?? row?.id ?? null
const relationRows = snapshot => [
  ...(snapshot?.relations?.collab_sources ?? []),
  ...(snapshot?.relations?.collab_products ?? []),
  ...(snapshot?.relations?.collection_operations ?? []),
  ...(snapshot?.collab_sources ?? []),
  ...(snapshot?.collab_products ?? []),
  ...(snapshot?.collection_operations ?? []),
]

function rollbackReason(operation, current, relations) {
  if (operation?.dependencies?.length || operation?.dependents?.length)
    return '存在后续依赖'
  if (current?.linked || current?.bound || current?.publishedGuide ||
      current?.guide?.some(g => g?.linked) || current?.details?.some(d => d?.linked))
    return '已有 linked 绑定或已发布攻略'
  if (current?.state === 'withheld' || current?.state === 'withdrawn' || current?.withdrawn)
    return '记录已撤回，保留撤回状态'
  const id = rowIdOf(operation)
  const opId = operationIdOf(operation)
  const later = relations.some(row => rowIdOf(row) === id && operationIdOf(row) &&
    operationIdOf(row) !== opId && row.operation_id !== operation.operation_id)
  return later ? '存在后续引用或操作记录' : null
}

/**
 * Build a conditional rollback plan from a write receipt and an independent
 * current snapshot. Only rows whose complete post-write value still matches
 * are eligible. Every other row is isolated in `skipped` and left untouched.
 */
export function conditionalRollbackPlan({ batch, operations, after, now = Date.now(), before, current, plan } = {}) {
  if (plan?.schemaVersion===2) return reverseChanges(plan,before,after,current)
  const list = Array.isArray(operations) ? operations : null
  const currentRows = Array.isArray(after?.items) ? after.items : null
  const skipped = [], items = [], unknown = []
  if (!batch || !list || !currentRows) {
    return { batch: batch ?? null, status: 'unknown', items: [], skipped: [],
      unknown: ['缺批次、操作记录或写后快照'], checkedAt: new Date(now).toISOString() }
  }
  const seen = new Set(), relations = relationRows(after)
  for (const operation of list) {
    const opId = operationIdOf(operation)
    const id = rowIdOf(operation)
    const before = operation.before ?? operation.previous ?? operation.old ?? null
    const expected = operation.after ?? operation.next ?? operation.write ?? null
    const current = currentRows.find(row => rowIdOf(row) === id)
    if (!opId || seen.has(opId) || operation.batch !== batch || id == null || !before || !expected || !current) {
      unknown.push(opId ?? id ?? '(无操作 ID)')
      continue
    }
    seen.add(opId)
    const reason = rollbackReason(operation, current, relations)
    if (reason) {
      skipped.push({ operation_id: opId, collab_id: id, reason })
      continue
    }
    if (!equal(current, expected)) {
      skipped.push({ operation_id: opId, collab_id: id, reason: '写后版本已变化，疑似人工修改' })
      continue
    }
    items.push({ operation_id: opId, collab_id: id, before, after: expected,
      guard: { operation_id: opId, batch, expected_revision: expected.revision ?? null } })
  }
  const status = unknown.length ? 'unknown' : skipped.length ? items.length ? 'partial' : 'blocked' : 'ready'
  // 原始操作记录随计划保留，回退不会删除 collection_operations 的审计历史。
  const history = list.map(operation => ({ ...operation }))
  const raw = { batch, operations: history, items, skipped, unknown, checkedAt: new Date(now).toISOString() }
  return { ...raw, status, digest: hash(raw) }
}

/** Verify that an executed conditional rollback changed only the eligible rows. */
export function verifyConditionalRollback(plan, snapshot, audit) {
  if (plan?.schemaVersion===2) {
    if (!sameTables(plan.expected,snapshot) ||
        !equal(snapshotForPreview(plan.expected),snapshotForPreview(snapshot)) ||
        !plan.items.every(x=>audit.some(a=>a.operation_id===x.operation_id && a.batch===plan.batch &&
          a.collab_id===x.collab_id && equal(a.changes,x.changes))))
      throw Error('回退回读主键、引用、展示或操作历史不符')
    return {rolledBack:plan.items.length,isolated:plan.skipped.length,verified:true}
  }
  if (!plan || !['ready', 'partial'].includes(plan.status))
    throw Error('回退计划状态异常')
  const { digest, status, ...raw } = plan
  if (!digest || digest !== hash(raw)) throw Error('回退计划摘要不符')
  const currentRows = Array.isArray(snapshot?.items) ? snapshot.items : null
  if (!currentRows || !Array.isArray(plan?.items) || !Array.isArray(plan?.skipped))
    throw Error('回退回读材料缺失')
  for (const item of plan.items) {
    const actual = currentRows.find(row => rowIdOf(row) === item.collab_id)
    if (!actual || !equal(actual, item.before)) throw Error('条件回退未恢复原值 #'+item.collab_id)
  }
  // 被隔离的记录应继续保持写后版本，回退不能顺带覆盖它们。
  for (const item of plan.skipped) {
    if (!currentRows.some(row => rowIdOf(row) === item.collab_id))
      throw Error('被隔离记录缺失 #'+item.collab_id)
  }
  return { rolledBack: plan.items.length, isolated: plan.skipped.length, verified: true }
}

export const rollbackPlan = conditionalRollbackPlan

// 以独立写后快照为基准，只反转该活动确实新增的键。共享的实体和稿件必须保留。
function dependencies(snapshot,id) {
  const r=snapshot.relations
  const sources=r.collab_sources.filter(x=>x.collab_id===id).map(x=>x.source_id)
  const entities=r.collab_participants.filter(x=>x.collab_id===id).map(x=>x.entity_id)
  const related=x=>x.collab_id===id || x.parent_id===id || sources.includes(x.source_id) || entities.includes(x.entity_id)
  return [snapshot.items.find(x=>x.id===id),snapshot.details.find(d=>d.collab_id===id),
    ...Object.values(r).map(rows=>rows.filter(related))]
}

function reverseChanges(plan,before,after,current) {
  const expected=structuredClone(current),items=[],skipped=[]
  const tables=['collection_operations','collab_products','collab_sources','collab_participants',
    'collection_activities','entity_aliases','entities','sources','collabs']
  const remove=Object.fromEntries(tables.map(k=>[k,[]]))
  const drop=(table,row)=>{
    remove[table].push(row)
    const list=table==='collabs'?expected.items:expected.relations[table]
    list.splice(list.indexOf(row),1)
  }
  const added=(table,row)=>!before.relations[table].some(x=>keyOf(table,x)===keyOf(table,row))
  for (const op of plan.operations) {
    const record=after.relations.collection_operations.find(x=>x.operation_id===op.operation_id)
    const {collab_id:id,operation_id}=record
    const detail=current.details.find(d=>d.collab_id===id)
    const reason=detail?.state==='withheld'?'已撤回':
      detail?.guide.some(g=>g.linked || g.bind)?'已有 linked 绑定':
      detail?.state==='published'?'已发布攻略':
      !equal(dependencies(current,id),dependencies(after,id))?'人工修改、版本变化或后续引用':null
    if (reason) {skipped.push({operation_id,collab_id:id,reason}); continue}
    items.push(record)
    for (const table of tables.slice(0,5)) {
      for (const row of [...expected.relations[table]]) {
        if (row.collab_id===id && added(table,row)) drop(table,row)
      }
    }
    const main=expected.items.find(x=>x.id===id)
    if (op.kind==='append') {
      Object.assign(main,op.expected.main)
      Object.assign(expected.relations.collection_activities.find(x=>x.collab_id===id),op.expected.activity)
    } else drop('collabs',main)
  }
  const r=expected.relations
  const ids=items.map(x=>x.collab_id)
  for (const table of ['entity_aliases','entities','sources']) {
    const source=table==='sources',field=source?'source_id':'entity_id'
    const links=source?'collab_sources':'collab_participants'
    for (const row of [...r[table]]) {
      if (!added(table,row) || !after.relations[links].some(x=>ids.includes(x.collab_id) && x[field]===row[field]) ||
          r[links].some(x=>x[field]===row[field]) || source && r.collection_candidates.some(x=>x.source_id===row.source_id)) continue
      drop(table,row)
    }
  }
  expected.counts=snapshotCounts(expected)
  expected.digest=snapshotDigest(expected)
  return {schemaVersion:2,batch:plan.batch,items,skipped,remove,expected}
}
