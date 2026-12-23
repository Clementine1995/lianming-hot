import { load } from 'cheerio'

// NOWRE 的分类标签保留了合作方全名，避免把镜框型号、设计师头衔等拼进实体。
export function parseNowre(html, sourceName, onTitle) {
  const $ = load(html, { xml: true })
  const rows = []
  const seen = new Set()
  $('rss > channel > item').each((_, el) => {
    const field = (k) => $(el).children(k).text().trim()
    const id = field('guid').match(/^https?:\/\/nowre\.com\/\?p=(\d+)$/)?.[1]
    const url = field('link').split(/[?#]/)[0]
    const slug = url.match(/^https:\/\/nowre\.com\/[\w-]+\/(\d+)\/[^/]+\/?$/)
    if (!id || slug?.[1] !== id) {
      onTitle?.({reason:'RSS 编号与原文路径不符'})
      return
    }

    const dateRaw = field('pubDate')
    const timestamp = Date.parse(dateRaw)
    const date = Number.isFinite(timestamp) ? new Date(timestamp + 8 * 3600000).toISOString().slice(0, 10) : null
    const title = field('title').replace(/\s+[xX]\s+/g, ' × ')
    onTitle?.({url,title,date})
    if (!date || seen.has(id)) return
    const parts = title.split(/×|携手/).map((s) => s.trim())
    if (parts.length !== 2 || !/^[^，。！？：:]{2,40}$/.test(parts[0])) return
    const brand = parts[0]
    const tags = $(el).children('category').map((_, e) => $(e).text().trim()).get()
    const names = tags.flatMap((s) => s.split(' / ')).filter((s) => s.length >= 2 && !/^(时尚|科技|生活|球鞋|现客视点)$/.test(s))
    const right = parts[1].split(/推出|发布|全新|联名|系列|限量|即将|正式/)[0].trim()
    const tag = names.sort((a, b) => b.length - a.length).find((s) => {
      const r = right.toLowerCase(), n = s.toLowerCase()
      return r === n || r.startsWith(n + ' ') || r.endsWith('品牌 ' + n)
    })
    if (!tag || brand.toLowerCase() === tag.toLowerCase()) return
    const ip_name = right.toLowerCase().endsWith('品牌 ' + tag.toLowerCase()) ? right.slice(-tag.length) : right.slice(0, tag.length)
    const snippet = field('description')
    const region = /中国大陆|中国内地|国行/.test(title + snippet) ? 'cn' : 'overseas'
    seen.add(id)
    rows.push({ title, url, dateRaw, date, tags, source: sourceName, snippet, region, brand, ip_name })
  })
  return rows
}
