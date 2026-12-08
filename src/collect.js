import { load } from 'cheerio'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { categorize, brandTrack } from './categorize.js'
import { splitBrandIp, inferBrandBeforeIp, PRODUCT_SUFFIX_RE } from './split.js'
import { extractPeriod, extractPeriodFromBody, inferPhase } from './period.js'

// 信源配置：加信源只改 sources.json，不改代码
const CONFIG = JSON.parse(readFileSync(new URL('../sources.json', import.meta.url), 'utf8'))
const { publishedAfterDays, fetch: fetchCfg, sources } = CONFIG
const MAX_AGE_MS = publishedAfterDays * 86400000
// 纯预告（upcoming 且无活动期）的独立窗口：比全局 publishedAfterDays 短，
// 避免「即将上线」这类无日期预告长期堆积。
const UPCOMING_NO_DATE_DAYS = 30

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// 带重试 + 超时的抓取（失败按 attempt 递增退避，请求间由调用方限流）
async function fetchHtml(url) {
  let lastErr
  for (let attempt = 0; attempt <= fetchCfg.retries; attempt++) {
    try {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), fetchCfg.timeoutMs)
      const res = await fetch(url, {
        headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml' },
        signal: controller.signal,
      })
      clearTimeout(timer)
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`)
      return await res.text()
    } catch (e) {
      lastErr = e
      if (attempt < fetchCfg.retries) {
        await sleep(fetchCfg.retryDelayMs * (attempt + 1))
      }
    }
  }
  throw lastErr
}

// 本地日期格式化（避免 toISOString 的 UTC 偏移导致日期差一天）
function fmtLocal(d) {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

// 把日期文本解析成「YYYY-MM-DD」（本地日期）
function parseDate(raw, now = new Date()) {
  const s = (raw || '').trim()
  if (!s) return null

  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2})$/)
  if (m) return fmtLocal(new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]))

  m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/)
  if (m) return fmtLocal(new Date(+m[1], +m[2] - 1, +m[3]))

  m = s.match(/^(昨天|前天)\s+(\d{2}):(\d{2})$/)
  if (m) {
    const d = new Date(now)
    d.setDate(d.getDate() - (m[1] === '昨天' ? 1 : 2))
    return fmtLocal(d)
  }

  m = s.match(/^(\d{4})年(\d{1,2})月(\d{1,2})日$/)
  if (m) return fmtLocal(new Date(+m[1], +m[2] - 1, +m[3]))

  m = s.match(/^(\d{1,2})月(\d{1,2})日$/)
  if (m) return fmtLocal(new Date(now.getFullYear(), +m[1] - 1, +m[2]))

  // 相对时间（SocialBeta 常见：X分钟前 / X小时前 / X天前 / 刚刚）
  m = s.match(/^(\d+)\s*分钟前$/)
  if (m) { const d = new Date(now); d.setMinutes(d.getMinutes() - +m[1]); return fmtLocal(d) }
  m = s.match(/^(\d+)\s*小时前$/)
  if (m) { const d = new Date(now); d.setHours(d.getHours() - +m[1]); return fmtLocal(d) }
  m = s.match(/^(\d+)\s*天前$/)
  if (m) { const d = new Date(now); d.setDate(d.getDate() - +m[1]); return fmtLocal(d) }
  m = s.match(/^(\d+)\s*周前$/)
  if (m) { const d = new Date(now); d.setDate(d.getDate() - +m[1] * 7); return fmtLocal(d) }
  m = s.match(/^(\d+)\s*个?月前$/)
  if (m) { const d = new Date(now); d.setMonth(d.getMonth() - +m[1]); return fmtLocal(d) }
  if (/^(刚刚|今天)$/.test(s)) return fmtLocal(now)

  return null
}

function isCollab(title) {
  return /×|联名|联动|携手|梦幻联动|IP|周边/.test(title)
}

// 约定 2「只收官方真实」此前只在自动化 prompt 里执行，本地脚本从未实现 → 这里补上。
// 注意 `未定(?!事件簿)`：否则会把游戏 IP《未定事件簿》整条误杀。
const RUMOR_RE =
  /传闻|网传|或将|疑似|据传|爆料|谣言|辟谣|有望|谍照|偷跑|暗示|尚未官宣|暂未确认|未定(?!事件簿)/

function isRumor(title) {
  return RUMOR_RE.test(title || '')
}

// 评论/盘点/八卦/闭店新闻：标题含「联动/周边」但不是联名公告。
// 游民星空改用 all 全站频道后这类噪声明显变多（"联动才是主业？瑞幸现在咖啡不咋地"），
// 它们违反「只收官方已确认」，必须挡掉。「周边」也会误命中邻周商户（"广场闭店 周边商户搬走"）。
const NOISE_RE =
  /不咋地|也烂|太显眼|被改成|官方道歉|吐槽|盘点|回顾|评测|试玩|前瞻|详解|分析|为什么|凭什么|居然|竟然|离谱|炸裂|翻车|争议|风波|闭店|撤店|结业|关停|专利|特惠|促销|优惠券|干部|人事|任命|靠谱|购票平台|成功举办|隆重举行|圆满落幕|最爱|身材|丝袜|成人影星|大妈|油亮|如何评价|你怎么看|玩家热议|网友热议|评论区|冲上热搜|引发热议|吗？|呢？|？$|\?$|开箱|代购|炒疯|炒到|叫苦|手搓|丁字裤|娘化|同人|闲鱼|封禁|UP主|逆天|最贵|卖到/

function isNoise(title) {
  return NOISE_RE.test(title || '')
}

const OVERSEAS_RE =
  /日本|韩国|美国|英国|法国|德国|海外|欧美|全球|国际服|日服|韩服|美服|东南亚|港澳台|台服|港服|繁体|外服/

function detectRegion(title) {
  return OVERSEAS_RE.test(title || '') ? 'overseas' : 'cn'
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

function fingerprint(it) {
  // 纯周边上新（标题无联名分隔符）每条是独立商品，不按 pair 合并，保留 t:
  if (it.brand && it.ip_name && /×|(?<![A-Za-z])[xX](?![A-Za-z])|[&＆](?![A-Za-z])|携手|联动|联名/.test(it.title)) {
    // 品牌/IP 排序后拼接：媒体标题常把双方写反（"原神联动小米" vs "小米×原神"）
    const pair = [normTitle(it.brand), normTitle(it.ip_name)].sort().join('|')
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
function parseSearch(html, source) {
  const $ = load(html)
  const items = []
  $('.res-list').each((_, el) => {
    const $el = $(el)
    const $a = $el.find('a[href]').first()
    const title = ($a.attr('title') || $a.find('h3').text() || '').trim()
    const url = $a.attr('href') || ''
    const dateRaw = $el.find('span.time').first().text().trim()
    const snippet = $el.find('p.summary').first().text().trim()
    if (title && url && /^https?:/.test(url)) {
      items.push({
        title,
        url,
        dateRaw,
        date: parseDate(dateRaw),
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

function parseSocialBeta(html, source) {
  const $ = load(html)
  const items = []
  $('.tit a').each((_, el) => {
    const $a = $(el)
    const title = $a.text().trim()
    const url = $a.attr('href') || ''
    const $con = $a.closest('.con')
    const dateRaw = $con.find('.date').text().trim()
    const tags = $con
      .find('.tag a')
      .map((__, t) => $(t).text().trim())
      .get()
    if (title && url) {
      items.push({
        title,
        url,
        dateRaw,
        date: parseDate(dateRaw),
        tags,
        source,
        category: categorize(source, title),
        region: detectRegion(title),
      })
    }
  })
  return items
}

function parseGamersky(html, source) {
  const $ = load(html)
  const items = []
  $('.t2').each((_, el) => {
    const $t2 = $(el)
    const $a = $t2.find('a').first()
    const title = $a.text().trim()
    const url = $a.attr('href') || ''
    const dateRaw = $t2.closest('li').find('.time').text().trim()
    if (title && url && /news\//.test(url)) {
      items.push({
        title,
        url,
        dateRaw,
        date: parseDate(dateRaw),
        tags: [],
        source,
        category: categorize(source, title),
        region: detectRegion(title),
      })
    }
  })
  return items
}

// 游研社「游研上新」：标题在 a.news-item-text（取第一行），链接 /n/xxx，日期"最新回复：YYYY-MM-DD"
function parseYystv(html, source) {
  const $ = load(html)
  const items = []
  $('a.news-item-text').each((_, el) => {
    const $a = $(el)
    const title = $a.text().trim().split('\n')[0].trim()
    const url = 'https://www.yystv.cn' + ($a.attr('href') || '')
    const infoText = $a.closest('.news-item').find('[class*=latest-info]').first().text().trim()
    const dateRaw = (infoText.match(/\d{4}-\d{2}-\d{2}/) || [''])[0]
    if (title && url && /上新|周边|授权|联名|联动/.test(title)) {
      items.push({
        title,
        url,
        dateRaw,
        date: parseDate(dateRaw),
        tags: [],
        source,
        category: categorize(source, title),
        region: detectRegion(title),
      })
    }
  })
  return items
}

// 新创华「品牌授权」列表：<a href=".../pageView/catid/18/id/xxx/ip/N.html"> 内
// 标题 div.l_hdlbz（"海外消息 | 名侦探柯南 × Bellemaison"）、日期 div.l_sjzh（"2026年11月27日"）
function parseScla(html, source, ipName = '', region = 'cn') {
  const $ = load(html)
  const items = []
  $('a[href*="pageView/catid/18/id/"]').each((_, el) => {
    const $a = $(el)
    const rawTitle = $a.find('.l_hdlbz').first().text().trim()
    if (!rawTitle) return
    // 清洗前缀（兼容「海外消息 |」「【海外消息】」「国内新品」等格式）
    const title = rawTitle
      .replace(/^【?\s*(国内消息|海外消息|国内新品|海外新品)\s*】?\s*[丨|｜:：]?\s*/, '')
      .trim()
    // brand/ip：含「×/联动/联名/携手/&」用 splitBrandIp 拆；否则是纯周边上新，IP=当前频道 IP 名
    let brand = ''
    let ip_name = ''
    if (/×|(?<![A-Za-z])[xX](?![A-Za-z])|[&＆]|联动|联名|携手/.test(title)) {
      const r = splitBrandIp(title)
      brand = r.brand
      ip_name = r.ip_name
      // splitBrandIp 只认「×」左右，而新创华标题常把 IP 写在左边，方向会拆反
      // （"假面骑士×布鲁可" → brand=假面骑士 / ip=布鲁可）。这里的 IP 是已知的：
      // 标题里出现频道 IP 就以它为准，另一侧当品牌；另一侧只是产品后缀则视为没有品牌方。
      if (ipName && title.includes(ipName) && brand.includes(ipName) && !ip_name.includes(ipName)) {
        const other = PRODUCT_SUFFIX_RE.test(ip_name) ? '' : ip_name
        ip_name = ipName
        brand = other
      }
    } else {
      ip_name = ipName
      // 纯周边上新标题里 IP 名前面往往就是厂牌（"怡芽面包超人营养杯面" → 怡芽）
      brand = inferBrandBeforeIp(title, ipName)
    }
    const url = 'https://www.scla.com.cn' + ($a.attr('href') || '')
    const dateRaw = $a.find('.l_sjzh').first().text().trim()
    // 列表项缩略图：img[src*="uploadfile"] 是每条的主图（pindi.png 等是固定装饰图，跳过）
    const imgSrc = $a.find('img[src*="uploadfile"]').first().attr('src') || ''
    const image_url = imgSrc ? 'https://www.scla.com.cn' + imgSrc : ''
    if (title && url) {
      items.push({
        title,
        url,
        dateRaw,
        date: parseDate(dateRaw),
        tags: [],
        source,
        category: categorize(source, title, brand, ip_name),
        region,
        brand,
        ip_name,
        image_url,
      })
    }
  })
  return items
}

async function collectSource(source, now) {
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
          console.log(`    ${ip.name} tab ${tab} 第 ${page} 页 ...`)
          const html = await fetchHtml(url)
          const pageItems = parseScla(html, `${source.name}·${ip.name}·${tab === 1 ? '国内' : '海外'}`, ip.name, tab === 1 ? 'cn' : 'overseas')
          items.push(...pageItems)
          if (pageItems.length < 9) break // 不足一页说明到底了
          await sleep(fetchCfg.delayMs)
        }
      }
    }
    return items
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
          console.log(`    ${ch} ${kw} 第 ${page} 页 ...`)
          const html = await fetchHtml(url)
          const pageItems = parseGamersky(html, `${source.name}·${kw}`)
          items.push(...pageItems)
          if (pageItems.length < 30) break // 不足一页说明到底了
          await sleep(fetchCfg.delayMs)
        }
      }
    }
    return items
  }
  // search：引擎侧时间参数不可靠，时效靠客户端解析 span.time 硬过滤；无时间戳的卡片（广告等）直接丢
  if (source.type === 'search') {
    const items = []
    const windowMs = (source.freshnessDays || 7) * 86400000
    for (const kw of source.keywords) {
      const url = source.urlTemplate.replace('{keyword}', encodeURIComponent(kw))
      console.log(`    ${kw} ...`)
      const html = await fetchHtml(url)
      // 360 的 pn 分页实测不可靠（pn=2 返回去年旧闻），每词只取时间排序首页 10 条
      items.push(...parseSearch(html, `${source.name}·${kw}`)
        .filter((it) => it.date && now - new Date(`${it.date}T00:00:00`) <= windowMs))
      // 360 资讯连续约 10 次请求后开始返回空页（实测），关键词间隔单独放大
      await sleep(source.delayMs || fetchCfg.delayMs)
    }
    return items
  }
  // yystv：单页无分页
  if (source.type === 'yystv') {
    const html = await fetchHtml(source.url)
    const items = parseYystv(html, source.name)
    await sleep(fetchCfg.delayMs)
    return items
  }
  // socialbeta：单页无分页（已验证 ?page= / ?p= / /page/N 全部返回同一批，索引页 30 条、标签页 20 条）
  const html = await fetchHtml(source.url)
  const items = parseSocialBeta(html, source.name)
  await sleep(fetchCfg.delayMs)
  return items
}

async function main() {
  const now = new Date()
  const all = []
  const sourceStats = []

  for (const source of sources) {
    console.log(`抓取 ${source.name} ...`)
    const stat = { id: source.id, name: source.name, type: source.type, raw: 0, error: null }
    try {
      const items = await collectSource(source, now)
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

  // 补活动期 + 阶段 + 品牌赛道（在过滤前做，isFresh 需要活动期）
  for (const it of all) {
    if (!it.source.includes('新创华')) {
      const { brand, ip_name } = splitBrandIp(it.title)
      it.brand = brand
      it.ip_name = ip_name
    }
    const p = extractPeriod(it.title, it.date)
    it.start_date = p.start_date
    it.end_date = p.end_date
    it.date_source = p.date_source
    it.phase = inferPhase(it.title)
    // 标题已明说「现已发售/正式上线」但没写日期时，用发文日作为开始日的保守下界。
    // 这是推断而非事实，date_source 里标清楚，前端与「待补全」队列都按推断处理。
    if (!it.start_date && it.phase === 'live' && it.date) {
      it.start_date = it.date
      it.date_source = '发文日推断（标题称已在售）'
    }
    it.brand_track = brandTrack(it.brand, it.title)
    it.category = categorize(it.source, it.title, it.brand, it.ip_name)
    // collab_type：品牌×IP 双方都有 = collab；只有 IP、没有品牌方 = licensing（授权动态，前端打标签并排序靠后）
    it.collab_type = it.brand ? 'collab' : 'licensing'
  }

  // 正文补抽：标题没写开售日的条目再抓一次原文，从正文容器抽活动期。
  // url 级缓存 + 每轮上限：首轮补最近的缺日期条目，之后只抓新增/未缓存的，不全量重抓。
  const BODY_SEL = { socialbeta: '.content', gamersky: '.Mid2L_con', scla: '.l_bianjqbox', yystv: '.news-wrapper' }
  const BODY_MAX = 200
  const cachePath = new URL('../data/period-cache.json', import.meta.url)
  let periodCache = {}
  try { periodCache = JSON.parse(readFileSync(cachePath, 'utf8')) } catch { /* 首轮无缓存 */ }
  const typeOf = Object.fromEntries(sources.map((s) => [s.id, s.type]))
  let bodyFilled = 0
  const applyBody = (it, p) => {
    let hit = false
    if (!it.start_date && p.start_date) { it.start_date = p.start_date; hit = true }
    if (!it.end_date && p.end_date) { it.end_date = p.end_date; hit = true }
    if (hit) { if (p.date_source) it.date_source = p.date_source; bodyFilled++ }
  }
  // search 源：snippet 是短文本、无侧栏噪声，直接跑正文补抽，不抓原文也不占 BODY_MAX 额度
  for (const it of all) {
    if (typeOf[it.sourceId] === 'search' && !it.start_date && it.snippet) {
      applyBody(it, extractPeriodFromBody(it.snippet, it.date))
    }
  }
  const pending = all
    .filter((it) => !it.start_date && BODY_SEL[typeOf[it.sourceId]])
    .filter((it) => !isRumor(it.title) && !isNoise(it.title) && (isCollab(it.title) || it.source.includes('新创华')))
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
  let bodyFetched = 0
  for (const it of pending) {
    const cached = periodCache[it.url]
    if (cached) { applyBody(it, cached); continue }
    if (bodyFetched >= BODY_MAX) continue
    bodyFetched++
    let p = { start_date: null, end_date: null, date_source: '' }
    let ok = false
    try {
      const html = await fetchHtml(it.url)
      const body = load(html)(BODY_SEL[typeOf[it.sourceId]]).first().text()
      if (body.trim()) p = extractPeriodFromBody(body, it.date)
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
  }

  const counts = { raw: all.length, rumor: 0, noise: 0, notCollab: 0, stale: 0, dupUrl: 0, dupFingerprint: 0 }
  const byUrl = new Set()
  const byFp = new Map()
  const result = []

  for (const it of all) {
    if (isRumor(it.title)) { counts.rumor++; continue }
    if (isNoise(it.title)) { counts.noise++; continue }
    if (!(isCollab(it.title) || it.source.includes('新创华'))) { counts.notCollab++; continue }
    if (!isFresh(it, now)) { counts.stale++; continue }
    if (byUrl.has(it.url)) { counts.dupUrl++; continue }
    byUrl.add(it.url)

    const fp = fingerprint(it)
    const prev = byFp.get(fp)
    if (prev) {
      counts.dupFingerprint++
      // 合并：保留字段更全的一条，另一条的 url/source 挂到 also 上，不丢溯源
      const keep = completeness(it) > completeness(prev) ? it : prev
      const drop = keep === it ? prev : it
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

  // 图片抓取：新创华已在列表页抓到缩略图，其余固定信源抓详情页正文第一张图。
  // url 级缓存 + 每轮上限，失败/无图留空，前端封面降级到生成式渐变。
  const IMG_SEL = {
    socialbeta: 'img[src*="oss-cn-hangzhou.aliyuncs.com/upload/"]',
    // 游民星空正文容器 .Mid2L_con 内才是文章主图；裸选择器会先命中频道默认 banner（shouyou 页全是同一张）
    // 图片 CDN 有三条：旧 img1…/upimg/、新 img1b…/new/content/、图文 img1…/imageYYYY/，故直接按域名匹配（容器内全是正文图）
    gamersky: '.Mid2L_con img[src*="gamersky.com"]',
    yystv: 'img[src*="alioss.yystv.cn/news/"]',
  }
  // search 源（360 资讯）的条目 url 是门户文章（qq/sina/163/nfnews 等），无特定选择器，
  // 用 og:image + 可直链 CDN 白名单兜底抓封面。白名单只收「无防盗链/可外链」的媒体 CDN，
  // 微博 wx*.sinaimg.cn（需 referer，前端 no-referrer 会 403）与微信 mmbiz.qpic.cn（反爬）不在此列。
  // 2026-12-08 扩了 iqilu / pconline（实测无 referer 直链 200）；blank.jpg 是 pconline 的占位图，要排掉。
  const PORTAL_IMG_RE = /(inews\.gtimg|n\.sinaimg|media\.nfnews|objectmc.*aliyuncs|nimg\.ws\.126|a\.zdmimg|media\.4anet|cdn\.sounova|oss-cn-hangzhou\.aliyuncs|img\d*\.iqilu\.com|img\d*\.pconline\.com\.cn)/i
  const fetchPortalImage = ($) => {
    const og = $('meta[property="og:image"]').attr('content') || $('meta[name="og:image"]').attr('content') || ''
    if (og && /\.(jpg|jpeg|png|webp)/i.test(og) && !/logo|share|avatar|default|blank/i.test(og)) return (og.startsWith('//') ? 'https:' + og : og).replace(/^http:\/\//, 'https://')
    // data-src 优先：不少门户用 src="blank.gif" 占位、真图放在 data-src（pconline 就是这样）
    const imgs = $('img').toArray().flatMap((e) => [e.attribs['data-src'], e.attribs.src]).filter(Boolean)
    return (imgs.find((s) => PORTAL_IMG_RE.test(s) && /\.(jpg|jpeg|png|webp)/i.test(s) && !/logo|icon|avatar|qrcode|sprite|loading|default|blank/i.test(s)) || '').replace(/^http:\/\//, 'https://')
  }
  // 游民星空「重定向页」：正文只有 1.5KB 空壳 + data-link 指向 club 活动页，图在活动页里
  // （img1b.gamersky.com/users/clubcontent/…，实测无 referer 直链 200）。不跟进就永远判无图。
  const fetchGamerskyClubImage = async (html) => {
    const link = (html.match(/data-link=["']([^"']+)["']/i) || [])[1]
    if (!link) return ''
    try {
      const $2 = load(await fetchHtml(link))
      const src = $2('img[src*="gamersky.com"]').toArray()
        .flatMap((e) => [e.attribs['data-src'], e.attribs.src])
        .find((s) => s && /users\/clubcontent/.test(s) && !/\/icon\.(jpg|png)$/i.test(s)) || ''
      return src ? (src.startsWith('//') ? 'https:' + src : src).replace(/(\/|_)(small)_(\d+)/, '$1origin_$3') : ''
    } catch {
      return ''
    }
  }
  const IMG_MAX = 300
  const IMG_RETRY_DAYS = 7
  const imgCachePath = new URL('../data/image-cache.json', import.meta.url)
  let imgCache = {}
  try { imgCache = JSON.parse(readFileSync(imgCachePath, 'utf8')) } catch { /* 首轮无缓存 */ }
  let imgFetched = 0
  for (const it of result) {
    const type = typeOf[it.sourceId]
    if (it.image_url) continue
    const isSearch = type === 'search'
    if (!isSearch && !IMG_SEL[type]) continue
    // 缓存只信「抓到图」的结果；抓失败/原文无图记 { fail: 日期 }，7 天后再试。
    // 以前空值也永久缓存，一次限流就让这条永远缺图（data/image-cache.json 里现有 6 条这种死缓存）。
    const cached = imgCache[it.url]
    if (typeof cached === 'string' && cached) { it.image_url = cached; continue }
    if (cached && cached.fail && Date.now() - Date.parse(cached.fail) < IMG_RETRY_DAYS * 864e5) continue
    if (imgFetched >= IMG_MAX) break
    imgFetched++
    try {
      const html = await fetchHtml(it.url)
      let src = ''
      if (isSearch) {
        src = fetchPortalImage(load(html))
      } else {
        // 取正文容器内第一张非 icon / 非占位的图（shouyou 文首图有游戏 icon.jpg，专题页里还有 blank.png）
        src = load(html)(IMG_SEL[type]).toArray()
          .map((e) => e.attribs.src || e.attribs['data-src'] || '')
          .find((s) => s && !/\/icon\.(jpg|png)$/i.test(s) && !/blank|spacer|logo/i.test(s)) || ''
        // 游民星空正文图是 small_ 懒加载缩略图，换成 origin_ 原图更高清
        if (type === 'gamersky' && src) src = src.replace(/(\/|_)(small)_(\d+)/, '$1origin_$3')
        if (type === 'gamersky' && !src) src = await fetchGamerskyClubImage(html)
      }
      it.image_url = src
    } catch (e) {
      // 图抓不到不影响主流程，留空走前端降级
    }
    imgCache[it.url] = it.image_url ? it.image_url : { fail: fmtLocal(new Date()) }
    await sleep(fetchCfg.delayMs)
  }

  // 覆盖度报告：让「漏了什么」变成可观测指标，而不是靠猜
  const tally = (key) => result.reduce((a, x) => {
    const k = x[key] || '(空)'
    a[k] = (a[k] || 0) + 1
    return a
  }, {})
  const dates = result.map((x) => x.date).filter(Boolean).sort()
  const coverage = {
    collectedAt: now.toISOString(),
    windowDays: publishedAfterDays,
    totals: { ...counts, kept: result.length },
    sources: sourceStats.map((s) => ({
      ...s,
      kept: result.filter((x) => x.sourceId === s.id).length,
    })),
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
    mergedFromOtherSources: result.filter((x) => (x.also_urls || []).length).length,
    dateRange: { min: dates[0] || null, max: dates[dates.length - 1] || null },
  }

  mkdirSync('data', { recursive: true })
  writeFileSync(
    'data/lianming.json',
    JSON.stringify({ collectedAt: now.toISOString(), count: result.length, items: result }, null, 2),
    'utf8',
  )
  writeFileSync('data/coverage.json', JSON.stringify(coverage, null, 2), 'utf8')
  writeFileSync(cachePath, JSON.stringify(periodCache, null, 2), 'utf8')
  writeFileSync(imgCachePath, JSON.stringify(imgCache, null, 2), 'utf8')

  console.log(`\n=== 采集完成：${counts.raw} 原始 → ${result.length} 入库 ===`)
  console.log(`    传闻剔除 ${counts.rumor} | 评论噪声 ${counts.noise} | 非联名 ${counts.notCollab} | 过期 ${counts.stale} | url重复 ${counts.dupUrl} | 跨源合并 ${counts.dupFingerprint}`)
  console.log(`    正文补抽 ${bodyFilled} 条（本轮新抓 ${bodyFetched}，缓存 ${Object.keys(periodCache).length}）`)
  console.log(`    带活动期 ${coverage.withActivityPeriod} 条 | 缺品牌 ${coverage.missing.brand} 条 | 缺开始日 ${coverage.missing.start_date} 条`)
  console.log(`    分类分布 ${JSON.stringify(coverage.categories)}`)
  const failed = sourceStats.filter((s) => s.error)
  if (failed.length) console.log(`    !! 失败源 ${failed.length} 个：${failed.map((s) => s.name).join('、')}`)
  console.log('')
  result.slice(0, 40).forEach((it) => {
    const period = it.start_date ? ` [${it.start_date}~${it.end_date || '长期'}]` : ''
    console.log(`[${it.region}][${it.category}][${it.dateRaw}]${period} ${it.title}\n    ${it.url}\n`)
  })
}

main().catch((e) => {
  console.error('采集失败：', e)
  process.exit(1)
})