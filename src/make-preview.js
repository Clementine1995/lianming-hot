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

// 待审队列：discovery 源里没通过正文确证的条目（data/review-queue.json）。
// 线上读不到本地文件，所以只在预览模式里进采集台的线索队列，采纳后走「导出回灌云端」。
let queue = []
try {
  queue = JSON.parse(readFileSync(new URL('../data/review-queue.json', import.meta.url), 'utf8')).items || []
} catch { /* 还没跑过带确证的采集 */ }
const leads = queue.map((q, i) => ({
  id: `rv-${i}`,
  review: true,
  title: q.title,
  sub: `待确证：${(q.reasons || []).join('；')}`,
  conf: (q.score || 0) * 20,
  url: q.url || '',
  source: q.source || '',
  pub: q.date || null,
  brand: q.brand || '',
  ip: q.ip_name || '',
  cat: q.category || 'other',
  region: q.region || 'cn',
  start: q.start_date || null,
  end: q.end_date || null,
}))

writeFileSync(
  new URL('../assets/preview-data.js', import.meta.url),
  header + 'window.PREVIEW_ROWS = ' + JSON.stringify(rows) + ';\nwindow.PREVIEW_LEADS = ' + JSON.stringify(leads) + ';\n',
  'utf8',
)
console.log(`preview-data.js 已生成：${rows.length} 条（${day}），待审线索 ${leads.length} 条`)