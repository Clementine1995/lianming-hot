// 新浪公开账号页只负责发现。账号身份、商品所属方和入库资格分别核验。
import {createHash} from 'node:crypto'
import {load} from 'cheerio'
import {cleanBody} from './article-text.js'
import {withinWindow} from './discovery-window.js'

const root='https://www.sina.cn'
export const isMediaPost=url=>typeof url==='string' && url.startsWith(root) && postPath.test(url.slice(root.length))
const postPath=/^\/news\/detail\/(\d{16})\.html$/
export const sinaMedia={
  profileUrl(id) {
    if (!/^\d{6,12}$/.test(id)) throw Error('账号编号无效')
    return root+'/media/'+id
  },
  isPost:isMediaPost,parseList:parseMediaList,parsePost:parseMediaPost
}
// 列表条目网址里的微博主帖编号（新浪详情页与微博主帖共用同一编号）。
export const postMid=url=>isMediaPost(url)&&postPath.exec(url.slice(root.length))?.[1]
const stamp=/^(20\d\d-\d\d-\d\d) (?:[01]\d|2[0-3]):[0-5]\d$/
const tidy=s=>s.replace(/[\u200b\ufeff]/g,'').replace(/\s+/g,' ').trim()
const compact=s=>tidy(s).replace(/ /g,'')
const digest=s=>createHash('sha256').update(s).digest('hex')
const safe=s=>typeof s==='string' && s.isWellFormed() &&
  !/[\0\u202a-\u202e\u2066-\u2069]|(?:token|sharecode|password|cookie|secret|密钥|密码|api[_-]?key)\s*[:=]|(?:sk-|wbpk_)[\w-]{10,}/i.test(s)

// 给无“联名”字样的授权商品、实体周边和品牌活动留出核读机会。不能据此认定合作。
function priority(text) {
  if (!safe(text)) return
  const s=tidy(text)
  if (/网传|传闻|疑似|未官宣|未获授权|联名(?:信|声明|协议|请愿)/.test(s)) return
  const joint=/联名|联动|联手|携手|跨界|合作系列|主题系列|正版授权|官方授权|授权新品|授权商品|×|\s[xX]\s|コラボ/.test(s)
  const launch=/上新|上架|首发|预售|发售|开售|开卖|推出|上市|上线|开订|预订|开幕|开业/.test(s)
  const release=launch || /官宣|正式发布|发布会|新款|新品|登场|亮相|兑换|满赠|加价购/.test(s)
  const collectible=/毛绒|公仔|盲盒|手办|挂件|挂饰|谷子|徽章|吧唧|立牌|亚克力|潮玩|玩偶|玩具|模型|积木|卡牌|搪胶|周边/.test(s)
  const goods=collectible || /文具|暖手宝|手表|礼盒|套装|限定款|主题店|快闪|套餐|饮品|咖啡|奶茶|彩妆|护肤|香水|口红|服饰|服装|鞋款|卫衣|背包|手机壳/.test(s)
  // 账号列表的截断点可能在联名标签前，保留有明确上新动作的收藏品。
  if (launch && goods && (joint || /官宣/.test(s) || collectible && /新品(?:正式)?(?:上线|上架|上市|发售|开售)/.test(s))) return 0
  if (joint && (release || goods)) return 1
  if (release && goods) return 2
}

export const mediaSignal=text=>priority(text)!==undefined

// 标题取可读首行，正文保留原始话题词供后续核对。首行只有标签、短链时改取下一行。
function headline(text) {
  const lines=cleanBody(text).split(/\s{2,}|\r?\n/).map(s=>tidy(s.replace(/https?:\/\/\S+/gi,' ')
    .replace(/#[^#\n]{1,100}#/g,' ').replace(/#[^\s#]+/g,' ')))
  const line=lines.find(s=>/[\p{L}\p{N}]/u.test(s)) || ''
  return Array.from(line).slice(0,90).join('')
}

function checkAccount(a) {
  if (!a || typeof a.id!=='string' || !/^\d{6,12}$/.test(a.id) ||
      ![a.name,a.cert].every(s=>safe(s) && s.trim() && s===tidy(s)))
    throw Error('公开账号配置不完整')
}

function dateOf(value) {
  const date=stamp.exec(value)?.[1]
  if (date && Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0,10)===date) return date
}

export function parseMediaList(html,account,now,days=14,onTitle) {
  checkAccount(account)
  const at=+now
  if (!Number.isFinite(at) || !Number.isSafeInteger(days) || days<1) throw Error('账号核读时间无效')
  const today=new Date(at+8*3600000).toISOString().slice(0,10)
  const $=load(html)
  const profile=$('.shell > .profile')
  if (profile.length!==1 || profile.find('.verify.blue-v').length!==1 ||
      tidy(profile.find('.name-row > .name').text())!==account.name ||
      tidy(profile.find('.tags > span').first().text())!==account.cert)
    throw Error('公开账号认证不符')
  const rows=[]
  for (const link of $('.shell > .feed > a.post-link[href]').toArray()) {
    const path=$(link).attr('href')
    const card=$(link).children('article.post')
    const head=card.children('.post-head')
    if (!postPath.test(path) || card.length!==1 || head.find('.ava-verify.blue-v').length!==1 ||
        tidy(head.find('.meta > .uname').text())!==account.name) {
      onTitle?.({accountId:account.id,reason:'账号卡片路径或身份不符'})
      continue
    }
    const mediaTime=tidy(head.find('.meta > .time').clone().children('.src').remove().end().text())
    const date=dateOf(mediaTime)
    const content=card.children('.post-text')
    if (content.length!==1 || content.children().not('br').length) {
      onTitle?.({url:root+path,accountId:account.id,reason:'账号列表正文结构异常'})
      continue
    }
    const text=content.clone().find('br').replaceWith('\n').end().text().trim()
    // 列表用空格代替换行，长帖在中途截断。只保留短标题和前缀校验值。
    const title=headline(text) || tidy(text.split(/\r?\n/)[0])
    const prefix=compact(text)
    const row={url:root+path,title,date,source:account.name,accountId:account.id,
      profile:{id:account.id,enterprise:true,name:account.name,cert:account.cert},mediaTime,mediaDigest:digest(prefix),mediaLength:prefix.length}
    if (!safe(text) || /https?:\/\//i.test(title)) {
      onTitle?.({url:row.url,accountId:account.id,reason:'账号列表含敏感信息或仅链接'})
      continue
    }
    const validTime=date && Date.parse(mediaTime.replace(' ','T')+':00+08:00')<=at
    // 统一近 7 日发现窗口（北京自然日，含今天及前 days-1 天）。窗外普通旧帖不登记标题、
    // 不核读、不送付费识别；日期缺失、冲突或晚于核读时刻的行保留编号待免费核实，
    // 不用采集日期代替。
    const inWindow=validTime && date && withinWindow(date,today,days)
    const pending=!validTime || !date
    if (!inWindow && !pending) continue
    onTitle?.({...row,titleOrigin:'账号列表首行',...(pending?{dateConflict:true,mediaTime:undefined}:{})})
    if (!title || prefix.length<5) continue
    if (inWindow) {
      const mediaPriority=priority(text)
      // mediaPriority 只是核读顺序提示：弱信号帖子同样进入发现，不能被关键词挡在窗口外。
      rows.push({...row,...(mediaPriority!==undefined?{mediaPriority}:{})})
    } else rows.push({...row,dateConflict:true,mediaTime:undefined})
  }
  return rows
}

export function parseMediaPost(html,row,account) {
  checkAccount(account)
  const id=row?.url?.startsWith(root) && postPath.exec(row.url.slice(root.length))?.[1]
  if (!id || row.accountId!==account.id || row.source!==account.name || !row.date ||
      dateOf(row.mediaTime)!==row.date || !Number.isInteger(row.mediaLength) || row.mediaLength<5)
    throw Error('账号列表条目无效')
  const $=load(html)
  const main=$('.main-content')
  const author=main.children('.user-info')
  const meta=author.find('.user-meta')
  const cert=tidy(meta.clone().children('.pub-time').remove().end().text())
  if (main.length!==1 || author.length!==1 || author.find('.verified-badge.blue-v').length!==1 ||
      tidy(author.find('.username > span').text())!==account.name || cert!=='微博认证：'+account.cert)
    throw Error('原帖认证不符')
  if (tidy(meta.children('.pub-time').text())!==row.mediaTime.slice(2)) throw Error('原帖时间不符')
  const canonical=$('head link[rel="canonical"]')
  if (canonical.length!==1 || canonical.attr('href')!==row.url) throw Error('主链接不符')
  for (const [key,value] of Object.entries({contentid:id,url:row.url,author:account.name,
    time:row.mediaTime,published_time:row.mediaTime,'og:url':row.url})) {
    if ($('head meta[property="'+key+'"]').toArray().some(x=>$(x).attr('content')!==value))
      throw Error('原帖元数据不符')
  }
  // 不执行页面脚本。JSON-LD 的账号数字 ID 能区分同名作者及转发来源。
  const articles=[]
  for (const el of $('script[type="application/ld+json"]').toArray()) {
    let data
    try { data=JSON.parse($(el).html()) } catch { throw Error('原帖结构化信息无效') }
    const graph=Array.isArray(data?.['@graph'])?data['@graph']:[data]
    articles.push(...graph.filter(x=>x?.['@type']==='NewsArticle'))
  }
  const article=articles[0]
  if (articles.length!==1 || article.author?.url!=='https://weibo.com/u/'+account.id ||
      article.author.name!==account.name || article.datePublished!==row.mediaTime ||
      article.url!==row.url || article.mainEntityOfPage?.['@id']!==row.url)
    throw Error('原帖账号、时间或主链接不符')
  const content=main.children('.article-content')
  const paragraphs=content.children('p')
  if (content.length!==1 || !paragraphs.length || paragraphs.find('*').not('br').length)
    throw Error('原帖正文结构异常')
  paragraphs.find('br').replaceWith('\n')
  const body=paragraphs.toArray().flatMap(p=>$(p).text().split(/\r?\n/)).map(tidy).filter(Boolean).join('\n')
  if (!body) throw Error('原帖正文缺失')
  const title=headline(body) || body.split('\n')[0]
  const prefix=compact(body).slice(0,row.mediaLength)
  if (!title || !row.title || prefix.length!==row.mediaLength || digest(prefix)!==row.mediaDigest ||
      !(compact(title).startsWith(compact(row.title)) || compact(row.title).startsWith(compact(title))))
    throw Error('列表与原帖正文不符或正文无效')
  const identity=row.profile?{platform:'sina-media',profile:row.profile,url:row.url,digest:row.mediaDigest,
    author:{id:article.author.url.split('/').at(-1),enterprise:true,name:article.author.name,cert:account.cert}}:undefined
  return {title,body,date:row.date,...(identity?{identity}:{}),accountId:account.id,accountName:account.name,cert:account.cert}
}
