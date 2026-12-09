// 一次性写库脚本：读 data/lianming.json（collect.js 输出，带新列），生成 INSERT SQL。
// 与 collect.js 的 fingerprint()/completeness() 口径保持一致。
import { readFileSync, writeFileSync } from 'node:fs'
// fingerprint 口径必须与 collect.js 一致（约定 14：三处副本同步）。
// B1 起 collect.js 的 pair 先过别名归一，这里以前漏了，会让「EVA×麦当劳」与
// 「新世纪福音战士×麦当劳」算出不同指纹、跨源合并不了。
import { canonicalBrand, canonicalIp } from './dicts.js'

const data = JSON.parse(readFileSync(new URL('../data/lianming.json', import.meta.url), 'utf8'))
const items = data.items || []

function normTitle(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[\s《》「」『』【】\[\]（）()·・.,，。!！?？:：;；|｜\-—~～"'’”“]/g, '')
}
function fingerprint(it) {
  // 与 collect.js 同口径：纯周边上新保留 t:；联名标题品牌/IP 排序拼接，无活动期退发文年月，发文日也缺则退 t:
  if (it.brand && it.ip_name && /×|(?<![A-Za-z])[xX](?![A-Za-z])|[&＆](?![A-Za-z])|携手|联动|联名/.test(it.title)) {
    const pair = [normTitle(canonicalBrand(it.brand)), normTitle(canonicalIp(it.ip_name))].sort().join('|')
    if (it.start_date) return `bis:${pair}|${it.start_date}`
    if (it.date) return `bi:${pair}|${it.date.slice(0, 7)}`
  }
  return `t:${normTitle(it.title)}`
}
function completeness(it) {
  let n = 0
  if (it.brand) n += 2
  if (it.ip_name) n += 2
  if (it.date) n += 1
  if (it.start_date) n += 2
  if (it.end_date) n += 1
  if (it.product) n += 1
  return n
}

const esc = (v) => (v == null || v === '') ? 'NULL' : `'${String(v).replace(/'/g, "''")}'`
const arr = (a) => (Array.isArray(a) && a.length) ? `'${JSON.stringify(a).replace(/'/g, "''")}'` : 'NULL'

// collab_type / image_url 必写（AGENTS 第七章 ⑫⑬）：以前漏了这两列，
// 灌库后前端「授权动态」标签全丢、新增条目全无封面。
const cols = ['title', 'brand', 'ip_name', 'product', 'url', 'source', 'pub_date', 'region', 'category',
  'start_date', 'end_date', 'date_source', 'phase', 'brand_track', 'collab_type', 'image_url',
  'fingerprint', 'also_urls', 'also_sources', 'completeness']

const rows = items.map((it) => {
  const v = {
    title: it.title,
    brand: it.brand || null,
    ip_name: it.ip_name || null,
    product: it.product || null,
    url: it.url,
    source: it.source || null,
    pub_date: it.date || null,
    region: it.region || 'cn',
    category: it.category || 'other',
    start_date: it.start_date || null,
    end_date: it.end_date || null,
    date_source: it.date_source || null,
    phase: it.phase || null,
    brand_track: it.brand_track || null,
    collab_type: it.collab_type || (it.brand ? 'collab' : 'licensing'),
    image_url: it.image_url || null,
    fingerprint: fingerprint(it),
    also_urls: it.also_urls || null,
    also_sources: it.also_sources || null,
    completeness: completeness(it),
  }
  return `(${cols.map((c) => (c === 'also_urls' || c === 'also_sources') ? arr(v[c]) : esc(v[c])).join(', ')})`
})

const sql = `INSERT INTO collabs (${cols.join(', ')}) VALUES\n${rows.join(',\n')}\nON CONFLICT (url) DO NOTHING;`
writeFileSync(new URL('../data/backfill-v2.sql', import.meta.url), sql, 'utf8')

// 同时输出每条的 fingerprint：ON CONFLICT(url) 不覆盖 uq_collabs_fingerprint，
// 「新 url 但指纹与库中已有行相同」会让整条 INSERT 报唯一违例，写库前必须按此清单核对
const fps = items.map((it) => ({ title: it.title, url: it.url, fp: fingerprint(it) }))
writeFileSync(new URL('../data/backfill-v2-fp.json', import.meta.url), JSON.stringify(fps, null, 2), 'utf8')

console.log(`生成 ${rows.length} 条 INSERT SQL -> data/backfill-v2.sql`)
console.log(`指纹清单 -> data/backfill-v2-fp.json`)
