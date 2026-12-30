// 逐项业务审核（PASS / HOLD / REJECT）。只读取本批已核实材料，访问模型与数据库均不在此处。
// 审核绑定到 批次 + 原文版本 + 场次；正式冻结计划仅接纳 PASS 项，HOLD/REJECT 单独隔离。
import { citedLines, bodyScenes } from './recognition-protocol.mjs'
import { hash, urlKey } from './store.mjs'
import { entityKey, entityNameIndex, mentionsName } from './entities.mjs'
import { releaseContent } from './admission.mjs'

export const REVIEW_KIND = 'item-review-plan'
export const REVIEW_VERSION = 1
export const REVIEW_STATUSES = Object.freeze(['PASS', 'HOLD', 'REJECT'])
export const ACTIONABLE = Object.freeze(['create', 'split', 'append'])

const sameName = (a, b) => !!entityKey(a) && entityKey(a) === entityKey(b)
const namePattern = name => {
  const s = cleanText(name).replace(/^《|》$/g, '').normalize('NFKC')
  if (!s) return null
  return [...s].map(ch => /[和与及&]/.test(ch) ? '[和与及&]'
    : /[\s\p{P}\p{S}]/u.test(ch) ? '[\\s\\p{P}\\p{S}]*'
    : ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('')
}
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
const VIRTUAL_PRODUCT = /服装|服饰|时装|皮肤|外观|道具|饰品|挂件|头像|表情|动作|载具|坐骑|宠物|干员|武器|涂装|卡背|卡面|音效|DLC|资料片|扩展包|游戏码|兑换码|CDK|纪念版|周年版|数字版|豪华版|标准版|终极版|礼包|特权|点券|金币|钻石/i
const GOODS = /(?:周边|实体|实物|手办|模型|徽章|吧唧|立牌|挂件|贴纸|毛绒|玩偶|礼盒|礼盒装|套装|套餐|餐品|饮品|咖啡|茶饮|奶茶|烘焙|饼干|零食|水饺|食品|彩妆|唇釉|唇露|口红|眼影|腮红|气垫|遮瑕|睫毛膏|眉笔|护肤|香氛|身体乳|腕表|手表|手链|鞋款|运动鞋|服饰|家居服|大衣|风衣|外套|T恤|卫衣|帽|帆布包|包袋|手机壳|手机|显卡|主板|手柄|鼠标|键盘|耳机|音箱|眼镜|XR\s*眼镜|显示器|主机|硬件|设备)/
const OFFERING_VERB = /推出|发布|发售|开售|上市|上线|首发|限量|联名|联动|携手|合作|双方|共同|打造|包含|内含|附赠|附送|赠送|获得|选购|售卖|销售|开卖|全新|公开/
const SALE_SIGNAL = /售价|定价|价格|限量|开售|发售|上市|预售|首发|开卖|元|日元|美元|[¥￥$]\s*\d/i
const CO_BRANDED_SPACE = /(?:概念网吧|主题店|主题门店|联名店|联名门店|主题餐厅|主题空间|联名空间)/
const JOINT_NAME = /[｜|×xX&]|联名|联动|携手/
const EXPERIENCE_ONLY = /体验区|展区|展位|活动现场|现场体验|快闪|亮相|展览|展会|周年庆|艺术展|典藏展/
const EXHIBITION = /展览|典藏展|艺术展|博览会|沉浸式展|周年展/
const ALIAS = 'alias-variant'
const SALES_REPORT = /成绩单|销量|狂卖|热销|售出|卖爆|销售额|业绩|供不应求/
const PRICE_NUMBER = /(?:售价|定价|价格|首发价|预售价)[^。；]{0,8}?\d|\d[\d,.]*\s*(?:元|日元|美元|港币|新台币)|[¥￥$]\s*\d/
const PROMO_ROUNDUP = /双十一|双11|双十二|618|大促|年货节|速览|好物节|活动汇总|促销活动|限时抢购|买.{0,4}抽|抽京豆/
const UNBOXING = /开箱|测评|实测|上手|体验评测/
// 以搞笑演示、玩梗或媒体评论为主体的稿子：顺带展示联动服装/DLC 不能替代正式发布依据。
const GAME_COMMENTARY = /出戏|玩梗|调侃|吐槽|搞笑|笑死|整活|恶搞|离谱|演结局|神似|撞脸|像极了|玩家看着|网友调侃|视频欣赏/
const VIDEO_DEMO = /视频欣赏|发布了一段[^。；]{0,12}视频|一段[^。；]{0,12}视频|演示视频|片段展示|造型|发型/

function partyActive(name, core) {
  const raw = cleanText(name)
  if (!raw) return false
  const variants = [...new Set([raw, raw.replace(/^《|》$/g, '')])].filter(s => s.length >= 2)
  const text = core.normalize('NFKC').replace(/\s+/g, '')
  const before = '与|和|及|、|携手|联手|合作|联动|联名|联合|共同|同|×|\\||｜|&'
  const after = '推出|发布|宣布|官宣|开售|发售|上市|上线|携手|联手|合作|联动|联名|联合|共同|打造|成为|与|和|及|×|\\||｜|&'
  for (const s of variants) {
    const pattern = namePattern(s)
    if (!pattern) continue
    if (new RegExp('(?:' + before + ')[^。；]{0,24}' + pattern, 'iu').test(text)) return true
    if (new RegExp(pattern + '[^。；]{0,10}(?:' + after + ')', 'iu').test(text)) return true
  }
  return false
}

function offeringOf(scene, core) {
  const products = scene?.products ?? []
  const concrete = products.filter(p => !VIRTUAL_PRODUCT.test(p?.name ?? ''))
  const viaCore = (OFFERING_VERB.test(core) && GOODS.test(core) &&
      new RegExp('(?:' + OFFERING_VERB.source + ')[^。；]{0,26}' + GOODS.source).test(core)) ||
    (GOODS.test(core) && SALE_SIGNAL.test(core))
  return { concrete, offering: concrete.length > 0 || viaCore }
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

// 写法差异按实体身份键归一后继续判断场次；未审别名、同名多实体或实体冲突仍保留 HOLD。
function aliasOf(name, role, lookup) {
  if (!name || !['brand', 'ip'].includes(role)) return null
  const key = entityKey(name)
  if (key.length < 2) return null
  const hit = lookup.get(key)
  if (!hit) return null
  const trimmed = cleanText(name)
  if (hit.names.has(trimmed)) return null
  const existing = [...hit.names].sort()[0] ?? null
  if (hit.pending.size) return { status: 'pending', existing: existing ?? [...hit.pending].sort()[0] }
  const sameRole = [...hit.entities.values()].filter(e => !e.kind || e.kind === role ||
    role === 'ip' && e.kind === 'character' || role === 'character' && e.kind === 'ip')
  const canonicals = new Set(sameRole.map(e => e.canonical_name))
  const identities = new Set(sameRole.map(e => e.entity_id))
  if (canonicals.size > 1 || identities.size > 1) return { status: 'ambiguous', existing }
  return { status: 'alias', existing }
}

function analyzeScene({ ref, item, scene, admissionItem, ctx }) {
  const facts = {
    key: reviewKey(ref), url: ref.url, version: ref.version ?? null, fragmentId: ref.fragmentId ?? 's1',
    title: cleanText(item?.title) || null,
    quote: null, refs: [], parties: [],
  }
  if (!scene) {
    return { ...facts, status: 'HOLD', code: 'missing-basis', reason: '缺少已核实的场次依据' }
  }
  if (!admissionItem) {
    return { ...facts, status: 'HOLD', code: 'missing-basis', reason: '缺少已核实的准入依据' }
  }
  const base = admissionItem?.base ?? {}
  const report = admissionItem?.report
  const cited = report?.quote ? report : citedLines(scene, item?.body ?? '')
  const core = cleanText(cited.quote ?? cited.lines.join(''))
  if (!core) return { ...facts, status: 'HOLD', code: 'missing-basis', reason: '缺少可引用的原文核心句' }
  // 多场共用原题，开箱、销量或促销字样只能由本场原句认定。
  const title = item.recognition.sections || bodyScenes(item.recognition).length > 1 ? core : facts.title ?? ''
  facts.quote = clip(core)
  facts.refs = cited.refs ?? []
  const parties = partiesOf(scene)
  const partyNames = parties.map(p => p.name).filter(Boolean)
  facts.parties = partyNames
  const { concrete, offering } = offeringOf(scene, core)
  const { issue, game, experience, exclusive, licensed, joint, published } = releaseContent(scene, core)
  const hasContent = offering || game || experience || exclusive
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
  const inactive = parties.filter(p => !sameName(p.name, issuerName) && !partyActive(p.name, core) &&
    !(report?.peer && partyActive(p.name, report.peer.quote)))
  const sponsorSignals = SPONSOR.test(core)
  if (!sponsorSignals && inactive.some(p => ['brand', 'organization'].includes(p.role))) {
    const names = [...new Set(inactive.filter(p => ['brand', 'organization'].includes(p.role)).map(p => p.name))]
    return result('REJECT', 'single-party',
      `仅 ${issuerName || '单方'} 发布，${names.join('、')} 仅作为产品/平台名称出现，未见双方联名表述`)
  }

  // 公益活动 / 免费发放且无联名商品或销售
  if (SOCIAL_WELFARE.test(core) && !hasContent && !SALE_SIGNAL.test(core))
    return result('REJECT', 'public-welfare', '公益宣传或免费发放活动，未见联名商品、周边或消费权益')

  // 广告宣传片 / 网红达人广告，无联名商品
  if (AD_FILM.test(core) && !hasContent)
    return result('REJECT', 'advertising-only', '广告宣传片或达人广告，未推出联名商品或可核消费权益')

  // 纯内容合作（图鉴/节目/专栏等），无联名商品
  if (CONTENT_ONLY.test(core) && !hasContent)
    return result('REJECT', 'content-only', '纯内容合作（图鉴/节目/专栏等），未见联名商品或消费权益')

  // 赞助 / 指定用机 / 合作伙伴 / 仅参展
  if (sponsorSignals && !hasContent && !CO_BRANDED_SPACE.test(core))
    return result('REJECT', 'sponsorship-only', '冠名赞助、官方指定或仅合作参展，未推出联名商品或消费权益')

  if (issue) return result('REJECT', 'unconfirmed-content', issue)
  if (!hasContent && EXPERIENCE_ONLY.test(core))
    return result('HOLD', 'experience-only', '未核实线下活动的具体主题和可参与内容')

  // 普通展览/周年庆为主体，附随合作设计商品
  if (!experience && EXHIBITION.test(core) && concrete.length && !/(?:联名|联动|合作)[^。；]{0,10}(?:系列|款|礼盒|周边)/.test(core))
    return result('HOLD', 'exhibition-ancillary', '以展览/周年庆为主体，附随少量合作设计商品，需核实是否属独立联名商品')

  // 名称与主库既有品牌/IP 仅写法差异：归一后继续判断同场/分场；未审别名或同名多实体仍隔离。
  for (const p of parties) {
    const existing = aliasOf(p.name, p.role, ctx.names)
    if (existing && existing.status !== 'alias') return result('HOLD', ALIAS,
      existing.status === 'pending'
        ? `参与方「${p.name}」的别名尚未核准，保留待核`
        : `参与方「${p.name}」与主库既有名称「${existing.existing}」对应多个实体，保留待核`)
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

  // 普通自有新品、换色补货、普通营销或促销不能仅凭发布动作或「联名款」字样建档。
  const ordinaryNew = /(?:自有|常规|普通)(?:新品|新款|新产品|产品|系列)/
  const explicitCollab = /联名|联动|聯名|聯動|联名款|联名系列|联名礼盒|联名周边/
  const pastCollab = /(?:曾|曾经|此前曾|早前曾|去年曾|之前曾)(?:经)?(?:与|和|跟)[^。；]{1,24}(?:联名|联动|合作)/
  const currentCollabProduct = /(?:联名|联动)(?:款|系列|新品|礼盒|周边|产品|套餐)|(?:推出|发布|官宣|公布)联名/
  if (ordinaryNew.test(core) &&
      (!explicitCollab.test(core) || pastCollab.test(core) && !currentCollabProduct.test(core)))
    return result('REJECT', 'ordinary-new-product', '普通自有新品或常规新品，未见本场明确联名内容')
  const recolor = /(?:新配色|新色|换色|改色|补货|返场|重新上架|再次上架|恢复供应)/
  const fresh = /(?:新品|新款|新系列|新周边|新礼盒|新套餐|首发|首次推出|全新)|(?:推出|发布|发售|开售|上市|上线|带来)[^。；]{0,12}(?:联名)?(?:礼盒|周边|新品|系列|套餐|产品|商品|套装|款)/
  if (recolor.test(core) && !fresh.test(core) && !game && !experience && !licensed)
    return result('REJECT', 'recolor-restock', '普通换色、补货或返场，未见新的联名内容')
  const marketing = /(?:营销活动|促销活动|优惠活动|会员日|会员活动|满减|满赠|买一送一|第二杯半价|积分翻倍|双十一|双11|双十二|618|年货节|抽奖|折扣活动)/
  if (marketing.test(core) && !hasContent && !licensed)
    return result('REJECT', 'marketing-only', '普通营销或促销活动，未见联名商品、体验或专属权益')

  if (licensed) return result('PASS', 'licensed-release', '已核实授权主体和发布内容')
  if (experience) return result('PASS', 'themed-experience', '已核实主题及可参与的现场体验')
  if (game && published) {
    // 标题或正文以搞笑演示、玩梗、视频片段/造型展示为主，联动内容只是顺带提及或调侃素材。
    if (GAME_COMMENTARY.test(title) || GAME_COMMENTARY.test(core) && VIDEO_DEMO.test(`${title} ${core} ${item?.body ?? ''}`))
      return result('HOLD', 'game-commentary', '搞笑演示或媒体评论稿，联动内容仅作视频/造型展示或顺带提及，待补正式发布依据')
    // 游戏联动须落到具体作品或角色；只有发行公司/品牌名无法核对合作作品，不能据此签发。
    if (!parties.some(p => ['ip', 'character'].includes(p.role)))
      return result('HOLD', 'game-subject-missing', '游戏联动缺少作品或角色主体，仅列出品方或合作品牌，待核对具体合作作品与内容')
    return result('PASS', 'game-collab', '已公布游戏联动内容')
  }
  if (!offering && CO_BRANDED_SPACE.test(core) && JOINT_NAME.test(core))
    return result('PASS', 'co-branded-space', '双方共同开设/呈现的线下联名空间（主题门店/概念空间）')
  if ((offering && joint) || exclusive) return result('PASS', 'verified-offering', '已核实联名商品、周边或专属权益')
  if (report?.peer) return result('PASS', 'corroborated-release', '独立同场报道共同核实合作和发布事实')
  if (joint && published && partyNames.every(name => mentionsName(core, name)))
    return result('PASS', 'confirmed-announcement', '已公布合作，先建立基础记录')
  return result('HOLD', 'no-offering', '缺少本场合作内容或正式发布依据')
}

// 正式变更已在匹配前隔离问题稿。若输入仍混有未通过的来源，不给这份变更签发 PASS。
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
  return entityNameIndex(before)
}

// 每一份核准材料只审核自己的原句、主体和版本。旧指纹命中的副稿也有独立的核验结果。
export function reviewSources({ input, admission, before, checks }) {
  const manual = manualDecisions(checks)
  const ctx = { names: nameLookup(before) }
  const admitted = new Map()
  for (const a of [...(admission?.items ?? []), ...(admission?.skipped ?? [])]) {
    const base = a.base ?? a.activityBase
    if (!base) continue
    const ref = { url: a.sourceUrl ?? a.url ?? base.url, fragmentId: a.fragmentId, version: a.version ?? a.report?.version }
    admitted.set(reviewKey(ref), { base, report: a.report })
  }
  const facts = new Map()
  for (const item of input?.items ?? []) {
    for (const scene of bodyScenes(item.recognition) ?? []) {
      const ref = { url: item.url, version: item.recognition.version, fragmentId: scene.fragmentId ?? 's1' }
      const key = reviewKey(ref)
      const admissionItem = admitted.get(key) ?? admitted.get(reviewKey({ ...ref, version: null }))
      if (!admissionItem) continue
      const auto = analyzeScene({ ref, item, scene, admissionItem, ctx })
      const decision = manualFor(ref, manual)
      facts.set(key, { ...auto, ...decision, origin: decision ? 'manual' : 'auto',
        base: admissionItem.base, peer: admissionItem.report?.peer, products: scene.products ?? [] })
    }
  }
  // 互证只依赖准入已核对的同场版本。开箱等来源被隔离后，不让另一半变成单篇官宣。
  for (const f of facts.values()) {
    if (f.status === 'PASS' && f.peer && facts.get(reviewKey(f.peer))?.status !== 'PASS')
      Object.assign(f, { status: 'HOLD', code: 'missing-peer', reason: '本场互证来源未通过审核' })
  }
  return facts
}

const describeSource = f => ({
  url: f.url, version: f.version, fragmentId: f.fragmentId, status: f.status, code: f.code,
  reason: f.reason, quote: f.quote ?? null, refs: f.refs ?? [],
})

export function reviewItems(args) {
  const reviewed = reviewSources(args)
  const items = []
  const seen = new Set()
  for (const change of args.changes ?? []) {
    if (!ACTIONABLE.includes(change?.kind)) continue
    const facts = (change.sources ?? []).map(ref => reviewed.get(reviewKey(ref)) ?? {
      ...ref, status: 'HOLD', code: 'missing-basis', reason: '缺少对应场次的核准依据', origin: 'auto',
    })
    const first = facts[0] ?? {}
    const summary = aggregate(facts)
    items.push({
      key: change.key,
      scope: 'change',
      changeKind: change.kind,
      status: summary.status,
      code: summary.code,
      reason: summary.reason,
      origin: facts.some(f => f.origin === 'manual') ? 'manual' : 'auto',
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
      sources: facts.map(describeSource),
      quote: first.quote ?? null,
      followUp: summary.status === 'PASS' ? '进入正式冻结计划' :
        summary.status === 'HOLD' ? '隔离保留，补齐依据或归一主体后另批重审' : '排除，不进入计划',
    })
    for (const f of facts) seen.add(reviewKey(f))
  }

  // 被隔离的主稿或副稿仍逐条可查，不借用同场其他来源的结论或字段。
  const matches = new Map((args.matches ?? []).map(m => [reviewKey(m.doc), m]))
  for (const [key, f] of reviewed) {
    if (seen.has(key)) continue
    const match = matches.get(key)
    const verdict = f.status !== 'PASS' ? f : { ...f, status: 'HOLD', code: 'match-unresolved',
      reason: match?.needsReview?.join('、') || '准入通过，但未形成可执行变更（同场/重复或匹配待核），隔离保留' }
    items.push({
      key: 'candidate|' + key, scope: 'candidate', changeKind: null,
      status: verdict.status, code: verdict.code, reason: verdict.reason, origin: f.origin,
      url: f.url, version: f.version, fragmentId: f.fragmentId, target: match?.target ?? null, activityKey: null,
      title: f.base.title ?? f.title, brand: f.base.brand ?? null, ip_name: f.base.ip_name ?? null,
      parties: f.parties, products: f.products.map(p => p.name).filter(Boolean), split: false,
      sources: [describeSource(verdict)], quote: f.quote,
      followUp: verdict.status === 'REJECT' ? '排除，不进入计划' : '隔离保留，补齐同场依据后另批重审',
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
