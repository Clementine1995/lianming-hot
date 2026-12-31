// 报道引用的公开微信图文与微博主帖。平台名称不是官宣依据：原页必须自证「请求的编号 = 实际主帖
// 编号 = 发布账号 = 发布时间 = 正文」属于同一条记录，身份还要能落到数字账号 ID 或逐字署名上。
// 读不到、只有图片、编号错配或转载，一律只留失败原因。
import {readFileSync} from 'node:fs'
import {load} from 'cheerio'
import {canonicalBrand} from '../src/dicts.js'
import {cleanBody} from '../src/article-text.js'
import {accountPost} from '../src/account-platforms.js'
import {sourceOf} from './intake.mjs'
import {classifyPublisher} from './evidence.mjs'
import {day, hash, shanghai} from './store.mjs'
import {citedLines, ownsParty, sentences, singleScene} from './recognition-protocol.mjs'
import {proposalIssue} from './admission.mjs'

export const WEIXIN='linked-weixin', WEIBO='linked-weibo'
// 指定账号主动发现（P0-1.1）：编号来自新浪账号列表，正文与发布者以微博主帖核实。
// 与 linked-weibo（媒体引荐）相对：本入口无报道 via，身份只认已核配置账号或认证逐字署名。
export const WEIBO_ACCOUNT='weibo-account'
export const platformIds=[WEIXIN,WEIBO]
const MAX_POSTS=4, detail=id=>'https://weibo.com/2/detail/'+id
// 分享与统计参数不改变图文编号。剥掉后仍以原页回显的规范链接为准。
const TRACK=new Set(['scene','sharer','sharershare','sharersign','srcid','mpshare','chksm','from',
  'subscene','enterid','clicktime','jumpfrom','wm','uctrack','ref','refer_flag','pagetype','is_hot'])
const tracking=k=>TRACK.has(k.toLowerCase())||/^utm_|^fbclid$/.test(k)
// 已配置账号的昵称与认证主体经过账号页与原帖双重核验，这里的数字 ID 与微博 uid 同源。
const catalog=JSON.parse(readFileSync(new URL('../sources.json',import.meta.url)))
const knownAccounts=catalog.sources.flatMap(s=>(s.accounts??[]).map(a=>({...a,sourceId:s.id})))

const tidy=s=>String(s??'').replace(/[​﻿]/g,'').replace(/\s+/g,' ').trim()
const nospace=s=>String(s??'').replace(/\s/g,'')
const decode=s=>s.replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&lt;/g,'<')
  .replace(/&gt;/g,'>').replace(/&amp;/g,'&')
// 样式表类名带构建哈希，只认末段类名，不写死整串类名。
const token=el=>(el.attribs?.class??'').split(/\s+/).filter(Boolean).map(c=>c.split('__').pop())
const withTokens=(scope,...names)=>scope.find('*').toArray().filter(el=>
  names.some(n=>token(el).includes(n)))
const text=s=>String(s??'').replace(/\u00a0/g,' ').split(/\r?\n/)
  .map(line=>line.replace(/\s+/g,' ').trim()).filter(Boolean).join('\n')
const strip=text=>nospace(String(text??'').replace(/<[^>]*>/g,''))
// 微博数字编号右移 22 位加固定偏移即发布秒，用来补全年份并校验页面显示的相对时间。
const weiboEpoch=mid=>Number(BigInt(mid)>>22n)+515483462
// 北京自然日 'YYYY-MM-DD'（与 iso 的日期口径一致）。
const bjDay=ms=>new Date(ms+8*3600000).toISOString().slice(0,10)
// 由数字 MID 还原发布日（北京自然日）：主帖核验失败时仍可用它核对列表/详情日期与发现窗口。
export const weiboPostDay=mid=>/^\d{10,20}$/.test(String(mid)) ? bjDay(weiboEpoch(mid)*1000) : undefined
// 页面省略年份，新帖还常显示「N小时前」「昨天 HH:MM」。两种写法都要与编号还原出的时刻自洽，否则按错配处理。
function shownTime(at,epoch,now) {
  const iso=new Date((epoch+8*3600)*1000).toISOString(), age=now-epoch*1000
  const abs=/^(\d{1,2})-(\d{1,2})\s+(\d{1,2}):(\d{2})$/.exec(at)
  if (abs) return iso.slice(5,7)===abs[1].padStart(2,'0')&&iso.slice(8,10)===abs[2].padStart(2,'0')&&
    iso.slice(11,16)===abs[3].padStart(2,'0')+':'+abs[4] ? iso.slice(0,10) : null
  const mins=/^(\d{1,4})分钟前$/.exec(at), hours=/^(\d{1,2})小时前$/.exec(at)
  if (at==='刚刚') return age>=0&&age<15*60000 ? iso.slice(0,10) : null
  if (mins) return age>=0&&Math.abs(age/60000-+mins[1])<=2 ? iso.slice(0,10) : null
  if (hours) return age>=0&&Math.abs(age/3600000-+hours[1])<=1.5 ? iso.slice(0,10) : null
  // 「昨天」按北京自然日比较：发布日是核读日的前一个北京日历日（跨月、跨年由日期运算保证）。
  const yest=/^昨天\s*(\d{1,2}):(\d{2})$/.exec(at)
  if (yest) return iso.slice(11,16)===yest[1].padStart(2,'0')+':'+yest[2]&&
    iso.slice(0,10)===bjDay(now-86400000) ? iso.slice(0,10) : null
  return null
}
// Next.js 的 flight 载荷是转义后的 JS 字符串，逐段解开后才是可比的页面事实。
function flights(html) {
  return [...html.matchAll(/self\.__next_f\.push\(\[1,"([\s\S]*?)"\]\)/g)]
    .map(m=>{try {return JSON.parse('"'+m[1]+'"')} catch {return ''}}).join('')
}
export function parseWeibo(html,url,now=Date.now()) {
  const id=/^https:\/\/weibo\.com\/2\/detail\/([0-9A-Za-z]{6,20})$/.exec(url)?.[1]
  if (!id) throw Error('不是微博主帖地址')
  const $=load(html)
  if (/Visitor|环境异常|操作频繁/.test(tidy($('title').text())+html.slice(0,4000)))
    throw Error('微博访客验证页，未取主帖')
  const payload=flights(html)
  // 页面路由段回显请求的帖子编号，说明渲染的就是这条主帖（前导空段数量随构建变化，不参与匹配）。
  if (!payload.includes('"2","detail","'+id+'"]')) throw Error('页面未按请求编号渲染')
  const records=[...payload.matchAll(/"id":"(\d{16})","uid":"(\d{5,12})","header":/g)]
  if (records.length!==1) throw Error(records.length?'页面主帖记录不唯一，含转发或多条'
    :'页面没有可核的主帖记录')
  const start=records[0].index, [postId,accountId]=records[0].slice(1)
  // 请求编号就是数字 MID 时，必须与实际主帖记录的编号逐字一致（短码无法离线换算，沿用路由回显核验）。
  if (/^\d+$/.test(id)&&String(postId)!==id) throw Error('主帖编号与请求编号不一致')
  // 推荐区条目只带自己的 text，不带 uid 与 header；只在唯一主帖记录的窗口里取字段。
  const window=payload.slice(start,records[1]?.index ?? Math.min(payload.length,start+20000))
  const header=/"header":\{([\s\S]*?)\}/.exec(window)?.[1]??''
  const name=/"name":"((?:[^"\\]|\\.)*)"/.exec(header)?.[1]
  const at=/"createAt":"((?:[^"\\]|\\.)*)"/.exec(header)?.[1]
  const badge=/"verified":"vblue"/.test(header)
  const content=new RegExp('"content":\\{"id":"'+postId+'","uid":"'+accountId+'"').exec(window)?.index
  const rawText=content===undefined ? undefined :
    /"text":"((?:[^"\\]|\\.)*)"/.exec(window.slice(content))?.[1]
  const cards=withTokens($('body'),'cardSingle')
  if (cards.length!==1) throw Error('页面主帖卡片数量不符')
  const card=$(cards[0])
  const prose=withTokens(card,'htmlText')
  if (prose.length!==1||withTokens(card,'cardSingle','repost','forward','quote').length)
    throw Error('主帖含转发、嵌套卡片或正文结构异常')
  const body=cleanBody(text($(prose[0]).text()))
  if (!body) throw Error('微博主帖无文字正文')
  if (/^(?:转发微博|转发理由|#转发#|#微博转发#)/.test(body)) throw Error('原帖为转发内容，未取主帖')
  if (/[\s。；]全文$/.test(body)) throw Error('微博长文未展开，未取完整正文')
  const account=tidy(withTokens(card,'name').map(el=>$(el).text())[0])
  const shown=withTokens(card,'meta').map(el=>$(el).text()).join(' ')
  // 蓝 V 只供发布者核验使用，不影响公开主帖的读取。
  const certified=badge&&withTokens(card,'verifiedBlue').some(el=>$(el).attr('title')==='vblue')
  if (!name||!at||!postId||!accountId) throw Error('主帖记录缺账号或时间')
  if (tidy(name)!==account||!account) throw Error('卡片署名与主帖记录账号不一致')
  if (!nospace(shown).includes(nospace(at))) throw Error('卡片显示时间与主帖记录不一致')
  // 正文要逐字来自同一条记录的 content.text，推荐区的同名 text 字段不能顶替。
  const fromRecord=rawText===undefined ? null : cleanBody(text(JSON.parse('"'+rawText+'"')
    .replace(/<[^>]*>/g,' ').replace(/&amp;/g,'&')))
  if (!fromRecord||strip(fromRecord)!==strip(body)) throw Error('卡片正文与主帖记录不一致')
  // 编号还原时刻不得晚于核读时刻：当天 21:01 发布的帖子在 21:00 核读时不能通过（不设未来容差）。
  const epoch=weiboEpoch(postId), date=shownTime(at,epoch,now), odd=epoch*1000>now
  if (!date||date>shanghai(now)||odd) throw Error('微博帖子编号与发布时间对不上')
  const ogUrl=tidy($('meta[property="og:url"]').attr('content'))
  const published=tidy($('meta[property="article:published_time"]').attr('content'))
  const meta=[$('meta[name=author]').attr('content'),$('meta[property="article:author"]').attr('content')]
    .filter(Boolean).map(tidy)
  for (const el of $('script[type="application/ld+json"]').toArray()) {
    let data
    try { data=JSON.parse($(el).html()) } catch { throw Error('微博结构化信息无效') }
    for (const a of Array.isArray(data?.['@graph'])?data['@graph']:[data]) {
      if (!['Article','NewsArticle'].includes(a?.['@type'])) continue
      if (a.url&&a.url.replace(/\/$/,'')!==url||a.datePublished&&a.datePublished.slice(0,10)!==date||
          a.author?.name&&tidy(a.author.name)!==account||
          /^https:\/\/weibo\.com\/u\/\d+$/.test(a.author?.url??'')&&
          a.author.url!=='https://weibo.com/u/'+accountId) throw Error('微博结构化信息与主帖记录不符')
    }
  }
  if (ogUrl&&ogUrl.replace(/\/$/,'')!==url||published&&published.slice(0,10)!==date||
      meta.length&&!meta.every(m=>m===account)) throw Error('微博账号、编号或时间标注不一致')
  // 标题取公开标题；缺失时从正文取：先逐行去掉话题/链接找第一句可读文字，
  // 整帖只有话题标签时退回正文紧凑前缀，保证「正文已核读」不会因标题为空被下游丢弃。
  const plainLine=s=>tidy(s.replace(/#[^#\n]{1,60}#?/g,' ').replace(/https?:\/\/\S+/gi,' '))
  const title=tidy($('meta[property="og:title"]').attr('content')).slice(0,300) ||
    (body.split('\n').map(plainLine).find(Boolean) ??
      plainLine(body.replace(/\s+/g,' '))).slice(0,90) || tidy(body).slice(0,90)
  return {title,body,date,account,accountId,postId,certified,bodyDigest:hash(strip(body)),url}
}

export function parseWeixin(html,url) {
  if (!/^https:\/\/mp\.weixin\.qq\.com\/s\/[\w-]{12,50}$/.test(url)) throw Error('不是公众号图文地址')
  const $=load(html)
  const notice=$('.weui-msg').first()
  if (notice.length&&!$('#js_content').length)
    throw Error('公众号页面提示：'+tidy(notice.text()).slice(0,50))
  const refs=[$('link[rel=canonical]').attr('href'),$('meta[property="og:url"]').attr('content')]
    .filter(Boolean).map(r=>r.replace(/^http:/,'https:').replace(/[?#].*$/,''))
  if (!refs.includes(url)) throw Error('主链接不符')
  const title=tidy($('meta[property="og:title"]').attr('content'))
  const varTitle=tidy(decode(html.match(/var\s+msg_title\s*=\s*'([^']{0,300})'/)?.[1]??''))
  if (!title||title.length>300||varTitle&&varTitle!==title) throw Error('公众号图文标题不一致')
  const account=tidy($('#js_name').text())
  const nick=tidy(decode(html.match(/nickname\s*=\s*htmlDecode\("([^"]{1,80})"\)/)?.[1]??''))
  if (!account||account.length>60||nick!==account) throw Error('公众号发布账号未两处对上')
  // 页面把公众号的数字标识（gh_ 号）与昵称写成同一条记录，署名要落到该标识上。
  const link=(html.match(/(?:var\s+)?\bmsg_link\s*=\s*"([^"]+)"/)?.[1]??'')
    .replace(/^http:/,'https:').replace(/[?#].*$/,'')
  if (!link) throw Error('公众号图文链接未在原页回显')
  if (link!==url) throw Error('公众号图文编号与原页规范链接不符')
  const owner=new RegExp('user_name:\\s*["\\\']([^"\\\']{4,40})["\\\'][\\s\\S]{0,60}?'+
    'nick_name:\\s*["\\\']'+String(account).replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'["\\\']').exec(html)
  if (!owner) throw Error('公众号署名未与账号数字标识同条记录对上')
  const ct=html.match(/var\s+ct\s*=\s*"(\d{9,10})"/)?.[1]
  if (!ct||html.match(/create_time\s*=\s*"(\d{9,10})"/)?.[1]!==ct) throw Error('公众号发布时间未两处对上')
  const date=shanghai(+ct*1000)
  if (!day(date)||+ct*1000>Date.now()+86400000) throw Error('公众号发布时间无效')
  // 转载页带 msg_source_url 或正文首行标「来源：」，不能当合作方的官方发布。
  const source=/(?:var\s+)?\bmsg_source_url\s*=\s*"(https?:[^"]{10,})"/.exec(html)?.[1]||
    /^\s*(?:本文|图文)?来源[：:]\s*\S/.test(text($('#js_content').text()))
  if (source) return {reprint:true,url,account,accountId:owner[1],title,date}
  const root=$('#js_content')
  if (root.length!==1) throw Error('公众号正文容器缺失')
  root.find('script,style,noscript,iframe,svg,mpvoice,mp-common-product,mp-common-miniprogram,'+
    'mp-common-profile,mp-common-videosnap,.js_pc_qr_code,#qrcode,.qr_code_pc,.reward_area,'+
    '.discuss_container,#js_cmt_container,.rich_media_area_extra,#js_tags').remove()
  root.find('p,br,li,h1,h2,h3,section,blockquote,figure').after('\n')
  const body=cleanBody(text(root.text()))
  if (!body) throw Error('公众号图文仅有图片，未取到文字正文')
  const biz=/(?:var\s+)?\bbiz\s*=\s*"([\w=-]{8,60})"/.exec(html)?.[1]
  const sn=/(?:var\s+)?\bsn\s*=\s*"([\w-]{16,40})"/.exec(html)?.[1]
  const msgId=[/(?:var\s+)?\bmid\s*=\s*"(\d{6,16})"/.exec(html)?.[1],
    /(?:var\s+)?\bidx\s*=\s*"(\d{1,2})"/.exec(html)?.[1]]
  if (!biz||!sn||!msgId[0]||!msgId[1]) throw Error('公众号账号或图文编号未在原页回显')
  return {title,body,date,account,accountId:owner[1],accountBiz:biz,postId:sn,
    // 公众号页没有微博那样的认证标，署名成立依据是它与 gh_ 数字标识同条记录且链接自指。
    msgId:msgId.join('-'),certified:true,bodyDigest:hash(nospace(body)),url}
}
export const parsePlatform=(html,url)=>url.startsWith('https://mp.weixin.qq.com/')?parseWeixin(html,url):parseWeibo(html,url)

// 派生入口只跟读已适配稿件引用的链接：单篇报道网址或已核实主体的账号帖。
export const entryUrl=via=>!!sourceOf(via)||accountPost(via)
export const platformOf=url=>{
  const hit=platformLink(url)
  return hit?.url ? hit.sourceId : undefined
}
const label=(sourceId,account)=>account+(sourceId===WEIXIN?'·公众号原帖':'·微博原帖')
const declined=(sourceId,url,reason)=>({sourceId,reason,target:hash([sourceId,url])})

export function platformLink(href) {
  if (typeof href!=='string'||href.length>500) return
  const raw=href.trim().replace(/[>,，。；、)）\]]+$/,'')
  if (!/^https?:\/\//i.test(raw)||/[\\\s\x00-\x1f\x7f]|%(?:2e|2f|3f|23|25|5c)/i.test(raw)) return
  let u
  try { u=new URL(decode(raw).replace(/^http:/i,'https:')) } catch { return }
  if (u.protocol!=='https:'||u.username||u.password||u.port) return
  const kept=[...u.searchParams.keys()].filter(k=>!tracking(k))
  if (u.hostname==='mp.weixin.qq.com') {
    const short=/^\/s\/([\w-]{12,50})$/.exec(u.pathname)?.[1]
    if (short) return kept.length ? declined(WEIXIN,raw,'公众号图文带未知参数，未采信') :
      {sourceId:WEIXIN,url:'https://mp.weixin.qq.com/s/'+short,...(u.search?{alias:raw}:{})}
    if (u.pathname!=='/s'&&!u.pathname.startsWith('/s/')) return
    return declined(WEIXIN,raw,u.pathname==='/s' ? '公众号长链接含参数，未按编号采信' : '公众号图文编号形态不符，未采信')
  }
  if (u.hostname!=='weibo.com'&&u.hostname!=='m.weibo.cn') return
  if (kept.length) return declined(WEIBO,raw,'微博链接带未知参数，未采信')
  const path=u.pathname
  // 账号主页、话题和超话页不是主帖；短码编号与数字编号都走服务端渲染的原帖地址。
  const id=/^\/2\/detail\/([0-9A-Za-z]{6,20})$/.exec(path)?.[1] ||
    (u.hostname==='m.weibo.cn' ? /^\/(?:status|detail)\/([0-9A-Za-z]{6,20})$/.exec(path)?.[1] : undefined) ||
    (u.hostname==='weibo.com' ? /^\/(\d{5,12})\/([0-9A-Za-z]{9,16})$/.exec(path)?.[2] : undefined)
  if (!id) return
  const url=detail(id)
  return {sourceId:WEIBO,url,...(url!==raw?{alias:raw}:{})}
}

// 从正文容器和正文文本取公开原帖链接。传入的容器不含评论、推荐和分享区；只有文本时不扫锚点。
export function platformLinks(root,body='') {
  const found=new Map()
  const add=href=>{
    const hit=platformLink(href)
    if (hit) found.set(hit.url??'declined:'+hit.target,hit)
  }
  for (const el of root?.find('a[href]').toArray()??[]) add(el.attribs?.href)
  for (const [url] of String(body).matchAll(
    /https?:\/\/(?:mp\.weixin\.qq\.com|weibo\.com|m\.weibo\.cn)\/[^\s"'<>）】，。；、|]*/gi)) add(url)
  return [...found.values()]
}

// 同一原帖从多个入口发现时只读一次；失败原因按网址保留，下一轮仍可重试。
export async function readPlatformPosts(doc,entries,read,onPost,cache=new Map()) {
  if (!entries?.length||doc.unavailable||doc.conflict||doc.dateConflict) return
  for (const entry of entries.slice(0,MAX_POSTS)) {
    if (entry.target) { onPost?.({...entry,via:doc.url}); continue }
    if (!cache.has(entry.url)) cache.set(entry.url,fetchPost(entry,read))
    onPost?.({...entry,via:doc.url,...await cache.get(entry.url)})
  }
}
async function fetchPost({url,sourceId},read) {
  try {
    const {title,body,date,account,accountId,accountBiz,postId,msgId,bodyDigest,reprint,certified}=
      parsePlatform(await read(url),url)
    if (reprint) return {failure:'原帖为转载，须另核发布主体'}
    return {url,title,body,date,account,accountId,certified,...(accountBiz?{accountBiz}:{}),postId,
      ...(msgId?{msgId}:{}),bodyDigest,source:label(sourceId,account),public:true}
  } catch(e) {
    return {failure:Number.isInteger(e.status)?'HTTP '+e.status:
      /^(?:微博|公众号|不是|主链接|页面|原帖)/.test(e.message)?e.message:'原帖读取失败'}
  }
}

// 身份只认两条：数字账号 ID 命中已核配置账号，或原页署名与正文宣布方逐字一致。
// 昵称近似、同名片段都不算——宁可少签发走待核，也不给同名号或行业盘点号放行。
export function publisherIdentity(doc,declared) {
  const names=(declared??[]).filter(Boolean)
  const match=knownAccounts.find(a=>String(a.id)===String(doc.accountId)&&a.name===doc.account)
  if (match) {
    const check=classifyPublisher(match)
    const brand=canonicalBrand(match.brand)
    if (!check.verified) return {reason:'原帖账号的认证主体未核实'}
    if (!names.some(n=>canonicalBrand(n)===brand)) return {reason:'已核账号不是本场宣布方'}
    if (doc.sourceId===WEIBO&&match.sourceId!=='brand-posts') return {reason:'账号 ID 与帖子平台不同源'}
    return {verified:true,basis:'已核账号数字ID:'+match.id+'（'+match.cert+'）',brand}
  }
  if (doc.certified&&names.some(n=>tidy(n)===tidy(doc.account)))
    return {verified:true,basis:'原页署名与正文宣布方逐字一致，且带平台认证标识'}
  if (doc.certified&&names.some(n=>tidy(n)===tidy(doc.account)))
    return {verified:true,basis:'原页署名与正文宣布方逐字一致，且带平台认证标识'}
  return {reason:'发布账号只凭昵称无法核实身份，只作线索'}
}

// 一手依据要求：原帖自述已宣布、身份成立、引文逐字属于该场，且证据可追溯到编号与正文版本。
function proofInternal(doc,row,now,{requireVia}) {
  const scene=singleScene(doc.recognition)
  const declared=[scene?.issuer?.name,scene?.publisherRelation?.owner].filter(Boolean)
  if (!(platformIds.includes(doc.sourceId)||doc.sourceId===WEIBO_ACCOUNT) || requireVia&&!doc.via ||
      !doc.account||!doc.postId||!doc.bodyDigest||
      scene?.announcement!=='claimed'||!declared.length) return
  const identity=publisherIdentity(doc,declared)
  if (!identity.verified) return
  const owned=!!scene.publisherRelation
  if (owned&&!ownsParty(scene,sentences(doc.body))) return
  const {refs,lines:quotes}=citedLines({participants:scene.participants,issuer:scene.issuer,
    ...(owned?{publisherRelation:scene.publisherRelation}:{})},doc.body)
  const quote=quotes.join('')
  if (!quote||quote.length>200||!scene.participants.every(p=>quote.includes(p.name))||
      !day(doc.date)||row.region!=='unknown'&&row.region!==scene.market) return
  const official={url:doc.url,date:doc.date,quote,refs,action:'已核官宣',region:scene.market,
    name:label(doc.sourceId,doc.account),basis:identity.basis,postId:doc.postId,accountId:doc.accountId,
    account:doc.account,version:doc.bodyDigest,checkedAt:doc.checkedAt}
  if (!proposalIssue({...row,official},[doc],now)) return official
}
export function platformProof(doc,row,now) {
  return proofInternal(doc,row,now,{requireVia:true})
}

// 指定账号直接发现的原帖（weibo-account）：无报道 via，新浪列表只是发现路径。
// 官宣签发条件与媒体引荐一致；签发不了时给出身份层面的待核原因，供逐场审核与日报对账。
export function directProof(doc,row,now) {
  if (doc?.sourceId!==WEIBO_ACCOUNT) return
  const official=proofInternal(doc,row,now,{requireVia:false})
  if (official) return {official}
  const scene=singleScene(doc.recognition)
  const declared=[scene?.issuer?.name,scene?.publisherRelation?.owner].filter(Boolean)
  if (scene?.announcement!=='claimed'||!declared.length) return
  return {reason:publisherIdentity(doc,declared).reason||'微博原帖发布身份待核'}
}
