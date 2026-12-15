import { load } from 'cheerio'
import { canonicalBrand, canonicalIp } from './dicts.js'

// 作者周刊是待核线索。报道时间取文章署名区，不能拿小节的活动日期代替。
export function parseQQWeekly(html, url, sourceName) {
  const base = url.split(/[?#]/)[0]
  if (!/^https:\/\/news\.qq\.com\/rain\/a\/[a-z0-9]+$/i.test(base)) return []
  const $ = load(html)
  if ($('meta[name="author"]').attr('content') !== '旺旺碎山楂' ||
      !$('title').text().trim().startsWith('【一周联名事件】')) return []
  const dateRaw = $('.media-meta span').first().text().trim()
  const date = dateRaw.match(/^\d{4}-\d{2}-\d{2}\b/)?.[0]
  if (!date || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) return []

  const rows = new Map()
  $('.rich_media_content h3').each((_, el) => {
    const section = $(el).text().trim()
    const match = section.match(/^\d+\s*[｜|]\s*(?:\d+\s*月\s*\d+\s*日(?:\s*[–—至-]\s*\d+\s*日)?\s*)?([^×：]+)×([^×：]+)：(.+)$/)
    if (!match) return
    const clean = s => s.trim().replace(/^《(.+)》$/, '$1')
    const brand = canonicalBrand(clean(match[1]))
    const ip_name = canonicalIp(clean(match[2]))
    const snippet = $(el).nextUntil('h2,h3', 'p').map((_, p) => $(p).text().trim()).get().join(' ').trim()
    if (!brand || !ip_name || !snippet) return
    const key = [brand, ip_name].map(s => encodeURIComponent(s.replace(/\s/g, '').toLowerCase())).join('+')
    if (rows.has(key)) return
    rows.set(key, {
      title: brand + ' × ' + ip_name + '：' + match[3],
      brand, ip_name, date, dateRaw, source: sourceName, url: base + '#pair-' + key,
      region: /海外|日本限定|日服/.test(section) ? 'overseas' : 'cn', snippet,
    })
  })
  return [...rows.values()]
}
