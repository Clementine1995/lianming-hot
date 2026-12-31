import { load } from 'cheerio'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { categorize, brandTrack } from './categorize.js'
import { splitBrandIp, inferBrandBeforeIp, reliablePair, PRODUCT_SUFFIX_RE } from './split.js'
import { canonicalBrand, canonicalIp, mentionsIp } from './dicts.js'
import { extractPeriod, extractPeriodFromBody, inferPhase } from './period.js'
import { verifyCollab } from './verify.js'
import { gallery, supplement } from './gallery.js'
import { articleGallery, localCoverMaterials } from './cover.js'
import { publicHtml, publicImage } from './imgcheck.js'
import { parseDigestIndex, parseDigestSection } from './digest.js'
import { recallSummary } from './recall.js'
import { parseNowre } from './nowre.js'
import { parseQQWeekly } from './qq-weekly.js'
import { platformFor } from './account-platforms.js'
import { extractGuide } from './guide.js'
import { pickDateContext, dateWithdrawn } from '../guide/date-evidence.js'

// 信源配置：加信源只改 sources.json，不改代码
const CONFIG = JSON.parse(readFileSync(new URL('../sources.json', import.meta.url), 'utf8'))
const { publishedAfterDays, fetch: fetchCfg, sources } = CONFIG
const MAX_AGE_MS = publishedAfterDays * 86400000
// 纯预告（upcoming 且无活动期）的独立窗口：比全局 publishedAfterDays 短，
// 避免「即将上线」这类无日期预告长期堆积。
const UPCOMING_NO_DATE_DAYS = 30

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36'
// 移动站（m.163.com 等）用桌面 UA 实测连接超时，按主机名选 UA
const UA_MOBILE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'
const uaFor = (url) => (/^https?:\/\/m\./.test(url) ? UA_MOBILE : UA)

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// 带重试 + 超时的抓取（失败按 attempt 递增退避，请求间由调用方限流）
// 按页面声明的字符集解码：门户站（pconline 等）仍是 GBK，当 UTF-8 读会整页乱码，
// 正文确证/活动期抽取/封面图全都白抓。
async function fetchHtml(url) {
  let lastErr
  for (let attempt = 0; attempt <= fetchCfg.retries; attempt++) {
    try {
      return await publicHtml(url,{agent:uaFor(url),timeout:fetchCfg.timeoutMs,follow:true})
    } catch (e) {
      lastErr = e
      if ([400,401,403,404,410,429].includes(e.status) || !publicImage(url)) break
      if (attempt < fetchCfg.retries) {
        await sleep(fetchCfg.retryDelayMs * (attempt + 1))
      }
    }
  }
  throw lastErr
}

// 详情页 HTML 的进程内缓存：正文确证、活动期补抽、封面图三处都要读同一篇原文，
// 不缓存就会对同一 url 抓三次（360 资讯连续约 10 次请求后开始限流）。
const htmlCache = new Map()
async function getHtml(url) {
  if (htmlCache.has(url)) return htmlCache.get(url)
  const html = await fetchHtml(url)
  htmlCache.set(url, html)
  return html
}

// 本地日期格式化（避免 toISOString 的 UTC 偏移导致日期差一天）
function fmtLocal(d) {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

// 确认列表相对时间所属的北京时间自然日，不依赖采集机系统时区。
const shanghaiDate=ms=>new Date(+ms + 8*3600000).toISOString().slice(0,10)
function parseDate(raw, now = new Date()) {
  const s = typeof raw==='string'?raw.trim():''
  if (!s) return null

  const absolute = (y,m,d) => {
    const value = new Date(+y,+m-1,+d)
    return value.getFullYear()===+y && value.getMonth()===+m-1 && value.getDate()===+d ? fmtLocal(value) : null
  }
  let m = s.match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?$/)
  if (m) return absolute(m[1],m[2],m[3])

  m = s.match(/^(昨天|前天|今天)\s*(?:\d{1,2}:\d{2}(?::\d{2})?)?$/)
  if (m) {
    return shanghaiDate(+now-({昨天:1,前天:2,今天:0})[m[1]]*86400000)
  }

  m = s.match(/^(\d{1,2})月(\d{1,2})日$/)
  if (m) return absolute(shanghaiDate(now).slice(0,4),m[1],m[2])

  // 相对时间（SocialBeta 常见：X分钟前 / X小时前 / X天前 / 刚刚）
  m = s.match(/^(\d{1,5})\s*(分钟|小时|天|周)前$/)
  if (m) return shanghaiDate(+now - +m[1] * ({分钟:60000,小时:3600000,天:86400000,周:604800000})[m[2]])
  m = s.match(/^(\d{1,3})\s*个?月前$/)
  if (m) {
    const d=new Date(+now+8*3600000)
    d.setUTCMonth(d.getUTCMonth()-Number(m[1]))
    return d.toISOString().slice(0,10)
  }
  if (s==='刚刚') return shanghaiDate(now)

  return null
}

// 「联名信 / 联名协议 / 联名声明」里的「联名」是文件文书，不是品牌合作——先从标题里抹掉再判信号
const FAKE_COLLAB_RE =
  /联名(信|协议|合同|声明|公告|函|书|邮件|请愿|上书|举报|投诉|诉讼|起诉|追讨|维权|倡议|签名)/

function isCollab(title) {
  const t = (title || '').replace(FAKE_COLLAB_RE, '')
  return /×|联名|联动|携手|梦幻联动|(?<![A-Za-z])IP(?![A-Za-z])|周边/.test(t)
}

// 约定 2「只收官方真实」此前只在自动化 prompt 里执行，本地脚本从未实现 → 这里补上。
// 注意 `未定(?!事件簿)`：否则会把游戏 IP《未定事件簿》整条误杀。
// 2026-12-08 追加「正谈/洽谈中/有意联动」：标题自述还在谈 = 未官宣，不收。
const RUMOR_RE =
  /传闻|网传|或将|疑似|据传|爆料|谣言|辟谣|有望|谍照|偷跑|暗示|尚未官宣|暂未确认|未定(?!事件簿)|正谈|洽谈中|有意联动|有意合作/

function isRumor(title) {
  return RUMOR_RE.test(title || '')
}

// 评论/盘点/八卦/闭店新闻：标题含「联动/周边」但不是联名公告。
// 游民星空改用 all 全站频道后这类噪声明显变多（"联动才是主业？瑞幸现在咖啡不咋地"），
// 它们违反「只收官方已确认」，必须挡掉。「周边」也会误命中邻周商户（"广场闭店 周边商户搬走"）。
// 2026-12-08 追加：新闻叙事（人事/纠纷/赛事进程）也会撞上「联名」二字，如
// "前总监:博塔弗戈员工曾被强迫签支持约翰-特克托的联名信"——由 FAKE_COLLAB_RE + isNewsStory 拦。
const NOISE_RE =
  /不咋地|也烂|太显眼|被改成|官方道歉|吐槽|盘点|回顾|评测|试玩|前瞻|详解|分析|为什么|凭什么|居然|竟然|离谱|炸裂|翻车|争议|风波|闭店|撤店|结业|关停|专利|特惠|促销|优惠券|干部|人事|任命|靠谱|购票平台|成功举办|隆重举行|圆满落幕|最爱|身材|丝袜|成人影星|大妈|油亮|如何评价|你怎么看|玩家热议|网友热议|评论区|冲上热搜|引发热议|吗？|呢？|？$|\?$|开箱|代购|炒疯|炒到|叫苦|手搓|丁字裤|娘化|同人|闲鱼|封禁|UP主|逆天|最贵|卖到|前总监|总监|主帅|主教练|教练组|管理层|员工|被强迫|强迫签|欠薪|罢训|抗议|起诉|被判|获刑|涉嫌|调查|回应|知情人|消息人士|媒体称|据悉|股权纠纷|纠纷|逼平|绝杀|逆转|输球|赢球|进球|红牌|乌龙|点球|降级|转会|续约|解约|球迷|裁判/

function isNoise(title) {
  return NOISE_RE.test(title || '')
}

// 引语式新闻标题（「某某:…」+ 叙述词）且没有「实体×实体」形态 → 判噪声。
// 真联名标题的 × 两侧是品牌/IP 名，不会是一整句叙述。
function isNewsStory(title) {
  const t = title || ''
  if (/[^\s：:，。！？、]{1,14}\s*×\s*[^\s：:，。！？、]{1,14}/.test(t)) return false
  return /[：:]/.test(t) && /被|曾|表示|称|回应|透露|坦言|直言|曝光|纠纷|员工|总监|教练|球员|俱乐部/.test(t)
}

const OVERSEAS_RE =
  /日本|韩国|美国|英国|法国|德国|意大利|西班牙|加拿大|澳大利亚|澳洲|新加坡|马来西亚|泰国|越南|菲律宾|印尼|印度|海外|欧美|全球|国际服|日服|韩服|美服|东南亚|港澳台|香港|澳门|台服|港服|繁体|外服/

// 产地/来源修饰语里的地名**不代表活动市场**：「韩国设计师品牌Woo Youngmi」是设计师国籍、
// 「郑州全球总部旗舰店」是门店级别，两者都在国内卖。判地区前先把这类修饰抹掉再匹配
// （与 FAKE_COLLAB_RE 先抹「联名信」再判联名信号同一手法）。
// 实测：不抹会把蜜雪冰城×盗墓笔记、Manner×Woo Youngmi 误判成 overseas。
const ORIGIN_ADJ_RE =
  /(?:日本|韩国|美国|英国|法国|德国|意大利|西班牙|加拿大|澳大利亚|澳洲|新加坡|马来西亚|泰国|越南|菲律宾|印尼|印度|海外|欧美|全球|国际)(?:的)?(?:设计师|品牌|动漫|动画|游戏|漫画|IP|艺术家|插画|工作室|团队|成员|队长|偶像|歌手|乐队|潮流|玩具|厂牌|公司|企业|总部|厂商|大厂|手游|二游|大作|经典|人气|知名)/g

function detectRegion(title) {
  return OVERSEAS_RE.test(String(title || '').replace(ORIGIN_ADJ_RE, '')) ? 'overseas' : 'cn'
}

// 采集层时效过滤。
// 旧版只看发文日，会把「早官宣、晚开售」和「长期联名」误杀。
// 新版：发文日在窗口内 **或** 活动还没结束 **或** 活动还没开始 → 都保留。
function isFresh(item, now) {
  const today = fmtLocal(now)
  if (item.end_date && item.end_date >= today) return true
  if (item.start_date && item.start_date >= today) return true
  if (!item.date) return true
  // 用本地零点解析，避免 new Date('YYYY-MM-DD') 按 UTC 解析造成的边界偏差
  const pub = new Date(`${item.date}T00:00:00`)
  // 纯预告（无活动期的 upcoming）用更短窗口；其余用全局 publishedAfterDays
  const isBareUpcoming = item.phase === 'upcoming' && !item.start_date && !item.end_date
  const windowDays = isBareUpcoming ? UPCOMING_NO_DATE_DAYS : publishedAfterDays
  return now - pub <= windowDays * 86400000
}

// 跨源去重指纹：同一联名被多家媒体报道时 url 不同，旧版只按 url 去重会留下重复条目，
// 白白吃掉展示层的条数额度。这里按「归一化标题」与「品牌+IP+开始日」二次合并。
function normTitle(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[\s《》「」『』【】\[\]（）()·・.,，。!！?？:：;；|｜\-—~～"'’”“]/g, '')
}

function pairKey(it) {
  return [normTitle(canonicalBrand(it.brand)), normTitle(canonicalIp(it.ip_name))].sort().join('|')
}

// 同对实体不等于同一商品。补充源只自动合并同日同题，近日期异题交给待审。
export function nearbyPair(it, rows) {
  if (!it.brand || !it.ip_name || !it.date) return
  const key = pairKey(it)
  return rows.find(x => x.date && Math.abs(Date.parse(x.date) - Date.parse(it.date)) <= 14 * 86400000
    && x.brand && x.ip_name && pairKey(x) === key)
}

function fingerprint(it) {
  // 纯周边上新（标题无联名分隔符）每条是独立商品，不按 pair 合并，保留 t:
  if (it.brand && it.ip_name && /×|(?<![A-Za-z])[xX](?![A-Za-z])|[&＆](?![A-Za-z])|携手|联动|联名/.test(it.title)) {
    // 品牌/IP 排序后拼接：媒体标题常把双方写反（"原神联动小米" vs "小米×原神"）
    // 先过一遍别名归一（柯南 → 名侦探柯南、EVA → 新世纪福音战士），否则同一事件的两种写法指纹不同、合并不了
    const pair = pairKey(it)
    if (it.start_date) return `bis:${pair}|${it.start_date}`
    // 无活动期时退「品牌+IP+发文年月」：同月官宣的同一事件跨源合并，不同月波次不混
    if (it.date) return `bi:${pair}|${it.date.slice(0, 7)}`
    // 发文日也缺失时不能退 `bi:pair|`：同品牌×同 IP 的无日期事件（不同波次/不同商品）会被并成一条，
    // 写库时撞 uq_collabs_fingerprint 导致整批 INSERT 失败 → 退 t:
  }
  return `t:${normTitle(it.title)}`
}

// 字段完整度打分：合并时保留信息更全的那条
function completeness(it) {
  let n = 0
  if (it.brand) n += 2
  if (it.ip_name) n += 2
  if (it.date) n += 1
  if (it.start_date) n += 2
  if (it.end_date) n += 1
  if (it.product) n += 1
  return n
}

// search（360 资讯）：.res-list 容器，a[title] 是完整标题（避开 <em> 高亮残片），
// span.time 是发布时间（相对/绝对都走 parseDate），p.summary 是摘要（供正文补抽免抓原文）。
export function parseSearch(html, source, now, onTitle) {
  const $ = load(html)
  const items = []
  $('.res-list').each((_, el) => {
    const $el = $(el)
    const $a = $el.find('a[href]').first()
    const title = ($a.attr('title') || $a.find('h3').text() || '').trim()
    const url = $a.attr('href') || ''
    const dateRaw = $el.find('span.time').first().text().trim()
    const snippet = $el.find('p.summary').first().text().trim()
    onTitle?.({url,title,date:parseDate(dateRaw,now)})
    if (title && url && /^https?:/.test(url)) {
      items.push({
        title,
        url,
        dateRaw,
        date: parseDate(dateRaw, now),
        tags: [],
        snippet,
        source,
        category: categorize(source, title),
        region: detectRegion(title),
      })
    }
  })
  return items
}

function parseSocialBeta(html, source, now, onTitle) {
  const $ = load(html)
  const items = []
  $('.tit a').each((_, el) => {
    const $a = $(el)
    const title = $a.text().trim()
    const url = $a.attr('href') || ''
    const $con = $a.closest('.con').length ? $a.closest('.con') : $a.closest('li')
    const dateRaw = $con.find('.date').text().trim()
    onTitle?.({url,title,date:parseDate(dateRaw,now)})
    const tags = $con
      .find('.tag a')
      .map((__, t) => $(t).text().trim())
      .get()
    if (title && url) {
      items.push({
        title,
        url,
        dateRaw,
        date: parseDate(dateRaw,now),
        tags,
        source,
        category: categorize(source, title),
        region: detectRegion(title),
      })
    }
  })
  return items
}

function parseGamersky(html, source, now, onTitle) {
  const $ = load(html)
  const items = []
  $('.t2').each((_, el) => {
    const $t2 = $(el)
    const $a = $t2.find('a').first()
    const title = $a.text().trim()
    const url = $a.attr('href') || ''
    const dateRaw = $t2.closest('li').find('.time').text().trim()
    onTitle?.({url,title,date:parseDate(dateRaw,now)})
    if (title && url && /\/(?:news|hardware)\//.test(url)) {
      items.push({
        title,
        url,
        dateRaw,
        date: parseDate(dateRaw,now),
        tags: [],
        source,
        category: categorize(source, title),
        region: detectRegion(title),
      })
    }
  })
  return items
}

// 只拼接当前站同源相对路径，避免绝对地址二次拼接、协议相对外链和伪造站点。
function siteLink(path,origin) {
  if (!path || /[\\\s#?]|%(?:2e|2f|25|5c)|(?:^|\/)\.{1,2}\//i.test(path) || !URL.canParse(path,origin)) return ''
  const u=new URL(path,origin)
  return u.origin===origin && publicImage(u.href) ? u.href : ''
}

// 游研社列表仅有最新回复日。实际发文日须从正文解析，禁止把回复日期当作报道日期。
function parseYystv(html, source, onTitle) {
  const $ = load(html)
  const items = []
  $('a.news-item-text').each((_, el) => {
    const $a = $(el)
    const title = $a.text().trim().split('\n')[0].trim()
    const url = siteLink($a.attr('href'),'https://www.yystv.cn')
    const infoText = $a.closest('.news-item').find('[class*=latest-info]').first().text().trim()
    const dateRaw = (infoText.match(/\d{4}-\d{2}-\d{2}/) || [''])[0]
    onTitle?.({url,title,date:null})
    if (title && url && /上新|周边|授权|联名|联动/.test(title)) {
      items.push({
        title,
        url,
        dateRaw,
        date: null,
        tags: [],
        source,
        category: categorize(source, title),
        region: detectRegion(title),
      })
    }
  })
  return items
}

// 游研社单篇页的正文在一行 JSON 常量中。只反序列化当前文章，不执行脚本、不读评论区。
export function parseYystvArticle(html,url) {
  const id=new URL(url).pathname.match(/^\/n\/(\d+)$/)?.[1]
  if (!id) throw Error('主链接不符')
  const $=load(html)
  for (const script of $('script').toArray()) {
    for (const line of $(script).text().split('\n')) {
      const found=line.match(/^\s*const\s+data\s*=\s*(\{.*\})\s*;?\s*$/)
      if (!found) continue
      const data=JSON.parse(found[1])
      if (String(data.id)!==id || ![0,'0'].includes(data.delflag)) throw Error('主链接不符')
      if (typeof data.title!=='string' || typeof data.text!=='string') break
      return {title:data.title.trim(),body:data.text.trim(),date:parseDate(data.createtime)}
    }
  }
  const root=$('.article-section').first()
  root.find('script,style,iframe,aside,.comment,.recommend').remove()
  const body=root.find('.news-content').first().text().trim()
  const date=parseDate(root.find('.news-info-createtime').first().text())
  return {body:body.includes('{{')?'':body,date}
}

// 新创华「品牌授权」列表：<a href=".../pageView/catid/18/id/xxx/ip/N.html"> 内
// 标题 div.l_hdlbz（"海外消息 | 名侦探柯南 × Bellemaison"）、日期 div.l_sjzh（"2026年11月27日"）
/**
 * 新创华标题的 brand/ip（纯函数，parseScla 与测试共用）。
 * 含「×/联动/联名/携手/&」用 splitBrandIp 拆；否则是纯周边上新，IP=当前频道 IP 名。
 * 拆完再按频道 IP 校一次方向：splitBrandIp 的查表校正只认词表里的角色，而频道 IP 一定在表里，
 * 但标题常写缩写（频道「名侦探柯南」/ 标题「柯南」），所以这里用 mentionsIp 兜一层。
 */
export function resolveSclaPair(title, ipName = '') {
  let brand = ''
  let ip_name = ''
  if (/×|(?<![A-Za-z])[xX](?![A-Za-z])|[&＆]|联动|联名|携手/.test(title)) {
    const r = splitBrandIp(title)
    brand = r.brand
    ip_name = r.ip_name
    // 新创华标题常把 IP 写在左边（"假面骑士×布鲁可" → brand=假面骑士 / ip=布鲁可）。
    // 标题里出现频道 IP 就以它为准，另一侧当品牌；另一侧只是产品后缀则视为没有品牌方。
    if (ipName && mentionsIp(title, ipName) && mentionsIp(brand, ipName) && !mentionsIp(ip_name, ipName)) {
      const other = PRODUCT_SUFFIX_RE.test(ip_name) ? '' : ip_name
      ip_name = ipName
      brand = other
    }
  } else {
    ip_name = ipName
    // 纯周边上新标题里 IP 名前面往往就是厂牌（"怡芽面包超人营养杯面" → 怡芽）
    brand = inferBrandBeforeIp(title, ipName)
  }
  return { brand: canonicalBrand(brand), ip_name: canonicalIp(ip_name) }
}

export function parseScla(html, source, ipName = '', region = 'cn', news = false, onTitle) {
  const $ = load(html)
  const items = []
  $(news ? 'a[href*="pageView/catid/16/id/"]' : 'a[href*="pageView/catid/18/id/"]').each((_, el) => {
    const $a = $(el)
    const rawTitle = $a.find(news ? '.l_wena' : '.l_hdlbz').first().text().trim()
    if (!rawTitle) {onTitle?.({url:$a.attr('href'),title:''});return}
    // 清洗前缀（兼容「海外消息 |」「【海外消息】」「国内新品」等格式）
    const title = rawTitle
      .replace(/^【?\s*(国内消息|海外消息|国内新品|海外新品)\s*】?\s*[丨|｜:：]?\s*/, '')
      .trim()
    const url = siteLink($a.attr('href'),'https://www.scla.com.cn')
    const dateRaw = $a.find(news ? '.l_wenb' : '.l_sjzh').first().text().trim()
    // 列表缩略图用于核对图片公告，不能等到旧实体判断之后再保留。
    const imgSrc = $a.find('img[src*="uploadfile"]').first().attr('src') || ''
    const image_url = siteLink(imgSrc,'https://www.scla.com.cn')
    onTitle?.({url,title,date:parseDate(dateRaw),region:news?detectRegion(rawTitle):region,
      ...(news && image_url?{image_url}:{})})
    const { brand, ip_name } = resolveSclaPair(title, ipName)
    // 品牌动态还混有展会、公司新闻。只收本频道明示双方的合作。
    if (news && (!parseDate(dateRaw) || !brand || !mentionsIp(ip_name, ipName)
      || !/×|\s[xX]\s|联名|联动|携手/.test(title))) return
    if (title && url) {
      items.push({
        title,
        url,
        dateRaw,
        date: parseDate(dateRaw),
        tags: [],
        source,
        category: categorize(source, title, brand, ip_name),
        region: news ? detectRegion(rawTitle) : region,
        brand,
        ip_name,
        image_url,
      })
    }
  })
  return items
}

// 补充源按入口隔离，避免一个标签或 IP 频道超时丢掉其余结果。
export async function collectSupplementEntries(source, stat, read = fetchHtml, delayMs = fetchCfg.delayMs, now = new Date(), onTitle) {
  const news = source.type === 'scla-news'
  const entries = news ? source.ips || sources.find(s => s.type === 'scla').ips : new Set(source.tags)
  const items = []
  stat.entries = []
  for (const entry of entries) {
    const name = news ? entry.name : entry
    const url = news ? source.urlTemplate.replace('{ip}', entry.id)
      : source.urlTemplate.replace('{tag}', encodeURIComponent(name))
    const label = source.name + '·' + name
    const detail = { name, raw: 0, kept: 0, error: null }
    stat.entries.push(detail)
    try {
      const html = await read(url)
      const batch = news ? parseScla(html, label, name, 'cn', true, onTitle) : parseSocialBeta(html, label, now, onTitle)
      detail.raw = batch.length
      items.push(...batch)
    } catch (e) {
      detail.error = /^(?:HTTP \d{3}|超时)$/.test(e.message) ? e.message : '列表读取失败'
    }
    if (delayMs) await sleep(delayMs)
  }
  if (stat.entries.length && stat.entries.every(e => e.error)) {
    throw new Error('全部入口抓取失败：' + stat.entries[0].error)
  }
  return items
}

export function sourceCoverage(stat, result) {
  const kept = result.filter(x => x.sourceId === stat.id)
  const summary = { ...stat, kept: kept.length }
  if (stat.entries) summary.entries = stat.entries.map(entry => ({
    ...entry, kept: kept.filter(x => x.source === stat.name + '·' + entry.name).length,
  }))
  return summary
}

export async function collectSource(source, now, stat, options={}) {
  const read=options.read || fetchHtml
  const page=options.read || getHtml
  const delay=options.delayMs ?? source.delayMs ?? fetchCfg.delayMs
  let attempted=0
  // 单个频道、关键词或周刊失败不抹掉前面已读结果。报告仅保留入口序号及脱敏原因。
  const entry=async fn=>{
    const index=++attempted
    try {return await fn()}
    catch(e) {
      const reason=/^HTTP \d{3}$/.test(e.message)?e.message:'读取或解析失败'
      ;(stat.failures??=[]).push({index,reason})
      return []
    } finally {
      if (delay) await sleep(delay)
    }
  }
  const result=items=>{
    if (attempted && stat.failures?.length===attempted) throw Error('全部入口抓取失败')
    return items
  }
  const platform=platformFor(source)
  if (platform) {
    const items=[]
    stat.accounts=[]
    for (const account of source.accounts) {
      // 逐账号记录窗口内列表行数与最早可见日期：首屏有内容不等于覆盖完整窗口，
      // 日报据此单独列出「可见最早日期晚于窗口起点」的高频账号缺口。
      let listed=0,earliest
      const rows=await entry(async()=>{
        const html=await read(platform.profileUrl(account.id))
        return platform.parseList(html,account,now,source.freshnessDays,t=>{
          if (!t.reason && t.accountId===account.id) {
            listed++
            if (t.date && (!earliest || t.date<earliest)) earliest=t.date
          }
          options.onTitle?.(t)
        })
      })
      stat.accounts.push({id:account.id,candidates:rows.length,listed,
        ...(earliest?{earliest}:{}),failed:stat.failures?.at(-1)?.index===attempted})
      items.push(...rows)
    }
    return result(items)
  }
  if (source.type === 'qq-weekly') {
    const items = []
    for (const url of new Set(source.issues)) {
      const batch = await entry(async()=>{
        let html
        try { html=await page(url) }
        catch (e) { options.onTitle?.({url,reason:'周刊读取失败，无标题'});throw e }
        const $=load(html)
        const title=$('title').first().text().trim() || $('h1').first().text().trim() ||
          $('.rich_media_content').first().find('p,h3').first().text().trim()
        const date=$('.media-meta span').first().text().trim().slice(0,10)
        options.onTitle?.({url,title,date})
        options.onIssue?.(url,html)
        const rows=parseQQWeekly(html, url, source.name)
        if (!rows.length && !$('.rich_media_content').length) throw new Error('周刊正文缺失')
        return rows
      })
      items.push(...batch)
    }
    return result(items)
  }
  if (source.type === 'nowre') {
    return parseNowre(await read(source.url), source.name, options.onTitle)
  }
  if (source.type === 'scla-news' || source.type === 'socialbeta-scenes') {
    return collectSupplementEntries(source,stat,read,delay,now,options.onTitle)
  }
  // digest：盘点文，**一篇文章 = N 条联名**（与其它源的「一篇文章 = 一条」根本不同）。
  // 账号页内嵌 JSON 自动发现期次 → 只解析「联名」小节 → 每条走既有 enrich 管线。
  // 治的是信源覆盖缺口：茶咖联名的真实载体是周刊盘点，标题不含「联名」，按标题搜永远搜不到。
  if (source.type === 'digest') {
    const items = []
    const indexHtml = await read(source.url)
    const issues = parseDigestIndex(indexHtml, {
      onTitle: options.onTitle,
      titleRe: new RegExp(source.titlePattern || '联名|大事件'),
      limit: source.maxIssues || 3,
    })
    const sectionRe = new RegExp(source.sectionPattern || '联名')
    for (const art of issues) {
      const secs = await entry(async()=>{
        if (!/^https:\/\/m\.163\.com\/dy\/article\/[A-Z0-9]{12,24}\.html$/.test(art.url))
          throw Error('周刊路径异常')
        const html=await page(art.url)
        // 日采返回已核实并清洗的条目。空数组也须沿用，避免错页或敏感正文再次进入发现队列。
        const checked = options.onIssue?.(art.url,html)
        return Array.isArray(checked) ? checked : parseDigestSection(html, { sectionRe })
      })
      for (const s of secs) {
        items.push({
          title: s.pair,
          // 同一期多条：用文章 URL + 序号锚点保证唯一（约定 22 已有此口径）
          url: `${art.url}#d${s.n}`,
          dateRaw: art.date,
          date: art.date || null,
          tags: [],
          source: `${source.name}·${art.date || art.docid}`,
          // desc 当成 snippet：短文本、无侧栏噪声，活动期直接走既有 snippet 补抽路径
          snippet: s.desc,
          // 保留条目编号、原句和拆分出的合作双方，供后续独立原文查找和逐条溯源。
          itemNo: s.n,
          quote: s.quote,
          digestBrand: s.brand,
          digestPartner: s.partner,
          category: categorize(source.name, s.pair),
          // 地区要看描述（「霸王茶姬（新加坡）」「在韩国、新加坡…市场上线」），只看标题会漏
          region: detectRegion(`${s.pair} ${s.desc}`),
        })
      }
    }
    return result(items)
  }
  // scla：新创华授权动态，遍历所有 IP × tabs（1=国内, 2=海外）× 分页（每页 9 条）
  if (source.type === 'scla') {
    const items = []
    const ips = source.ips || []
    const tabs = source.tabs || [1, 2]
    const maxPages = source.maxPages || 1
    for (const ip of ips) {
      for (const tab of tabs) {
        for (let page = 1; page <= maxPages; page++) {
          const url = source.urlTemplate
            .replace('{ip}', ip.id)
            .replace('{tab}', tab)
            .replace('{page}', page)
          const label=source.name+'·'+ip.name+'·'+(tab===1?'国内':'海外')
          const pageItems=await entry(async()=>parseScla(await read(url),label,ip.name,tab===1?'cn':'overseas',false,options.onTitle))
          items.push(...pageItems)
          if (pageItems.length < 9) break // 不足一页说明到底了
        }
      }
    }
    return result(items)
  }
  if (source.type === 'gamersky') {
    const items = []
    // channels：旧版只搜 shouyou（手游），漏掉网游/单机/主机/硬件联名。
    // all 是全站频道，能抓到「致态×影之刃零」「迪锐克斯×切尔诺贝利之心」这类条目。
    const channels = source.channels || ['shouyou']
    for (const ch of channels) {
      for (const kw of source.keywords) {
        for (let page = 1; page <= fetchCfg.maxPages; page++) {
          const url = source.urlTemplate
            .replace('{channel}', ch)
            .replace('{keyword}', encodeURIComponent(kw))
            .replace('{page}', page)
          const pageItems=await entry(async()=>parseGamersky(await read(url),source.name+'·'+kw,now,options.onTitle))
          items.push(...pageItems)
          if (pageItems.length < 30) break // 不足一页说明到底了
        }
      }
    }
    return result(items)
  }
  // search：引擎侧时间参数不可靠，时效靠客户端解析 span.time 硬过滤；无时间戳的卡片（广告等）直接丢
  if (source.type === 'search') {
    const items = []
    const windowMs = (source.freshnessDays || 7) * 86400000
    for (const kw of source.keywords) {
      const url = source.urlTemplate.replace('{keyword}', encodeURIComponent(kw))
      // 360 的 pn 分页实测不可靠（pn=2 返回去年旧闻），每词只取时间排序首页 10 条
      const rows=await entry(async()=>parseSearch(await read(url),source.name+'·'+kw,now,options.onTitle))
      items.push(...rows.filter(it=>it.date && it.date<=shanghaiDate(now) &&
        Date.parse(shanghaiDate(now))-Date.parse(it.date)<=windowMs))
    }
    return result(items)
  }
  // yystv：单页无分页
  if (source.type === 'yystv') {
    const html = await read(source.url)
    const items = parseYystv(html, source.name, options.onTitle)
    if (delay) await sleep(delay)
    return items
  }
  if (source.type!=='socialbeta') throw Error('未知信源类型')
  // socialbeta：单页无分页（已验证 ?page= / ?p= / /page/N 全部返回同一批，索引页 30 条、标签页 20 条）
  const html = await read(source.url)
  const items = parseSocialBeta(html, source.name,now,options.onTitle)
  if (delay) await sleep(delay)
  return items
}

async function main() {
  const now = new Date()
  const all = []
  const sourceStats = []

  for (const source of sources) {
    // 品牌帖子必须按日采路径核对账号、认证和原帖，旧版离线列表不直接接收。
    if (platformFor(source)) continue
    console.log(`抓取 ${source.name} ...`)
    const stat = { id: source.id, name: source.name, type: source.type, raw: 0, error: null }
    try {
      const items = await collectSource(source, now, stat)
      stat.raw = items.length
      console.log(`  -> 原始 ${items.length} 条`)
      all.push(...items.map((it) => ({ ...it, sourceId: source.id })))
    } catch (e) {
      // 单源失败不再拖垮整轮采集，失败信息进覆盖度报告供采集看板显示
      stat.error = String(e && e.message ? e.message : e)
      console.error(`  !! 抓取失败：${stat.error}`)
    }
    sourceStats.push(stat)
  }

  // 信源分级（sources.json 的 tier，缺省 trusted）：
  //   trusted  —— SocialBeta / 新创华 / 游研社这类整站就是联名或授权内容的源，标题过词形即可入库；
  //   discovery —— 游民星空搜索、360 资讯搜索这类「按关键词搜全网」的源，命中「联名」二字的绝大多数
  //                不是品牌合作。它们只当线索，必须抓原文确证（见 verify.js），确证不了进待审队列。
  const typeOf = Object.fromEntries(sources.map((s) => [s.id, s.type]))
  const tierOf = Object.fromEntries(sources.map((s) => [s.id, s.tier || 'trusted']))
  const yystvBodies=new Map()
  for (const it of all.filter(x=>typeOf[x.sourceId]==='yystv')) {
    try {
      const doc=parseYystvArticle(await getHtml(it.url),it.url)
      if (!doc.body || !doc.date || doc.date>fmtLocal(now)) continue
      yystvBodies.set(it.url,doc.body)
      it.date=doc.date
      it.title=doc.title || it.title
    } catch { /* 缺失或文章不符，留待核验 */ }
    finally { await sleep(fetchCfg.delayMs) }
  }

  // 补活动期 + 阶段 + 品牌赛道（在过滤前做，isFresh 需要活动期）
  for (const it of all) {
    if (['nowre', 'qq-weekly'].includes(typeOf[it.sourceId])) {
      it.brand = canonicalBrand(it.brand)
      it.ip_name = canonicalIp(it.ip_name)
      it.pairOk = !!it.brand && !!it.ip_name && it.brand !== it.ip_name
    } else if (!it.source.includes('新创华')) {
      // discovery 源额外过一道实体可信度闸：拆出来的是描述词（「做工精美」「周边贵出天际」）就回退到
      // 标题里的《》名；仍不可信则 pairOk=false，后面进待审队列——脏 IP 名会直接污染 IP 图谱。
      // digest 同样要过这道闸：盘点文的「品牌×IP」是编辑手写的，会带描述前缀
      // （「Manner × 韩国设计师品牌Woo Youngmi」），trusted 只免正文确证、不免实体质量闸。
      const pair = tierOf[it.sourceId] === 'discovery' || typeOf[it.sourceId] === 'digest'
        ? reliablePair(it.title)
        : { ...splitBrandIp(it.title), ok: true }
      it.brand = pair.brand
      it.ip_name = pair.ip_name
      it.pairOk = pair.ok
    } else {
      it.pairOk = true
    }
    const p = extractPeriod(it.title, it.date)
    it.start_date = p.start_date
    it.end_date = p.end_date
    it.date_source = p.date_source
    it.phase = inferPhase(it.title)
    // 标题已明说「现已发售/正式上线」但没写日期时，用发文日作为开始日的保守下界。
    // 这是推断而非事实，date_source 里标清楚，前端与「待补全」队列都按推断处理。
    // startInferred 标记它：正文补抽时**允许用正文里明写的日期覆盖它**——
    // 2026-12-09 修的老 bug：这条推断跑在正文补抽之前，而补抽队列按 !start_date 过滤，
    // 于是标题带「上线/开售」的条目永远进不了正文补抽（实测 30 条标注里 5 条错值都是它）。
    it.startInferred = false
    if (!it.start_date && it.phase === 'live' && it.date) {
      it.start_date = it.date
      it.date_source = '发文日推断（标题称已在售）'
      it.startInferred = true
    }
    it.brand_track = brandTrack(it.brand, it.title)
    it.category = categorize(it.source, it.title, it.brand, it.ip_name)
    // collab_type：品牌×IP 双方都有 = collab；只有 IP、没有品牌方 = licensing（授权动态，前端打标签并排序靠后）
    it.collab_type = it.brand ? 'collab' : 'licensing'
  }

  // 正文确证：discovery 源的候选抓原文验「是不是官方合作公告」（见 verify.js）。
  // 只对「过了时效 + url 去重、真的要入库」的条目确证——放在过滤主循环里、时效之后，
  // 否则过期旧闻会把确证额度吃光（本轮实测 150 条额度有 123 条是被过期条目占掉的）。
  const titleOk = (it) =>
    !isRumor(it.title) && !isNoise(it.title) && !isNewsStory(it.title) && (isCollab(it.title) || it.source.includes('新创华'))
  const extraMedia = { nowre: '.info-common-cont', 'socialbeta-scenes': '.content' }
  const recent = it => it.date && it.date <= fmtLocal(now) && now - Date.parse(it.date) <= 30 * 86400000
  const VERIFY_SEL = { gamersky: '.Mid2L_con', ...extraMedia }
  const VERIFY_MAX = 300
  let verifyFetched = 0
  const ensureVerified = async (it) => {
    if (it.verify) return it.verify.pass
    if (!it.pairOk) {
      it.verify = { pass: false, score: 0, reasons: ['标题拆不出可信的品牌/IP 名'] }
      return false
    }
    if (verifyFetched >= VERIFY_MAX) {
      it.verify = { pass: false, score: 0, reasons: ['本轮确证额度用尽'] }
      return false
    }
    verifyFetched++
    try {
      const $ = load(await getHtml(it.url))
      const sel = VERIFY_SEL[typeOf[it.sourceId]]
      let body = sel ? $(sel).first().text() : ''
      if (typeOf[it.sourceId] === 'nowre' && /中国大陆|中国内地|国行/.test(body)) it.region = 'cn'
      // 游民星空「重定向页」正文只有 1.5KB 空壳，真内容在 data-link 指向的 club 活动页
      const strict = extraMedia[typeOf[it.sourceId]]
      const link = body.trim() || strict ? '' : $('[data-link]').first().attr('data-link')
      if (!body.trim() && !strict) {
        // 门户文章没有固定正文容器；整页文本会带导航噪声，但确证只看「IP 是否出现 + 有无商业/官方语境」，够用
        $('script,style,noscript').remove()
        body = $('body').text()
      }
      if (link && /^https?:\/\//.test(link)) {
        const $2 = load(await getHtml(link))
        $2('script,style,noscript').remove()
        const alt = $2('body').text()
        if (alt.trim().length > body.trim().length) body = alt
      }
      it.verify = verifyCollab({ title: it.title, brand: it.brand, ip_name: it.ip_name, body }, !!strict)
      if (strict && it.verify.pass && (!it.brand || !it.ip_name || it.verify.score < 5 || isRumor(body))) {
        it.verify.pass = false
        it.verify.reasons.push('新增媒体需正文同时出现双方、商业动作和正式发布措辞')
      }
    } catch (e) {
      it.verify = { pass: false, score: 0, reasons: [`原文抓取失败：${e.message}`] }
    }
    await sleep(fetchCfg.delayMs)
    return it.verify.pass
  }

  // 正文补抽：标题没写开售日的条目再抓一次原文，从正文容器抽活动期。
  // url 级缓存 + 每轮上限：首轮补最近的缺日期条目，之后只抓新增/未缓存的，不全量重抓。
  const BODY_SEL = { socialbeta: '.content', gamersky: '.Mid2L_con', scla: '.l_bianjqbox', yystv: '.news-wrapper', ...extraMedia }
  const BODY_MAX = 200
  const cachePath = new URL('../data/period-cache.json', import.meta.url)
  let periodCache = {}
  try { periodCache = JSON.parse(readFileSync(cachePath, 'utf8')) } catch { /* 首轮无缓存 */ }
  let bodyFilled = 0
  // 正文里**明写**的日期可以覆盖「标题称已在售 → 发文日」这条推断（startInferred），
  // 但正文自己的「在售措辞兜底」不算——那和推断是同一个值，覆盖只会把 date_source 搅乱。
  const applyBody = (it, p) => {
    let hit = false
    const bodyInferred = /在售措辞/.test(p.date_source || '')
    if (p.start_date && (!it.start_date || (it.startInferred && !bodyInferred))) {
      it.start_date = p.start_date
      it.startInferred = false
      hit = true
    }
    if (!it.end_date && p.end_date) { it.end_date = p.end_date; hit = true }
    if (hit) { if (p.date_source) it.date_source = p.date_source; bodyFilled++ }
  }
  // search / digest 源：snippet 是短文本、无侧栏噪声，直接跑正文补抽，不抓原文也不占 BODY_MAX 额度。
  // digest 的 snippet 是盘点文里该条的描述（「12月1日联名在中国内地正式开卖…」），活动期就写在里面。
  for (const it of all) {
    const ty = typeOf[it.sourceId]
    if ((ty === 'search' || ty === 'digest') && (!it.start_date || it.startInferred) && it.snippet) {
      applyBody(it, extractPeriodFromBody(it.snippet, it.date, { title: it.title }))
    }
  }
  // 补抽队列：完全没有开始日的排前面，其次是「只有推断值」的（正文可能有明写日期），再按发文日新的优先
  const pending = all
    .filter(it => !extraMedia[typeOf[it.sourceId]] || recent(it))
    .filter((it) => (!it.start_date || it.startInferred) && BODY_SEL[typeOf[it.sourceId]])
    .filter(titleOk)
    .sort((a, b) => (a.start_date ? 1 : 0) - (b.start_date ? 1 : 0) || (b.date || '').localeCompare(a.date || ''))
  let bodyFetched = 0
  for (const it of pending) {
    if (typeOf[it.sourceId]==='yystv') {
      const body=yystvBodies.get(it.url)
      if (body) applyBody(it,extractPeriodFromBody(body,it.date,{title:it.title}))
      continue
    }
    const cached = periodCache[it.url]
    if (cached) { applyBody(it, cached); continue }
    if (bodyFetched >= BODY_MAX) continue
    bodyFetched++
    let p = { start_date: null, end_date: null, date_source: '' }
    let ok = false
    try {
      const html = await getHtml(it.url)
      const body = load(html)(BODY_SEL[typeOf[it.sourceId]]).first().text()
      if (body.trim()) p = extractPeriodFromBody(body, it.date, { title: it.title })
      ok = true
    } catch (e) {
      console.error(`  !! 正文抓取失败 ${it.url}：${e.message}`)
    }
    // 抓取失败不缓存，下轮重试；正文为空缓存空结果，避免每轮重抓
    if (ok) periodCache[it.url] = { ...p, at: fmtLocal(now) }
    applyBody(it, p)
    await sleep(fetchCfg.delayMs)
  }

  // inferPhase 只看标题措辞（"1月5日开启预售" 里的「开启预售」会被判成 live），
  // 但 start_date 落在未来就说明还没开卖，必须是 upcoming。
  const today = fmtLocal(now)
  for (const it of all) {
    if (it.start_date && it.start_date > today) it.phase = 'upcoming'
    delete it.startInferred // 只是补抽阶段的内部标记，不写进 data/ 与云库
  }

  const counts = { raw: all.length, rumor: 0, noise: 0, news: 0, notCollab: 0, badPair: 0, unverified: 0, stale: 0, dupUrl: 0, dupFingerprint: 0 }
  const byUrl = new Set()
  const supplements = { same: 0, ambiguous: 0, leads: [] }
  const byFp = new Map()
  const mergedReports = new Map()
  const result = []
  const queued = []

  for (const it of all) {
    const type = typeOf[it.sourceId]
    const extra = type === 'scla-news' || extraMedia[type] || type === 'qq-weekly'
    if (extra && (!recent(it) || (it.end_date && it.end_date < today))) { counts.stale++; continue }
    if (isRumor(it.title)) { counts.rumor++; continue }
    if (isNoise(it.title)) { counts.noise++; continue }
    if (isNewsStory(it.title)) { counts.news++; continue }
    if (!(isCollab(it.title) || it.source.includes('新创华'))) { counts.notCollab++; continue }
    // digest 是可信信源（整节就是编辑筛过的联名清单），不走 discovery 的正文确证/待审队列，
    // 但实体质量闸仍要过：拆不出可信品牌/IP 就不入库，否则脏 IP 名直接污染 IP 图谱。
    if (typeOf[it.sourceId] === 'digest' && !it.pairOk) { counts.badPair++; continue }
    if (!isFresh(it, now)) { counts.stale++; continue }
    if (byUrl.has(it.url)) { counts.dupUrl++; continue }
    byUrl.add(it.url)
    if (type==='yystv' && !yystvBodies.has(it.url)) {
      it.verify={score:0,reasons:['游研社主文或发布日期待核']}
      counts.unverified++
      queued.push(it)
      continue
    }
    if (tierOf[it.sourceId] === 'review') {
      const match = nearbyPair(it, result)
      supplements.leads.push({ title: it.title, url: it.url, possibleMatch: match?.url || null })
      if (!match) {
        it.verify = { score: 0, reasons: ['周刊线索，等待独立官方证据'] }
        queued.push(it)
      }
      continue
    }
    // discovery 源没通过正文确证的：不入库，进待审队列（data/review-queue.json → 本地预览的采集台可一键采纳）
    if (tierOf[it.sourceId] === 'discovery' && !(await ensureVerified(it))) {
      counts.unverified++
      queued.push(it)
      continue
    }

    const fp = fingerprint(it)
    if (extra) {
      const match = byFp.get(fp) || nearbyPair(it, result)
      if (match) {
        if (match.date === it.date && normTitle(match.title) === normTitle(it.title)) {
          mergedReports.set(it.url,it)
          match.also_urls = [...new Set([...(match.also_urls || []), it.url])]
          match.also_sources = [...new Set([...(match.also_sources || []), it.source])]
          supplements.same++
        } else {
          it.verify = { score: 0, reasons: ['同一合作方，需确认商品及波次：' + match.url] }
          supplements.ambiguous++
          queued.push(it)
        }
        continue
      }
    }
    const prev = byFp.get(fp)
    if (prev) {
      counts.dupFingerprint++
      // 合并：保留字段更全的一条，另一条的 url/source 挂到 also 上，不丢溯源
      const keep = completeness(it) > completeness(prev) ? it : prev
      const drop = keep === it ? prev : it
      mergedReports.set(drop.url,drop)
      keep.also_urls = [...new Set([...(keep.also_urls || []), drop.url, ...(drop.also_urls || [])])]
      keep.also_sources = [...new Set([...(keep.also_sources || []), drop.source, ...(drop.also_sources || [])])]
      if (keep === it) {
        const i = result.indexOf(prev)
        if (i >= 0) result[i] = keep
        byFp.set(fp, keep)
      }
      continue
    }
    byFp.set(fp, it)
    result.push(it)
  }

  result.sort((a, b) => (b.date || '').localeCompare(a.date || ''))

  // 主图兼容旧版，图集只用可归属到同一活动的直链。缓存按原文定位，7 天后复测。
  const imgCachePath = new URL('../data/gallery-cache.json', import.meta.url)
  const materialByArticle = localCoverMaterials()
  let imgCache = {}
  try { imgCache = JSON.parse(readFileSync(imgCachePath, 'utf8')) } catch { /* 首轮 */ }
  let imgFetched = 0
  let imgOk = 0
  const pendingPhotos = result.values()
  const worker = async () => {
    for (const it of pendingPhotos) {
      const type = typeOf[it.sourceId]
      const preset = it.image_url
      const cached = imgCache[it.url]
      it.images = []
      it.image_url = ''
      if (type === 'digest') continue
      const material = materialByArticle.get(it.url)
      if (!material && cached?.images?.length && cached.images.every(publicImage) &&
          cached.title === it.title && now - Date.parse(cached.at) < 7 * 86400000) {
        it.images = cached.images
        if (cached.source) it.image_source = cached.source
      } else if (imgFetched < 400) {
        imgFetched++
        if (imgFetched % 25 === 0) console.log('    图集实测 ' + imgFetched)
        const report = await articleGallery({url:it.url,preset,...material},{type,fetchHtml:getHtml})
        const best = report.candidates[0]
        // 同一个图集只使用同一来源，官方备用不与媒体正文图混写。
        it.images = report.candidates.filter(p=>p.source===best?.source).map(p=>p.url)
        if (best && best.source!==it.url) it.image_source = best.source
        if (it.images.length) imgOk++
        imgCache[it.url] = { at: today, title: it.title, images: it.images, source:it.image_source,
          failure:!best ? report.reason : undefined }
        await sleep(fetchCfg.delayMs)
      }
      it.image_url = it.images[0] || ''
    }
  }
  await Promise.all([worker(), worker(), worker()])
  for (const it of result.filter(x => typeOf[x.sourceId] === 'digest')) {
    const ref = supplement(it)
    if (!ref) continue
    const article = result.find(x => x.url === ref)
    it.images = article ? article.images : ref.startsWith('https://upload-bbs.miyoushe.com/') ? await gallery([[ref]]) : []
    if (it.images.length) {
      it.image_url = it.images[0]
      it.image_source = ref
    }
  }
  // 去重后再抽攻略，不干预指纹或主记录选择。盘点文只使用对应小节，不能把整篇正文混给每个品牌。
  const guidePath = new URL('../data/guide-cache.json', import.meta.url)
  let oldBodies = {}
  try { oldBodies = JSON.parse(readFileSync(guidePath, 'utf8')) } catch { /* 首轮 */ }
  const bodies = {}
  const guide = { covered: 0, fields: {}, fetched: 0, failed: 0, empty: 0 }
  function articleText(html,selector) {
    const $ = load(html)
    const article = $(selector).first()
    article.find('script,style,noscript,iframe,.page_css,.related').remove()
    article.find('br,p,li,h2,h3').after('\n')
    return article.text().trim()
  }
  for (const it of result) {
    // 合并前已读过的正文独立保留，日期和购买条件都按该篇的 URL、报道日核对。
    for (const url of it.also_urls || []) {
      const other = mergedReports.get(url)
      const sel = other && BODY_SEL[typeOf[other.sourceId]]
      if (!sel || !htmlCache.has(url)) continue
      const raw = yystvBodies.get(url) || articleText(htmlCache.get(url),sel)
      const facts = extractGuide(other,raw,typeOf[other.sourceId])
      const dateContext = pickDateContext(other,raw)
      const withdrawn = dateWithdrawn(other,raw)
      if (!facts.length && !dateContext.length && !withdrawn) continue
      const {title,brand,ip_name,region,date,product,source} = other
      it.dateReports ??= []
      it.dateReports.push({url,title,brand,ip_name,region,date,product,source,guide:facts,
        dateContext,dateWithdrawn:withdrawn,dateContextAt:new Date().toISOString()})
    }
    const selector = BODY_SEL[typeOf[it.sourceId]]
    let body = ''
    if (selector) {
      const cached = oldBodies[it.url]
      if (!htmlCache.has(it.url) && cached?.text?.trim() && now - Date.parse(cached.at) < 7 * 86400000) {
        bodies[it.url] = cached
        body = cached.text
      } else {
        if (!htmlCache.has(it.url)) {
          guide.fetched++
          await sleep(fetchCfg.delayMs)
        }
        try {
          body = yystvBodies.get(it.url) || articleText(await getHtml(it.url),selector)
          if (body) bodies[it.url] = { at: today, text: body }
          else guide.empty++
        } catch { guide.failed++ }
      }
    }
    const facts = extractGuide(it, body, typeOf[it.sourceId])
    // 成功拿到正文后显式记录空结果，避免历史合并恢复已被否决的攻略。
    if (body || (typeOf[it.sourceId] === 'digest' && it.snippet)) it.guide = facts
    if (body) Object.assign(it,{dateContext:pickDateContext(it,body),
      dateWithdrawn:dateWithdrawn(it,body),dateContextAt:bodies[it.url].at})
    if (!facts.length) continue
    guide.covered++
    for (const field of new Set(facts.flatMap(f => f.fields))) {
      guide.fields[field] = (guide.fields[field] || 0) + 1
    }
  }

  // 待审队列：discovery 源里没过正文确证的条目。宁可进队列等人工采纳，也不让噪声污染主站。
  // 与上一轮合并（按 url 去重、只保留 45 天内、且本轮没重新判定的），避免旧线索被本轮覆盖掉。
  const queuePath = new URL('../data/review-queue.json', import.meta.url)
  let prevQueue = []
  try { prevQueue = JSON.parse(readFileSync(queuePath, 'utf8')).items || [] } catch { /* 首轮无队列 */ }
  const seenNow = new Set(all.map((x) => x.url))
  const cutoff = fmtLocal(new Date(now.getTime() - 45 * 86400000))
  const queue = [
    ...prevQueue.filter((q) => !seenNow.has(q.url) && (q.at || '') >= cutoff),
    ...queued.map((it) => ({
      url: it.url,
      title: it.title,
      source: it.source,
      date: it.date || null,
      brand: it.brand || '',
      ip_name: it.ip_name || '',
      category: it.category || 'other',
      region: it.region || 'cn',
      start_date: it.start_date || null,
      end_date: it.end_date || null,
      score: it.verify ? it.verify.score : 0,
      reasons: it.verify ? it.verify.reasons : ['未确证'],
      at: fmtLocal(now),
    })),
  ]

  // 覆盖度报告：让「漏了什么」变成可观测指标，而不是靠猜
  const tally = (key) => result.reduce((a, x) => {
    const k = x[key] || '(空)'
    a[k] = (a[k] || 0) + 1
    return a
  }, {})
  const dates = result.map((x) => x.date).filter(Boolean).sort()
  // 召回率（2026-12-09 加）：coverage 以前只统计「自己抓到多少」，没有「外面有多少」，
  // 所以漏采不可观测、只能等用户肉眼发现（用户报「库迪×蓝精灵没有」才查出一周 11 条漏 7 条）。
  // ground truth = 本轮盘点文的联名清单（编辑筛过、与采集管线独立）。
  // **两个数都报**：hitAll 含 digest 自身（接近满值是应该的）；hitWithoutDigest 才是
  // 其余信源的真实覆盖力——它掉了说明盲区在扩大。别把 hitAll 当成绩。
  const digestIds = new Set(sources.filter((s) => s.type === 'digest').map((s) => s.id))
  const recall = recallSummary(result, all.filter(x => digestIds.has(x.sourceId)))

  const coverage = {
    discovery: all.filter(x=>tierOf[x.sourceId]==='discovery').map(({url,title,source,date,brand,ip_name,pairOk})=>
      ({url,title,source,date,brand,ip_name,pairOk})),
    guide,
    supplements,
    collectedAt: now.toISOString(),
    windowDays: publishedAfterDays,
    totals: { ...counts, kept: result.length },
    sources: sourceStats.map(s => sourceCoverage(s, result)),
    categories: tally('category'),
    brandTracks: tally('brand_track'),
    regions: tally('region'),
    phases: tally('phase'),
    missing: {
      brand: result.filter((x) => !x.brand).length,
      ip_name: result.filter((x) => !x.ip_name).length,
      date: result.filter((x) => !x.date).length,
      start_date: result.filter((x) => !x.start_date).length,
      end_date: result.filter((x) => !x.end_date).length,
    },
    withActivityPeriod: result.filter((x) => x.start_date || x.end_date).length,
    bodyFilled,
    bodyCacheSize: Object.keys(periodCache).length,
    verify: {
      candidates: verifyFetched,
      passed: result.filter((x) => x.verify && x.verify.pass).length,
      queued: queued.length,
      queueSize: queue.length,
    },
    mergedFromOtherSources: result.filter((x) => (x.also_urls || []).length).length,
    image: {
      tried: imgFetched,
      verified: imgOk,
      multi: result.filter(x => x.images.length > 1).length,
      total: result.reduce((n, x) => n + x.images.length, 0),
      supplemented: result.filter(x => x.image_source).length,
      missing: result.filter((x) => !x.image_url).length,
    },
    dateRange: { min: dates[0] || null, max: dates[dates.length - 1] || null },
    recall,
  }

  mkdirSync('data', { recursive: true })
  writeFileSync(
    'data/lianming.json',
    JSON.stringify({ collectedAt: now.toISOString(), count: result.length, items: result }, null, 2),
    'utf8',
  )
  writeFileSync('data/coverage.json', JSON.stringify(coverage, null, 2), 'utf8')
  writeFileSync(queuePath, JSON.stringify({ collectedAt: now.toISOString(), count: queue.length, items: queue }, null, 2), 'utf8')
  writeFileSync(cachePath, JSON.stringify(periodCache, null, 2), 'utf8')
  writeFileSync(imgCachePath, JSON.stringify(imgCache, null, 2), 'utf8')
  writeFileSync(guidePath, JSON.stringify(bodies), 'utf8')

  console.log(`\n=== 采集完成：${counts.raw} 原始 → ${result.length} 入库 ===`)
  console.log(`    传闻剔除 ${counts.rumor} | 评论噪声 ${counts.noise} | 新闻叙事 ${counts.news} | 非联名 ${counts.notCollab} | 未过确证 ${counts.unverified} | 过期 ${counts.stale} | url重复 ${counts.dupUrl} | 跨源合并 ${counts.dupFingerprint}`)
  console.log(`    正文确证 ${verifyFetched} 条候选 → 通过 ${coverage.verify.passed}，进待审队列 ${queued.length}（队列共 ${queue.length}）`)
  console.log(`    正文补抽 ${bodyFilled} 条（本轮新抓 ${bodyFetched}，缓存 ${Object.keys(periodCache).length}）`)
  console.log(`    封面图 实测 ${imgFetched} 条 → 可直链 ${imgOk}，仍缺 ${coverage.image.missing} 条`)
  if (recall.groundTruth) {
    console.log(`    召回率 盘点文 ground truth ${recall.groundTruth} 条 → 全库命中 ${recall.hitAll}；**剔除盘点文后其它信源只命中 ${recall.hitWithoutDigest}**（${Math.round((recall.recallWithoutDigest || 0) * 100)}%）`)
    if (recall.coveredOnlyByDigest.length) console.log(`    仅靠盘点文补上的盲区：${recall.coveredOnlyByDigest.map((m) => `${m.brand}×${m.ip}`).join('、')}`)
    if (recall.misses.length) console.log(`    全库未命中 ${recall.misses.length} 条，见 coverage.recall.misses`)
  }
  console.log(`    带活动期 ${coverage.withActivityPeriod} 条 | 缺品牌 ${coverage.missing.brand} 条 | 缺开始日 ${coverage.missing.start_date} 条`)
  console.log(`    分类分布 ${JSON.stringify(coverage.categories)}`)
  const failed = sourceStats.filter((s) => s.error)
  if (failed.length) console.log(`    !! 失败源 ${failed.length} 个：${failed.map((s) => s.name).join('、')}`)
  if (queued.length) {
    console.log('\n--- 待审队列（本轮）---')
    queued.forEach((it) => console.log(`  · ${it.title}\n      ${it.source} | ${(it.verify && it.verify.reasons || []).join('；')}\n      ${it.url}`))
  }
  console.log('')
  result.slice(0, 40).forEach((it) => {
    const period = it.start_date ? ` [${it.start_date}~${it.end_date || '长期'}]` : ''
    console.log(`[${it.region}][${it.category}][${it.dateRaw}]${period} ${it.title}\n    ${it.url}\n`)
  })
}

export { isCollab, isRumor, isNoise, isNewsStory, detectRegion, fetchHtml, fingerprint, pairKey }

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => {
    console.error('采集失败：', e)
    process.exit(1)
  })
}
