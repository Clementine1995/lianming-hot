import { buyingGuide, guideLabel, recommendable } from './info.js'
import { collapseReports } from './quality.js'

export const pageSize = 24
export const mainPages = ['发现','关注','上新日历','心愿单']
export const categories = ['茶饮甜点','穿搭配件','生活好物','谷子周边','潮玩毛绒','游戏联动','美食零食','数码装备','美妆个护','快闪主题店','其他']
export const feedTabs = ['推荐','最新',...categories]

export const greetings = [
  {from:'2026-12-31',until:'2027-01-07',title:'2027 新年快乐，愿你喜欢的，都能到手',
    card:'greetings/courier-new-year-2027.webp',wide:'greetings/courier-new-year-2027-wide.webp',stickers:[]},
  {from:'2027-02-05',until:'2027-02-20',title:'2027 羊年大吉，愿你有钱有闲有猫陪',
    card:'greetings/courier-year-of-the-sheep-2027.webp',wide:'greetings/courier-year-of-the-sheep-2027-wide.webp',
    stickers:[{image:'greetings/courier-firecrackers-2027.webp',label:'鞭炮贴纸'},
      {image:'greetings/courier-lamb-2027.webp',label:'小羊贴纸'}]}
]

export function greetingFor(now=new Date()){
  const date=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(now)
  return greetings.find(g=>g.from<=date&&date<=g.until)
}

// 每张横幅绑定到图集中的特定照片，换图或撤稿后不复用旧素材。
export const features = [
  {id:381,title:'冬日茶会指南',image:'https://socialbeta.oss-cn-hangzhou.aliyuncs.com/upload/198246-y4stGEL3Qhu6bG9x.jpg'},
  {id:555,title:'小王子的星空拿铁',image:'https://socialbeta.oss-cn-hangzhou.aliyuncs.com/upload/198246-lW7Vgu-v3WmRUkdW.jpg'},
  {id:398,title:'把吉卜力穿上身',image:'https://image-cdn.hypb.st/https%3A%2F%2Fcn.hypebeast.com%2Ffiles%2F2026%2F11%2Funiqlo-studio-ghibli-live-for-today-my-dear-ut-collection-release-info-tw.jpg?cbr=1&q=90&w=1200&h=630&fit=crop'}
]

export function featureArt(x) {
  if (!x.shopping && !x.purchase) return
  return features.find(f=>f.id===x.cloudId && x.images?.includes(f.image))
}

// 旧主表没有单独的审核状态。按上次真实性复核结果仅绑定公开 ID 和来源，
// 复核通过后移除对应项。缺图、无攻略、活动时间待核均不构成主记录撤回。
const awaitingConfirmation = new Map([
  [77,'https://shouyou.gamersky.com/news/202609/2218050.shtml'],
  [255,'https://www.gamersky.com/news/202612/2260814.shtml'],
  [286,'https://ol.gamersky.com/news/202611/2244453.shtml'],
  [295,'https://www.gamersky.com/news/202611/2242366.shtml'],
  [304,'https://www.gamersky.com/news/202611/2238564.shtml'],
  [303,'https://www.gamersky.com/news/202611/2238670.shtml'],
  [369,'https://finance.sina.com.cn/tech/discovery/2026-12-04/doc-inkayizu5530625.shtml'],
  [535,'https://www.gamersky.com/news/202610/2236074.shtml'],
  [537,'https://www.gamersky.com/news/202610/2235483.shtml']
])

// 只判断整条联名是否可公开。omit 仅退出推荐，扩展撤回由 publicData 单独处理。
export function publicationIssue(x) {
  if (x.withdrawn || x.valid===false || ['withdrawn','withheld','rejected','invalid'].includes(x.state)) return 'withdrawn'
  if (!x.title?.trim() || !x.url || !/^https?:\/\//i.test(x.url) || !URL.canParse(x.url)) return 'invalid'
  if (/联名(?:要求|请愿|呼吁|抗议|上书|举报|投诉|维权|诉讼|倡议|信(?!用|息))|万人联名|签名支持/.test(x.title)) return 'petition'
  if (/错失.{0,18}(?:联名|联动)|合作告吹|取消联动|联名取消|假消息|虚假联名|官宣辟谣/.test(x.title)) return 'invalid'
  if (/传闻|网传|疑似|据传|或将|猜测|正谈|洽谈中|有意联动|有意合作|未官宣|未确认|未定(?!事件簿)|尚未公布合作|有望联动/.test(x.title)) return 'rumor'
  if (x.pending || x.state==='pending' || x.verify?.pass===false || x.officialConfirmed===false ||
      awaitingConfirmation.get(x.cloudId ?? x.id)===x.url) return 'pending'
  return null
}

export function inCategory(item, category) {
  const alias = {'茶饮甜点':'茶饮咖啡','穿搭配件':'穿搭配饰'}[category]
  return item.categories.includes(category) || item.categories.includes(alias)
}

const normalize = s => (s || '').toLowerCase().replace(/[\s·・]+/g,'').replace(/(\d),(?=\d{3}\b)/g,'$1')
function matchesQuery(x, q) {
  return [x.title, x.brand, x.ip_name, x.displayName, x.caption, x.highlight, x.product, ...x.categories,
    ...(x.shopping ? buyingGuide(x).flat() : []),
    ...x.facts.flatMap(f=>[...f.fields,guideLabel(f),f.text])].some(value=>normalize(value).includes(q))
}

const rank = x => x.status.ended ? 4 : x.status.old ? 3 : x.status.next ? 0 : x.status.events.length ? 1 : 2
const history = x => Number(x.status.ended || x.status.old)
const region = x => ({cn:0,overseas:2}[x.displayRegion||x.region] ?? 1)
function newsDate(x,today) {
  const date=x.reportedOn || x.pub_date || x.date
  return date && date<=today ? date : ''
}
function latestFirst(a,b,today) {
  return history(a)-history(b) || region(a)-region(b) ||
    newsDate(b,today).localeCompare(newsDate(a,today)) ||
    rank(a) - rank(b) || (b.cloudId ?? b.id) - (a.cloudId ?? a.id) || a.url.localeCompare(b.url)
}

// 只从本次实际可见的推荐里选。近期上新与近期报道均可入选，过期后自动补位。
export function coverEditions(list,today,hasPhoto) {
  const candidates=[]
  for (const x of list) {
    if (!recommendable(x,hasPhoto(x)) || !hasPhoto(x) || publicationIssue(x) || x.calendarOnly || x.campaignDuplicate ||
        x.guideProblem || x.dateWithdrawn || x.shopping?.previewOnly || x.shopping?.recap || buyingGuide(x).length<2) continue
    const start=x.status.events.filter(e=>e.kind==='start' && e.date<=today).at(-1)?.date
    const date=[start,newsDate(x,today)].filter(Boolean).sort().at(-1)
    if (!date || Date.parse(today)-Date.parse(date)>14*86400000) continue
    const art=featureArt(x)
    const title=art?.title || (x.caption?.length<=8 && x.caption) || '本期联名指南'
    candidates.push({x,title,date,order:art ? features.indexOf(art) : features.length})
  }
  return candidates.sort((a,b)=>region(a.x)-region(b.x) || a.order-b.order ||
    b.date.localeCompare(a.date) || a.x.url.localeCompare(b.x.url)).slice(0,3)
}

// 同一排只选一项。独立日历补充项没有主表身份，同场次稿仍保留旧分享和收藏关联。
export function feedItems(items, {tab='推荐', query='', pilot=false, hasPhoto, today=new Date().toISOString().slice(0,10)}) {
  const q = normalize(query)
  const curated = tab === '推荐' && !q && !pilot
  const category = categories.includes(tab)
  const list = items.filter(x => !x.calendarOnly && (pilot || (!x.campaignDuplicate && !publicationIssue(x))))
  const matches=q ? x=>matchesQuery(x,q) : undefined
  const unique=pilot ? (matches ? list.filter(matches) : list) : collapseReports(list,{matches})
  // 推荐和分类共用最新的主稿。主稿未入选时，不让同场旧预告顶替它。
  if (curated) return unique.filter(x=>recommendable(x,hasPhoto(x)))
  const visible=category ? unique.filter(x=>inCategory(x,tab)) : unique
  return pilot ? visible : visible.sort((a,b)=>latestFirst(a,b,today))
}
