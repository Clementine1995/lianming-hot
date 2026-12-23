// 本轮基础新增的本地规划器。仅生成待核 SQL，绝不访问模型或云库。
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
import { bodyInput, bodyScenes, citedLines, dateSupported, sentences, singleScene } from './recognition-protocol.mjs'

const text=s=>typeof s==='string' && !!s.trim() && s.isWellFormed() && !s.includes('\0')
const norm=s=>s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
const age=(date,today)=>(Date.parse(today)-Date.parse(date))/86400000
const stopped=/终止|終止|中止|撤销|撤銷|撤回|取消|延期|已结束|已結束|已下架|已过期|已過期|開催終了|販売終了/
export const inactive=s=>stopped.test(s)
const unconfirmed=/未官宣|未确认|未確認|未公布|暂未|不实|尚在洽谈|待定|猜测|未定档|暂停|售罄|请愿|联名信|未確定|傳聞|未發表/
const collaboration=/合作|联名|聯名|联动|聯動|授权|授權|携手|攜手|联手|聯手|跨界|联合|聯合|コラボ|タイアップ|共同企画|×/
const release=/官宣|官方|首发|首發|宣布|正式|推出|开售|開售|发售|發售|上市|上架|上新|上线|上線|开卖|開賣|开启|開啟|登场|登場|限定|発売|販売|開催|公開|発表|予約/
const approximate=/推断|推定|模糊|在售措辞|发文日/
export const physical=/实体|實體|实物|實物|门店|門市|线下|線下|主题店|周边|周邊|赠品|快闪|手办|套餐|礼盒|显卡|主板|陶瓷杯|饮品|奶昔|グッズ/
export const virtualOnly=(title,body)=>/(?:游戏内|皮肤|游戏道具|遊戲內|載具|DLC)/i.test(title+body) && !physical.test(body)
export const onHold=r=>!!(r.pending || r.conflict || r.withdrawn || r.ended || r.unavailable ||
  r.dateWithdrawn || r.dateConflict)
const parties=(s,r)=>[ipVariants(r.ip_name),...(r.brand?[brandVariants(r.brand)]:[])]
  .every(names=>names.some(n=>norm(n).length>=2 && norm(s).includes(norm(n))))
export const isMedia=host=>/(^|\.)(?:socialbeta\.com|nowre\.com|gamersky\.com|yystv\.cn|bjnews\.com\.cn|163\.com|jjckb\.cn|esportstw\.com|dongman\.la|zol\.com\.cn|itbear\.com\.cn|smzdm\.com|juksy\.com|news\.qq\.com)\.?$/i.test(host)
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
  if (proof.unconfirmedPhysical) reason.push('图文公告未证实实体活动或商品')
  else if (proof.virtualOnly) reason.push('仅游戏内联动，未证实实体活动或商品')
  if (!image_url) reason.push('缺同场实测封面')
  const dates=proof.events?.filter(day) || []
  if (!(age(proof.date,today)<=30 || dates.length || proof.guideVerified===true))
    reason.push('无近期官宣、已核节点或已核攻略')
  if (age(pub_date,today)>45 && !dates.some(d=>age(d,today)<=45)) reason.push('报道和最近节点均已超过45天')
  return {tier:reason.length?'archive':'featured',reason}
}

// 只有活动级缺口才暂停整场。多场、多方的完整结果仍保留在识别文件中。
export function sceneIssue(scene,row,today) {
  if (!scene) return '多场须分开核实'
  if (scene.type!=='collab' || !['claimed','reported'].includes(scene.announcement))
    return '合作未确认、已撤回或非普通联名'
  const brand=scene.participants.find(p=>p.role==='brand'),ip=scene.participants.find(p=>p.role==='ip')
  if (scene.participants.length!==2 || !brand || !ip || norm(brand.name)===norm(ip.name) ||
      row?.brand && canonicalBrand(row.brand)!==canonicalBrand(brand.name) ||
      row?.ip_name && canonicalIp(row.ip_name)!==canonicalIp(ip.name)) return '参与方或角色待核'
  if (scene.market==='mixed' || (scene.market==='unknown' ?
      !(row?.official?.action==='已核官宣' && row.region===row.official.region && ['cn','overseas'].includes(row.region)) :
      row?.region && scene.market!==row.region)) return '本场市场待核'
  if (scene.events?.some(e=>e.kind==='end' && e.date && e.date<today)) return '存在已过期的结束节点，待核适用范围'
}

// 前置识别只提供动作和归属。主表日期还须有当批独立核实的同一节点、原句和来源。
// 除日期外，还返回被确认节点对应的商品 scope，供 evidence 逐节点精确核对（同日不同商品不共享）。
function period(o,doc) {
  const scene=singleScene(doc?.recognition)
  if (!scene) return {start:dateEvidence(o?.start,'start'),end:dateEvidence(o?.end,'final'),startScope:null,endScope:null}
  const lines=sentences(doc.body)
  function confirmed(d,kind,action) {
    if (!d || d.kind!==kind || d.url!==o.url || !day(d.date) || !text(d.quote) || onHold(d)) return null
    const matches=scene.events?.filter(e=>e.kind===action && e.date===d.date && dateSupported(e,true) &&
      e.scope && (d.quote.includes(e.scope) || o.quote.includes(e.scope)) &&
      d.quote.includes(e.raw) && e.refs.some(n=>lines[n-1]===d.quote.trim()))
    return matches?.length===1?{date:d.date,scope:matches[0].scope}:null
  }
  const start=confirmed(o?.start,'start','sale'),end=confirmed(o?.end,'final','end')
  if (start && end && start.date>end.date) return {start:null,end:null,startScope:null,endScope:null}
  return {start:start?.date??null,end:end?.date??null,startScope:start?.scope??null,endScope:end?.scope??null}
}

function boundQuote(doc,o) {
  if (doc.body?.includes(o.quote)) return true
  if (o.url!==doc.url || !Array.isArray(o.refs) || !doc.body) return false
  const scene=singleScene(doc.recognition)
  if (!scene) return false
  const {refs,lines}=citedLines({participants:scene.participants,issuer:scene.issuer},doc.body)
  return hash(refs)===hash(o.refs) && lines.join('')===o.quote
}

export function officialIssue(r,now,doc) {
  const today=shanghai(now),o=r.official
  const scene=singleScene(doc?.recognition)
  const licensing=r.collab_type==='licensing' && !r.brand
  if (![r.ip_name,...(licensing?[]:[r.brand])].every(text)) return '需核实双方'
  // 发布主体和引文真实性必须由受信端打开一手页复核。这里仅验结构、双方和时效。
  if (onHold(r) || !scene && stopped.test(r.title)) return '待核、冲突、已结束或撤回'
  if (o?.action!=='已核官宣' || !text(o.name) || !publicLink(o.url) || isMedia(new URL(o.url).hostname) ||
      !recent(o.checkedAt,now) || !day(o.date) || o.date>today || o.region!==r.region ||
      !text(o.quote) || o.quote.length>200 || !parties(o.quote,r) || onHold(o) ||
      !(scene && boundQuote(doc,o)) && (isRumor(o.quote) || unconfirmed.test(o.quote) || stopped.test(o.quote) ||
        !(collaboration.test(o.quote) || release.test(o.quote))))
    return '缺本日核实的一手依据、双方或活动市场'
  const {start,end}=period(o,doc)
  if (scene && age(r.pub_date,today)>reportDays && !(start>=today || end>=today || age(o.date,today)<=reportDays))
    return '旧稿缺已核同场有效日期或近期公告'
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
      age(r.pub_date,today)>(r.phase==='upcoming'&&!start?30:90)) return '已结束或过时'
}

// 只有一手证据可继续进入攻略选稿。媒体明确转述的已宣布活动另走基础表审核。
export function proposalIssue(r,docs,now) {
  const missing=officialIssue(r,now,docs[0])
  if (missing) return missing
  return articleIssue(r,docs,now)
}

function articleIssue(r,docs,now) {
  const recognized=bodyScenes(docs[0]?.recognition)
  if (!text(r.title) || !recognized && (isRumor(r.title) || /[吗呢][?？]$/.test(r.title) ||
      isNoise(r.title.replace(/[?？]$/,'')) || isNewsStory(r.title) || unconfirmed.test(r.title)))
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
    if (!text(x.body)) return '同批主文缺失、不完整、改文或日期冲突'
    if (recognized) {
      const scene=singleScene(x.recognition)
      if (docs.length!==1 || x.url!==r.url || x.recognition.inputHash!==hash(bodyInput(x)) ||
          scene?.docId!==x.recognition.docId) return '本篇识别与原文不符'
      const reason=sceneIssue(scene,r,shanghai(now))
      if (reason) return reason
    } else if (isRumor(x.body) || stopped.test(x.body) || /联名信|聯名信|请愿|未官宣|未确认|未確認|未確定|傳聞/.test(x.body) ||
        !parties(x.body,r) || !release.test(x.body) || !licensing && !collaboration.test(x.body))
      return '同篇正文缺合作方、发布依据或出现终止及传闻'
    if (!recognized && /[?？]$/.test(r.title) && !physical.test(x.body)) return '问句缺实物或线下活动证据'
    if (r.url===o?.url && !boundQuote(x,o) ||
        o?.product!=null && (!text(o.product) || norm(o.product).length<2 || !norm(o.quote).includes(norm(o.product)) ||
          !norm(x.body).includes(norm(o.product)))) return '同篇正文与一手公告不一致'
  }
}

// 仅程序自采单篇可走此路径。正文须明确写出哪一方已宣布什么，不能把媒体网址充作官网。
// 报道日仅供时效排序，禁止从报道生成确定活动期、商品或日历。
// 14 天只划分处理优先级，不是准入截止。15–90 天的旧稿继续进入复核（见 discover.usable 的 90 天窗口），
// 仅凭正文中的日期、动作或未核模型结果不据此放行，保留待核原因与来源，交 B3/B4 核实。
export const reportDays=14

const generic=/^(?:联名款?|周边|限定|新品|品牌|系列|特别篇|多个品牌|手机|耳机|显卡|主板|鼠标|键盘|固态硬盘|显示器|手柄|礼盒|杯子|皮肤|游戏|新款|活动|合作|IP|SSD)$/i
const doubt=/尚未|有意|待确认|未获授权|未证实|未宣布|未发布|未敲定|没有宣布|没有官宣|并非|否认|辟谣|不属实|传言|拟于|拟将|可能会|或许|将要宣布|将宣布|即将官宣|将官宣|不排除|传出|呼吁|请愿|希望联动|网友|粉丝自制|恶搞|愚人节|往年|去年|上次|曾经|已经结束|已截止|已售完|已落幕|活动已?结束|已告结束|已过期|已售罄|取消合作|不再合作/
const announced=/官宣|宣布|官方(?:正式)?(?:公布|发布|确认)/
const launch=/推出|开售|发售|上市|上架|上线|亮相|开卖|举行|举办|开启|门店|套餐|礼盒|实物|快闪|周边|限定款/

export function reportedRelease(r,docs,now) {
  const x=docs[0],today=shanghai(now)
  const scene=singleScene(x?.recognition)
  if (r.official || docs.length!==1 || !x?.nativeReport || x.url!==r.url || !publicLink(r.url) ||
      !isMedia(new URL(r.url).hostname) ||
      ![r.brand,r.ip_name].every(n=>text(n) && norm(n).length>=2 && (scene || !generic.test(n.trim()))) ||
      norm(r.brand)===norm(r.ip_name) || !text(r.title) || !scene && !parties(r.title,r) ||
      !day(r.pub_date) || r.pub_date>today || onHold(r) ||
      age(r.pub_date,today)>reportDays ||
      r.start_date || r.end_date || r.collab_type==='licensing' || !text(x.body) || x.body.length>5200 ||
      articleIssue(r,docs,now)) return
  if (scene) {
    // 仅限已适配的原生报道。须能逐句定位宣布方、具体商品或发布动作及本场市场。
    if (!scene.participants.some(p=>p.name===scene.issuer?.name) || !scene.marketEvidence?.length ||
        !scene.products?.length && !scene.events?.some(e=>['reservation','presale','sale'].includes(e.kind) && e.scope)) return
    const {refs,lines}=citedLines(scene,x.body)
    return {kind:'reported-release',url:x.url,checkedAt:x.checkedAt,date:x.date,region:r.region,
      quote:lines.join(''),refs,docId:scene.docId,fragmentId:scene.fragmentId,version:x.recognition.version}
  }
  const full=r.title+'\n'+x.body
  if (doubt.test(full) || unconfirmed.test(full) || stopped.test(full) ||
      !verifyCollab({...r,body:x.body},true).pass) return
  const market=marketOf(x)
  if (market.marketNote || market.market==='unknown' || market.market!==r.region) return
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

export function evaluate(r,docs,now) {
  const today=shanghai(now)
  const {official:o,cover}=r
  const licensing=r.collab_type==='licensing' && !r.brand
  const required=[r.title,r.source,r.ip_name,...(licensing?[]:[r.brand])]
  if (required.some(x=>!text(x)) || !publicLink(r.url) || !day(r.pub_date) || r.pub_date>today ||
      !['overseas','cn'].includes(r.region) || !CATEGORY_ORDER.includes(r.category) ||
      r.brand_track && !Object.hasOwn(TRACK_LABEL,r.brand_track) ||
      (!licensing && norm(r.brand)===norm(r.ip_name))) return '主记录身份、地区、日期或分类不明'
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
  const image_url=coverOK?cover.url:null
  const {tier,reason}=tierFor({...r,image_url},{date:(o||report).date,events:[start_date,end_date],
    virtualOnly:!bodyScenes(docs[0].recognition) && virtualOnly(r.title,docs[0].body),
    unconfirmedPhysical:o?.kind==='publisher-card' && !physical.test(r.title)},today)
  const base={title:r.title,brand:r.brand||null,ip_name:r.ip_name,url:r.url,source:r.source,pub_date:r.pub_date,
    region:r.region,category:r.category,brand_track:r.brand_track||null,collab_type:licensing?'licensing':'collab',
    start_date,end_date,date_source:start_date||end_date?'一手公告明确日期':null,
    phase:start_date>today?'upcoming':null,image_url,tier,product:null,also_urls:null,also_sources:null,
    completeness:(licensing?3:5)+(start_date?2:0)+(end_date?1:0)}
  if (r.also_urls || r.also_sources) {
    const a=r.also_urls,b=r.also_sources
    if (!Array.isArray(a) || !Array.isArray(b) || a.length!==b.length || !a.every(publicLink) ||
        !b.every(text) || new Set([r.url,...a].map(linkKey)).size!==a.length+1) return '关联来源不一致'
    base.also_urls=JSON.stringify(a)
    base.also_sources=JSON.stringify(b)
  }
  base.fingerprint=projectFingerprint(base)
  return {base,reason,startScope,endScope,...(report?{report}:{})}
}

export function planAdmissions(snapshot,pool,now=Date.now()) {
  if (!recent(snapshot?.readAt,now) || !Array.isArray(pool?.proposed) ||
      !pool.batch?.startsWith(shanghai(now)+'-')) throw Error('需本日快照与同批新增队列')
  planInserts(snapshot,[])
  if (snapshot.items.some(x=>!Object.hasOwn(x,'tier'))) throw Error('缺少 tier 列')
  const previous=snapshot.items.map(identity)
  const items=[],skipped=[],rows=[...snapshot.items]
  for (const r of pool.proposed) {
    const docs=Array.isArray(pool.items)?pool.items.filter(x=>x?.url===r.url):[]
    const result=evaluate(r,docs,now)
    if (typeof result==='string') {skipped.push({url:r.url,reason:result});continue}
    const {base}=result
    const hits=collisions(base,rows)
    const unresolved=hits.filter(h=>result.report || h.why.some(w=>!w.startsWith('同双方')) || !h.id ||
      !r.distinct?.some(d=>d.id===h.id && d.url===h.url && d.action==='已核不同场次' && text(d.reason) &&
        /波次|商品|地区|款式/.test(d.reason) && d.proof===r.official.url))
    if (unresolved.length) {skipped.push({url:r.url,reason:'重复或同组合待比',hits});continue}
    items.push({...result,sql:insert(base,previous,true)})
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
