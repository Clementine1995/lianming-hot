// 本轮基础新增的本地规划器。仅生成待核 SQL，绝不访问模型或云库。
import { BODY_LIMIT, MARKETS } from './collection-schema.mjs'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { fingerprint, pairKey, isRumor, isNewsStory, isNoise } from '../src/collect.js'
import { isJunkImgUrl, SKIP_IMG_RE } from '../src/imgcheck.js'
import { CATEGORY_ORDER, TRACK_LABEL } from '../src/categorize.js'
import { brandVariants, ipVariants, canonicalBrand, canonicalIp } from '../src/dicts.js'
import { verifyCollab } from '../src/verify.js'
import { marketOf } from './market.mjs'
import { publicLink } from './review.mjs'
import { noticeValid } from './posters.mjs'
import { day, shanghai, read, hash, save, locked } from './store.mjs'
import { planInserts, identity, insert } from './insert.mjs'
import { bodyInput, bodyScenes, citedLines, dateSupported, denied, ownsParty, sceneText, sentences, singleScene, verifiedBody } from './recognition-protocol.mjs'
import { entityKey, mentionsName } from './entities.mjs'

const text=s=>typeof s==='string' && !!s.trim() && s.isWellFormed() && !s.includes('\0')
const norm=s=>s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
const sameName=(a,b)=>!!entityKey(a)&&entityKey(a)===entityKey(b)
const age=(date,today)=>(Date.parse(today)-Date.parse(date))/86400000
const stopped=/终止|終止|中止|撤销|撤銷|撤回|取消|延期|已结束|已結束|已下架|已过期|已過期|開催終了|販売終了/
export const inactive=s=>stopped.test(s)
const unconfirmed=/未官宣|未确认|未確認|未公布|暂未|不实|尚在洽谈|待定|猜测|未定档|暂停|售罄|请愿|联名信|未確定|傳聞|未發表/
// 只在判断合作是否成立时略过缺失的细节，保留原引文和日期核验规则。
const withoutPendingDetails=s=>s.replace(/(?:尚|暂|仍)?未定档|(?:时间|日期|价格|售价|市场|地区|商品明细)(?:尚|暂|仍)?(?:待定|未(?:公布|官宣|确认|公开|定))|(?:尚|暂|仍)?未(?:公布|公开|明确|确定)(?:价格|售价|时间|日期|市场|地区|渠道|商品明细|具体时间|具体日期)/g,'')
const uncertainRelease=s=>{
  const claim=withoutPendingDetails(s)
  return isRumor(claim) || unconfirmed.test(claim)
}
export const collaboration=/合作|联名|聯名|联动|聯動|授权|授權|携手|攜手|联手|聯手|跨界|联合|聯合|コラボ|タイアップ|共同企画|×/
const release=/官宣|官方|首发|首發|宣布|正式|推出|开售|開售|发售|發售|上市|上架|上新|上线|上線|开卖|開賣|开启|開啟|登场|登場|限定|発売|販売|開催|公開|発表|予約/
const approximate=/推断|推定|模糊|在售措辞|发文日/
export const physical=/实体|實體|实物|實物|门店|門市|线下|線下|主题店|周边|周邊|赠品|快闪|手办|套餐|礼盒|显卡|主板|陶瓷杯|饮品|奶昔|グッズ/
export const virtualOnly=(title,body)=>/(?:游戏内|皮肤|游戏道具|遊戲內|載具|DLC)/i.test(title+body) && !physical.test(body)
export const onHold=r=>!!(r.pending || r.conflict || r.withdrawn || r.ended || r.unavailable ||
  r.dateWithdrawn || r.dateConflict)
const parties=(s,r)=>[ipVariants(r.ip_name),...(r.brand?[brandVariants(r.brand)]:[])]
  .every(names=>names.some(n=>norm(n).length>=2 && norm(s).includes(norm(n))))
export const isMedia=host=>/(^|\.)(?:socialbeta\.com|nowre\.com|gamersky\.com|yystv\.cn|bjnews\.com\.cn|163\.com|jjckb\.cn|esportstw\.com|dongman\.la|zol\.com\.cn|itbear\.com\.cn|smzdm\.com|juksy\.com|news\.qq\.com)\.?$/i.test(host)
const trustedReportHosts=/^(?:socialbeta\.com|nowre\.com|gamersky\.com|yystv\.cn|bjnews\.com\.cn|jjckb\.cn|zol\.com\.cn)$/i
// 来源身份仍由 intake 的完整 URL 适配和正文回读保证。等级只区分已长期核验来源与其他已适配媒体。
export const reportSourceGrade=url=>{
  if (typeof url!=='string' || !URL.canParse(url)) return
  const host=new URL(url).hostname
  if (!isMedia(host)) return
  return trustedReportHosts.test(host.replace(/^www\./i,''))?'trusted':'adapted'
}
const recent=(at,now)=>typeof at==='string' && /T.*(?:Z|[+-]\d\d:\d\d)$/.test(at) &&
  Date.parse(at)<=now && shanghai(at)===shanghai(now)
const linkKey=url=>{
  const u=new URL(url)
  for(const k of [...u.searchParams.keys()]) if (/^utm_|^fbclid$/i.test(k)) u.searchParams.delete(k)
  return u.href.replace(/\/$/,'')
}
function links(r) {
  let also=r.also_urls || []
  if (typeof also==='string') also=URL.canParse(also)?[also]:JSON.parse(also)
  if (!Array.isArray(also)) throw Error('关联网址不是数组')
  return [r.url,...also].map(linkKey)
}
export const projectFingerprint=row=>fingerprint({...row,date:row.pub_date})
export function collisions(r,rows) {
  const fp=projectFingerprint(r), urls=links(r)
  const hits=[]
  for(const x of rows) {
    if (x.id && x.id===r.id) continue
    const why=[]
    if (links(x).some(u=>urls.includes(u))) why.push('主链接或关联链接')
    if (fp===x.fingerprint || fp===projectFingerprint(x)) why.push('存量或重算指纹')
    if (norm(x.title)===norm(r.title)) why.push('同题')
    if (r.brand && x.brand && x.ip_name && pairKey(r)===pairKey(x)) {
      if (r.start_date && r.start_date===x.start_date) why.push('同双方同日')
      else if (x.pub_date && r.pub_date && (Math.abs(age(x.pub_date,r.pub_date))<=14 ||
          x.pub_date.slice(0,7)===r.pub_date.slice(0,7))) why.push('同双方近14天或同月')
      else why.push('同双方跨期，需区分商品、地区和波次')
    }
    if (why.length) hits.push({id:x.id,url:x.url,why})
  }
  return hits
}

// 仅取审核明确给出的完整日期。月旬、报道日、计划发货和局部截止不能当主活动期。
function dateEvidence(d,kind) {
  if (d==null) return null
  if (typeof d.date!=='string' || !day(d.date) || d.kind!==kind || !text(d.quote) || !publicLink(d.url) ||
      /推断|推定|预计|左右|暂定|发货|中旬|上旬|下旬|月底|抽奖|预告片|预约|預約|予約|预售|預售|赠品|兌換|兑换|發貨/.test(d.quote) ||
      stopped.test(d.quote) || unconfirmed.test(d.quote) || isRumor(d.quote)) return
  const q=d.quote.normalize('NFKC').replace(/\s/g,'')
  // 同句两个日期仅接受无歧义的活动区间，禁止把其他动作（如预约截止）错配给开售日。
  const hits=[...q.matchAll(/(?<!\d)(?:(\d{4})[年./-])?(\d{1,2})[月./-](\d{1,2})(?:日|号|號|(?!\d))/g)]
  const dates=hits.map(([,y,m,n])=>y+'-'+m.padStart(2,'0')+'-'+n.padStart(2,'0'))
  if (!dates.length || dates.length>2 || !dates.every(day) || dates[kind==='start'?0:dates.length-1]!==d.date) return
  const period=/活动时间|活动期|活動時間|活動期|開催期間|整场|全场|整場|全場/
  const ending=/截至|截止|结束|結束|終了|为止|為止|闭幕|閉幕/
  if (dates.length===2) {
    const between=q.slice(hits[0].index+hits[0][0].length,hits[1].index)
    if (!period.test(q) || !/^(?:\d{1,2}:\d\d)?(?:至|到|[-~—–])$/.test(between) || dates[0]>=dates[1]) return
  } else if (kind==='start' ? ending.test(q) ||
      !/开售|開售|发售|發售|上线|上線|上市|开启|開啟|开始|開始|発売|開催/.test(q) :
      !ending.test(q) || !period.test(q) && !/活动结束|活動結束|開催終了/.test(q)) return
  return d.date
}

export function tierFor({pub_date,image_url},proof,today) {
  const reason=[]
  const dates=proof.events?.filter(day) || []
  // 召回优先：缺封面、纯游戏联动、无后续节点都不降级（封面/节点降为事后增强）。
  // 仅报道与最近节点均明显过时才归档。
  if (age(pub_date,today)>45 && !dates.some(d=>age(d,today)<=45)) reason.push('报道和最近节点均已超过45天')
  return {tier:reason.length?'archive':'featured',reason}
}

// 只有明确识别为授权的作品或角色可以单独建档，不把缺一方的普通联名改成授权。
export function licensedParty(scene) {
  if (scene?.type==='licensing' && scene.participants.length===1 &&
      ['ip','character'].includes(scene.participants[0].role)) return scene.participants[0]
}

export function participantIssue(scene) {
  const names=scene.participants.map(p=>entityKey(p.name)).filter(n=>n.length>=2)
  if (scene.type==='licensing') {
    if (!licensedParty(scene) || !names.length || generic.test(names[0])) return '授权作品或角色待核'
  } else if (new Set(names).size<2) return '参与方不足或无法区分'
  if (scene.participants.some(p=>/^(?:数十|多|众多|多个|[一二三四五六七八九十百千0-9]+)(?:余|多|家|个)?大?品牌$/.test(p.name.trim()))) return '笼统品牌数量不是合作方'
  if (scene.participants.some(p=>p.role==='unknown')) return '参与方角色待核'
}

export function sceneIssue(scene,row,today) {
  if (!scene) return '多场须分开核实'
  if (!['collab','licensing'].includes(scene.type) || !['claimed','reported'].includes(scene.announcement))
    return '合作或授权未确认、已撤回或非联名'
  if ((scene.type==='licensing' && row?.brand) || (row?.collab_type && row.collab_type!==scene.type))
    return '主记录与合作或授权主体不符'
  const issue=participantIssue(scene)
  if (issue) return issue
  // 主表身份须能在参与方里对上（实体身份键与词典别名归一，角色不限），不强制 brand/ip 各一。
  const matchName=(a,b)=>entityKey(a)===entityKey(b)||canonicalBrand(a)===canonicalBrand(b)||canonicalIp(a)===canonicalIp(b)
  if (row?.brand && !scene.participants.some(p=>matchName(p.name,row.brand))) return '参与方或角色待核'
  if (row?.ip_name && !scene.participants.some(p=>matchName(p.name,row.ip_name))) return '参与方或角色待核'
  if (!MARKETS.includes(scene.market) || (scene.market!=='unknown' && row?.region && row.region!==scene.market)) return '活动市场冲突'
  // 只拦截明确已经过去的本场时间段，不把缺少年份的日期写成确定日期。
  if (scene.events?.some(e=>{
    if (e.scope && /抽奖|赠品|转盘|快闪|预售|预约|主题店|开业期间/.test(e.scope)) return false
    const raw=e.raw?.replace(/\s/g,'')??''
    const match=raw.match(/^(?:(\d{4})年)?(\d{1,2})月(?:(\d{1,2})日(?:至|到|[-~—～])(?:(\d{1,2})月)?)?(\d{1,2})日$/)
    if (!match || e.kind!=='end' && (!match[3] ||
        !scene.participants.every(p=>p.refs.some(n=>e.refs?.includes(n))))) return false
    const year=match[1]??row?.pub_date?.slice(0,4)
    if (!year || !match[1] && (year!==today.slice(0,4) || +match[2] < +row.pub_date.slice(5,7)-1)) return false
    const last=year+'-'+(match[4]??match[2]).padStart(2,'0')+'-'+match[5].padStart(2,'0')
    return day(last) && last<today && (!match[4] || +match[4]>=+match[2])
  })) return '已过原文明确时段，待核适用范围'
  if (scene.events?.some(e=>e.kind==='end' && e.date && e.date<today &&
      !(e.scope && /主题店购|快闪店|快闪活动|赠品|抽奖/.test(e.scope) &&
        scene.products?.some(p=>/联名/.test(p.name) && !e.scope.includes(p.name))))) return '存在已过期的结束节点，待核适用范围'
}

// 前置识别只提供动作和归属。主表日期还须有当批独立核实的同一节点、原句和来源。
// 除日期外，还返回被确认节点对应的商品 scope，供 evidence 逐节点精确核对（同日不同商品不共享）。
function period(o,doc) {
  const scene=singleScene(doc?.recognition)
  if (!scene) return {start:dateEvidence(o?.start,'start'),end:dateEvidence(o?.end,'final'),startScope:null,endScope:null}
  const lines=sentences(doc.body)
  const normLine=s=>s.normalize('NFKC').replace(/\s+/g,'')
  function confirmed(d,kind,action) {
    if (!d || d.kind!==kind || d.url!==o.url || !day(d.date) || !text(d.quote) || onHold(d)) return null
    const quote=d.quote.trim()
    // 独立核实的引文同样须明确、无预估或撤回措辞；不能仅凭模型抽取日期写入主表。
    if (approximate.test(quote) || /推断|推定|预计|左右|暂定|发货|中旬|上旬|下旬|月底|抽奖|预告片|预约|預約|予約|预售|預售|赠品|兌換|兑换|發貨/.test(quote) ||
        stopped.test(quote) || unconfirmed.test(quote) || isRumor(quote)) return null
    const quoteN=normLine(quote)
    const sources=lines.filter(line=>normLine(line).includes(quoteN))
    // 引文必须回到正文对应原句核实时间、动作、适用对象和确定性，不能只验证截取的日期子串。
    if (!sources.length || !sources.some(line=>dateEvidence({...d,quote:line},kind))) return null
    const matches=scene.events?.filter(e=>{
      const rawN=normLine(e.raw??'')
      return e.kind===action && e.date===d.date &&
        (dateSupported(e,true) || dateSupported({raw:quote,date:d.date},true)) &&
        (!e.scope || quote.includes(e.scope) || o.quote.includes(e.scope) || sources.some(line=>line.includes(e.scope))) &&
        (e.scope || (scene.products?.length??0)<=1) &&
        rawN && quoteN.includes(rawN) && e.refs.some(n=>lines[n-1]?.includes(quote))
    })
    return matches?.length===1?{date:d.date,scope:matches[0].scope??null}:null
  }
  const start=confirmed(o?.start,'start','sale'),end=confirmed(o?.end,'final','end')
  if (start && end && start.date>end.date) return {start:null,end:null,startScope:null,endScope:null}
  return {start:start?.date??null,end:end?.date??null,startScope:start?.scope??null,endScope:end?.scope??null}
}

function boundQuote(doc,o) {
  if (doc.body && sceneText(doc.body,doc.recognition).includes(o.quote)) return true
  if (o.url!==doc.url || !Array.isArray(o.refs) || !doc.body) return false
  const scene=singleScene(doc.recognition)
  if (!scene) return false
  const {refs,lines}=citedLines({participants:scene.participants,issuer:scene.issuer,publisherRelation:scene.publisherRelation},doc.body)
  return hash(refs)===hash(o.refs) && lines.join('')===o.quote
}

export function officialIssue(r,now,doc) {
  const today=shanghai(now),o=r.official
  const scene=singleScene(doc?.recognition)
  const licensing=r.collab_type==='licensing' && !r.brand
  if (!scene && ![r.ip_name,...(licensing?[]:[r.brand])].every(text)) return '需核实双方'
  // 发布主体和引文真实性必须由受信端打开一手页复核。这里仅验结构、双方和时效。
  if (onHold(r) || !scene && stopped.test(r.title)) return '待核、冲突、已结束或撤回'
  if (o?.action!=='已核官宣' || !text(o.name) || !publicLink(o.url) || isMedia(new URL(o.url).hostname) ||
      !recent(o.checkedAt,now) || !day(o.date) || o.date>today || o.region!==r.region ||
      !text(o.quote) || o.quote.length>200 || !(scene && boundQuote(doc,o)) && !parties(o.quote,r) || onHold(o) ||
      !(scene && boundQuote(doc,o)) && (uncertainRelease(o.quote) || stopped.test(o.quote) ||
        !(collaboration.test(o.quote) || release.test(o.quote))))
    return '缺本日核实的一手依据、双方或活动市场'
  const {start,end}=period(o,doc)
  if (start===undefined || end===undefined || (start && end && start>end) ||
      !scene && [o.start,o.end].some(e=>e && e.url!==o.url)) return '活动期非明确官宣或有冲突'
  if (!approximate.test(r.date_source)) {
    if ([r.start_date,r.end_date].some(d=>d!=null && !day(d)) ||
        (r.start_date && start && r.start_date!==start) || (r.end_date && end && r.end_date!==end) ||
        (r.start_date || start) && (r.end_date || end) && (r.start_date || start)>(r.end_date || end))
      return '主记录与一手公告活动期冲突'
    if (r.end_date && r.end_date<today) return '主记录已明确结束'
  }
  if (end && end<today || !(start>=today || end>=today) &&
      age(r.pub_date,today)>reportWindow) return '已结束或过时'
}

// 只有一手证据可继续进入攻略选稿。媒体明确转述的已宣布活动另走基础表审核。
export function proposalIssue(r,docs,now) {
  const missing=officialIssue(r,now,docs[0])
  if (missing) return missing
  return articleIssue(r,docs,now)
}

function articleIssue(r,docs,now) {
  const recognized=bodyScenes(docs[0]?.recognition)
  if (!text(r.title) || !recognized && (uncertainRelease(r.title) || /[吗呢][?？]$/.test(r.title) ||
      isNoise(r.title.replace(/[?？]$/,'')) || isNewsStory(r.title)))
    return '标题传闻、噪声或待核'
  if (!docs.length) return '本轮未读主文'
  const licensing=r.collab_type==='licensing' && !r.brand
  if (!recognized && !licensing && !/[?？]$/.test(r.title) && !collaboration.test(r.title) &&
      !release.test(r.title) && !parties(r.title,r)) return '标题缺合作或发布线索'
  const {official:o}=r
  for (const x of docs) {
    if (onHold(x) || x.public!==true || x.snippet || x.truncated || !recent(x.checkedAt,now) ||
        x.title!==r.title || x.date!==r.pub_date || x.body!==docs[0].body) return '同批主文缺失、不完整、改文或日期冲突'
    // 图文公告单独验列表与官方详情。不将标题冒充正文，也不生成付费输入或日历日期。
    if (o?.kind==='publisher-card') {
      if (docs.length!==1 || o.name!=='新创华' || o.url!==r.url || x.url!==r.url ||
          o.checkedAt!==x.checkedAt || o.date!==x.date || o.quote!==x.title || o.start || o.end ||
          !noticeValid(x,r,now)) return '官方图文公告缺少同篇依据或存在疑点'
      continue
    }
    if (!text(x.body) || x.body.length>BODY_LIMIT) return '同批主文缺失、不完整、改文或日期冲突'
    const scene=singleScene(x.recognition)
    if (recognized) {
      if (docs.length!==1 || x.url!==r.url || x.recognition.inputHash!==hash(bodyInput(x)) ||
          scene?.docId!==x.recognition.docId) return '本篇识别与原文不符'
      // 角色客串可以由正文确认，不能用角色名补上另一作品的身份。
      if (scene?.participants.some(p=>p.role==='ip') && scene.participants.some(p=>p.role==='character') &&
          /多款游戏|[两三四]款游戏|多项联动/.test(sceneText(x.body,x.recognition))) return '多作品客串，待核角色的来源作品'
      const reason=sceneIssue(scene,r,shanghai(now))
      if (reason) return reason
    } else {
      const claim=withoutPendingDetails(x.body)
      if (isRumor(claim) || stopped.test(claim) || /联名信|聯名信|请愿|未官宣|未确认|未確認|未確定|傳聞/.test(claim) ||
          !parties(x.body,r) || !release.test(claim) || !licensing && !collaboration.test(claim))
        return '同篇正文缺合作方、发布依据或出现终止及传闻'
    }
    const {issue,game,experience}=releaseContent(scene,scene?citedLines(scene,x.body).lines.join(''):x.body)
    if (issue) return issue
    if (!recognized && /[?？]$/.test(r.title) && !physical.test(x.body) && !game && !experience)
      return '问句缺明确合作内容'
    if (r.url===o?.url && !boundQuote(x,o) ||
        o?.product!=null && (!text(o.product) || norm(o.product).length<2 || !norm(o.quote).includes(norm(o.product)) ||
          !norm(x.body).includes(norm(o.product)))) return '同篇正文与一手公告不一致'
  }
}

// 仅程序自采单篇可走此路径。正文须明确写出哪一方已宣布什么，不能把媒体网址充作官网。
// 报道日仅供时效排序，禁止从报道生成确定活动期、商品或日历。
// 召回优先：转述入库放宽到 90 天发文窗口（14 天只作优先级，不再硬拒）；活动未结束/未开始由上游放行。
export const reportWindow=90

const generic=/^(?:联名款?|周边|限定|新品|品牌|系列|特别篇|多个品牌|手机|耳机|显卡|主板|鼠标|键盘|固态硬盘|显示器|手柄|礼盒|杯子|皮肤|游戏|新款|活动|合作|IP|SSD)$/i
const doubt=/尚未|有意|待确认|未获授权|未证实|未宣布|未发布|未敲定|没有宣布|没有官宣|并非|否认|辟谣|不属实|传言|拟于|拟将|可能会|或许|将要宣布|将宣布|即将官宣|将官宣|不排除|传出|呼吁|请愿|希望联动|网友|粉丝自制|恶搞|愚人节|往年|去年|上次|曾经|已经结束|已截止|已售完|已落幕|活动已?结束|已告结束|已过期|已售罄|取消合作|不再合作/
const announced=/官宣|宣布|官方(?:正式)?(?:公布|发布|确认)/
const launch=/推出|开售|发售|上市|上架|上线|亮相|开卖|举行|举办|开启|门店|套餐|礼盒|实物|快闪|周边|限定款/

// 两篇正文各自通过来源、当日版本、主体和场次校验。单篇不足时只接受唯一互证。
function reportPart(row,doc,now) {
  const scene=singleScene(doc.recognition)
  if (!scene || !verifiedBody(doc.recognition) || !doc.recognition.version || !publicLink(doc.url) ||
      !reportSourceGrade(doc.url) || row.official || row.url!==doc.url || onHold(row) ||
      !day(doc.date) || doc.date>shanghai(now) || age(doc.date,shanghai(now))>reportWindow ||
      articleIssue(row,[doc],now) || scene.conflicts?.length ||
      scene.issuer && !scene.participants.some(p=>sameName(p.name,scene.issuer.name)) && !ownsParty(scene,sentences(doc.body)) ||
      /盘点|汇总|合集|周报|转载|转自|投稿|来源[：:]|据.{1,18}报道/.test(doc.title+sceneText(doc.body,doc.recognition))) return
  const {refs,lines}=citedLines({participants:scene.participants,issuer:scene.issuer},doc.body)
  const core=lines.join('')
  if (!scene.participants.every(p=>mentionsName(core,p.name)) ||
      /代言|大使|好友|挚友|短片|视频|应援|赛事合作|赞助|直播|预告|传闻|网传|疑似|猜测|有望|或将|尚未|未证实|请愿|粉丝自制/.test(core) ||
      unconfirmed.test(core) || stopped.test(core) || doubt.test(core)) return
  return {scene,core,refs,joint:/联名|联动|共同设计|联合推出|×/.test(core),released:released.test(core)}
}

const released=/(?:共创|公布|公开|发布|推出|上线|上市|开启|揭晓|举办|开幕|开售|登场|官宣|宣布|发售|开卖|首发|亮相|开业|落地|上架|开展|已启动|开催|開催|発売|新增|加入)/
// “日期尚未公布”既不否认合作，也不能单独充当发布动作。
const hasRelease=s=>released.test(s.replace(/(?:未|没有|尚待|计划|即将|将要?)\s*(?:公布|公开|发布|官宣|宣布)|(?:上线|开售|发布|发售)(?:时间|日期)/g,'')) ||
  /(?:官方|正式|已经|已)确认|实机首曝|(?<!未)定档|上新|开设|释出|出了联名.+售价|将在\d{4}年.+展开联动|进行联名[^。]{0,80}包装.{0,20}换成/.test(s)

// 子句内命中且前缀没有否定时才视为正面内容；局部否定不误伤其他已确认内容。
const clauseBefore=(text,index)=>{
  const start=Math.max(...['\n','。','！','？','；',';','，',','].map(ch=>text.lastIndexOf(ch,index-1)))
  return text.slice(start+1,index)
}
const negatedPrefix=/(?:不涉及|不包含|不含|不包括|不提供|不设|不开放|不对外|不对|不能|不可|无法|没有|未推出|未包含|未开放|并未|无|并非|不是|非|禁止|暂停|停止|取消|拒绝)[^，,。；;！？\n]{0,20}$/
function positiveMatch(text,re) {
  const flags=re.flags.includes('g')?re.flags:re.flags+'g'
  for(const m of new RegExp(re.source,flags)[Symbol.matchAll](text)){
    const prefix=clauseBefore(text,m.index)
    if(negatedPrefix.test(prefix)||/(?:不|未|无|非|没)$/.test(prefix)) continue
    return true
  }
  return false
}
const rumorDenied=/(?:联名|合作|联动|企划|活动)[^。；！？]{0,16}?(?:的)?(?:传言|传闻|消息|说法)[^。；！？]{0,6}?(?:不实|不属实|系谣言|为谣言|是假的)|(?:联名|合作|联动)[^。；！？]{0,10}?(?:不属实|系谣言|为谣言)|(?:辟谣|澄清)[^。；！？]{0,12}(?:联名|合作|联动)/
const unconfirmedCollab=/(?:双方|品牌|官方|版权方|合作方|主办方)[^。；！？]{0,8}(?:尚|暂|仍|还)?未(?:经)?(?:正式)?(?:确认|宣布|公布|官宣|证实)|(?:尚|暂|仍|还)?未(?:经)?(?:正式)?(?:确认|宣布|公布|官宣|证实)(?:此次|本次|该|这次)?(?:合作|联名|联动|企划|活动)|(?:合作|联名|联动)(?:关系)?(?:尚|暂|仍|还)?未(?:经)?(?:正式)?(?:确认|宣布|公布|官宣)/
const privateVenue=/(?:仅供?内部|仅限内部|内部(?:展示|活动|开放|专用)|不对外开放|不对(?:公众|外)开放?|非公开|不能入场|不可入场|无法入场|禁止入场)/

// 准入和逐项审核只看本场引文。载体可以是游戏内容、主题体验或权益，不要求实物。
export function releaseContent(scene,text) {
  const quote=withoutPendingDetails(text)
  const joint=collaboration.test(quote) || /(?:与|和)[^。；]{1,48}(?:推出|举办|开设)|共同设计|共同创作/.test(quote)
  const update=positiveMatch(quote,/(?:联动(?:服务|功能)|(?:功能|账号|数据|平台|系统)互通|版本更新|更新版本|常规更新|版本维护|维护公告|维护通知|停机维护|例行维护|服务器维护|停服维护)/)
  const game=joint && (!update || positiveMatch(quote,/联名|联动(?!服务|功能)|跨界/)) &&
    positiveMatch(quote,/联动赛季|玩法|皮肤|限定角色|联动角色|道具|载具|联动\s*BOSS|联动外观|DLC/i)
  const experience=positiveMatch(quote,/快闪|展览|主题展|艺术展|典藏展|主题空间|主题店/) &&
    (scene?.theme?.text || /主题|联名|联动|×|「.+」|“.+”/.test(quote)) &&
    positiveMatch(quote,/打卡|互动|体验|参观|入场|观展|预约|参与|参加|集章|试玩|工作坊|购票/)
  const endorsement=/代言|大使|灵感好友|品牌好友|品牌挚友|赞助|冠名/.test(quote)
  const exclusive=quote.split(/[，,。；;！？\n]/).some(part=>!/(?:没有|不含|不包含|不涉及|不提供|不设|未推出|未包含|无|并非|不是|并无)(?:任何)?(?:专属|联名|联动)/.test(part) &&
    (positiveMatch(part,/(?:专属|联名|联动)(?:限定)?(?:周边|权益|福利|礼盒|赠品|款|套装)|打造.{1,30}概念网吧/) ||
     positiveMatch(part,/共同设计|参与设计|合作推出|联名推出/) && scene?.products?.some(p=>part.includes(p.name))))
  const licensed=!!licensedParty(scene) && /授权|授權|官方周边|正版周边/.test(quote) &&
    !/招商|征集授权|寻求授权|授权意向/.test(quote)
  // “宣布达成意向”只公布了意向。后续分句须明确指回本场，并且发布的是合作本身。
  const clauses=quote.split(/[，,。；;！？\n]/)
  const intent=clauses.findLastIndex(s=>/洽谈|意向/.test(s))
  const published=intent<0 ? hasRelease(text) : clauses.slice(intent+1).some(s=>
    collaboration.test(s) && hasRelease(s) && !/计划|拟于|拟将|打算|希望|预计|尚未|未正式|有意/.test(s) &&
    (/双方|(?:本次|此次|这次|该)(?:合作|联名|联动)/.test(s) || scene?.participants.every(p=>mentionsName(s,p.name))))
  const output=game || experience || exclusive
  let issue
  if (denied(quote) || rumorDenied.test(quote) || unconfirmedCollab.test(quote) ||
      /传闻(?!已澄清)|网传|疑似|有望|或将|未官宣|未证实|粉丝自制|玩家自制|网友自制|同人自制|请愿|猜测|愿望|将官宣|将宣布|未获授权|未经授权/.test(quote) ||
      intent>=0 && !published ||
      /(?:联名|合作|联动)(?:关系)?(?:尚|暂|仍)?未(?:确认|宣布|公布)/.test(quote) ||
      !published && /未公布|未公开|未确认|未宣布/.test(quote))
    issue='传闻、意向或撤回不能证明合作发布'
  else if (update && !output) issue='普通更新或功能互通'
  else if (scene?.type==='licensing' && (!licensed || !published)) issue='缺少授权上新依据'
  else if (endorsement && !output &&
      !scene?.contextParties?.some(p=>p.role==='spokesperson' && scene.participants.every(t=>mentionsName(quote.split('代言人')[0],t.name)) && /推出.+×/.test(quote)))
    issue='仅代言或赞助，未见合作专属内容'
  else if (!output && /广告片|宣传(?:片|海报|视频)|广告大片|短片|短视频|公益宣传|仅贴标/.test(quote))
    issue='仅宣传，未见合作产出'
  else if (!output && privateVenue.test(quote) && /快闪|展览|主题展|主题空间|主题店|体验/.test(quote) &&
      !/联名(?:礼盒|周边|系列|商品|产品|套餐|款)|(?:推出|发布)(?:联名)?(?:礼盒|周边|系列|商品|套餐)/.test(quote))
    issue='非公开或不可参与的体验，未见公开合作产出'
  return {issue,game,experience,exclusive,licensed,published,joint:joint || licensed || endorsement && (exclusive || experience)}
}

export function corroborate(a,b,now) {
  if (!a || !b || !a.publisher || !b.publisher || a.publisher===b.publisher || a.doc.url===b.doc.url ||
      Math.abs(age(a.doc.date,b.doc.date))>14) return
  const names=doc=>singleScene(doc.recognition)?.participants.map(p=>entityKey(p.name)).sort()
  if (hash(names(a.doc))!==hash(names(b.doc))) return
  const x=reportPart(a.row,a.doc,now),y=reportPart(b.row,b.doc,now)
  if (!x || !y || !(x.joint && y.released || y.joint && x.released) ||
      norm(x.core)===norm(y.core) || norm(a.doc.body).includes(norm(b.doc.body)) ||
      norm(b.doc.body).includes(norm(a.doc.body))) return
  const identity=s=>hash([s.participants.map(p=>[entityKey(p.name),p.role]).sort(),s.market,s.wave??null,s.theme?.text??null])
  if (identity(x.scene)!==identity(y.scene) || ['overseas','mixed'].includes(x.scene.market) &&
      hash((x.scene.marketEvidence??[]).map(m=>m.scope).sort())!==hash((y.scene.marketEvidence??[]).map(m=>m.scope).sort())) return
  const anchors=[x.scene.theme?.text,...(x.scene.products??[]).map(p=>p.name)]
  if (!anchors.some(n=>n && norm(n).length>=4 && !generic.test(n) && x.core.includes(n) && y.core.includes(n) &&
      (n===y.scene.theme?.text || y.scene.products?.some(p=>p.name===n)))) return
  return {url:b.doc.url,version:b.doc.recognition.version,fragmentId:y.scene.fragmentId,refs:y.refs,quote:y.core}
}

export function reportedRelease(r,docs,now) {
  const x=docs[0],today=shanghai(now)
  const scene=singleScene(x?.recognition)
  if (r.official || docs.length!==1 || !x?.nativeReport || x.url!==r.url || !publicLink(r.url) ||
      !reportSourceGrade(r.url) ||
      !scene && (![r.brand,r.ip_name].every(n=>text(n) && norm(n).length>=2 && !generic.test(n.trim())) ||
      norm(r.brand)===norm(r.ip_name)) || !text(r.title) || !scene && !parties(r.title,r) ||
      !day(r.pub_date) || r.pub_date>today || onHold(r) ||
      age(r.pub_date,today)>reportWindow ||
      !scene && r.collab_type==='licensing' || !text(x.body) || x.body.length>BODY_LIMIT ||
      articleIssue(r,docs,now)) return
  if (scene) {
    // 正文已确认的活动可以只建基础记录。商品、时间、宣布主体缺失不妨碍回查合作原句。
    if (scene.issuer && !scene.participants.some(p=>sameName(p.name,scene.issuer.name)) && !ownsParty(scene,sentences(x.body))) return
    const {refs,lines}=citedLines(scene,x.body)
    const quote=lines.join('')
    const core=citedLines({participants:scene.participants,issuer:scene.issuer},x.body).lines.join('')
    const peer=x.peer && corroborate({row:r,doc:x,publisher:x.publisherName},x.peer,now)
    const content=releaseContent(scene,core)
    const action=content.published || lines.some(line=>hasRelease(line) &&
      !/另(?:一|外)|同期|此前|与其他|其他品牌|无关/.test(line) &&
      (/^(?:该|本|此次|这款|产品|本次)(?:联名|系列|合作|产品|活动|款|商品|套装|已)/.test(line) ||
       scene.participants.some(p=>mentionsName(line,p.name)) && /联名|联动|周年|联合/.test(line)))
    const joint=scene.participants.every(p=>mentionsName(core,p.name)) && /(?:共创.+周边|联名|联动|聯名|聯動|跨界|联合推出|共同设计|×|コラボ)/.test(core)
    if (/合作短视频/.test(core) && /评论区抽奖/.test(quote) && !/开售|发售|上市/.test(quote)) return
    if (/联合.{0,30}推出.{0,20}主题内容/.test(core) && /短片|公益宣传/.test(sceneText(x.body,x.recognition)) && !joint) return
    // 日期延期或更正冲突只暂停该场日期；取消、否认和整场结束才拦截本场。
    const cancels = (scene.conflicts ?? []).some(c => /取消|终止|中止|撤回|撤销|否认|不实|辟谣|已结束|已落幕/.test(c?.text ?? ''))
    if (cancels || !scene.participants.every(p=>mentionsName(quote,p.name)) ||
        !joint && !content.exclusive && !content.experience && /短片|视频|应援|赛事合作|直播/.test(core) ||
        !peer && (!content.joint || !action)) return
    return {kind:'reported-release',url:x.url,checkedAt:x.checkedAt,date:x.date,region:r.region,
      ...(peer?{peer}:{}),quote:lines.join(''),refs,docId:scene.docId,fragmentId:scene.fragmentId,version:x.recognition.version}
  }
  const full=r.title+'\n'+x.body
  if (doubt.test(full) || unconfirmed.test(full) || stopped.test(full) ||
      !verifyCollab({...r,body:x.body},true).pass) return
  const market=marketOf(x)
  if (market.marketNote || market.market!=='unknown' && market.market!==r.region) return
  for (const line of x.body.split(/(?<=[。！？；?])|\n/)) {
    const s=line.trim(),match=announced.exec(s)
    if (!match || s.length>200 || !parties(s,r) || !collaboration.test(s) || !launch.test(s) ||
        /拟定|预计|可能|如果|假如|即将宣布|传言|之前|此前|曾于|希望|不再|计划|猜想|会否|尚待|或将|[?？]|并未|将不会|未经|仍未|否认|不推出|未推出|未达成/.test(s)) continue
    // 声明的主语须是合作方。拒绝「博主宣布」「预计下月官宣」等旁述。
    const subject=norm(s.slice(0,match.index))
    if (![...brandVariants(r.brand),...ipVariants(r.ip_name)].some(name=>{
      const n=norm(name), i=subject.lastIndexOf(n)
      return n.length>=2 && i>=0 && /^(?:中国|日本|方面|官方|官微|官方微博|于|在|今日|今天|近日|昨日|正式|已|年|月|日|\d)*$/.test(subject.slice(i+n.length))
    })) continue
    return {kind:'reported-release',url:x.url,checkedAt:x.checkedAt,date:x.date,region:r.region,quote:s.replace(/[。！；]$/,'')}
  }
}

export const requiresBody=snapshot=>snapshot.local!==true || snapshot.access==='management'

// 只在原文明确写出「尚未定档 / 日期待定」时，才把无日期的正式官宣标成待定预告。
// 缺日期不等于未定档：可能只是原文没写、或活动已经上线（例如实际 28 日上线但报道未写日期）。
const PENDING_DATE=/(?:尚未|暂未|仍未|还未)定档|(?:日期|时间|档期|上线时间|开售时间|发售时间)(?:尚|暂|仍|还)?未(?:定|确定|公布|公开)|(?:日期|时间|档期)(?:待定|未定)|定档待定/
const ALREADY_LIVE=/返图|开箱|测评|实测|上手|已发售|已开售|已上线|已经上线|现已|热卖|返场|补货|售罄|回顾|收官|闭幕|落幕/
export function upcomingPreview({brand,ip_name,title,body,scene,pub_date},now=Date.now()) {
  if (!brand || !ip_name || !scene || scene.type!=='collab' || scene.announcement!=='claimed') return false
  if (!scene.issuer || !scene.participants.some(p=>sameName(p.name,scene.issuer.name))) return false
  const text=[title,body].filter(Boolean).join('\n')
  if (!text || ALREADY_LIVE.test(text) || !PENDING_DATE.test(text)) return false
  const days=(Date.parse(shanghai(now))-Date.parse(pub_date))/86400000
  return Number.isFinite(days) && days>=0 && days<=30
}

export function evaluate(r,docs,now,requireBody=false) {
  if (requireBody && !docs.length) return '未完成正文识别，待核'
  for (const doc of docs) {
    if (doc.recognitionIssue) return doc.recognitionIssue
    if ((requireBody || doc.recognition) && !verifiedBody(doc.recognition)) return '正文识别未通过，待核'
  }
  const today=shanghai(now)
  const {official:o,cover}=r
  const scene=singleScene(docs[0]?.recognition)
  const licensing=scene?scene.type==='licensing':r.collab_type==='licensing' && !r.brand
  const required=scene?[r.title,r.source]:[r.title,r.source,r.ip_name,...(licensing?[]:[r.brand])]
  if (required.some(x=>!text(x)) || !publicLink(r.url) || !day(r.pub_date) || r.pub_date>today ||
      !MARKETS.includes(r.region) || !CATEGORY_ORDER.includes(r.category) ||
      r.brand_track && !Object.hasOwn(TRACK_LABEL,r.brand_track) ||
      (!scene && !licensing && norm(r.brand)===norm(r.ip_name))) return '主记录身份、地区、日期或分类不明'
  const report=reportedRelease(r,docs,now)
  if (!report) {
    const missing=proposalIssue(r,docs,now)
    if (missing) return missing
  }
  const {start:start_date,end:end_date,startScope,endScope}=period(o,docs[0])
  const coverOK=cover?.article===r.url && cover.sameEvent===true && recent(cover.checkedAt,now) &&
    typeof cover.url==='string' && /^https:\/\//.test(cover.url) && URL.canParse(cover.url) &&
    publicLink(cover.url.split('?')[0]) && !isJunkImgUrl(cover.url) && !SKIP_IMG_RE.test(cover.url) &&
    !/[#\\\s]|(?:token|sharecode|key|password)=/i.test(cover.url) && /^[a-f0-9]{64}$/.test(cover.sha256)
  if (o?.kind==='publisher-card' && (!coverOK || cover.url!==docs[0].notice.card ||
      cover.sha256!==docs[0].notice.sha256 || cover.offline)) return '官方图文公告配图未通过复测'
  const image_url=coverOK && (!r.fragmentId || cover.fragmentId===r.fragmentId && cover.basis==='scene-caption')?cover.url:null
  const {tier,reason}=tierFor({...r,image_url},{date:(o||report).date,events:[start_date,end_date],
    virtualOnly:!bodyScenes(docs[0].recognition) && virtualOnly(r.title,docs[0].body),
    unconfirmedPhysical:o?.kind==='publisher-card' && !physical.test(r.title)},today)
  const base={title:r.title,brand:r.brand||null,ip_name:r.ip_name||licensedParty(scene)?.name||null,url:r.url,source:r.source,pub_date:r.pub_date,
    region:r.region,category:r.category,brand_track:r.brand_track||null,collab_type:licensing?'licensing':'collab',
    start_date,end_date,date_source:start_date||end_date?'一手公告明确日期':null,
    phase:start_date&&start_date>today?'upcoming':
      upcomingPreview({brand:r.brand||null,ip_name:r.ip_name||licensedParty(scene)?.name||null,title:r.title,
        body:docs[0]?.body,scene,pub_date:r.pub_date},now)?'upcoming':null,
    image_url,tier,product:null,also_urls:null,also_sources:null,
    completeness:(licensing?3:5)+(start_date?2:0)+(end_date?1:0)}
  if (r.also_urls || r.also_sources) {
    const a=r.also_urls,b=r.also_sources
    if (!Array.isArray(a) || !Array.isArray(b) || a.length!==b.length || !a.every(publicLink) ||
        !b.every(text) || new Set([r.url,...a].map(linkKey)).size!==a.length+1) return '关联来源不一致'
    base.also_urls=JSON.stringify(a)
    base.also_sources=JSON.stringify(b)
  }
  if (r.fragmentId) {
    if (!/^s[1-9]\d*$/.test(r.fragmentId) || scene?.fragmentId!==r.fragmentId ||
        !docs[0].recognition.sections?.includes(r.fragmentId)) return '场次与原文不符'
    // 主表网址唯一，关系表和引文仍指向未加片段的原稿。
    base.url=r.url.split('#')[0]+'#pair-'+r.fragmentId
  }
  base.fingerprint=projectFingerprint(base)
  return {base,reason,startScope,endScope,...(r.fragmentId?{sourceUrl:r.url,fragmentId:r.fragmentId}:{}),...(report?{report}:{})}
}

export function planAdmissions(snapshot,pool,now=Date.now()) {
  if (!recent(snapshot?.readAt,now) || !Array.isArray(pool?.proposed) ||
      !pool.batch?.startsWith(shanghai(now)+'-')) throw Error('需本日快照与同批新增队列')
  planInserts(snapshot,[])
  if (snapshot.items.some(x=>!Object.hasOwn(x,'tier'))) throw Error('缺少 tier 列')
  const previous=snapshot.items.map(identity)
  const items=[],skipped=[],rows=[...snapshot.items]
  for (const r of pool.proposed) {
    const docs=Array.isArray(pool.items)?pool.items.filter(x=>x?.url===r.url && x.fragmentId===r.fragmentId):[]
    const ref=r.fragmentId?{url:r.url,fragmentId:r.fragmentId}:{url:r.url}
    const result=evaluate(r,docs,now,requiresBody(snapshot))
    if (typeof result==='string') {skipped.push({...ref,reason:result});continue}
    const {base}=result
    const version=docs[0]?.recognition?.version
    const proof=version?{version,firstParty:r.official?.url===r.url}:{}
    const hits=collisions(base,rows)
    // 召回优先：仅主链接/关联链接/指纹/同题等精确重复阻断；同双方不同期或波次放行，不再待比卡死。
    const baseUrl=String(r.url).split('#')[0]
    const sameArticle=h=>h.url===baseUrl||String(h.url).split('#')[0]===baseUrl
    const unresolved=hits.filter(h=>h.why.some(w=>!w.startsWith('同双方') &&
      !(w==='同题' && r.fragmentId && (h.url.startsWith(baseUrl+'#pair-') || sameArticle(h)))))
    if (unresolved.length) {
      // 仅撞本批的同题或指纹，交给逐场匹配区分市场、片段及重选主稿。存量和网址冲突不能单独建新。
      const canCreate=unresolved.every(h=>!h.id && !h.why.includes('主链接或关联链接'))
      skipped.push({...ref,reason:'重复或同组合待比',hits,activityBase:base,...proof,
        canCreate,...(result.report?{report:result.report}:{})})
      continue
    }
    items.push({...result,...proof,sql:insert(base,previous,true)})
    rows.push(base)
    previous.push(identity(base))
  }
  return {batch:pool.batch,poolHash:hash(pool),baseline:hash(snapshot.items),items,skipped}
}

if (process.argv[1]===fileURLToPath(import.meta.url)) await locked(()=>{
  const {values:{batch}}=parseArgs({options:{batch:{type:'string'}}})
  if (!/^\d{4}-\d\d-\d\d-[\w-]{1,40}$/.test(batch)) throw Error('批次号无效')
  const path='workbuddy/'+batch+'/'
  const pool=read(path+'pool.json')
  if (pool?.batch!==batch) throw Error('批次号与正文池不一致')
  const plan=planAdmissions(read(path+'before.json'),pool)
  const file=path+'admission-'+hash(plan).slice(0,16)+'.json'
  save(file,plan)
  console.log(JSON.stringify({batch,file,proposed:pool.proposed.length,accepted:plan.items.length,
    skipped:plan.skipped.length,featured:plan.items.filter(i=>i.base.tier==='featured').length,cloudWrites:0}))
})
