// 把网页「导出回灌云端」的 JSON 转成 SQL 批次，供 exec_sql 逐条执行写回 collabs 表。
// 用法：node src/ingest-leads.js [导出的json路径]   （默认 data/local-changes.json）
// 产出 data/ingest-batches/*.sql：update-*.sql（站长补全）/ delete-*.sql（删除）/ insert-*.sql（采纳的爆料与线索）。
// 一次只写一条语句（exec_sql 不保证能跑多语句），所以每批一个文件、文件内一条语句。
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const file = resolve(process.argv[2] || fileURLToPath(new URL('../data/local-changes.json', import.meta.url)))
const data = JSON.parse(readFileSync(file, 'utf8'))

// 前端 item 字段 → 表列名（c1/c2/glyph 是纯前端渲染字段，不入库）
const COL = {
  title: 'title', brand: 'brand', ip: 'ip_name', product: 'product', url: 'url',
  start: 'start_date', end: 'end_date', cat: 'category', track: 'brand_track',
  region: 'region', regionScope: 'region_scope', cities: 'cities', channels: 'channels',
  image: 'image_url', dateSource: 'date_source',
}

const esc = (v) => {
  if (v == null || v === '') return 'NULL'
  if (Array.isArray(v)) return "'" + JSON.stringify(v).replace(/'/g, "''") + "'"
  return "'" + String(v).replace(/'/g, "''") + "'"
}

const dir = fileURLToPath(new URL('../data/ingest-batches', import.meta.url))
rmSync(dir, { recursive: true, force: true })
mkdirSync(dir, { recursive: true })
let seq = 0
const emit = (kind, sql) => {
  const n = String(++seq).padStart(3, '0')
  writeFileSync(`${dir}/${kind}-${n}.sql`, sql, 'utf8')
  writeFileSync(`${dir}/${kind}-${n}.oneline.sql`, sql.replace(/\n/g, ' '), 'utf8')
  return `${kind}-${n}`
}

const warn = []
const made = { update: [], delete: [], insert: [] }

// 1) 补全：按 id 更新，只有导出里出现的字段才写进 SET
for (const [id, patch] of Object.entries(data.overrides || {})) {
  if (!/^\d+$/.test(String(id))) { warn.push(`跳过补全 id=${id}（不是云库行 id，本地新增的条目走 insert）`); continue }
  const sets = Object.entries(patch)
    .filter(([k]) => COL[k])
    .map(([k, v]) => `${COL[k]} = ${esc(v)}`)
  if (!sets.length) continue
  made.update.push(emit('update', `UPDATE collabs SET ${sets.join(', ')} WHERE id = ${Number(id)};`))
}

// 2) 删除
const delIds = (data.deleted || []).map(Number).filter((n) => Number.isInteger(n) && n > 0)
for (let i = 0; i < delIds.length; i += 40) {
  made.delete.push(emit('delete', `DELETE FROM collabs WHERE id IN (${delIds.slice(i, i + 40).join(', ')});`))
}

// 3) 采纳的爆料 / 线索：extra 里已是表结构（带 _local 标记与合成 id），去掉这两项后 INSERT
const INSERT_COLS = ['title', 'brand', 'ip_name', 'product', 'url', 'source', 'pub_date', 'category', 'region',
  'start_date', 'end_date', 'date_source', 'brand_track', 'region_scope', 'cities', 'image_url']
for (const raw of data.extra || []) {
  if (!raw.url) { warn.push(`跳过新增「${raw.title || '(无标题)'}」：缺 url`); continue }
  const row = { ...raw }
  delete row.id; delete row._local
  row.collab_type = row.brand ? 'collab' : 'licensing'
  const cols = [...INSERT_COLS.filter((c) => row[c] != null && row[c] !== ''), 'collab_type']
  const vals = cols.map((c) => esc(row[c]))
  // fingerprint 留空：本地新增没有跨源合并依据，写死反而可能撞 uq_collabs_fingerprint
  made.insert.push(emit('insert', `INSERT INTO collabs (${cols.join(', ')}) VALUES (${vals.join(', ')}) ON CONFLICT (url) DO NOTHING;`))
}

console.log(`读取 ${file}`)
console.log(`补全 ${made.update.length} 条 / 删除 ${made.delete.length} 批 / 新增 ${made.insert.length} 条 -> ${dir}`)
console.log('注意：补全改了 brand/ip_name/title 时，云库里的 fingerprint 不会跟着重算，需要时另跑一次查重清理。')
if (data.acceptedSubs && data.acceptedSubs.length) {
  console.log(`（acceptedSubs ${data.acceptedSubs.length} 条已随 extra 一起生成 insert，不重复写）`)
}
warn.forEach((w) => console.log('  ! ' + w))
if (!seq) console.log('没有可回灌的变更。')
