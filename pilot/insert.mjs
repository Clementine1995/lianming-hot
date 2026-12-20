// 仅为已审核、重新核对过原文版本的基础记录规划 SQL。此处不读取报告或连接数据库。
import { createHash } from 'node:crypto'
import { fingerprint } from '../src/collect.js'
import { CATEGORY_ORDER, TRACK_LABEL } from '../src/categorize.js'
import { day, index } from './store.mjs'

const columns = ['title','brand','ip_name','url','source','pub_date','region','category',
  'brand_track','collab_type','fingerprint','completeness']
const empty = ['product','start_date','end_date','date_source','phase','image_url','also_urls','also_sources']
const snapshotColumns = [...columns,...empty,'id','created_at','region_scope','cities','channels','last_verified_at']
const text = s => typeof s === 'string' && s.trim() && !s.includes('\0') && s.isWellFormed()
const web = s => text(s) && /^https?:\/\/\S+$/i.test(s) && URL.canParse(s)
const quote = s => "E'" + s.replaceAll('\\','\\\\').replaceAll("'","''") + "'"
const fp = x => fingerprint({...x,date:x.pub_date})

function validBase(b) {
  return b && Object.keys(b).length === columns.length &&
    columns.every(k=>Object.hasOwn(b,k) && (k==='completeness' || k==='brand_track' || text(b[k]))) &&
    web(b.url) && b.url.startsWith('https://') && !new URL(b.url).username && !new URL(b.url).password &&
    day(b.pub_date) && ['cn','overseas'].includes(b.region) && CATEGORY_ORDER.includes(b.category) &&
    (b.brand_track===null || b.brand_track==='' || typeof b.brand_track==='string' && Object.hasOwn(TRACK_LABEL,b.brand_track)) &&
    b.collab_type==='collab' && b.brand!==b.ip_name && b.completeness===5 && b.fingerprint===fp(b)
}

// 与 PostgreSQL 文本数组的 JSON 表示逐字节对齐。每条语句只接受原快照加此前成功的新增。
// 语句开始后仍需依靠唯一索引和单一写入窗口，不能用此检查代替管理端预检。
const keys = ['url','title','brand','ip_name','source','region','product','fingerprint','also_urls','also_sources',
  'pub_date','start_date','end_date']
const sqlKeys = keys.map(k=>k.endsWith('_date') ? `to_char(${k},'YYYY-MM-DD')` : k)
export const identity = x => Buffer.from(JSON.stringify(keys.map(k=>Array.isArray(x[k]) ? JSON.stringify(x[k]) : x[k])))
export function insert(b, previous, expanded=false) {
  const checksum = createHash('sha256').update(Buffer.concat(previous.sort(Buffer.compare))).digest('hex')
  const fields=[...columns,...empty,...(expanded?['tier']:[])]
  const values=fields.map(k=>k==='completeness'?String(b[k]):b[k]?quote(b[k]):'NULL')
  return `INSERT INTO public.collabs (${fields.join(',')})
SELECT ${values.join(',')}
WHERE (SELECT encode(sha256(convert_to(coalesce(string_agg(key,'' ORDER BY key COLLATE "C"),''),'UTF8')),'hex')
       FROM (SELECT array_to_json(ARRAY[${sqlKeys.join(',')}])::text AS key FROM public.collabs) AS current_rows) = '${checksum}'
ON CONFLICT (url) DO NOTHING RETURNING id,url;`
}

export function planInserts(snapshot, entries) {
  const rows = snapshot?.items
  if (!Number.isFinite(Date.parse(snapshot?.readAt)) || !Array.isArray(rows) || (!rows.length && snapshot.local!==true) ||
      rows.some((x,i)=>!Number.isSafeInteger(x?.id) || x.id<=(rows[i-1]?.id||0) || !web(x.url) ||
        !text(x.title) || snapshotColumns.some(k=>!Object.hasOwn(x,k) || x[k]===undefined)) ||
      new Set(rows.map(x=>x.url)).size!==rows.length) throw Error('主表快照不完整或主键、网址异常')
  const known = index(rows)
  const fingerprints = new Set(rows.flatMap(x=>[x.fingerprint,fp(x)]))
  const previous = rows.map(identity)
  const statements = [], skipped = []
  for (const {base:b} of entries) {
    if (!validBase(b)) {
      skipped.push({url:b?.url,reason:'基础字段或指纹异常'})
      continue
    }
    const {kind} = known.link({...b,names:[b.brand,b.ip_name]})
    if (kind!=='未匹配' || fingerprints.has(b.fingerprint)) {
      skipped.push({url:b.url,reason:kind!=='未匹配' ? kind : '指纹冲突'})
      continue
    }
    statements.push({url:b.url,sql:insert(b,previous)})
    known.add(b)
    fingerprints.add(b.fingerprint)
    previous.push(identity(b))
  }
  return {statements,skipped}
}
