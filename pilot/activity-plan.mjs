// B7 使用冻结稿重跑准入和匹配。识别结果、匹配建议、执行端授权分开输入。
import { isDeepStrictEqual as equal } from 'node:util'
import { checkedSnapshot, clean, iso } from './calendar.mjs'
import { sceneEvidence, primaryLink } from './collection-migration.mjs'
import { snapshotCounts } from './collection-snapshot.mjs'
import { assemble } from './discover.mjs'
import { publicImage } from '../src/imgcheck.js'
import { planAdmissions, licensedParty, onHold } from './admission.mjs'
import { makeInput } from './intake.mjs'
import { deriveVerification } from './evidence.mjs'
import { bodyInput, bodyScenes, verifiedBody } from './recognition-protocol.mjs'
import { collectIncoming, planActivities, offerKeys, compatibleParty } from './match-activity.mjs'
import { resolveEntity, normalizeName, entityKey, canonicalEntityName } from './entities.mjs'
import { ROLES } from './collection-schema.mjs'
import { day, hash, revision, shanghai, urlKey } from './store.mjs'
import { REVIEW_KIND, REVIEW_STATUSES, checkReviewPlan, reviewBindings } from './item-review.mjs'

export const PLAN_KIND='collection-change-plan'
export const RIGHTS=['baseInsert','baseUpdate','relations','products','extensions','a6']
export const MAIN_FIELDS=['brand','ip_name','region','start_date','end_date','image_url']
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
          scene.type!=='collab' || new Set(parties.map(p=>entityKey(p.name))).size<2))
      throw Error('逐场审核、角色或片段依据不足')
    const name=role=>parties.find(p=>p.role===role)?.name??null
    const base={title:doc.title,brand:name('brand'),ip_name:name('ip'),url,source:doc.publisher,pub_date:doc.date,
      region:scene.market,category:'other',brand_track:null,collab_type:scene.type,start_date:null,end_date:null,
      date_source:null,phase:null,image_url:null,tier:'archive',product:null,also_urls:null,also_sources:null,completeness:license?3:5}
    return {docId:doc.docId,url,fragmentId:section.fragmentId,version:revision(doc),doc,scene,date:doc.date,
      admitted:true,base,quotes,reviewed:true}
  })
}

function boundCover(proof,doc,now) {
  const {cover,url}=proof
  return !!cover && !proof.offline && !proof.articleChanged && !cover.offline &&
    doc?.url===url && doc.fragmentId===proof.fragmentId && cover.fragmentId===proof.fragmentId && !doc.conflict && verifiedBody(doc.recognition) && revision(doc)===proof.version &&
    (!proof.selection || !doc.fragmentId && !!doc.photoDigest && cover.photoDigest===doc.photoDigest && Number.isSafeInteger(cover.position) && cover.position>0) &&
    cover.article===url && cover.sameEvent===true && publicImage(cover.url) && cover.url.startsWith('https://') &&
    /^[a-f0-9]{64}$/.test(cover.sha256) && Date.parse(cover.checkedAt)<=now && shanghai(cover.checkedAt)===shanghai(now) &&
    proof.candidates?.some(c=>c.url===cover.url && c.sha256===cover.sha256 && c.sameEvent===true &&
      c.checkedAt===cover.checkedAt && (!proof.selection || c.kind==='article') && (cover.basis!=='reported-lead' || c.kind==='article' && doc.lead===c.url))
}

function recompute({before,batch,raw,evidence,scan,checks,recognition,pin,queue,covers,decisions,approvals,now}) {
  if (raw?.batch!==batch || evidence?.batch!==batch || !Array.isArray(raw.items) || !Array.isArray(evidence.items))
    throw Error('缺少冻结原始输入或证据')
  if (!batch.startsWith(shanghai(now)+'-') || /-trial/i.test(batch)) throw Error('批次异常')
  if (evidence.kind==='reviewed-scenes' && !scan) {
    const units=reviewedIncoming({batch,raw,evidence,approvals,now})
    return {...planActivities(units,before,{now,batch}),units}
  }
  // 自动采集必须绑定本批识别结果、队列和封签。
  if (scan?.batch!==batch ||
      scan.local!==false || scan.source!==hash({before,raw}) || !Array.isArray(covers) ||
      !recognition || !queue || !equal(pin,{source:hash(scan),result:hash(recognition),queue:hash(queue)}))
    throw Error('批次、识别或冻结版本不符')
  const {pool}=assemble(raw,before,checks,now,{native:scan.native,recognition})
  for (const row of pool.proposed) {
    const proof=covers.find(c=>c.stage==='new' && c.url===row.url && c.fragmentId===row.fragmentId)
    if (proof?.offline || proof?.cover?.offline) throw Error('离线封面不能签发计划')
    if (proof?.cover && !boundCover(proof,pool.items.find(x=>x.url===row.url && x.fragmentId===row.fragmentId),now)) throw Error('封面与本批原文或实测候选不符')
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
  const units=collectIncoming({input,admission,before,checks})
  const result=planActivities(units,before,{now,batch})
  for (const u of units) {
    const doc=input.items.find(d=>d.url===u.url && (!d.recognition?.sections ||
      d.recognition.results[0].fragmentId===u.fragmentId))
    if (revision(doc)!==u.version || u.docId!==u.scene.docId || u.fragmentId!==(u.scene.fragmentId??'s1'))
      throw Error('原稿、版本、片段不符')
    if (u.admitted || u.skipReason==='重复或同组合待比') {
      u.quotes=sceneEvidence({...doc,docId:u.docId,sections:(doc.recognition.sections??[u.fragmentId]).map(fragmentId=>({fragmentId}))},u.scene).quotes
    }
    u.doc=doc
  }
  return {...result,units,pool}
}

// 未核实的商品仍在私有计划保留全部版本、原句和冲突值。独立审核绑定到完整商品及批次。
export function productDecision(change,{batch,permissions,approvals=[],units}) {
  const products=[],pending=[]
  for (const p of change.products) {
    const refs=p.sources.map(s=>units.find(u=>key(u)===key(s)))
    const review=approvals.find(a=>a.batch===batch && a.approved===true && equal(a.product,p))
    const supported=refs.length && refs.every(u=>u?.scene.products.some(v=>
      normalizeName(v.name)===normalizeName(p.name) &&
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

// 同批新实体先定唯一规范名。entity_id 只由角色+身份键+范围决定，同一实体的多种写法
// 会落到同一个 ID；若各自保留自己的 canonical_name，受信函数的关系一致性守卫会整批回滚。
// 规则：库内已有实体优先复用；库外新实体按「先短后长、同长码点升序」选代表写法，
// 与输入顺序无关，其余写法全部保留为已核别名。角色歧义、独立 scope、库内同键旧 ID 仍走既有隔离。
function batchEntities({changes,units,before,reviewed}) {
  const r=before.relations, known=new Set(r.entities.map(e=>e.entity_id)), groups=new Map()
  for (const change of changes) {
    if (!['create','split','append'].includes(change.kind)) continue
    if (reviewed && reviewed.get(change.key)?.status!=='PASS') continue
    for (const s of change.sources) {
      const u=units.find(x=>key(x)===key(s))
      for (const part of u?.scene?.participants??[]) {
        if (!clean(part.name) || !ROLES.includes(part.role) || part.role==='unknown') continue
        // 身份键与 resolveEntity 的 targetKey 同口径：先过词典规范名，再归一写法。
        const id=entityKey(canonicalEntityName(part.role,part.name))
        if (id.length<2) continue
        const gk=JSON.stringify([part.role,id])
        if (!groups.has(gk)) groups.set(gk,{role:part.role,key:id,names:new Set()})
        groups.get(gk).names.add(part.name)
      }
    }
  }
  const entities=[],entity_aliases=[]
  for (const g of groups.values()) {
    const names=[...g.names]
    const resolved=names.map(name=>resolveEntity({name,role:g.role},r,{verified:true}))
    // 任一写法已解析到库内实体，或存在解析不出的写法，或库内同角色同范围已有同键实体：都不抢建。
    if (resolved.some(x=>!x.entity || known.has(x.entity.entity_id)) ||
        r.entities.some(e=>e.kind===g.role && (e.scope??'')==='' && entityKey(e.canonical_name)===g.key)) continue
    // 各写法本来就解析到同一条实体记录（例如词典已有规范名）→ 不干预。
    if (new Set(resolved.map(x=>x.entity.canonical_name)).size===1) continue
    const canonical=[...names].sort((a,b)=>a.length-b.length || (a<b?-1:a>b?1:0))[0]
    const entity_id=hash([g.role,g.key,''])
    entities.push({entity_id,canonical_name:canonical,kind:g.role,scope:''})
    for (const name of names)
      entity_aliases.push({entity_id,alias:name,normalized:normalizeName(name),scope:'',origin:'review',state:'approved'})
  }
  return {entities:[...r.entities,...entities],entity_aliases:[...r.entity_aliases,...entity_aliases]}
}

// 存量参与方关系缺失时，按主表已有 brand/ip_name 及同场已核来源补齐关系主体；
// 已有关系不改写，也不把旧记录之外的人物/机构扩成新的核心参与方。
function missingRelations({main,storedRows,parties,rel}) {
  const stored=storedRows.map(x=>({name:x.original_name,entity_id:x.entity_id,role:x.role}))
  const covered=p=>stored.some(sp=>compatibleParty(sp,p))
  const chosen=[],used=new Set()
  const pick=(name,role)=>resolveEntity({name,role},rel,{verified:true})
  const push=(name,role,incoming)=>{
    if(chosen.some(c=>compatibleParty(c,{name}))) return
    const fixed=pick(name,role)
    chosen.push({...fixed,name,role})
  }
  for (const [field,role] of [['brand','brand'],['ip_name','ip']]) {
    const existing=main?.[field]
    if (typeof existing!=='string'||!existing.trim()) continue
    if (covered({name:existing})) continue
    const incoming=parties.find(p=>!used.has(p)&&compatibleParty(p,{name:existing}))
    if (incoming) {
      used.add(incoming)
      const name=[incoming.name,existing].sort((a,b)=>normalizeName(a).length-normalizeName(b).length||a.localeCompare(b))[0]
      push(name,incoming.role,incoming)
    } else push(existing,role)
  }
  // 主表仍空的对应主体位，可由同场已核来源补入；主表已有双方时不再扩充第三方。
  if (!main?.brand) for (const p of parties) if (!used.has(p)&&['brand','organization'].includes(p.role)&&!covered(p)) { used.add(p); push(p.name,p.role,p) }
  if (!main?.ip_name) for (const p of parties) if (!used.has(p)&&['ip','character'].includes(p.role)&&!covered(p)) { used.add(p); push(p.name,p.role,p) }
  return chosen
}

function operation(change,ctx) {
  const {before,units,permissions:p,batch,decisions}=ctx
  const {kind,target,basis:allBasis}=change, r=before.relations, rel=ctx.relations??r
  const adding=kind==='create'||kind==='split'
  if (!adding && kind!=='append') return '待核或不支持的变更'
  if (!p.relations || !(adding?p.baseInsert:p.baseUpdate)) return '权限不足，仅保留建议'
  const main=before.items.find(x=>x.id===target),activity=r.collection_activities.find(x=>x.collab_id===target)
  if (!adding && (!main || !activity || before.details.some(d=>d.collab_id===target && (d.state==='withheld'||d.guide.length))))
    return '缺少目标、已撤回或有攻略绑定'
  const initial=change.sources.map(s=>units.find(u=>key(u)===key(s)))
  if (!initial.length || initial.length!==allBasis.length || initial.some(u=>!u?.base ||
      !allBasis.some(b=>key(b)===key(u) && b.docId===u.docId && b.decision===({append:'same',create:'new',split:'distinct'})[kind]) ||
      !u.reviewed && !verifiedBody(u.doc.recognition) ||
      u.scene.market!==u.base.region ||
      decisions?.items?.some(d=>d.url===u.url && ['跳过','撤回'].includes(d.action)))) return '缺可信依据、版本或片段'
  const primary=initial[0]
  // 同场多来源：以覆盖全部主体的完整报道为准，主体是其子集的简讯可作补充来源。
  // 互不覆盖的报道属实质冲突：只隔离冲突来源；若被隔离的报道反而比主稿更完整，整场待核，不强制合并。
  const resolved=initial.map(u=>({u,parties:u.scene.participants.map(part=>({...part,...resolveEntity(part,rel,{verified:true})}))}))
  const idsOf=x=>x.parties.map(p=>p.entity?.entity_id).sort()
  const union=[...new Set(resolved.flatMap(idsOf))].sort()
  const anchor=resolved.find(x=>equal(idsOf(x),union))??resolved[0]
  const parties=anchor.parties, ids=idsOf(anchor)
  const kept=resolved.filter(x=>idsOf(x).every(id=>ids.includes(id)))
  const dropped=resolved.filter(x=>!kept.includes(x))
  if (dropped.some(x=>ids.length<idsOf(x).length && ids.every(id=>idsOf(x).includes(id))))
    return '同场来源主体互不覆盖，待核'
  const selected=kept.map(x=>x.u)
  const basis=allBasis.filter(b=>selected.some(u=>key(b)===key(u)))
  const isolated=dropped.map(x=>({url:x.u.url,version:x.u.version,fragmentId:x.u.fragmentId,reason:'主体与同场完整报道冲突'}))
  if (selected.some(u=>u.peer && !selected.some(v=>key(v)===key(u.peer)))) return '缺可信依据、版本或片段'
  // 只补来源时不改已有关系。存量关系残缺或本批报道少提主体仍可追加，两侧各自多出主体才算冲突。
  // 已入库的主体与本次报道写法不同但属同一主体身份族（中英文/续作数字/作品副标题）不算冲突。
  const storedRows=!adding?r.collab_participants.filter(x=>x.collab_id===target):[]
  const stored=storedRows.map(x=>x.entity_id)
  // 存量参与方关系为空或不完整时，追加来源同时补入缺失主体关系；已有关系与角色不改写。
  const maxPosition=storedRows.reduce((n,x)=>Math.max(n,Number(x.position)||0),0)
  const missingParties=adding?[]:missingRelations({main,storedRows,parties:anchor.parties,rel})
    .map((p,i)=>({...p,position:maxPosition+i+1}))
  const storedNames=storedRows.map(x=>({name:x.original_name,entity_id:x.entity_id}))
  const aliasCovered=storedRows.length>0 &&
    storedRows.every(sp=>anchor.parties.some(p=>compatibleParty({name:sp.original_name,entity_id:sp.entity_id},p))) &&
    anchor.parties.every(p=>storedRows.some(sp=>compatibleParty({name:sp.original_name,entity_id:sp.entity_id},p)))
  const storedConflict=stored.length>0 && stored.some(id=>!ids.includes(id)) && ids.some(id=>!stored.includes(id)) && !aliasCovered
  if (ids.includes(undefined) || new Set(ids).size!==ids.length ||
      (primary.base.collab_type==='licensing'?!licensedParty(primary.scene):
        parties.length<2 || anchor.u.scene.type!=='collab') || storedConflict)
    return '参与方身份或角色不符'
  const data={...change.filled}
  // 同场多张已核图优先主稿，缺主稿图且其他来源不一致时留空。
  const photos=selected.filter(u=>u.base.image_url)
  delete data.image_url
  if (photos.length && !change.conflicts.length && !main?.image_url && (adding || !before.details.some(d=>d.collab_id===target)) &&
      (primary.base.image_url || new Set(photos.map(u=>u.base.image_url)).size===1))
    data.image_url=primary.base.image_url || photos[0].base.image_url
  for (const k of ['theme','wave','market','start_date','end_date','region','brand','ip_name']) {
    const values=selected.map(u=>k==='theme'?u.scene.theme?.text:u.scene[k]??u.base[k])
      .filter(v=>v && (!['market','region'].includes(k) || v!=='unknown'))
    const key=v=>['brand','ip_name'].includes(k)?entityKey(v):v
    const facts=new Set(values.map(key))
    if (['theme','wave','market'].includes(k)) {
      const current=!adding?(k==='theme'?activity.theme:k==='market'?activity.market:activity.wave):null
      // 存量已确认的场次身份与来源冲突才阻断；存量字段为空时，多来源对可选主题的不同措辞
      // 不阻断已确认的来源追加，只不写入该可选字段，避免整场被拒。
      if (current && facts.size && (facts.size>1 || !facts.has(current))) return '场次身份冲突'
      if (!adding && facts.size>1 && !current) {
        delete data[k]
        continue
      }
      if (adding && facts.size>1) return '场次身份冲突'
    }
    if (['market','region'].includes(k) && facts.size===1) data[k]=values[0]
    else if (['brand','ip_name'].includes(k)) {
      // 写法差异已按实体身份键归一，不视为场次冲突；保留归一名。
      if (facts.size>1) delete data[k]
      else if (facts.size===1 && typeof data[k]!=='string') data[k]=values[0]
    } else if (['start_date','end_date'].includes(k)) {
      // 同场多个已独立核实的来源中，采纳唯一可靠日期；冲突日期隔离不写，主稿缺日期时由同场合格来源补足。
      if (facts.size===1) data[k]=values[0]
      else delete data[k]
    } else if (facts.size>1 || facts.size && !facts.has(data[k])) delete data[k]
  }
  if (change.paused?.dates) { delete data.start_date; delete data.end_date }
  const activity_key=adding?'v2:'+hash(change.key):activity.activity_key
  // 原生组装拆分存量稿时已定位并排除旧场。改稿可复用旧场原来的句子编号，
  // 同版同片段及其他活动占用的片段仍不能重复建档。
  const sameUrlSources=r.collab_sources.filter(x=>urlKey(x.original_url)===urlKey(primary.url))
  const sections=primary.doc?.recognition?.sections
  const linkedId=ctx.scan?.native && before.items.find(x=>x.url===primary.url)?.id
  const sourceId=hash([urlKey(primary.url,true),primary.version])
  const sceneSplit=!!primary.fragmentId && Array.isArray(sections) && sections.length>1 &&
    sections.includes(primary.fragmentId) &&
    !sameUrlSources.some(x=>x.fragment_id===primary.fragmentId && (x.source_id===sourceId || x.collab_id!==linkedId)) &&
    sameUrlSources.every(x=>x.fragment_id!=='document'? /^s\d+$/.test(x.fragment_id): true)
  if (adding && (r.collection_activities.some(x=>x.activity_key===activity_key) ||
      sameUrlSources.length&&!sceneSplit)) return '主网址或场次已存在，禁止绕行'
  const sources=selected.map(u=>{
    const normalized_url=urlKey(u.url,true),offers=offerKeys(u.scene)
    return {source_id:hash([normalized_url,u.version]),version:u.version,normalized_url,fragment_id:u.fragmentId,
      doc_id:u.docId,original_url:u.url,publisher:u.base.source,published_on:u.date,
      checked_at:new Date(u.doc.checkedAt).toISOString().replace(/0+Z$/,'Z').replace(/\.?Z$/,'+00:00'),
      evidence:{...(u.peer?{peer:u.peer}:{}),quotes:u.quotes,marketEvidence:u.scene.marketEvidence??[],
        ...(u.base.image_url?{image:u.base.image_url}:{}),
        basis:basis.find(b=>key(b)===key(u)),conflicts:u.scene.conflicts,...(offers.length?{offers}:{}),
        ...(u.scene.publisherRelation?{publisherRelation:u.scene.publisherRelation}:{}),
        ...(u.scene.contextParties?.length?{contextParties:u.scene.contextParties}:{})}}
  })
  const {products,pending}=productDecision(change,ctx)
  const next=adding?{...primary.base,region:data.region??primary.base.region,
    ...(typeof data.brand==='string'?{brand:data.brand}:{}),
    ...(typeof data.ip_name==='string'?{ip_name:data.ip_name}:{}),
    image_url:data.image_url??null,fingerprint:activity_key,start_date:data.start_date??null,end_date:data.end_date??null}:
    filled(MAIN_FIELDS,main,data)
  if (adding && !licensedParty(primary.scene) && !parties.some(p=>p.role==='ip')) next.ip_name=null
  if (adding && !next.start_date && !next.end_date) {
    // 已核官宣未定档的预告保留 admission 给出的 upcoming，供日历「即将上新」展示；无日期的其余状态仍清空。
    if (next.phase!=='upcoming') next.phase=null
    next.date_source=null
  }
  if (adding && (next.start_date || next.end_date)) {
    if (!next.date_source) next.date_source=selected.map(u=>u.base?.date_source).find(Boolean) ?? null
    if (!next.phase && next.start_date && next.start_date > shanghai(ctx.now)) next.phase='upcoming'
  }
  const extra=adding?{activity_key,parent_id:change.parent,theme:data.theme??null,wave:data.wave??null,market:data.market,revision:1}:
    {...filled(ACTIVITY_FIELDS,activity,data),revision:activity.revision+1}
  const operation_id=hash([batch,kind,activity_key,change.sources])
  return {operation_id,batch,kind,target:adding?{activity_key}:{collab_id:target,activity_key},
    expected:{main:main??null,activity:activity??null,revision:activity?.revision??null,sourceAbsent:true},
    whitelist:['collabs','collection_activities','sources','collab_sources','collection_operations',
      ...(adding||missingParties.length?['entities','entity_aliases','collab_participants']:[]),
      ...(products.length?['collab_products']:[])],
    whitelistByTable:{main:Object.keys(next),activity:Object.keys(extra)},
    after:{main:next,activity:extra,participants:adding?parties:missingParties,sources,products},
    ...(isolated.length?{isolated}:{}),
    source:sources[0],sources,basis,pending,conflicts:change.conflicts,paused:change.paused??null}
}
// 同一主稿二次补图复用已有来源绑定。只允许同版原文或迁移时无版本的主链接。
function fillCovers(operations,{before,batch,covers,raw,scan,decisions},permissions,now,pool) {
  if (!scan?.native || !permissions.baseUpdate || !permissions.relations) return
  const r=before.relations
  for (const proof of covers) {
    const {id,url,cover}=proof
    const article=pool.items.find(x=>x.url===url)
    if (proof.stage!=='gap' || !boundCover(proof,article,now)) continue
    const [scene]=article.recognition.results
    const ids=scene.participants.map(p=>resolveEntity(p,r,{verified:true}).entity?.entity_id).sort()
    if (scene.conflicts?.length || !equal(ids,r.collab_participants.filter(p=>p.collab_id===id).map(p=>p.entity_id).sort())) continue
    const main=before.items.find(x=>x.id===id && x.url===url)
    const activity=r.collection_activities.find(x=>x.collab_id===id)
    const docs=raw.items.filter(x=>x.url===url),doc=docs[0]
    if (!activity || !main || main.image_url!==null || main.end_date && main.end_date<shanghai(now) ||
        before.details.some(d=>d.collab_id===id) || decisions?.items?.some(d=>d.url===url && ['跳过','撤回'].includes(d.action)) ||
        docs.length!==1 || !doc.public || !doc.body || doc.title!==main.title || doc.date!==main.pub_date ||
        doc.truncated || doc.snippet || onHold(doc) || revision(doc)!==proof.version ||
        r.collection_operations.some(x=>x.collab_id===id && x.changes?.kind==='rollback')) continue
    const links=r.collab_sources.filter(x=>x.original_url===url)
    const link=links[0]
    if (links.length!==1 || link.collab_id!==id ||
        !r.sources.some(s=>s.source_id===link.source_id && [proof.version,'legacy:unknown'].includes(s.version))) continue
    const basis={url,version:proof.version,fragmentId:link.fragment_id,decision:'cover',cover}
    const append=operations.find(o=>o.target.collab_id===id)
    if (append) {
      if (append.after.main.image_url || append.conflicts.length) continue
      append.after.main.image_url=cover.url
      append.whitelistByTable.main.push('image_url')
      append.basis.push(basis)
      continue
    }
    operations.push({operation_id:hash([batch,id,basis]),batch,kind:'append',target:{collab_id:id,activity_key:activity.activity_key},
      expected:{main,activity,revision:activity.revision,sourceAbsent:false},
      whitelist:['collabs','collection_activities','collection_operations'],
      whitelistByTable:{main:['image_url'],activity:['revision']},
      after:{main:{image_url:cover.url},activity:{revision:activity.revision+1},participants:[],sources:[],products:[]},
      source:link,sources:[],basis:[basis],pending:[],conflicts:[],paused:null})
  }
}
function frozenHashes(args) {
  return Object.fromEntries(['raw','evidence','matches','changes','scan','checks','recognition','pin','queue','covers','decisions','approvals','review']
    .map(k=>[k,hash(args[k]??null)]))
}

// 逐项审核清单只接受当前材料与独立复算一致的版本；缺项或状态非法一律停止，不猜测放行。
function reviewMap(args) {
  const review=args.review
  checkReviewPlan(review)
  if (review.kind!==REVIEW_KIND || review.batch!==args.batch) throw Error('逐项审核清单批次或类型不符')
  if (!equal(review.bindings,reviewBindings(args))) throw Error('逐项审核清单与冻结材料不符')
  if (!Array.isArray(review.items) || !review.summary) throw Error('逐项审核清单格式异常')
  const map=new Map()
  for (const item of review.items) {
    if (!item || typeof item.key!=='string' || !REVIEW_STATUSES.includes(item.status) || typeof item.code!=='string')
      throw Error('逐项审核项格式异常')
    if (map.has(item.key)) throw Error('逐项审核项重复')
    map.set(item.key,item)
  }
  return map
}
export function buildChangePlan(args) {
  const {before,batch,matches,changes,now=Date.now(),expiresAt}=args
  management(before,now)
  const result=recompute({...args,now})
  if (!equal(json(result.matches),matches) || !equal(json(result.changes),changes)) throw Error('B6 匹配、变更或依据与独立复算不符')
  const permissions=Object.fromEntries(RIGHTS.map(k=>[k,args.permissions?.[k]===true]))
  const reviewed=args.review==null?null:reviewMap(args)
  // 冻结前先统一本批新实体的规范记录，避免同 ID 不同内容在受信事务里整批回滚。
  const relations={...before.relations,...batchEntities({changes,units:result.units,before,reviewed})}
  const operations=[],skipped=[]
  for (const change of changes) {
    // 逐项隔离：仅 PASS 的候选变更进入正式操作；HOLD/REJECT 与缺审核项单独记入跳过清单。
    if (reviewed && ['create','split','append'].includes(change.kind)) {
      const verdict=reviewed.get(change.key)
      if (!verdict) {skipped.push({key:change.key,reason:'缺逐项审核结果，暂停入库'});continue}
      if (verdict.status!=='PASS') {
        skipped.push({key:change.key,reason:'逐项审核 '+verdict.status+'：'+verdict.reason,
          review:{status:verdict.status,code:verdict.code}})
        continue
      }
    }
    const op=operation(change,{...args,permissions,units:result.units,relations})
    if (typeof op==='string') skipped.push({key:change.key,reason:op})
    else operations.push(op)
  }
  fillCovers(operations,args,permissions,now,result.pool)
  const enabled=permissions.relations && (permissions.baseInsert || permissions.baseUpdate)
  const ready=enabled && (operations.length>0 || !changes.length)
  return seal(json({schemaVersion:2,kind:PLAN_KIND,status:ready?'ready':'blocked',executable:ready,batch,
    createdAt:new Date(now).toISOString(),expiresAt:expiresAt??new Date(now+86400000).toISOString(),
    permissions,baseline:{readAt:before.readAt,digest:before.digest,counts:before.counts},frozen:frozenHashes(args),
    ...(reviewed?{review:{digest:args.review.digest,summary:args.review.summary}}:{}),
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
