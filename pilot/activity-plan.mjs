// B7 使用冻结稿重跑准入和匹配。识别结果、匹配建议、执行端授权分开输入。
import { isDeepStrictEqual as equal } from 'node:util'
import { checkedSnapshot, clean, iso } from './calendar.mjs'
import { sceneEvidence, primaryLink } from './collection-migration.mjs'
import { snapshotCounts } from './collection-snapshot.mjs'
import { assemble } from './discover.mjs'
import { planAdmissions, evaluate } from './admission.mjs'
import { makeInput } from './intake.mjs'
import { deriveVerification } from './evidence.mjs'
import { bodyInput, bodyScenes } from './recognition-protocol.mjs'
import { collectIncoming, planActivities } from './match-activity.mjs'
import { resolveEntity, normalizeName } from './entities.mjs'
import { day, hash, revision, shanghai, urlKey } from './store.mjs'

export const PLAN_KIND='collection-change-plan'
export const RIGHTS=['baseInsert','baseUpdate','relations','products','extensions','a6']
export const MAIN_FIELDS=['brand','ip_name','region','start_date','end_date']
export const ACTIVITY_FIELDS=['theme','wave','market']
const json=x=>JSON.parse(JSON.stringify(x))
const key=x=>JSON.stringify([x.url,x.version,x.fragmentId])
export const seal=value=>({...value,digest:hash(value)})
export function checkSeal(value) {
  const {digest,...data}=value??{}
  if (!digest || hash(data)!==digest) throw Error('变更计划摘要不符')
}
export function management(s,now) {
  if (s?.schemaVersion!==2 || s.access!=='management' || s.local || !s.detailsAvailable)
    throw Error('需要完整 v2 管理快照，不能使用匿名或旧快照')
  checkedSnapshot(s,now,{collection:true})
  // 只支持 B5 在同一事务内整表导出，不能用分页中的一段冒充完整快照。
  if (Object.keys(s).some(k=>!['schemaVersion','access','readAt','items','detailsAvailable','details','relations','counts','digest'].includes(k)) ||
      !equal(s.counts,snapshotCounts(s)) || s.items.some(x=>!Object.hasOwn(x,'tier')) ||
      s.relations.collection_activities.some(a=>!a.activity_key || !Number.isSafeInteger(a.revision) || a.revision<1 || a.parent_id===a.collab_id) ||
      s.relations.sources.some(x=>!x.version?.trim() || !x.normalized_url || x.source_id!==hash([x.normalized_url,x.version])) ||
      s.relations.collab_sources.some(x=>!x.doc_id || !x.fragment_id || !x.evidence ||
        !s.relations.sources.some(v=>v.source_id===x.source_id && v.normalized_url===urlKey(x.original_url,true))))
    throw Error('分页、版本、引用或管理列不完整')
}

// B5 的逐场独立审核可保留同一网址的多个历史版本。审核决定由执行方另行提供。
export function reviewedIncoming({batch,raw,evidence,approvals=[],now}) {
  if (raw.items.length!==evidence.items.length) throw Error('逐场原稿缺件')
  return raw.items.map((doc,i)=>{
    const scene=evidence.items[i],{section,quotes}=sceneEvidence(doc,scene)
    const url=primaryLink(doc,section,quotes)
    const approval=approvals.find(x=>x.kind==='decision' && x.batch===batch && x.basis===hash([doc,scene]))
    const license=scene.type==='licensing',parties=scene.participants
    if (!url || approval?.approved!==true || !clean(approval.activity) ||
        !iso(doc.checkedAt) || Date.parse(doc.checkedAt)>now || shanghai(doc.checkedAt)!==shanghai(now) ||
        !day(doc.date) || doc.date>shanghai(now) || !clean(doc.title,300) || !clean(doc.publisher) ||
        !scene.issuer || !['claimed','reported'].includes(scene.announcement) || !scene.marketEvidence?.length ||
        !['cn','overseas'].includes(scene.market) || parties.some(p=>!clean(p.name) || p.role==='unknown') ||
        (license?approval.licensed!==true || scene.announcement!=='claimed' || parties.length!==1 || parties[0].role!=='ip':
          scene.type!=='collab' || new Set(parties.map(p=>normalizeName(p.name))).size<2))
      throw Error('逐场审核、角色或片段依据不足')
    const name=role=>parties.find(p=>p.role===role)?.name??null
    const base={title:doc.title,brand:name('brand'),ip_name:name('ip'),url,source:doc.publisher,pub_date:doc.date,
      region:scene.market,category:'other',brand_track:null,collab_type:scene.type,start_date:null,end_date:null,
      date_source:null,phase:null,image_url:null,tier:'archive',product:null,also_urls:null,also_sources:null,completeness:license?3:5}
    return {docId:doc.docId,url,fragmentId:section.fragmentId,version:revision(doc),doc,scene,date:doc.date,
      admitted:true,base,reviewed:true}
  })
}

function recompute({before,batch,raw,evidence,scan,checks,recognition,pin,queue,covers,decisions,approvals,now}) {
  if (raw?.batch!==batch || evidence?.batch!==batch || !Array.isArray(raw.items) || !Array.isArray(evidence.items))
    throw Error('缺少冻结原始输入或证据')
  if (!batch.startsWith(shanghai(now)+'-') || /-trial/i.test(batch)) throw Error('批次异常')
  if (evidence.kind==='reviewed-scenes' && !scan) {
    const units=reviewedIncoming({batch,raw,evidence,approvals,now})
    return {...planActivities(units,before,{now,batch}),units}
  }
  // 免费模式不产生识别三件套；三者须同时缺席或同时齐备且钉住一致，不允许半套冒充。
  const hasRecognition = recognition != null || pin != null || queue != null
  if (scan?.batch!==batch ||
      scan.local!==false || scan.source!==hash({before,raw}) || !Array.isArray(covers) ||
      hasRecognition && (!recognition || !queue || !equal(pin,{source:hash(scan),result:hash(recognition),queue:hash(queue)})))
    throw Error('批次、识别或冻结版本不符')
  const {pool}=assemble(raw,before,checks,now,{native:scan.native,recognition})
  for (const row of pool.proposed) {
    const proof=covers.find(c=>c.stage==='new' && c.url===row.url)
    if (proof?.offline || proof?.cover?.offline) throw Error('离线封面不能签发计划')
    if (proof?.articleChanged) row.conflict=true
    row.cover=proof?.cover??null
  }
  const admission=planAdmissions(before,pool,now),input=makeInput(pool,before,now)
  const candidates=input.items.filter(x=>bodyScenes(x.recognition))
    .map(x=>({url:x.url,date:x.date,...x.recognition,sentences:bodyInput(x).sentences}))
  if (!equal(json(candidates),evidence.candidates??[]) ||
      !equal(json(candidates.map(c=>deriveVerification(c,admission))),evidence.verification??[]))
    throw Error('原稿版本、原句或核验依据不符')
  if (decisions && (decisions.batch!==batch || decisions.inputHash!==evidence.inputHash)) throw Error('审批批次不符')
  const units=collectIncoming({input,admission,pool})
  const result=planActivities(units,before,{now,batch})
  const docs=new Map(input.items.map(d=>[d.url,d]))
  for (const u of units) {
    const doc=docs.get(u.url)
    if (revision(doc)!==u.version || u.docId!==u.scene.docId || u.fragmentId!==(u.scene.fragmentId??'s1'))
      throw Error('原稿、版本、片段不符')
    if (u.admitted || u.skipReason==='重复或同组合待比') {
      sceneEvidence({...doc,docId:u.docId,sections:[{fragmentId:u.fragmentId}]},u.scene)
    }
    if (!u.admitted && u.skipReason==='重复或同组合待比') {
      // 旧查重发生在 evaluate 之后。只为同场追加或明确分场复取该次核准的字段。
      const candidate=pool.proposed.find(x=>x.url===u.url)
      u.base=evaluatedBase(candidate,pool,now)
    }
    u.doc=doc
  }
  return {...result,units}
}

function evaluatedBase(candidate,pool,now) {
  return candidate && evaluate(candidate,pool.items.filter(x=>x.url===candidate.url),now).base
}

// 未核实的商品仍在私有计划保留全部版本、原句和冲突值。独立审核绑定到完整商品及批次。
export function productDecision(change,{batch,permissions,approvals=[],units}) {
  const products=[],pending=[]
  for (const p of change.products) {
    const refs=p.sources.map(s=>units.find(u=>key(u)===key(s)))
    const review=approvals.find(a=>a.batch===batch && a.approved===true && equal(a.product,p))
    const supported=refs.length && refs.every(u=>u?.scene.products.some(v=>
      normalizeName(v.name)===p.name &&
      ['priceText','method','channel'].every(k=>(v[k]??null)===p[k]) &&
      equal([...(v.limits??[])].sort(),p.limits) && equal(v.refs,p.refs) &&
      [v.name,v.priceText,v.channel,v.method,...(v.limits??[])].filter(Boolean)
        .every(value=>v.refs.some(i=>bodyInput(u.doc).sentences[i-1]?.[1].includes(value)))))
    if (!permissions.products || !review || p.pending?.length || p.scopeUnclear || p.conflicts?.length ||
        change.conflicts.length || !supported) pending.push(p)
    else products.push(p)
  }
  return {products,pending}
}

const filled=(fields,old,values)=>Object.fromEntries(fields.filter(k=>old[k]==null && typeof values[k]==='string' && values[k].trim()).map(k=>[k,values[k]]))
// bindResult 对新响应和缓存逐篇重验原句。失败时即使保留了部分线索，也不能签发写入。
function verifiedBody(body) {
  return ['recognized','cached'].includes(body?.status) && Array.isArray(body.results) &&
    body.results.length>0 && !body.partial && !body.reason
}
function operation(change,ctx) {
  const {before,units,permissions:p,batch,decisions}=ctx
  const {kind,target,basis}=change, r=before.relations
  const adding=kind==='create'||kind==='split'
  if (!adding && kind!=='append') return '待核或不支持的变更'
  if (!p.relations || !(adding?p.baseInsert:p.baseUpdate)) return '权限不足，仅保留建议'
  const main=before.items.find(x=>x.id===target),activity=r.collection_activities.find(x=>x.collab_id===target)
  if (!adding && (!main || !activity || before.details.some(d=>d.collab_id===target && (d.state==='withheld'||d.guide.length))))
    return '缺少目标、已撤回或有攻略绑定'
  const selected=change.sources.map(s=>units.find(u=>key(u)===key(s)))
  if (!selected.length || selected.length!==basis.length || selected.some(u=>!u?.base ||
      !basis.some(b=>key(b)===key(u) && b.docId===u.docId && b.decision===({append:'same',create:'new',split:'distinct'})[kind]) ||
      !u.reviewed && (u.free ? !(u.admitted || u.skipReason==='重复或同组合待比') : !verifiedBody(u.doc.recognition)) ||
      u.scene.market!==u.base.region ||
      decisions?.items?.some(d=>d.url===u.url && ['跳过','撤回'].includes(d.action)))) return '缺可信依据、版本或片段'
  const primary=selected.find(u=>u.url===change.filled.url)??selected[0]
  const parties=primary.scene.participants.map(part=>({...part,...resolveEntity(part,r,{verified:true})}))
  const ids=parties.map(x=>x.entity?.entity_id).sort()
  if (ids.includes(undefined) || new Set(ids).size!==ids.length ||
      (primary.base.collab_type==='licensing'?parties.length!==1 || parties[0].role!=='ip' || primary.scene.type!=='licensing':
        parties.length<2 || primary.scene.type!=='collab') ||
      selected.some(u=>!equal(u.scene.participants.map(x=>resolveEntity(x,r,{verified:true}).entity?.entity_id).sort(),ids)) ||
      !adding && !equal(r.collab_participants.filter(x=>x.collab_id===target).map(x=>x.entity_id).sort(),ids))
    return '参与方身份或角色不符'
  const data={...change.filled}
  for (const k of ['theme','wave','market','start_date','end_date','region','brand','ip_name']) {
    const facts=new Set(selected.map(u=>k==='theme'?u.scene.theme?.text:u.scene[k]??u.base[k]).filter(Boolean))
    if (facts.size>1 && ['theme','wave','market'].includes(k)) return '场次身份冲突'
    if (facts.size>1 || !facts.has(data[k])) delete data[k]
  }
  if (change.paused?.dates) { delete data.start_date; delete data.end_date }
  const activity_key=adding?'v2:'+hash(change.key):activity.activity_key
  if (adding && (r.collection_activities.some(x=>x.activity_key===activity_key) ||
      r.collab_sources.some(x=>urlKey(x.original_url)===urlKey(primary.url)))) return '主网址或场次已存在，禁止绕行'
  const sources=selected.map(u=>{
    const normalized_url=urlKey(u.url,true)
    return {source_id:hash([normalized_url,u.version]),version:u.version,normalized_url,fragment_id:u.fragmentId,
      doc_id:u.docId,original_url:u.url,publisher:u.base.source,published_on:u.date,
      checked_at:new Date(u.doc.checkedAt).toISOString().replace(/0+Z$/,'Z').replace(/\.?Z$/,'+00:00'),
      evidence:{basis:basis.find(b=>key(b)===key(u)),conflicts:u.scene.conflicts}}
  })
  const {products,pending}=productDecision(change,ctx)
  const next=adding?{...primary.base,fingerprint:activity_key,start_date:data.start_date??null,end_date:data.end_date??null}:
    filled(MAIN_FIELDS,main,data)
  if (adding && !next.start_date && !next.end_date) { next.phase=null; next.date_source=null }
  const extra=adding?{activity_key,parent_id:change.parent,theme:data.theme??null,wave:data.wave??null,market:data.market,revision:1}:
    {...filled(ACTIVITY_FIELDS,activity,data),revision:activity.revision+1}
  const operation_id=hash([batch,kind,activity_key,change.sources])
  return {operation_id,batch,kind,target:adding?{activity_key}:{collab_id:target,activity_key},
    expected:{main:main??null,activity:activity??null,revision:activity?.revision??null,sourceAbsent:true},
    whitelist:['collabs','collection_activities','sources','collab_sources','collection_operations',
      ...(adding?['entities','entity_aliases','collab_participants']:[]),...(products.length?['collab_products']:[])],
    whitelistByTable:{main:Object.keys(next),activity:Object.keys(extra)},
    after:{main:next,activity:extra,participants:adding?parties:[],sources,products},
    source:sources[0],sources,basis,pending,conflicts:change.conflicts,paused:change.paused??null}
}
function frozenHashes(args) {
  return Object.fromEntries(['raw','evidence','matches','changes','scan','checks','recognition','pin','queue','covers','decisions','approvals']
    .map(k=>[k,hash(args[k]??null)]))
}
export function buildChangePlan(args) {
  const {before,batch,matches,changes,now=Date.now(),expiresAt}=args
  management(before,now)
  const result=recompute({...args,now})
  if (!equal(json(result.matches),matches) || !equal(json(result.changes),changes)) throw Error('B6 匹配、变更或依据与独立复算不符')
  const permissions=Object.fromEntries(RIGHTS.map(k=>[k,args.permissions?.[k]===true]))
  const operations=[],skipped=[]
  for (const change of changes) {
    const op=operation(change,{...args,permissions,units:result.units})
    if (typeof op==='string') skipped.push({key:change.key,reason:op})
    else operations.push(op)
  }
  const enabled=permissions.relations && (permissions.baseInsert || permissions.baseUpdate)
  const ready=enabled && (operations.length>0 || !changes.length)
  return seal(json({schemaVersion:2,kind:PLAN_KIND,status:ready?'ready':'blocked',executable:ready,batch,
    createdAt:new Date(now).toISOString(),expiresAt:expiresAt??new Date(now+86400000).toISOString(),
    permissions,baseline:{readAt:before.readAt,digest:before.digest,counts:before.counts},frozen:frozenHashes(args),
    operations:operations.sort((a,b)=>a.operation_id.localeCompare(b.operation_id)),skipped}))
}
export function freezeChangePlan(args) {
  try {return buildChangePlan(args)}
  catch (e) {
    return seal({schemaVersion:2,kind:PLAN_KIND,status:'blocked',executable:false,batch:args.batch,
      createdAt:new Date(args.now??Date.now()).toISOString(),reason:e.message,operations:[],skipped:[],frozen:frozenHashes(args)})
  }
}
export function validatePlan(plan,now) {
  checkSeal(plan)
  if (plan.schemaVersion!==2 || plan.kind!==PLAN_KIND || !plan.executable || plan.status!=='ready') throw Error('变更计划不可执行')
  if (!(Date.parse(plan.createdAt)<=now && now<Date.parse(plan.expiresAt)) || !plan.batch.startsWith(shanghai(now)+'-'))
    throw Error('计划过期或时间异常')
}
export function assertFrozenChangePlan(plan,args) {
  checkSeal(plan)
  if (args.batch!==plan.batch || !equal(plan.frozen,frozenHashes(args))) throw Error('冻结变更计划输入已变')
  if (plan.executable) {
    validatePlan(plan,args.now??Date.now())
    const rebuilt=buildChangePlan({...args,now:Date.parse(plan.createdAt)})
    if (!equal(plan,rebuilt)) throw Error('计划或执行权限与独立复算不符')
  }
  return true
}
