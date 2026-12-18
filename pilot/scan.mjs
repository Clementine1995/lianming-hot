import { setTimeout as sleep } from 'node:timers/promises'
import { listing, article } from './social.mjs'
import { day, record } from './store.mjs'
import { rssDates } from './nowre.mjs'
import { marketOf, marketOrder } from './market.mjs'

const tag = name => 'https://socialbeta.com/tag/' + encodeURIComponent(name)
export const sources = {
  social:tag('跨界联名'), cases:'https://socialbeta.com/campaign',
  fashion:'https://nowre.com/fashion/', sneaker:'https://nowre.com/sneaker/',
  fashion2:'https://nowre.com/fashion/page/2/',
  jp:'https://prtimes.com/topics/keywords/' + encodeURIComponent('コラボ')
}
export function articleURL(url) {
  return /^https:\/\/(?:socialbeta\.com\/campaign\/\d+|nowre\.com\/[\w-]+\/\d+\/[^/?#\s]+\/?|prtimes\.com\/main\/html\/rd\/p\/\d+\.\d+\.html)$/.test(url)
}
const rss = 'https://nowre.com/feed/'
async function fetchHTML(url) {
  if (!Object.values(sources).includes(url) && !articleURL(url) && url!==rss) throw Error('非采集地址')
  const res = await fetch(url, { redirect:'error', signal:AbortSignal.timeout(20000),
    headers:{ 'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36' } })
  const content = res.headers.get('content-type') || ''
  if (!res.ok || !(url===rss ? content.includes('xml') : content.includes('text/html'))) throw Error('非正文 HTTP '+res.status)
  const parts = []
  let size = 0
  for await (const chunk of res.body) {
    if ((size+=chunk.length) > 3000000) throw Error('网页过大')
    parts.push(chunk)
  }
  return Buffer.concat(parts).toString('utf8')
}

// 专题页保留问句和无关键词的标题，宽分类页按合作线索控量，正文再核对。
function intent(feed,title) {
  if (feed === 'social') return true
  if (feed === 'jp') return /コラボ|×|タイアップ|限定|グッズ|予約受付/.test(title) &&
    /発売|販売|ポップアップ|グッズ|アイテム|カフェ|ショップ|店舗|ノベルティ|プレゼント|予約/.test(title)
  return /×|\s[xX]\s|联动|联名|合作|携手|联手|跨界|周边|限定|共同推出/.test(title)
}
const errorText = e => e.name === 'TimeoutError' ? '超时' :
  /^非正文 HTTP \d+$|^网页过大$|^未读到列表$|^缺标题、正文或报道日$/.test(e.message) ? e.message : '读取或解析失败'

export async function scan({ feeds, since, today, limit, base, state, recheck=false, fetchPage=fetchHTML }) {
  const result = { at:new Date().toISOString(),since,today,recheck,feeds:{},duplicates:0,known:0,
    screened:0,outside:0,deferred:0,entries:[],errors:[] }
  const seen = new Set(), queues = []
  let dates = new Map()
  if (!recheck && feeds.some(f=>sources[f].startsWith('https://nowre.com/'))) {
    try { dates = rssDates(await fetchPage(rss)) }
    catch(e) { result.errors.push({feed:'NOWRE RSS',reason:errorText(e)}) }
  }
  for (const feed of feeds) {
    const url = sources[feed]
    const parser = feed === 'jp' ? await import('./prtimes.mjs') :
      url.startsWith('https://nowre.com/') ? await import('./nowre.mjs') : {listing,article}
    try {
      const items = recheck ? Object.values(state).filter(d=>d.feed===feed && d.date>=since && d.date<=today)
        .sort((a,b)=>Number(!!b.unavailable)-Number(!!a.unavailable) || a.checked.localeCompare(b.checked))
        : parser.listing(await fetchPage(url),url,today)
      if (!recheck && !items.length) throw Error('未读到列表')
      const queue = []
      result.feeds[feed] = items.length
      for (const item of items) {
        if (!articleURL(item.url) || (!recheck && !intent(feed,item.title))) { result.screened++; continue }
        if (seen.has(item.url)) { result.duplicates++; continue }
        seen.add(item.url)
        if (base.known(item.url)) { result.known++; continue }
        if (day(item.date) && item.date < since) { result.outside++; continue }
        const prior = state[item.url]
        const hint = marketOf({ ...item,feed,body:prior?.title===item.title ? prior.body : '' })
        queue.push({feed,item,parser,market:hint.market})
      }
      queues.push(queue.sort((a,b)=>Number(!!state[a.item.url])-Number(!!state[b.item.url])))
    } catch(e) { result.errors.push({feed,reason:errorText(e)}) }
  }
  // 不让一个大列表占满全部正文名额。
  const tasks = []
  while (queues.some(q => q.length)) for (const q of queues) if (q.length) tasks.push(q.shift())
  // 同级保留来源轮转。定向复读仍按失败和上次核读时间，不拖延海外撤回核查。
  if (!recheck) tasks.sort((a,b)=>marketOrder(a,b) ||
    Number(!!state[a.item.url])-Number(!!state[b.item.url]) ||
    (a.market==='unknown' ? Number(a.feed==='jp')-Number(b.feed==='jp') : 0))
  result.deferred = Math.max(0,tasks.length-limit)
  for (const {feed,item:{url,source},parser} of tasks.slice(0,limit)) {
    if (fetchPage === fetchHTML) await sleep(450)
    try {
      const doc = parser.article(await fetchPage(url),url,today)
      const prev = state[url]
      if (!doc.date && prev?.date && prev.title===doc.title && prev.body===doc.body) {
        doc.date=prev.date
        doc.dateNote=prev.dateNote
      }
      if (!doc.date && dates.has(url)) {
        doc.date=dates.get(url)
        doc.dateNote='同站 RSS 按原文网址及文章编号核对'
      }
      if (!doc.title || !doc.body || !day(doc.date)) throw Error('缺标题、正文或报道日')
      const time = new Date().toISOString()
      const change = record(state, { ...doc, url, source, feed },time)
      result.entries.push({url,change,date:doc.date,id:state[url].id,inWindow:doc.date>=since && doc.date<=today})
    } catch(e) {
      if (state[url]) state[url].unavailable = true
      result.errors.push({feed,url,reason:errorText(e)})
    }
  }
  return result
}
