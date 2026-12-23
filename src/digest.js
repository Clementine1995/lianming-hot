// 「盘点文」信源解析（digest 类型）
//
// 为什么需要它：现有信源的采集单元是「一篇文章 = 一条联名」，且标题必须含联名词。
// 但茶咖/新消费联名的真实载体是**一篇盘点文 = N 条联名**，而且盘点文标题里根本没有
// 「联名」二字（如「一周茶咖大事件 | …」）——所以 SocialBeta 不收、360 按标题搜不到、
// 一手渠道又在微博/微信（反爬）。2026-12-09 实测：餐宝典 12-07 期「一周典型联名」11 条，
// 库里只有 4 条（36%），漏掉的包括瑞幸×原神、蜜雪冰城×盗墓笔记、库迪×蓝精灵。
//
// 本模块只做**纯 HTML 解析**，不碰网络、不做 enrich——enrich 复用 collect.js 既有的
// split / period / categorize 管线，召回率脚本（src/recall.js）也复用这里的解析出口。
//
// 三个已实测的结构事实（改解析器前先看这里）：
//   1. 正文容器是 `.article-body`（**不是** `.post_body`，后者在 m.163.com 上不存在）。
//   2. 小节标题是独立短段落（「一周大事件」/「一周典型新品」/「一周典型联名」），
//      **跨期不固定**（11-30 期开头是「财报业绩」），所以按「短段落 + 含联名 + 非条目」定位，
//      不能写死字符串。
//   3. 条目里的 `<strong>` 把名字切得很碎（`9. CoCo` + `都可 × 《战双帕弥什》`），
//      必须取整个 `<p>` 的 text；描述里也含 `×`（「12月4日 ×初音未来上线」），
//      所以只能按**第一个 `｜`** 切「品牌×IP」与描述。
//
// 小节边界靠**序号连续性**判定（1,2,3…），遇到不连续或非条目段落即停。
// 这比「段落长度启发式」稳：正文里满地都是短段落（图片说明、「预告」、栏目尾注）。

import { load } from 'cheerio'

// 正文容器候选（按优先级）。网易号 m 站是 .article-body；www 站历史结构留作兜底。
const BODY_SEL = ['.article-body', '.post_body', '.post_text', '.post_content', '#content']

// 条目形态：`1. xxx` / `1、xxx` / `1）xxx`
const ITEM_RE = /^(\d{1,2})\s*[.、．)）]\s*(.+)$/
const BAR_RE = /[｜|]/
// 联名连接符（与 collect.js 的 isCollab / split.js 的分隔符同口径）：
// 乘号匹配排除 BOX/EXQUISITE 里的 X；& / ＆ 也是常见连接符（"哥斯拉&海雅玩具"）
const CONNECTOR_RE = /×|(?<![A-Za-z])[xX](?![A-Za-z])|[&＆](?![A-Za-z])|联名|联动|携手/

/**
 * 取 HTML 里 `window.<key> = [...]` 的 JSON 数组。
 * 用括号配平而不是正则截断：数组里有嵌套对象和含 `]` 的字符串，正则会截错。
 * @returns {Array|null}
 */
export function grabWindowArray(html, key) {
  const text = String(html || '')
  const at = text.indexOf(`window.${key}`)
  if (at < 0) return null
  const start = text.indexOf('[', at)
  if (start < 0) return null
  let depth = 0
  let inStr = false
  let esc = false
  for (let i = start; i < text.length; i++) {
    const c = text[i]
    if (inStr) {
      if (esc) esc = false
      else if (c === '\\') esc = true
      else if (c === '"') inStr = false
      continue
    }
    if (c === '"') inStr = true
    else if (c === '[') depth++
    else if (c === ']') {
      depth--
      if (depth === 0) {
        try {
          const arr = JSON.parse(text.slice(start, i + 1))
          return Array.isArray(arr) ? arr : null
        } catch {
          return null
        }
      }
    }
  }
  return null
}

/**
 * 账号页 → 文章清单（自动发现新一期，不写死单篇 URL）。
 * 网易号账号页内嵌 window.doc_list_data / window.tab_list_data，含 postid/title/ptime。
 * @param {string} html
 * @param {{titleRe?: RegExp, limit?: number}} [opts] titleRe 筛出盘点期次
 * @returns {Array<{docid: string, title: string, date: string, url: string}>}
 */
export function parseDigestIndex(html, opts = {}) {
  const arr = grabWindowArray(html, 'doc_list_data') || grabWindowArray(html, 'tab_list_data') || []
  const out = []
  const seen = new Set()
  for (const a of arr) {
    const docid = String(a.docid || a.postid || '').trim()
    const title = String(a.title || a.ltitle || '').replace(/\s+/g, ' ').trim()
    if (!docid) { opts.onTitle?.({reason:'盘点缺少原文编号'});continue }
    const date = String(a.ptime || a.mtime || '').slice(0, 10)
    // 账号页 JSON 的 url 字段指向 www.163.com，**实测 fetch 直接连接超时**；
    // m 站是同一篇文章（同 docid 路径）的移动镜像，必须走它。这里做主机镜像归一，
    // 不是「取不到就换域名」的试错——docid 相同即同一篇，路径结构一致。
    const rawUrl = /^https?:\/\//.test(a.url || '') ? a.url : `https://m.163.com/dy/article/${docid}.html`
    const url = rawUrl.replace(/^https?:\/\/www\.163\.com\/dy\/article\//, 'https://m.163.com/dy/article/')
    const article={
      docid,
      title,
      date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : '',
      url,
    }
    opts.onTitle?.(article)
    if (seen.has(docid) || opts.titleRe && !opts.titleRe.test(title)) continue
    seen.add(docid)
    out.push(article)
  }
  // 新的在前（ptime 降序）；无日期的排最后
  out.sort((a, b) => (b.date || '').localeCompare(a.date || ''))
  return opts.limit ? out.slice(0, opts.limit) : out
}

/** 正文段落（文档顺序，压掉空白）。找不到容器就退回整页 body 并去掉脚本样式。 */
function paragraphs(html) {
  const $ = load(String(html || ''))
  let body = null
  for (const sel of BODY_SEL) {
    const el = $(sel).first()
    if (el.length && el.text().trim().length > 200) {
      body = el
      break
    }
  }
  if (!body) {
    $('script,style,noscript').remove()
    body = $('body')
  }
  return body
    .find('p')
    .map((_, el) => $(el).text().replace(/\s+/g, ' ').trim())
    .get()
    .filter(Boolean)
}

/**
 * 从盘点文里取「联名」小节的条目。
 * **只取联名小节**——「一周大事件」（财报/融资/招聘/辟谣）与「一周典型新品」（纯新品）
 * 整节跳过。这比往 NOISE_RE 加词根本：噪声不是词的问题，是取错了小节。
 *
 * 实测三种期次形态（都要支持，写死一种就会整期解析出 0 条）：
 *   A. 12-07 期：`1. 品牌 × IP｜描述` 同段，序号每小节从 1 重新开始；
 *   B. 11-30 期：`8. 品牌×IP` 独立成段，描述在**下一段**（「事件：…」），
 *      且序号是**跨小节全局连续**的（联名小节是 8、9，不是 1、2）；
 *   C. 11-23 期：行业分析体，`6. 趋势标题：正文`，小节里混着趋势/自有新品，
 *      只有个别是真联名 —— 靠「pair 必须含联名连接符」+ 下游实体质量闸筛掉。
 *
 * 边界靠**序号连续性**（首个号码为起点，之后必须逐一递增），遇到非条目段落即停。
 * @param {string} html
 * @param {{sectionRe?: RegExp, maxItems?: number}} [opts]
 * @returns {Array<{n: number, pair: string, desc: string, raw: string}>}
 */
export function parseDigestSection(html, opts = {}) {
  const sectionRe = opts.sectionRe || /联名/
  const maxItems = opts.maxItems || 80
  const ps = paragraphs(html)
  // 定位小节标题：短段落 + 含「联名」+ 不含分隔竖线 + 本身不是编号条目
  let head = -1
  for (let i = 0; i < ps.length; i++) {
    const t = ps[i]
    if (t.length <= 16 && !BAR_RE.test(t) && !ITEM_RE.test(t) && sectionRe.test(t)) {
      head = i
      break
    }
  }
  if (head < 0) return []
  const out = []
  let expect = null // 首个条目号码为起点（序号可能跨小节全局连续）
  let seen = 0
  for (let i = head + 1; i < ps.length && seen < maxItems; i++) {
    const t = ps[i]
    const m = t.match(ITEM_RE)
    if (!m) {
      // 小节结束的信号是**栏目序号标记**（独立成段的 "3"/"5"）或**下一个小节标题**（短段落），
      // 不是「任意非条目段落」——分析体（形态 C）的条目正文就是后续长段落，
      // 用「非条目即结束」会在第一条就断掉（实测漏掉 11-23 期的肯悦×听潮阁）。
      if (seen && (/^\d{1,2}$/.test(t) || t.length <= 16)) break
      continue
    }
    const num = +m[1]
    if (expect === null) expect = num
    else if (num !== expect) break // 序号不连续 = 越界到别的小节
    expect++
    seen++
    const raw = m[2].trim()
    let pair = raw
    let desc = ''
    const bar = raw.search(BAR_RE)
    if (bar >= 0) {
      pair = raw.slice(0, bar)
      desc = raw.slice(bar + 1)
    } else {
      const colon = raw.search(/[：:]/)
      if (colon >= 0) {
        pair = raw.slice(0, colon)
        desc = raw.slice(colon + 1)
      } else {
        // 形态 B：描述独立成段（「事件：…」）。下一段不是编号条目就取它当描述。
        const nx = ps[i + 1] || ''
        if (nx && !ITEM_RE.test(nx)) {
          desc = nx.replace(/^(事件|关注点|背景|详情|点评)[：:]\s*/, '')
          i++
        }
      }
    }
    // 形态 C：条目正文还在后续段落里，并入描述（活动期常写在那儿）。
    // 遇到下一个编号条目 / 栏目序号 / 短标题就停，最多并 3 段。
    for (let k = i + 1, added = 0; k < ps.length && added < 3; k++) {
      const nx = ps[k]
      if (ITEM_RE.test(nx) || /^\d{1,2}$/.test(nx) || nx.length <= 16) break
      desc += (desc ? ' ' : '') + nx
      i = k
      added++
    }
    pair = pair.trim()
    // 只要真联名：pair 里必须有连接符。分析体小节里的趋势标题/自有新品没有，直接跳过。
    if (!pair || !CONNECTOR_RE.test(pair)) continue
    out.push({ n: num, pair, desc: desc.trim(), raw })
  }
  return out
}
