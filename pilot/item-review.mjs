// 逐项业务审核（PASS / HOLD / REJECT）。只读取本批已核实材料，访问模型与数据库均不在此处。
// 审核绑定到 批次 + 原文版本 + 场次；正式冻结计划仅接纳 PASS 项，HOLD/REJECT 单独隔离。
import { citedLines, bodyScenes } from './recognition-protocol.mjs'
import { hash, urlKey } from './store.mjs'
import { normalizeName } from './entities.mjs'

export const REVIEW_KIND = 'item-review-plan'
export const REVIEW_VERSION = 1
export const REVIEW_STATUSES = Object.freeze(['PASS', 'HOLD', 'REJECT'])
export const ACTIONABLE = Object.freeze(['create', 'split', 'append'])

const norm = s => (typeof s === 'string' ? normalizeName(s) : '')
const aliasKey = s => norm(s).replace(/[\s和与及&、・·\-—（）()《》「」]/g, '')
const cleanText = s => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : '')
const clip = (s, n = 420) => {
  const t = cleanText(s)
  return t.length > n ? t.slice(0, n) + '…' : t
}

export const reviewKey = ({ url, version = null, fragmentId = 's1' }) =>
  JSON.stringify([urlKey(url, true), version ?? null, fragmentId ?? 's1'])

export function reviewBindings(args) {
  return Object.fromEntries(['before', 'raw', 'checks', 'recognition', 'evidence', 'matches', 'changes']
    .map(k => [k, hash(args?.[k] ?? null)]))
}

const manualStatus = entry => {
  if (!entry || typeof entry !== 'object') return null
  const raw = entry.status ?? entry.decision ?? entry.review
  if (typeof raw !== 'string') return null
  const s = raw.trim().toUpperCase()
  if (s === 'PASS' || s === 'APPROVE' || s === 'APPROVED') return 'PASS'
  if (s === 'HOLD' || s === 'PENDING') return 'HOLD'
  if (s === 'REJECT' || s === 'REJECTED' || s === 'EXCLUDE' || s === 'EXCLUDED') return 'REJECT'
  return null
}

// 仅按场次绑定的审核项才能作为人工裁决；整篇 legacy checks（brand/official 等）不在此覆盖。
function manualDecisions(checks) {
  const scenes = new Map(), docs = new Map()
  for (const entry of checks?.items ?? []) {
    const status = manualStatus(entry)
    if (!status || typeof entry.url !== 'string') continue
    const rec = { status, reason: cleanText(entry.reason) || null }
    if (entry.fragmentId) scenes.set(entry.url + '#' + entry.fragmentId, rec)
    else docs.set(entry.url, rec)
  }
  return { scenes, docs }
}

const PLACEHOLDER = /^(?:歌曲|音乐|影视|动漫|动画|游戏|潮玩|艺术|艺术家|设计师|知名|头部|热门|人气|某|多个|各大|旗下)?\s*IP\s*$|^某(?:品牌|公司|IP|作品)$|^多个品牌$|^各大品牌$/i

const HISTORICAL_SOLD = /(?:告罄|售罄|已结束|已落幕|已截止|已过期)/
const RELATIVE_NOW = /(?:今年|今日|今天|近日|目前|即将|全新|首发|上新|本(?:月|周|年)|年底|明年|\d{1,2}\s*月\s*\d{1,2}\s*日(?:起|将|正式)?)/

const SOCIAL_WELFARE = /公益|免费发放|免费领取|免费送|捐赠|义卖|志愿服务|关爱活动/
const AD_FILM = /广告片|广告大片|宣传广告片|宣传片|品牌片|TVC|微电影|红白色调大片|广告大片|拍摄.{0,6}大片|大片/
const CONTENT_ONLY = /图鉴|内容栏目|专栏|节目|纪录片|专访|白皮书|行业报告|内容企划|内容合辑|播客/
const SPONSOR = /官方指定用机|指定用机|指定产品|官方指定|冠名|赞助|全球合作伙伴|官方合作伙伴|战略合作伙伴|合作伙伴|合作品牌|共同参展|参展|展位|展台/
const VIRTUAL_CORE = /游戏内|游戏世界|联动\s*BOSS|BOSS|神话外观|联名外观|外观|皮肤|时装|服装|联动服装|道具|载具|坐骑|干员|武器|涂装|DLC|资料片|游戏码|兑换码|CDK|周年纪念版|主题玩法|游戏玩法|版本更新|游戏内容/i
const VIRTUAL_PRODUCT = /服装|服饰|时装|皮肤|外观|道具|饰品|挂件|头像|表情|动作|载具|坐骑|宠物|干员|武器|涂装|卡背|卡面|音效|DLC|资料片|扩展包|游戏码|兑换码|CDK|纪念版|周年版|数字版|豪华版|标准版|终极版|礼包|特权|点券|金币|钻石/i
const GOODS = /(?:周边|实体|实物|手办|模型|徽章|吧唧|立牌|挂件|贴纸|毛绒|玩偶|礼盒|礼盒装|套装|套餐|餐品|饮品|咖啡|茶饮|奶茶|烘焙|饼干|零食|水饺|食品|彩妆|唇釉|唇露|口红|眼影|腮红|气垫|遮瑕|睫毛膏|眉笔|护肤|香氛|身体乳|腕表|手表|手链|鞋款|运动鞋|服饰|家居服|大衣|风衣|外套|T恤|卫衣|帽|帆布包|包袋|手机壳|手机|显卡|主板|手柄|鼠标|键盘|耳机|音箱|眼镜|XR\s*眼镜|显示器|主机|硬件|设备)/
const OFFERING_VERB = /推出|发布|发售|开售|上市|上线|首发|限量|联名|联动|携手|合作|双方|共同|打造|包含|内含|附赠|附送|赠送|获得|选购|售卖|销售|开卖|全新|公开/
const SALE_SIGNAL = /售价|定价|价格|限量|开售|发售|上市|预售|首发|开卖|元|日元|美元|[¥￥$]\s*\d/i
const CO_BRANDED_SPACE = /(?:概念网吧|主题店|主题门店|联名店|联名门店|主题餐厅|主题空间|主题快闪|联名快闪|联名空间)/
const JOINT_NAME = /[｜|×xX&]|联名|联动|携手/
const EXPERIENCE_ONLY = /体验区|展区|展位|活动现场|现场体验|快闪|亮相|展览|展会|周年庆|艺术展|典藏展/
const EXHIBITION = /展览|典藏展|艺术展|博览会|沉浸式展|周年展/
const ALIAS = 'alias-variant'
const SALES_REPORT = /成绩单|销量|狂卖|热销|售出|卖爆|销售额|业绩|供不应求/
const PRICE_NUMBER = /(?:售价|定价|价格|首发价|预售价)[^。；]{0,8}?\d|\d[\d,.]*\s*(?:元|日元|美元|港币|新台币)|[¥￥$]\s*\d/
const PROMO_ROUNDUP = /双十一|双11|双十二|618|大促|年货节|速览|好物节|活动汇总|促销活动|限时抢购|买.{0,4}抽|抽京豆/
const UNBOXING = /开箱|测评|实测|上手|体验评测/

function partyActive(name, core) {
  const raw = cleanText(name)
  if (!raw) return false
  const variants = [...new Set([raw, raw.replace(/^《|》$/g, ''), raw.replace(/\s+/g, '')])].filter(s => s.length >= 2)
  const text = core.replace(/\s+/g, '')
  const before = '与|和|及|、|携手|联手|合作|联合|共同|同|×|\\||｜|&'
  const after = '推出|发布|宣布|官宣|开售|发售|上市|上线|携手|联手|合作|联合|共同|打造|成为|与|和|及|×|\\||｜|&'
  for (const s of variants) {
    const esc = s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    if (new RegExp('(?:' + before + ')[^。；]{0,24}' + esc).test(text)) return true
    if (new RegExp(esc + '[^。；]{0,10}(?:' + after + ')').test(text)) return true
  }
  return false
}

function offeringOf(scene, core) {
  const products = scene?.products ?? []
  const concrete = products.filter(p => !VIRTUAL_PRODUCT.test(p?.name ?? ''))
  const viaCore = (OFFERING_VERB.test(core) && GOODS.test(core) &&
      new RegExp('(?:' + OFFERING_VERB.source + ')[^。；]{0,26}' + GOODS.source).test(core)) ||
    (GOODS.test(core) && SALE_SIGNAL.test(core))
  return { products, concrete, offering: concrete.length > 0 || viaCore }
}

function partiesOf(scene) {
  return (scene?.participants ?? []).map(p => ({ name: cleanText(p?.name), role: p?.role ?? 'unknown' }))
}

function historicalOnly(core, pubDate) {
  const years = [...core.matchAll(/(?:19|20)\d{2}\s*年/g)].map(m => +m[0].slice(0, 4))
  const pubYear = Number((pubDate ?? '').slice(0, 4))
  if (!years.length || !Number.isFinite(pubYear) || Math.max(...years) >= pubYear) return null
  if (RELATIVE_NOW.test(core)) return null
  if (!HISTORICAL_SOLD.test(core)) return null
  return { status: 'REJECT', code: 'historical-only', reason: `仅回顾 ${Math.max(...years)} 年已售罄/结束的旧联名，本场无本年度新内容` }
}

// 主集合中已有的品牌/IP 名称：只有写法差异（大小写、空格、和/与/&）时按别名重复处理。
function aliasOf(name, role, lookup) {
  if (!name || !['brand', 'ip'].includes(role)) return null
  const key = aliasKey(name)
  if (key.length < 2) return null
  const hit = lookup.get(key)
  if (!hit || hit.has(name)) return null
  const existing = [...hit].sort()[0]
  return existing ?? null
}

function analyzeScene({ ref, item, scene, admissionItem, change, ctx }) {
  const facts = {
    key: reviewKey(ref), url: ref.url, version: ref.version ?? null, fragmentId: ref.fragmentId ?? 's1',
    title: cleanText(item?.title) || null,
    quote: null, refs: [], parties: [],
  }
  if (!scene) {
    return { ...facts, status: 'HOLD', code: 'missing-basis', reason: '缺少已核实的场次依据' }
  }
  if (!admissionItem && change?.kind !== 'append') {
    return { ...facts, status: 'HOLD', code: 'missing-basis', reason: '缺少已核实的准入依据' }
  }
  const base = admissionItem?.base ?? {}
  const core = cleanText(admissionItem?.report?.quote ?? citedLines(scene, item?.body ?? '').lines.join(''))
  if (!core) return { ...facts, status: 'HOLD', code: 'missing-basis', reason: '缺少可引用的原文核心句' }
  const title = facts.title ?? ''
  facts.quote = clip(core)
  facts.refs = Array.isArray(admissionItem.report?.refs) ? admissionItem.report.refs : []
  const parties = partiesOf(scene)
  const partyNames = parties.map(p => p.name).filter(Boolean)
  facts.parties = partyNames
  const { products, concrete, offering } = offeringOf(scene, core)
  const pubDate = item?.date ?? base.pub_date ?? ''

  const result = (status, code, reason) => ({ ...facts, status, code, reason })

  // 历史旧闻：正文核心句只指向更早年份且已售罄/结束
  const historical = historicalOnly(core, pubDate)
  if (historical) return { ...facts, ...historical }

  // 身份占位词（歌曲 IP / 某品牌 / 多个品牌 等）
  const placeholders = [base.brand, base.ip_name, ...partyNames].filter(n => typeof n === 'string' && PLACEHOLDER.test(n.trim()))
  if (placeholders.length) return result('HOLD', 'placeholder-party',
    `参与方为泛称占位「${placeholders[0].trim()}」，未指明具体作品或权利人，需补核主体后重建`)

  // 仅单方发布：非发布方仅作为产品/平台名出现
  const issuerName = cleanText(scene.issuer?.name)
  const inactive = parties.filter(p => p.name !== issuerName && !partyActive(p.name, core))
  const sponsorSignals = SPONSOR.test(core)
  if (!sponsorSignals && inactive.some(p => ['brand', 'organization'].includes(p.role))) {
    const names = [...new Set(inactive.filter(p => ['brand', 'organization'].includes(p.role)).map(p => p.name))]
    return result('REJECT', 'single-party',
      `仅 ${issuerName || '单方'} 发布，${names.join('、')} 仅作为产品/平台名称出现，未见双方联名表述`)
  }

  // 公益活动 / 免费发放且无联名商品或销售
  if (SOCIAL_WELFARE.test(core) && !offering && !SALE_SIGNAL.test(core))
    return result('REJECT', 'public-welfare', '公益宣传或免费发放活动，未见联名商品、周边或消费权益')

  // 广告宣传片 / 网红达人广告，无联名商品
  if (AD_FILM.test(core) && !offering && !concrete.length)
    return result('REJECT', 'advertising-only', '广告宣传片或达人广告，未推出联名商品或可核消费权益')

  // 纯内容合作（图鉴/节目/专栏等），无联名商品
  if (CONTENT_ONLY.test(core) && !offering)
    return result('REJECT', 'content-only', '纯内容合作（图鉴/节目/专栏等），未见联名商品或消费权益')

  // 赞助 / 指定用机 / 合作伙伴 / 仅参展
  if (SPONSOR.test(core) && !offering && !CO_BRANDED_SPACE.test(core))
    return result('REJECT', 'sponsorship-only', '冠名赞助、官方指定或仅合作参展，未推出联名商品或消费权益')

  // 纯游戏内虚拟内容（服装/皮肤/外观/BOSS/道具/玩法/版本），无实体商品与线下
  if (VIRTUAL_CORE.test(core) && !offering) {
    const label = /BOSS|外观|玩法|游戏世界/.test(core) ? '游戏内玩法、外观或道具' : '游戏内服装/虚拟内容'
    return result('REJECT', 'virtual-only', `仅${label}，未见实体商品、限定周边、联名门店或消费权益`)
  }

  // 没有任何联名商品/消费载体时的细分：联名空间、线下体验、其余待核
  if (!offering) {
    if (CO_BRANDED_SPACE.test(core) && JOINT_NAME.test(core))
      return result('PASS', 'co-branded-space', '双方共同开设/呈现的线下联名空间（主题门店/概念空间）')
    if (EXPERIENCE_ONLY.test(core))
      return result('HOLD', 'experience-only', '线下体验/展区活动，未见联名商品或消费权益，需核实是否属主题消费活动')
    return result('HOLD', 'no-offering', '未识别到明确联名商品、限定周边或消费权益，待核')
  }

  // 普通展览/周年庆为主体，附随合作设计商品
  if (EXHIBITION.test(core) && concrete.length && !/(?:联名|联动|合作)[^。；]{0,10}(?:系列|款|礼盒|周边)/.test(core))
    return result('HOLD', 'exhibition-ancillary', '以展览/周年庆为主体，附随少量合作设计商品，需核实是否属独立联名商品')

  // 名称与主库既有品牌/IP 仅大小写、空格或连接词差异：按别名重复处理，归一后可入库
  for (const p of parties) {
    const existing = aliasOf(p.name, p.role, ctx.names)
    if (existing) return result('HOLD', ALIAS,
      `参与方「${p.name}」与主库既有名称「${existing}」仅写法差异，疑似别名重复，归一主体后可入库`)
  }

  // 销售成绩/销量回顾报道
  if (SALES_REPORT.test(title + ' ' + core) && !PRICE_NUMBER.test(core) && !/(?:今日|今晚|正式)?(?:开售|发售|上市|预售|首发)/.test(core))
    return result('HOLD', 'sales-report', '销售成绩/销量回顾报道，非联名发布依据，需补独立发布来源或并入既有记录')

  // 促销/大促汇总稿
  if (PROMO_ROUNDUP.test(title + ' ' + core) && /(?:双十一|双11|双十二|618|大促|速览|福利|好物节|促销|汇总)/.test(title + ' ' + core))
    return result('HOLD', 'promo-roundup', '促销/大促汇总稿，联名商品信息夹在促销内容中，需补独立发布依据')

  // 开箱/测评稿
  if (UNBOXING.test(title))
    return result('HOLD', 'unboxing', '开箱/测评稿，非联名发布依据，需补官方发布或销售来源')

  return result('PASS', 'verified-offering', '已核实联名商品/周边/门店/消费权益，双方及原句依据完整')
}

// 聚合一个变更项的各场次结论：任一 REJECT → REJECT；任一 HOLD → HOLD；全部 PASS → PASS。
function aggregate(results) {
  const rejects = results.filter(r => r.status === 'REJECT')
  const holds = results.filter(r => r.status === 'HOLD')
  const pick = r => ({ status: r.status, code: r.code, reason: r.reason })
  if (rejects.length) return pick(rejects[0])
  if (holds.length) return pick(holds[0])
  return results.length ? pick(results[0]) : { status: 'HOLD', code: 'missing-basis', reason: '缺少场次依据' }
}

function manualFor(ref, manual) {
  const hit = manual.scenes.get(ref.url + '#' + (ref.fragmentId ?? 's1')) ?? manual.docs.get(ref.url)
  return hit ? { status: hit.status, code: 'manual-' + hit.status.toLowerCase(), reason: hit.reason || '人工逐项审核' } : null
}

function nameLookup(before) {
  const map = new Map()
  const add = name => {
    if (typeof name !== 'string' || !name.trim()) return
    const k = aliasKey(name)
    if (!k) return
    if (!map.has(k)) map.set(k, new Set())
    map.get(k).add(name.trim())
  }
  for (const row of before?.items ?? []) { add(row.brand); add(row.ip_name) }
  for (const e of before?.relations?.entities ?? []) add(e.canonical_name)
  return map
}

function sceneIndex(input) {
  const map = new Map()
  for (const item of input?.items ?? []) {
    const scenes = bodyScenes(item?.recognition)
    if (!scenes) continue
    for (const scene of scenes) {
      const ref = { url: item.url, version: item.recognition?.version ?? null, fragmentId: scene.fragmentId ?? 's1' }
      map.set(reviewKey(ref), { item, scene })
    }
  }
  return map
}

// 同批同场合并：准入按「重复或同组合待比」跳过的副来源没有独立准入项，随主来源并入同一变更。
const LEGACY_DEDUP = '重复或同组合待比'
const reviewRefKey = ref => ref.url + '#' + (ref.fragmentId ?? 's1')

function admissionIndex(admission) {
  const map = new Map()
  for (const a of admission?.items ?? []) {
    const url = a.sourceUrl ?? a.base?.url
    if (!url) continue
    map.set(url + '#' + (a.fragmentId ?? 's1'), a)
  }
  // 同场追加到既有记录时，场次在准入阶段按「重复或同组合待比」保存了 activityBase 与核心句。
  for (const a of admission?.skipped ?? []) {
    if (!a?.url || !a.activityBase) continue
    const key = a.url + '#' + (a.fragmentId ?? 's1')
    if (!map.has(key)) map.set(key, { base: a.activityBase, report: null, sourceUrl: a.url, fragmentId: a.fragmentId ?? 's1' })
  }
  return map
}

export function reviewItems(args) {
  const { before, checks, admission, input, changes } = args
  const manual = manualDecisions(checks)
  const scenes = sceneIndex(input)
  const admitted = admissionIndex(admission)
  const ctx = { names: nameLookup(before) }
  const items = []
  const seen = new Set()

  const describeRef = ref => {
    const found = scenes.get(reviewKey(ref))
    return found ?? null
  }
  // 准入按「重复或同组合待比」跳过、随后被合并进同场变更的副来源。
  const mergedDup=new Set((admission?.skipped ?? []).filter(a=>a?.url && a.reason===LEGACY_DEDUP)
    .map(a=>a.url + '#' + (a.fragmentId ?? 's1')))

  const basisFor = (ref, found, change) => {
    const hit = admitted.get(reviewRefKey(ref))
    if (hit) return hit
    // 同场追加（既有活动）或同批合并建档（create/split）的副来源随主来源生效，仍用本场自身识别结果与原句复核。
    const merged=change?.kind==='append' || (change?.kind==='create' || change?.kind==='split') && mergedDup.has(reviewRefKey(ref))
    if (merged && found && found.item?.recognition?.results) {
      const base = change.kind === 'append' ? (change.before ?? {}) : (change.filled ?? {})
      return { base: { brand: base.brand ?? null, ip_name: base.ip_name ?? null, pub_date: found.item.date ?? base.pub_date ?? null },
        report: null, sourceUrl: ref.url, fragmentId: ref.fragmentId }
    }
    return undefined
  }

  for (const change of changes ?? []) {
    if (!ACTIONABLE.includes(change?.kind)) continue
    const sources = (change.sources ?? []).map(s => ({ url: s.url, version: s.version ?? null, fragmentId: s.fragmentId ?? 's1' }))
    const facts = sources.map(ref => {
      const found = describeRef(ref)
      const manualHit = manualFor(ref, manual)
      const basis = basisFor(ref, found, change)
      if (manualHit) return { ...(found ? analyzeScene({ ref, item: found.item, scene: found.scene, admissionItem: basis, change, ctx }) : { key: reviewKey(ref), url: ref.url, version: ref.version, fragmentId: ref.fragmentId, title: null, quote: null, refs: [], parties: [] }), ...manualHit, origin: 'manual' }
      if (!found) return { key: reviewKey(ref), url: ref.url, version: ref.version, fragmentId: ref.fragmentId, title: null, quote: null, refs: [], parties: [], status: 'HOLD', code: 'missing-basis', reason: '缺少对应场次的原文识别结果', origin: 'auto' }
      return { ...analyzeScene({ ref, item: found.item, scene: found.scene, admissionItem: basis, change, ctx }), origin: 'auto' }
    })
    const summary = aggregate(facts)
    const origin = facts.some(f => f.origin === 'manual') && facts.every(f => f.origin === 'manual' || f.status === 'PASS') ? 'manual' : 'auto'
    const first = facts[0] ?? {}
    items.push({
      key: change.key,
      scope: 'change',
      changeKind: change.kind,
      status: summary.status,
      code: summary.code,
      reason: summary.reason,
      origin: facts.some(f => f.origin === 'manual') ? 'manual' : origin,
      url: first.url ?? change.filled?.url ?? null,
      version: first.version ?? null,
      fragmentId: first.fragmentId ?? null,
      target: change.target ?? null,
      activityKey: change.activityKey ?? null,
      title: change.filled?.title ?? first.title ?? null,
      brand: change.filled?.brand ?? null,
      ip_name: change.filled?.ip_name ?? null,
      parties: facts.flatMap(f => f.parties ?? []).filter((v, i, a) => a.indexOf(v) === i),
      products: (change.products ?? []).map(p => p.name).filter(Boolean),
      split: change.kind === 'split',
      sources: facts.map(f => ({
        url: f.url, version: f.version, fragmentId: f.fragmentId, status: f.status, code: f.code,
        reason: f.reason, quote: f.quote ?? null, refs: f.refs ?? [],
      })),
      quote: first.quote ?? null,
      followUp: summary.status === 'PASS' ? '进入正式冻结计划' :
        summary.status === 'HOLD' ? '隔离保留，补齐依据或归一主体后另批重审' : '排除，不进入计划',
    })
    for (const s of sources) seen.add(s.url + '#' + s.fragmentId)
  }

  // 准入已通过但未形成可执行变更（匹配待比/同场/版本复核）：列入清单并隔离，不进入计划。
  for (const a of admission?.items ?? []) {
    const url = a.sourceUrl ?? a.base?.url
    if (!url) continue
    const ref = { url, version: null, fragmentId: a.fragmentId ?? 's1' }
    const found = [...scenes.values()].find(v => v.item.url === url && (v.scene.fragmentId ?? 's1') === ref.fragmentId)
    if (!found || seen.has(url + '#' + ref.fragmentId)) continue
    ref.version = found.item.recognition?.version ?? null
    const manualHit = manualFor(ref, manual)
    const base = found.item.recognition?.version ? { ...analyzeScene({ ref, item: found.item, scene: found.scene, admissionItem: a, change: null, ctx }) } : null
    items.push({
      key: 'candidate|' + reviewKey(ref),
      scope: 'candidate',
      changeKind: null,
      status: manualHit?.status ?? 'HOLD',
      code: manualHit?.code ?? 'match-unresolved',
      reason: manualHit?.reason ?? '准入通过，但未形成可执行变更（同场/重复或匹配待核），隔离保留',
      origin: manualHit ? 'manual' : 'auto',
      url,
      version: ref.version,
      fragmentId: ref.fragmentId,
      target: a.base?.id ?? null,
      activityKey: null,
      title: a.base?.title ?? found.item.title ?? null,
      brand: a.base?.brand ?? null,
      ip_name: a.base?.ip_name ?? null,
      parties: (a.base ? [a.base.brand, a.base.ip_name].filter(Boolean) : []),
      products: (found.scene.products ?? []).map(p => p.name).filter(Boolean),
      split: false,
      sources: [{ url, version: ref.version, fragmentId: ref.fragmentId, status: manualHit?.status ?? 'HOLD', code: manualHit?.code ?? 'match-unresolved', reason: manualHit?.reason ?? '未形成可执行变更', quote: base?.quote ?? null, refs: base?.refs ?? [] }],
      quote: base?.quote ?? null,
      followUp: '隔离保留，补齐同场依据后另批重审',
    })
  }
  return items
}

function summarize(items) {
  const count = s => items.filter(i => i.status === s).length
  return {
    total: items.length,
    pass: count('PASS'),
    hold: count('HOLD'),
    reject: count('REJECT'),
    manual: items.filter(i => i.origin === 'manual').length,
  }
}

const omitDigest = value => {
  const { digest, ...data } = value
  return data
}

export function checkReviewPlan(plan) {
  if (!plan || plan.kind !== REVIEW_KIND || plan.schemaVersion !== REVIEW_VERSION ||
      typeof plan.digest !== 'string' || hash(omitDigest(plan)) !== plan.digest)
    throw Error('逐项审核清单摘要不符')
}

export function buildReviewPlan(args) {
  const now = args.now ?? Date.now()
  const items = reviewItems(args)
  const bindings = reviewBindings(args)
  const plain = {
    schemaVersion: REVIEW_VERSION,
    kind: REVIEW_KIND,
    batch: args.batch,
    createdAt: new Date(now).toISOString(),
    bindings,
    summary: summarize(items),
    items,
  }
  return { ...plain, digest: hash(plain) }
}

export function assertReviewPlan(plan, args) {
  checkReviewPlan(plan)
  if (plan.batch !== args.batch) throw Error('逐项审核清单批次不符')
  const bindings = reviewBindings(args)
  if (JSON.stringify(plan.bindings) !== JSON.stringify(bindings)) throw Error('逐项审核清单与冻结材料不符')
  const rebuilt = reviewItems(args)
  if (JSON.stringify(rebuilt) !== JSON.stringify(plan.items) || JSON.stringify(summarize(rebuilt)) !== JSON.stringify(plan.summary))
    throw Error('逐项审核清单与独立复算不符')
  return plan
}

export function reviewSummary(plan) {
  checkReviewPlan(plan)
  return plan.summary
}
