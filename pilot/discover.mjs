// 从公开信源生成不可替换的原稿集合。列表线索、完整正文与审核决定分开保存。
import {readFileSync} from 'node:fs'
import {setTimeout as sleep} from 'node:timers/promises'
import {load} from 'cheerio'
import {collectSource, parseYystvArticle, isNewsStory, isNoise, isRumor, isCollab, detectRegion} from '../src/collect.js'
import {publicData} from '../guide/cloud.js'
import {brandTrack, categorize} from '../src/categorize.js'
import {reliablePair} from '../src/split.js'
import {canonicalBrand,canonicalIp,isBrandName} from '../src/dicts.js'
import {inferPhase} from '../src/period.js'
import {publicHtml,publicImage} from '../src/imgcheck.js'
import {candidates as galleryCandidates} from '../src/gallery.js'
import {article as social} from './social.mjs'
import {article as prtimes} from './prtimes.mjs'
import {allowed,sourceOf,sensitive} from './intake.mjs'
import {marketOf} from './market.mjs'
import {day,hash,index,revision,shanghai} from './store.mjs'
import {publicLink} from './review.mjs'
import {byline} from './literal.mjs'
import {noticePage,noticeValid,inspectNotice} from './posters.mjs'
import {readPublisher,publisherProof} from './publishers.mjs'
import {parseMediaPost} from '../src/sina-media.js'
import {brandProof} from './brand-proof.mjs'
import {proposalIssue,onHold,physical,reportedRelease,reportDays} from './admission.mjs'
import {rotationQueue,chunkSize,deferredReason} from './rotation.mjs'

const config=JSON.parse(readFileSync(new URL('../sources.json',import.meta.url)))
const accounts=new Map(config.sources.find(s=>s.id==='brand-posts')?.accounts.map(a=>[a.id,a]))
const postUrl=url=>/^https:\/\/www\.sina\.cn\/news\/detail\/\d{16}\.html$/.test(url)
// 来源名称由 sourceOf 对完整单篇 URL 校验得到，不能由稿件声明。
const reporters=new Set(['SocialBeta','游民星空','NOWRE','游研社','新京报','经济参考报','中关村在线'])
const containers={
  'www.scla.com.cn':'.l_bianjqbox',
  'nowre.com':'.info-common-cont','www.bjnews.com.cn':'.article-text .content-name',
  'www.163.com':'.post_body','m.163.com':'.article-body','m.dongman.la':'article .content-body',
  'esportstw.com':'.entry-content','post.smzdm.com':'.article-contents',
  'diy.zol.com.cn':'#article-content, .article-content', 'news.qq.com':'.content-article'
}
const key=url=>allowed(url) && url.startsWith('https://nowre.com/') ? url.replace(/\/$/,'') : url
const badPath=/[\\\s\x00-\x1f\x7f]|%(?:2e|2f|3f|23|25|5c)|(?:^|\/)\.{1,2}(?:\/|$)/i
const safeLink=url=>publicLink(url) && !badPath.test(url) && publicImage(url.split('#')[0])
const privateText=s=>typeof s!=='string' || !s.isWellFormed() || s.includes('\0') ||
  sensitive.test(s.normalize('NFKC')) || [...s.matchAll(/https?:\/\/[^\s，。！？）】]+/ig)].some(([url])=>
    !publicImage(url.replace(/^http:/,'https:')))
const sourceDate=s=>{
  const m=s?.match(/(\d{4})[-年/.](\d{1,2})[-月/.](\d{1,2})(?!\d)/)
  return m && m[1]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0')
}

// 只取紧贴官宣导语的首图。其他位置的照片、页面分享图和轮播均须另审。
export function leadPhoto(html,doc) {
  const type=doc.url.startsWith('https://socialbeta.com/campaign/')?'socialbeta':
    /^https:\/\/(?:www|shouyou|ol)\.gamersky\.com\//.test(doc.url)?'gamersky':null
  if (!type || !doc.body || !html) return
  const opening=doc.body.split(/[。！？；\n]/,1)[0]
  if (!/官宣|宣布|官方(?:正式)?(?:公布|发布|确认)/.test(opening)) return
  const $=load(html)
  const selector=type==='socialbeta'?'.cont_cam .content':'.Mid2L_con'
  const root=$(selector).first()
  const photo=root.find('img').first()
  if (!photo.length || photo.closest('aside,footer,nav,.ad,.ads,.related,.share,.recommend').length ||
      /广告|扫码|二维码|往期|资料图|示意图|海报征集|上一波|上期|无关|原型图|赞助/.test(
        [photo.attr('alt'),photo.attr('title'),photo.parent().attr('title')].join(' '))) return
  const intro=load(root.html().split(/<img\b/i)[0]).text().trim()
  if (!intro.startsWith(opening) || intro.length>240 || !doc.body.startsWith(intro) ||
      /广告|扫码|往期|资料图|示意图|另一款|与此同时|此外|此前|去年|回顾|上一波|赞助/.test(intro)) return
  // 对首图单独应用正文容器、来源 CDN、尺寸和占位图检查，不能在首图失败时顺延。
  root.empty().append(photo)
  return galleryCandidates($.html(),type,doc.url)[0]?.[0]
}

export function articleBody(html,item) {
  const {hostname}=new URL(item.url)
  const $=load(html)
  const refs=[$('link[rel=canonical]').attr('href'),$('meta[property="og:url"]').attr('content')]
  if (refs.some(canon=>canon && (!URL.canParse(canon,item.url) ||
      new URL(canon,item.url).href.replace(/\/$/,'')!==item.url.replace(/\/$/,'')))) throw Error('主链接不符')
  if (hostname==='www.yystv.cn') {
    const doc=parseYystvArticle(html,item.url)
    return {...doc,title:doc.title||item.title}
  }
  if (hostname==='prtimes.com') {
    const {title,body,date}=prtimes(html)
    return {title,body,date}
  }
  const noise='script,style,noscript,iframe,nav,footer,aside,.related,.ads,.advert,.share,.recommend,.pagecss,.page_css,.info-common-source,.info-common-credits,.comment'
  if (hostname==='socialbeta.com' && $('.cont_cam').length) {
    $('.cont_cam .content').find(noise).remove()
    const doc=social($.html())
    return {body:doc.body,title:doc.title||item.title,date:doc.date||item.date,links:doc.links.filter(safeLink)}
  }
  const selector=hostname.endsWith('.gamersky.com')?'.Mid2L_con':containers[hostname]||
    (hostname==='socialbeta.com'?'.content':'article, .article-content, #article_content')
  const root=$(selector).first()
  const links=hostname==='nowre.com'?root.find('.info-common-source a[href]').toArray()
    .map(a=>$(a).attr('href')).filter(safeLink):undefined
  root.find(noise).remove()
  root.find('br,p,li,h2,h3').after('\n')
  const body=root.text().replace(/[ \t]+/g,' ').replace(/\n\s*\n/g,'\n').trim()
  const published=hostname==='www.scla.com.cn'?'.l_dtzw .l_donga':
    hostname.endsWith('.gamersky.com')?'.Mid2L_tit .detail':hostname==='nowre.com'?'#main-left .item-time':null
  const date=sourceDate($('meta[property="article:published_time"]').attr('content')) ||
    (published && sourceDate($(published).first().text())) || sourceDate(root.find('time[datetime]').first().attr('datetime'))
  const title=$('.Mid2L_tit h1, #main-left h1, article h1, .post_title, .article-title').first().text().trim() ||
    $('meta[property="og:title"]').attr('content')?.trim() || item.title
  const notice=hostname==='www.scla.com.cn' && !body && noticePage($,html,item,date)
  return {body,title,date:date||(hostname==='www.scla.com.cn'?null:item.date),links,...(notice?{notice}:{})}
}

function usable(row,source,today,active=false) {
  const t=row.title||''
  if (!safeLink(row.url) || privateText(t) || t.length>300 || [row.brand,row.ip_name,row.source].some(s=>s!=null && privateText(s)))
    return '非公开或敏感内容'
  if (!row.url || !t || isRumor(t) || isNoise(t.replace(/[?？]$/,'')) || isNewsStory(t) ||
      /[吗呢][?？]$/.test(t) || /联名信|联名协议|联名请愿/.test(t)) return '标题噪声或未确定'
  if (source.tier==='review' || source.type==='digest') return '周刊线索，须追溯独立原文'
  // 仅允许从配置中的账号列表取得的帖子进入专用解析器。通用搜索和付费选稿不扩域。
  if (source.type==='sina-media') {
    if (source.id!=='brand-posts' || !postUrl(row.url) || accounts.get(row.accountId)?.name!==row.source)
      return '品牌账号或帖子路径不符'
    return
  }
  if (!allowed(row.url)) return '来源未适配，待核公开原文'
  if (day(row.date) && row.date>today) return '报道日晚于今天'
  if (!active && day(row.date) && Date.parse(today)-Date.parse(row.date)>config.publishedAfterDays*86400000)
    return '旧报道，须另核是否仍有活动'
  if (!/^(?:socialbeta|scla|nowre|gap)/.test(source.type) && !isCollab(t) && !/联手|合作|攜手|聯名|聯動/.test(t))
    return '非合作线索'
}


const active=(r,today)=>!/(?:模糊|推定|推断|发文日|在售措辞)/.test(r.date_source||'') &&
  [r.start_date,r.end_date].some(d=>day(d) && d>=today)

function gapIssue(row,detail,today) {
  if (row.omit || onHold(row) || detail && (detail.state!=='published' || !detail.import_batch))
    return '撤回、暂停或人工维护'
  // 已导入普通攻略仍可能缺独立日历。保留历史审核过的空节点和版本绑定内容。
  if (row.hasGuide || row.guide?.length || detail?.guide?.length) {
    if (!detail?.guide?.length || detail.checked_at || detail.events?.length || detail.guide.some(g=>g?.linked))
      return '已有攻略或已有审核'
  }
  if (!row.brand || !row.ip_name || row.collab_type==='licensing') return '授权动态或缺少合作双方'
  if (!day(row.pub_date) || row.pub_date>today || row.end_date && row.end_date<today)
    return '发文日异常或已结束'
  const max=row.phase==='upcoming' && !row.start_date && !row.end_date ? 30 : config.publishedAfterDays
  if (Date.parse(today)-Date.parse(row.pub_date)>max*86400000 && !active(row,today)) return '超出报道窗口'
}

// 同档内按账号轮转。优先核读有实物和发售动作的官宣，再看普通新品。
function rotatePosts(posts) {
  const ordered=[]
  for (const priority of [0,1,2]) {
    const group=posts.filter(r=>r.mediaPriority===priority).sort((a,b)=>b.mediaTime.localeCompare(a.mediaTime))
    const queues=Map.groupBy(group,r=>r.accountId)
    while (queues.size) for (const [id,q] of queues) {
      ordered.push(q.shift())
      if (!q.length) queues.delete(id)
    }
  }
  return ordered
}

// 未读优先。品牌动态预留新稿的四分之一，存量仍留约两成，空位互补。
function schedule(rows,recent,limit,today) {
  // 同一地区先读明确的合作或商品线索，保留隐晦标题的复核机会。
  const priority=new Map(rows.map(r=>{
    const collab=/×|联名|联动|携手|联手|跨界|聯名|聯動|コラボ|\s[xX]\s/.test(r.title)
    const goods=physical.test(r.title) || /商品|发售|开售|限定款/.test(r.title)
    const older=!r.existing && day(r.date) && Date.parse(today)-Date.parse(r.date)>reportDays*86400000
    return [r,(older?4:0)+(collab && goods?0:collab?1:goods || /《.+》|[？?]$/.test(r.title)?2:3)]
  }))
  const order=(a,b)=>Number(a.region==='overseas')-Number(b.region==='overseas') ||
    priority.get(a)-priority.get(b) || (b.date||'').localeCompare(a.date||'')
  const tasks=[]
  for (const repeat of [false,true]) {
    const batch=rows.filter(x=>recent.has(key(x.url))===repeat)
    const fresh=batch.filter(x=>!x.existing).sort(order)
    const gaps=batch.filter(x=>x.existing).sort(order)
    const free=Math.max(0,limit-tasks.length)
    const reserved=Math.min(gaps.length,free>1?Math.max(1,Math.floor(free/5)):0)
    const posts=rotatePosts(fresh.filter(r=>r.sourceId==='brand-posts'))
    const others=fresh.filter(r=>r.sourceId!=='brand-posts')
    const slots=free-reserved
    const n=Math.min(posts.length,Math.ceil(slots/4))
    const selected=[...posts.splice(0,n),...others.splice(0,slots-n)]
    tasks.push(...selected,...posts.splice(0,slots-selected.length),...gaps,...others,...posts)
  }
  return tasks
}

// 采集器、解析器和主链接共用 sources.json。各源单独计数，失败不自动改判为零条成功。
export async function discover({batch,before,now=Date.now(),read=publicHtml,sourceIds,limit,recent=[],prior={},
  includeGaps=false,checkpoint,keepPages=true,delayMs,clock=Date.now,sources=config.sources,inspectPoster=inspectNotice}) {
  const today=shanghai(now)
  if (limit!==undefined && (!Number.isSafeInteger(limit) || limit<1)) throw Error('正文读取限额须为正整数')
  if (sourceIds!==undefined && (!Array.isArray(sourceIds) || new Set(sourceIds).size!==sourceIds.length))
    throw Error('信源列表无效')
  if (!Array.isArray(recent) || !recent.every(x=>typeof x==='string')) throw Error('已读链接列表无效')
  const previously=new Set(recent.map(key))
  const wanted=sourceIds ? sources.filter(s=>sourceIds.includes(s.id)) : sources
  if (!wanted.length || sourceIds?.some(id=>!wanted.some(s=>s.id===id))) throw Error('未知信源')
  if (before.detailsAvailable!==true || !Array.isArray(before.details)) throw Error('缺少撤回状态及扩展快照')
  const history=index(before.items)
  const original=new Map(before.items.map(x=>[x.id,x]))
  const known=new Map(publicData(before).items.map(x=>{
    const prior=original.get(x.id)
    return [key(x.url),{...x,omit:x.omit || prior.omit,hasGuide:!!prior.guide?.length || prior.hasGuide}]
  }))
  const details=new Map(before.details.map(x=>[x.collab_id,x]))
  const pending=[],seen=new Map(),queues=[],stats=[],items=[],pages=new Map()
  const gaps={enabled:includeGaps && !sourceIds,excluded:{},fromSnapshot:0,scheduled:0,read:0,complete:0}
  const rotation=rotationQueue({prior,today,key,known:history.known,sources,
    valid:url=>typeof url==='string' && safeLink(url) && (allowed(url) || postUrl(url))})
  const listed=new Set()
  for (const s of wanted) {
    const stat={id:s.id,raw:0,queued:0,duplicate:0,blocked:0}
    stats.push(stat)
    let list
    try {
      list=await collectSource(s,new Date(now),stat,{read,delayMs})
      stat.raw=list.length
      if (!list.length) stat.empty=true
    } catch(e) { stat.error=Number.isInteger(e.status)?'HTTP '+e.status:'列表不可用';continue }
    const q=[]
    for (const info of list) {
      const link=s.url||s.urlTemplate||s.issues?.[0]
      if (!info.url || badPath.test(info.url) || !URL.canParse(info.url,link)) {stat.blocked++;continue}
      const url=new URL(info.url,link).href.replace(/^http:\/\//,'https://')
      listed.add(key(url))
      const old=known.get(key(url))
      if (old && (!includeGaps || s.type==='sina-media')) {stat.duplicate++;continue}
      // 存量补缺只读主链接。已合并的报道不占新稿名额，也不能代替主文。
      if (!old && history.known(url)) {stat.duplicate++;continue}
      const row={...info,url,sourceId:s.id,existing:!!old}
      const reason=usable(row,s,today,old && active(old,today)) || (old && gapIssue(old,details.get(old.id),today))
      if (reason) {
        stat.blocked++
        if (safeLink(url) && !/敏感|标题噪声|非合作|撤回|人工维护|已有攻略/.test(reason))
          pending.push({url,title:info.title,reason,sourceId:s.id})
        continue
      }
      const prior=seen.get(key(url))
      if (prior) {
        stat.duplicate++
        if (prior.accountId!==row.accountId || prior.mediaDigest!==row.mediaDigest ||
            day(prior.date) && day(row.date) && prior.date!==row.date || prior.title!==row.title ||
            prior.brand && row.brand && prior.brand!==row.brand || prior.ip_name && row.ip_name && prior.ip_name!==row.ip_name)
          prior.conflict=true
        continue
      }
      if (old) row.url=old.url
      seen.set(key(url),row)
      stat.queued++
      q.push(row)
    }
    queues.push(q)
  }
  const candidates=[]
  while(queues.some(q=>q.length)) for(const q of queues) if(q.length) candidates.push(q.shift())
  // 掉出列表的普通文章只能用网址重读，标题、日期、正文都要来自本日详情。
  // 品牌认证、图文卡片或本轮已被拒的列表项不能绕过本轮列表核实。
  for (const [id,p] of rotation.waiting) {
    const s=wanted.find(x=>x.id===p.sourceId)
    if (!s || seen.has(id)) continue
    if (listed.has(id) || !allowed(p.url) || ['sina-media','scla','scla-news','digest'].includes(s.type) ||
        s.tier==='review' || sourceOf(p.url)==='新创华') {
      rotation.stats.awaitingList++
      continue
    }
    candidates.push({url:p.url,source:sourceOf(p.url),sourceId:s.id,fromQueue:true,existing:false})
  }
  if (gaps.enabled) for (const old of known.values()) {
    if (seen.has(key(old.url))) continue
    const row={url:old.url,title:old.title,date:old.pub_date,source:sourceOf(old.url),sourceId:'gap',
      region:old.region,existing:true}
    const reason=gapIssue(old,details.get(old.id),today) || usable(row,{type:'gap'},today,active(old,today))
    if (reason) {gaps.excluded[reason]=(gaps.excluded[reason]||0)+1;continue}
    candidates.push(row)
    gaps.fromSnapshot++
  }
  gaps.scheduled=candidates.filter(x=>x.existing).length
  const groups=Map.groupBy(candidates,row=>rotation.classify(row))
  const changed=groups.get('changed')??[]
  const waiting=groups.get('waiting')??[]
  const entry=r=>rotation.waiting.get(key(r.url))
  waiting.sort((a,b)=>Number(entry(a).retry)-Number(entry(b).retry) || entry(a).since.localeCompare(entry(b).since))
  const fresh=groups.get('new')??[]
  const count=limit??candidates.length
  const tasks=[...changed,...waiting,...schedule(fresh,previously,Math.max(0,count-changed.length-waiting.length),today)]
  for(const row of tasks.slice(count)) pending.push({url:row.url,title:row.title,reason:deferredReason,sourceId:row.sourceId})
  const selected=tasks.slice(0,count)
  rotation.stats.resumed=selected.filter(row=>entry(row) && !entry(row).retry).length
  rotation.stats.retried=selected.filter(row=>entry(row)?.retry).length
  // 先持久化待办链接。中断时重新核读，不留半份已核准的原稿。
  for (const row of tasks) rotation.enqueue(row)
  if (tasks.length) checkpoint?.(rotation.state())
  const cards=Map.groupBy(candidates.filter(x=>x.sourceId==='scla-news'),x=>x.image_url)
  async function readOne(row) {
    const {url,title,date,source,brand,ip_name,region,sourceId,conflict}=row
    const doc={url,title,date,source,brand,ip_name,region,sourceId,conflict,public:true}
    try {
      const delay=delayMs??config.fetch.delayMs
      if (delay) await sleep(delay)
      const html=await read(url)
      // 存量主表只提供入口。不把主表的标题、时间或描述当作本次读到的原文。
      const parsed=sourceId==='brand-posts'?parseMediaPost(html,row,accounts.get(row.accountId)):
        articleBody(html,sourceId==='gap' || row.fromQueue?{url}:row)
      if (parsed.notice) {
        parsed.notice=cards.get(parsed.notice.card)?.length===1 && !conflict
          ? await inspectPoster(parsed.notice) : undefined
      }
      if ((!parsed.body && !parsed.notice) || !parsed.title || !day(parsed.date)) throw Error('正文、标题或报道日期缺失')
      if (row.fromQueue && usable({...row,title:parsed.title,date:parsed.date},wanted.find(s=>s.id===sourceId),today))
        throw Error('续读原文未通过本日入口检查')
      if (parsed.date>today || day(row.date) && parsed.date!==row.date &&
          !/前|刚刚|昨天|今天/.test(row.dateRaw||'')) doc.dateConflict=true
      if (privateText(parsed.title) || privateText(parsed.body)) throw Error('敏感信息')
      Object.assign(doc,parsed)
      if (sourceId==='brand-posts') doc.mediaDigest=row.mediaDigest
      if (!row.existing && parsed.links?.length) {
        const proof=await readPublisher(doc,config.publishers,read)
        if (proof && !privateText(proof.quote)) doc.publisher=proof
      }
      if (!row.existing) doc.lead=leadPhoto(html,doc)
      if (keepPages) pages.set(url,html)
    } catch(e) {
      doc.unavailable=true
      doc.failure=Number.isInteger(e.status)?'HTTP '+e.status:
        sourceId==='brand-posts' && /^(?:原帖|列表与原帖)/.test(e.message)?'原帖身份、时间或内容未通过核对':
        ['正文、标题或报道日期缺失','主链接不符','敏感信息'].includes(e.message)?e.message:'读取失败'
    }
    const at=clock()
    if (!Number.isFinite(+new Date(at)) || shanghai(at)!==today) throw Error('核读时间无效或跨日，请重新采集')
    doc.checkedAt=new Date(at).toISOString()
    if (row.existing) {
      gaps.read++
      if (!doc.unavailable) gaps.complete++
    }
    items.push(doc)
  }
  const chunks=[]
  for (let offset=0;offset<selected.length;offset+=chunkSize) {
    const part=selected.slice(offset,offset+chunkSize)
    for (const row of part) await readOne(row)
    const docs=items.slice(offset)
    // 分组只保存读取进度和待办链接。最终新增、跨组冲突及图片仍由整批统一核对。
    const checked=clock()
    if (shanghai(checked)!==today) throw Error('分组核验跨日，请重新采集')
    const {queue}=assemble({batch,items:docs},before,null,checked,{native:true})
    const ready=new Set(queue.filter(x=>x.stage==='new' && !x.reason).map(x=>x.url))
    for (const [i,row] of part.entries()) rotation.record(row,docs[i],ready.has(row.url))
    chunks.push({read:docs.length,complete:docs.filter(d=>d.body && !d.unavailable).length,
      failed:docs.filter(d=>d.unavailable).length})
    if (offset+part.length<selected.length) checkpoint?.(rotation.state())
  }
  const repeated=selected.filter(x=>previously.has(key(x.url))).length
  const media=stats.find(x=>x.id==='brand-posts')
  if (media) {
    const posts=items.filter(x=>x.sourceId==='brand-posts')
    media.read=posts.length
    media.complete=posts.filter(x=>!x.unavailable).length
    media.deferred=tasks.slice(count).filter(r=>r.sourceId==='brand-posts').length
    media.unchanged=media.queued-media.read-media.deferred
  }
  return {raw:{batch,items},pages,progress:rotation.state(),coverage:{stats,pending,gaps,repeated,chunks,
    rotation:rotation.stats,received:items.length,
    complete:items.filter(x=>!x.unavailable && !!x.body).length,
    posters:items.filter(x=>x.notice).length}}
}

const fields=['brand','ip_name','region','category','brand_track','collab_type','also_urls','also_sources','distinct','official']
const pick=(x,keys)=>Object.fromEntries(keys.filter(k=>Object.hasOwn(x,k)).map(k=>[k,x[k]]))
function primary(doc,row,now) {
  // 自动确认只接受自采的版权代理方公告或经原文链接核实的品牌官网发布。
  if (doc.publisher) return publisherProof(doc,row,now,config.publishers)
  if (doc.notice) {
    if (doc.sourceId!=='scla-news' || !noticeValid(doc,row,now)) return
    const official={action:'已核官宣',name:'新创华',kind:'publisher-card',date:doc.date,
      url:doc.url,region:row.region,quote:doc.title,checkedAt:doc.checkedAt}
    if (!proposalIssue({...row,official},[doc],now)) return official
    return
  }
  const cat=doc.sourceId==='scla'?'18':doc.sourceId==='scla-news'?'16':null
  if (!cat || !allowed(doc.url) || !doc.url.startsWith('https://www.scla.com.cn/Cn/Index/pageView/catid/'+cat+'/') ||
      !row.brand || !row.ip_name || !doc.body || !day(doc.date) || !doc.checkedAt || onHold(doc) ||
      doc.date>shanghai(now) || !['cn','overseas'].includes(row.region) || row.brand===row.ip_name) return
  const quote=doc.body.split(/[。\n！？]/).map(s=>s.trim()).find(s=>s.length<=180 &&
    /联名|联动|携手|合作|×/.test(s) && /开售|发售|推出|上市|发布|开卖|上架/.test(s) &&
    !/拟(?:于|将|定|在|推出)|有望|可能|预计|计划|洽谈|待定|[尚暂]未|未(?:发售|上市|公开|开售|官宣|发布|确定|证实|上架|推出|宣布)|不(?:会|再|予)/.test(s) &&
    s.includes(row.brand) && s.includes(row.ip_name))
  if (!quote) return
  const official={action:'已核官宣',name:'新创华',date:doc.date,url:doc.url,region:row.region,quote,checkedAt:doc.checkedAt}
  if (!proposalIssue({...row,official},[doc],now)) return official
}

const flags=['pending','conflict','withdrawn','truncated','unavailable','ended','snippet','dateConflict','dateWithdrawn',
  'hasGuide','omit','state']
const identity=['source','sourceId','brand','ip_name','region','public','checkedAt',...flags]
const versionOf=(batch,d)=>hash([batch,revision(d),...identity.map(k=>d[k]),...(d.notice?[d.notice]:[]),...(d.publisher?[d.publisher]:[]),...(d.lead?[d.lead]:[]),
  ...(d.accountId?[d.accountId,d.accountName,d.cert,d.mediaDigest]:[])])
function unsafeReview(value) {
  if (typeof value==='string') return value.startsWith('https://')?!safeLink(value):privateText(value)
  return value && typeof value==='object' && Object.values(value).some(unsafeReview)
}

// 每一个主稿都计入队列。审核者只提供可回溯证据，不能用白名单挑选送审对象、分级或指定指纹。
export function assemble(raw,before,checks,now=Date.now(),{native=false}={}) {
  if (!Array.isArray(raw?.items) || !native && raw.items.length>100 || !raw.batch ||
      checks && (checks.batch!==raw.batch || !Array.isArray(checks.items))) throw Error('批次、原稿或核验文件格式有误')
  const known=new Map(before.items.map(x=>[key(x.url),x]))
  const reviews=new Map((checks?.items||[]).map(x=>[x.url,x]))
  if (reviews.size!==(checks?.items?.length||0)) throw Error('核验链接重复')
  const items=[],proposed=[],queue=[]
  const docs=Map.groupBy(raw.items,x=>key(x?.url))
  for(const [id,group] of docs) {
    if (!group.every(x=>safeLink(x?.url))) { queue.push({reason:'链接不公开或含参数'});continue }
    const d=group[0],old=known.get(id),url=old?.url||d.url,c=reviews.get(url)
    const version=versionOf(raw.batch,d)
    const conflict=group.some(x=>versionOf(raw.batch,x)!==version)
    if (c && (c.version!==version || conflict)) throw Error('审核与本次原稿版本不符')
    reviews.delete(url)
    const stage=old?'gap':'new'
    if (group.some(x=>[x.title,x.body,x.source,x.brand,x.ip_name,x.region,x.date,x.checkedAt,x.sourceId]
      .some(s=>s!=null && privateText(s)) || x.title?.length>300 || x.public!==true && !x.unavailable)) {
      // 仅保留公开网址占位，以便逐条对账。正文、标题和其他自由文本都不得进入下游。
      items.push({url,public:false,unavailable:true,conflict:true})
      if (!old) proposed.push({url,conflict:true})
      queue.push({url,stage,reason:'非公开、过长或敏感原稿'})
      continue
    }
    if (c && (unsafeReview(c) || [c.brand,c.ip_name,c.region].some(x=>x!=null && typeof x!=='string') ||
      c.official && !safeLink(c.official.url) || c.also_urls && (!Array.isArray(c.also_urls)||!c.also_urls.every(safeLink))))
      throw Error('审核含私有链接、敏感信息或非法字段')
    const market=marketOf({title:d.title||'',body:d.body||''})
    const held=conflict || !!d.conflict || !!d.omit || d.state==='withheld' || !!c && onHold(c) || !!market.marketNote ||
      market.market!=='unknown' && !!(c?.region || old?.region) && (c?.region || old?.region)!==market.market
    const x={...pick(d,['title','date','public','checkedAt','unavailable','truncated','pending',
      'withdrawn','ended','dateConflict','dateWithdrawn','hasGuide']),url,conflict:held}
    if (d.public===true && !d.unavailable) x.body=d.body
    if (native && !old && !c && d.sourceId==='scla-news' && d.notice) x.notice=d.notice
    if (d.snippet) x.snippet=true
    items.push(x)
    // 列表与详情认证仅在原生采集批次有效。渠道、资讯号和外部输入不能自签。
    const post=postUrl(url)
    const account=post && native && !old && !held && !c && accounts.get(d.accountId)
    const proof=post && !c && !old ? brandProof(d,account,now) : undefined
    const pair=post?{ok:false}:reliablePair(d.title||'')
    // 《作品名》联动品牌。只调整自采且没有人工确认的角色，不猜两个未知实体的方向。
    if (native && !c && !old && !d.brand && !d.ip_name && pair.ok && pair.brand &&
        d.title.includes('《'+pair.brand+'》') && isBrandName(pair.ip_name) && !isBrandName(pair.brand))
      [pair.brand,pair.ip_name]=[pair.ip_name,pair.brand]
    const signed=!post && !old && !held && d.public && !onHold(d) && !d.truncated && !d.snippet &&
      !(pair.ok && pair.brand && pair.ip_name) && d.title && d.body && d.body.length<=5200
      ? byline(d.title,d.body.split(/[。！？；\n]+/).map(x=>x.trim()).filter(Boolean))?.[1] : undefined
    const inferred=post?proof:{
      brand:d.brand || signed?.[0] || (pair.ok?pair.brand:''),
      ip_name:d.ip_name || signed?.[1] || (pair.ok?pair.ip_name:'')
    }
    const brand=canonicalBrand(c?.brand??inferred?.brand??'')
    const ip_name=canonicalIp(c?.ip_name??inferred?.ip_name??'')
    const region=c?.region || proof?.region || (market.market==='unknown' && !post?d.region||detectRegion(d.title||''):market.market)
    const row={...pick(c||{},fields),url,brand,ip_name,title:d.title,pub_date:d.date,region,
      source:d.source||sourceOf(url)||'公开报道',phase:inferPhase(d.title||''),
      category:c?.category||categorize(d.source||'',d.title||'',brand,ip_name),
      brand_track:c?.brand_track??brandTrack(brand,d.title||''),conflict:held}
    if (c?.official?.url && /(^|\.)sina\.cn\.?$/i.test(new URL(c.official.url).hostname))
      throw Error('新浪帖子须由程序核对账号和详情，不能作为手填一手依据')
    if (!old) {
      if (native && !c && !row.official) {
        row.official=post?proof?.official:primary(d,row,now)
        if (row.official?.pressImage) x.pressImage=row.official.pressImage
        // 来源标记只由当前采集器授予，不采信导入原稿、手工核验或网页自带的标记。
        if (!row.official && !d.publisher && !d.notice && reporters.has(sourceOf(url)) &&
            config.sources.some(s=>s.id===d.sourceId && s.tier!=='review' && s.type!=='digest') &&
            reportedRelease(row,[{...x,nativeReport:true}],now)) {
          x.nativeReport=true
          if (d.lead && safeLink(d.lead)) x.lead=d.lead
        }
      }
      proposed.push(row)
    }
    const failure=d.unavailable && (/^HTTP \d{3}$/.test(d.failure) ||
      d.failure==='原帖身份、时间或内容未通过核对'?d.failure:'未取得完整正文')
    queue.push({url,version,title:d.title,date:d.date,stage,brand:old?.brand||brand,
      ip_name:old?.ip_name||ip_name,region:old?.region||region,links:Array.isArray(d.links)?d.links.filter(safeLink):undefined,
      reason:failure||(held||onHold(d)?'冲突、待核或撤回':d.truncated||d.snippet?'非完整正文':
        proof?.reason || (!old && !x.nativeReport?proposalIssue(row,[x],now):undefined))})
  }
  if (reviews.size) throw Error('核验含本次未读的主链接')
  return {pool:{batch:raw.batch,items,proposed},queue}
}
