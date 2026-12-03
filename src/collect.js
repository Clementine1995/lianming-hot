import { load } from 'cheerio'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { categorize } from './categorize.js'
import { splitBrandIp } from './split.js'

// 信源配置：加信源只改 sources.json，不改代码
const CONFIG = JSON.parse(readFileSync(new URL('../sources.json', import.meta.url), 'utf8'))
const { publishedAfterDays, fetch: fetchCfg, sources } = CONFIG
const MAX_AGE_MS = publishedAfterDays * 86400000

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// 带重试 + 超时的抓取（失败按 attempt 递增退避，请求间由调用方限流）
async function fetchHtml(url) {
  let lastErr
  for (let attempt = 0; attempt <= fetchCfg.retries; attempt++) {
    try {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), fetchCfg.timeoutMs)
      const res = await fetch(url, {
        headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml' },
        signal: controller.signal,
      })
      clearTimeout(timer)
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`)
      return await res.text()
    } catch (e) {
      lastErr = e
      if (attempt < fetchCfg.retries) {
        await sleep(fetchCfg.retryDelayMs * (attempt + 1))
      }
    }
  }
  throw lastErr
}

// 本地日期格式化（避免 toISOString 的 UTC 偏移导致日期差一天）
function fmtLocal(d) {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

// 把日期文本解析成「YYYY-MM-DD」（本地日期）
function parseDate(raw, now = new Date()) {
  const s = (raw || '').trim()
  if (!s) return null

  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2})$/)
  if (m) return fmtLocal(new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]))

  m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (m) return fmtLocal(new Date(+m[1], +m[2] - 1, +m[3]))

  m = s.match(/^(昨天|前天)\s+(\d{2}):(\d{2})$/)
  if (m) {
    const d = new Date(now)
    d.setDate(d.getDate() - (m[1] === '昨天' ? 1 : 2))
    return fmtLocal(d)
  }

  m = s.match(/^(\d{4})年(\d{1,2})月(\d{1,2})日$/)
  if (m) return fmtLocal(new Date(+m[1], +m[2] - 1, +m[3]))

  m = s.match(/^(\d{1,2})月(\d{1,2})日$/)
  if (m) return fmtLocal(new Date(now.getFullYear(), +m[1] - 1, +m[2]))

  // 相对时间（SocialBeta 常见：X分钟前 / X小时前 / X天前 / 刚刚）
  m = s.match(/^(\d+)\s*分钟前$/)
  if (m) { const d = new Date(now); d.setMinutes(d.getMinutes() - +m[1]); return fmtLocal(d) }
  m = s.match(/^(\d+)\s*小时前$/)
  if (m) { const d = new Date(now); d.setHours(d.getHours() - +m[1]); return fmtLocal(d) }
  m = s.match(/^(\d+)\s*天前$/)
  if (m) { const d = new Date(now); d.setDate(d.getDate() - +m[1]); return fmtLocal(d) }
  if (/^刚刚$/.test(s)) return fmtLocal(now)

  return null
}

function isCollab(title) {
  return /×|联名|联动|携手|梦幻联动|IP|周边/.test(title)
}

const OVERSEAS_RE =
  /日本|韩国|美国|英国|法国|德国|海外|欧美|全球|国际服|日服|韩服|美服|东南亚|港澳台|台服|港服|繁体|外服/

function detectRegion(title) {
  return OVERSEAS_RE.test(title || '') ? 'overseas' : 'cn'
}

// 采集层时效过滤：只保留最近 publishedAfterDays 天的条目（无日期的保留）
function isFresh(item, now) {
  if (!item.date) return true
  return now - new Date(item.date) <= MAX_AGE_MS
}

function parseSocialBeta(html, source) {
  const $ = load(html)
  const items = []
  $('.tit a').each((_, el) => {
    const $a = $(el)
    const title = $a.text().trim()
    const url = $a.attr('href') || ''
    const $con = $a.closest('.con')
    const dateRaw = $con.find('.date').text().trim()
    const tags = $con
      .find('.tag a')
      .map((__, t) => $(t).text().trim())
      .get()
    if (title && url) {
      items.push({
        title,
        url,
        dateRaw,
        date: parseDate(dateRaw),
        tags,
        source,
        category: categorize(source, title),
        region: detectRegion(title),
      })
    }
  })
  return items
}

function parseGamersky(html, source) {
  const $ = load(html)
  const items = []
  $('.t2').each((_, el) => {
    const $t2 = $(el)
    const $a = $t2.find('a').first()
    const title = $a.text().trim()
    const url = $a.attr('href') || ''
    const dateRaw = $t2.closest('li').find('.time').text().trim()
    if (title && url && /news\//.test(url)) {
      items.push({
        title,
        url,
        dateRaw,
        date: parseDate(dateRaw),
        tags: [],
        source,
        category: categorize(source, title),
        region: detectRegion(title),
      })
    }
  })
  return items
}

// 游研社「游研上新」：标题在 a.news-item-text（取第一行），链接 /n/xxx，日期"最新回复：YYYY-MM-DD"
function parseYystv(html, source) {
  const $ = load(html)
  const items = []
  $('a.news-item-text').each((_, el) => {
    const $a = $(el)
    const title = $a.text().trim().split('\n')[0].trim()
    const url = 'https://www.yystv.cn' + ($a.attr('href') || '')
    const infoText = $a.closest('.news-item').find('[class*=latest-info]').first().text().trim()
    const dateRaw = (infoText.match(/\d{4}-\d{2}-\d{2}/) || [''])[0]
    if (title && url && /上新|周边|授权|联名|联动/.test(title)) {
      items.push({
        title,
        url,
        dateRaw,
        date: parseDate(dateRaw),
        tags: [],
        source,
        category: categorize(source, title),
        region: detectRegion(title),
      })
    }
  })
  return items
}

// 新创华「品牌授权」列表：<a href=".../pageView/catid/18/id/xxx/ip/N.html"> 内
// 标题 div.l_hdlbz（"海外消息 | 名侦探柯南 × Bellemaison"）、日期 div.l_sjzh（"2026年11月27日"）
function parseScla(html, source, ipName = '', region = 'cn') {
  const $ = load(html)
  const items = []
  $('a[href*="pageView/catid/18/id/"]').each((_, el) => {
    const $a = $(el)
    const rawTitle = $a.find('.l_hdlbz').first().text().trim()
    if (!rawTitle) return
    // 清洗前缀（兼容「海外消息 |」「【海外消息】」「国内新品」等格式）
    const title = rawTitle
      .replace(/^【?\s*(国内消息|海外消息|国内新品|海外新品)\s*】?\s*[丨|｜:：]?\s*/, '')
      .trim()
    // brand/ip：含「×/联动/联名/携手」用 splitBrandIp 拆；否则是纯周边上新，IP=当前频道 IP 名
    let brand = ''
    let ip_name = ''
    if (/×|(?<![A-Za-z])[xX](?![A-Za-z])|联动|联名|携手/.test(title)) {
      const r = splitBrandIp(title)
      brand = r.brand
      ip_name = r.ip_name
    } else {
      ip_name = ipName
    }
    const url = 'https://www.scla.com.cn' + ($a.attr('href') || '')
    const dateRaw = $a.find('.l_sjzh').first().text().trim()
    if (title && url) {
      items.push({
        title,
        url,
        dateRaw,
        date: parseDate(dateRaw),
        tags: [],
        source,
        category: categorize(source, title, brand, ip_name),
        region,
        brand,
        ip_name,
      })
    }
  })
  return items
}

async function collectSource(source, now) {
  // scla：新创华授权动态，遍历所有 IP × tabs（1=国内, 2=海外）× 分页（每页 9 条）
  if (source.type === 'scla') {
    const items = []
    const ips = source.ips || []
    const tabs = source.tabs || [1, 2]
    const maxPages = source.maxPages || 1
    for (const ip of ips) {
      for (const tab of tabs) {
        for (let page = 1; page <= maxPages; page++) {
          const url = source.urlTemplate
            .replace('{ip}', ip.id)
            .replace('{tab}', tab)
            .replace('{page}', page)
          console.log(`    ${ip.name} tab ${tab} 第 ${page} 页 ...`)
          const html = await fetchHtml(url)
          const pageItems = parseScla(html, `${source.name}·${ip.name}·${tab === 1 ? '国内' : '海外'}`, ip.name, tab === 1 ? 'cn' : 'overseas')
          items.push(...pageItems)
          if (pageItems.length < 9) break // 不足一页说明到底了
          await sleep(fetchCfg.delayMs)
        }
      }
    }
    return items
  }
  if (source.type === 'gamersky') {
    const items = []
    for (const kw of source.keywords) {
      for (let page = 1; page <= fetchCfg.maxPages; page++) {
        const url = source.urlTemplate
          .replace('{keyword}', encodeURIComponent(kw))
          .replace('{page}', page)
        console.log(`    ${kw} 第 ${page} 页 ...`)
        const html = await fetchHtml(url)
        const pageItems = parseGamersky(html, `${source.name}·${kw}`)
        items.push(...pageItems)
        if (pageItems.length < 30) break // 不足一页说明到底了
        await sleep(fetchCfg.delayMs)
      }
    }
    return items
  }
  // yystv：单页无分页
  if (source.type === 'yystv') {
    const html = await fetchHtml(source.url)
    const items = parseYystv(html, source.name)
    await sleep(fetchCfg.delayMs)
    return items
  }
  // socialbeta：单页无分页
  const html = await fetchHtml(source.url)
  const items = parseSocialBeta(html, source.name)
  await sleep(fetchCfg.delayMs)
  return items
}

async function main() {
  const now = new Date()
  const all = []

  for (const source of sources) {
    console.log(`抓取 ${source.name} ...`)
    const items = await collectSource(source, now)
    console.log(`  -> 原始 ${items.length} 条`)
    all.push(...items)
  }

  // 过滤 + 时效 + 去重
  const seen = new Set()
  const result = all
    .filter((it) => isCollab(it.title) || it.source.includes('新创华'))
    .filter((it) => isFresh(it, now))
    .filter((it) => {
      if (seen.has(it.url)) return false
      seen.add(it.url)
      return true
    })
    .map((it) => {
      // 新创华源的 brand/ip 已在 parseScla 里按频道 IP 名设好，不再用 splitBrandIp 覆盖
      if (it.source.includes('新创华')) return it
      const { brand, ip_name } = splitBrandIp(it.title)
      return { ...it, brand, ip_name }
    })
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''))

  mkdirSync('data', { recursive: true })
  writeFileSync(
    'data/lianming.json',
    JSON.stringify({ collectedAt: now.toISOString(), count: result.length, items: result }, null, 2),
    'utf8',
  )

  console.log(`\n=== 采集完成：${result.length} 条（已过滤最近 ${publishedAfterDays} 天）===\n`)
  result.slice(0, 40).forEach((it) => {
    console.log(`[${it.region}][${it.category}][${it.dateRaw}] ${it.title}\n    ${it.url}\n`)
  })
}

main().catch((e) => {
  console.error('采集失败：', e)
  process.exit(1)
})
