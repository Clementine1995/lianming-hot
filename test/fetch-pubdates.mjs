// 抓 fixtures 里条目的发文日期（pubDate），供日期标注与抽取评测使用。
// 用法：node test/fetch-pubdates.mjs [--only=0,3,12] [--out=test/pubdates.json]
// 只读公开网页，不写库；抓不到的记 null（标注时按「发文日未知」处理）。
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import * as cheerio from 'cheerio'
import { fetchHtml } from '../src/collect.js'

const fx = JSON.parse(readFileSync(new URL('./fixtures.json', import.meta.url), 'utf8'))
const arg = (k) => {
  const a = process.argv.find((x) => x.startsWith(`--${k}=`))
  return a ? a.slice(k.length + 3) : null
}
const only = arg('only') ? new Set(arg('only').split(',').map(Number)) : null
const outPath = arg('out') || fileURLToPath(new URL('./pubdates.json', import.meta.url))
const cache = existsSync(outPath) ? JSON.parse(readFileSync(outPath, 'utf8')) : {}

const DT = /(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})[日]?(?:\s+(\d{1,2}):(\d{2}))?/
const DTFULL = /\d{4}[-/.年]\d{1,2}[-/.月]\d{1,2}日?\s+\d{1,2}:\d{2}/
const iso = (m) =>
  m ? `${m[1]}-${String(m[2]).padStart(2, '0')}-${String(m[3]).padStart(2, '0')}` : null

function pickDate(html) {
  const $ = cheerio.load(html)
  const metas = [
    'meta[property="article:published_time"]',
    'meta[name="publishdate"]',
    'meta[name="PubDate"]',
    'meta[itemprop="datePublished"]',
    'meta[property="og:release_date"]',
    'meta[name="weibo: article:create_at"]',
  ]
  for (const sel of metas) {
    const v = $(sel).attr('content')
    const d = v && iso(DT.exec(v))
    if (d) return { date: d, via: sel }
  }
  const ld = $('script[type="application/ld+json"]').text()
  const ldm = DT.exec(ld || '')
  if (ldm) return { date: iso(ldm), via: 'ld+json' }
  // 正文头部的时间（游民星空 .detail / 网易 .post_info / 门户 .article-info…）
  // 排除侧栏推荐位里的 .time（那些是别的文章的时间）
  const sels = ['.detail', '.post_info', '.article-info', '.article_info', '.pubtime', '.pubTime', '.info', '.time']
  for (const sel of sels) {
    let hit = null
    $(sel).each((_, el) => {
      if (hit) return
      if ($(el).closest('ul.pictxt, aside, .recommend, .hot, .side').length) return
      const t = $(el).text()
      if (!DTFULL.test(t)) return
      const d = iso(DT.exec(t))
      if (d) hit = { date: d, via: sel }
    })
    if (hit) return hit
  }
  // 兜底：正文文本里第一个带时分的日期（门户站点头部常带发文时间）
  const body = $('body').text().slice(0, 6000)
  const m = DTFULL.exec(body)
  if (m) return { date: iso(DT.exec(m[0])), via: 'body-datetime' }
  const m2 = DT.exec(body)
  return m2 ? { date: iso(m2), via: 'body-date' } : { date: null, via: null }
}

const targets = fx.items
  .map((e, i) => ({ i, e }))
  .filter(({ i, e }) => (only ? only.has(i) : true) && e.url && !cache[e.url])

console.log(`待抓 ${targets.length} 条`)
for (const { i, e } of targets) {
  try {
    const html = await fetchHtml(e.url)
    if (!html) throw new Error('空响应')
    const r = pickDate(html)
    cache[e.url] = { date: r.date, via: r.via, at: new Date().toISOString().slice(0, 10) }
    console.log(`[${i}] ${r.date || '—'}  (${r.via || '未找到'})  ${e.title.slice(0, 30)}`)
  } catch (err) {
    cache[e.url] = { date: null, via: null, err: String(err.message || err), at: new Date().toISOString().slice(0, 10) }
    console.log(`[${i}] 抓取失败：${err.message || err}`)
  }
  await new Promise((r) => setTimeout(r, 500))
}
writeFileSync(outPath, JSON.stringify(cache, null, 2) + '\n')
console.log(`写入 ${outPath}`)
