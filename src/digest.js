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
// 12.28、12.28起之类的独立日期行仍属上一条。
const ITEM_RE = /^(\d{1,2})\s*(?:[.．](?!\d)|[、)）])\s*(.+)$/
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
    if (el.length) {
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
 *   D. 新版混合刊：条目竖线前只有品牌，合作对象、动作和商品分布在竖线后或后续段落；
 *      同一小节里混排联名、普通新品、营销和促销。必须先按编号还原完整条目，再用全文判断合作。
 *
 * 边界靠**序号连续性**（首个号码为起点，之后必须逐一递增），遇到非条目段落即停。
 * @param {string} html
 * @param {{sectionRe?: RegExp, maxItems?: number}} [opts]
 * @returns {Array<{n: number, pair: string, brand: string, partner: string, desc: string, raw: string, quote: string}>}
 */
const GENERIC_SIDE = /^(?:品牌|IP|角色|形象|周边|限定|限定款|新品|新品系列|联名|联动|合作|联名款|联名系列|联名活动|联名新品|联名产品|联名营销|活动|系列|产品|商品|套餐|门店|市场|平台|消费者|用户|多个品牌|各大品牌|某品牌|合作伙伴|旗下品牌)$/i
const GENERIC_PARTNER = /^(?:品牌|IP|角色|形象|周边|限定|新品|系列|产品|商品|套餐|活动|联名|联动|合作|消费者|用户|市场|门店|平台|会员|会员中心|积分|系统|小程序|多个品牌|各大品牌|某品牌|合作伙伴|旗下品牌|其他品牌|官方|公司|团队)$/i
const NOISE_PARTNER = /会员中心|积分|优惠券|折扣|促销|满减|补贴|抽奖|赠品|补货|发放|领取|大促|双十一|双11|双十二|618|年货节/
const CONNECTOR_ANY = /×|(?<![A-Za-z])[xX](?![A-Za-z])|[&＆]|携手|联手|联合|联动|联名|合作/

function partnerEnd(text) {
  const quoted = /^(?:《[^》]+》|“[^”]+”|「[^」]+」)/.exec(text)
  return quoted ? quoted[0].length : text.search(/推出|发布|正式|官宣|宣布|联名|联动|合作|共同|打造|定制|开启|上线|上市|发售|开售|带来|呈现|展开|携手|联手|联合(?:开发|推出|设计)|发放|领取|享受|参与|提供|支持|成为|围绕|将于|\d{1,2}月\d{1,2}日|[，,；;：:、｜|。！？]/)
}

function validSides(text) {
  const m = CONNECTOR_ANY.exec(text)
  if (!m) return null
  const left = text.slice(0, m.index).trim().replace(/^《|》$/g, '')
  const rest = text.slice(m.index + m[0].length).trim()
  const end = partnerEnd(rest)
  const right = cleanPartner(end < 0 ? rest : rest.slice(0, end))
  if (left.length < 2 || right.length < 2) return null
  if (GENERIC_SIDE.test(left) || GENERIC_SIDE.test(right)) return null
  if (NOISE_PARTNER.test(left) || !validPartner(right, left)) return null
  const tail = end < 0 ? '' : rest.slice(end)
  return { brand: left, partner: right, pair: text.slice(0, text.length - tail.length).trim(), tail }
}

// 「事件：」「关注点：」等是条目内部提示，不是下一个小节标题。
const SUBHEAD_RE = /^(?:事件|关注点|背景|详情|点评|亮点|说明|备注|延伸阅读|相关阅读)[：:]/
function isHeadingParagraph(t) {
  if (!t || t.length > 18) return false
  if (SUBHEAD_RE.test(t) || /^(?:与|和|跟|携手|联手|联合|[×xX&＆])$/.test(t)) return false
  if (/^\d/.test(t)) return false
  if (/\d{1,2}\s*[月日年]/.test(t)) return false
  if (/[，。；;,！？!?]/.test(t)) return false
  if (/(?:上线|发售|开售|推出|官宣|联名|联动|合作|上市|发布|开启|举行|举办|上新)/.test(t)) return false
  return true
}

function cleanPartner(raw) {
  let p = String(raw || '').trim()
  // 只去掉明确的语篇前缀，不拆可能属于品牌/合作方名称本身的字（如「联合利华」「和府捞面」）。
  p = p.replace(/^(?:近日|今日|正式|官宣|宣布|据悉|消息称|另有)[，,\s]*/u, '').trim()
  // 「TOP TOY旗下潮玩IP堆堆」这类修饰语只保留具体合作对象。
  const owned = /^.*?旗下(?:的)?(?:潮玩|动漫|影视|游戏|时尚)?(?:IP|角色|品牌|形象|作品)?[：:]?\s*(.+)$/i.exec(p)
  if (owned && owned[1].trim().length >= 2) p = owned[1].trim()
  // 「意大利Gelato大师Vetulio Bondi」这类身份前缀若后面仍有完整名称，取具体名称。
  const titled = /^(?:著名|知名|人气|原创|独立|意大利|法国|日本|韩国|美国|英国|[^，。；]{0,8})?(?:潮玩|动画|游戏|时尚|虚拟)?(?:IP|品牌|设计师品牌|设计师|艺术家|大师|歌手|组合|演员|角色)[：:]?\s*(.+)$/i.exec(p)
  if (titled && titled[1].trim().length >= 2) p = titled[1].trim()
  p = p.replace(/的$/, '').replace(/^[「『“"《【（(](.+)[」』”"》】）)]$/, '$1').trim()
  return p
}

function validPartner(p, brand) {
  if (!p || p.length < 2 || p.length > 30) return false
  if (GENERIC_PARTNER.test(p) || NOISE_PARTNER.test(p)) return false
  if (/^(?:本次|此次|全新|首个|常规|新品|限定|研发|合作方|对象|推出|发布|开售|上线|款|杯套|周边|套餐|产品|商品)|(?:首款|新品|上新|上架)$|未公布|未官宣|尚未|并未/.test(p)) return false
  const a = brand.replace(/\s/g, '').toLowerCase(), b = p.replace(/\s/g, '').toLowerCase()
  return !!(a && b && a !== b)
}

/**
 * 从还原后的整条文本里识别「品牌—合作方」关系。只接受原文明确写出的
 * ×/x/&、携手/联手/联合/与/和/联名合作等关系，不从普通新品、促销或补货描述推断。
 */
function extractCollab(text, brandHint) {
  const hint = String(brandHint || '').trim().replace(/^[｜|：:，,、\s]+|[｜|：:，,、\s]+$/g, '')
  if (!hint || hint.length > 30 || GENERIC_PARTNER.test(hint)) return null
  const brandVariants = [...new Set([hint, hint.replace(/[（(][^）)]*[）)]\s*$/g, '').trim(), hint.replace(/\s+/g, '')])]
    .filter(b => b.length >= 2)
  const joint = /联名|联动|合作|携手|联手|联合|共同(?:设计|打造|推出|开发)/
  // 省略品牌时仅从本条描述或句首找关系词。空格和专名中的“的”都不是名称边界。
  const sentences = text.replace(/(携手|联手|联合|联动|联名|与|和|跟|[×xX&＆]|旗下|IP)\n/g, '$1 ')
    .split(/[。；！？\n]/).map(s => s.trim()).filter(Boolean)
  for (const brand of brandVariants) {
    for (const sentence of sentences) {
      const at = sentence.indexOf(brand)
      if (at > 0) {
        const rev = /(?:^|[，,：:])\s*([^，,：:]{2,30}?)\s*(携手|联手|联合|与|和|跟)\s*$/.exec(sentence.slice(0, at))
        if (rev && joint.test(sentence)) {
          const partner = cleanPartner(rev[1])
          if (validPartner(partner, brand)) return { brand, partner }
        }
      }
      const right = (at < 0 ? sentence : sentence.slice(at + brand.length))
        .replace(/^[，,：:\s]*(?:(?:官宣|宣布|正式|今日|近日|昨日|日前|双方|将|已|确认|再度|首度|首次|共同|\d{1,2}\s*月\s*\d{1,2}\s*日)[，,\s]*)*/, '')
        .replace(/^(?:推出|发布|上线|发售)\s*(?=与|和|跟)/, '')
      const marker = /^(?:[×&＆]|[xX](?![A-Za-z])|携手|联手|联合|联动|联名|合作|与|和|跟)/.exec(right)?.[0]
      if (/^(与|和|跟)$/.test(marker) && !joint.test(right)) continue
      const rest = right.slice(marker?.length ?? 0).trim()
      const end = partnerEnd(rest)
      // 没有前置连接词时，只接受“合作方名 + 联名/联动/合作”。
      if (!marker && (end < 0 || !/^\s*的?(联名|联动|合作)/.test(rest.slice(end)))) continue
      const partner = cleanPartner(end < 0 ? rest : rest.slice(0, end))
      if (validPartner(partner, brand)) return { brand, partner }
    }
  }
  return null
}

function entryBoundary(t) {
  if (!t) return true
  if (ITEM_RE.test(t) || /^\d{1,2}$/.test(t)) return true
  if (/^【[^】]*】/.test(t)) return true
  return isHeadingParagraph(t)
}

export function parseDigestSection(html, opts = {}) {
  return parseDigestParagraphs(paragraphs(html), opts)
}

export function parseDigestParagraphs(ps, opts = {}) {
  const sectionRe = opts.sectionRe || /联名/
  const maxItems = opts.maxItems || 80
  const isHead = (t, i) => t.length <= 16 && !BAR_RE.test(t) && !ITEM_RE.test(t) && sectionRe.test(t) &&
    !(i > 0 && /^\d/.test(t))
  const out = []
  let h = 0
  while (h < ps.length && out.length < maxItems) {
    const t = ps[h]
    if (!isHead(t, h)) { h++; continue }
    let expect = null, seen = 0
    let i = h + 1
    for (; i < ps.length && seen < maxItems; i++) {
      const line = ps[i]
      const m = line.match(ITEM_RE)
      if (!m) {
        // 小节结束：栏目序号标记（独立成段的 "3"/"5"）或下一个小节标题（短段落）。
        if (seen && entryBoundary(line)) break
        continue
      }
      const num = +m[1]
      if (expect === null) expect = num
      else if (num !== expect) break
      expect++
      seen++
      const rawLine = m[2].trim()
      const extras = []
      let j = i + 1
      for (; j < ps.length; j++) {
        const nx = ps[j]
        if (ITEM_RE.test(nx) || /^\d{1,2}$/.test(nx) || /^【|^一周(?:典型|大事件)/.test(nx)) break
        if (isHeadingParagraph(nx)) {
          // 段落内的短提示（如「新品预告」）后面仍在描述本条目时继续合并；
          // 只有后面紧跟条目/栏目序号/下一个标题或结束时，才算进入下一节。
          const after = ps[j + 1]
          if (!after || ITEM_RE.test(after) || /^\d{1,2}$/.test(after) || /^【/.test(after) || isHeadingParagraph(after)) break
        }
        extras.push(nx)
      }
      i = j - 1
      const cleanExtras = extras.map((x, idx) => idx === 0 ? x.replace(/^(事件|关注点|背景|详情|点评)[：:]\s*/, '') : x)
      const quote = [rawLine, ...extras].filter(Boolean).join(' ')
      const bar = rawLine.search(BAR_RE)
      const split = bar >= 0 ? bar : rawLine.search(/[：:](?![^《》]*》)/)
      const legacyPair = (split < 0 ? rawLine : rawLine.slice(0, split)).trim()
      const lines = [split < 0 ? '' : rawLine.slice(split + 1).trim(), ...cleanExtras].filter(Boolean)
      // 普通营销/促销表述不能因为出现「携手」就当成联名；须有明确的合作内容。
      const marketing=/(?:会员日|会员活动|优惠|折扣|促销|满减|红包|补贴|抽奖|买一送一|第二杯|发放|积分翻倍|限时促销|恢复供应|补货|营销活动)/
      const collabContent=/(?:联名|联动|跨界|限定联名|合作[，,]?(?:推出|款|系列|产品|活动|企划)|共同(?:推出|打造|设计|开发|创作))/
      let pair = '', brand = '', partner = ''
      const binary = validSides(legacyPair)
      if (binary) {
        pair = binary.pair
        if (binary.tail) lines.unshift(binary.tail)
        brand = binary.brand
        partner = binary.partner
      } else {
        const found = extractCollab(lines.join('\n'), legacyPair)
        if (!found) continue
        pair = `${found.brand} × ${found.partner}`
        brand = found.brand
        partner = found.partner
      }
      if (!pair || !brand || !partner || brand === partner) continue
      if (marketing.test(quote) && !collabContent.test(quote)) continue
      out.push({ n: num, pair, brand, partner, desc: lines.join(' '), raw: rawLine, quote })
    }
    // 下一个小节标题（如果本身也含联名关键词）要在下一轮继续检查，不能跳过。
    h = Math.max(h + 1, i)
  }
  return out.slice(0, maxItems)
}
