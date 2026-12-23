// v2 管理快照。每张表按主键导出，摘要用于发现漂移；写前仍要与同一事务内的管理读回比对。
import { hash } from './store.mjs'

export const collectionTables={
  entities:['entity_id','canonical_name kind scope'],
  entity_aliases:['entity_id alias scope','normalized origin state'],
  collection_activities:['collab_id','activity_key parent_id theme wave market revision'],
  collab_participants:['collab_id entity_id role','original_name position'],
  sources:['source_id','normalized_url version'],
  collab_sources:['collab_id source_id fragment_id','doc_id original_url publisher published_on checked_at evidence'],
  collab_products:['collab_id source_id fragment_id product_key','scope price_type product'],
  collection_candidates:['candidate_id','collab_id source_id doc_id fragment_id reason state payload raw_response retry_at'],
  collection_operations:['operation_id','batch collab_id source_id fragment_id changes']
}

const tables=s=>({items:s.items,details:s.details,...s.relations})
export const snapshotCounts=s=>Object.fromEntries(Object.entries(tables(s)).map(([k,v])=>[k,v.length]))
export const snapshotDigest=s=>hash([s.schemaVersion,s.access,s.readAt,s.detailsAvailable,s.counts,s.items,s.details,s.relations])

function compare(a,b,keys) {
  for (const key of keys) {
    if (a[key]===b[key]) continue
    return key==='collab_id'?a[key]-b[key]:Buffer.compare(Buffer.from(a[key]),Buffer.from(b[key]))
  }
  return 0
}
export function checkCollection(s) {
  const r=s.relations
  if (s.schemaVersion!==2 || s.access!=='management' || s.detailsAvailable!==true || !r ||
      Object.keys(r).length!==Object.keys(collectionTables).length)
    throw Error('需要完整的 v2 管理快照')
  for (const [name,[pk,rest]] of Object.entries(collectionTables)) {
    const keys=pk.split(' '),columns=rest.split(' ')
    if (!Array.isArray(r[name]) || r[name].some((row,i)=>!row ||
        keys.some(k=>k==='collab_id'?!Number.isSafeInteger(row[k]):typeof row[k]!=='string') ||
        columns.some(k=>!Object.hasOwn(row,k) || row[k]===undefined) ||
        i && compare(r[name][i-1],row,keys)>=0)) throw Error('关系缺列、重复或乱序 '+name)
  }
  const ids=new Set(s.items.map(x=>x.id))
  const entities=new Set(r.entities.map(e=>e.entity_id)),sources=new Set(r.sources.map(x=>x.source_id))
  const link=x=>JSON.stringify([x.collab_id,x.source_id,x.fragment_id])
  const links=new Set(r.collab_sources.map(link)),bound=new Set(r.collab_sources.map(x=>x.collab_id))
  const unique=(list,key)=>new Set(list.map(key)).size===list.length
  if (r.collection_activities.length!==ids.size ||
      r.collection_activities.some(a=>!ids.has(a.collab_id) || !bound.has(a.collab_id) ||
        a.parent_id!==null && !ids.has(a.parent_id)) ||
      !unique(r.collection_activities,a=>a.activity_key) ||
      !unique(r.collab_participants,p=>[p.collab_id,p.position].join()) ||
      !unique(r.sources,x=>JSON.stringify([x.normalized_url,x.version])) ||
      !unique(s.items.filter(x=>x.fingerprint!=null),x=>x.fingerprint) ||
      s.details.some((d,i)=>i && d.collab_id<=s.details[i-1].collab_id) ||
      r.entity_aliases.some(a=>!entities.has(a.entity_id)) ||
      r.collab_participants.some(p=>!ids.has(p.collab_id) || !entities.has(p.entity_id)) ||
      [...r.collab_sources,...r.collection_candidates].some(x=>!sources.has(x.source_id) ||
        x.collab_id!==null && !ids.has(x.collab_id)) ||
      [...r.collab_products,...r.collection_operations].some(x=>!links.has(link(x))))
    throw Error('v2 关联缺失或唯一键冲突')
  if (Object.entries(snapshotCounts(s)).some(([k,v])=>s.counts?.[k]!==v) || s.digest!==snapshotDigest(s))
    throw Error('v2 快照行数或摘要不符')
}
