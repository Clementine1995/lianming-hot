// 微信公众号原文的独立发现。不依赖媒体报道正文，也不维护品牌或 IP 名单：
// 只读公开跨品牌目录页（可选补读站内详情页的再链接），行业媒体与品牌一手在发现层分开记录。
import {readFileSync, existsSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {load} from 'cheerio'
import {publicHtml} from '../src/imgcheck.js'
import {isEntityLike} from '../src/split.js'
import {platformLink, parseWeixin, WEIXIN} from './platform-posts.mjs'
import {day, hash, save, shanghai} from './store.mjs'
// 泛词与品类词只用于标注与排序，不用于淘汰：标题没写「联名」的原文同样入库待识别。
export const genericTerms=['联名','联动','联名官宣','限定周边','跨界','官宣','首发','上新','快闪']
export const categoryTerms=['奶茶','咖啡','茶饮','游戏','动漫','潮玩','卡通','餐饮','食品','零食',
  '美妆','服饰','鞋','箱包','珠宝','数码','家电','文创','书店','主题店','乐园','文旅']
// 发现目录清单。品牌与 IP 不进名单，只登记经过实测、能持续给出公开原文直链的跨品牌入口。
// 可用 pilot/local/weixin-origins.json 追加同类目录（追加的是入口，不是账号白名单）。
export const origins=[{
  id:'cle', name:'中国授权展·行业资讯', origin:'https://www.chinalicensingexpo.com',
  list:page=>'https://www.chinalicensingexpo.com/cn/media_center/news?page='+page, pages:3,
  // 2026-12-30 实测：站内详情页 .content 只有 84 字摘要，页内公众号链接全在推荐阅读/下一篇，
  // 与列表页重复、本轮 0 新增，所以默认不补读。其它目录若正文真的引用原文，按需设 detail。
  detail:0
}]
const local=existsSync(new URL('./local/weixin-origins.json',import.meta.url)) ?
  JSON.parse(readFileSync(new URL('./local/weixin-origins.json',import.meta.url),'utf8')) : []

const sleep=ms=>new Promise(r=>setTimeout(r,ms))
const canonical=url=>typeof url==='string' ? url.trim().replace(/^http:/,'https:').split('?')[0].split('#')[0] : ''
function hits(...parts) {
  const s=parts.filter(Boolean).join(' ')
  return [...new Set([...genericTerms,...categoryTerms].filter(t=>s.includes(t)))]
}
// 目录页里的公众号直链与站内详情页链接。锚文本就是文章标题，一并留下作为发现线索。
function scanListing($,base,cfg,pg={}) {
  const direct=[],detail=[]
  for (const el of $('a[href]').toArray()) {
    const href=el.attribs.href, title=$(el).text().replace(/\s+/g,' ').trim().slice(0,120)
    if (/mp\.weixin\.qq\.com\/s\//i.test(href??'')) {
      const hit=platformLink(href); if (hit?.url) direct.push({...hit,entry:cfg.id,via:base,
        slot:pg.kind??'listing',...(pg.term?{term:pg.term}:{}),listedTitle:title,hop:1}); continue
    }
    if (/^\/cn?\/?media_center\/\d+$|^\/media_center\/\d+$/.test(href??''))
      detail.push(cfg.origin+'/cn'+href.replace(/^\/cn?/,''))
  }
  return {direct,detail:[...new Set(detail)]}
}
// 三种发现模式共用一轮读页：目录翻页（泛词/品类/动态词用于排序），以及已登记的搜索入口逐词翻页。
// 2026-12-30 实测的公开搜索入口都给不出原文直链，所以默认没有 search 型入口；登记即用，不再改代码。
export function planPages(cfg,dynamic) {
  const out=[]
  for (let page=1;page<=(cfg.pages??3);page++) out.push({url:cfg.list?.(page),kind:'listing'})
  const terms=[...new Set([...(dynamic??[]),...(cfg.terms??[])])].slice(0,cfg.maxTerms??8)
  if (cfg.search) for (const term of terms)
    for (let page=1;page<=(cfg.searchPages??1);page++) out.push({url:cfg.search(term,page),kind:'search',term})
  return out.filter(p=>p.url)
}
// 站内详情页分两种区块取再链接，并记下来源区块：正文引用与推荐阅读/下一篇不是一回事。
const BODY_BOX=['#js_content','.article-content','.content','.rich_media']
const SLOT_BOX=[['recom','.recom, .recommend, .related'],['next','.next']]
function scanDetail($,via,cfg) {
  const out=[]
  const add=(els,slot)=>{for (const el of els) {
    const hit=platformLink(el.attribs.href??'')
    if (hit?.url&&hit.url!==via) out.push({...hit,entry:cfg.id,via,slot,hop:2,
      listedTitle:$(el).text().replace(/\s+/g,' ').trim().slice(0,120)})
  }}
  // 按容器逐个试，不能一次多选：body 是祖先，选择器会把它排在正文容器前面。
  const body=BODY_BOX.map(s=>$(s)).find(n=>n.length)
  if (body) add(body.find('a[href]').toArray(),'body')
  for (const [slot,sel] of SLOT_BOX) { const box=$(sel); if (box.length) add(box.find('a[href]').toArray(),slot) }
  return out
}
// 动态定向词来自已有活动数据与近期活跃的品牌、IP 和未处理线索，不写死名单。
// 采集输出用 date、云端主表用 pub_date，两种形态都支持；未来开售的活动按开始日也算活跃。
// 主表混着描述词尾巴，只取像实体名的字段值，取不到就退回泛词与品类词。
export function dynamicTerms({rows=[],recent=[],limit=12,days=45,now=Date.now()}={}) {
  const today=shanghai(now), names=new Map()
  const add=(name,score)=>{
    const clean=typeof name==='string'?name.trim():''
    if (clean.length<2||clean.length>24||!isEntityLike(clean)) return
    names.set(clean,Math.max(names.get(clean)??0,score))
  }
  const recentDay=r=>[r.pub_date,r.date,r.start_date].filter(day).sort().at(-1)
  for (const r of rows) {
    const at=recentDay(r); if (!at) continue
    const age=(Date.parse(today)-Date.parse(at))/86400000
    if (age>days||at>today) continue
    const fresh=age<=14?2:1
    add(r.brand,fresh)
    add(r.ip_name,fresh+1) // 作品方更容易出独立官宣
  }
  for (const r of recent) add(typeof r==='string'?r:r?.name??r?.ip_name,r?.score??1)
  return [...names].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).slice(0,limit).map(([name])=>name)
}
function matches(candidate,terms) {
  const text=[candidate.title,...(candidate.paths??[]).map(p=>p.listedTitle)].filter(Boolean).join(' ')
  return [...new Set([...(terms??[]),...genericTerms,...categoryTerms].filter(t=>t&&text.includes(t)))]
}
// 公共链路接入时直接把候选换成现有派生入口的线索行形态，不另建一套读取与识别流程。
// 待接线的一处：platform-posts.mjs 的 entryUrl 只认「已适配稿件地址」和「已核账号帖」，
// 目录页地址会被判为非派生入口。接入时要让登记在 origins 里的目录页也成立（按 entry 记录采信，
// 不是把域名放开给任意页面），否则这里产出的线索进不了 recognition.mjs 的 adapted 判定。
export const asTitles=candidate=>(candidate.paths??[]).map(p=>({
  sourceId:candidate.sourceId??WEIXIN,url:candidate.url,via:p.via,title:candidate.title,
  titleOrigin:'目录锚文本',date:null,...(p.listedTitle&&p.listedTitle!==candidate.title?{listedTitle:p.listedTitle}:{})}))

// 发现：目录页/搜索页 → 原文直链，可选补读站内详情页正文里的再链接。只读公开页面，不登录。
export async function discoverWeixin({read=publicHtml,clock=Date.now,delayMs=400,originsList=[...origins,...local],
  maxArticles,dynamic=[],log=()=>{}}={}) {
  const found=new Map(), declined=new Map(), pagesRead=[],
    stats={listings:0,searches:0,details:0,direct:0,relinked:0,repeat:0}
  const at=()=>new Date(clock()).toISOString()
  const remember=hit=>{
    const key=canonical(hit.url), previous=found.get(key)
    const path={entry:hit.entry,via:hit.via,hop:hit.hop,...(hit.slot?{slot:hit.slot}:{}),
      ...(hit.term?{term:hit.term}:{}),foundAt:at(),...(hit.listedTitle?{listedTitle:hit.listedTitle}:{})}
    if (previous) {
      stats.repeat++
      if (!previous.paths.some(p=>p.via===path.via&&p.hop===path.hop)) previous.paths.push(path)
      previous.title??=hit.title??hit.listedTitle
      return previous
    }
    const record={url:key,title:hit.title??hit.listedTitle??null,sourceId:WEIXIN,paths:[path],foundAt:at(),
      matched:hits(hit.listedTitle,hit.title)}
    found.set(key,record)
    return record
  }
  for (const cfg of originsList) {
    const details=[]
    for (const pg of planPages(cfg,dynamic)) {
      const {url,kind}=pg
      let html
      try { html=await read(url) } catch (e) {
        declined.set(hash([cfg.id,url]),{url,entry:cfg.id,reason:Number.isInteger(e.status)?
          (kind==='search'?'搜索页 HTTP ':'目录页 HTTP ')+e.status:kind==='search'?'搜索页不可读':'目录页不可读'})
        if (kind!=='search') break; continue
      }
      stats[kind==='search'?'searches':'listings']++
      pagesRead.push({entry:cfg.id,kind,url,...(pg.term?{term:pg.term}:{})})
      log(kind,cfg.id,url)
      const {direct,detail}=scanListing(load(html),url,cfg,pg)
      for (const hit of direct) { if (!found.has(canonical(hit.url))) stats.direct++; remember(hit) }
      details.push(...detail.filter(u=>!pagesRead.some(p=>p.url===u)))
      if (kind==='listing'&&!direct.length&&!detail.length) break
      if (delayMs) await sleep(delayMs)
    }
    // 补读站内详情页只为拿到正文里引用的原文；目录若像 CLE 一样只挂推荐阅读，就把 detail 设为 0。
    const want=cfg.detail??0, picked=prioritize(details,dynamic,want)
    for (const url of picked) {
      let html
      try { html=await read(url) } catch (e) {
        declined.set(hash([cfg.id,url]),{url,entry:cfg.id,reason:Number.isInteger(e.status)?
          '详情页 HTTP '+e.status:'详情页不可读'}); continue
      }
      stats.details++; pagesRead.push({entry:cfg.id,detail:url,url}); log('detail',cfg.id,url)
      for (const hit of scanDetail(load(html),url,cfg)) {
        if (!found.has(canonical(hit.url))) stats.relinked++
        remember(hit)
      }
      if (delayMs) await sleep(delayMs)
      if (maxArticles&&found.size>=maxArticles) break
    }
  }
  const candidates=[...found.values()].map(r=>({...r,matched:matches(r,dynamic)}))
  return {candidates,declined:[...declined.values()],stats,pages:pagesRead.length}
}
// 排序只为在有限抓取里先看到相关目录页，不淘汰任何条目，也不是评分。
function prioritize(urls,terms,limit) {
  if (!terms.length) return urls.slice(0,limit)
  const score=u=>terms.reduce((n,t)=>n+(u.includes(t)?1:0),0)
  return [...urls].sort((a,b)=>score(b)-score(a)).slice(0,limit)
}

// 读取并按发现结果分层：可读、纯图、转载、受限。分层只描述原文形态，
// 官方身份仍由 platform-posts.mjs 的 publisherIdentity 判定，这里不做核验。
export async function inspectWeixin(url,{read=publicHtml,clock=Date.now,delayMs=0,parties=[]}={}) {
  if (delayMs) await sleep(delayMs)
  const at=new Date(clock()).toISOString()
  try {
    const html=await read(url), p=parseWeixin(html,url)
    if (p.reprint) return {url,state:'reprint',account:p.account,accountId:p.accountId,date:p.date,
      title:p.title,foundAt:at,reason:'原帖为转载，须另核发布主体'}
    const named=(parties??[]).filter(Boolean).map(tidy)
    // 署名里含已知合作方名＝形态上像发布方原文；官方身份仍由 platform-posts 的 publisherIdentity 判
    const selfNamed=named.length>0&&named.some(n=>n&&tidy(p.account).includes(n))
    const pairs=(p.body.match(/[×]|联名|联动/g)??[]).length
    return {url,state:'readable',account:p.account,accountId:p.accountId,accountBiz:p.accountBiz,
      postId:p.postId,msgId:p.msgId,date:p.date,title:p.title,bodyLen:p.body.length,
      bodyDigest:p.bodyDigest,foundAt:at,
      // 署名含已知合作方名＝形态上像发布方原文；多组配对且署名不在其中＝行业盘点特征
      publisherClass:selfNamed?'party-named':pairs>=4?'industry-roundup':'single-topic'}
  } catch (e) {
    const reason=Number.isInteger(e.status)?'HTTP '+e.status:/^(?:公众号|不是|主链接)/.test(e.message)?
      e.message:'原页读取失败'
    return {url,state:/仅有图片/.test(reason)?'image-only':/HTTP|提示|验证|编号|主链接/.test(reason)?
      'limited':'failed',reason,foundAt:at}
  }
}
const tidy=s=>String(s??'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')

// 手动核验入口：真实跑一轮发现并按状态汇总。不调用模型、不写库、不进定时任务。
if (process.argv[1]===fileURLToPath(import.meta.url)) {
  const arg=k=>{const h=process.argv.find(v=>v.startsWith('--'+k+'='));return h?h.split('=').slice(1).join('='):null}
  const file=new URL('../data/lianming.json',import.meta.url)
  const rows=existsSync(file)&&arg('data')!=='false' ? JSON.parse(readFileSync(file,'utf8')).items??[] : []
  const dynamic=dynamicTerms({rows,limit:Number(arg('terms')??10)})
  const out=await discoverWeixin({maxArticles:Number(arg('articles')??20),dynamic,log:(...a)=>console.error('·',...a)})
  console.log(JSON.stringify({stats:out.stats,declined:out.declined.length,discovered:out.candidates.length,
    dynamic},null,1))
  const report=[]
  for (const c of out.candidates.slice(0,Number(arg('read')??6)))
    report.push(await inspectWeixin(c.url,{parties:dynamic,delayMs:Number(arg('delay')??400)}))
  console.log(JSON.stringify(report,null,1))
  if (arg('json')) save(arg('json'),{...out,inspected:report})
}
