// period.js —— 从标题里抽取「活动期」与「阶段」
//
// 为什么需要：旧链路只有 pub_date（发文日），展示层按 pub_date 做 30 天窗口 + 过期下线。
// 后果是「10 月官宣、12 月才开售」的活动会在窗口过后消失，而用户其实还买得到；
// 长期联名（无结束日）也被当成过期。这是当前最大的漏报来源。
//
// 原则：只在标题明确写了日期时才落 start_date/end_date，抽不到就留 null，绝不猜。
// 阶段（phase）允许从「即将/现已/定档/预售」这类措辞推断，因为它只影响展示排序与徽章，
// 不会把条目录掉。

const CN_NUM = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10, 十一: 11, 十二: 12 }

function pad(n) {
  return String(n).padStart(2, '0')
}

function fmt(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

// 月份文本 → 数字（支持 "12" / "十二"）
function monthOf(s) {
  if (/^\d+$/.test(s)) return +s
  return CN_NUM[s] || 0
}

// 以 anchor（发文日或今天）为基准推断年份：
// 标题只写「12月4日」时，若该月日比 anchor 早半年以上，说明指的是明年。
function resolveYear(month, day, anchor) {
  const a = anchor instanceof Date ? anchor : new Date()
  let y = a.getFullYear()
  const candidate = new Date(y, month - 1, day)
  const diffDays = (a - candidate) / 86400000
  if (diffDays > 183) y += 1
  return new Date(y, month - 1, day)
}

const MD = '(\\d{1,2}|十[一二]?|[一二三四五六七八九])\\s*月\\s*(\\d{1,2})\\s*日'
const YMD = '(\\d{4})\\s*年\\s*(\\d{1,2})\\s*月\\s*(\\d{1,2})\\s*日'

// 开售动词：出现在日期之后，说明这个日期是活动开始
const START_VERB = '(?:正式)?(?:开售|开抢|上线|开启|启幕|发售|上市|启动|开演|开业|开贩|登场|来袭|同步上架|上架|预定|预售|开池|开播)'
// 活动动词（非开售）：日期后跟这类词也说明是活动开始（"11月16日邀请玩家到店"）
const EVENT_VERB = '(?:邀请|到店|见面会|签售|展览|展出|快闪店|主题店|限定店|路演|展会|见面|开园|开馆|开幕|正式启动)'
// 结束动词
const END_VERB = '(?:截止|截至|结束|下线|停售|售罄为止|活动至|售卖至|限时至)'
// 日期与动词之间可能夹着「（周五）」等括号说明，以及空格
const GAP = '\\s*(?:[（(][^）)]*[）)])?\\s*'

/**
 * 抽取活动期。
 * @param {string} title 标题
 * @param {string|null} pubDate 发文日 YYYY-MM-DD，用作年份锚点与「即日起」的基准
 * @returns {{start_date: string|null, end_date: string|null, date_source: string}}
 */
export function extractPeriod(title, pubDate = null) {
  const t = String(title || '')
  const anchor = pubDate ? new Date(`${pubDate}T00:00:00`) : new Date()
  let start = null
  let end = null
  let source = ''

  // 1. 完整年月日 + 开售动词："2026年12月4日正式开售"
  let m = t.match(new RegExp(YMD + GAP + START_VERB))
  if (m) {
    start = fmt(new Date(+m[1], +m[2] - 1, +m[3]))
    source = '标题年月日+开售动词'
  }

  // 2. 月日 + 开售动词："12月4日开售" / "定档12月4日"
  if (!start) {
    m = t.match(new RegExp(MD + GAP + START_VERB))
    if (m) {
      start = fmt(resolveYear(monthOf(m[1]), +m[2], anchor))
      source = '标题月日+开售动词'
    }
  }
  if (!start) {
    m = t.match(new RegExp('定档\\s*' + MD))
    if (m) {
      start = fmt(resolveYear(monthOf(m[1]), +m[2], anchor))
      source = '标题定档'
    }
  }

  // 2b. 月日 + 活动动词（非开售）："11月16日邀请玩家到店"
  if (!start) {
    m = t.match(new RegExp(MD + GAP + EVENT_VERB))
    if (m) {
      start = fmt(resolveYear(monthOf(m[1]), +m[2], anchor))
      source = '标题月日+活动动词'
    }
  }

  // 3. 完整年月日（无动词）：标题里只有一个明确日期时，当作开始日
  if (!start) {
    const all = [...t.matchAll(new RegExp(YMD, 'g'))]
    if (all.length === 1) {
      const a = all[0]
      start = fmt(new Date(+a[1], +a[2] - 1, +a[3]))
      source = '标题唯一年月日'
    }
  }

  // 4. 区间："12月4日-12月20日" / "12月4日至12月20日" / "12.4-12.20"
  m = t.match(new RegExp(MD + '\\s*[-—~～至到]\\s*' + MD))
  if (m) {
    const s = resolveYear(monthOf(m[1]), +m[2], anchor)
    let e = resolveYear(monthOf(m[3]), +m[4], anchor)
    if (e < s) e = new Date(e.getFullYear() + 1, e.getMonth(), e.getDate())
    if (!start) { start = fmt(s); source = '标题日期区间' }
    end = fmt(e)
  }

  // 5. 结束日："截止12月20日" / "活动至12月20日"
  if (!end) {
    m = t.match(new RegExp(END_VERB + '\\s*' + MD))
    if (m) {
      end = fmt(resolveYear(monthOf(m[1]), +m[2], anchor))
      if (!source) source = '标题截止日'
    }
  }
  if (!end) {
    m = t.match(new RegExp(END_VERB + '\\s*' + YMD))
    if (m) end = fmt(new Date(+m[1], +m[2] - 1, +m[3]))
  }

  // 6. 「即日起 / 今日开售」→ 以发文日为开始日
  if (!start && /即日起|今日(?:正式)?(?:开售|上线|开启|发售)|今天(?:正式)?(?:开售|上线|开启|发售)/.test(t)) {
    start = fmt(anchor)
    source = '标题即日起'
  }

  // 7. 模糊日期："12月底/12月初/12月中旬" → 近似日期（推断，date_source 标注）
  // 「初」加负 lookahead：否则「12月初音未来…」会把 IP 名当成「月初」
  if (!start) {
    // 不收裸「中」：「12月中国首店」「9月中秋」「3月中央大街」里的「中」是词的一部分，
    // 推断出 15 日会凭空造出日期，并让条目永久通过 isFresh。
    m = t.match(/(\d{1,2}|十[一二]?|[一二三四五六七八九])\s*月\s*(底|末|初(?!音)|上旬|中旬|下旬)(?!\s*(?:闭店|结业|撤店|关闭|停业|关停))/)
    if (m) {
      const mo = monthOf(m[1])
      const part = m[2]
      const daysInMonth = new Date(anchor.getFullYear(), mo, 0).getDate()
      const day = part === '底' || part === '末' ? daysInMonth : part === '初' || part === '上旬' ? 1 : part === '下旬' ? 20 : 15
      start = fmt(resolveYear(mo, day, anchor))
      source = '标题模糊日期推断'
    }
  }

  // 一致性兜底：结束早于开始时，说明年份推断错了，把结束推到下一年
  if (start && end && end < start) {
    const e = new Date(`${end}T00:00:00`)
    end = fmt(new Date(e.getFullYear() + 1, e.getMonth(), e.getDate()))
  }

  return { start_date: start, end_date: end, date_source: source }
}

// 正文补抽：标题只是 headline，活动期大多写在原文正文里（"预订时间：…~…"）。
// 调用方必须传**正文容器内**的文本（侧栏/推荐位全是噪声日期）。
//
// 两层：
//   A. 「活动期上下文词 + 紧邻日期」（BODY_CTX）——精确，优先。
//   B. 分句扫描（2026-12-09 加）：正文里的日期写法比标题松散得多
//      （"自9月19日起"、"11月16日正式上线"、"12月4日至2月4日"、"11.11官网正式开售"），
//      只认上下文词会漏掉一大半。但正文同时混着大量**不属于活动期**的日期，
//      所以 B 不是全文扫日期，而是一道闸：
//        1. 文档级否决——原文自己说"尚未公布/尚未揭晓/有待后续公布/正与潜在合作方"→ 不抽（未官宣的不给活动期）；
//        2. 分句级否决——公测/赛事/锦标赛/亚运会/总决赛/兑换码有效期/发货/宣传片/出货量…
//           这些日期属于别的东西，整句不算；
//        3. 日期必须紧邻「起 / 开售动词 / 区间连接符 / 结束动词」，且联名语境词要在附近；
//        4. 合理性窗口——开始日不早于发文日 90 天、不晚于 400 天（防止把陈年旧闻的日期当本期活动）；
//        5. 多候选时取「最早开始 + 最晚结束」，date_source 里写清楚。
//      抽不到就留 null，绝不推断。
const BODY_CTX =
  '(?:活动时间|活动日期|活动期间|预订时间|预售时间|预约时间|售卖时间|销售时间|贩售时间|发售时间|开售时间|上线时间|联动时间|举办时间|展出时间)'
const DATE_TOKEN = '(?:\\d{4}年)?(?:\\d{1,2}|十[一二]?|[一二三四五六七八九])月\\d{1,2}日'

// 分句扫描用的词表
const CLAUSE_SEP = /[，,；;。！？!?\n]+/
const BODY_DATE =
  '(?:\\d{4}\\s*年\\s*\\d{1,2}\\s*月\\s*\\d{1,2}\\s*日|\\d{4}-\\d{1,2}-\\d{1,2}|(?:\\d{1,2}|十[一二]?|[一二三四五六七八九])\\s*月\\s*\\d{1,2}\\s*日|(?<![\\d.¥￥vV])\\d{1,2}[.．]\\d{1,2}(?![\\d元欧美折%]))'
const BODY_TIME = '(?:\\s*\\d{1,2}[：:]\\d{2})?'
const BODY_REL = '(今日|今天|今晚|明天|明日|即日起|当日)'
const BODY_START_VERB =
  '(?:正式)?(?:开售|开抢|开卖|上线|开启|启幕|发售|上市|启动|开演|开业|开贩|登场|来袭|同步上架|上架|预定|预售|开池|开播|举行|举办|开展|推出|首发)'
const BODY_END_VERB =
  '(?:截止|截至|结束|下线|停售|售罄为止|活动至|售卖至|销售至|发售至|营业至|供应至|持续至|限时至|售至|持续销售至|持续营业至)'
// 这些日期属于别的东西（游戏公测、赛事、兑换码有效期、发货、宣传片…），整句不算活动期
const BODY_VETO =
  /(公测|内测|不删档|锦标赛|赛事|赛程|联赛|亚运会|总决赛|预选赛|兑换码|有效期|发货|出货量|出货|宣传片|宣传视频|预告片|海报|发布会|节目|直播|财报|销量|首销)/
// 原文自己说联名还没定 → 不给活动期
const BODY_UNCONFIRMED =
  /(尚未官宣|尚未公布|暂未公布|尚未揭晓|尚未公开|未公开具体|有待后续公布|详情待定|正与潜在合作方|正在洽谈|洽谈中|仍在沟通)/
const BODY_CTX_WORD = /(联名|联动|合作|携手|授权|周边|礼盒|礼包|套餐|限定|主题店|快闪|换购|赠品|奖品|首发|上新|预售|开售|发售|上线|上架|售卖|活动|预订)/
const BODY_STRONG_WORD = /(联名|联动|授权)/
// 「在售措辞兜底」用的联名实体词（比 BODY_CTX_WORD 严，理由见 extractPeriodFromBody 第 5 步）
const BODY_ONSALE_CTX = /(联名|联动|授权|周边|礼盒|礼包|套餐|限定|主题店|快闪|换购|赠品|联名款)/
const RANGE_SEP = '[-—~～至到]'

function parseAnyDate(tok, anchor) {
  const s = String(tok || '').replace(/\s+/g, '')
  let m
  if ((m = s.match(/^(\d{4})年(\d{1,2})月(\d{1,2})日$/))) return new Date(+m[1], +m[2] - 1, +m[3])
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) return new Date(+m[1], +m[2] - 1, +m[3])
  if ((m = s.match(/^(\d{1,2}|十[一二]?|[一二三四五六七八九])月(\d{1,2})日$/))) return resolveYear(monthOf(m[1]), +m[2], anchor)
  if ((m = s.match(/^(\d{1,2})[.．](\d{1,2})$/))) return resolveYear(+m[1], +m[2], anchor)
  return null
}

function clauseSpans(text) {
  const spans = []
  let last = 0
  const re = new RegExp(CLAUSE_SEP.source, 'g')
  let m
  while ((m = re.exec(text))) {
    if (m.index > last) spans.push({ s: last, e: m.index, t: text.slice(last, m.index) })
    last = m.index + m[0].length
  }
  if (last < text.length) spans.push({ s: last, e: text.length, t: text.slice(last) })
  return spans
}

const within = (d, lo, hi) => d >= lo && d <= hi
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)

// 门户站正文是整页文本，侧栏/推荐位/关键词区里全是别的文章的日期。
// 按结构标记把非正文区段切掉（不是按日期黑名单）。
const NON_ARTICLE_RE = /(相关资讯|相关阅读|相关推荐|热点推荐|热门推荐|猜你喜欢|关键词[：:]|责任编辑|更多相关资讯|精彩图赏|热点视频)/
function articleText(text) {
  const cut = text.search(NON_ARTICLE_RE)
  return cut > 0 ? text.slice(0, cut) : text
}

/**
 * 分句扫描正文里的活动期（见上方 B 层说明）。
 * @returns {{start: Date|null, end: Date|null, src: string}}
 */
function scanBodyClauses(text, anchor, { titleOk = false } = {}) {
  if (BODY_UNCONFIRMED.test(text)) return { start: null, end: null, src: '' }
  const body = articleText(text)
  const spans = clauseSpans(body)
  if (!spans.length) return { start: null, end: null, src: '' }
  const startVerbRe = new RegExp(BODY_START_VERB)
  const endVerbRe = new RegExp(BODY_END_VERB)
  const dateRe = new RegExp(`(?:自|从)?(${BODY_DATE}|${BODY_REL})${BODY_TIME}`, 'g')
  const dateTest = new RegExp(dateRe.source)
  const starts = []
  const ends = []

  for (let i = 0; i < spans.length; i++) {
    const own = spans[i]
    const next = spans[i + 1]
    const next2 = spans[i + 2]
    if (BODY_VETO.test(own.t)) continue
    // 联名语境：自己这句或前后分句有语境词；否则看 ±200 字里有没有「联名/联动/授权」；
    // 还不行就靠标题（调用方保证标题已过联名信号）——都没有就不认。
    const group = [spans[i - 1]?.t, own.t, next?.t, next2?.t].filter(Boolean).join('，')
    const win = body.slice(Math.max(0, own.s - 200), Math.min(body.length, own.e + 200))
    const ctxOk = titleOk || BODY_CTX_WORD.test(group) || BODY_STRONG_WORD.test(win)
    if (!ctxOk) continue

    for (const dm of own.t.matchAll(dateRe)) {
      const tok = dm[1]
      const after = own.t.slice(dm.index + dm[0].length)
      const before = own.t.slice(0, dm.index)
      const isRel = new RegExp(`^${BODY_REL}$`).test(tok)
      // 时间戳（2026-12-03 15:01:33 / 12-03 10:19）不是活动期，是门户正文里满地的发文时间与侧栏列表。
      // 注意 dateRe 已经把「15:01」吃进匹配里了，所以要看「匹配串 + 后面几个字」里有没有秒。
      const probe = own.t.slice(dm.index, dm.index + dm[0].length + 8)
      if (/\d{1,2}[：:]\d{2}[：:]\d{2}/.test(probe)) continue
      const isIso = /^\d{4}-/.test(tok)

      // 区间：12月4日至2月4日 / 10月30日5:00-11月30日24:00
      const rangeM = after.match(new RegExp(`^\\s*${RANGE_SEP}\\s*(${BODY_DATE})${BODY_TIME}`))
      if (rangeM && !isRel) {
        const s = parseAnyDate(tok, anchor)
        let e = parseAnyDate(rangeM[1], anchor)
        if (s && e) {
          if (e < s) e = new Date(e.getFullYear() + 1, e.getMonth(), e.getDate())
          starts.push({ d: s, src: '正文日期区间' })
          ends.push({ d: e, src: '正文日期区间' })
        }
        continue
      }

      // 结束：截止/销售至/持续营业至 + 日期
      if (endVerbRe.test(before) && !isRel) {
        const e = parseAnyDate(tok, anchor)
        if (e) ends.push({ d: e, src: '正文结束措辞' })
        continue
      }

      // 开始：日期后紧跟「起」或开售动词（中间允许少量不含数字/标点的修饰语，
      // 如「11月9日在伦敦牛津街旗舰店推出」「2026年11月19日随游戏同步发售」）；
      // 本句没有就看后 1~2 个分句——借用动词时要求：后句不含否决词，且**动词出现在后句自己的日期之前**
      // （否则那个动词属于后面那个日期，门户侧栏「…在12月3日完成全服更新维护，…魔域12月18日上线新资料片」
      // 就是这么误抽的）。
      const verbHere = new RegExp(`^[^，。；！？\\d]{0,14}(?:起|${BODY_START_VERB})`).test(after)
      let verbLater = false
      if (!verbHere && !isIso) {
        const tail = [next?.t, next2?.t].filter(Boolean).join('，')
        const vi = tail.search(startVerbRe)
        const di = tail.search(dateTest)
        verbLater = vi >= 0 && !BODY_VETO.test(tail) && (di === -1 || vi < di)
      }
      if (!verbHere && !verbLater) continue
      const d = isRel ? new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate()) : parseAnyDate(tok, anchor)
      if (!d) continue
      starts.push({ d, src: isRel ? '正文相对表述（今日/今晚）' : verbHere ? '正文日期+开售动词' : '正文日期+后句开售动词' })
    }
  }

  // 合理性窗口 + 合并（最早开始 / 最晚结束）
  const lo = addDays(anchor, -90)
  const hi = addDays(anchor, 400)
  const okStarts = starts.filter((x) => within(x.d, lo, hi))
  if (!okStarts.length) {
    const okEnds = ends.filter((x) => within(x.d, lo, hi))
    if (!okEnds.length) return { start: null, end: null, src: '' }
    const e = okEnds.reduce((a, b) => (b.d > a.d ? b : a))
    return { start: null, end: e.d, src: e.src }
  }
  const s = okStarts.reduce((a, b) => (b.d < a.d ? b : a))
  const okEnds = ends.filter((x) => x.d >= s.d && x.d <= addDays(s.d, 400))
  const e = okEnds.length ? okEnds.reduce((a, b) => (b.d > a.d ? b : a)) : null
  const multi = okStarts.length > 1 || okEnds.length > 1
  const src = `${s.src}${multi ? '（多候选取最早开始/最晚结束）' : ''}`
  return { start: s.d, end: e ? e.d : null, src }
}

function parseCnDate(token, anchor) {
  let m = token.match(/^(\d{4})年(\d{1,2})月(\d{1,2})日$/)
  if (m) return fmt(new Date(+m[1], +m[2] - 1, +m[3]))
  m = token.match(/^(\d{1,2}|十[一二]?|[一二三四五六七八九])月(\d{1,2})日$/)
  if (m) return fmt(resolveYear(monthOf(m[1]), +m[2], anchor))
  return null
}

/**
 * 从正文文本补抽活动期。只填空缺，不覆盖标题已抽到的事实。
 * @param {string} text 正文容器内的纯文本
 * @param {string|null} pubDate 发文日，用作年份锚点与语义兜底的下界
 * @param {{title?: string}} [opts] title 用来判断「标题是否已带联名信号」（正文语境词缺失时的兜底）
 */
export function extractPeriodFromBody(text, pubDate = null, opts = {}) {
  const t = String(text || '').replace(/\s+/g, ' ')
  const anchor = pubDate ? new Date(`${pubDate}T00:00:00`) : new Date()
  const titleOk = /(×|(?<![A-Za-z])[xX](?![A-Za-z])|联名|联动|合作|携手|周边|授权)/.test(String(opts.title || ''))
  let start = null
  let end = null
  let source = ''

  // 1. 上下文词 + 日期区间："预订时间：2026年11月25日（周三）~2026年12月14日（周一）"
  let m = t.match(new RegExp(BODY_CTX + '[：:]?\\s*(' + DATE_TOKEN + ')[^0-9]{0,12}[~～\\-—至到]\\s*(' + DATE_TOKEN + ')'))
  if (m) {
    start = parseCnDate(m[1], anchor)
    end = parseCnDate(m[2], anchor)
    source = '正文活动期区间'
  }

  // 2. 上下文词 + 单个日期："发售时间：12月4日"
  if (!start) {
    m = t.match(new RegExp(BODY_CTX + '[：:]?\\s*(' + DATE_TOKEN + ')'))
    if (m) {
      start = parseCnDate(m[1], anchor)
      source = '正文开售时间'
    }
  }

  // 3. 结束措辞 + 日期："活动截止12月20日"
  if (!end) {
    m = t.match(new RegExp('(?:截止|结束|下线|停售)(?:日期|时间)?[：:]?\\s*(' + DATE_TOKEN + ')'))
    if (m) {
      end = parseCnDate(m[1], anchor)
      if (!source) source = '正文截止日'
    }
  }

  // 4. 分句扫描（2026-12-09 加）：只填空缺，不覆盖上面已经抽到的事实
  if (!start || !end) {
    const scan = scanBodyClauses(t, anchor, { titleOk })
    if (!start && scan.start) {
      start = fmt(scan.start)
      source = scan.src
    }
    if (!end && scan.end) {
      end = fmt(scan.end)
      if (!source) source = scan.src
    }
  }

  // 5. 语义兜底：正文明说已在卖但没写日期 → 官宣日作为开始日下界（推断，标清楚）。
  //    两个前提：① 原文自己说"尚未公布/正与潜在合作方"时不给兜底（未官宣的不给活动期）；
  //    ② 措辞必须落在**带联名语境的分句**里——游民星空每篇文末都有「全收集工具站现已上线」
  //    这类站点自营位，旧写法整篇正则一扫就把它们当成"已在售"（实测误抽过玩家开箱贴）。
  if (!start && !BODY_UNCONFIRMED.test(t)) {
    // 两类措辞分开对待：
    //   强标记「即日起 / 同步上线 / 同步上架」本身就是「从现在起」，不需要额外语境；
    //   弱标记「现已/已/正式 + 发售·上线·开售·上新…」必须带联名实体词（own 或相邻分句），
    //   否则站点自营位（游民星空文末的「全收集工具站现已上线」）会被当成在售。
    const ONSALE_STRONG = /即日起|同步上线|同步上架/
    const ONSALE_WEAK = /(?:现已|已|正式)[^，。；！？]{0,16}?(?:发售|上线|开售|开启|登场|上新|上架|预售)/
    const spans = clauseSpans(articleText(t))
    const hasCtx = (i) =>
      BODY_ONSALE_CTX.test(spans[i]?.t || '') || BODY_ONSALE_CTX.test(spans[i - 1]?.t || '') || BODY_ONSALE_CTX.test(spans[i + 1]?.t || '')
    const hit = spans.find(
      (c, i) => !BODY_VETO.test(c.t) && (ONSALE_STRONG.test(c.t) || (ONSALE_WEAK.test(c.t) && hasCtx(i))),
    )
    if (hit) {
      start = fmt(anchor)
      source = '正文在售措辞（官宣日下界）'
    }
  }

  if (start && end && end < start) {
    const e = new Date(`${end}T00:00:00`)
    end = fmt(new Date(e.getFullYear() + 1, e.getMonth(), e.getDate()))
  }
  return { start_date: start, end_date: end, date_source: source }
}

// 阶段推断：只影响徽章与排序，不参与过滤，所以可以宽松些。
// upcoming = 还没开卖（预告/预热/企划/即将）
// live     = 已经在卖（现已/正式/开启/上架/预售中）
const UPCOMING_RE =
  /即将|定档|预告|预热|抢先看|抢先|企划启动|企划中|概念展示|首次展出|首展|解禁|公开|情报|敬请期待|Coming|coming|预定开启|将于|预计|计划于|待发售|尚未发售/
const LIVE_RE =
  /现已|已开启|已开始|正式上线|正式发售|正式登场|已上架|上架|开售|发售中|预售中|开启预定|开启预售|卡池开启|来袭|登场|现货|限时发售|同步上架|上线|开贩|开池/

export function inferPhase(title) {
  const t = String(title || '')
  // 「即将发售」优先于「发售」，所以先判 upcoming
  if (UPCOMING_RE.test(t)) return 'upcoming'
  if (LIVE_RE.test(t)) return 'live'
  return ''
}

// 命令行自测：node src/period.js（只在作为入口脚本时跑，被 collect.js import 时不跑）
if (process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('/period.js')) {
  const samples = [
    ['4周年即将启幕！《太空杀》×《十日终焉》联动定档12月4日', '2026-11-28'],
    ['TANITA×初音未来联动电子体温计 已开始预售！', '2026-11-25'],
    ['哥斯拉×Fender 电吉他即将发售', '2026-11-25'],
    ['假面骑士55周年 x上海交通卡 实体卡正式上线', '2026-11-20'],
    ['奥特曼60周年立体剧场书礼盒惊喜上线！', '2026-11-18'],
    ['哥斯拉×Fender 电吉他 12月4日-12月20日限时发售', '2026-11-25'],
    ['活动截止12月31日', '2026-12-01'],
    ['2026年12月4日正式开售', '2026-11-20'],
    ['即日起开售', '2026-12-01'],
    ['瑞幸欢迎比奇堡的居民入驻！', '2026-12-02'],
    ['假面骑士×Artverse 头雕系列vol.1 上海CTE玩具展 首次展出', '2026-11-10'],
    ['1月5日开启预售', '2026-12-20'],
    ['12月初音未来×瑞幸联动开启', '2026-12-01'],
    ['胖东来生活广场12月底闭店 周边已有商户搬走', '2026-12-01'],
    // 2026-12-08 新增：裸「中」不得推断日期（只认「中旬」）
    ['12月中国首店联名开启', '2026-12-06'],
    ['9月中秋限定联名', '2026-12-06'],
    ['3月中央大街快闪联名', '2026-12-06'],
    ['12月中旬限定联名', '2026-12-06'],
  ]
  for (const [t, d] of samples) {
    console.log(JSON.stringify({ ...extractPeriod(t, d), phase: inferPhase(t) }), '<=', t)
  }
  const bodySamples = [
    ['■价格：3,520日元（含税） ■预订时间：2026年11月25日（周三）~2026年12月14日（周一）至15：00', '2026-11-25'],
    ['免费联动更新已正式上线，伴随Switch 2版发售同步登陆全平台', '2026-11-06'],
    ['活动时间：12月4日至12月20日', '2026-12-01'],
    ['售卖时间：12月4日 发售地点：全国门店', '2026-12-01'],
    ['活动截止12月31日', '2026-12-01'],
    ['上市时间：2024-04-26 游戏标签：角色扮演', '2026-11-06'],
  ]
  for (const [t, d] of bodySamples) {
    console.log(JSON.stringify(extractPeriodFromBody(t, d)), '<=body', t)
  }
}