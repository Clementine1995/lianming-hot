// 日期字段回填脚本：读 data/lianming.json，生成 INSERT ... ON CONFLICT (url) DO UPDATE。
// 冲突时只更新日期相关字段（start_date/end_date/date_source/phase），不动 brand/ip/fingerprint。
// 前提：ON CONFLICT 只认 url，不覆盖 uq_collabs_fingerprint——「新 url 但指纹撞库中已有行」仍会整批报错。
//       所以必须在 v2 灌库之后跑（url 已全部在库），或先按指纹核对剔除冲突行。
// 用法：node src/seed-v3-backfill.js  → 生成 data/backfill-v3-batches/*.sql
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs'
// fingerprint 口径与 collect.js / seed-v2 同步（约定 14：三处副本必须一致，B1 起先过别名归一）
import { canonicalBrand, canonicalIp } from './dicts.js'
import { fileURLToPath } from 'node:url'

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

// 单引号转义即可：单引号字符串里的双引号是普通字符，不会被 PG 当标识符
const esc = (v) => (v == null || v === '') ? 'NULL' : `'${String(v).replace(/'/g, "''")}'`

const cols = ['title', 'brand', 'ip_name', 'product', 'url', 'source', 'pub_date', 'region', 'category',
  'start_date', 'end_date', 'date_source', 'phase', 'brand_track', 'fingerprint', 'also_urls', 'also_sources', 'completeness']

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
    fingerprint: fingerprint(it),
    also_urls: null,
    also_sources: null,
    completeness: completeness(it),
  }
  return `(${cols.map((c) => esc(v[c])).join(', ')})`
})

// COALESCE：本地值为 null 时保留库中原值，避免用 null 覆盖已有的「发文日推断」等日期
const UPDATE_COLS = 'start_date = COALESCE(EXCLUDED.start_date, collabs.start_date), end_date = COALESCE(EXCLUDED.end_date, collabs.end_date), date_source = COALESCE(EXCLUDED.date_source, collabs.date_source), phase = COALESCE(EXCLUDED.phase, collabs.phase)'

const B = 25
const batches = []
for (let i = 0; i < rows.length; i += B) batches.push(rows.slice(i, i + B).join(',\n'))

const dir = fileURLToPath(new URL('../data/backfill-v3-batches', import.meta.url))
rmSync(dir, { recursive: true, force: true })
mkdirSync(dir, { recursive: true })

batches.forEach((b, i) => {
  const sql = `INSERT INTO collabs (${cols.join(', ')}) VALUES\n${b}\nON CONFLICT (url) DO UPDATE SET ${UPDATE_COLS};`
  const n = String(i + 1).padStart(2, '0')
  writeFileSync(`${dir}/vb-${n}.sql`, sql, 'utf8')
  // 同时写单行版，便于内联执行
  writeFileSync(`${dir}/vb-${n}.oneline.sql`, sql.replace(/\n/g, ' '), 'utf8')
})

console.log(`${rows.length} 条 → ${batches.length} 批 → data/backfill-v3-batches/`)
