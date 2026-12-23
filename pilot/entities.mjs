// B5 只用精确词条。旧拆词器的子串匹配不用于建立永久身份。
import { BRAND_NAMES, IP_NAMES, BRAND_ALIASES, IP_ALIASES } from '../src/dicts.js'
import { ROLES } from './collection-schema.mjs'
import { hash } from './store.mjs'

export const normalizeName = name => name.normalize('NFKC').toLowerCase().trim().replace(/\s+/g,' ')
function dictionary(names,aliases) {
  const map=new Map(names.map(n=>[normalizeName(n),n]))
  for (const [alias,name] of Object.entries(aliases)) {
    map.set(normalizeName(alias),name)
    map.set(normalizeName(name),name)
  }
  return map
}
const dictionaries={brand:dictionary(BRAND_NAMES,BRAND_ALIASES),ip:dictionary(IP_NAMES,IP_ALIASES)}
const types=name=>Object.keys(dictionaries).filter(k=>dictionaries[k].has(normalizeName(name)))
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

// scope 为审核方给出的消歧范围（如作品），不从标题截取。未审别名只能提供候选。
export function resolveEntity({name,role},{entities=[],entity_aliases=[]}={}, {scope='',verified=false,entityId}={}) {
  if (!name?.trim() || !ROLES.includes(role)) throw Error('参与方异常')
  const normalized=normalizeName(name)
  const canonical=dictionaries[role]?.get(normalized)
  const matches=entity_aliases.filter(a=>a.normalized===normalized && (!scope || a.scope===scope))
  // 跨角色复用须有独立核准的 ID，且名称或已核别名仍要对应。
  const found=entities.filter(e=>(entityId?verified && e.entity_id===entityId:e.kind===role || role==='unknown') &&
    (!scope || e.scope===scope) && (matches.some(a=>a.entity_id===e.entity_id) ||
    normalizeName(e.canonical_name)===normalizeName(canonical??name)))
  const candidates=found.map(e=>e.entity_id).sort()
  if (role==='unknown' || found.length>1 || found.some(e=>e.scope!==scope ||
      normalizeName(e.canonical_name)!==normalizeName(canonical??name) &&
      !matches.some(a=>a.entity_id===e.entity_id && a.state==='approved')))
    return {candidates}
  if (!found.length) {
    if (entityId || !verified && (!canonical || scope || types(name).length!==1)) return {candidates}
    if (!scope && dictionaries[role] && !canonical && types(name).length) return {candidates}
  }
  const standard=scope?name:canonical??name
  const entity=found[0]??{entity_id:hash([role,normalizeName(standard),scope]),canonical_name:standard,kind:role,scope}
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
