// 报道引用的公开微信图文与微博主帖。平台名称不是官宣依据：发布者必须是本场宣布方，
// 编号、账号和发布时间要在同一条原页里至少两处对得上；读不到文字正文就只留失败原因。
import {load} from 'cheerio'
import {brandVariants, canonicalBrand, canonicalIp, ipVariants} from '../src/dicts.js'
import {cleanBody} from '../src/article-text.js'
import {accountPost} from '../src/account-platforms.js'
import {sourceOf} from './intake.mjs'
import {day, hash, shanghai} from './store.mjs'
import {citedLines, ownsParty, sentences, singleScene} from './recognition-protocol.mjs'
import {proposalIssue} from './admission.mjs'

export const WEIXIN='linked-weixin', WEIBO='linked-weibo'
export const platformIds=[WEIXIN,WEIBO]
const MAX_POSTS=4, detail=id=>'https://weibo.com/2/detail/'+id
// 分享与统计参数不改变图文编号。剥掉后仍以原页回显的规范链接为准。
const TRACK=new Set(['scene','sharer','sharershare','sharersign','srcid','mpshare','chksm','from',
  'subscene','enterid','clicktime','jumpfrom','wm','uctrack','ref','refer_flag','pagetype','is_hot'])
const tracking=k=>TRACK.has(k.toLowerCase())||/^utm_|^fbclid$/.test(k)
// 账号昵称常在品牌名前后加拉丁名或平台、品类词。只整段剥这一层差异；剥完仍不等就不算同名，
// 宁可少签发一手依据走待核，也不给「某某粉丝团」这类同名号放行。
const AFFIX=['官方微博','官方账号','官方微博号','官微','微博','官方','会员','助手','app',
  '咖啡','茶饮','奶茶','餐饮','服饰','时尚','美妆','彩妆','护肤','香水','数码','家电',
  '玩具','潮玩','文创','书店','食品','零食','生鲜','酒业','乳业','百货','购物','珠宝',
  '运动','生活','艺术','米面','粮油','医药','家居','酒店']

const tidy=s=>String(s??'').replace(/[\u200b\ufeff]/g,'').replace(/\s+/g,' ').trim()
const stem=s=>tidy(s).normalize('NFKC').toLowerCase().replace(/[（(][^()（）]*[)）]/g,'')
  .replace(/[^a-z0-9一-鿿·]/g,'')
const decode=s=>s.replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&lt;/g,'<')
  .replace(/&gt;/g,'>').replace(/&amp;/g,'&')
// 样式表类名带构建哈希，只认末段类名，不写死整串类名。
const token=el=>(el.attribs?.class??'').split(/\s+/).filter(Boolean).map(c=>c.split('__').pop())
const text=s=>String(s??'').replace(/\u00a0/g,' ').split(/\r?\n/)
  .map(line=>line.replace(/\s+/g,' ').trim()).filter(Boolean).join('\n')
const headline=body=>{
  const first=text(body).split('\n')[0]??''
  return tidy(first.replace(/#[^#\n]{1,60}#?/g,' ').replace(/https?:\/\/\S+/gi,' ')).slice(0,90)||
    tidy(first).slice(0,90)
}
// 微博数字编号右移 22 位加平台固定偏移即发布秒数，用来补全页面省略的年份。
const weiboEpoch=mid=>Number(BigInt(mid)>>22n)+515483462
const weiboDate=mid=>{
  const at=weiboEpoch(mid)
  return at>1e9&&at<4e9 ? new Date((at+8*3600)*1000).toISOString() : null
}
function forms(name) {
  const out=new Set(), queue=[stem(name)]
  while (queue.length) {
    const s=queue.pop()
    if (s.length<2||out.has(s)) continue
    out.add(s)
    queue.push(s.replace(/^[a-z0-9]+(?=[一-鿿])/,''), s.replace(/(?<=[一-鿿])[a-z0-9]+$/,''),
      ...AFFIX.map(w=>s.endsWith(w)&&s.length>w.length?s.slice(0,-w.length):''))
  }
  return [...out]
}
// 参与方名同时取词表别名，账号名只按上面这层附加成分对齐，不做子串包含。
export function samePublisher(account,names) {
  const mine=new Set(forms(account))
  return mine.size>0 && (names??[]).filter(Boolean).some(name=>
    [name,canonicalBrand(name),canonicalIp(name),...brandVariants(name),...ipVariants(name)]
      .some(other=>forms(other).some(f=>mine.has(f))))
}
const label=(sourceId,account)=>account+(sourceId===WEIXIN?'·公众号原帖':'·微博原帖')
const declined=(sourceId,url,reason)=>({sourceId,reason,target:hash([sourceId,url])})

// 返回 {sourceId,url,alias}，或只留原因的 {sourceId,reason,target}；非平台链接返回 undefined。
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
// 派生入口只跟读已适配稿件引用的链接：单篇报道网址或已核实主体的账号帖。
export const entryUrl=via=>!!sourceOf(via)||accountPost(via)
export const platformOf=url=>{
  const hit=platformLink(url)
  return hit?.url ? hit.sourceId : undefined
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

export function parseWeibo(html,url) {
  const id=/^https:\/\/weibo\.com\/2\/detail\/([0-9A-Za-z]{6,20})$/.exec(url)?.[1]
  if (!id) throw Error('不是微博主帖地址')
  const $=load(html)
  if (/Visitor|环境异常|操作频繁/.test(tidy($('title').text())+html.slice(0,4000)))
    throw Error('微博访客验证页，未取主帖')
  const plain=html.replace(/\\/g,'')
  if (!plain.includes('"'+id+'"')) throw Error('微博编号未在原页回显')
  const cards=$('body *').toArray().filter(el=>token(el).includes('cardSingle'))
  if (cards.length!==1) throw Error('页面主帖卡片数量不符')
  const card=$(cards[0])
  const inside=(...names)=>card.find('*').toArray().filter(el=>names.some(n=>token(el).includes(n)))
  const stack=inside('contentStack'), prose=inside('htmlText')
  if (stack.length!==1||prose.length!==1||inside('cardSingle','repost','forward','quote').length)
    throw Error('主帖含转发、嵌套卡片或正文结构异常')
  const body=cleanBody(text($(prose[0]).text()))
  if (!body) throw Error('微博主帖无文字正文')
  if (/[\s。；]全文$/.test(body)) throw Error('微博长文未展开，未取完整正文')
  const name=tidy(inside('name').map(el=>$(el).text())[0])
  const pair=/"id":"(\d{16})","uid":"(\d{5,12})"/.exec(plain)
  const at=/"createAt":"([^"]{4,16})"/.exec(plain)?.[1]
  const blue=inside('verifiedBlue')
  const shown=inside('meta').map(el=>$(el).text()).join(' ').replace(/\s/g,'')
  if (!name||!blue.length||$(blue[0]).attr('title')!=='vblue'||!pair||!at)
    throw Error('微博发布者账号、认证标识或时间未核实')
  if (!shown.includes(at.replace(/\s/g,''))) throw Error('微博发布时间与页面显示不一致')
  // 编号还原的发布分钟要和页面显示对上，页面省略的年份据此补全；对不上按未核实处理。
  const iso=weiboDate(pair[1]), stamp=iso?.slice(0,10)
  const parts=/^(\d{1,2})-(\d{1,2})\s+(\d{1,2}):(\d{2})$/.exec(at)
  const shownAt=parts&&stamp?Date.parse(stamp+'T'+parts[3].padStart(2,'0')+':'+parts[4]+':00+08:00'):NaN
  // 页面只显示月日与时分，年份由编号补全：月、日、分都要对上，否则按未核实处理。
  if (!day(stamp)||!parts||stamp.slice(5,7)!==parts[1].padStart(2,'0')||
      stamp.slice(8,10)!==parts[2].padStart(2,'0')||Math.abs(shownAt-weiboEpoch(pair[1])*1000)>90000||
      stamp>shanghai(Date.now())) throw Error('微博帖子编号与发布时间对不上')
  const ogUrl=tidy($('meta[property="og:url"]').attr('content'))
  const published=tidy($('meta[property="article:published_time"]').attr('content'))
  const meta=[$('meta[name=author]').attr('content'),$('meta[property="article:author"]').attr('content')]
    .filter(Boolean).map(tidy)
  const articles=[]
  for (const el of $('script[type="application/ld+json"]').toArray()) {
    let data
    try { data=JSON.parse($(el).html()) } catch { throw Error('微博结构化信息无效') }
    articles.push(...(Array.isArray(data?.['@graph'])?data['@graph']:[data])
      .filter(x=>['Article','NewsArticle'].includes(x?.['@type'])))
  }
  for (const a of articles) {
    if (a.url&&a.url.replace(/\/$/,'')!==url||a.datePublished&&a.datePublished.slice(0,10)!==stamp||
        a.author?.name&&tidy(a.author.name)!==name||
        /^https:\/\/weibo\.com\/u\/\d+$/.test(a.author?.url??'')&&a.author.url!=='https://weibo.com/u/'+pair[2])
      throw Error('微博结构化信息与原帖不符')
  }
  if (ogUrl&&ogUrl.replace(/\/$/,'')!==url||published&&published.slice(0,10)!==stamp||
      meta.length&&!meta.every(m=>m===name)) throw Error('微博账号、编号或时间标注不一致')
  return {title:tidy($('meta[property="og:title"]').attr('content')).slice(0,300)||headline(body),
    body,date:stamp,account:name,accountId:pair[2],postId:pair[1],url}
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
  const ct=html.match(/var\s+ct\s*=\s*"(\d{9,10})"/)?.[1]
  if (!ct||html.match(/create_time\s*=\s*"(\d{9,10})"/)?.[1]!==ct) throw Error('公众号发布时间未两处对上')
  const date=shanghai(+ct*1000)
  if (!day(date)||+ct*1000>Date.now()+86400000) throw Error('公众号发布时间无效')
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
  if (!biz||!sn) throw Error('公众号账号或图文编号未在原页回显')
  return {title,body,date,account,accountId:biz,postId:sn,url}
}
export const parsePlatform=(html,url)=>url.startsWith('https://mp.weixin.qq.com/')?parseWeixin(html,url):parseWeibo(html,url)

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
    const {title,body,date,account,accountId,postId}=parsePlatform(await read(url),url)
    return {url,title,body,date,account,accountId,postId,source:label(sourceId,account),public:true}
  } catch(e) {
    return {failure:Number.isInteger(e.status)?'HTTP '+e.status:
      /^(?:微博|公众号|不是|主链接)/.test(e.message)?e.message:'原帖读取失败'}
  }
}

// 只有原帖自己宣布合作、且发布者账号与本场宣布方同名时才签发一手依据。
export function platformProof(doc,row,now) {
  const scene=singleScene(doc.recognition)
  const declared=[scene?.issuer?.name,scene?.publisherRelation?.owner].filter(Boolean)
  if (!platformIds.includes(doc.sourceId)||!doc.via||!doc.account||!doc.postId||
      scene?.announcement!=='claimed'||!declared.length||!samePublisher(doc.account,declared)) return
  const owned=!!scene.publisherRelation
  if (owned&&!ownsParty(scene,sentences(doc.body))) return
  const {refs,lines:quotes}=citedLines({participants:scene.participants,issuer:scene.issuer,
    ...(owned?{publisherRelation:scene.publisherRelation}:{})},doc.body)
  const quote=quotes.join('')
  if (!quote||quote.length>200||!scene.participants.every(p=>quote.includes(p.name))||
      !day(doc.date)||row.region!=='unknown'&&row.region!==scene.market) return
  const official={url:doc.url,date:doc.date,quote,refs,action:'已核官宣',region:scene.market,
    name:label(doc.sourceId,doc.account),checkedAt:doc.checkedAt}
  if (!proposalIssue({...row,official},[doc],now)) return official
}
