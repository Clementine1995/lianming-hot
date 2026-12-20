import { needsRecheck, statusFor } from './status.js'
import { placeholderIp } from './info.js'

const norm = s => String(s || '').normalize('NFKC').toLowerCase().replace(/[\s\p{P}]/gu, '')
const day = s => /^\d{4}-\d\d-\d\d$/.test(s) && Number.isFinite(Date.parse(s)) &&
  new Date(s).toISOString().startsWith(s) ? Date.parse(s) / 86400000 : NaN
const ipOf = x => placeholderIp(x.ip_name) ? '' : norm(x.ip_name)
const copy = /转载|转发自|转自|综合自|摘自|通稿|供稿|援引|编译自|来源[：:]/
const copied = x => copy.test([x.title,x.source,x.snippet].join(' '))
const pairOf = (x,ip,brand) => ip && brand && ip!==brand ? [brand,ip].sort().join('|')+'|'+(x.region||'') : ''

// 同站各频道只能贡献一次。域名只近似出版方，绝不把此统计作为日期确证。
function publisher(url) {
  if (!/^https?:\/\//i.test(url) || !URL.canParse(url)) return ''
  const host = new URL(url).hostname
  return host.split('.').slice(/\.(com|co|net|org)\.[a-z]{2}$/i.test(host) ? -3 : -2).join('.')
}

function add(map, key, value) {
  if (!map.has(key)) map.set(key,new Set())
  map.get(key).add(value)
}

// 只在相同双方、相同地区内比较近两周报道。孤立的 also_urls 缺日期和内容，不补算。
function coverage(rows, now) {
  const groups = new Map(), ips = new Map(), brands = new Map()
  const urls = new Set(rows.map(r=>r.item.url))
  for (const {item:x, pair, ip, brand, status, pending} of rows) {
    if (!pair || status.ended || status.old || pending) continue
    const extra = Array.isArray(x.dateReports) && Array.isArray(x.also_urls) ? x.dateReports.filter(r=>
      r && x.also_urls.includes(r.url) && !urls.has(r.url) && !r.changedAt && !r.dateWithdrawn && !r.error &&
      norm(r.brand)===brand && ipOf(r)===ip && r.region===x.region) : []
    for (const r of [x,...extra]) {
      const age = now - day(r.reportedOn || r.date || r.pub_date)
      if (!(age>=0 && age<14) || copied(r)) continue
      const host = publisher(r.url), title = norm(r.title)
      if (!host || !title) continue
      if (!groups.has(pair)) groups.set(pair,{reports:[],originals:new Set()})
      const excerpt = norm(r.snippet || r.guide?.[0]?.text)
      groups.get(pair).reports.push({url:r.url,age,host,title,excerpt,ip,brand})
    }
  }
  for (const g of groups.values()) {
    // 同题、改标题但沿用整段内容的稿件只取最早一篇。各周再按站点去重。
    const titles = new Set(), excerpts = new Set(), recent = new Set(), previous = new Set()
    for (const r of g.reports.sort((a,b)=>b.age-a.age || a.url.localeCompare(b.url))) {
      if (titles.has(r.title) || excerpts.has(r.excerpt)) continue
      titles.add(r.title)
      if (r.excerpt.length>=24) excerpts.add(r.excerpt)
      g.originals.add(r.url)
      const week = r.age<7 ? recent : previous
      week.add(r.host)
      add(ips,r.ip,r.brand)
      add(brands,r.brand,r.ip)
    }
    g.sources = new Set([...recent,...previous]).size
    g.growth = recent.size - previous.size
  }
  return {groups,ips,brands}
}

// heat / hot 只使用公开资料，供复核队列复用。score 另计此浏览器的偏好和精选。
export function buildInterest(items, today, state = {}, curated = []) {
  const now = day(today)
  const rows = items.map(item=>{
    const ip = ipOf(item), brand = norm(item.brand)
    const pair = pairOf(item,ip,brand)
    return {item,ip,brand,pair,status:item.status || statusFor(item,today),pending:item.pending || needsRecheck(item)}
  })
  const {groups,ips,brands} = coverage(rows,now)
  const follows = new Set((state.follow || []).map(norm))
  const wanted = new Set(state.want), got = new Set(state.got)
  const likedIps = new Set(), likedBrands = new Set()
  for (const {item,ip,brand} of rows) {
    if (!wanted.has(item.url) && !got.has(item.url)) continue
    if (ip) likedIps.add(ip)
    if (brand) likedBrands.add(brand)
  }
  const picks = new Map(curated.map((x,i)=>[x.url, 12 - 6*i/curated.length]))
  const result = new Map()
  for (const {item:x,ip,brand,pair,status,pending} of rows) {
    const age = now - day(x.reportedOn || x.date || x.pub_date)
    const group = groups.get(pair)
    const sources = group?.sources || 0, growth = group?.growth || 0
    const ipPartners = ips.get(ip)?.size || 0, brandPartners = brands.get(brand)?.size || 0
    const original = group?.originals.has(x.url)
    const fresh = age>=0 && age<14 && original
    const events = pending ? [] : status.events.filter(e=>e.kind!=='pending' && Number.isFinite(day(e.date)))
    const starts = new Set(events.filter(e=>e.kind==='start').map(e=>e.date))
    const until = Math.min(...events.filter(e=>e.date>=today).map(e=>day(e.date)-now))
    const active = !pending && !status.ended && !status.old
    const soon = active && until>=0 && until<=7
    const hot = active && fresh && age<7 && ((sources>=2 && growth>0) || (soon && starts.size>=2))

    // 真实临近节点优先。单一组合的稿量和跨品牌频次均封顶，新 IP 也能靠新鲜度进入推荐。
    const recency = age>=0 ? Math.max(0,32-age) : 0
    const breadth = Math.min(8, Math.max(0,ipPartners-1)*3 + Math.max(0,brandPartners-1)*2)
    const press = fresh ? Math.min(12,(sources-1)*5) + (sources>1 ? Math.min(6,Math.max(0,growth)*3) : 0) + breadth : 0
    const urgency = soon ? 80 - until*4 + (starts.size>=2 ? 8 : 0) : 0
    const repeat = group && age>=0 && age<14 && !original
    const heat = active ? urgency + (repeat || copied(x) ? 0 : recency + press) : 0
    const affinity = (ip && follows.has(ip) ? 22 : likedIps.has(ip) ? 12 : 0) +
      (likedBrands.has(brand) ? 6 : 0) + (wanted.has(x.url) ? 8 : got.has(x.url) ? -18 : 0)
    const score = heat ? heat + Math.min(28,affinity) + (picks.get(x.url)||0) * recency/32 : 0
    result.set(x.url,{heat,hot,score,soon,sources,growth,ipPartners,brandPartners})
  }
  return result
}

// 只调整发现页的相对顺序。保留每篇报道，尤其不折叠同组合的不同波次。
export function recommendations(items, interest, domesticFirst=false) {
  const get = x => interest.get(x.url)
  const penalties = new Map()
  // 首页在时效和个人偏好相近时优先有实用信息的条目。纯预告、回顾仍可查。
  const offset = x => {
    if (!domesticFirst || get(x).soon) return 0
    if (x.shopping?.recap) return 24
    return x.shopping?.previewOnly || (!x.shopping && !x.facts?.length && !x.product) ? 10 : 0
  }
  const score = x => get(x).score - (penalties.get(x)||0) - offset(x)
  const region = x => x.region==='cn' ? 0 : x.region==='overseas' ? 2 : 1
  const compare = (a,b) => Number(a.status.ended)-Number(b.status.ended) ||
    Number(a.status.old)-Number(b.status.old) || (domesticFirst && region(a)-region(b)) ||
    Number(get(b).soon)-Number(get(a).soon) ||
    score(b)-score(a) || (a.status.next?.date||'9999').localeCompare(b.status.next?.date||'9999') ||
    (b.reportedOn||b.date||'').localeCompare(a.reportedOn||a.date||'') || a.url.localeCompare(b.url)
  const ranked = [...items].sort(compare)
  const pairs = new Set(), ips = new Map()
  for (const x of ranked) {
    const ip = ipOf(x), pair = pairOf(x,ip,norm(x.brand))
    if (!ip || get(x).soon || !get(x).heat) continue
    const count = ips.get(ip) || 0
    if (pair && pairs.has(pair)) penalties.set(x,24)
    else if (count>=2) penalties.set(x,12)
    pairs.add(pair)
    ips.set(ip,count+1)
  }
  return ranked.sort(compare)
}
