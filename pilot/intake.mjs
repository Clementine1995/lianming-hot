// 只匹配本批公开正文。信源、标题和正文均不从云端的自由文本字段拼接。
import { BODY_LIMIT } from './collection-schema.mjs'
import { isNoise, isNewsStory, isRumor } from '../src/collect.js'
import { verifyCollab } from '../src/verify.js'
import { publicData } from '../guide/cloud.js'
import { day, hash, index, revision, shanghai } from './store.mjs'
import { articleURL } from './scan.mjs'
import { marketOf, marketOrder } from './market.mjs'
import { inactive, onHold, physical, proposalIssue, virtualOnly } from './admission.mjs'
import { plan } from './analyze.mjs'
import { priorityOf } from './scheduling.mjs'
import { singleScene } from './recognition-protocol.mjs'

const paths=[
  ['游民星空',/^(?:www|shouyou|ol)\.gamersky\.com\/(?:news|hardware)\/\d{6}\/\d+\.shtml$/],
  ['游研社',/^www\.yystv\.cn\/n\/\d+$/],
  ['新创华',/^www\.scla\.com\.cn\/Cn\/Index\/pageView\/catid\/(?:16|18)\/id\/\d+(?:\/ip\/\d+)?\.html$/],
  ['新京报',/^www\.bjnews\.com\.cn\/detail\/\d+\.html$/],
  ['经济参考报',/^www\.jjckb\.cn\/\d{8}\/[a-f0-9]{32}\/c\.html$/],
  ['网易新闻',/^(?:www|m)\.163\.com\/dy\/article\/[A-Z0-9]{12,24}\.html$/],
  ['台湾电竞新闻',/^esportstw\.com\/\d{4}\/\d\d\/\d+\/?$/],
  ['动漫啦',/^m\.dongman\.la\/news\/c\/\d+\.html$/],
  ['中关村在线',/^diy\.zol\.com\.cn\/\d+\/\d+\.html$/],
  ['ITBEAR',/^www\.itbear\.com\.cn\/html\/\d{4}-\d\d\/\d+\.html$/],
  ['什么值得买',/^post\.smzdm\.com\/p\/[a-z0-9]+\/$/],
  ['JUKSY街星',/^www\.juksy\.com\/article\/\d+$/],
  ['腾讯新闻',/^news\.qq\.com\/rain\/a\/[A-Z0-9]{14,24}$/]
]
const sources={'socialbeta.com':'SocialBeta','nowre.com':'NOWRE','prtimes.com':'PR TIMES'}
export function sourceOf(url) {
  if (typeof url!=='string' || url.length>500 || !url.startsWith('https://') || !URL.canParse(url) ||
      /[?#\\@\s\x00-\x1f]|%(?:00|2e|2f|5c|3f|23|25)/i.test(url)) return
  const u=new URL(url)
  if (u.username || u.password || u.port || u.href!==url) return
  return articleURL(url)?sources[u.hostname]:paths.find(([,re])=>re.test(url.slice(8)))?.[0]
}
export const allowed=url=>!!sourceOf(url)
const canonical=url=>allowed(url) && url.startsWith('https://nowre.com/') && !url.endsWith('/')?url+'/':url
// 网易同一篇稿件在移动站和桌面站各有一个地址，周刊采集只能读 m.163.com，页面规范链接却指向 www.163.com。
// 只合并这一组已核过的镜像，并要求文章编号逐字相同；其他跨域或换编号仍算错页。
const neteaseId=u=>u.protocol==='https:'&&['m.163.com','www.163.com'].includes(u.hostname)?
  /^\/dy\/article\/([A-Z0-9]{12,24})\.html$/.exec(u.pathname)?.[1]:undefined
export function sameArticlePage(ref,url) {
  if (!URL.canParse(ref,url)) return false
  const a=new URL(ref,url)
  if (a.href.replace(/\/$/,'')===url.replace(/\/$/,'')) return true
  const id=neteaseId(a)
  return id!==undefined && id===neteaseId(new URL(url))
}
const text=s=>typeof s==='string' && s.trim() && s.isWellFormed() && !s.includes('\0')
// 标题、原稿和攻略共用。个人字段按标签及取值识别，避免误拦门店地址、微信小程序等公开渠道。
export const sensitive=new RegExp([
  /api[_ -]?key|Bearer\s+\S+|(?:sk-|wbpk_)[\w-]{10,}|(?:token|sharecode|password|cookie|密钥|密码)\s*[=:]/,
  /https?:\/\/\S+\?\S+|https?:\/\/(?:localhost|127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|169\.254\.|\[)|<\s*(?:script|iframe|html|body|div|img|p)\b/,
  /[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?<!\d)1[3-9]\d[ -]?\d{4}[ -]?\d{4}(?!\d)/,
  /(?:(?:收货|收件|邮寄|居住|家庭|联系)地址|住址|收件人|收货人|姓名|联系人|个人微信号?|微信号|微信ID|QQ号|身份证(?:号码?)?|证件号码?|护照号码?|银行卡号)["']?(?:\s*[:=为是]|\s+)\s*\S/,
  /(?:微信|QQ)["']?\s*[:=]\s*\S|(?:微信|QQ)(?:为|是|\s+)\s*[a-z0-9_-]+/,
  /(?:个人微信号?|微信号|身份证号?|证件号)[a-z0-9_-]+|wxid_[a-z0-9_-]+|(?<!\d)\d{6}(?:19|20)\d{9}[\dX](?!\d)/
].map(r=>r.source).join('|'),'i')
const goods=/商品|单品|款式|系列|上架|上市|周边|套餐|联名款|礼盒|定价|售价|售卖|发售|预售|开售|开卖|购买|赠品|兑换|快闪店|限定款|グッズ|販売|発売/
const no=/联名(?:信|协议|倡议|要求|声明|请愿)|请愿|猜测|未官宣|尚未公布|尚未确认|仅为猜想|洽谈|未获授权|整场已结束|活动已结束|已下架|取消发售/
const norm=s=>s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')

function problem(x,t,today,now) {
  if (!allowed(x?.url)) return '非公开单篇白名单地址'
  if (x.unavailable) return '未取得完整正文'
  if (x.public!==true || x.truncated || x.snippet) return '非完整公开正文'
  if (x.hasGuide || onHold(x) || t?.blocked) return t?.blocked || '已有攻略、冲突或撤回'
  if (!text(x.title) || !text(x.body) || x.title.length>300 || x.body.length>BODY_LIMIT ||
      sensitive.test((x.title+'\n'+x.body).normalize('NFKC'))) return '文本缺失、过长或含敏感信息'
  const at=x.checkedAt
  if (typeof at!=='string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(at) ||
      !day(at.slice(0,10)) || !(Date.parse(at)<=now) || shanghai(at)!==today) return '未在当天核读正文'
  if (typeof x.date!=='string' || !day(x.date) || x.date>today || (t?.pub_date && x.date!==t.pub_date)) return '报道日缺失、冲突或晚于今天'
  if (t?.end_date && t.end_date<today) return '已明确结束'
  const age=(Date.parse(today)-Date.parse(x.date))/86400000
  if (t ? age>90 && !(t.start_date>=today || t.end_date>=today) : age>2) return '超出报道窗口且无有效活动期'
  if (x.recognition) return plan(x).skip
  const {title,body}=x
  const question=/[?？]$/.test(title)
  if (isRumor(title) || isRumor(body) || inactive(title+body) || no.test(title+body) || isNewsStory(title) ||
      isNoise(question?title.slice(0,-1):title) || /[吗呢][?？]$/.test(title)) return '传闻或新闻噪声'
  if (virtualOnly(title,body)) return '仅游戏内内容，未见实体商品'
  if (!goods.test(body) || !/联名|联动|合作|携手|跨界|联合推出|コラボ|×/.test(body) ||
      !/官宣|官方|首发|宣布|正式|推出|发售|开售|上市|発売|販売/.test(body)) return '缺实体合作或发布依据'
  if (t && (![t.brand,t.ip_name].every(n=>text(n) && norm(n).length>=2 && norm(body).includes(norm(n))) ||
      norm(t.brand)===norm(t.ip_name))) return '同篇正文未同时命中目标双方'
  if (question && (!t || !verifyCollab({...x,brand:t.brand,ip_name:t.ip_name},true).pass ||
      !physical.test(body))) return '问句缺双方、确证措辞或实物依据'
  return plan(x).skip
}

// 从基础队列和实际回读的主表自动找本轮目标。关联链接仅作核对线索，不把它的攻略套到主文。
export function makeInput(pool,snapshot,now=Date.now()) {
  if (!Array.isArray(pool.items) || !Array.isArray(pool.proposed) || !Array.isArray(snapshot?.items) ||
      (!snapshot.items.length && snapshot.local!==true) ||
      snapshot.detailsAvailable!==true || !Array.isArray(snapshot.details) ||
      !(Date.parse(snapshot.readAt)<=now) || shanghai(snapshot.readAt)!==shanghai(now))
    throw Error('需要当日完整的主表、扩展快照及本轮 proposed、items')
  const known=index(snapshot.items)
  const details=new Map(snapshot.details.map(x=>[x.collab_id,x]))
  const targets=new Map()
  // 统一索引每个主链接的全部原稿，避免多批合并后逐篇反复解析整池 URL。
  const documents=Map.groupBy(pool.items,x=>canonical(x?.url))
  const proposed=new Map()
  for (const r of pool.proposed) {
    const url=canonical(r.url)
    if (!proposed.has(url)) proposed.set(url,[])
    proposed.get(url).push(r)
  }
  function add(row,stage,blocked) {
    const {id,url,brand,ip_name,region,pub_date,start_date,end_date,date_source}=row
    const key=canonical(url)
    if (!text(key) || targets.has(key)) throw Error('目标网址无效或重复，先核对同批主记录')
    if (!blocked && (onHold(row) || proposed.get(key)?.some(onHold))) blocked='待核、冲突、已结束或撤回'
    if (!blocked && (row.collab_type==='licensing' || !brand)) blocked='授权动态无完整商品合作双方'
    targets.set(key,{url:key,stage,brand,ip_name,region,pub_date,blocked,
      ...(stage==='gap'?{id}:{}),...(/推断|推定|模糊/.test(date_source)?{}:{start_date,end_date})})
  }
  for (const r of publicData(snapshot).items) {
    const d=details.get(r.id)
    if (!documents.has(canonical(r.url)) && !proposed.has(canonical(r.url))) continue
    const blocked=r.omit || d && d.state!=='published'?'已撤回或暂停':
      r.guide.length || d?.guide?.length?'已有攻略':undefined
    add(r,'gap',blocked)
  }
  for (const r of pool.proposed) {
    if (r.fragmentId) {
      // 整篇攻略没有场次键，禁止跨场挂接。逐场事实仍随 items 进入匹配。
      if (!targets.has(canonical(r.url))) add(r,'new','多场正文不共用整篇攻略')
      continue
    }
    if (targets.has(canonical(r.url)) && targets.get(canonical(r.url)).stage==='gap') continue
    const blocked=!allowed(r.url)?'非公开单篇白名单地址':known.known(r.url)?'命中已有记录的关联网址':
      proposalIssue(r,documents.get(canonical(r.url))??[],now)
    add(r,'new',blocked)
  }
  const items=pool.items.filter(x=>targets.has(canonical(x?.url))).map(x=>{
    const {url,title,body,date,public:open,checkedAt,hasGuide,dateConflict,dateWithdrawn,unavailable,truncated,snippet,
      pending,conflict,withdrawn,ended}=x
    return {url,title,body,date,public:open,checkedAt,hasGuide,dateConflict,dateWithdrawn,unavailable,truncated,snippet,
      ...(x.recognition?{recognition:x.recognition}:{}),
      pending,conflict,withdrawn,ended}
  })
  return {batch:pool.batch,baseline:hash(snapshot),targets:[...targets.values()],items,unrelated:pool.items.length-items.length}
}

export function select(input,today,now) {
  const docs=[],skipped=[],seen=new Map()
  const targets=new Map(input.targets?.map(t=>[canonical(t.url),t]))
  for (const [i,x] of input.items.entries()) {
    const url=canonical(x?.url)
    const t=targets.get(url)
    const reason=input.targets && !t?'未命中本批目标':problem(x,t,today,now)
    if (reason) skipped.push({line:i+1,reason})
    if (!seen.has(url)) seen.set(url,[])
    seen.get(url).push({x:{...x,url},line:i+1,reason})
  }
  const reasons=new Map()
  for (const [url,group] of seen) {
    const {x}=group[0]
    const conflict=group.some(e=>e.reason || revision(e.x)!==revision(x))
    for (const entry of group.slice(conflict?0:1)) {
      if (!entry.reason) skipped.push({line:entry.line,reason:conflict?'同一网址的正文或核读状态冲突':'同批重复网址'})
    }
    if (conflict) {reasons.set(url,group.find(e=>e.reason)?.reason || '同一网址正文冲突');continue}
    const {title,body,date,checkedAt}=x
    const t=targets.get(url)
    const doc={url,title,body,date,source:sourceOf(url),id:revision(x),checked:checkedAt,updated:checkedAt}
    if (x.recognition) doc.recognition=x.recognition
    const market=singleScene(doc.recognition)?.market??marketOf(doc).market
    docs.push({doc,market:market==='unknown' && ['cn','overseas'].includes(t?.region)?t.region:market,
      gap:t?.stage==='gap',start_date:t?.start_date,end_date:t?.end_date})
  }
  // 选稿顺序与调度一致：先比时间档（P0–P5），同档内再比市场（国内 > 待核 > 海外）。
  // 只够一篇时海外 P1 先于国内 P4，同为 P1 时国内优先。
  docs.sort((a,b)=>{
    const pa=priorityOf({url:a.doc.url,date:a.doc.date,start_date:a.start_date,end_date:a.end_date},today).rank
    const pb=priorityOf({url:b.doc.url,date:b.doc.date,start_date:b.start_date,end_date:b.end_date},today).rank
    if (pa!==pb) return pa-pb
    const m=marketOrder(a,b)
    if (m) return m
    return a.gap-b.gap || b.doc.date.localeCompare(a.doc.date)
  })
  const results=[...targets].map(([url,t])=>({id:t.id,stage:t.stage,url:allowed(url)?url:undefined,
    reason:t.blocked || reasons.get(url) || (!seen.has(url)?'本轮未读主文':null)}))
  return {docs:docs.map(x=>x.doc),skipped,results}
}
