// 仅针对调用方提供的本地 PGlite。先读旧库和约束，确认计划未漂移后才增量建表。
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { load } from 'cheerio'
import { fingerprint } from '../src/collect.js'
import { associatedUrls, day, hash, revision, shanghai, urlKey } from './store.mjs'
import { legacyParties, normalizeName, participantKey, resolveEntity } from './entities.mjs'
import { checkedSnapshot, clean, iso } from './calendar.mjs'
import { resolveRefs, validateResult } from './collection-schema.mjs'
import { sentences, ownsParty } from './recognition-protocol.mjs'
import { publicImage } from '../src/imgcheck.js'
import { collectionTables, snapshotCounts, snapshotDigest } from './collection-snapshot.mjs'

const sql=name=>readFileSync(new URL('../db/'+name+'.sql',import.meta.url),'utf8')
const rows=async (tx,query,params=[]) => (await tx.query(query,params)).rows
const records=async (tx,table,order) => (await rows(tx,
  `SELECT to_jsonb(t) AS value FROM public.${table} t ORDER BY ${order}`)).map(r=>r.value)

async function local(db,readOnly,fn,serializable=false) {
  if (!(db instanceof PGlite)) throw Error('仅限本地 PGlite 演练')
  return db.transaction(async tx=>{
    await tx.exec('SET TRANSACTION ISOLATION LEVEL '+(serializable?'SERIALIZABLE':'REPEATABLE READ')+(readOnly?' READ ONLY':'')+
      "; SET LOCAL row_security=off; SET LOCAL TIME ZONE 'UTC'")
    const [user]=await rows(tx,'SELECT rolsuper OR rolbypassrls AS admin FROM pg_roles WHERE rolname=current_user')
    if (!user?.admin) throw Error('需要可核实撤回的管理角色')
    return fn(tx)
  })
}

function links(row,issues) {
  const urls=associatedUrls(row.also_urls)
  const text=row.also_sources?.trim()
  const publishers=!text?[]:text.startsWith('[')?JSON.parse(text):[text]
  const aligned=urls.length===publishers.length && publishers.every(s=>typeof s==='string')
  if (!aligned && publishers.length) issues.push('关联来源数量或格式不符')
  const seen=new Set(),out=[]
  for (const [index,url] of [row.url,...urls].entries()) {
    const normalized=urlKey(url,true),fragment=new URL(url).hash||'document'
    const key=hash([normalized,fragment])
    if (seen.has(key)) { issues.push('重复链接'); continue }
    seen.add(key)
    out.push({url,normalized,fragment,publisher:index?(aligned?publishers[index-1]:null):row.source})
  }
  return out
}

export function legacyRows(items,details,now) {
  const byId=new Map(details.map(d=>[d.collab_id,d]))
  const groups=new Map()
  const plan=items.map(row=>{
    const {id,url,brand,ip_name}=row
    const detail=byId.get(id)
    const parties=legacyParties(row)
    const corrected={...row,date:row.pub_date}
    for (const p of parties.participants) corrected[p.role==='brand'?'brand':'ip_name']=p.entity.canonical_name
    const computed=fingerprint(corrected),issues=[]
    if (parties.reversed) issues.push('写反')
    if (parties.participants.some(p=>p.name!==p.entity.canonical_name)) issues.push('别名')
    if (parties.pending.length) issues.push('身份待核')
    if (parties.participants.length<(row.collab_type==='licensing'?1:2)) issues.push('参与方不足')
    if (row.fingerprint!==computed) issues.push(row.fingerprint==null?'空指纹':'指纹差异')
    if (row.end_date && row.end_date<shanghai(now)) issues.push('已结束')
    if (detail?.state==='withheld') issues.push('扩展撤回')
    if (detail?.guide.length && !detail.import_batch) issues.push('人工攻略')
    const sources=links(row,issues)
    const key=participantKey(parties.participants.map(p=>p.entity))
    for (const group of new Set(['标题:'+row.title,'指纹:'+computed,...(row.fingerprint?['指纹:'+row.fingerprint]:[]),
      ...sources.map(s=>'链接:'+s.normalized+(s.fragment==='document'?'':s.fragment)),...(key?['组合:'+key]:[])])) {
      if (!groups.has(group)) groups.set(group,[])
      groups.get(group).push(id)
    }
    return {id,url,brand,ip_name,previous:row.fingerprint,computed,issues,...parties,sources,
      product:row.product,scope:row.region_scope,market:row.region,published:row.pub_date,checked:row.last_verified_at,
      mainHash:hash(row),detailHash:detail?hash(detail):null,bindings:detail?.guide.filter(g=>g.bind).map(g=>hash(g.bind))??[]}
  })
  const conflicts=[...groups].filter(([,ids])=>ids.length>1).map(([key,ids])=>({key,ids}))
  const planned=new Map(plan.map(row=>[row.id,row]))
  for (const {ids} of conflicts) for (const id of ids) {
    const row=planned.get(id)
    row.compare=[...new Set([...(row.compare??[]),...ids.filter(other=>other!==id)])]
  }
  return {plan,conflicts}
}

async function preflight(tx) {
  const tables=await rows(tx,sql('preflight'))
  const main=tables.find(t=>t.relname==='collabs'),details=tables.find(t=>t.relname==='collab_details')
  if (!main?.id_sequence || !details || tables.some(t=>!t.rls_enabled ||
      ['anon','authenticated'].some(role=>!t.clients[role]?.read || t.clients[role].write || t.clients[role].bypass)) ||
      !main.constraints.includes('UNIQUE (url)') || !main.constraints.includes('PRIMARY KEY (id)') ||
      details.policies?.length!==1 || details.policies[0].policyname!=='published_only' ||
      !details.policies[0].qual?.startsWith("((state = 'published'::text) AND (EXISTS") ||
      !main.indexes.some(i=>/^CREATE UNIQUE INDEX uq_collabs_fingerprint .*\(fingerprint\) WHERE \(fingerprint IS NOT NULL\)$/.test(i)) ||
      !details.constraints.some(c=>c.includes('REFERENCES collabs(id) ON DELETE RESTRICT')))
    throw Error('旧库约束或读取权限与预期不符')
  return {indexes:main.indexes.sort(),constraints:details.constraints.sort()}
}

async function inventory(tx,now) {
  const checks=await preflight(tx)
  const items=await records(tx,'collabs','id'),extensions=await records(tx,'collab_details','collab_id')
  const [schema]=await rows(tx,"SELECT to_regclass('public.collection_activities') AS installed")
  const managed=schema.installed?await rows(tx,"SELECT collab_id FROM public.collection_activities WHERE activity_key LIKE 'v2:%'"):[]
  const ids=new Set(managed.map(a=>a.collab_id))
  return {day:shanghai(now),...checks,baseHash:hash([items,extensions]),
    counts:[items.length,extensions.length],...legacyRows(items.filter(x=>!ids.has(x.id)),extensions,now)}
}

export const planMigration=(db,now=Date.now())=>local(db,true,tx=>inventory(tx,now))

const names=Object.keys(collectionTables)
async function snapshot(tx,now,readAt=new Date(now).toISOString()) {
  await preflight(tx)
  const exposed=await rows(tx,`SELECT relname FROM pg_class c CROSS JOIN pg_roles r
    WHERE relnamespace='public'::regnamespace AND relname=ANY($1::text[]) AND rolname IN ('anon','authenticated')
    AND (NOT relrowsecurity OR has_any_column_privilege(r.oid,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')
      OR has_table_privilege(r.oid,c.oid,'DELETE,TRUNCATE'))`,[names])
  if (exposed.length) throw Error('私有关系权限异常')
  const s={schemaVersion:2,access:'management',readAt,detailsAvailable:true,
    items:await records(tx,'collabs','id'),details:await records(tx,'collab_details','collab_id'),relations:{}}
  for (const [name,[pk]] of Object.entries(collectionTables)) {
    const order=pk.split(' ').map(k=>k==='collab_id'?k:k+' COLLATE "C"').join(',')
    s.relations[name]=await records(tx,name,order)
  }
  s.counts=snapshotCounts(s)
  s.digest=snapshotDigest(s)
  checkedSnapshot(s,now,{collection:true})
  return s
}
export const collectionSnapshot=(db,now=Date.now())=>local(db,true,tx=>snapshot(tx,now))

const batchRows=()=>Object.fromEntries(names.map(k=>[k,[]]))
function addParties(out,collab_id,parties) {
  for (const [i,{name,role,entity,alias}] of parties.entries()) {
    out.entities.push(entity)
    out.entity_aliases.push(alias)
    out.collab_participants.push({collab_id,entity_id:entity.entity_id,role,original_name:name,position:i+1})
  }
}
function addSource(out,normalized_url,version) {
  const source_id=hash([normalized_url,version])
  out.sources.push({source_id,normalized_url,version})
  return source_id
}
function legacyRelations(out,row) {
  const {id:collab_id,participants,product,market}=row
  const doc_id='legacy:'+collab_id
  out.collection_activities.push({collab_id,activity_key:doc_id,parent_id:null,theme:null,wave:null,market,revision:1})
  addParties(out,collab_id,participants)
  for (const [i,s] of row.sources.entries()) {
    const source_id=addSource(out,s.normalized,'legacy:unknown')
    const binding={collab_id,source_id,fragment_id:s.fragment}
    out.collab_sources.push({...binding,doc_id,original_url:s.url,publisher:s.publisher,
      published_on:i?null:row.published,checked_at:i?null:row.checked,evidence:{field:i?'also_urls':'url'}})
    if (i) continue
    if (product) out.collab_products.push({...binding,product_key:'legacy',scope:row.scope,price_type:null,
      product:{name:product,field:'product'}})
    if (row.pending.length || row.compare || row.issues.includes('参与方不足'))
      out.collection_candidates.push({...binding,doc_id,candidate_id:doc_id,reason:'历史身份或相似记录待核',
        state:'pending',retry_at:null,raw_response:null,payload:{pending:row.pending,compare:row.compare??[],issues:row.issues}})
    out.collection_operations.push({...binding,operation_id:doc_id,batch:'legacy-v2',
      changes:{before:null,after:doc_id,mainHash:row.mainHash,detailHash:row.detailHash,
        participants:participants.map(p=>[p.field,p.role,p.entity.entity_id]),previous:row.previous,computed:row.computed}})
  }
}

// 仅从固定白名单中选表，数据全部参数化。键相同但内容不同不算重放。
async function append(tx,out) {
  const delta={}
  for (const name of names) {
    delta[name]=0
    if (!out[name].length) continue
    const input=`SELECT * FROM jsonb_populate_recordset(NULL::public.${name},$1::jsonb)`
    const args=[JSON.stringify(out[name])]
    const added=await rows(tx,`INSERT INTO public.${name} ${input} ON CONFLICT DO NOTHING RETURNING 1`,args)
    if ((await rows(tx,`${input} EXCEPT SELECT * FROM public.${name} LIMIT 1`,args)).length)
      throw Error('关系键冲突，保留旧值 '+name)
    delta[name]=added.length
  }
  return delta
}

export { local as collectionTransaction, snapshot as snapshotInTransaction, append as appendRelations, sceneEvidence, primaryLink }

export async function migrateCollection(db,plan,now=Date.now()) {
  return local(db,false,async tx=>{
    await tx.exec('LOCK TABLE public.collabs,public.collab_details IN SHARE MODE')
    const current=await inventory(tx,now)
    if (hash(current)!==hash(plan)) throw Error('旧库或迁移计划已变动')
    const existing=await rows(tx,`SELECT relname,relrowsecurity FROM pg_class
      WHERE relnamespace='public'::regnamespace AND relname=ANY($1::text[])`,[names])
    if (!existing.length) await tx.exec(sql('collection-v2'))
    else if (existing.length!==names.length || existing.some(t=>!t.relrowsecurity))
      throw Error('关系表不完整或访问策略失效')
    const out=batchRows()
    for (const row of current.plan) legacyRelations(out,row)
    const delta=await append(tx,out)
    const after=await snapshot(tx,now)
    if (hash(await inventory(tx,now))!==hash(current)) throw Error('旧记录或详情发生变化')
    return {delta,after}
  })
}

// sections 是程序从原稿保留的独立片段清单。只接收清单内已核实的完整链接，永不拼接锚点。
function primaryLink(doc,section,quotes) {
  if (!publicImage(doc.url)) return null
  if (doc.sections.length===1 && !section.publicUrl) return doc.url
  const link=section.publicUrl
  if (!doc.html || typeof link!=='string' || !URL.canParse(link)) return null
  const u=new URL(link)
  if (!/^#[A-Za-z][\w-]{0,63}$/.test(u.hash) || !clean(u.hash) || u.href!==link || link.split('#')[0]!==doc.url ||
      doc.sections.filter(s=>s.publicUrl===link).length!==1) return null
  const $=load(doc.html)
  const target=$('[id]').filter((_,el)=>el.attribs.id===u.hash.slice(1))
  if (target.length!==1 || !quotes.every(([,text])=>target.text().includes(text))) return null
  return link
}

function sceneEvidence(doc,scene) {
  const lines=sentences(doc.body),fragment=scene.fragmentId??'s1'
  const sections=doc.sections
  const index=sections.findIndex(s=>s.fragmentId===fragment)
  const starts=sections.map(s=>Number(s.fragmentId.slice(1)))
  if (doc.docId!==scene.docId || index<0 || sections.some((s,i)=>!/^s[1-9]\d*$/.test(s.fragmentId) ||
      starts[i]>lines.length || i && starts[i]<=starts[i-1]) ||
      !validateResult(scene,{stage:'body',kind:'decision',sentenceCount:lines.length}).ok)
    throw Error('B1 正文或场次编号异常')
  const {refs}=resolveRefs(scene,{[doc.docId]:{sentenceCount:lines.length}})
  const cites=(x,value)=>x.refs?.some(n=>lines[n-1]?.includes(value))
  if (!refs?.length || refs.some(n=>n<starts[index] || n>=(starts[index+1]??Infinity)) ||
      [...scene.participants,...scene.contextParties??[]].some(p=>!cites(p,p.name)) ||
      scene.publisherRelation && !ownsParty(scene,lines) || scene.issuer && !cites(scene.issuer,scene.issuer.name) || scene.theme && !cites(scene.theme,scene.theme.text) ||
      scene.marketEvidence?.some(m=>!cites(m,m.scope)) ||
      scene.products?.some(p=>!cites(p,p.name) || p.priceText && !cites(p,p.priceText)))
    throw Error('片段与原句引用不符')
  return {section:sections[index],quotes:refs.map(n=>[n,lines[n-1]])}
}

// B5 存储演练消费独立的合成审核决定。这里不核发 B4 证据，不执行 B6 合并或 A6 审批。
export async function rehearseScene(db,before,{doc,scene,decision,rawResponse=null},now=Date.now()) {
  checkedSnapshot(before,now,{collection:true})
  const {section,quotes}=sceneEvidence(doc,scene)
  const url=primaryLink(doc,section,quotes)
  return local(db,false,async tx=>{
    const current=await snapshot(tx,now,before.readAt)
    if (current.digest!==before.digest) throw Error('v2 管理基线已变动')
    const r=current.relations,out=batchRows()
    const normalized=URL.canParse(doc.url)?urlKey(doc.url,true):null
    const source_id=addSource(out,normalized,revision({...doc,url:normalized}))
    const fragment_id=section.fragmentId,doc_id=doc.docId
    const operation_id=hash(['create',source_id,fragment_id])
    // 当日 docId、核读时刻和参与方排列不是来源版本的一部分。
    const facts=hash({...scene,docId:null,participants:scene.participants.toSorted((a,b)=>hash(a).localeCompare(hash(b)))})
    const binding={source_id,fragment_id}
    async function hold(reason,choices=[]) {
      const candidate_id=hash([source_id,fragment_id,reason,facts])
      if (!r.collection_candidates.some(c=>c.candidate_id===candidate_id))
        out.collection_candidates.push({...binding,doc_id,candidate_id,collab_id:null,state:'pending',reason,
          payload:{url:doc.url,scene,quotes,choices},raw_response:rawResponse,retry_at:null})
      return {status:'pending',reason,delta:await append(tx,out)}
    }
    if (decision?.kind!=='decision' || decision.basis!==hash([doc,scene]) || !clean(decision.batch) ||
        !clean(decision.activity) || decision.approved!==true ||
        !['claimed','reported'].includes(scene.announcement) || !scene.issuer || scene.conflicts?.length ||
        !iso(doc.checkedAt) || Date.parse(doc.checkedAt)>now || !day(doc.date) ||
        !clean(doc.title,300) || !clean(doc.publisher) || scene.participants.some(p=>!clean(p.name)))
      return hold('缺独立核准或版本不符')
    if (!url) return hold('缺已核独立主链接')
    let region=scene.market
    if (region==='mixed' && decision.regions?.length===scene.marketEvidence?.length &&
        decision.regions?.includes('cn') && decision.regions.includes('overseas') &&
        decision.regions.every(x=>['cn','overseas'].includes(x))) region='cn'
    if (!['cn','overseas'].includes(region) || !scene.marketEvidence?.length) return hold('市场待核')
    const parties=scene.participants.map((p,i)=>({...p,...resolveEntity(p,r,
      {verified:true,scope:decision.scopes?.[i]??'',entityId:decision.entityIds?.[i]})}))
    if (parties.some(p=>!p.entity)) return hold('身份待核',parties.map(p=>p.candidates))
    const key=participantKey(parties.map(p=>p.entity))
    const independent=new Set(parties.map(p=>normalizeName(p.entity.canonical_name)))
    if (scene.type==='licensing' ? parties.length!==1 || parties[0].role!=='ip' ||
        decision.licensed!==true || scene.announcement!=='claimed' :
        scene.type!=='collab' || independent.size<2 || new Set(parties.map(p=>p.entity.entity_id)).size!==parties.length)
      return hold('独立参与方或授权不足')
    const activity_key='v2:'+hash(decision.activity)
    const previous=r.collection_operations.find(o=>o.operation_id===operation_id)
    if (previous) {
      if (previous.changes.after.activity_key!==activity_key || previous.changes.after.participants!==key ||
          previous.changes.facts!==facts || previous.changes.after.url!==url)
        return hold('同片段决定冲突',[previous.collab_id])
      return {status:'unchanged',id:previous.collab_id,delta:await append(tx,out)}
    }
    const other=r.collection_activities.find(a=>a.activity_key===activity_key)
    const occupied=r.collab_sources.find(s=>s.original_url===url)
    if (other || occupied) return hold('已有活动或链接待比',[other?.collab_id??occupied.collab_id])
    const name=role=>parties.find(p=>p.role===role)?.entity.canonical_name??null
    const [{id:collab_id}]=await rows(tx,`INSERT INTO public.collabs
      (title,brand,ip_name,url,source,pub_date,region,collab_type,fingerprint)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
      [doc.title,name('brand'),name('ip'),url,doc.publisher,doc.date,region,scene.type,activity_key])
    const activity={collab_id,activity_key,parent_id:decision.parentId??null,theme:scene.theme?.text??null,
      wave:scene.wave??null,market:scene.market,revision:1}
    out.collection_activities.push(activity)
    addParties(out,collab_id,parties)
    out.collab_sources.push({...binding,collab_id,doc_id,original_url:url,publisher:doc.publisher,
      published_on:doc.date,checked_at:doc.checkedAt,evidence:{scene,quotes,regions:decision.regions??[region]}})
    for (const [i,product] of (scene.products??[]).entries()) out.collab_products.push({...binding,collab_id,
      product_key:hash(product),scope:scene.market,price_type:decision.priceTypes?.[i]??null,product})
    out.collection_operations.push({...binding,collab_id,operation_id,batch:decision.batch,
      changes:{before:null,after:{...activity,participants:key,url},basis:decision.basis,facts}})
    const delta=await append(tx,out)
    await snapshot(tx,now)
    return {status:'created',id:collab_id,delta}
  })
}
