// P0-1.1 微博公开原帖独立发现。不依赖媒体报道外链、不依赖固定品牌/IP 名单、不登录。
//
// 2026-12-30 实测可用入口（详见交付报告）：
//   ✓ 360 网页搜索 `https://www.so.com/s?q=site:weibo.com <词>`：结果卡 h3 a 的 data-mdurl
//     就是微博原帖直链（weibo.com/<uid>/<短码> 或 /2/detail/<编号>），摘要首行带索引日期。
//   ✗ 微博自有搜索 s.weibo.com / m.weibo.cn(api+html) / weibo.com/2/search：全部 Sina Visitor 访客墙。
//   ✗ 搜狗（验证码）、百度（安全验证）、新浪搜索（SPA 空壳）、必应（fetch 无可用结果卡）、
//     360 资讯（不收录微博原帖）。微博开放平台检索需授权，未获授权不在本模块范围。
//   时间排序参数 sort=time / rank=rank_time 对 360 网页搜索无效；时效靠「日期词 + 客户端摘要日筛选」。
//
// 发现只负责找到并核读原帖：复用 platform-posts.mjs 的 parseWeibo 做「编号=账号=时间=正文」同源核验，
// 复用 imgcheck.js 的 publicHtml 取公开页。蓝 V 不是读取条件（parseWeibo 照常读无蓝 V 主帖）。
// 官方身份与合作真实性由后续流程（P0-1.3 / recognition / admission）核实，本模块不签发官宣、
// 不评分、不设信源配额、不加调度或审核流程。无法确认的字段留空。
import {setTimeout as sleep} from 'node:timers/promises'
import {pathToFileURL} from 'node:url'
import {load} from 'cheerio'
import {publicHtml} from '../src/imgcheck.js'
import {parseWeibo,platformLink} from './platform-posts.mjs'
import {day,shanghai} from './store.mjs'

export const WEIBO_DISCOVERY='weibo-discovery'
const ENGINE='https://www.so.com/s?q='
const SITE='site:weibo.com '
// 泛词与品类词是「事件/品类」词，不是品牌或 IP 名单；新品牌/新 IP 靠这些词与动态词浮出。
export const GENERIC_WORDS=['联名','联名 官宣']
export const CATEGORY_WORDS=['茶饮 联名','游戏 联动']
const DEFAULT_MAX_QUERIES=10, DEFAULT_MAX_READS=12, DEFAULT_WINDOW_DAYS=30

const tidy=s=>String(s??'').replace(/[​﻿]/g,'').replace(/\s+/g,' ').trim()
// 动态检索词只取像实体的名字：去书名号、限长、排除纯数字/符号与产品后缀词。
export function cleanName(s){
  if(typeof s!=='string') return ''
  const n=tidy(s.replace(/[《》]/g,''))
  if(n.length<2||n.length>20||!/[\p{L}]/u.test(n)) return ''
  if(/^(?:款|机|礼盒|周边|新品|新款|系列|详情|活动|联名|联动|官方|旗舰)$/.test(n)) return ''
  return n
}
// 从本地采集行（data/lianming.json 等）取近期活跃的品牌/IP 名作动态检索词。只读，不写词表。
export function leadNames(rows,{limit=6,since}={}){
  const freq=new Map()
  for(const r of Array.isArray(rows)?rows:[]){
    if(since && String(r.date||r.pub_date||'')<since) continue
    for(const k of ['brand','ip_name']){
      const n=cleanName(r[k]); if(n) freq.set(n,(freq.get(n)||0)+1)
    }
  }
  return [...freq.entries()].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).slice(0,limit).map(([n])=>n)
}
// 检索计划：日期词泛词（时效最好）→ 泛词 → 品类词 → 动态词。按 query 去重、总量封顶。
export function queryPlan({names=[],now=Date.now(),maxQueries=DEFAULT_MAX_QUERIES}={}){
  const month=String(+shanghai(now).slice(5,7))
  const plan=[],seen=new Set()
  const add=(label,words,kind)=>{
    const query=SITE+words
    if(seen.has(query)) return
    seen.add(query); plan.push({label,words,query,kind})
  }
  for(const w of GENERIC_WORDS) add('泛词·'+w+'·'+month+'月',w+' '+month+'月','dated')
  for(const w of GENERIC_WORDS) add('泛词·'+w,w,'generic')
  for(const w of CATEGORY_WORDS) add('品类·'+w,w,'category')
  for(const raw of names){ const n=cleanName(raw); if(n) add('动态·'+n,n+' 联名','dynamic') }
  return plan.slice(0,Math.max(1,maxQueries))
}
// 结果卡：直链在 data-mdurl，索引日期在 p.res-desc 首行「YYYY年M月D日 - …」。
export function parseSearchCards(html){
  const $=load(html),rows=[]
  $('.res-list').each((i,el)=>{
    const $el=$(el),a=$el.find('h3 a').first()
    const mdurl=a.attr('data-mdurl')||''
    const desc=tidy($el.find('p.res-desc').first().text())
    const m=/^(\d{4})年(\d{1,2})月(\d{1,2})日/.exec(desc)
    rows.push({title:tidy(a.text()),mdurl,snippet:desc.slice(0,200),
      summaryDate:m?m[1]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0'):null})
  })
  return rows
}
// 搜索给出的直链常带 mod/type/sudaref 等展示参数或 www 主机；剥掉后交 platformLink 统一归一。
// 路径已唯一确定主帖，剥参数安全；账号主页/话题页（/u/、/p/、自定义域名）会被 platformLink 拒收。
export function normalizeWeiboUrl(raw){
  if(typeof raw!=='string'||!raw) return null
  const s=raw.trim().split(/[?#]/)[0].replace(/^http:/i,'https:')
    .replace(/^https:\/\/www\.weibo\.com\//i,'https://weibo.com/')
  const hit=platformLink(s)
  return hit?.url?hit:null
}
const blockedPage=(html,bytes)=>bytes<8000||/安全验证|环境异常|访问受限|操作频繁/.test(html.slice(0,6000))
const cutoffOf=(today,days)=>{
  const t=Date.parse(today+'T00:00:00+08:00')-days*86400000
  return shanghai(t)
}
// 主流程：检索 → 归一去重 → 时效分层 → 核读原帖。read 可注入以便离线测试。
export async function discoverWeibo({names=[],now=Date.now(),read=publicHtml,maxQueries=DEFAULT_MAX_QUERIES,
  maxReads=DEFAULT_MAX_READS,windowDays=DEFAULT_WINDOW_DAYS,delayMs=1500,readDelayMs=1200,onProgress}={}){
  const today=shanghai(now),cutoff=cutoffOf(today,windowDays)
  const plan=queryPlan({names,now,maxQueries})
  const queries=[],byUrl=new Map()
  for(const p of plan){
    if(queries.length) await sleep(delayMs)
    const url=ENGINE+encodeURIComponent(p.query)
    const q={label:p.label,words:p.words,kind:p.kind,query:p.query,url,bytes:0,cards:0,blocked:false,error:null}
    let html
    try{ html=await read(url); q.bytes=html.length }
    catch(e){ q.error=Number.isInteger(e.status)?'HTTP '+e.status:String(e?.message||e); queries.push(q); onProgress?.(q); continue }
    const cards=parseSearchCards(html)
    q.cards=cards.length
    if(!cards.length&&blockedPage(html,q.bytes)) q.blocked=true
    for(const c of cards){
      const hit=normalizeWeiboUrl(c.mdurl)
      if(!hit) continue
      const prev=byUrl.get(hit.url)
      if(prev){
        if(!prev.entries.some(e=>e.query===p.query)) prev.entries.push({label:p.label,query:p.query})
        if(!prev.summaryDate&&c.summaryDate) prev.summaryDate=c.summaryDate
        continue
      }
      byUrl.set(hit.url,{url:hit.url,alias:c.mdurl,summaryDate:c.summaryDate,listTitle:c.title,
        snippet:c.snippet,entries:[{label:p.label,query:p.query}]})
    }
    queries.push(q); onProgress?.(q)
    if(q.blocked) break // 限流即停，保留已发现，不继续撞墙
  }
  // 时效分层：近期摘要日(0) > 无摘要日(1) > 明确过旧(2)。同层按摘要日新→旧。
  const tier=c=>c.summaryDate&&day(c.summaryDate)?(c.summaryDate>=cutoff?0:2):1
  const candidates=[...byUrl.values()].sort((a,b)=>tier(a)-tier(b)||
    String(b.summaryDate||'').localeCompare(String(a.summaryDate||'')))
  const items=[]
  let reads=0
  for(const c of candidates){
    const base={sourceId:WEIBO_DISCOVERY,url:c.url,alias:c.alias,entries:c.entries,
      summaryDate:c.summaryDate,listTitle:c.listTitle,public:true}
    if(tier(c)===2){ items.push({...base,status:'stale',reason:'摘要日早于时效窗口，本轮未核读'}); continue }
    if(reads>=maxReads){ items.push({...base,status:'not-read',reason:'本轮核读额度用尽'}); continue }
    if(reads) await sleep(readDelayMs)
    reads++
    const rec={...base}
    try{
      const post=parseWeibo(await read(c.url),c.url)
      Object.assign(rec,{status:'read',title:post.title,date:post.date,account:post.account,
        accountId:post.accountId,postId:post.postId,certified:post.certified,
        body:post.body,bodyDigest:post.bodyDigest})
    }catch(e){
      const failure=Number.isInteger(e.status)?'HTTP '+e.status:String(e?.message||e)
      rec.status='read-failed'; rec.failure=failure
      rec.access=/^HTTP [345]|访客|验证|环境异常|操作频繁/.test(failure)?'restricted':'verify-failed'
    }
    items.push(rec)
  }
  return {sourceId:WEIBO_DISCOVERY,engine:'360-web',today,windowDays,cutoff,
    queries,discovered:byUrl.size,
    read:items.filter(x=>x.status==='read').length,
    failed:items.filter(x=>x.status==='read-failed').length,
    restricted:items.filter(x=>x.access==='restricted').length,
    stale:items.filter(x=>x.status==='stale').length,
    notRead:items.filter(x=>x.status==='not-read').length,
    items}
}

// 手动试跑入口（不接入日采）：node pilot/weibo-discovery.mjs [--from-data] [--names a,b] [--max-reads N] [--json 路径]
const isMain=process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href
if(isMain){
  const {readFileSync,writeFileSync}=await import('node:fs')
  const {fileURLToPath}=await import('node:url')
  const arg=k=>{const i=process.argv.indexOf('--'+k);return i<0?undefined:process.argv[i+1]}
  let names=[]
  if(process.argv.includes('--from-data')){
    try{
      const rows=JSON.parse(readFileSync(new URL('../data/lianming.json',import.meta.url),'utf8'))
      const since=shanghai(Date.now()-21*86400000)
      names=leadNames(Array.isArray(rows)?rows:rows.items,{limit:6,since})
    }catch{}
  }
  const extra=arg('names'); if(extra) names.push(...extra.split(','))
  const maxReads=arg('max-reads')?+arg('max-reads'):8
  const maxQueries=arg('max-queries')?+arg('max-queries'):DEFAULT_MAX_QUERIES
  console.log('动态检索词:',names.join(' / ')||'(无)')
  const result=await discoverWeibo({names,maxReads,maxQueries,onProgress:q=>
    console.log(`[${q.label}] cards=${q.cards} bytes=${q.bytes}${q.blocked?' 限流':''}${q.error?' '+q.error:''}`)})
  console.log(`\n发现 ${result.discovered} 条原帖；核读成功 ${result.read}，核验/读取失败 ${result.failed}（受限 ${result.restricted}），过旧 ${result.stale}，未读 ${result.notRead}`)
  for(const x of result.items.filter(i=>i.status==='read'))
    console.log(`  ✓ ${x.date} ${x.account}${x.certified?'(蓝V)':''} | ${x.title.slice(0,50)} | ${x.url}`)
  for(const x of result.items.filter(i=>i.status==='read-failed'))
    console.log(`  ✗ ${x.access} ${x.failure} | ${x.url}`)
  const out=arg('json')||fileURLToPath(new URL('../data/weibo-discovery-'+result.today+'.json',import.meta.url))
  writeFileSync(out,JSON.stringify(result,null,2))
  console.log('已写出:',out)
}