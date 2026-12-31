// 搜索页只产生线索。只有能定位正文的媒体才能提供候选原句，是否上日历由 date-evidence 独立判断。
import { setTimeout as sleep } from 'node:timers/promises'
import config from '../sources.json' with { type:'json' }
import { parseSearch, isNoise, isRumor, isNewsStory } from './collect.js'
import { discoverMissing } from './discovery.js'
import { verifiedAdditions } from '../guide/status.js'

const searchSource = () => config.sources.find(s=>s.id==='so-news') ?? config.supplement ?? undefined
const day = 86400000
const norm = s => String(s||'').normalize('NFKC').toLowerCase().replace(/[\s\p{P}]/gu,'')
const mentions = (x,s) => x.brand && x.ip_name && [x.brand,x.ip_name].every(name=>norm(s).includes(norm(name)))
const pair = x => [norm(x.brand),norm(x.ip_name)].sort().join('|')
const themes = ['官宣','上新 攻略','第二波 周边','快闪','售罄 补货']
export function updateClues(x,text) {
  const clues=[]
  for (const s of text.split(/[。！？；\n]+/)) {
    const tags = s.match(/(?:第.{1,2}|首)[波弹批期]|快闪|预约|预售|套餐|门店|周边|小程序|购买|攻略|售罄|缺货|补货|再贩|下架|取消|延期/g)
    if(tags && (mentions(x,s)||mentions(x,x.title))) clues.push({tags:[...new Set(tags)],quote:s.trim().slice(0,240)})
  }
  return clues.slice(0,8)
}

export function planSearch({items,rows,today,previous={},coverage={},leads}) {
  const additions=verifiedAdditions(items).filter(x=>x.date<=today)
  const discovery=discoverMissing({items:[...items,...additions],coverage,leads,today,external:[...(coverage.discovery||[]),...(previous.external||[])]})
  discovery.supplements=additions
  const date=Math.floor(Date.parse(today)/day)
  const jobs=[]
  const add=(query,owner)=>{if(query&&!jobs.some(j=>j.query===query)) jobs.push({query,owner})}
  add(discovery.queries[date%3])
  const active=discovery.queries.slice(3).filter(q=>q.endsWith('联名 周边'))
  add(active.length ? active[date%active.length] : discovery.queries[(date+1)%3])
  const missing=discovery.candidates
  if(missing.length) add(missing[date%missing.length].query)
  const byUrl=new Map(items.map(x=>[x.url,x]))
  const due=rows.filter(r=>{
    const x=byUrl.get(r.url)
    return x?.brand && x.ip_name && x.region!=='unknown' && r.reviewDays!=null &&
      (!r.searchedOn || Date.parse(today)-Date.parse(r.searchedOn)>=r.reviewDays*day)
  })
  const oldest=(a,b)=>(a.searchedOn||'').localeCompare(b.searchedOn||'')
  due.sort((a,b)=>a.reviewDays-b.reviewDays || oldest(a,b) ||
    Number(!!b.searchHint)-Number(!!a.searchHint) || (byUrl.get(b.url).date||'').localeCompare(byUrl.get(a.url).date||''))
  const seen=new Set()
  // 为其他长期没被补搜的组合保留一位，优先处理不可直接读正文的活动。
  if(due.length>5) due.splice(4,0,due.slice(4).sort(oldest)[0])
  for (const r of due) {
    const x=byUrl.get(r.url)
    if(seen.has(pair(x)) || jobs.length>=8) continue
    seen.add(pair(x))
    add([x.brand,x.ip_name,themes[(r.searchCount||0)%themes.length]].join(' '),r.url)
  }
  return {discovery,jobs}
}

function publicLink(url) {
  if(!URL.canParse(url))return false
  const u=new URL(url)
  return /^https?:$/.test(u.protocol)&&!u.username&&!u.password&&!u.port&&
    /\.[a-z]{2,}$/i.test(u.hostname)&&!/\.(local|internal|localhost)$/i.test(u.hostname)
}

export async function followUp({items,rows,previous={},coverage,leads,today,now,read,selector,recordEvidence,pause=sleep,search=searchSource()}) {
  const {jobs}=planSearch({items,rows,previous,coverage,leads,today})
  const at=new Date(now).toISOString()
  const result={at,searches:[],errors:[],checked:0,manual:[]}
  const byUrl=new Map(items.map(x=>[x.url,x]))
  const external=new Map((previous.external||[]).filter(x=>Date.parse(today)-Date.parse(x.date||x.foundOn)<=30*day).map(x=>[x.url,x]))
  for (const job of search ? jobs : []) {
    const {query,owner}=job
    const row=owner && rows.find(r=>r.url===owner)
    if(row) {row.searchedOn=today; row.searchCount=(row.searchCount||0)+1}
    if(result.searches.length) await pause(search.delayMs)
    const attempt={...job,hits:0}
    result.searches.push(attempt)
    try {
      const html=await read(search.urlTemplate.replace('{keyword}',encodeURIComponent(query)))
      const hits=parseSearch(html,'360资讯·补搜',new Date(now))
      if(!hits.length)throw Error('搜索空页或限流')
      for(const {url,title,date,source,region} of hits) {
        if(!publicLink(url) || byUrl.has(url) || isNoise(title) || isRumor(title) || isNewsStory(title) ||
          date && (date>today || Date.parse(today)-Date.parse(date)>30*day))continue
        const hit={url,title,date,source,region,query,foundOn:today}
        external.set(url,hit)
        attempt.hits++
      }
    } catch(e) {result.errors.push({query,error:e.message})}
  }
  result.external=[...external.values()].sort((a,b)=>b.foundOn.localeCompare(a.foundOn)).slice(0,200)
  const links=new Map(), manual=new Map()
  const associated=new Set(items.flatMap(x=>(x.dateReports||[]).map(r=>r.url)))
  const attach=(row,report)=>{
    if(!selector(report.url)||byUrl.has(report.url)||links.has(report.url))return
    links.set(report.url,{row,report})
  }
  for(const row of rows.filter(r=>r.reviewDays!=null).sort((a,b)=>a.reviewDays-b.reviewDays)) {
    const x=byUrl.get(row.url)
    if(!x?.brand || !x.ip_name)continue
    for(const report of x.dateReports||[]) {
      const last=Date.parse(report.attemptedAt||report.dateContextAt)
      if(!Number.isFinite(last)||Math.floor((now+28800000)/day)-Math.floor((last+28800000)/day)>=row.reviewDays)
        attach(row,report)
    }
    for(const hit of result.external) {
      if(byUrl.has(hit.url)||links.has(hit.url)||associated.has(hit.url)||!mentions(x,hit.title))continue
      if(!selector(hit.url)||x.region!==hit.region||!hit.date||!x.date||
          Math.abs(Date.parse(hit.date)-Date.parse(x.date))>45*day) {
        // 既有组合的站外公告也须可回查。未确认地区、时间或正文时只交人工。
        if(!manual.has(hit.url)) manual.set(hit.url,{...hit,owner:x.url})
        continue
      }
      manual.delete(hit.url)
      attach(row,{...hit,brand:x.brand,ip_name:x.ip_name})
    }
  }
  result.manual=[...manual.values()]
  const ordered=[...links.values()].sort((a,b)=>(a.report.attemptedAt||'').localeCompare(b.report.attemptedAt||''))
  // 为到期的旧证据留出复查名额，避免大量新公告挤掉撤回检查。
  const previousReports=ordered.filter(x=>x.report.attemptedAt).slice(0,3)
  const batch=[...new Set([...previousReports,...ordered])].slice(0,8)
  result.waiting=Math.max(0,ordered.length-8)
  for(const {row,report} of batch) {
    const next={...report,attemptedAt:at}
    result.checked++
    try {
      recordEvidence(next,await read(next.url),at)
      next.dateContextAt=at
      if(!next.dateContext.length && !next.guide?.length && !next.dateWithdrawn && !next.updates.length && !report.dateContext) continue
    } catch(e) {
      next.error=e.message
      result.errors.push({url:next.url,error:e.message})
    } finally {await pause(config.fetch.delayMs)}
    row.dateReports=[...(row.dateReports||[]).filter(r=>r.url!==next.url),next]
  }
  return result
}
