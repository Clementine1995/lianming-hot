// candidates.js —— 未知 IP / 品牌候选探测（人工确认后手动加进 dicts.js，本脚本**不写词表**）
//
// 为什么需要：dicts.js 的两张表决定 brand/ip 的方向（约定 11 / B1）。表里没有的实体，方向就只能
// 沿用「左品牌 / 右 IP」的旧约定，于是 `异环×炫迈`、`索尼×孤独摇滚` 这类会拆反或拆得不准。
// 与其凭感觉补词，不如定期跑一遍本脚本：把采集产物里「没命中词表」的实体名按频次排出来，
// 人看一眼确认后手动加表——**只提示、不自动写入**（自动写词表会把噪声词洗成「已知实体」）。
//
// 扫描对象：data/lianming.json（已入库）+ data/review-queue.json（discovery 源没过正文确证的线索）。
// 候选来源（按可信度，level 高的优先）：
//   field(3) 拆出来的 brand / ip_name 本身没命中词表 —— 最可信，已经是实体形状
//   book (2) 标题《》里的名字没命中词表 —— 漏识别的 IP
//   side (1) 分隔符两侧的开头片段没命中 —— 方向判不准的那类（最弱，只做提示）
// 同一标题里若两个候选互相包含（如 `Miu Miu` 与 `Miu`、`五粮液` 与 `五粮液·一见倾心`），
// 只保留 level 更高的那个，避免把片段和全名各报一次。
//
// 用法：
//   node src/candidates.js                # 默认 min=1，写 data/candidates.json + data/candidates.md
//   node src/candidates.js --min=2 --top=20
//   node src/candidates.js --json=out.json --md=out.md
//   node src/candidates.js --strict       # 旧严格口径：名字里含已知实体的候选直接丢弃（默认改为保留 + 低置信）
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { ENTITY_DICT, roleOf } from './dicts.js'
import { isEntityLike } from './split.js'
import { isRumor, isNoise, isNewsStory } from './collect.js'

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, '').split('=')
    return [k, v === undefined ? true : v]
  }),
)
const MIN = Number(args.min || 1)
const TOP = Number(args.top || 30)
const STRICT = !!args.strict
const OUT_JSON = args.json || new URL('../data/candidates.json', import.meta.url)
const OUT_MD = args.md || new URL('../data/candidates.md', import.meta.url)

const SOURCES = [
  { path: new URL('../data/lianming.json', import.meta.url), label: 'data/lianming.json' },
  { path: new URL('../data/review-queue.json', import.meta.url), label: 'data/review-queue.json' },
]

// ---------- 词级过滤：宁可少而准 ----------
// 活动词 / 传闻词 / 描述尾巴（DESCRIPTIVE_RE 在 split.js 里，这里补词级噪声）
const TERM_NOISE_RE =
  /活动|联名|联动|合作|携手|跨界|官宣|宣布|正式|即将|将于|定档|发售|开售|预售|上线|推出|上新|首发|来袭|开启|登场|亮相|公布|公开|曝光|揭晓|限定|周边|礼盒|礼包|套餐|系列|新品|新款|同款|主题|宣传|海报|视频|图片|造型|外观|设计|详情|一览|回应|表示|传闻|网传|疑似|据传|爆料|或将|有望|网友|玩家|官方|全国|全球|线下|线上|国内|海外|限时|免费|抽奖|福利|攻略|盘点|回顾|合集|推荐|评测|开箱|体验|上手|你|我|他|她|它|这|那|在|为|把|将|让|带|邀|请|陪|的|与|和|及|等|再|又|也|都|就|被|从|到|向|对|给|用|送|赠|领|抢|购|买|卖|售|价|起|仅|共|全|半/

// 纯通用名词 / 品类词（整词命中就丢）：不是实体名
const GENERIC_RE =
  /^(公司|集团|有限|股份|科技|文化|传媒|品牌|厂牌|门店|旗舰店|小程序|会员|游戏|手游|网游|单机|主机|动漫|动画|漫画|小说|影视|电影|电视剧|综艺|明星|偶像|歌手|演员|潮玩|手办|盲盒|扭蛋|毛绒|玩偶|模型|积木|卡牌|咖啡|奶茶|茶饮|餐饮|食品|饮料|美妆|护肤|服饰|鞋服|官方|玩家|网友|活动|联名|联动|合作|周边|礼盒|礼包|套餐|套装|系列|新品|上新|首发|预售|发售|开售|上线|限定|主题|同人|二次元|谷子|周边店|便利店|超市|商场|酒店|机场|高铁|地铁|银行|保险|汽车|手机|电脑|耳机|键盘|鼠标|显卡|外设|电竞|直播|短视频|公众号|微博|小红书|抖音|B站|哔哩哔哩|腾讯|网易|米哈游|鹰角|叠纸|库洛|完美世界|腾讯游戏|网易游戏|一番赏|手帐|手柄|痛车|明信片|海报|立牌|徽章|挂件|贴纸|包袋|鞋型|新鞋|口袋琴|三模|试纸|引擎|浏览器|好物|文创|非遗|餐饮品牌|精细收藏|纪念|专属|装扮|经典|续写|惊喜|要求|只有)$/

// 标题党 / 叙述词：出现在候选词里说明取到的是句子片段而不是实体名
const DESC_RE =
  /超人气|超帅|紧跟潮流|强强联合|迎接惊喜|有点东西|长腿翘臀|围剿|要求|只有|实拍展示|最新发文|巨制|好礼|痛车|明信片|同步|餐饮品牌|非遗|世界艾滋病日|深耕|美女|拉满|一柄难求|别错过|惊喜|联盟|好物|精细收藏|纪念|文创|试纸|引擎|浏览器|专属|装扮|经典|续写|三模|倒计时|克价|日报|首发|登场|亮相|发售|拉满|都在|登场|它|她|他/

// 实体名 + 产品尾巴（`PS5手柄` / `cubyfun口袋琴` / `奥特绒绒第四弹`）：尾巴不是 IP 的一部分
const PRODUCT_TAIL_RE =
  /(手柄|键盘|鼠标|耳机|口袋琴|鞋型|新鞋|包袋|套装|礼盒|礼包|系列|第\s*\d*\s*[弹期代季版]|弹|款|机|卡|杯|面|盒|瓶|罐|袋|衣|裤|帽|袜|妆|毛绒|玩偶|盲盒|一番赏|手帐|模型|手办|积木人|英雄令|引|蛋|球|书|笔|票|券|贴|徽章|立牌|挂件|海报|明信片|痛车|琴|包|鞋|表|灯|毯|垫|杯垫|好物|试纸|引擎|浏览器|装扮|专属|经典|续写|文创|非遗|精细收藏|纪念|三模)$/

// 量词/产品词开头（`款可孚` / `套XX`）：拆分把量词留在了名字里
const PRODUCT_HEAD_RE = /^(款|套|盒|包|杯|瓶|张|份|次|场|季|周|天|弹|版|型|号|价|元|件|只|个|条|支|台|辆)/

// 月份（`九月面包超人海外商品信息` 的 brand 被拆成「九月」）
const MONTH_RE = /^(一|二|三|四|五|六|七|八|九|十|十一|十二)月$/

// 数字类：纯数字、日期、金额、数量、年初
const NUMERIC_RE = /^\d+$|\d+\s*(年|月|日|周年|元|块|折|款|件|套|盒|包|杯|瓶|张|份|次|场|季|周|天|小时|分钟|秒|万|亿)|^\d+[.．]\d+|^(19|20)\d{2}/

// 内部还带引号/括号：说明是从长句里截出来的片段，不是干净实体名
const INNER_PUNCT_RE = /[“”‘’"'《》「」『』【】\[\]()（）]/

// 名字里带行业/公司后缀 → 多半是品牌方（只影响 suggest 提示，不影响是否入选）
const BRANDISH_RE =
  /咖啡|茶|甜|饮|餐饮|酒店|电器|地图|银行|保险|网络|科技|玩具|积木|服饰|美妆|护肤|数码|电子|汽车|航空|传媒|文化|集团|实业|股份|工作室|便利店|超市|商场|旗舰店|盲盒|毛绒|玩偶|生煎|优品|有礼|智玩|捞$/

const DICT_NORM = [...new Set(ENTITY_DICT.map((w) => w.toLowerCase().replace(/\s+/g, '')))]
const DICT_ORIG = new Map(ENTITY_DICT.map((w) => [w.toLowerCase().replace(/\s+/g, ''), w]))
// 纯英文词条太短会误伤（`eva` 命中 `EVANGELION`），子串判定要求更长的词条
const minSubLen = (w) => (/^[a-z0-9]+$/.test(w) ? 4 : 2)

const STRIP_CHARS = '\\s《》「」『』【】\\[\\]()（）·・\\-—~～…．.丨｜|/\\\\"\'“”‘’*+&＆'

function normTerm(s) {
  return String(s || '')
    .trim()
    .replace(/^[【\[（(][^】\]）)]{0,12}[】\]）)]\s*/, '') // 开头【栏目名】
    .replace(new RegExp(`^[${STRIP_CHARS}]+|[${STRIP_CHARS}]+$`, 'g'), '')
    .replace(/\s+/g, ' ')
    .trim()
}

const normKey = (s) => s.toLowerCase().replace(/\s+/g, '')

function isFragment(term) {
  const n = normKey(term)
  if (n.length < 2) return true
  return DICT_NORM.some((w) => w.length > n.length && w.includes(n))
}

/**
 * 候选词里**包含**一个已知实体（`史努比续写冬雪圣诞篇章` / `布鲁可积木人・英雄令第` / `影之刃海底捞`）。
 * 这类词**不直接丢**——它可能就是「已知 IP 的新联名写法」或真正的新 IP，只是名字里带了已知实体；
 * 默认保留并打 `contains-known-entity` 低置信标注，由人看示例标题判断（`--strict` 才恢复旧的直接丢弃）。
 * 已知实体的前 3 字也算命中（`影之刃` 之于 `影之刃零`）。
 * 返回命中的已知实体名（最多取前 3 个），没命中返回空数组。
 */
function knownEntityHits(term) {
  const n = normKey(term)
  if (n.length < 3) return []
  const hits = []
  for (const w of DICT_NORM) {
    if (w === n || w.length < minSubLen(w)) continue
    if (n.includes(w)) {
      hits.push(DICT_ORIG.get(w) || w)
    } else if (w.length >= 4 && /[\u4e00-\u9fff]/.test(w) && n.includes(w.slice(0, 3))) {
      // 前 3 字规则只给中文词条用：英文/带音标词条前 3 字母太容易撞
      // （`hacipupu` 的 `hac` 命中 `shakeshack`、`Maison Kitsuné` 的 `Mai` 命中 `bellemaison`）
      hits.push(`${DICT_ORIG.get(w) || w}（前 3 字）`)
    }
    if (hits.length >= 3) break
  }
  return hits
}

/**
 * 词级闸：像不像一个还没收录的实体名。
 * 返回 `{ term, known }`（known = 名字里包含的已知实体），不通过返回 null。
 */
function accept(term) {
  const t = normTerm(term)
  if (!t) return null
  if (t.length < 2 || t.length > 16) return null
  if (!isEntityLike(t)) return null // 长度/描述词/空书名号
  if (TERM_NOISE_RE.test(t)) return null
  if (GENERIC_RE.test(t.replace(/\s+/g, ''))) return null
  if (NUMERIC_RE.test(t)) return null
  if (DESC_RE.test(t)) return null
  if (PRODUCT_TAIL_RE.test(t)) return null
  if (PRODUCT_HEAD_RE.test(t)) return null
  if (MONTH_RE.test(t)) return null
  if (INNER_PUNCT_RE.test(t)) return null
  if (/\d/.test(t) && t.length > 8) return null // 型号串（樱桃PIXIU80三模键盘…）
  if (/^[A-Za-z]$|^[^\p{L}\p{N}]+$/u.test(t)) return null
  if (roleOf(t) !== '') return null // 已经在词表里（含别名、宽松子串）
  if (isFragment(t)) return null // 整个词是某个已知实体的子串（`初音` 之于 `初音未来`）
  const known = knownEntityHits(t)
  if (known.length && STRICT) return null
  return { term: t, known }
}

// ---------- 从标题里取「分隔符两侧的开头片段」 ----------
const SEP_RE = /×|(?<![A-Za-z])[xX](?![A-Za-z])|[&＆](?![A-Za-z])|携手|联动|联名/
const HEAD_STOP_RE =
  /[，,。！!？?；;：:｜|「」『』\s]|(?:画出|呈现|打造|推出|开启|一起|共赴|共同|携手|联动|联名|合作|官宣|宣布|上线|发售|开售|预售|来袭|登场|限定|活动|礼盒|周边|系列|新品|上新|首发|正式|即将|将于|曝光|公布|亮相|主题|同款|带来|邀请|为|在|的)/

function headOf(seg) {
  let t = String(seg || '').trim()
  if (!t) return ''
  const book = t.match(/^《([^》]{1,40})》/)
  if (book) return book[1].trim()
  t = t.replace(/^[【\[（(][^】\]）)]{0,12}[】\]）)]\s*/, '')
  const stop = t.search(HEAD_STOP_RE)
  const head = stop > 0 ? t.slice(0, stop) : t
  return head.trim().slice(0, 16)
}

// ---------- 主流程 ----------
const LEVEL = { brand: 3, ip: 3, book: 2, left: 1, right: 1 }
const agg = new Map() // 归一化词 → { term, sides: Map, items: Set, examples: [] }
const stats = {
  items: 0,
  skippedNoise: 0,
  emptyBrand: 0,
  emptyIp: 0,
  emptyBrandWithSep: 0,
  unknownEntity: 0,
  missedBook: 0,
  unknownSide: 0,
  dedupDropped: 0,
  termsSeen: 0,
  lowConfidence: 0,
}
const gaps = { missingBrand: [], missingIp: [] }

function add(rawTerm, side, it, from, rev = '', paired = false) {
  const ok = accept(rawTerm)
  if (!ok) return ''
  const { term, known } = ok
  const key = normKey(term)
  let rec = agg.get(key)
  if (!rec) {
    rec = {
      term,
      sides: new Map(),
      items: new Set(),
      examples: [],
      rev: { ip: 0, brand: 0 },
      pair: 0,
      known: new Set(),
    }
    agg.set(key, rec)
  }
  rec.sides.set(side, (rec.sides.get(side) || 0) + 1)
  if (rev) rec.rev[rev]++
  if (paired) rec.pair++
  for (const k of known) rec.known.add(k)
  const itemKey = it.url || it.title
  if (!rec.items.has(itemKey)) {
    rec.items.add(itemKey)
    if (rec.examples.length < 3) {
      rec.examples.push({
        side,
        from,
        title: it.title,
        url: it.url || '',
        source: it.source || '',
        brand: it.brand || '',
        ip_name: it.ip_name || '',
      })
    }
  }
  return key
}

const loaded = []
for (const src of SOURCES) {
  if (!existsSync(src.path)) continue
  const raw = JSON.parse(readFileSync(src.path, 'utf8'))
  const items = Array.isArray(raw) ? raw : raw.items || []
  loaded.push({ label: src.label, count: items.length })
  for (const it of items) {
    const title = String(it.title || '').trim()
    if (!title) continue
    stats.items++
    // 整条是传闻/噪声/新闻叙事 → 不采信（噪声词表复用 collect.js 的口径）
    if (isRumor(title) || isNoise(title) || isNewsStory(title)) {
      stats.skippedNoise++
      continue
    }
    const hasSep = SEP_RE.test(title)
    if (!it.brand) {
      stats.emptyBrand++
      // brand 空但标题明明有分隔符 → 疑似漏拆品牌方（纯授权动态 brand 本来就空，不算）
      if (hasSep) {
        stats.emptyBrandWithSep++
        if (gaps.missingBrand.length < 40) {
          gaps.missingBrand.push({ title, url: it.url || '', source: it.source || '', ip_name: it.ip_name || '' })
        }
      }
    }
    if (!it.ip_name) {
      stats.emptyIp++
      if (gaps.missingIp.length < 40) {
        gaps.missingIp.push({ title, url: it.url || '', source: it.source || '', brand: it.brand || '' })
      }
    }

    // 先按 level 收集本条标题的候选，再做「互相包含只留一条」
    const found = []
    const push = (rawTerm, side, from, rev = '', paired = false) => {
      const ok = accept(rawTerm)
      if (ok) found.push({ term: ok.term, side, from, rev, paired, key: normKey(ok.term), level: LEVEL[side] || 1 })
    }
    // ① 拆出来的 brand / ip_name 本身没命中词表（最可信：已经是实体形状）
    //    rev：对面那一侧是已知实体且角色相反 → 这条大概率是「拆反了」（B1 的已知边界）
    //    paired：对面那一侧也没命中词表、且不在书名号里 → 两边都是新词，方向无从判断
    const inBook = (name) => !!name && new RegExp(`《[^》]*${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^》]*》`).test(title)
    const brandUnknown = !!it.brand && roleOf(it.brand) === ''
    const ipUnknown = !!it.ip_name && roleOf(it.ip_name) === ''
    if (brandUnknown) {
      stats.unknownEntity++
      push(it.brand, 'brand', '字段', roleOf(it.ip_name) === 'brand' ? 'ip' : '', ipUnknown && !inBook(it.ip_name))
    }
    if (ipUnknown) {
      stats.unknownEntity++
      push(it.ip_name, 'ip', '字段', roleOf(it.brand) === 'ip' ? 'brand' : '', brandUnknown && !inBook(it.brand))
    }
    // ② 标题《》里的名字没命中词表（漏识别的 IP）
    for (const m of title.matchAll(/《([^》]{1,40})》/g)) {
      const name = m[1].trim()
      if (name && roleOf(name) === '') {
        stats.missedBook++
        push(name, 'book', '书名号')
      }
    }
    // ③ 分隔符两侧开头片段没命中（方向判不准的那类）
    const sep = title.match(SEP_RE)
    if (sep) {
      const left = headOf(title.slice(0, sep.index))
      const right = headOf(title.slice(sep.index + sep[0].length))
      if (left && roleOf(left) === '') {
        stats.unknownSide++
        push(left, 'left', '分隔符左侧')
      }
      if (right && roleOf(right) === '') {
        stats.unknownSide++
        push(right, 'right', '分隔符右侧')
      }
    }

    found.sort((a, b) => b.level - a.level || b.key.length - a.key.length)
    const kept = []
    for (const f of found) {
      if (kept.some((k) => k.key === f.key)) {
        // 同一个词在同一条标题里出现两次（既是字段值又是书名号名）→ 合并计数，不算重复
        add(f.term, f.side, it, f.from, f.rev, f.paired)
        continue
      }
      if (kept.some((k) => k.key.includes(f.key) || f.key.includes(k.key))) {
        stats.dedupDropped++
        continue
      }
      kept.push(f)
      add(f.term, f.side, it, f.from, f.rev, f.paired)
    }
  }
}

// ---------- 排序与建议归类 ----------
function suggest(rec) {
  const s = Object.fromEntries(rec.sides)
  const rev = rec.rev || { ip: 0, brand: 0 }
  const ipish = (s.ip || 0) + (s.book || 0) + (s.right || 0)
  const brandish = (s.brand || 0) + (s.left || 0)
  const known = (s.ip || 0) + (s.book || 0) + (s.brand || 0)
  if (BRANDISH_RE.test(rec.term)) return { suggest: 'brand', hint: '名字带行业/公司后缀，多半是品牌方' }
  // 疑似拆反：在品牌位但对面是已知品牌 / 在 IP 位但对面是已知 IP（约定 11 的已知边界）
  if (rev.ip > 0 && rev.ip >= (s.brand || 0)) {
    return { suggest: 'ip', hint: '在品牌位、对面却是已知品牌 → 疑似拆反，多半是 IP' }
  }
  if (rev.brand > 0 && rev.brand >= (s.ip || 0)) {
    return { suggest: 'brand', hint: '在 IP 位、对面却是已知 IP → 疑似拆反，多半是品牌' }
  }
  // 书名号里的名字基本都是作品/IP（哪怕它被拆到了品牌位）
  if ((s.book || 0) > 0 && (s.brand || 0) <= (s.book || 0)) {
    return { suggest: 'ip', hint: '以《》作品名出现' }
  }
  // 两边都是未收录实体（IP×IP 或 品牌×品牌）→ 方向无从判断，只提示
  if ((rec.pair || 0) > 0 && (s.brand || 0) + (s.ip || 0) <= (rec.pair || 0)) {
    return { suggest: 'unknown', hint: '与另一个未收录实体成对出现，方向待定（IP×IP 或 品牌×品牌）' }
  }
  // 只有 left/right（纯标题片段）时不能断言，只能提示它常出现在哪一侧
  if (!known) {
    if (ipish > brandish) return { suggest: 'unknown', hint: '多在分隔符右侧（通常是 IP）' }
    if (brandish > ipish) return { suggest: 'unknown', hint: '多在分隔符左侧（通常是品牌）' }
    return { suggest: 'unknown', hint: '左右都出现过' }
  }
  if ((s.ip || 0) + (s.book || 0) > (s.brand || 0)) return { suggest: 'ip', hint: '以 IP 身份出现' }
  if ((s.brand || 0) > (s.ip || 0) + (s.book || 0)) return { suggest: 'brand', hint: '以品牌身份出现' }
  return { suggest: 'both', hint: '既当过 IP 也当过品牌（角色不明）' }
}

const CONF_RANK = { high: 0, mid: 1, low: 2 }

const candidates = [...agg.values()]
  .map((rec) => {
    const { suggest: sug, hint } = suggest(rec)
    const s = Object.fromEntries(rec.sides)
    const known = [...rec.known]
    const flags = known.length ? ['contains-known-entity'] : []
    // 置信度：名字里含已知实体 → low（可能是「已知实体+尾巴」，也可能是真新 IP，人工判断）；
    //        在 brand/ip_name 字段里出现过 → high；只在书名号/分隔符片段里 → mid
    const confidence = flags.length ? 'low' : (s.brand || 0) + (s.ip || 0) > 0 ? 'high' : 'mid'
    return {
      term: rec.term,
      freq: rec.items.size,
      confidence,
      flags,
      known,
      suggest: sug,
      hint,
      sides: s,
      reversed: rec.rev,
      paired: rec.pair,
      examples: rec.examples,
    }
  })
  .filter((c) => c.freq >= MIN)
  .sort(
    (a, b) =>
      b.freq - a.freq || CONF_RANK[a.confidence] - CONF_RANK[b.confidence] || a.term.localeCompare(b.term, 'zh'),
  )

stats.termsSeen = agg.size
stats.lowConfidence = candidates.filter((c) => c.confidence === 'low').length

const out = {
  generatedAt: new Date().toISOString().slice(0, 10),
  note: '人工确认后手动加进 src/dicts.js（IP_NAMES / BRAND_NAMES / BOTH / *_ALIASES）。本脚本不写词表。',
  params: { min: MIN, top: TOP, strict: STRICT },
  sources: loaded,
  stats,
  gaps,
  candidates,
}
writeFileSync(OUT_JSON, JSON.stringify(out, null, 2), 'utf8')

const cell = (s, n = 40) => String(s || '').replace(/\|/g, '/').slice(0, n)
const md = []
md.push(`# 未知 IP / 品牌候选（${out.generatedAt}）`)
md.push('')
md.push(`> 人工确认后手动加进 \`src/dicts.js\`；本表由 \`npm run candidates\` 生成，**不自动写词表**。`)
md.push('')
md.push(
  `- 扫描：${loaded.map((l) => `${l.label} ${l.count} 条`).join('、') || '（无数据）'}；共 ${stats.items} 条，剔噪声 ${stats.skippedNoise} 条`,
)
md.push(
  `- 命中点：未命中词表的字段 ${stats.unknownEntity} 次、书名号 ${stats.missedBook} 次、分隔符两侧 ${stats.unknownSide} 次；同条标题内互相包含被去重 ${stats.dedupDropped} 次`,
)
md.push(
  `- 缺口：brand 空 ${stats.emptyBrand} 条（其中标题有分隔符、疑似漏拆品牌 ${stats.emptyBrandWithSep} 条）；ip_name 空 ${stats.emptyIp} 条`,
)
md.push(
  `- 候选词 ${agg.size} 个，频次 ≥ ${MIN} 的 ${candidates.length} 个：正常 ${candidates.length - stats.lowConfidence} 个、低置信 ${stats.lowConfidence} 个${STRICT ? '（--strict：含已知实体的已丢弃）' : ''}`,
)
const normal = candidates.filter((c) => c.confidence !== 'low')
const low = candidates.filter((c) => c.confidence === 'low')
md.push('')
md.push(`## 候选（${normal.length} 个，下表取前 ${Math.min(TOP, normal.length)}）`)
md.push('')
md.push('| 候选词 | 频次 | 置信 | 建议归类 | 依据 | 示例标题 |')
md.push('|---|---:|---|---|---|---|')
for (const c of normal.slice(0, TOP)) {
  md.push(`| \`${c.term}\` | ${c.freq} | ${c.confidence} | ${c.suggest} | ${c.hint} | ${cell(c.examples[0]?.title)} |`)
}
md.push('')
md.push('频次 = 出现在多少条不同条目里。`unknown` 表示只在标题片段里出现过、无法断言角色。')
if (low.length) {
  md.push('')
  md.push(`## 低置信候选：名字里含已知实体（${low.length} 个，下表取前 ${Math.min(TOP, low.length)}）`)
  md.push('')
  md.push('> 可能是「已知实体 + 尾巴」的脏拆分，也可能是**真的新 IP 只是名字里带已知实体**——默认保留，人工看示例标题判断。')
  md.push('')
  md.push('| 候选词 | 频次 | 命中的已知实体 | 建议归类 | 示例标题 |')
  md.push('|---|---:|---|---|---|')
  for (const c of low.slice(0, TOP)) {
    md.push(`| \`${c.term}\` | ${c.freq} | ${c.known.join('、')} | ${c.suggest} | ${cell(c.examples[0]?.title)} |`)
  }
}
if (gaps.missingBrand.length) {
  md.push('')
  md.push(`## 疑似漏拆品牌（brand 为空但标题有分隔符，${gaps.missingBrand.length} 条）`)
  md.push('')
  md.push('| 标题 | 已拆出的 IP | 来源 |')
  md.push('|---|---|---|')
  for (const g of gaps.missingBrand.slice(0, 20)) md.push(`| ${cell(g.title)} | ${cell(g.ip_name, 16)} | ${cell(g.source, 20)} |`)
}
if (gaps.missingIp.length) {
  md.push('')
  md.push(`## ip_name 为空（${gaps.missingIp.length} 条）`)
  md.push('')
  md.push('| 标题 | 已拆出的品牌 | 来源 |')
  md.push('|---|---|---|')
  for (const g of gaps.missingIp.slice(0, 20)) md.push(`| ${cell(g.title)} | ${cell(g.brand, 16)} | ${cell(g.source, 20)} |`)
}
writeFileSync(OUT_MD, md.join('\n') + '\n', 'utf8')

console.log(
  `扫描 ${stats.items} 条（剔噪声 ${stats.skippedNoise}）→ 候选词 ${agg.size} 个，频次 ≥${MIN} 的 ${candidates.length} 个（正常 ${candidates.length - stats.lowConfidence} / 低置信 ${stats.lowConfidence}）${STRICT ? ' · --strict' : ''}`,
)
console.log(
  `缺口：brand 空 ${stats.emptyBrand}（疑似漏拆 ${stats.emptyBrandWithSep}）、ip 空 ${stats.emptyIp}；同条去重丢掉 ${stats.dedupDropped} 个片段`,
)
console.log(`已写 ${OUT_JSON.pathname || OUT_JSON}`)
console.log(`已写 ${OUT_MD.pathname || OUT_MD}`)
console.log('')
for (const c of normal.slice(0, Math.min(TOP, 15))) {
  console.log(`  ${String(c.freq).padStart(2)}  ${c.term.padEnd(14, '　')} ${c.confidence.padEnd(4)} ${c.suggest.padEnd(7)} ${c.hint}`)
}
if (low.length) {
  console.log(''  )
  console.log(`  低置信（名字里含已知实体，需人工判断）${low.length} 个：`)
  for (const c of low.slice(0, Math.min(TOP, 10))) {
    console.log(`  ${String(c.freq).padStart(2)}  ${c.term.padEnd(14, '　')} low  含 ${c.known.join('、')}`)
  }
}
if (!candidates.length) console.log('  （没有候选：词表覆盖当前数据，或被过滤规则全部挡掉）')
