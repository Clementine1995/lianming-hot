// 只在给定快照和站外线索间查漏。查询、核实和入库是独立步骤，本模块不联网、不写文件。
import { isCollab, isNewsStory, isNoise, isRumor } from './collect.js'
import { canonicalBrand, canonicalIp, roleOf } from './dicts.js'
import { reliablePair, isEntityLike } from './split.js'

const norm = s => canonicalIp(canonicalBrand(s)).normalize('NFKC').toLowerCase().replace(/[\s\p{P}]/gu, '')
const validDate = s => /^\d{4}-\d\d-\d\d$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().startsWith(s)
const list = rows => Array.isArray(rows) ? rows : Array.isArray(rows?.items) ? rows.items : []
const copy = /转载|转发自|转自|综合自|摘自|通稿|供稿|援引|编译自|来源[：:]/

function link(value) {
  if (typeof value !== 'string' || !/^https?:\/\//i.test(value) || !URL.canParse(value)) return
  const u = new URL(value)
  if (u.username || u.password) return
  if (!/^#(?:d\d+$|pair-)/.test(u.hash)) u.hash = ''
  for (const k of [...u.searchParams.keys()]) if (/^utm_/i.test(k)) u.searchParams.delete(k)
  return u.href
}

function aliases(raw) {
  if (typeof raw === 'string' && raw.trim().startsWith('[')) {
    try { raw = JSON.parse(raw) } catch { return [] }
  }
  return [raw].flat().map(link).filter(Boolean)
}

function entities(x, title) {
  let { brand, ip_name = x.ip } = x
  if (!brand || !ip_name) {
    const pair = reliablePair(title)
    if (!pair.ok) return
    brand = pair.brand
    ip_name = pair.ip_name
  }
  if (!brand || !ip_name || typeof brand !== 'string' || typeof ip_name !== 'string') return
  if (roleOf(brand) === 'ip' && roleOf(ip_name) === 'brand') [brand, ip_name] = [ip_name, brand]
  const names = [brand, ip_name].map(norm).sort()
  if (names[0] && names[0] !== names[1]) return {
    brand: canonicalBrand(brand), ip_name: canonicalIp(ip_name), key: names.join('|'),
  }
}

// 聚合条件是双方尚未收录。同一组合的不同商品、波次或市场仍须逐条核实。
export function discoverMissing({ items, coverage = {}, leads = [], recall = {}, external = [], today }) {
  if (!validDate(today)) throw new Error('查漏需要有效的复核日 YYYY-MM-DD')
  const age = date => (Date.parse(today) - Date.parse(date)) / 86400000
  const known = new Set(), urls = new Set(), ips = new Set(), active = new Map()
  for (const x of list(items)) {
    for (const u of [link(x.url), ...aliases(x.also_urls)]) if (u) urls.add(u)
    const pair = entities(x, x.title || '')
    if (pair) known.add(pair.key)
    const ip = canonicalIp(pair?.ip_name || x.ip_name || x.ip)
    if (ip) ips.add(norm(ip))
    const date = x.date || x.pub_date
    if (ip && validDate(date) && date <= today && age(date) < 14 && (!x.end_date || x.end_date >= today) &&
        !copy.test(x.title) && !/^(?:联名|联动)?内容$/.test(ip)) {
      if (!active.has(ip)) active.set(ip, new Set())
      active.get(ip).add(pair?.key || norm(x.title))
    }
  }

  // 老版周刊差异表只存标题和链接，报道日期与双方取同一小节对应的待审行。
  const queue = new Map(list(leads).map(x => [x.url, x]))
  const weekly = list(coverage.supplements?.leads)
  for (const x of weekly) if (x.possibleMatch) urls.add(link(x.url))
  const groups = new Map(), seen = new Set()
  const counts = { input: 0, duplicate: 0, filtered: 0, known: 0, candidates: 0, newIps: 0, confirmed: 0 }
  const sources = [
    ['盘点漏采', [...list(coverage.recall?.misses), ...list(recall.misses)]],
    ['周刊', weekly.map(x => ({ ...queue.get(x.url), ...x }))],
    ['待审', list(leads)],
    ['站外搜索', list(external)],
  ]
  for (const [kind, rows] of sources) for (const x of rows) {
    counts.input++
    const url = link(x?.url)
    if (!url) { counts.filtered++; continue }
    if (url && seen.has(url)) { counts.duplicate++; continue }
    if (url && urls.has(url)) { counts.known++; continue }
    const title = String(x.title || x.pair || '').trim()
    const date = x.date || x.pub_date || x.issue || null
    const current = [x.start_date, x.end_date].some(d => validDate(d) && d >= today)
    if (!title || x.entityOk === false || x.pairOk === false ||
        (date && (!validDate(date) || date > today || (age(date) > 30 && !current))) ||
        (validDate(x.end_date) && x.end_date < today) ||
        (!isCollab(title) && !/(?<![a-z])x(?![a-z])/i.test(title)) ||
        isRumor(title) || isNoise(title) || isNewsStory(title) ||
        /联名(?:反对|要求|抵制|施压|请愿)|筹备中/.test(title) ||
        /请愿|标题拆不出|传闻|尚未官宣/.test(x.reasons)) {
      counts.filtered++
      continue
    }
    const pair = entities(x, title)
    if (!pair || !isEntityLike(pair.brand) ||
        (!isEntityLike(pair.ip_name) && !title.includes('《' + pair.ip_name + '》')) ||
        /^(?:新片|手柄|巨制|玩具|只有玩具)$/.test(pair.ip_name)) {
      counts.filtered++
      continue
    }
    seen.add(url)
    if (known.has(pair.key)) { counts.known++; continue }
    const source = x.source || new URL(url).hostname
    if (!groups.has(pair.key)) groups.set(pair.key, { ...pair, sources: [] })
    groups.get(pair.key).sources.push({ url, title, date, source, kind, ...(x.query && { query: x.query }) })
  }

  const candidates = []
  for (const { brand, ip_name, sources } of groups.values()) {
    sources.sort((a,b) => (b.date || '').localeCompare(a.date || ''))
    const { url, title, source, date } = sources[0]
    const newIp = !ips.has(norm(ip_name))
    const reasons = [...new Set(sources.map(s => s.kind))]
    // 媒体域名和近期报道仅决定补搜顺序。转载即使跨域也不代表两份独立证据。
    const domains = new Set(), titles = new Set()
    for (const s of sources) {
      const key = norm(s.title)
      if (copy.test(s.title + s.source) || titles.has(key)) continue
      const host = new URL(s.url).hostname
      domains.add(host.split('.').slice(/\.(?:com|co|net|org)\.[a-z]{2}$/i.test(host) ? -3 : -2).join('.'))
      titles.add(key)
    }
    const recent = date && age(date) < 7
    if (domains.size > 1) reasons.push('多站提及')
    if (newIp) reasons.push('库内未见该 IP')
    if (recent) reasons.push('近 7 天报道')
    if (!date) reasons.push('报道日待核')
    const priority = (domains.size > 1 ? 4 : 0) + (recent ? 2 : 0) + Number(newIp)
    candidates.push({ brand, ip_name, title, url, source, date, newIp, status: '待核实',
      priority, reasons, sources, query: [brand, ip_name, '联名 官宣'].join(' ') })
  }
  candidates.sort((a,b) => b.priority - a.priority || (b.date || '').localeCompare(a.date || '') || a.url.localeCompare(b.url))
  counts.candidates = candidates.length
  counts.newIps = new Set(candidates.filter(x => x.newIp).map(x => norm(x.ip_name))).size

  // 宽搜置前，空库也能发现双方都从未出现过的合作。近期活跃 IP 和外部新 IP 再各搜其他合作方。
  const queries = new Set([Number(today.slice(5, 7)) + '月 联名 官宣', '本周 联动 上新', '一周联名事件'])
  const trending = [...active].sort((a,b) => b[1].size - a[1].size).slice(0, 3)
  for (const [ip] of trending) queries.add(ip + ' 联名 周边')
  for (const x of candidates) {
    if (x.newIp) queries.add(x.ip_name + ' 联动 官宣')
    queries.add(x.query)
  }
  return { candidates, queries: [...queries], counts }
}
