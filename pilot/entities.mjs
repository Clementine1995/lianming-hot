// B5 只用精确词条。旧拆词器的子串匹配不用于建立永久身份。
import { BRAND_NAMES, IP_NAMES, BRAND_ALIASES, IP_ALIASES } from '../src/dicts.js'
import { ROLES } from './collection-schema.mjs'
import { hash } from './store.mjs'

export const normalizeName = name => name.normalize('NFKC').toLowerCase().trim().replace(/\s+/g,' ')

// 实体身份键：大小写、全半角、空白、标点及「和/与/及」连接词差异归一。
// 连接词只在两侧都非空时作为分隔符保留为 &，不把词内的「和/与/及」直接删除。
export function entityKey(name) {
  if (typeof name !== 'string') return ''
  const compact = name.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
  if (!compact) return ''
  const parts = compact.split(/[和与及]/)
  return parts.length > 1 && parts.every(p => p.length > 0) ? parts.join('&') : compact
}

// 原文是否提到该名称：先逐字，再按实体身份键容忍写法差异（如「和/与」、空格、大小写）。
export const mentionsName = (text, name) => {
  if (typeof text !== 'string' || typeof name !== 'string' || !name.trim()) return false
  if (text.includes(name)) return true
  const key = entityKey(name)
  return key.length >= 2 && entityKey(text).includes(key)
}

function dictionary(names,aliases) {
  const map=new Map(names.map(n=>[entityKey(n),n]))
  for (const [alias,name] of Object.entries(aliases)) {
    map.set(entityKey(alias),name)
    map.set(entityKey(name),name)
  }
  return map
}
const dictionaries={brand:dictionary(BRAND_NAMES,BRAND_ALIASES),ip:dictionary(IP_NAMES,IP_ALIASES)}
const types=name=>Object.keys(dictionaries).filter(k=>dictionaries[k].has(entityKey(name)))
export const canonicalEntityName = (role,name) => dictionaries[role]?.get(entityKey(name)) ?? name

// 仅用于匹配时识别同一主体的常见写法差异（词典规范名），不写入别名表。
export function canonicalNameAny(name) {
  if (typeof name !== 'string' || !name.trim()) return null
  const key = entityKey(name)
  return dictionaries.brand.get(key) ?? dictionaries.ip.get(key) ?? null
}
export const participantKey = parties => [...new Set(parties.map(p=>p.entity_id))].sort().join('|')

// 只召回精确集合，不把候选认作同场。保留同一个集合下的所有旧 ID。
export function participantIndex(participants) {
  const index=new Map()
  for (const [id,parties] of Map.groupBy(participants,p=>p.collab_id)) {
    const key=participantKey(parties)
    if (!index.has(key)) index.set(key,[])
    index.get(key).push(id)
  }
  return index
}

// 主表、实体与已审别名按实体身份键建立名称索引；未审别名单独保留，供逐项审核继续保护。
export function entityNameIndex(snapshot) {
  const keys=new Map()
  const slot=key=>{if(!keys.has(key)) keys.set(key,{names:new Set(),entities:new Map(),pending:new Set(),roles:new Map()});return keys.get(key)}
  const add=(name,role)=>{
    if(typeof name!=='string'||!name.trim()) return
    const key=entityKey(name); if(key.length<2) return
    const s=slot(key); s.names.add(name.trim())
    if(role){ if(!s.roles.has(role)) s.roles.set(role,new Set()); s.roles.get(role).add(name.trim()) }
  }
  for(const row of snapshot?.items??[]){add(row.brand,'brand');add(row.ip_name,'ip')}
  const entityById=new Map((snapshot?.relations?.entities??[]).filter(e=>e?.entity_id).map(e=>[e.entity_id,e]))
  for(const e of snapshot?.relations?.entities??[]){
    if(typeof e?.canonical_name!=='string') continue
    const key=entityKey(e.canonical_name); if(key.length<2) continue
    const s=slot(key); s.names.add(e.canonical_name.trim())
    const role=['brand','ip','character','organization'].includes(e.kind)?e.kind:null
    if(role){ if(!s.roles.has(role)) s.roles.set(role,new Set()); s.roles.get(role).add(e.canonical_name.trim()) }
    if(e.entity_id) s.entities.set(e.entity_id,{entity_id:e.entity_id,canonical_name:e.canonical_name,kind:e.kind,scope:e.scope})
  }
  for(const a of snapshot?.relations?.entity_aliases??[]){
    if(typeof a?.alias!=='string'||!a.alias.trim()) continue
    const key=entityKey(a.alias); if(key.length<2) continue
    const s=slot(key)
    if(a.state==='approved'){
      s.names.add(a.alias.trim())
      const e=a.entity_id&&entityById.get(a.entity_id)
      if(e&&!s.entities.has(e.entity_id)) s.entities.set(e.entity_id,{entity_id:e.entity_id,canonical_name:e.canonical_name,kind:e.kind,scope:e.scope})
    } else s.pending.add(a.alias.trim())
  }
  return keys
}

// scope 为审核方给出的消歧范围（如作品），不从标题截取。未审别名只能提供候选。
export function resolveEntity({name,role},{entities=[],entity_aliases=[]}={}, {scope='',verified=false,entityId}={}) {
  if (!name?.trim() || !ROLES.includes(role)) throw Error('参与方异常')
  const normalized=normalizeName(name),key=entityKey(name)
  const canonical=dictionaries[role]?.get(key)
  const targetKey=entityKey(canonical??name)
  const matches=entity_aliases.filter(a=>(a.normalized===normalized || entityKey(a.alias)===key) && (!scope || a.scope===scope))
  const sameEntity=e=>{
    const nameKey=entityKey(e.canonical_name)
    if(nameKey===targetKey) return true
    const mapped=dictionaries[e.kind]?.get(nameKey)??e.canonical_name
    return entityKey(mapped)===targetKey
  }
  // 跨角色复用须有独立核准的 ID，且名称或已核别名仍要对应。
  const found=entities.filter(e=>(entityId?verified && e.entity_id===entityId:e.kind===role || role==='unknown') &&
    (!scope || e.scope===scope) && (matches.some(a=>a.entity_id===e.entity_id) ||
    sameEntity(e)))
  const candidates=found.map(e=>e.entity_id).sort()
  if (role==='unknown' || found.length>1 || found.some(e=>e.scope!==scope ||
      !sameEntity(e) &&
      !matches.some(a=>a.entity_id===e.entity_id && a.state==='approved')))
    return {candidates}
  if (!found.length) {
    if (entityId || !verified && (!canonical || scope || types(name).length!==1)) return {candidates}
    if (!scope && dictionaries[role] && !canonical && types(name).length) return {candidates}
  }
  const standard=scope?name:canonical??name
  const entity=found[0]??{entity_id:hash([role,entityKey(standard),scope]),canonical_name:standard,kind:role,scope}
  const alias=matches.find(a=>a.entity_id===entity.entity_id && a.alias===name && a.state==='approved')??
    {entity_id:entity.entity_id,alias:name,normalized,scope,
      origin:canonical && !scope?'dictionary':'review',state:'approved'}
  return {entity,alias,candidates}
}

export function legacyParties(row) {
  const fields=[['brand',row.brand],['ip',row.ip_name]].filter(([,name])=>name?.trim())
  const reversed=fields.length===2 && types(row.brand).join()==='ip' && types(row.ip_name).join()==='brand'
  const participants=[],pending=[]
  for (const [field,name] of fields) {
    const role=reversed?(field==='brand'?'ip':'brand'):field
    const {entity,alias}=resolveEntity({name,role})
    if (!entity) pending.push({name,field,possibleRoles:types(name)})
    else participants.push({name,field,role,entity,alias})
  }
  return {reversed,participants,pending}
}
