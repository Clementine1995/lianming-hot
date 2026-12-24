// 本地采集、存量复核和 WorkBuddy 同批入口共用。网页结构只能证明同篇，不能证明同场。
import { load } from 'cheerio'
import { existsSync, readFileSync } from 'node:fs'
import { candidates, gallery, readerCandidates } from './gallery.js'
import { imageDigest, isJunkImgUrl, publicHtml, publicImage, SKIP_IMG_RE } from './imgcheck.js'

function sourceType(url) {
  const host=new URL(url).hostname
  if (host==='socialbeta.com') return 'socialbeta'
  if (host.endsWith('.gamersky.com')) return 'gamersky'
  if (host==='www.yystv.cn') return 'yystv'
  if (host==='www.scla.com.cn') return 'scla'
  if (host==='nowre.com') return 'nowre'
  return 'search'
}

const acceptable=u=>publicImage(u) && !isJunkImgUrl(u) && !SKIP_IMG_RE.test(u)
const sha=s=>typeof s==='string' && /^[a-f0-9]{64}$/.test(s)
const sameDay=(at,now)=>typeof at==='string' && /T.*(?:Z|[+-]\d\d:\d\d)$/.test(at) && Date.parse(at)<=now &&
  Math.floor((Date.parse(at)+28800000)/86400000)===Math.floor((now+28800000)/86400000)
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))

// 独立材料不能重写原稿、官宣、候选身份或状态字段。
export function coverMaterials(materials) {
  if (materials===undefined) return new Map()
  if (!Array.isArray(materials?.items)) throw Error('封面材料缺少 items 数组')
  const result=new Map()
  for (const item of materials.items) {
    if (!publicImage(item?.url) || result.has(item.url)) throw Error('封面材料网址无效或重复')
    const keys=['url','html','reader','officialCover','coverReview','recheckCover']
    result.set(item.url,Object.fromEntries(keys.filter(k=>Object.hasOwn(item,k)).map(k=>[k,item[k]])))
  }
  return result
}

export function localCoverMaterials() {
  const file=new URL('../data/cover-materials.json',import.meta.url)
  if (!existsSync(file)) return new Map()
  const raw=JSON.parse(readFileSync(file,'utf8').replace(/^\uFEFF/,''))
  if (!sameDay(raw.checkedAt,Date.now())) return new Map()
  return coverMaterials(raw)
}

// 失败时最多补试一次，不把失败结果长期缓存，也不对 403 发起访问重试。
async function attempt(fn,url,opts) {
  const repeat=opts.retries!==0 && !opts.offline
  for (let i=0;i<(repeat?2:1);i++) {
    try {
      const value=await fn(url)
      if (value) return value
    } catch(e) {
      if ([400,401,403,404,410,429].includes(e?.status) || /\b(?:403|429)\b/.test(e?.message)) return
    }
    if (!i && repeat && opts.delayMs!==0) await sleep(opts.delayMs??350)
  }
}

// 通过直抓、同篇阅读器或已核实的独立官方公告找图。材料须由本机调用方提供，不能由网页声明。
export async function articleGallery(item,opts={}) {
  const {url,reader,officialCover:official,coverReview:review}=item
  const failures=[]
  const empty=reason=>({images:[],candidates:[],failures,cover:null,reason})
  if (!publicImage(url)) return empty('主链接不是安全的公开 HTTPS 单篇地址')
  const now=+new Date(opts.now??Date.now())
  const at=new Date(now).toISOString()
  const type=opts.type || sourceType(url)
  if (type==='digest' || type==='qq-weekly') return empty('盘点文章需单独核实对应小节')
  const read=opts.fetchHtml || (!opts.offline && publicHtml)
  const check=opts.imageDigest || (!opts.offline && (u=>imageDigest(u,{reportRefusal:true})))
  const readPage=async u=>read && publicImage(u) && await attempt(read,u,opts)
  const html=item.html??await readPage(url)
  let direct=[]
  if (typeof html==='string' && html && html.length<=8*1024*1024) {
    direct=candidates(html,type,url)
    if (type==='gamersky' && !direct.length) {
      const dest=load(html)('[data-link]').first().attr('data-link')
      if (/^https:\/\/club\.gamersky\.com\/activity\//.test(dest||'')) {
        const page=await readPage(dest)
        if (page) direct=candidates(page,'club',dest)
      }
    }
    if (!direct.length) failures.push('未定位同篇正文图')
  } else failures.push('未取得公开来源页面')
  if (['scla','scla-news'].includes(type) && acceptable(item.preset) &&
      new URL(item.preset).hostname==='www.scla.com.cn' && new URL(item.preset).pathname.startsWith('/uploadfile/'))
    direct.unshift([item.preset])

  const current=p=>p && (p.checkedAt===undefined || sameDay(p.checkedAt,now))
  const verified=new Set(current(review)?readerCandidates(review,url).flat():[])
  const rows=[]
  const proofs=new Map()
  function add(variants,kind,source,approved,record) {
    const good=variants.filter(acceptable)
    if (!good.length) return
    for (const link of good) {
      const sameEvent=approved || verified.has(link)
      const bound=approved?record:review
      if (!proofs.has(link) || sameEvent && !proofs.get(link).sameEvent)
        proofs.set(link,{kind,source,sameEvent,expected:sameEvent?bound?.sha256:undefined})
    }
    rows.push(good)
  }
  for (const row of direct) add(row,'article',url,false)
  if (reader) {
    const rows=current(reader)?readerCandidates(reader,url):[]
    if (!rows.length) failures.push('阅读器材料未通过同篇、同场或地址检查')
    for (const row of rows) add(row,'reader',url,true,reader)
  }
  if (official) {
    const trusted=official.verified===true ||
      (item.official?.action==='已核官宣' && item.official.url===official.source)
    const valid=trusted && current(official) && official.article===url && official.sameEvent===true &&
      publicImage(official.source) && new URL(official.source).pathname!=='/'
    const rows=valid?readerCandidates({...official,article:official.source},official.source):[]
    if (!rows.length) failures.push('官方备用缺少已核来源、本场归属或合规图片')
    for (const row of rows) add(row,'official',official.source,true,official)
  }
  if (item.existing && acceptable(item.existing)) add([item.existing],'existing',url,false)
  // 让已核实的候选先占用实测名额，避免长文中的其他图片挤掉官方备用。
  const priority=variants=>Math.min(...variants.map(link=>{
    const p=proofs.get(link)
    return p.sameEvent?(p.kind==='official'?0:1):6-(opts.photoPriority?.(link)??0)
  }))
  for (const row of rows) row.sort((a,b)=>priority([a])-priority([b]))
  rows.sort((a,b)=>priority(a)-priority(b))
  const tested=new Map(),attempted=new Set()
  const images=await gallery(rows,async link=>{
    const {expected,...evidence}=proofs.get(link)
    if (check) attempted.add(link)
    const prior=opts.offline && opts.digests?.[link]
    const checkedAt=check?at:prior?.checkedAt
    const hash=check?await attempt(check,link,opts):prior?.sha256
    if (!sha(hash) || !sameDay(checkedAt,now)) {
      failures.push(evidence.kind+(check?' 图片直链未通过':' 缺同日实测摘要'))
      return false
    }
    if (expected!=null && hash!==expected) {
      failures.push(evidence.kind+' 图像内容与审核时不同')
      return false
    }
    tested.set(link,{url:link,sha256:hash,checkedAt,...evidence})
    return hash
  })
  const list=images.map(u=>tested.get(u))
  const best=list.find(t=>t.sameEvent)
  const cover=best?{url:best.url,article:url,sameEvent:true,sha256:best.sha256,checkedAt:best.checkedAt}:null
  const repeated=[...Map.groupBy(tested.values(),t=>t.sha256)].filter(([,group])=>group.length>1).map(([sha])=>sha)
  return {images,repeated,offered:proofs.size,tested:attempted.size,candidates:list,failures,cover,reason:cover?null:
    list.length?'直链通过，待复核是否同场':failures.at(-1)||'没有合格图片'}
}
