// 从 data/lianming.json 生成 assets/preview-data.js（本地预览数据）。
// 用法：npm run collect && node src/make-preview.js
import { readFileSync, writeFileSync } from 'node:fs'

const data = JSON.parse(readFileSync(new URL('../data/lianming.json', import.meta.url), 'utf8'))
const d = new Date(data.collectedAt)
const pad = (n) => String(n).padStart(2, '0')
const day = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

const rows = data.items.map((it, i) => ({
  id: i + 1,
  title: it.title,
  brand: it.brand || '',
  ip_name: it.ip_name || '',
  product: it.product || '',
  url: it.url,
  source: it.source,
  pub_date: it.date || null,
  created_at: data.collectedAt,
  category: it.category || 'other',
  region: it.region || 'cn',
  start_date: it.start_date || null,
  end_date: it.end_date || null,
  phase: it.phase || '',
  brand_track: it.brand_track || '',
  date_source: it.date_source || '',
  also_urls: it.also_urls || [],
  also_sources: it.also_sources || [],
  cities: it.cities || [],
  channels: it.channels || [],
  region_scope: it.region_scope || '',
  image_url: it.image_url || '',
}))

const header = `/* 本地预览数据：由 npm run collect 的真实采集结果生成（${rows.length} 条，${day}）。
   仅在 file:// 打开或 ?preview=1 时使用；线上站点读云数据库 collabs 表。
   重新生成：node src/make-preview.js */
`
writeFileSync(
  new URL('../assets/preview-data.js', import.meta.url),
  header + 'window.PREVIEW_ROWS = ' + JSON.stringify(rows) + ';\n',
  'utf8',
)
console.log(`preview-data.js 已生成：${rows.length} 条（${day}）`)