// 从公开信源生成不可替换的原稿集合。列表线索、完整正文与审核决定分开保存。
import {photoLayout} from './select-photo.mjs'
import { BODY_LIMIT } from './collection-schema.mjs'
import {readFileSync} from 'node:fs'
import {setTimeout as sleep} from 'node:timers/promises'
import {load} from 'cheerio'
import {collectSource, parseYystvArticle, isNewsStory, isNoise, isRumor, isCollab} from '../src/collect.js'
import {parseDigestParagraphs} from '../src/digest.js'
import {publicData} from '../guide/cloud.js'
import {brandTrack, categorize} from '../src/categorize.js'
import {reliablePair} from '../src/split.js'
import {canonicalBrand,canonicalIp,isBrandName} from '../src/dicts.js'
import {inferPhase} from '../src/period.js'
import {publicHtml,publicImage} from '../src/imgcheck.js'
import {candidates as galleryCandidates} from '../src/gallery.js'
import {article as social} from './social.mjs'
import {article as prtimes} from './prtimes.mjs'
import {allowed,sourceOf,sensitive,sameArticlePage} from './intake.mjs'
import {cleanBody} from '../src/article-text.js'
import {marketOf,markets} from './market.mjs'
import {day,hash,index,revision,shanghai,titleDiff} from './store.mjs'
import {publicLink} from './review.mjs'
import {byline} from './literal.mjs'
import {noticePage,noticeValid} from './posters.mjs'
import {readPublisher,publisherProof} from './publishers.mjs'
import {WEIBO,WEIBO_ACCOUNT,directProof,parseWeibo,platformIds,platformLinks,readPlatformPosts,platformProof} from './platform-posts.mjs'
import {weiboPostDay} from './platform-posts.mjs'
import {withinWindow} from '../src/discovery-window.js'
import {postMid} from '../src/sina-media.js'
import {platformFor,accountPost} from '../src/account-platforms.js'
import {brandProof} from './brand-proof.mjs'
import {corroborate,licensedParty,proposalIssue,onHold,physical,releaseContent,reportSourceGrade,reportedRelease,sceneIssue,requiresBody} from './admission.mjs'
import {rotationQueue,chunkSize,deferredReason} from './rotation.mjs'
import {priorityOf,rotateAccounts} from './scheduling.mjs'
import {bodyInput,bodyScenes,citedLines,singleScene,verifiedBody,sentences} from './recognition-protocol.mjs'

const config=JSON.parse(readFileSync(new URL('../sources.json',import.meta.url)))
// 定向扫描信源已下线，补搜配置保留在 supplement：它不进入每日轮扫，但补搜取得的原稿仍按搜索来源核验。
const catalog=[...config.sources,...(config.supplement?[config.supplement]:[])]
const accountSources=new Map(config.sources.filter(s=>s.accounts && platformFor(s)).map(s=>[s.id,s]))
const accountFor=(sourceId,id)=>{
  // 指定账号直接发现的微博原帖（weibo-account）：发布者身份按已核配置账号数字 ID 解析。
  const source=accountSources.get(sourceId) ?? (sourceId===WEIBO_ACCOUNT ?
    [...accountSources.values()].find(s=>s.accounts.some(a=>a.id===id)) : undefined)
  const account=source?.accounts.find(a=>a.id===id)
  return account && {...account,platform:source.type,sourceId}
}
export const postUrl=accountPost
const containers={
  'www.scla.com.cn':'.l_bianjqbox',
  'nowre.com':'.info-common-cont','www.bjnews.com.cn':'.article-text .content-name',
  'www.163.com':'.post_body','m.163.com':'.article-body','m.dongman.la':'article .content-body',
  'esportstw.com':'.entry-content','post.smzdm.com':'.article-contents',
  'diy.zol.com.cn':'#article-content, .article-content', 'news.qq.com':'.content-article'
}
export const articleKey=url=>allowed(url) && url.startsWith('https://nowre.com/') ? url.replace(/\/$/,'') : url
// 派生原页的线索行要带上编号、账号与正文版本，日报和证据文件才能追溯到是哪一条主帖。
const traced=['postId','accountId','accountBiz','msgId','bodyDigest']
export function linkedTitle({sourceId,url,via,title,titleOrigin,date,reason,target,alias,account,...rest}) {
  return {sourceId,url,via,title,titleOrigin,date,reason,...(target?{target}:{}),...(alias?{alias}:{}),
    ...(account?{account}:{}),...Object.fromEntries(traced.filter(k=>rest[k]!=null).map(k=>[k,rest[k]]))}
}
const key=articleKey
const badPath=/[\\\s\x00-\x1f\x7f]|%(?:2e|2f|3f|23|25|5c)|(?:^|\/)\.{1,2}(?:\/|$)/i
const safeLink=url=>publicLink(url) && !badPath.test(url) && publicImage(url.split('#')[0])
export const privateText=s=>typeof s!=='string' || !s.isWellFormed() || s.includes('\0') ||
  sensitive.test(s.normalize('NFKC')) || [...s.matchAll(/https?:\/\/[^\s，。！？）】]+/ig)].some(([url])=>
    !publicImage(url.replace(/^http:/,'https:')))
const sourceDate=s=>{
  const m=s?.match(/(\d{4})[-年/.](\d{1,2})[-月/.](\d{1,2})(?!\d)/)
  return m && m[1]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0')
}
// 栏目头、板块入口和站点名都不是文章标题。整段等值匹配，避免误伤含这些字的真标题。
const navLabel=/^(?:直播|热点|热文|最新|热议|推荐|热门|专题|专栏|频道|更多|首页|正文|全文|视频|图片|图集|评论|讨论|相关(?:文章|推荐|阅读)|下载|关注|来源|作者|责编|校对|记者|编辑|广告|分享|导读|下一篇|上一篇|原标题|转载)$/

// 只取紧贴官宣导语的首图。其他位置的照片、页面分享图和轮播均须另审。
export function leadPhoto(html,doc,quote) {
  const type=doc.url.startsWith('https://socialbeta.com/campaign/')?'socialbeta':
    /^https:\/\/(?:www|shouyou|ol)\.gamersky\.com\//.test(doc.url)?'gamersky':null
  if (!type || !doc.body || !html) return
  const compact=text=>text.replace(/\s/g,'')
  const opening=compact(doc.body.split(/[。！？；\n]/,1)[0])
  const declaration=/官宣|宣布|官方(?:正式)?(?:公布|发布|确认)/
  const $=load(html)
  const selector=type==='socialbeta'?'.cont_cam .content':'.Mid2L_con'
  const root=$(selector).first()
  const photo=root.find('img').first()
  if (!photo.length || photo.closest('aside,footer,nav,.ad,.ads,.advert,.related,.share,.recommend').length ||
      /广告|扫码|二维码|往期|资料图|示意图|海报征集|上一波|上期|无关|原型图|赞助/.test(
        [photo.attr('alt'),photo.attr('title'),photo.parent().attr('title')].join(' '))) return
  const text=load(root.html().split(/<img\b/i)[0]).text()
  const intro=(type==='socialbeta'?text.replace(/\[SocialBeta\]/g,''):text).trim()
  const prefix=compact(intro)
  const scene=singleScene(doc.recognition)
  if (scene) {
    // 只要求本场参与方和宣布依据位于图前，商品、日期和渠道允许在图后说明。
    const lines=sentences(doc.body),caption=[photo.attr('alt'),photo.attr('title'),photo.closest('figure').find('figcaption').text()].join(' ')
    if (!verifiedBody(doc.recognition) || scene.conflicts?.length || !scene.issuer && !/联名|联动|携手|×/.test(intro) ||
        [...scene.participants,scene.issuer].filter(Boolean).some(p=>!p.refs.some(n=>lines[n-1]?.includes(p.name) &&
          prefix.startsWith(compact(lines.slice(0,n).join(''))))) ||
        /往期|资料图|广告|示意图|上一波|扫码|赞助/.test(caption) ||
        (/代言人|品牌大使|品牌挚友/.test(intro) || scene.contextParties?.some(p=>['spokesperson','creator'].includes(p.role))) &&
          !scene.participants.every(p=>caption.includes(p.name)) ||
        /×|联名|联动/.test(caption) && !scene.participants.every(p=>caption.includes(p.name))) return
  } else if (quote && (!declaration.test(intro) || !intro.includes(quote))) return
  if (!opening || !prefix.startsWith(opening) || intro.length>240 || !compact(doc.body).startsWith(prefix) ||
      /广告|扫码|往期|资料图|示意图|另一款|与此同时|此外|此前|去年|回顾|上一波|赞助/.test(intro)) return
  // 对首图单独应用正文容器、来源 CDN、尺寸和占位图检查，不能在首图失败时顺延。
  root.empty().append(photo)
  return galleryCandidates($.html(),type,doc.url)[0]?.[0]
}

export function articleBody(html,item) {
  const parsed=parseArticle(html,item)
  const body=cleanBody(parsed.body)
  return body===parsed.body?parsed:{...parsed,body,redacted:true}
}

function parseArticle(html,item) {
  const {hostname}=new URL(item.url)
  const $=load(html)
  const refs=[$('link[rel=canonical]').attr('href'),$('meta[property="og:url"]').attr('content')].filter(Boolean)
  if (refs.some(canon=>!sameArticlePage(canon,item.url))) throw Error('主链接不符')
  // 移动页与桌面页互为镜像时保留规范网址，原始网址仍是主链接，两者都可追溯。
  const canonical=refs.find(canon=>URL.canParse(canon,item.url) &&
    new URL(canon,item.url).href.replace(/\/$/,'')!==item.url.replace(/\/$/,''))
  if (hostname==='www.yystv.cn') {
    const doc=parseYystvArticle(html,item.url)
    return {...doc,title:doc.title||item.title,posts:platformLinks($('.news-wrapper').length?$('.news-wrapper'):$('body'),doc.body)}
  }
  if (hostname==='prtimes.com') {
    const {title,body,date}=prtimes(html)
    return {title,body,date,posts:platformLinks($('article').length?$('article'):$('body'),body)}
  }
  const noise='script,style,noscript,iframe,nav,footer,aside,.related,.ads,.advert,.share,.recommend,.pagecss,.page_css,.info-common-source,.info-common-credits,.comment'
  if (hostname==='socialbeta.com' && $('.cont_cam').length) {
    $('.cont_cam .content').find(noise).remove()
    const doc=social($.html())
    return {body:doc.body,title:doc.title||item.title,date:doc.date||item.date,links:doc.links.filter(safeLink),
      posts:platformLinks($('.cont_cam').add($('.info_cam')),doc.body)}
  }
  const selector=item.sourceId==='qq-weekly'?'.rich_media_content':
    hostname.endsWith('.gamersky.com')?'.Mid2L_con':containers[hostname]||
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
  // 页面里除文章标题外还有栏目头（直播、热点、推荐）和站点名。按与页面标题是否对得上挑选，
  // 而不是取选择器命中的第一条；对不上的候选一律不作文章标题。
  const page=($('meta[property="og:title"]').attr('content')?.trim()||$('title').text().trim())
    .replace(/\s+/g,' ').trim()
  const heading=(item.sourceId==='qq-weekly'?[]:$('.Mid2L_tit h1, #main-left h1, article h1, .post_title, .article-title, h1')
    .toArray().map(el=>$(el).text().replace(/\s+/g,' ').trim())).filter(t=>t && !navLabel.test(t))
  const title=item.sourceId==='qq-weekly'?item.title:
    heading.find(t=>titleDiff(t,page)!=='unrelated')||page||heading[0]||item.title
  const notice=hostname==='www.scla.com.cn' && !body && noticePage($,html,item,date)
  return {body,title,date:date||(hostname==='www.scla.com.cn'?null:item.date),links,
    posts:platformLinks(root,body),
    ...(canonical?{canonical}:{}),...(notice?{notice}:{})}
}

function usable(row,source,today,active=false) {
  const t=row.title||''
  if (!safeLink(row.url) || privateText(t) || t.length>300 || [row.brand,row.ip_name,row.source].some(s=>s!=null && privateText(s)))
    return '非公开或敏感内容'
  if (!row.url || !t) return '标题噪声或未确定'
  // 仅允许从配置中的账号列表取得的帖子进入专用解析器。通用搜索和付费选稿不扩域。
  if (platformFor(source)) {
    if (!platformFor(source).isPost(row.url) || accountFor(source.id,row.accountId)?.name!==row.source)
      return '品牌账号或帖子路径不符'
    // 品牌账号列表行只是截断摘要：歌词、宣传语、问句、传闻措辞都不能在列表层判死，
    // 统一交由免费微博原帖核读与正文识别、准入逐层把关。
    return
  }
  if (isRumor(t) || isNoise(t.replace(/[?？]$/,'')) || isNewsStory(t) ||
      /[吗呢][?？]$/.test(t) || /联名信|联名协议|联名请愿/.test(t)) return '标题噪声或未确定'
  if (!source) return '来源已下线或未启用'
  if (source.tier==='review' || source.type==='digest') return '周刊线索，须追溯独立原文'
  if (!allowed(row.url)) return '来源未适配，待核公开原文'
  if (day(row.date) && row.date>today) return '报道日晚于今天'
  if (!active && day(row.date) && Date.parse(today)-Date.parse(row.date)>config.publishedAfterDays*86400000)
    return '旧报道，须另核是否仍有活动'
  if (!/^(?:socialbeta|scla|nowre|gap)/.test(source.type) && !isCollab(t) && !/联手|合作|攜手|聯名|聯動/.test(t))
    return '非合作线索'
}


const active=(r,today)=>!/(?:模糊|推定|推断|发文日|在售措辞)/.test(r.date_source||'') &&
  [r.start_date,r.end_date].some(d=>day(d) && d>=today)

function gapIssue(row,detail,today,participants) {
  if (row.omit || onHold(row) || detail && (detail.state!=='published' || !detail.import_batch))
    return '撤回、暂停或人工维护'
  // 已导入普通攻略仍可能缺独立日历。保留历史审核过的空节点和版本绑定内容。
  if (row.hasGuide || row.guide?.length || detail?.guide?.length) {
    if (!detail?.guide?.length || detail.checked_at || detail.events?.length || detail.guide.some(g=>g?.linked))
      return '已有攻略或已有审核'
  }
  const missingPair=(!row.brand || !row.ip_name) && (row.image_url || !(participants.get(row.id)?.length>=2))
  if (missingPair || row.collab_type==='licensing') return '授权动态或缺少合作双方'
  if (!day(row.pub_date) || row.pub_date>today || row.end_date && row.end_date<today)
    return '发文日异常或已结束'
  const max=row.phase==='upcoming' && !row.start_date && !row.end_date ? 30 : config.publishedAfterDays
  if (Date.parse(today)-Date.parse(row.pub_date)>max*86400000 && !active(row,today)) return '超出报道窗口'
}

// B2 统一排序在主流程内完成（见 discover 中 rankOf/unified/gapTasks）：变更与临近活动提级，
// 新稿按发文日、续读按等待时长统一排档，存量补缺保留预留名额。品牌动态同档内按
// mediaPriority（实物官宣优先）与 mediaTime 降序轮转。

// 微博指定账号主动发现（P0-1.1）：编号来自新浪账号列表，正文、发布者与发布时间以微博主帖为准。
// 新浪详情页保留为补充证据来源。两个入口的成功分别统计，发现路径全部保留在 discoveredVia。
function weiboDocFrom(row,post) {
  return {url:post.url,sourceId:WEIBO_ACCOUNT,title:post.title,body:post.body,date:post.date,
    source:post.account+'·微博原帖',public:true,account:post.account,accountId:post.accountId,
    accountName:post.account,postId:post.postId,certified:post.certified,bodyDigest:post.bodyDigest,
    entrySourceId:row.sourceId,
    discoveredVia:row.discoveredVia??[{sourceId:row.sourceId,accountId:row.accountId,account:row.source,
      ...(row.mediaTime?{mediaTime:row.mediaTime}:{})}],
    ...(row.mediaPriority!==undefined?{mediaPriority:row.mediaPriority}:{})}
}

// 免费扫描与前置识别补读共用同一套单篇解析、来源和时间校验。
export function articleReader({today,read=publicHtml,clock=Date.now,delayMs,pages,cards=new Map(),wanted=config.sources,
  inspectPoster,origins=new Map()}) {
  return async row=>{
    const {url,title,date,source,brand,ip_name,region,sourceId,conflict}=row
    const doc={url,title,date,source,brand,ip_name,region,sourceId,conflict,public:true}
    try {
      const delay=delayMs??config.fetch.delayMs
      const platform=platformFor(accountSources.get(sourceId))
      let html,verified,weiboFailure
      let parsed
      if (platform) {
        // 先用列表编号核读微博原帖（免费）：核对请求编号=实际主帖编号=发布者=时间=正文，
        // 发布者取自主帖记录。失败才回退新浪详情页；转发结构与访客墙不冒充原帖正文。
        const mid=postMid(url)
        if (mid) {
          const weiboUrl='https://weibo.com/2/detail/'+mid
          try {
            if (delay) await sleep(delay)
            verified=parseWeibo(await read(weiboUrl),weiboUrl)
          } catch(e) {
            weiboFailure=Number.isInteger(e.status)?'HTTP '+e.status:String(e?.message||e)
          }
        }
        // 微博核读失败原因随文档留痕：即使回退新浪也失败或属于转发，归因仍能落在具体入口。
        if (!verified && weiboFailure!==undefined) doc.weiboFailure=weiboFailure
        if (verified) {
          if (!accountFor(sourceId,verified.accountId)) throw Error('微博原帖发布者不在指定账号中')
          parsed=weiboDocFrom(row,verified)
          if (privateText(parsed.title) || privateText(parsed.body)) throw Error('敏感信息')
        } else if (weiboFailure && /转发|嵌套卡片|主帖记录不唯一/.test(weiboFailure)) {
          // 转发、嵌套卡片是原帖形态问题：新浪详情页同样只有转发内容，
          // 不回退、不把转发或引用冒充原帖正文，留待核原因并按轮转恢复。
          throw Error('微博原帖'+weiboFailure)
        }
      }
      if (!parsed) {
        if (delay && weiboFailure===undefined) await sleep(delay)
        html=await read(url)
        // 存量主表只提供入口。不把主表的标题、时间或描述当作本次读到的原文。
        const search=wanted.some(s=>s.id===sourceId && s.type==='search') ||
          catalog.some(s=>s.id===sourceId && s.type==='search')
        parsed=platform?platform.parsePost(html,row,accountFor(sourceId,row.accountId)):
          articleBody(html,sourceId==='gap' || row.fromQueue || search?{url}:row)
        if (search) {
          doc.originalMetadata=!!parsed.title && day(parsed.date)
          parsed.title||=title
          parsed.date||=date
        }
        if (platform) {
          const body=cleanBody(parsed.body)
          if (body!==parsed.body) Object.assign(parsed,{body,redacted:true})
          if (weiboFailure!==undefined) doc.sinaFallback=true
        }
      }
      if (parsed.notice && inspectPoster) {
        parsed.notice=cards.get(parsed.notice.card)?.length===1 && !conflict
          ? await inspectPoster(parsed.notice) : undefined
      }
      if ((!parsed.body && !parsed.notice) || !parsed.title || !day(parsed.date)) throw Error('正文、标题或报道日期缺失')
      if (row.fromQueue && usable({...row,title:parsed.title,date:parsed.date},wanted.find(s=>s.id===sourceId),today))
        throw Error('续读原文未通过本日入口检查')
      // 微博原帖的发布时间已与编号自洽（parseWeibo 核验），权威日期以主帖为准；
      // 列表显示时间缺失或冲突时同样先免费核实，不用采集日期代替，也不互相判冲突。
      if (!(platform && verified) && (parsed.date>today || day(row.date) && parsed.date!==row.date &&
          !/前|刚刚|昨天|今天/.test(row.dateRaw||''))) doc.dateConflict=true
      // 微博主帖核验失败回退新浪详情时，请求编号（数字 MID）仍编码真实发布时刻：
      // 用它核对列表/新浪日期并守统一发现窗口，避免旧帖借回退日期绕过窗口或错配日期进入识别。
      if (platform && !verified) {
        const mid=postMid(url)
        const midDay=/^\d+$/.test(mid??'') ? weiboPostDay(mid) : undefined
        if (midDay) {
          if (parsed.date!==midDay || day(row.date) && row.date!==midDay) doc.dateConflict=true
          const days=accountSources.get(sourceId)?.freshnessDays ?? 7
          if (!withinWindow(midDay,today,days)) doc.dateConflict=true
        }
      }
      if (privateText(parsed.title) || privateText(parsed.body)) throw Error('敏感信息')
      Object.assign(doc,parsed)
      // 列表正文摘要只属于新浪详情这条补充路径；微博原帖的正文版本由 bodyDigest 承载。
      if (platform && !verified) doc.mediaDigest=row.mediaDigest
      if (parsed.links?.length) {
        doc.linked=[]
        const proof=await readPublisher(doc,config.publishers,read,page=>{
          const {url,sourceId,via}=page
          if (page.titleOrigin==='官网正文首行') page.title=cleanBody(page.title)
          if (!page.public || !page.title || privateText(page.title) || page.title.length>300)
            return doc.linked.push({url,sourceId,via,reason:page.failure||'官网路径、标题或日期未核实'})
          page.body=cleanBody(page.body)
          if (!page.body || privateText(page.body)) {
            page.failure=page.body?'敏感信息':'官网缺完整正文'
            page.unavailable=true
            delete page.body
          }
          doc.linked.push(page)
        })
        if (!doc.linked.length) delete doc.linked
        if (!row.existing && proof && !privateText(proof.quote)) doc.publisher=proof
      }
      // 报道引用的公开微信图文与微博主帖独立取证：读不到、只有图片或账号核实时，
      // 只留失败原因，主稿继续走原有路径，不把平台名称当作官宣依据。
      // 平台账号行（含新浪回退补充路径）只核这一条主帖，不再顺藤跟读正文里的其他微博链接：
      // 跟读会绕过 maxPostReads 核读上限、多读其他 MID（P0 账号采集范围之外）；公众号图文仍可跟读。
      const posts=platform && !verified ? platformLinks(null,doc.body).filter(p=>p.sourceId!==WEIBO) : parsed.posts??[]
      if (posts.length) {
        doc.linked??=[]
        await readPlatformPosts(doc,posts,read,page=>{
          const {url,sourceId,via,alias,target}=page
          const note={sourceId,via,...(target?{target}:{}),...(url?{url}:{}),...(alias?{alias}:{})}
          if (target) return doc.linked.push({...note,reason:page.reason})
          if (!page.public||!page.title||page.title.length>300||privateText(page.title))
            return doc.linked.push({...note,reason:page.failure||'原帖账号、编号或标题未核实'})
          page.body=cleanBody(page.body)
          if (!page.body||privateText(page.body))
            return doc.linked.push({...note,reason:page.body?'原帖含敏感信息':'原帖缺完整正文'})
          doc.linked.push(page)
        },origins)
        if (!doc.linked.length) delete doc.linked
      }
      doc.lead=leadPhoto(html,doc)
      const layout=photoLayout(html,doc.url)
      if (layout) doc.photoDigest=layout.digest
      if (html) pages?.set(url,html)
    } catch(e) {
      doc.unavailable=true
      doc.failure=Number.isInteger(e.status)?'HTTP '+e.status:
        /^微博原帖/.test(e.message)?e.message:
        accountSources.has(sourceId) && /^(?:原帖|列表与原帖)/.test(e.message)?'原帖身份、时间或内容未通过核对':
        ['正文、标题或报道日期缺失','主链接不符','敏感信息'].includes(e.message)?e.message:'读取失败'
    }
    const at=clock()
    if (!Number.isFinite(+new Date(at)) || shanghai(at)!==today) throw Error('核读时间无效或跨日，请重新采集')
    doc.checkedAt=new Date(at).toISOString()
    for (const page of doc.linked??[]) page.checkedAt=doc.checkedAt
    return doc
  }
}

// 采集器、解析器和主链接共用 sources.json。各源单独计数，失败不自动改判为零条成功。
export async function discover({batch,before,now=Date.now(),read=publicHtml,sourceIds,limit,recent=[],prior={},
  includeGaps=false,checkpoint,keepPages=true,delayMs,clock=Date.now,sources=config.sources,inspectPoster}) {
  const today=shanghai(now)
  if (limit!==undefined && (!Number.isSafeInteger(limit) || limit<1)) throw Error('正文读取限额须为正整数')
  if (sourceIds!==undefined && (!Array.isArray(sourceIds) || new Set(sourceIds).size!==sourceIds.length))
    throw Error('信源列表无效')
  if (!Array.isArray(recent) || !recent.every(x=>typeof x==='string')) throw Error('已读链接列表无效')
  const previously=new Set(recent.map(key))
  const wanted=sourceIds ? sources.filter(s=>sourceIds.includes(s.id)) : sources
  if (!wanted.length || sourceIds?.some(id=>!wanted.some(s=>s.id===id))) throw Error('未知信源')
  if (before.detailsAvailable!==true || !Array.isArray(before.details)) throw Error('缺少撤回状态及扩展快照')
  const participants=Map.groupBy(before.relations?.collab_participants??[],p=>p.collab_id)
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
  const listed=new Set(),titles=[],issues=new Map()
  for (const s of wanted) {
    const stat={id:s.id,raw:0,listed:0,queued:0,duplicate:0,blocked:0,
      ...(s.freshnessDays?{freshnessDays:s.freshnessDays}:{})}
    stats.push(stat)
    let list
    try {
      // 在来源解析器的旧筛选之前留存最小清单。敏感文本和不安全链接只留原因。
      const onTitle=({url:href,title,date,region,reason,...meta})=>{
        stat.listed++
        const base=s.url||s.urlTemplate
        const url=href && !badPath.test(href) && URL.canParse(href,base) ?
          new URL(href,base).href.replace(/^http:\/\//,'https://') : ''
        const sourceId=s.id
        if (reason) return titles.push({sourceId,accountId:meta.accountId,...(safeLink(url)?{url}:{}),reason})
        const account=platformFor(s)?.isPost(url) && accountFor(sourceId,meta.accountId)
        if (!safeLink(url)) return titles.push({sourceId,reason:'非公开或不安全路径'})
        if (!title?.trim() || privateText(title) || title.length>300)
          return titles.push({sourceId,url,reason:'无标题、过长或敏感'})
        if (!allowed(url) && !account) return titles.push({sourceId,reason:'未适配单篇路径',target:hash([url,title])})
        const id=key(url),old=known.get(id),waiting=rotation.waiting.get(id)
        titles.push({sourceId,url,title,date:day(date)?date:null,region:old?.region??region,
          ...(account?{...meta,source:account.name,role:account.role}:{}),
          ...(['digest','qq-weekly'].includes(s.type)?{source:s.name}:{}),
          ...(s.type==='scla-news' && safeLink(meta.image_url)?{image_url:meta.image_url}:{}),
          since:waiting?.since,retry:waiting?.retry,existing:history.known(url),
          ...(old && active(old,today)?{start_date:old.start_date,end_date:old.end_date}:{})})
      }
      const onIssue=(url,html)=>{
        const row=titles.find(t=>t.sourceId===s.id && t.url===url && t.title)
        if (!row || !allowed(url)) return []
        const doc={url,source:s.name,sourceId:s.id,title:row.title,date:row.date,public:true,
          checkedAt:new Date(clock()).toISOString()}
        try {
          const parsed=articleBody(html,row)
          if (privateText(parsed.body) || privateText(parsed.title)) throw Error('敏感信息')
          if (!parsed.body) throw Error('周刊缺完整正文')
          Object.assign(doc,parsed)
          // 线索与识别共用核过主链接、清洗过的正文，不能从原始 HTML 再取回已删除的内容。
          if (s.type==='digest') {
            const paragraphs=parsed.body.split('\n').map(p=>p.trim()).filter(Boolean)
            const leads=parseDigestParagraphs(paragraphs,{sectionRe:new RegExp(s.sectionPattern||'联名')})
              .filter(x=>![x.pair,x.desc,x.quote].some(privateText))
              .map(x=>({n:x.n,pair:x.pair,brand:x.brand,partner:x.partner,desc:x.desc,
                quote:x.quote,url:`${url}#d${x.n}`}))
            if (leads.length) doc.digestLeads=leads
          }
        } catch(e) {
          doc.unavailable=true
          doc.failure=['主链接不符','敏感信息','周刊缺完整正文'].includes(e.message)?e.message:'周刊解析失败'
        }
        issues.set(url,doc)
        return doc.digestLeads??[]
      }
      list=await collectSource(s,new Date(now),stat,{read,delayMs,onTitle,onIssue})
      stat.raw=list.length
      if (!list.length && !stat.listed) stat.empty=true
    } catch(e) { stat.error=Number.isInteger(e.status)?'HTTP '+e.status:'列表不可用';continue }
    const q=[]
    for (const info of list) {
      const link=s.url||s.urlTemplate||s.issues?.[0]
      if (!info.url || badPath.test(info.url) || !URL.canParse(info.url,link)) {stat.blocked++;continue}
      const url=new URL(info.url,link).href.replace(/^http:\/\//,'https://')
      listed.add(key(url))
      const old=known.get(key(url))
      // 已核原帖入库时以微博主帖网址为准：列表编号已经入库的帖子不再重复核读。
      const weiboKnown=platformFor(s) && postMid(url) &&
        known.get('https://weibo.com/2/detail/'+postMid(url))
      if ((old || weiboKnown) && (!includeGaps || platformFor(s))) {stat.duplicate++;continue}
      // 存量补缺只读主链接。已合并的报道不占新稿名额，也不能代替主文。
      if (!old && history.known(url)) {stat.duplicate++;continue}
      const row={...info,url,sourceId:s.id,existing:!!old}
      const reason=usable(row,s,today,old && active(old,today)) || (old && gapIssue(old,details.get(old.id),today,participants))
      if (reason) {
        stat.blocked++
        if (safeLink(url) && !/敏感|标题噪声|非合作|撤回|人工维护|已有攻略/.test(reason))
          pending.push({url,title:info.title,reason,sourceId:s.id,
            ...(info.itemNo?{itemNo:info.itemNo,quote:info.quote,pair:info.title}:{})})
        continue
      }
      const prior=seen.get(key(url))
      if (prior) {
        stat.duplicate++
        if (platformFor(s)) {
          // 同一条微博出现在多个账号列表：保留全部发现路径，实际发布者由微博主帖核实。
          // 列表账号不同不是冲突；两个列表的显示时间互相矛盾时才标记待核（核读后再判）。
          prior.discoveredVia??=[{sourceId:s.id,accountId:prior.accountId,account:prior.source,
            ...(prior.mediaTime?{mediaTime:prior.mediaTime}:{})}]
          prior.discoveredVia.push({sourceId:s.id,accountId:row.accountId,account:row.source,
            ...(row.mediaTime?{mediaTime:row.mediaTime}:{})})
          // 核读顺序取更强的信号；同强时保留先到账号的摘要，保证逐日签名稳定。
          if (row.mediaPriority!==undefined &&
              (prior.mediaPriority===undefined || row.mediaPriority<prior.mediaPriority)) {
            prior.mediaPriority=row.mediaPriority
            prior.mediaTime=row.mediaTime
            prior.mediaDigest=row.mediaDigest
          }
          if (day(prior.date) && day(row.date) && prior.date!==row.date) prior.dateConflict=true
          continue
        }
        if (prior.accountId!==row.accountId || prior.mediaDigest!==row.mediaDigest ||
            day(prior.date) && day(row.date) && prior.date!==row.date || titleDiff(prior.title,row.title)==='unrelated' ||
            prior.brand && row.brand && prior.brand!==row.brand || prior.ip_name && row.ip_name && prior.ip_name!==row.ip_name)
          prior.conflict=true
        continue
      }
      if (old) {
        row.url=old.url
        // 列表命中已有主链接时，保留可信活动节点用于排序；推断/模糊日期不提级。
        if (active(old,today)) {
          row.start_date=old.start_date
          row.end_date=old.end_date
        }
      }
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
  const queued=new Set()
  for (const source of [rotation.waiting, rotation.stale ?? new Map()]) {
    for (const [id,p] of source) {
      const s=wanted.find(x=>x.id===p.sourceId)
      if (!s || seen.has(id) || queued.has(id)) continue
      if (listed.has(id) || !allowed(p.url) || platformFor(s) || ['scla','scla-news','digest'].includes(s.type) ||
          s.tier==='review' || sourceOf(p.url)==='新创华') {
        rotation.stats.awaitingList++
        continue
      }
      queued.add(id)
      candidates.push({url:p.url,source:sourceOf(p.url),sourceId:s.id,fromQueue:true,existing:false,date:p.date,
        ...(source===rotation.stale||p.stale?{fromStale:true}:{})})
    }
  }
  if (gaps.enabled) for (const old of known.values()) {
    if (seen.has(key(old.url))) continue
    const row={url:old.url,title:old.title,date:old.pub_date,source:sourceOf(old.url),sourceId:'gap',
      region:old.region,existing:true}
    // 只有可信活动日期才带 start/end 用于排序；推断/模糊日期不得提级。
    if (active(old,today)) {
      row.start_date=old.start_date
      row.end_date=old.end_date
    }
    const reason=gapIssue(old,details.get(old.id),today,participants) || usable(row,{type:'gap'},today,active(old,today))
    if (reason) {gaps.excluded[reason]=(gaps.excluded[reason]||0)+1;continue}
    candidates.push(row)
    gaps.fromSnapshot++
  }
  gaps.scheduled=candidates.filter(x=>x.existing).length
  const groups=Map.groupBy(candidates,row=>rotation.classify(row))
  const changed=groups.get('changed')??[]
  const waiting=groups.get('waiting')??[]
  const fresh=groups.get('new')??[]
  const entry=r=>rotation.waiting.get(key(r.url))
  const count=limit??candidates.length
  // B2：统一优先级排序。变更与临近活动（P0）最前，新稿按发文日、续读按等待时长，
  // 掉榜无发文日单列 P_MISSING；存量补缺不抢高档名额（全局按 rank 排序即可）。
  const changedSet=new Set(changed)
  const changedLinks=new Set(changed.map(row=>key(row.url)))
  for (const t of titles) if (t.url && changedLinks.has(key(t.url))) t.changed=true
  const rankOf=row=>priorityOf({url:row.url,date:row.date,start_date:row.start_date,end_date:row.end_date,
    changed:changedSet.has(row),retry:entry(row)?.retry},today).rank
  // 同档内标题线索质量：明确联名（含实物/发售）优先于普通联名、商品/问句，最后是非合作。
  const collabRe=/×|联名|联动|携手|联手|跨界|聯名|聯動|コラボ|\s[xX]\s/
  const titleRank=r=>{
    const collab=collabRe.test(r.title||'')
    const goods=physical.test(r.title||'') || /商品|发售|开售|限定款/.test(r.title||'')
    return collab && goods ? 0 : collab ? 1 : goods || /《.+》|[？?]$/.test(r.title||'') ? 2 : 3
  }
  // 同档账号轮转（brand-posts）：按 mediaPriority 分组，组内各账号轮流取一篇，恢复逐账号轮转。
  // 具体实现见 scheduling.mjs 的 rotateAccounts，此处仅按账号稳定键（accountId，缺则 url）调用。

  // 同档通用排序键（非 brand-posts 候选）。
  const carriedSet=new Set([...changed,...waiting].map(r=>key(r.url)))
  // B8 整改 · 同档活动市场优先：中国大陆 > 地区待核 > 海外。按活动实际适用市场（region），
  // 非网站国家/语言；与 intake.select 的「档位后市场」口径一致。置于防积压/轮转保护键之后。
  const marketIndex=r=>markets.indexOf(r.region==='cn'?'cn':r.region==='overseas'?'overseas':'unknown')
  const cmp=(a,b)=>{
    if (changedSet.has(a)!==changedSet.has(b)) return changedSet.has(a)?-1:1
    // 已读降权：未读优先，避免重复占用名额。
    const pa=Number(previously.has(key(a.url))),pb=Number(previously.has(key(b.url)))
    if (pa!==pb) return pa-pb
    // 续读候选优先于列表新稿（防饿死）。
    const ca=carriedSet.has(key(a.url)),cb=carriedSet.has(key(b.url))
    if (ca!==cb) return cb-ca
    // 失败重试靠后：普通未读续读先读，失败项与可审未写入项稍后再取证。
    const ta=entry(a),tb=entry(b)
    if (!!ta?.retry!==!!tb?.retry) return ta?.retry?1:-1
    // 同档活动市场：国内 > 待核 > 海外（其他条件一致时国内先读，正逆序均成立）。
    const ma=marketIndex(a),mb=marketIndex(b)
    if (ma!==mb) return ma-mb
    // 同档标题线索质量：明确联名优先。
    const tta=titleRank(a),ttb=titleRank(b)
    if (tta!==ttb) return tta-ttb
    if (ta?.since && tb?.since && ta.since!==tb.since) return ta.since.localeCompare(tb.since)
    return 0 // 同档其余条件相同：保持列表扫描顺序（稳定、可重放）
  }
  // 分桶：changed/waiting/fresh 全部候选按 rank 升序；桶内品牌账号帖轮转 + 其余通用键。
  const buckets=new Map()
  for (const r of [...changed,...waiting,...fresh]) {
    const rank=rankOf(r)
    if (!buckets.has(rank)) buckets.set(rank,[])
    buckets.get(rank).push(r)
  }
  const tasks=[]
  for (const rank of [...buckets.keys()].sort((a,b)=>a-b)) {
    const bucket=buckets.get(rank)
    // 失败重试（含 scan 模式未回读的可审帖）靠后，先轮转普通候选。
    const brandBucket=bucket.filter(r=>accountSources.has(r.sourceId))
    const brandPosts=[...rotateAccounts(brandBucket.filter(r=>!entry(r)?.retry)),
      ...rotateAccounts(brandBucket.filter(r=>entry(r)?.retry))]
    const others=bucket.filter(r=>!accountSources.has(r.sourceId)).sort(cmp)
    // 同档内先主流来源，账号帖补充发现、不占新稿名额。
    tasks.push(...others,...brandPosts)
  }
  // 品牌账号帖按来源配置的 maxPostReads 控制单批免费核读量：强信号与近帖先读，
  // 没轮到的编号保留在轮转队列（deferred），下一批继续，不丢失也不重复读取。
  const caps=new Map(sources.filter(s=>s.maxPostReads!==undefined).map(s=>[s.id,s.maxPostReads]))
  const used=new Map(),selected=[],overflow=[]
  for (const row of tasks) {
    const cap=caps.get(row.sourceId)
    if (selected.length>=count || cap!==undefined &&
        (used.get(row.sourceId)??0)>=cap) {overflow.push(row);continue}
    if (cap!==undefined) used.set(row.sourceId,(used.get(row.sourceId)??0)+1)
    selected.push(row)
  }
  // 延期项记录优先级、触发依据与延期理由，便于跨日续读与日报对账。
  for(const row of overflow) {
    const p=priorityOf({url:row.url,date:row.date,start_date:row.start_date,end_date:row.end_date,
      changed:changedSet.has(row),retry:entry(row)?.retry},today)
    pending.push({url:row.url,title:row.title,reason:deferredReason,sourceId:row.sourceId,
      priority:p.band,trigger:p.trigger,detail:p.reason})
  }
  rotation.stats.resumed=selected.filter(row=>entry(row) && !entry(row).retry).length
  rotation.stats.retried=selected.filter(row=>entry(row)?.retry).length
  // 先持久化待办链接。中断时重新核读，不留半份已核准的原稿。
  for (const row of tasks) rotation.enqueue(row)
  if (tasks.length) checkpoint?.(rotation.state())
  const cards=Map.groupBy(titles.filter(x=>x.sourceId==='scla-news'),x=>x.image_url)
  // 同一篇公开原帖可能被本轮多篇报道引用，取文与解析只做一次，入口归属分别留痕。
  const origins=new Map()
  const readOne=articleReader({today,read,clock,delayMs,pages:keepPages?pages:null,cards,wanted,inspectPoster,origins})
  const chunks=[]
  for (let offset=0;offset<selected.length;offset+=chunkSize) {
    const part=selected.slice(offset,offset+chunkSize)
    for (const row of part) {
      const doc=await readOne(row)
      if (row.existing) {
        gaps.read++
        if (!doc.unavailable) gaps.complete++
        // 掉榜主稿只有本日重新读取后才能送识别。按已适配的原站授权，不用数据库中的标题或正文。
        // 存量主稿的列表短标题与详情页标题常只是写法不同，同网址同日即可继续，措辞完全不同才算换稿。
        if (row.sourceId==='gap' && !doc.unavailable && !known.get(key(row.url))?.image_url &&
            titleDiff(row.title,doc.title)!=='unrelated' && doc.date===row.date && !titles.some(t=>t.url===row.url)) {
          const sourceId=({'SocialBeta':'socialbeta-index','游民星空':'gamersky'})[sourceOf(row.url)]
          if (sourceId && wanted.some(s=>s.id===sourceId)) {
            doc.sourceId=sourceId
            titles.push({sourceId,url:doc.url,title:doc.title,date:doc.date,existing:true})
          }
        }
      }
      items.push(doc)
      // 微博原帖核读成功：以已核主帖登记识别条目（含发布者、编号与正文版本），
      // 替换按列表账号登记的行；同一编号的其他发现路径保留在 discoveredVia。
      if (doc.sourceId===WEIBO_ACCOUNT) {
        titles.push({sourceId:WEIBO_ACCOUNT,url:doc.url,title:doc.title,date:doc.date,
          accountId:doc.accountId,account:doc.account,postId:doc.postId,bodyDigest:doc.bodyDigest,
          certified:doc.certified,discoveredVia:doc.discoveredVia,mediaPriority:doc.mediaPriority,
          ...(changedSet.has(row)?{changed:true}:{}),
          ...(row.existing || known.has(key(doc.url))?{existing:true}:{}),
          ...(row.start_date?{start_date:row.start_date,end_date:row.end_date}:{}),
          ...(entry(row)?.since?{since:entry(row).since}:{})})
        for (let i=titles.length-1;i>=0;i--)
          if (titles[i].sourceId===row.sourceId && titles[i].url===row.url) titles.splice(i,1)
      }
      // 掉榜续查/等待队列重新取到的详情，登记为标题行供识别按本日版本处理。
      if (row.fromQueue && doc.title && doc.date && !doc.unavailable && !doc.conflict &&
          !titles.some(t=>t.url===row.url && t.sourceId===row.sourceId))
        titles.push({sourceId:row.sourceId,url:row.url,title:doc.title,date:doc.date,fromQueue:true})
    }
    const docs=items.slice(offset)
    // 分组只保存读取进度和待办链接。最终新增、跨组冲突及图片仍由整批统一核对。
    const checked=clock()
    if (shanghai(checked)!==today) throw Error('分组核验跨日，请重新采集')
    // 扫描时仅用旧规则标记下轮复读链接，不能把这份预筛结果当作管理批次准入。
    const {queue}=assemble({batch,items:docs},{local:true,items:before.items},null,checked,{native:true})
    const ready=new Set(queue.filter(x=>x.stage==='new' && !x.reason).map(x=>x.url))
    for (const [i,row] of part.entries()) {
      const doc=docs[i]
      // 微博原帖以主帖网址入队与入库：队列判定同时核对列表网址与主帖网址。
      rotation.record(row,doc,ready.has(row.url) || doc.sourceId===WEIBO_ACCOUNT && ready.has(doc.url))
    }
    chunks.push({read:docs.length,complete:docs.filter(d=>d.body && !d.unavailable).length,
      failed:docs.filter(d=>d.unavailable).length})
    if (offset+part.length<selected.length) checkpoint?.(rotation.state())
  }
  const repeated=selected.filter(x=>previously.has(key(x.url))).length
  for (const media of stats.filter(x=>accountSources.has(x.id))) {
    const posts=items.filter(x=>x.sourceId===media.id || x.sourceId===WEIBO_ACCOUNT && x.entrySourceId===media.id)
    const weibo=posts.filter(x=>x.sourceId===WEIBO_ACCOUNT)
    const attempted=posts.filter(x=>x.weiboFailure!==undefined)
    media.read=posts.length
    media.complete=posts.filter(x=>!x.unavailable).length
    media.deferred=overflow.filter(r=>r.sourceId===media.id).length
    media.unchanged=media.queued-media.read-media.deferred
    // 微博原帖核读与新浪详情补充分别统计：漏采定位到具体入口，列表读取成功不等于收录成功。
    media.weibo={verified:weibo.length,failed:attempted.length,
      restricted:attempted.filter(x=>/访客|验证|环境异常|操作频繁|^HTTP [45]/.test(x.weiboFailure)).length,
      sinaDetail:posts.filter(x=>x.sourceId===media.id && x.sinaFallback && !x.unavailable).length,
      sinaFailed:posts.filter(x=>x.sourceId===media.id && x.unavailable).length,
      unconfigured:posts.filter(x=>x.unavailable && /发布者不在指定账号/.test(x.failure??'')).length}
  }
  for (const d of items) for (const page of d.linked??[]) titles.push(linkedTitle(page))
  return {raw:{batch,items,...(issues.size?{issues:[...issues.values()]}:{})},titles,pages,progress:rotation.state(),coverage:{stats,pending,gaps,repeated,chunks,
    rotation:rotation.stats,received:items.length,
    complete:items.filter(x=>!x.unavailable && !!x.body).length,
    posters:items.filter(x=>x.notice).length}}
}

const normName=s=>String(s??'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
function samePartyName(a,b){
  if(typeof a!=='string'||typeof b!=='string'||!a.trim()||!b.trim()) return false
  const na=normName(a),nb=normName(b)
  if(na.length>=2 && na===nb) return true
  const ba=canonicalBrand(a),bb=canonicalBrand(b)
  if(ba&&ba===bb) return true
  const ia=canonicalIp(a),ib=canonicalIp(b)
  return !!(ia&&ia===ib)
}
// 存量文章已关联主记录时，找出正文中属于原记录的那一场；其余场次才需要独立识别和建档。
export function linkedSceneIndex(scenes,old,before,url,version){
  if(!old||!Array.isArray(scenes)||scenes.length<2) return -1
  const r=before?.relations
  // sN 是当前版本的原句位置。改稿插入新场后，旧版 s1 可能已移到 s2。
  const frags=new Set((r?.collab_sources??[])
    .filter(s=>s.collab_id===old.id && (s.original_url===url||s.original_url===old.url) &&
      version && r.sources?.some(v=>v.source_id===s.source_id && v.version===version))
    .map(s=>s.fragment_id).filter(f=>/^s\d+$/.test(f)))
  if(frags.size){
    return frags.size===1?scenes.findIndex(s=>frags.has(s.fragmentId)):-1
  }
  const linked=(r?.collab_participants??[]).filter(p=>p.collab_id===old.id)
  const names=linked.length>=2?linked.map(p=>p.original_name):[old.brand,old.ip_name].filter(s=>s?.trim())
  if(names.length<(old.collab_type==='licensing'?1:2)) return -1
  const act=r?.collection_activities?.find(a=>a.collab_id===old.id)
  const sceneMatches=scene=>{
    const ps=scene?.participants??[]
    if(act?.wave && scene.wave && normName(scene.wave)!==normName(act.wave)) return false
    if(act?.theme && scene.theme && normName(scene.theme.text)!==normName(act.theme)) return false
    return ps.length===names.length && names.every(name=>ps.some(p=>samePartyName(p.name,name)))
  }
  let matches=scenes.map((s,i)=>sceneMatches(s)?i:-1).filter(i=>i>=0)
  if(matches.length>1){
    if(act?.wave){const w=normName(act.wave);const pick=matches.filter(i=>normName(scenes[i].wave)===w);if(pick.length)matches=pick}
    if(matches.length>1&&act?.theme){const t=normName(act.theme);const pick=matches.filter(i=>normName(scenes[i].theme?.text)===t);if(pick.length)matches=pick}
  }
  return matches.length===1?matches[0]:-1
}
const fields=['brand','ip_name','region','category','brand_track','collab_type','also_urls','also_sources','distinct','official']
const pick=(x,keys)=>Object.fromEntries(keys.filter(k=>Object.hasOwn(x,k)).map(k=>[k,x[k]]))
function primary(doc,row,now) {
  // 自动确认只接受自采的版权代理方公告或经原文链接核实的品牌官网发布。
  if (doc.sourceId==='linked-publisher' || doc.publisher && !doc.recognition)
    return publisherProof(doc,row,now,config.publishers)
  // 公开原帖只在发布者与本场宣布方同名时签发一手依据，否则留给其它来源继续核。
  if (platformIds.includes(doc.sourceId)) return platformProof(doc,row,now)
  if (doc.notice) {
    if (doc.sourceId!=='scla-news' || !noticeValid(doc,row,now)) return
    const official={action:'已核官宣',name:'新创华',kind:'publisher-card',date:doc.date,
      url:doc.url,region:row.region,quote:doc.title,checkedAt:doc.checkedAt}
    if (!proposalIssue({...row,official},[doc],now)) return official
    return
  }
  const cat=doc.sourceId==='scla'?'18':doc.sourceId==='scla-news'?'16':null
  const scene=singleScene(doc.recognition)
  if (!cat || !allowed(doc.url) || !doc.url.startsWith('https://www.scla.com.cn/Cn/Index/pageView/catid/'+cat+'/') ||
      !scene && (!row.brand || !row.ip_name || row.brand===row.ip_name) || !doc.body || !day(doc.date) || !doc.checkedAt || onHold(doc) ||
      doc.date>shanghai(now) || !['cn','overseas',...(doc.recognition?['unknown']:[])].includes(row.region)) return
  if (scene?.issuer && !(scene.issuer.name==='新创华' || scene.participants.some(p=>p.name===scene.issuer?.name))) return
  const cited=scene && citedLines({participants:scene.participants,issuer:scene.issuer},doc.body)
  const quote=cited?cited.lines.join(''):
    doc.body.split(/[。\n！？]/).map(s=>s.trim()).find(s=>s.length<=180 &&
    /联名|联动|携手|合作|×/.test(s) && /开售|发售|推出|上市|发布|开卖|上架/.test(s) &&
    !/拟(?:于|将|定|在|推出)|有望|可能|预计|计划|洽谈|待定|[尚暂]未|未(?:发售|上市|公开|开售|官宣|发布|确定|证实|上架|推出|宣布)|不(?:会|再|予)/.test(s) &&
    s.includes(row.brand) && s.includes(row.ip_name))
  if (!quote) return
  if (scene && !scene.issuer) {
    const {joint,published}=releaseContent(scene,quote)
    if (!joint || !published) return
  }
  const official={action:'已核官宣',name:'新创华',date:doc.date,url:doc.url,region:row.region,quote,checkedAt:doc.checkedAt,
    ...(cited?{refs:cited.refs}:{})}
  if (!proposalIssue({...row,official},[doc],now)) return official
}

const flags=['pending','conflict','withdrawn','truncated','unavailable','ended','snippet','dateConflict','dateWithdrawn',
  'hasGuide','omit','state']
// 派生原页的编号、账号和正文版本参与稿件版本：换帖子、换署名或改正文都不能沿用旧识别结果。
const identity=['source','sourceId','brand','ip_name','region','public','checkedAt',
  'account','postId','accountId','bodyDigest',...flags]
const versionOf=(batch,d)=>hash([batch,revision(d),...identity.map(k=>d[k]),...(d.originalMetadata?[true]:[]),...(d.notice?[d.notice]:[]),...(d.publisher?[d.publisher]:[]),...(d.publisherSupport?[d.publisherSupport]:[]),...(d.lead?[d.lead]:[]),...(d.photoDigest?[d.photoDigest]:[]),
  ...(d.accountId?[d.accountId,d.accountName,d.cert,d.mediaDigest,...(d.identity?[d.identity]:[])]:[])])
function unsafeReview(value) {
  if (typeof value==='string') return value.startsWith('https://')?!safeLink(value):privateText(value)
  return value && typeof value==='object' && Object.values(value).some(unsafeReview)
}

// 逐条审核决定：整篇 checks 沿用原有挂起字段，另支持按场次（url#fragmentId）隔离 PASS/HOLD/REJECT。
function reviewDecision(entry) {
  if (!entry || typeof entry!=='object') return undefined
  const s=typeof entry.status==='string'?entry.status:typeof entry.decision==='string'?entry.decision:''
  const v=s.trim().toLowerCase()
  if (['pass','approve','approved'].includes(v)) return 'pass'
  if (['hold','pending'].includes(v)) return 'hold'
  if (['reject','rejected','exclude','excluded'].includes(v)) return 'reject'
  if (entry.pending===true) return 'hold'
  return undefined
}
const holdReason=entry=>typeof entry?.reason==='string'&&entry.reason.trim()?entry.reason.trim().slice(0,120):'待核'

// 每一个主稿都计入队列。审核者只提供可回溯证据，不能用白名单挑选送审对象、分级或指定指纹。
export function assemble(raw,before,checks,now=Date.now(),{native=false,recognition}={}) {
  if (!Array.isArray(raw?.items) || !native && raw.items.length>100 || !raw.batch ||
      checks && (checks.batch!==raw.batch || !Array.isArray(checks.items))) throw Error('批次、原稿或核验文件格式有误')
  const known=new Map(before.items.map(x=>[key(x.url),x]))
  const reviews=new Map(),sceneReviews=new Map()
  for (const entry of checks?.items??[]) {
    if (!entry || typeof entry.url!=='string') throw Error('核验文件格式有误')
    if (entry.fragmentId!==undefined) {
      if (typeof entry.fragmentId!=='string' || !/^s[1-9]\d*$/.test(entry.fragmentId)) throw Error('核验场次格式有误')
      const k=entry.url+'#'+entry.fragmentId
      if (sceneReviews.has(k)) throw Error('核验链接重复')
      sceneReviews.set(k,entry)
    } else {
      if (reviews.has(entry.url)) throw Error('核验链接重复')
      reviews.set(entry.url,entry)
    }
  }
  const items=[],proposed=[],queue=[],reports=[]
  const requireBody=!!recognition || requiresBody(before)
  const excluded=new Map((recognition?.excluded??[]).filter(r=>r.url).map(r=>[key(r.url),r.reason]))
  const recognized=new Map()
  if (recognition) {
    if (!native || recognition.batch!==raw.batch || recognition.version!==1) throw Error('识别批次或版本不符')
    raw={...raw,items:raw.items.concat(recognition.supplement)}
    for (const r of recognition.items) {
      const id=key(r.url)
      const prior=recognized.get(id)
      if (!prior || verifiedBody(r.body) || !verifiedBody(prior.body) && bodyScenes(r.body)) recognized.set(id,r)
    }
  }
  const docs=Map.groupBy(raw.items,x=>key(x?.url))
  for(const [id,group] of docs) {
    if (!group.every(x=>safeLink(x?.url))) { queue.push({reason:'链接不公开或含参数'});continue }
    const d=group[0],old=known.get(id),url=old?.url||d.url,c=reviews.get(url)
    const recognizedDoc=recognized.get(id)
    if (recognizedDoc?.version && recognizedDoc.version!==revision(d)) throw Error('识别与正文版本不符')
    const scenes=bodyScenes(recognizedDoc?.body)
    if (scenes && (!recognizedDoc.version || !d.body || recognizedDoc.body.inputHash!==hash(bodyInput(d)) ||
        scenes.some(s=>s.docId!==recognizedDoc.docId))) throw Error('识别与正文编号或输入不符')
    const version=versionOf(raw.batch,d)
    const conflict=group.some(x=>versionOf(raw.batch,x)!==version)
    if (c && (c.version!==version || conflict)) throw Error('审核与本次原稿版本不符')
    reviews.delete(url)
    const baseStage=old?'gap':'new'
    if (group.some(x=>[x.title,x.body,x.source,x.brand,x.ip_name,x.region,x.date,x.checkedAt,x.sourceId]
      .some(s=>s!=null && privateText(s)) || x.title?.length>300 || x.public!==true && !x.unavailable)) {
      // 仅保留公开网址占位，以便逐条对账。正文、标题和其他自由文本都不得进入下游。
      items.push({url,public:false,unavailable:true,conflict:true})
      if (!old) proposed.push({url,conflict:true})
      queue.push({url,stage:baseStage,reason:'非公开、过长或敏感原稿'})
      continue
    }
    // version 已与程序生成的完整摘要比对，不能把摘要里的连续数字当成手机号。
    if (c && (unsafeReview({...c,version:undefined}) || [c.brand,c.ip_name,c.region].some(x=>x!=null && typeof x!=='string') ||
      c.official && !safeLink(c.official.url) || c.also_urls && (!Array.isArray(c.also_urls)||!c.also_urls.every(safeLink))))
      throw Error('审核含私有链接、敏感信息或非法字段')
    // 每场沿用同一份原文与版本。整篇手填证据不能代替逐场核实。
    // 已关联旧记录的文章仍须拆出其他场次：原记录对应场次沿用旧 ID，不重复建档也不覆盖旧行。
    const canSplit=scenes?.length>1 && verifiedBody(recognizedDoc.body) && !c
    const oldIdx=canSplit && old ? linkedSceneIndex(scenes,old,before,url,recognizedDoc.version) : -1
    const oldMulti=!!old && canSplit && oldIdx>=0
    const split=canSplit && (!old || oldMulti)
    const docScenes=split?(oldMulti?scenes.filter((_,i)=>i!==oldIdx):scenes):[singleScene(recognizedDoc?.body)]
    for (const scene of docScenes) {
      const proposing=!old || oldMulti
      const stage=proposing?'new':'gap'
      const fragment=split?{fragmentId:scene.fragmentId}:{}
      let brandParty=scene?.participants.find(p=>p.role==='brand')
      const license=licensedParty(scene)
      const ipParties=scene?.participants.filter(p=>p.role==='ip')??[]
      let ipParty=license ?? ipParties[0]
      // IP×IP 联动：双方都被识别为 ip 时，主表把宣布方（或正文先出现的一方）放入 brand 位、另一侧放 ip_name，
      // 否则站内只能退回媒体标题、搜不到另一侧，也无法作为双方联名进入「即将上新」。participants 与角色不改。
      if (scenes && scene && scene.type==='collab' && !brandParty && !license && ipParties.length>=2) {
        const title=String(d.title??'')
        const at=name=>{const i=title.indexOf(name);return i<0?Infinity:i}
        const primary=ipParties.find(p=>p.name===scene.issuer?.name) ??
          [...ipParties].sort((a,b)=>at(a.name)-at(b.name))[0]
        brandParty=primary
        ipParty=ipParties.find(p=>p!==primary) ?? ipParties[1]
      }
      const blocked=requireBody && !verifiedBody(recognizedDoc?.body)
      const issue=blocked?(recognizedDoc?.body.reason || excluded.get(id) || '未完成正文识别，待核'):
        scenes?recognizedDoc.body.issues?.[scene?.fragmentId] || sceneIssue(scene,proposing?c:old??c,shanghai(now)):
        d.body?.length>BODY_LIMIT?`正文超过 ${BODY_LIMIT} 字符，待核`:undefined
      const market=scenes?{market:scene?.market??'unknown'}:marketOf({title:d.title||'',body:d.body||''})
      // 场次级审核绑定同一原文版本；与整篇 legacy checks 叠加，任一层挂起/排除即隔离该场。
      const scopeKey=url+'#'+(scene?.fragmentId??'s1')
      const scoped=sceneReviews.get(scopeKey)
      if (scoped) {
        if (scoped.version!==version) throw Error('审核与本次原稿版本不符')
        if (unsafeReview({...scoped,version:undefined})) throw Error('审核含私有链接、敏感信息或非法字段')
        sceneReviews.delete(scopeKey)
      }
      const scopedDecision=reviewDecision(scoped),wholeDecision=c?reviewDecision(c):undefined
      if (scopedDecision==='reject' || wholeDecision==='reject') {
        queue.push({url,...fragment,version,title:d.title,date:d.date,stage,
          reason:'逐项审核 REJECT：'+holdReason(scopedDecision==='reject'?scoped:c)})
        continue
      }
      const held=conflict || !!issue || !!d.conflict || !!d.omit || d.state==='withheld' ||
        !!c && (onHold(c) || wholeDecision==='hold') || scoped && (onHold(scoped) || scopedDecision==='hold') ||
        !!market.marketNote ||
        !scenes && market.market!=='unknown' && !!(c?.region || old?.region) && (c?.region || old?.region)!==market.market
      const x={...pick(d,['title','date','public','checkedAt','unavailable','truncated','pending',
        'withdrawn','ended','dateConflict','dateWithdrawn','hasGuide']),url,conflict:held}
      if (d.public===true && !d.unavailable) x.body=d.body
      if (native && d.photoDigest) x.photoDigest=d.photoDigest
      if (d.failure) x.failure=d.failure
      if (blocked) x.recognitionIssue=issue
      if (recognizedDoc) x.recognition={docId:recognizedDoc.docId,version:recognizedDoc.version,origin:recognizedDoc.origin,...recognizedDoc.body}
      if (split) {
        x.fragmentId=scene.fragmentId
        x.recognition={...x.recognition,results:[scene],sections:scenes.map(s=>s.fragmentId)}
        if (x.recognition.isolated)
          x.recognition.isolated=x.recognition.isolated.filter(v=>v.fragmentId===scene.fragmentId)
      }
      if (native && !old && !c && d.sourceId==='scla-news' && d.notice) x.notice=d.notice
      if (d.snippet) x.snippet=true
      items.push(x)
      // 仅在原生采集批次核验账号身份与本场发布依据。
      // 指定账号直接发现的微博原帖（weibo-account）无报道 via，走 directProof：
      // 身份只认已核配置账号数字 ID 或认证逐字署名，发现路径保留在 discoveredVia。
      const post=postUrl(url) || accountSources.has(d.sourceId) || d.sourceId===WEIBO_ACCOUNT
      const account=post && native && proposing && !held && !c && accountFor(d.sourceId,d.accountId)
      const current=scenes?{...d,recognition:x.recognition}:d
      const proof=post && !blocked && !c && proposing && d.sourceId!==WEIBO_ACCOUNT ?
        brandProof(current,account,now) : undefined
      // 指定账号直接发现的微博原帖（weibo-account）无报道 via，走 directProof：
      // 身份只认已核配置账号数字 ID 或认证逐字署名，发现路径保留在 discoveredVia。
      // directProof 需要 row（proposalIssue 逐场核对），放到 row 建好之后执行。
      let direct
      if (proof?.support) x.publisherSupport=proof.support
      const pair=blocked || post || scenes?{ok:false}:reliablePair(d.title||'')
      // 《作品名》联动品牌。只调整自采且没有人工确认的角色，不猜两个未知实体的方向。
      if (native && !c && proposing && !d.brand && !d.ip_name && pair.ok && pair.brand &&
          d.title.includes('《'+pair.brand+'》') && isBrandName(pair.ip_name) && !isBrandName(pair.brand))
        [pair.brand,pair.ip_name]=[pair.ip_name,pair.brand]
      const signed=!blocked && !scenes && !post && proposing && !held && d.public && !onHold(d) && !d.truncated && !d.snippet &&
        !(pair.ok && pair.brand && pair.ip_name) && d.title && d.body && d.body.length<=BODY_LIMIT
        ? byline(d.title,d.body.split(/[。！？；\n]+/).map(x=>x.trim()).filter(Boolean))?.[1] : undefined
      const pairHint=blocked?{}:scenes?{brand:brandParty?.name,ip_name:ipParty?.name}:post?proof:{
        brand:d.brand || signed?.[0] || (pair.ok?pair.brand:''),
        ip_name:d.ip_name || signed?.[1] || (pair.ok?pair.ip_name:'')
      }
      const brand=canonicalBrand(c?.brand??pairHint?.brand??'')
      const ip_name=license?.role==='character'?license.name:canonicalIp(c?.ip_name??pairHint?.ip_name??'')
      const region=c?.region || proof?.region || (market.market==='unknown' && !post && !scenes && (!native || d.notice || d.publisher)?d.region:undefined) || market.market
      const row={...pick(c||{},fields),...fragment,url,brand,ip_name,title:d.title,pub_date:d.date,region,
        ...(license?{collab_type:'licensing'}:{}),
        source:d.source||sourceOf(url)||'公开报道',phase:scenes?null:inferPhase(d.title||''),
        category:c?.category||categorize(d.source||'',d.title||'',brand,ip_name),
        brand_track:c?.brand_track??brandTrack(brand,d.title||''),conflict:held}
      if (c?.official?.url && (accountPost(c.official.url) || /(^|\.)sina\.cn\.?$/i.test(new URL(c.official.url).hostname)))
        throw Error('账号帖子须由程序核对账号和详情，不能作为手填一手依据')
      // 搜索只给出入口。仅已适配、独立回读并核对过正文的单篇报道可以证明发布。
      const reportSource=catalog.some(s=>s.id===d.sourceId && s.tier!=='review' &&
        !['digest','qq-weekly'].includes(s.type) && (s.type!=='search' ||
          d.originalMetadata===true && sourceOf(url) && verifiedBody(x.recognition) && !/盘点|汇总|合集|周报|转载自|个人投稿/.test(d.title+' '+d.body)))
      if (old && !proposing && native && !c && !held && !old.image_url && reportSourceGrade(url) &&
          (d.sourceId==='gap' || reportSource) &&
          reportedRelease(old,[{...x,nativeReport:true}],now)) {
        x.nativeReport=true
        if (d.lead && safeLink(d.lead)) x.lead=d.lead
      }
      if (proposing) {
        if (native && !c && !row.official && !held) {
          direct=post && !blocked && d.sourceId===WEIBO_ACCOUNT ? directProof(current,row,now) : undefined
          row.official=post?(direct?.official ?? proof?.official):primary(current,row,now)
          if (row.official?.pressImage) x.pressImage=row.official.pressImage
          if (!row.official && !post && !d.publisher && !d.notice && reportSource && scene && sourceOf(url))
            reports.push({doc:x,row,publisher:sourceOf(url)})
          // 来源标记只由当前采集器授予，不采信导入原稿、手工核验或网页自带的标记。
          if (!row.official && !d.publisher && !d.notice && reportSourceGrade(url) &&
              reportSource &&
              reportedRelease(row,[{...x,nativeReport:true}],now)) {
            x.nativeReport=true
            if (d.lead && safeLink(d.lead)) x.lead=d.lead
          }
        }
        // A13：品牌帖免费路径的主题/波次，供 makeEvidence 生成同场/分场依据（无模型也能分波）。
        if (proof?.theme) row.theme=proof.theme
        if (proof?.wave) row.wave=proof.wave
        proposed.push(row)
      }
      const failure=d.unavailable && (/^HTTP \d{3}$/.test(d.failure) ||
        d.failure==='原帖身份、时间或内容未通过核对'?d.failure:'未取得完整正文')
      queue.push({url,...fragment,version,title:d.title,date:d.date,stage,brand:proposing?brand:old?.brand||brand,
        ...(recognizedDoc?{docId:recognizedDoc.docId,recognition:recognizedDoc.body.status}:{}),
        ip_name:proposing?ip_name:old?.ip_name||ip_name,region:proposing?region:old?.region||region,links:Array.isArray(d.links)?d.links.filter(safeLink):undefined,
        reason:issue||failure||(held||onHold(d)?'冲突、待核或撤回':d.truncated||d.snippet?'非完整正文':
          proof?.reason || direct?.reason ||
          (proposing && !x.nativeReport?proposalIssue(row,[x],now):undefined))})
    }
  }
  const pairs=reports.map(a=>reports.filter(b=>corroborate(a,b,now)))
  for (const [i,a] of reports.entries()) {
    const [b]=pairs[i]
    if (a.doc.nativeReport || pairs[i].length!==1 || pairs[reports.indexOf(b)].length!==1) continue
    const other={...b.doc}
    delete other.peer
    const candidate={...a.doc,nativeReport:true,publisherName:a.publisher,peer:{...b,doc:other,row:{...b.row}}}
    if (!reportedRelease(a.row,[candidate],now)?.peer) continue
    Object.assign(a.doc,candidate)
    const pending=queue.find(x=>x.url===a.doc.url && x.fragmentId===a.doc.fragmentId)
    if (pending) delete pending.reason
  }
  if (reviews.size || sceneReviews.size) throw Error('核验含本次未读的主链接')
  return {pool:{batch:raw.batch,items,proposed},queue}
}
