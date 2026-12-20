// 受信端逐条复核后的存量变更。只生成条件语句，既有扩展一律移交单独审核。
import { isDeepStrictEqual as equal } from 'node:util'
import { batchSQL } from '../src/migrate-details.js'
import { collisions, projectFingerprint } from './admission.mjs'
import { planInserts } from './insert.mjs'
import { publicData } from '../guide/cloud.js'
import { info } from '../guide/info.js'
import { statusFor } from '../guide/status.js'
import { publicImage, isJunkImgUrl, SKIP_IMG_RE } from '../src/imgcheck.js'
import { day, shanghai } from './store.mjs'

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
