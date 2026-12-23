// 仅从本批原文和受信快照生成待核清单。绝不读取模型、账本或商品候选。
import { isDeepStrictEqual as equal } from 'node:util'
import { isRumor, isNoise, isNewsStory } from '../src/collect.js'
import { ipVariants, brandVariants } from '../src/dicts.js'
import { publicData } from '../guide/cloud.js'
import { applyCalendarEvidence } from '../guide/calendar-evidence.js'
import { inactive, isMedia, onHold, sceneIssue } from './admission.mjs'
import { publicLink } from './review.mjs'
import { sensitive } from './intake.mjs'
import { marketOf } from './market.mjs'
import { bodyScenes, singleScene } from './recognition-protocol.mjs'
import { planInserts } from './insert.mjs'
import { checkCollection } from './collection-snapshot.mjs'
import { day, hash, index, shanghai } from './store.mjs'

export const clean = (s,max=180) => typeof s==='string' && !!s.trim() && s.length<=max &&
  s.isWellFormed() && !/[\0<>]|https?:\/\//i.test(s) && !sensitive.test(s.normalize('NFKC'))
export const compact = s => s.normalize('NFKC').toLowerCase().replace(/\s/g,'')
export const iso = s => typeof s==='string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(s) &&
  day(s.slice(0,10)) && Number.isFinite(Date.parse(s))
export const pending = /推断|推定|猜测|传闻|可能|暂定|预计|预估|原定|有望|或将|尚未|待定|未官宣|取消|延期|撤回|调整|变更|另行通知|[？?]|上旬|中旬|下旬|月初|月底|预定于|予定|見込み|延期|未確定|estimated|expected|tentative|cancelled|postponed|TBD/i
const collaboration=/联名|聯名|联动|聯動|携手|攜手|合作|コラボ|×|collaboration|tie-in/i
const norm=s=>compact(s).replace(/[^\p{L}\p{N}]/gu,'')
const seen=(s,names)=>names.some(n=>norm(n).length>=2 && norm(s).includes(norm(n)))
const names=(row,k)=>k==='brand'?brandVariants(row.brand):ipVariants(row.ip_name)
const sameIdentity=(a,b)=>['title','url','pub_date','brand','ip_name','region'].every(k=>a[k]===b[k])
const safeURL=url=>publicLink(url) && !/\.(?:lan|home|arpa)\.?$/i.test(new URL(url).hostname)
const unverified=x=>!x || onHold(x) || !!(x.inferred || x.model || x.estimated) ||
  /推定|预估|推断|模型|未核|待审|草稿|发文日|摘要|model|deepseek|estimated|inferred/i.test(
    [x.name,x.action,x.method,x.basis,x.source,x.date_source].join(' '))

export function checkedSnapshot(snapshot,now=Date.now(),{collection=false}={}) {
  if (!(Date.parse(snapshot?.readAt)<=now) || shanghai(snapshot.readAt)!==shanghai(now) ||
      snapshot.detailsAvailable!==true || !Array.isArray(snapshot.details)) throw Error('需要当天完整主表及可见的扩展表')
  planInserts(snapshot,[])
  const rows=new Map(snapshot.items.map(x=>[x.id,x]))
  const details=new Map(snapshot.details.map(d=>[d.collab_id,d]))
  const columns=['state','revision','import_batch','updated_at','checked_at','guide','images','image_source','events']
  if (details.size!==snapshot.details.length || snapshot.details.some(d=>!rows.has(d.collab_id) ||
      columns.some(k=>!Object.hasOwn(d,k)) || !Number.isSafeInteger(d.revision) || d.revision<1 ||
      !['published','withheld'].includes(d.state) || ![d.guide,d.images,d.events].every(Array.isArray)))
    throw Error('扩展快照有缺列、重复或无效 ID')
  if (collection || snapshot.schemaVersion===2 || snapshot.relations) checkCollection(snapshot)
  return {rows,details}
}

function blocker(row,docs,proposals,old,view,now) {
  const today=shanghai(now)
  if (!safeURL(row.url) || !clean(row.title,300) || ![row.brand,row.ip_name].every(n=>clean(n,100) && norm(n).length>=2) ||
      norm(row.brand)===norm(row.ip_name) || !['cn','overseas'].includes(row.region) ||
      !day(row.pub_date) || row.pub_date>today) return '主链接、双方、地区或报道日期待核'
  if (view?.omit || onHold(row) || proposals.some(p=>onHold(p) || !sameIdentity(row,p)) ||
      old && (old.state!=='published' || !old.import_batch)) return '主记录冲突、人工维护或已撤回'
  if (old?.guide.some(f=>f?.linked)) return '已有版本绑定攻略，须单独复核整组'
  if (old?.events.length || view?.verification?.events?.length) return '已有活动节点，保留原值'
  if (old?.checked_at || view && !equal(view.guide,old?.guide||[]) ||
      view?.images.some(u=>u!==row.image_url && !old?.images.includes(u))) return '已有审核或静态图文，保留原值'
  if (!/推断|推定|模糊/.test(row.date_source) && row.end_date && row.end_date<today) return '整场已结束'
  if ((Date.parse(today)-Date.parse(row.pub_date))/86400000>90 &&
      (/推断|推定|模糊/.test(row.date_source) || !(row.start_date>=today || row.end_date>=today)))
    return '无当前有效活动期的旧报道'
  if (!docs.length) return '本轮未读主文'
  for (const x of docs) {
    if (x.public!==true || onHold(x) || x.snippet || x.truncated || !clean(x.body,100000) ||
        x.title!==row.title || x.date!==row.pub_date || x.body!==docs[0].body ||
        !iso(x.checkedAt) || Date.parse(x.checkedAt)>now || shanghai(x.checkedAt)!==today)
      return '同批主文缺失、冲突、含敏感内容或未在当日核读'
  }
  // 已按版本绑定的正文只进入待核清单。确定日历仍由独立的一手审核和交付校验决定。
  if (bodyScenes(docs[0].recognition)) return sceneIssue(singleScene(docs[0].recognition),row,today)
  const {body,title}=docs[0]
  if (!collaboration.test(body) || isRumor(title) || isRumor(body) || isNoise(title.replace(/[？?]$/,'')) ||
      isNewsStory(title) || inactive(title+body) || /联名信|聯名信|请愿|未官宣|未确认|未確認|未確定|傳聞/.test(body))
    return '合作正文待核、传闻或已取消'
  const {market,marketNote}=marketOf({title,body})
  if (marketNote || market!=='unknown' && market!==row.region) return '原文与主记录市场冲突'
}

export function calendarReview(pool,before,now=Date.now(),{decisions}={}) {
  const {rows,details}=checkedSnapshot(before,now)
  if (!Array.isArray(pool?.items) || !Array.isArray(pool.proposed) ||
      !/^\d{4}-\d\d-\d\d-[\w-]{1,40}$/.test(pool.batch) || !pool.batch.startsWith(shanghai(now)+'-') ||
      decisions && (decisions.batch!==pool.batch || !Array.isArray(decisions.items)))
    throw Error('日历需要同批当日正文池、主表快照和审核记录')
  const inputHash=hash({pool,before})
  const known=index(before.items)
  const views=new Map(applyCalendarEvidence(publicData(before).items,{detailsAvailable:true})
    .filter(x=>x.cloudId).map(x=>[x.cloudId,x]))
  const prior=new Map([...rows.values()].map(r=>[r.url,r]))
  const items=[],skipped=[]
  const group=list=>Map.groupBy(list,x=>x.url)
  const docs=group(pool.items), proposals=group(pool.proposed)
  for (const url of new Set([...proposals.keys(),...docs.keys()])) {
    const ps=proposals.get(url)||[],raw=docs.get(url)||[],old=prior.get(url)
    const row=old||ps[0]
    if (!row) continue
    const stage=old?'gap':'new',id=old?.id
    const reason=decisions?.items.some(x=>x.url===url && ['跳过','撤回'].includes(x.action))?'本批已跳过或撤回':
      !old && safeURL(url) && known.known(url)?'仅关联网址，不能补主记录':
      blocker(row,raw,ps,details.get(id),views.get(id),now)
    if (reason) {
      skipped.push({id,stage,url:safeURL(url)?url:undefined,reason})
      continue
    }
    const {title,brand,ip_name,region,pub_date:date}=row
    const body=raw[0].body
    const checked=raw.reduce((latest,x)=>Date.parse(x.checkedAt)>Date.parse(latest)?x.checkedAt:latest,raw[0].checkedAt)
    const version=hash([inputHash,stage,id,url,checked])
    const needsAliases=!['brand','ip_name'].every(k=>seen(body,names(row,k)))
    items.push({stage,...(old?{id}:{}),version,url,title,brand,ip_name,region,date,checked,body,needsAliases})
  }
  return {batch:pool.batch,inputHash,items,skipped}
}

export function calendarCandidates(...args) { return calendarReview(...args).items }

export function firstParty(official,url) {
  if (!clean(official?.name,80) || !clean(official.quote) || !day(official.date) ||
      !safeURL(official.url) || pending.test(official.quote) || isRumor(official.quote) || unverified(official)) return false
  const u=new URL(official.url)
  if (u.href!==official.url || u.hash || isMedia(u.hostname)) return false
  return official.url!==url || /^(?:www\.scla\.com\.cn|prtimes\.(?:com|jp))$/.test(u.hostname)
}

// 跨语种名称只在本条一手来源下生效，不能扩充词表或变更主表角色。
function sameParties(item,official) {
  for (const [aliases,text] of [[official.reportAliases,item.body],[official.aliases,official.quote]]) {
    if (aliases && official.aliasConfirmed!==true) return false
    const matches=['brand','ip_name'].map(k=>{
      const alias=aliases?.[k]
      const source=aliases===official.aliases && k==='brand' && aliases?official.name+' '+text:text
      return alias==null ? seen(source,names(item,k)) && item[k] : clean(alias,80) && seen(source,[alias]) && alias
    })
    if (!matches.every(Boolean) || norm(matches[0])===norm(matches[1])) return false
  }
  return true
}

export function officialCalendar(item,o,now) {
  if (!firstParty(o,item.url) || o.date>shanghai(now) || o.region!==item.region ||
      !Array.isArray(o.quotes??[]) || !sameParties(item,o)) return
  const proof=[o.quote,...(o.quotes||[])]
  if (proof.some(q=>!clean(q) || pending.test(q) || isRumor(q) || inactive(q) ||
      o.url===item.url && !item.body.includes(q)) ||
      !collaboration.test(o.quote) && !/bundle|发售|開售|开售|上线|上新|販売|発売|開催/i.test(o.quote)) return
  const {market,marketNote}=marketOf({body:proof.join('\n')})
  if (marketNote || market!=='unknown' && market!==item.region) return
  return proof
}

export function calendarIdentity(item,row,d,now) {
  return !!(item && row && d.kind==='calendar' && d.action==='批准补缺' && d.version===item.version &&
    row.id===d.id && row.url===item.url && d.url===item.url && row.title===item.title && row.pub_date===item.date &&
    ['brand','ip_name','region'].every(k=>row[k]===item[k] && d[k]===item[k]) &&
    iso(d.checkedAt) && Date.parse(d.checkedAt)>=Date.parse(item.checked) && Date.parse(d.checkedAt)<=now &&
    shanghai(d.checkedAt)===shanghai(now) && Array.isArray(d.guide) && !d.guide.length &&
    Array.isArray(d.events) && d.events.length && !onHold(row) && !unverified(d))
}

// 不能把已批准的存量主文套用到审核期间变化过的主表或扩展。
export function unchangedCalendar(item,row,old,before) {
  return item.stage==='new' ? !old && !before.items.some(r=>r.id===row.id) :
    equal(row,before.items.find(r=>r.id===item.id)) &&
    equal(old,before.details.find(x=>x.collab_id===item.id)??null)
}

const wave = s => [...new Set(compact(s).match(/(?:第[一二三四五六七八九十\d]+|首)[波弹批期弾]/g)
  ?.map(w=>w.slice(0,-1).replace(/首|第一/,'第1').replace('第二','第2')))].sort()
const months='january february march april may june july august september october november december'.split(' ')
const exactDate=/(?<!\d)(?:(20\d\d)[年./-])?(\d{1,2})[月./-](\d{1,2})(?:日|号|號|(?!\d))|\b(january|february|march|april|may|june|july|august|september|october|november|december)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(20\d\d)\b/gi
const starts=/开启|开始|开幕|上线|开售|发售|开卖|上市|上新|上架|开订|开业|开放|启动|上線|開啟|開賣|開售|發售|発売|販売開始|開催|available\s+from|starting|begins?|launches?|\d日(?:起|から)/i
const ends=/截至|截止|结束|結束|闭幕|终止|为止|終了|\b(?:ends?|through|until)\b/i
const partial=/预约|預約|予約|预售|預售|抽奖|抽选|赠品|兑换|换购|单店|部分|仅限|限时折扣|pre.?order|raffle/i
const game=/游戏内|游戏联动|遊戲內|遊戲聯動|联动制服|皮肤|遊戲道具|ゲーム内|in.game/i
const mismatch=[
  [/开售|发售|开卖|售卖|上市/,/开售|发售|开卖|上市|発売|販売開始|on sale|sold/i],
  [/开启预约|预约|预订|预购|预售/,/预约|預約|预订|预购|预售|予約|pre.?order/i],
  [/抽奖|开奖|抽选/,/抽奖|开奖|抽选|lottery|raffle/i],
  [/赠品|兑换|换购/,/赠品|兑换|换购|redemption/i]
]
const venue=/快闪|展览|门店|入场|到店|場館|ポップアップ|pop.?up/i

// 限定到同一条原句。不能从有待定、否定或例外条件的整句中剪出一个日期。
function provedDate(e,official,proof,item) {
  const normDate=s=>s.normalize('NFKC').replace(/(\d)\s+(?=[年月日])/g,'$1')
    .replace(/([年月])\s+(?=\d)/g,'$1').replace(/\([月火水木金土日]\)|\(周[一二三四五六日]\)/g,'')
  const q=normDate(e.quote)
  const source=proof.find(s=>s.includes(e.quote))
  if (!source || /发文|报道日|发布于|回顾|发货|预告片|前后|左右|届时另行通知|暂不|不会|并非|不含|推迟|撤销|未定档|以往|往年|未確認|不再|not available/i.test(source)) return false
  const hits=[...q.matchAll(exactDate)]
  if (!hits.length || hits.length>2 || [...normDate(source).matchAll(exactDate)].length!==hits.length) return false
  const dates=hits.map(([,year,m,d,month,dd,yyyy])=>{
    const y=year||yyyy||(e.yearConfirmed===true && official.date.slice(0,4))
    return y+'-'+String(m||months.indexOf(month.toLowerCase())+1).padStart(2,'0')+'-'+(d||dd).padStart(2,'0')
  })
  if (!dates.every(day) || dates[e.kind==='start'?0:dates.length-1]!==e.date) return false
  if (hits.length===2) {
    const between=q.slice(hits[0].index+hits[0][0].length,hits[1].index).replace(/\s+/g,'')
    if (!/^(?:\d{1,2}:\d\d)?(?:至|到|から|to|[-~—–〜])$/i.test(between) || dates[0]>=dates[1] ||
        !/期间|期間|活动|活动期|展期|開催|コラボ|举办|时间|联动|聯動|开幕|举行|event|period|duration/i.test(proof.join('\n'))) return false
  } else if (e.kind==='start' ? ends.test(source) || !starts.test(source) : !ends.test(source)) return false
  const description=e.label+' '+e.scope
  if (!equal(wave(description),wave(source))) return false
  if (mismatch.some(([label,re])=>label.test(description) && !re.test(source)) ||
      /游戏|制服|皮肤/.test(description) && !game.test(source+'\n'+(item?.body||'')) ||
      venue.test(description) && !venue.test(proof.join('\n'))) return false
  if (/开售|发售|开卖|上线/.test(e.label) && partial.test(source) && !partial.test(e.label)) return false
  if (e.kind==='final' && (!e.whole || partial.test(description+source) || wave(source).length ||
      !/活动|活動|期间|期間|联动|聯動|整场|全场|闭幕|終了|コラボ|開催|event/i.test(source))) return false
  if (item) {
    const {market,marketNote}=marketOf({body:description.replace(/游戏内|遊戲內/g,'服')+'活动'})
    if (marketNote || market!=='unknown' && market!==item.region) return false
    // 涉及游戏内日期时，不允许用同篇其它线下场次的时间代替。
    if (game.test(description) && /线下|展会|门店|入场|到店|来場|会場|booth|offline/i.test(source)) return false
    if (!game.test(description) && !compact(proof.join('\n')).includes(compact(e.scope)) &&
        ![item.brand,item.ip_name,official.product,official.venue].some(s=>s && compact(e.scope).includes(compact(s)) &&
          compact(proof.join('\n')).includes(compact(s)))) return false
  }
  return true
}

export function approvedEvents(d,proof,row,item,now) {
  const events=[]
  for (const e of d.events) {
    const official=item ? e?.official??d.official : d.official
    const statements=item ? officialCalendar(item,official,now) : proof
    if (!statements || unverified(e) || unverified(d) || !day(e?.date) || !['start','end','final'].includes(e.kind) ||
        !clean(e.label,40) || !clean(e.scope,100) || !clean(e.quote) || pending.test(e.label+e.scope+e.quote) ||
        !provedDate(e,official,statements,item) ||
        e.kind==='start' && /截止|结束|闭幕/.test(e.label) ||
        e.kind!=='start' && !/截止|结束|闭幕/.test(e.label) ||
        official.venue && /赠|兑|购|餐|售|预约|抽奖|门票|\d元/.test(e.scope+e.label) ||
        row.end_date && e.date>row.end_date ||
        e.kind==='final' && (e.whole!==true || row.end_date && e.date!==row.end_date || now && e.date<shanghai(now)) ||
        events.some(x=>x.date===e.date && x.kind===e.kind && x.label===e.label && x.scope===e.scope))
      return '日期、动作、波次、适用范围或一手日期引文待核'
    const {name,url}=official
    const {date,kind,label,scope,quote}=e
    events.push({date,kind,label,scope,quote,url,checkedAt:d.checkedAt,sources:[{name,url,quote}]})
  }
  events.sort((a,b)=>a.date.localeCompare(b.date))
  if (events.slice(0,-1).some(e=>e.kind==='final')) return '整场结束后还有节点'
  return events
}
