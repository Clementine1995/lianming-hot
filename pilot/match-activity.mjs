// B6 · 统一活动匹配模块。判同场、分场与字段补充，输出可审核的 matches + changes。
// 纯函数模块：不读磁盘、不访问网络、不碰云库、不付费、不执行 SQL。所有函数可离线重放。
//
// 职责边界（PRD v1.4 B6 / §4.4）：
//   来源及内容版本比对 → 实体与别名解析 → 历史候选检索 → 同场/分场判定 → 字段级合并 →
//   输出可审核变更计划。旧 pairKey / fingerprint / collisions 只用于召回候选，
//   不再作为唯一判定标准——不能因同月同组合直接拦截真正的新活动。
//
// 匹配结论（§4.4）：
//   unchanged     已确认交付且版本、目标、证据未变
//   recheck       待补证、上次未交付、出现新证据或目标变化
//   review_change 原文改稿、官方更正、撤回、延期等涉及已有事实的变化
//   same          有充分依据证明同一场活动，追加来源/商品/补字段
//   distinct      有明确证据证明独立活动、独立波次或不同企划
//   ambiguous     可能相同但证据不足，保留待比候选，不自动合并或新增
//   new           合作/参与方/市场已核实，无匹配，建立新活动计划
import { normalizeName, entityKey, mentionsName, canonicalEntityName, canonicalNameAny, resolveEntity, legacyParties } from './entities.mjs'
import { associatedUrls, urlKey, hash } from './store.mjs'
import { denied, denialOfCancellation, localCancellation, withdrawsCollaboration, verifiedBody, sceneText, sentences } from './recognition-protocol.mjs'
import { reviewKey, reviewSources } from './item-review.mjs'

const norm = s => normalizeName(s ?? '')

// ──────────────────────────────────────────────────────────────────────
// 0. 主体写法族与场次证据（仅用于比较，不建立或改写永久别名）
// ──────────────────────────────────────────────────────────────────────

// 常见写法差异：词典规范名、大小写/标点、海外品牌中文前缀/英文词、
// 作品副标题（冒号/括号后）及续作数字后缀。只识别同一主体的候选，是否同场仍由场次判定。
export function partyAffinity(name) {
  if (typeof name !== 'string' || !name.trim()) return []
  const raw = name.normalize('NFKC').toLowerCase().trim()
  const out = new Set()
  const add = s => {
    if (typeof s !== 'string') return
    const key = entityKey(s)
    if (key.length >= 2) out.add(key)
  }
  const addCanon = s => {
    add(s)
    const canonical = canonicalNameAny(s)
    if (canonical) add(canonical)
  }
  const variants = new Set([raw])
  for (const part of raw.split(/[：:—–\-（(【\[]|(?:\s+)|(?<=[\u3400-\u9fff])[|｜/]/)) {
    const t = part.trim(); if (t) variants.add(t)
  }
  for (const v of [...variants]) {
    addCanon(v)
    const noVersion = v.replace(/\s*\d+(?:\.\d+)?\s*$/u, '').trim()
    if (noVersion && noVersion !== v) addCanon(noVersion)
    for (const seg of v.match(/[\u3400-\u9fff]+/g) ?? []) addCanon(seg)
    for (const tok of v.match(/[a-z][a-z0-9]{2,}/g) ?? []) addCanon(tok)
  }
  return [...out]
}

export function compatibleParty(a, b) {
  if (a?.entity_id && b?.entity_id && a.entity_id === b.entity_id) return true
  const ak = a?.affinities ?? partyAffinity(a?.name ?? a?.original_name ?? '')
  const bk = b?.affinities ?? partyAffinity(b?.name ?? b?.original_name ?? '')
  if (!ak.length || !bk.length) return false
  const set = new Set(bk)
  return ak.some(k => set.has(k))
}

// 最大匹配，避免同一主体重复计数；顺序无关。
function compareParties(left, right) {
  const a = left ?? [], b = right ?? []
  const match = new Map()
  const augment = (i, seen) => {
    for (let j = 0; j < b.length; j++) {
      if (seen.has(j) || !compatibleParty(a[i], b[j])) continue
      seen.add(j)
      if (!match.has(j) || augment(match.get(j), seen)) { match.set(j, i); return true }
    }
    return false
  }
  let shared = 0
  for (let i = 0; i < a.length; i++) if (augment(i, new Set())) shared++
  return {
    shared, leftCount: a.length, rightCount: b.length,
    allLeft: shared === a.length && a.length > 0,
    allRight: shared === b.length && b.length > 0,
  }
}

export const isPartySubset = c => c.shared > 0 && c.shared === c.leftCount && c.leftCount < c.rightCount
export const isPartySuperset = c => c.shared > 0 && c.shared === c.rightCount && c.rightCount < c.leftCount
export const isPartyEqual = c => c.leftCount > 0 && c.leftCount === c.rightCount && c.shared === c.leftCount

// 参与方集合（稳定实体 ID 优先，缺失时回退规范化名称）。
export function partyKeys(parties) {
  const e = [...new Set((parties ?? []).map(p => p?.entity_id).filter(Boolean))].sort().join('|')
  const n = [...new Set((parties ?? []).map(p => entityKey(p?.name ?? p?.original_name ?? '')).filter(Boolean))]
    .sort().join('|')
  return { e, n }
}
const listOf = key => key ? key.split('|') : []
const sameSet = (a, b) => a.e && b.e ? a.e === b.e : !!a.n && !!b.n && a.n === b.n

const GENERIC_CJK = new Set([
  '联名', '联动', '系列', '全新', '发布', '推出', '合作', '品牌', '产品', '商品', '活动', '限量', '首发',
  '上新', '周边', '发售', '开售', '正式', '官方', '宣布', '带来', '打造', '限定', '主题', '设计', '版本',
  '周年', '纪念', '本次', '此次', '双方', '共同', '以及', '亮相', '开启', '上线', '预售', '预告', '联名款',
  '联名系列', '全新联名', '联名新品', '联名发布', '联名企划', '品牌方', '合作方', '消费者', '用户', '玩家',
  '今日', '近日', '目前', '目前', '时间', '日期', '价格', '售价', '门店', '市场', '中国', '国内', '海外',
  '全球', '上海', '北京', '城市', '经典', '潮流', '时尚', '特别', '独家', '全新', '新款', '新品', '礼盒',
  '套餐', '优惠', '购买', '获得', '领取', '赠送', '同步', '更新', '内容', '角色', '服装', '服饰', '鞋款',
  '设计', '灵感', '元素', '形象', '包装', '系列款', '系列产品', '人气', '热度', '消息', '报道', '粉丝',
  '联名款', '合作款', '定制', '专属', '限量版', '纪念版', '官方微博', '视频', '图片', '网友', '评论',
  '标题', '报道', '文章', '本文', '编辑', '来源', '制作', '消息', '内容', '相关', '更多', '全文', '转载',
  '授权', '禁止', '允许', '欢迎', '关注', '分享', '看法', '评论', '觉得', '玩家', '目前', '已经', '可以',
  '全新联名系列', '联名服装', '联名鞋款', '联名产品', '联名周边', '联名礼盒', '联名套餐', '联名系列发布',
  '联名系列新品', '联名新品发布', '主题系列', '限定系列', '联名限定',
  '这个', '这款', '这次', '这些', '一款', '一些', '不同', '同时', '此外', '另外', '其中', '以及', '通过',
])
for (const word of [...GENERIC_CJK]) {
  for (let n = 2; n < word.length; n++) for (let i = 0; i + n <= word.length; i++) GENERIC_CJK.add(word.slice(i, i + n))
}

// 商品品类同义归类：用于比较「服装/服饰」「鞋款/球鞋」等同一产出，不把不同品类强行合并。
const CATEGORY_PATTERNS = [
  [/服饰|服装|衣着|衣装|战衣|上衣|外套|风衣|大衣|卫衣|t恤|衬衫|鞋款|球鞋|运动鞋|帆布鞋|皮鞋|帽子|箱包|背包/i, '服饰鞋履'],
  [/手柄|游戏机|主机|键盘|鼠标|耳机|显示器|显卡|主板|硬件|平板|手机|相机|鼠标垫|路由器/i, '数码硬件'],
  [/汉堡|炸鸡|薯条|鸡翅|奶昔|可乐|饮品|饮料|奶茶|咖啡|茶饮|蛋糕|甜品|饼干|零食|食品|水饺|汤圆|火锅|披萨|冰淇淋|烘焙/i, '餐饮食品'],
  [/手办|模型|徽章|吧唧|立牌|挂件|毛绒|玩偶|潮玩|盲盒|玩具|冰箱贴|贴纸|小卡/i, '周边潮玩'],
  [/皮肤|外观|dlc|资料片|扩展包|限定角色|联动角色|游戏道具|道具|玩法|联动赛季|礼包/i, '游戏内容'],
]

const PARTY_SPLIT = /[：:—–\-（(【\[]/
const stripParties = (text, names) => {
  let s = (text ?? '').normalize('NFKC').toLowerCase()
  const words = [...new Set(names.flatMap(n => [n, ...partyAffinity(n)]).filter(w => typeof w === 'string' && w.length >= 2))]
    .sort((a, b) => b.length - a.length)
  for (const w of words) {
    const raw = w.normalize('NFKC').toLowerCase()
    if (!raw) continue
    s = s.split(raw).join(' ')
    // 归一后的 affinity key 去掉标点后出现在正文中（如 生化危机9 -> 生化危机）
    if (raw === entityKey(raw) && raw.length >= 3) s = s.split(raw).join(' ')
  }
  return s
}

const cjkTokens = text => {
  const out = new Set()
  for (const run of text.match(/[\u3400-\u9fff]+/g) ?? []) {
    for (let n = 2; n <= 4; n++) for (let i = 0; i + n <= run.length; i++) {
      const t = run.slice(i, i + n)
      if (!GENERIC_CJK.has(t)) out.add(t)
    }
  }
  return out
}
const latinTokens = text => new Set((text.match(/[a-z][a-z0-9]{2,}/g) ?? [])
  .filter(t => t.length >= 4 && !/^(?:19|20)\d\d$/.test(t) && !GENERIC_CJK.has(t)))
const priceTokens = text => new Set([...text.matchAll(/\d+(?:\.\d+)?\s*(?:元|日元|美元|港币|新台币)/g)].map(m => m[0].replace(/\s+/g, '')))
const categoriesOf = text => new Set(CATEGORY_PATTERNS.filter(([re]) => re.test(text)).map(([, name]) => name))
const SERIES_PHRASE = /(?:全新)?联名(?:系列|新品|发布|企划|款|商品)|联名系列(?:发布|上新|开售|上市)/

function activityDates(activity) {
  return [activity.pub_date, ...(activity.sourceDates ?? [])].filter(d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}/.test(d))
}
function dateDistance(incoming, activity) {
  const dates = activityDates(activity)
  if (!incoming?.date || !dates.length) return Infinity
  const t = Date.parse(incoming.date)
  if (!Number.isFinite(t)) return Infinity
  return Math.min(...dates.map(d => Math.abs(Date.parse(d) - t) / 86400000))
}

// 综合原始标题、存量来源引文、商品、企划和正文的真实重叠，不再只比主表拆分字段。
// 只用可核对的具体依据（价格、型号、角色/人物名、商品品类、结构化商品），
// 不用任意汉字片段重叠，避免「现已上线」「公开」等常用词把不同活动并到场。
function evidenceOverlap(incoming, activity) {
  const scene = incoming.scene ?? {}
  const incNames = (incoming.parties ?? []).map(p => p?.name ?? p?.original_name).filter(Boolean)
  const actNames = (activity.participants ?? []).map(p => p?.name ?? p?.original_name).filter(Boolean)
  const names = [...incNames, ...actNames, activity.brand, activity.ip_name].filter(Boolean)
  const oldRaw = [activity.title, activity.prose, activity.quotes].filter(Boolean).join('\n')
  const incRaw = [incoming.text, incoming.base?.title].filter(Boolean).join('\n')
  const oldText = stripParties(oldRaw, names)
  const incText = stripParties(incRaw, names)
  const reasons = { strong: [], medium: [] }

  const oldPrice = priceTokens(oldText), incPrice = priceTokens(incText)
  for (const p of oldPrice) if (incPrice.has(p)) reasons.strong.push('价格依据一致:' + p)

  const oldLatin = latinTokens(oldText), incLatin = latinTokens(incText)
  const sharedLatin = [...oldLatin].filter(t => incLatin.has(t))
  if (sharedLatin.length) reasons.strong.push('商品或型号一致:' + sharedLatin.slice(0, 4).join('/'))

  // 正文识别出的角色/创作者等具体名称出现在存量标题或已核引文中，是可核对的同名依据。
  const contextNames = [...(scene.contextParties ?? []), ...(scene.participants ?? [])]
    .map(p => p?.name).filter(n => typeof n === 'string' && n.length >= 2)
  const sharedNames = [...new Set(contextNames)].filter(n => oldRaw.includes(n) && orContains(incRaw, n))
  // 参与方本身已在主体比对中处理，这里只记非参与方的角色/创作方名称。
  const partyKeysSet = new Set(incNames.map(entityKey))
  const extraNames = sharedNames.filter(n => !partyKeysSet.has(entityKey(n)))
  if (extraNames.length) reasons.strong.push('角色或人物名称一致:' + extraNames.slice(0, 4).join('/'))

  const oldCat = categoriesOf(oldText), incCat = categoriesOf(incText)
  const sharedCat = [...oldCat].filter(c => incCat.has(c))
  if (sharedCat.length) reasons.medium.push('商品或内容品类一致:' + sharedCat.join('/'))
  const categoryConflict = oldCat.size > 0 && incCat.size > 0 && sharedCat.length === 0

  // 结构化商品名严格包含或归一相等也是直接依据。
  const normNames = s => norm(s).replace(/[\s\p{P}\p{S}]+/gu, '')
  const oldProducts = (activity.products ?? []).map(normNames).filter(n => n.length >= 3)
  for (const p of scene.products ?? []) {
    const n = normNames(p?.name)
    if (n.length >= 3 && oldProducts.some(o => o === n || o.includes(n) || n.includes(o))) {
      reasons.strong.push('商品相符:' + p.name); break
    }
  }
  const sparse = !activity.theme && !(activity.products?.length) && !(activity.quotes?.length)
  // 存量极简标题（只剩主体名和「联名」）不足以单凭同组合和日期归场；标题或引文须留有可核对描述。
  const titleText=stripParties(activity.title??'',names)
  const rest=titleText.replace(/联名|联动|全新|发布|推出|系列|合作|官宣|新品|上新|限定|预热|预告|曝光|正式|携手|联合|共同/g,'')
  const substantive=SERIES_PHRASE.test(titleText)||/[\u3400-\u9fff]{2,}|[a-z]{3,}/i.test(rest)
  return { ...reasons, categoryConflict, sparse, substantive, distance: dateDistance(incoming, activity) }
}
const orContains = (text, name) => typeof text === 'string' && text.includes(name)
const sameParty = (a, b) => a?.name && b?.name ? compatibleParty(a, b)
  : !!a?.entity_id && a.entity_id === b?.entity_id

// ──────────────────────────────────────────────────────────────────────
// 1. 历史候选索引（v2 优先，v1 降级）
// ──────────────────────────────────────────────────────────────────────

// 从 v1 主表行构造参与方（复用 B5 legacyParties 的实体解析）。
function partiesFromLegacy(row, entities, entity_aliases) {
  const ctx = { entities, entity_aliases }
  const { participants, pending, reversed } = legacyParties(row)
  const out = participants.map(p => ({ entity_id: p.entity?.entity_id ?? null, role: p.role, name: p.name }))
  for (const p of pending) {
    const role = reversed ? (p.field === 'brand' ? 'ip' : 'brand') : p.field
    const r = resolveEntity({ name: p.name, role }, ctx, { verified: true })
    out.push({ entity_id: r.entity?.entity_id ?? null, role, name: p.name })
  }
  return out
}

export function buildCandidateIndex(snapshot) {
  const items = Array.isArray(snapshot?.items) ? snapshot.items : []
  const rel = snapshot?.relations
  const v2 = !!(rel && Array.isArray(rel.entities))
  const entities = v2 ? rel.entities : []
  const aliases = v2 ? rel.entity_aliases : []

  const activities = new Map()       // collab_id -> activity 记录
  const byUrl = new Map()            // urlKey -> [collab_id]
  const byEntitySet = new Map()      // 参与方集合键 -> [collab_id]
  const byEntity = new Map()         // entity_id / 名称 -> [collab_id]
  const byFingerprint = new Map()    // fingerprint -> [collab_id]
  const byTheme = new Map()          // norm(theme) -> [collab_id]
  const byWave = new Map()           // norm(wave) -> [collab_id]
  const byProduct = new Map()        // norm(product name) -> [collab_id]

  const push = (map, key, id) => { if (key == null || key === '') return; if (!map.has(key)) map.set(key, []); map.get(key).push(id) }

  // 存量主体残缺时的召回兜底索引：标题分段 + 已核原句中对既有主体名的提及。
  const byProse = new Map()
  const proseNameKeys = title => {
    if (typeof title !== 'string') return []
    const parts = title.normalize('NFKC').split(/[\s\p{P}\p{S}]+/u)
    return [...new Set(parts.map(entityKey).filter(k => k.length >= 2 && k.length <= 24))]
  }
  const knownKeys = [...new Set([...entities.map(e => e.canonical_name), ...items.map(i => i.brand),
    ...items.map(i => i.ip_name), ...aliases.map(a => a.alias)]
      .filter(n => typeof n === 'string' && n.trim().length >= 2 && n.trim().length <= 24)
      .map(n => entityKey(n.trim())))].filter(k => k.length >= 2)

  const actMap = v2 ? new Map(rel.collection_activities.map(a => [a.collab_id, a])) : new Map()
  const partMap = v2 ? Map.groupBy(rel.collab_participants, p => p.collab_id) : new Map()
  const prodMap = v2 ? Map.groupBy(rel.collab_products, p => p.collab_id) : new Map()
  const srcMap = v2 ? Map.groupBy(rel.collab_sources, s => s.collab_id) : new Map()

  const canonNames = new Map(), canonEntities = new Map(), aliasCanon = new Map()
  const addCanon = (name, role) => {
    if (typeof name !== 'string' || !name.trim() || !role) return
    const target = entityKey(canonicalEntityName(role, name))
    if (!target) return
    const key = role + '|' + target
    if (!canonNames.has(key)) canonNames.set(key, new Set())
    canonNames.get(key).add(name.trim())
  }
  const addEntityCanon = e => {
    if (typeof e?.canonical_name !== 'string' || !e.canonical_name.trim()) return
    const roles = new Set([e.kind, e.kind === 'character' ? 'ip' : null, e.kind === 'organization' ? 'brand' : null].filter(Boolean))
    for (const role of roles) {
      const target = entityKey(canonicalEntityName(role, e.canonical_name))
      if (!target) continue
      const key = role + '|' + target
      if (!canonEntities.has(key)) canonEntities.set(key, new Set())
      canonEntities.get(key).add(e.canonical_name.trim())
      addCanon(e.canonical_name, role)
    }
  }
  for (const e of entities) addEntityCanon(e)
  for (const a of aliases) if (a?.state === 'approved' && typeof a.alias === 'string') {
    const e = entities.find(x => x.entity_id === a.entity_id)
    const role = e?.kind === 'character' ? 'ip' : e?.kind === 'organization' ? 'brand' : e?.kind ?? 'ip'
    addCanon(a.alias, role)
    if (e) {
      addEntityCanon(e)
      const target = entityKey(canonicalEntityName(role, a.alias))
      if (target) {
        const key = role + '|' + target
        if (!aliasCanon.has(key)) aliasCanon.set(key, new Set())
        aliasCanon.get(key).add(e.canonical_name.trim())
      }
    }
  }
  for (const item of items) { addCanon(item.brand, 'brand'); addCanon(item.ip_name, 'ip') }
  const canonicalName = (name, role) => {
    if (typeof name !== 'string' || !name.trim()) return name
    const target = entityKey(canonicalEntityName(role, name))
    if (!target) return name
    const ents = canonEntities.get(role + '|' + target)
    if (ents?.size === 1) return [...ents][0]
    const aliased = aliasCanon.get(role + '|' + target)
    if (aliased?.size === 1) return [...aliased][0]
    const names = canonNames.get(role + '|' + target)
    if (names?.size === 1) return [...names][0]
    return name
  }

  for (const item of items) {
    const id = item.id
    let participants
    if (v2) {
      participants = (partMap.get(id) ?? []).map(p => ({
        entity_id: p.entity_id, role: p.role, name: p.original_name,
      }))
      // 关系表残缺时回查主表双方，未落成关系的名称按同一实体解析补回，避免信息不全被当成新活动。
      for (const p of partiesFromLegacy(item, entities, aliases)) {
        if (!p.name || participants.some(q => sameParty(p, q))) continue
        participants.push({ entity_id: p.entity_id, role: p.role, name: p.name })
      }
    } else {
      participants = partiesFromLegacy(item, entities, aliases)
    }
    const act = actMap.get(id)
    const products = (prodMap.get(id) ?? []).map(p => p.product?.name).filter(Boolean)
    const srcRows = srcMap.get(id) ?? []
    const sources = srcRows.map(s => ({
      url: s.original_url, version: rel.sources.find(x => x.source_id === s.source_id)?.version,
      fragment_id: s.fragment_id, doc_id: s.doc_id,
    }))
    const sourceDates = srcRows.map(s => s.published_on).filter(Boolean)
    // 存量自己的标题与已核原句，用于关系残缺时还原真实主体（不看本批稿件）。
    const prose = [item.title, item.brand, item.ip_name,
      ...srcRows.flatMap(s => (s.evidence?.quotes ?? []).map(q => q?.[1]))].filter(Boolean).join('\n')
    const also = (() => { try { return associatedUrls(item.also_urls) } catch { return [] } })()

    const activity = {
      collab_id: id,
      url: item.url,
      alsoUrls: also,
      offers:(srcMap.get(id)??[]).filter(s=>Array.isArray(s.evidence?.offers)).map(s=>({date:s.published_on,keys:s.evidence.offers})),
      brand: item.brand ?? null,
      ip_name: item.ip_name ?? null,
      region: item.region ?? null,
      pub_date: item.pub_date ?? null,
      start_date: item.start_date ?? null,
      end_date: item.end_date ?? null,
      title: item.title ?? null,
      collab_type: item.collab_type ?? null,
      fingerprint: item.fingerprint ?? null,
      participants,
      prose,
      theme: act?.theme ?? null,
      wave: act?.wave ?? null,
      market: act?.market ?? item.region ?? null,
      markets: (srcMap.get(id)??[]).flatMap(s=>marketAreas({market:act?.market,marketEvidence:s.evidence?.marketEvidence})),
      activity_key: act?.activity_key ?? null,
      parent_id: act?.parent_id ?? null,
      products,
      sources,
      sourceDates,
      quotes: srcRows.flatMap(s => Array.isArray(s.evidence?.quotes) ? s.evidence.quotes : [])
        .map(q => Array.isArray(q) ? q[1] : null).filter(Boolean).join('\n'),
    }
    activities.set(id, activity)

    for (const u of [item.url, ...also, ...sources.map(s => s.url)]) {
      if (u && URL.canParse(u)) push(byUrl, urlKey(u), id)
    }
    const keys = partyKeys(participants)
    push(byEntitySet, keys.e || keys.n, id)
    for (const p of participants) {
      if (p.entity_id) push(byEntity, p.entity_id, id)
      if (p.name) {
        push(byEntity, entityKey(p.name), id)
        // 同一主体的写法差异（大小写、作品副标题/续作数字、品牌中英文）只用于召回。
        for (const key of partyAffinity(p.name)) push(byEntity, '~' + key, id)
      }
    }
    push(byFingerprint, item.fingerprint, id)
    if (activity.theme) push(byTheme, norm(activity.theme), id)
    // 关系与主表都缺主体时，按存量自身标题分段和既有名称的提及补一条召回路径。
    if (participants.length < 2) {
      for (const k of proseNameKeys(item.title)) push(byProse, k, id)
      for (const seg of String(item.title ?? '').split(/[\s\p{P}\p{S}]+/u)) {
        for (const k of partyAffinity(seg)) push(byProse, k, id)
      }
      const proseKey = entityKey(prose)
      if (proseKey.length >= 4) for (const k of knownKeys) if (proseKey.includes(k)) push(byProse, k, id)
      for (const name of [...knownKeys, ...entities.map(e => e.canonical_name), ...(item.brand ? [item.brand] : []),
        ...(item.ip_name ? [item.ip_name] : [])]) {
        if (!name) continue
        const key = entityKey(prose)
        if (key.length >= 4 && partyAffinity(name).some(k => k.length >= 2 && key.includes(k))) {
          for (const k of partyAffinity(name)) if (proseKey.includes(k)) push(byProse, k, id)
        }
      }
    }
    if (activity.wave) push(byWave, norm(activity.wave), id)
    for (const p of products) push(byProduct, norm(p), id)
  }

  return { v2, items, entities, aliases, activities, byUrl, byEntitySet, byEntity, byFingerprint, byTheme, byWave, byProduct, byProse, canonicalName }
}

// ──────────────────────────────────────────────────────────────────────
// 2. incoming 参与方解析（复用 B5 实体解析，稳定 ID 一致）
// ──────────────────────────────────────────────────────────────────────

export function resolveParties(scene, index) {
  const ctx = { entities: index?.entities ?? [], entity_aliases: index?.aliases ?? [] }
  return (scene?.participants ?? []).map(p => {
    const r = resolveEntity({ name: p.name, role: p.role }, ctx, { verified: true })
    return { name: p.name, role: p.role, entity_id: r.entity?.entity_id ?? null,
      canonical_name: r.entity?.canonical_name ?? null, affinities: partyAffinity(p.name),
      candidates: r.candidates ?? [], refs: p.refs ?? [] }
  })
}

// ──────────────────────────────────────────────────────────────────────
// 3. 从日采产物构造 incoming（接入 pipeline：admission + input）
// ──────────────────────────────────────────────────────────────────────

// “撤回”标签本身不能暂停其他报道。核对本场原句，区分官宣撤回与网传取消、局部改期。
function confirmedWithdrawal(item, scene, text) {
  if (item.public !== true || item.truncated || item.snippet || item.dateConflict ||
      scene.type === 'rumor' || !(scene.announcement === 'withdrawn' || scene.conflicts?.length) ||
      !scene.participants.length || !scene.participants.every(p => mentionsName(text, p.name))) return false
  const lines = sentences(item.body)
  const refs = [...scene.participants, ...(scene.conflicts ?? [])].flatMap(p => p.refs ?? [])
  return refs.some(n => {
    const line = lines[n - 1]
    if (!line || !text.includes(line) || /网传|传闻称|据传|疑似|未经证实|尚未证实|或将|可能取消/.test(line)) return false
    // 否认取消、局部权益取消不是整场撤回；延期与售罄也不在此列。
    if (denialOfCancellation(line) || localCancellation(line)) return false
    return denied(line) || scene.announcement === 'withdrawn' && withdrawsCollaboration(line)
  })
}

export function collectIncoming({ input, admission, before, checks } = {}) {
  const incoming = []
  const reviews = reviewSources({ input, admission, before, checks })
  for (const item of input?.items ?? []) {
    if (!verifiedBody(item?.recognition)) continue
    for (const scene of item.recognition.results) {
      const fragment=item.recognition.sections?scene.fragmentId:undefined
      const entry=admission?.items?.find(x=>(x.sourceUrl??x.base?.url)===item.url && x.fragmentId===fragment)
      const skip=admission?.skipped?.find(x=>x.url===item.url && x.fragmentId===fragment)
      const ref = { url: item.url, version: item.recognition.version, fragmentId: scene.fragmentId ?? 's1' }
      const review = reviews.get(reviewKey(ref))
      const text = sceneText(item.body ?? '', item.recognition)
      incoming.push({
        ...ref,
        date: item.date ?? null,
        text,
        withdrawal: confirmedWithdrawal(item, scene, text),
        launched: /正式(?:上线|上市|开售|发售|推出)/.test(text),
        docId: item.recognition?.docId,
        scene,
        base: review?.base ?? null,
        reviewIssue: review?.status === 'PASS' ? null : review?.reason ?? (entry || skip?.activityBase ? '缺少对应版本的核准依据' : null),
        peer: review?.peer && sourceRef(review.peer),
        firstParty: (entry ?? skip)?.firstParty,
        canCreate: entry ? true : skip?.canCreate ?? !!skip?.activityBase,
        admitted: !!entry,
        startScope: entry?.startScope,
        endScope: entry?.endScope,
        skipReason: skip?.reason ?? null,
      })
    }
  }
  return incoming
}

// ──────────────────────────────────────────────────────────────────────
// 4. 多维度候选检索
// ──────────────────────────────────────────────────────────────────────

export function retrieveCandidates(incoming, index) {
  const scene = incoming.scene
  const parties = incoming.parties ?? []
  const ids = new Set()
  const why = new Map()   // collab_id -> [命中维度]

  const hit = (id, reason) => {
    if (id == null) return
    ids.add(id)
    if (!why.has(id)) why.set(id, [])
    if (!why.get(id).includes(reason)) why.get(id).push(reason)
  }
  const key = urlKey(incoming.url)
  for (const id of index.byUrl.get(key) ?? []) {
    const links=index.activities.get(id).sources.filter(s=>urlKey(s.url)===key)
    if (links.length && !links.some(s=>s.fragment_id===incoming.fragmentId) &&
        links.every(s=>/^s\d+$/.test(s.fragment_id) && s.version===incoming.version)) continue
    hit(id, '主链接或关联链接')
  }
  const keys = partyKeys(parties)
  for (const id of index.byEntitySet.get(keys.e || keys.n) ?? []) hit(id, '参与方集合')
  for (const p of parties) {
    if (p.entity_id) for (const id of index.byEntity.get(p.entity_id) ?? []) hit(id, '参与方子集')
    if (p.name) for (const id of index.byEntity.get(entityKey(p.name)) ?? []) hit(id, '参与方子集(名称)')
    for (const key of p.affinities ?? partyAffinity(p.name)) {
      for (const id of index.byEntity.get('~' + key) ?? []) hit(id, '参与方子集(名称)')
    }
  }
  if (scene.theme?.text) for (const id of index.byTheme.get(norm(scene.theme.text)) ?? []) hit(id, '主题')
  if (scene.wave) for (const id of index.byWave.get(norm(scene.wave)) ?? []) hit(id, '波次')
  for (const p of scene.products ?? []) if (p.name) for (const id of index.byProduct.get(norm(p.name)) ?? []) hit(id, '商品')
  // 主体残缺的存量只靠关系索引永远召不回，这里按它自己的标题与原句补召回，判定仍走场次比对。
  for (const p of parties) {
    const keys = new Set([entityKey(p.name), ...(p.affinities ?? partyAffinity(p.name))].filter(k => k.length >= 2))
    for (const k of keys) for (const id of index.byProse.get(k) ?? []) hit(id, '存量标题或原句提到参与方')
  }

  return [...ids].map(id => ({ collab_id: id, why: why.get(id) }))
    .sort((a, b) => a.collab_id - b.collab_id)
}

// ──────────────────────────────────────────────────────────────────────
// 5. 单场判定
// ──────────────────────────────────────────────────────────────────────

function sceneField(scene) {
  return {
    participants: (scene?.participants ?? []).map(p => ({ name: p.name })),
    theme: scene?.theme?.text ? { text: scene.theme.text } : null,
    wave: scene?.wave ?? null,
    market: scene?.market ?? null,
  }
}
function activityField(act) {
  return {
    participants: act.participants.map(p => ({ name: p.name })),
    theme: act.theme ? { text: act.theme } : null,
    wave: act.wave ?? null,
    market: act.market ?? null,
  }
}

// 严格商品名匹配：norm 完全相等，防止「主机价挂到主板」。
function productMatch(scene, act) {
  const inc = (scene?.products ?? []).map(p => norm(p.name)).filter(Boolean)
  if (!inc.length) return { match: false, names: [] }
  const actNames = (act.products ?? []).map(norm)
  const hitNames = inc.filter(n => actNames.includes(n))
  return { match: hitNames.length > 0, names: hitNames }
}

// 相同优惠仅作为同场依据，不据此合并不同商品或推导活动日期。
export function offerKeys(scene) {
  const keys=[]
  for (const p of scene.products??[]) {
    const name=norm(p.name)
    if (name.length<3 || !p.priceText || !p.limits?.length) continue
    for (const e of scene.events??[]) {
      if (e.kind!=='sale' || e.scope!==p.name ||
          !/\d{1,2}[月./-]\d{1,2}日?\s*[-~至—]\s*\d{1,2}[月./-]\d{1,2}/.test(e.raw)) continue
      keys.push(hash([name.slice(-3),p.priceText,p.method,e.raw,p.limits.toSorted()]))
    }
  }
  return keys
}

function sharedOffer(incoming,activity) {
  const offers=activity.offers??[]
  if (!offers.length) return false
  const keys=offerKeys(incoming.scene)
  return offers.some(o=>Math.abs(Date.parse(incoming.date)-Date.parse(o.date))<=14*86400000 &&
    keys.some(k=>o.keys.includes(k)))
}

// 仅采用已核对过原句的销售范围，不从币种、文章语言或媒体所在地推测市场。
export function marketAreas(scene) {
  if (scene?.market!=='overseas') return []
  const scope=(scene.marketEvidence??[]).map(m=>m.scope).join(' ')
  const areas=[['hk',/香港|港版|港服/],['tw',/台湾|台灣|台版|台服/],['mo',/澳门|澳門/],
    ['jp',/日本|日版|日服|美欧日/],['us',/美国|美國|美版|美服|美欧|北美/],
    ['eu',/欧洲|歐洲|欧版|欧服|美欧/],['vn',/越南/],['kr',/韩国|韓國|韩版|韩服/]]
  return areas.filter(([,re])=>re.test(scope)).map(([code])=>code).sort()
}

export function asActivity(u) {
  const title=u.base?.title??null
  return {markets:marketAreas(u.scene),participants:u.parties,theme:u.scene.theme?.text,wave:u.scene.wave,market:u.scene.market,
    products:(u.scene.products??[]).map(p=>p.name), offers:[{date:u.date,keys:offerKeys(u.scene)}],
    // 同批单元也带上原始标题与正文，使批次内归并与写入后回读的场次证据保持一致。
    title, prose:[title,u.base?.brand,u.base?.ip_name,u.text].filter(Boolean).join('\n'),
    pub_date:u.date??null, quotes:'', batchUnit:true}
}

// 关系表与主表都缺主体时，用存量自己的标题和已核原句还原本批参与方，再比较场次。
function partyMentioned(text, name) {
  if (mentionsName(text, name)) return true
  if (typeof text !== 'string' || !text) return false
  const compact = text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
  return partyAffinity(name).some(k => k.length >= 3 && compact.includes(k))
}
function restoredParties(incoming, activity) {
  const base = activity.participants ?? []
  if (!activity.prose) return { parties: base, attested: 0 }
  const extra = (incoming.parties ?? []).filter(p => p?.name && !base.some(q => sameParty(p, q)) &&
    partyMentioned(activity.prose, p.name))
  return extra.length ? { parties: [...base, ...extra.map(p => ({ entity_id: p.entity_id, role: p.role, name: p.name }))],
    attested: extra.length } : { parties: base, attested: 0 }
}

const sharedCount = (a, b) => {
  const ae = listOf(a.e), be = listOf(b.e)
  if (ae.length && be.length) return ae.filter(x => be.includes(x)).length
  return listOf(a.n).filter(x => listOf(b.n).includes(x)).length
}

/**
 * 判定 incoming 场次与历史活动的关系。
 * 返回 { decision, reason, hit, conflicts, needsReview, attach }。
 * decision 含内部值 'unrelated'（参与方无关，候选检索误召回，跳过）。
 * attach 表示该差异场合作为同一参与方组合的分场挂靠；仅重合一方时不构成子场。
 * 顺序：明确分场依据 → 参与方无关 → 同场依据 → 待比/新。
 */
export function matchActivity(incoming, activity) {
  const scene = incoming.scene
  const restored = restoredParties(incoming, activity)
  const incParties = incoming.parties ?? []
  const actParties = restored.parties ?? []
  const incKeys = partyKeys(incParties)
  const actKeys = partyKeys(actParties)
  const rawIncKeys = partyKeys(incoming.parties)
  const rawActKeys = partyKeys(activity.participants)
  const cmp = compareParties(incParties, actParties)
  const fieldA = sceneField(scene), fieldB = activityField(activity)

  const hit = [], conflicts = []
  const setEqual = isPartyEqual(cmp)
  const subset = isPartySubset(cmp) || isPartySuperset(cmp)
  const oldIncomplete = isPartySuperset(cmp)
  const shared = cmp.shared
  const attach = setEqual || subset && shared >= 2

  // 参与方完全不重叠 → 检索误召回，与本次活动无关。
  if (shared === 0) {
    return { decision: 'unrelated', reason: '参与方不同且无重叠', hit, conflicts, needsReview: [], attach }
  }

  // 明确分场依据（波次 / 市场 / 企划主题都非空且不同）。
  const diffWave = fieldA.wave && fieldB.wave && norm(fieldA.wave) !== norm(fieldB.wave)
  const diffMarket = fieldA.market && fieldB.market && fieldA.market !== 'unknown' &&
    fieldB.market && fieldB.market !== 'unknown' && fieldA.market !== fieldB.market
  const diffTheme = fieldA.theme && fieldB.theme && norm(fieldA.theme.text) !== norm(fieldB.theme.text)
  if (diffWave) return { decision: 'distinct', reason: '不同波次', hit: ['波次'], conflicts, needsReview: [], attach }
  if (diffMarket) return { decision: 'distinct', reason: '市场不同', hit: ['市场'], conflicts, needsReview: [], attach }
  if (diffTheme) return { decision: 'distinct', reason: '不同企划（主题不同）', hit: ['主题'], conflicts, needsReview: [], attach }

  const areas = marketAreas(scene), prior = [...new Set(activity.markets ?? [])]
  if (areas.length && prior.length) {
    if (!areas.some(a => prior.includes(a))) return { decision: 'distinct', reason: '海外适用地区不同', hit: ['市场'], conflicts, needsReview: [], attach }
    if (areas.length !== prior.length || !areas.every(a => prior.includes(a)))
      return { decision: 'ambiguous', reason: '海外适用地区仅部分重叠', hit: ['市场'], conflicts, needsReview: ['核实地区版本'], attach }
  }
  // 名称逐字相同却指向不同实体 → 仍按身份冲突待核。
  if (rawIncKeys.e && rawActKeys.e && rawIncKeys.n && rawIncKeys.n === rawActKeys.n && rawIncKeys.e !== rawActKeys.e)
    return { decision: 'ambiguous', reason: '相同名称对应不同身份', hit: ['参与方名称'], conflicts, needsReview: ['核对参与方角色'], attach }
  // 仅在主体尚未被写法族明确对应时，才把名称前缀差异当作简称待核。
  if (possibleShortName(rawIncKeys, rawActKeys) && cmp.shared < Math.min(incParties.length, actParties.length))
    return { decision: 'ambiguous', reason: '疑似简称，待核身份', hit: ['参与方名称'], conflicts, needsReview: ['核对简称'], attach }

  // 同场依据：主题一致 / 波次一致 / 严格商品相符 / 同款优惠 / 跨来源文本证据。
  const sameTheme = fieldA.theme && fieldB.theme && norm(fieldA.theme.text) === norm(fieldB.theme.text)
  const sameWave = fieldA.wave && fieldB.wave && norm(fieldA.wave) === norm(fieldB.wave)
  const pm = productMatch(scene, activity)
  const offer = sharedOffer(incoming, activity)
  // 旧记录没有结构化企划时，它自己的标题与原句出现同一企划名才算依据。
  const proseTheme = !fieldB.theme && fieldA.theme && mentionsName(activity.prose ?? '', fieldA.theme.text)
  const ev = evidenceOverlap(incoming, activity)
  const close = ev.distance <= 60
  const recent = ev.distance <= 21
  const exactEvidence = ev.strong.some(r => /^价格依据一致|^商品或型号一致|^商品相符/.test(r))
  const why = []
  if (offer) { why.push('同款价格、限制和时段一致'); hit.push('商品价格、限制和时段') }
  if (sameTheme) { why.push('主题一致'); hit.push('主题') }
  if (sameWave) { why.push('波次一致'); hit.push('波次') }
  if (pm.match) { why.push('商品相符:' + pm.names.join('/')); hit.push('商品') }
  if (proseTheme) { why.push('存量标题或原句含同一企划'); hit.push('企划出处') }
  if (ev.strong.length) {
    why.push(...ev.strong)
    hit.push('标题正文或商品依据')
  }
  // 存量字段残缺但主体和日期高度吻合：同一组合在短期内再次报道，优先回落已有记录，
  // 不因旧记录缺企划、商品或品牌字段而重复新建。仍有明确主题/波次/市场冲突时早已分场。
  const sparseSame = !activity.batchUnit && ev.sparse && ev.substantive && (setEqual || oldIncomplete && shared >= 2) &&
    close && !ev.categoryConflict

  // 参与方集合一致：有同场依据才 same，否则待比。
  if (setEqual) {
    if (why.length) return { decision: 'same', reason: '同场（' + why.join('、') + '）', hit, conflicts, needsReview: [], attach }
    if (sparseSame) return { decision: 'same', reason: '同场（同组合近期同场，存量缺企划或商品字段，沿用原记录）',
      hit: ['参与方集合', '同组合近期同场'], conflicts, needsReview: [], attach }
    return { decision: 'ambiguous', reason: '参与方相同但缺共同企划依据，待比', hit: ['参与方集合'], conflicts, needsReview: ['共同企划或商品依据'], attach }
  }
  // 一侧主体不全：至少两方重合且有企划、商品、文本或优惠依据才归场。
  if (subset) {
    const evidenceGood = !ev.categoryConflict &&
      ((recent && (ev.strong.length > 0 || ev.medium.length > 0)) || exactEvidence)
    if (shared >= 2 && why.length)
      return { decision: 'same', reason: '同场（重合 ' + shared + ' 方，' + why.join('、') + '，一侧主体待补全）',
        hit, conflicts, needsReview: [], attach }
    if (sparseSame)
      return { decision: 'same', reason: '同场（重合 ' + shared + ' 方，同组合近期同场，存量主体或关系残缺）',
        hit: ['参与方子集', '同组合近期同场'], conflicts, needsReview: [], attach }
    if (oldIncomplete && shared === 1 && recent && !ev.categoryConflict && ev.medium.length)
      return { decision: 'same', reason: '同场（重合 1 方，存量主体或关系残缺，' + ev.medium.join('、') + '）',
        hit: [...hit, '标题正文或品类依据'], conflicts, needsReview: [], attach }
    if (oldIncomplete && shared >= 1 && why.length && (shared >= 2 || evidenceGood))
      return { decision: 'same', reason: '同场（重合 ' + shared + ' 方，存量主体或关系残缺，' + why.join('、') + '）',
        hit, conflicts, needsReview: [], attach }
    if (shared >= 2)
      return { decision: 'ambiguous', reason: '主体更完整但缺共同企划依据，待比', hit: ['参与方子集'], conflicts, needsReview: ['共同企划或商品依据'], attach }
    // 只重合一方且存量自身还能对上企划或文本依据，说明主体可能只是没落成关系，待核而不是新建。
    if (why.length)
      return { decision: 'ambiguous', reason: '部分参与方缺失，待比', hit: ['参与方子集', ...hit], conflicts, needsReview: ['完整参与方'], attach }
    return { decision: 'distinct', reason: '仅重合一方且无共同企划依据', hit: [...hit, '参与方子集'], conflicts, needsReview: [], attach: false }
  }

  if (sameTheme) return { decision: 'ambiguous', reason: '同主题但核心合作方不同', hit: ['主题'], conflicts, needsReview: ['完整参与方'], attach }
  return { decision: 'distinct', reason: '参与方不同且无共同企划依据', hit, conflicts, needsReview: [], attach }
}

// ──────────────────────────────────────────────────────────────────────
// 6. 来源/内容版本比对（同网址：unchanged / recheck / review_change）
// ──────────────────────────────────────────────────────────────────────

// 同一原文可改稿，一稿可分多场。活动、商品和核对依据共用同一来源标识。
const sourceRef = ({ url, version, fragmentId }) => ({ url, version: version ?? null, fragmentId: fragmentId ?? 's1' })
const sourceKey = s => JSON.stringify([urlKey(s.url), s.version, s.fragmentId ?? s.fragment_id])
const uniqueSources = (rows, key = sourceKey) => dedup(rows, key).sort((a, b) => key(a).localeCompare(key(b)))

function versionDecision(incoming, activity) {
  const scene = incoming.scene
  // 撤回 / 非合作 / 未确认 → 涉及已有事实变化，须复核。
  if (scene.type === 'non_collab' || scene.announcement === 'withdrawn') return 'review_change'
  if (scene.type === 'rumor' || scene.announcement === 'unconfirmed' || scene.announcement === 'unknown')
    return 'recheck'
  // 官方更正 / 冲突（conflicts 里含否定/改期）→ review_change。
  if (scene.conflicts?.length) return 'review_change'
  // 同版本已确认交付且目标未变 → unchanged；否则 recheck（版本变化，重新核对）。
  const key = sourceKey(sourceRef(incoming))
  const knownVersion = incoming.version && (activity.sources ?? []).some(s => s.url && sourceKey(s) === key)
  return knownVersion ? 'unchanged' : 'recheck'
}

// ──────────────────────────────────────────────────────────────────────
// 证据门：区分「证据不足」与「旧查重机制跳过」
// ──────────────────────────────────────────────────────────────────────

const LEGACY_DEDUP = '重复或同组合待比'
function evidenceGate(unit) {
  if (unit.reviewIssue) return { kind: 'insufficient', reason: unit.reviewIssue }
  if (unit.admitted) return { kind: 'verified', reason: null }
  const r = (unit.skipReason ?? '').trim()
  if (r === LEGACY_DEDUP) return { kind: 'legacy-dedup', reason: r }
  return { kind: 'insufficient', reason: r || '无准入记录或独立核验依据，待核' }
}

// ──────────────────────────────────────────────────────────────────────
// 冲突暂停日期（延期/改期/更正/取消等语义，通用不针对具体品牌/商品）
// ──────────────────────────────────────────────────────────────────────

const DATE_CONFLICT = /延期|推迟|推遲|延后|延後|改期|改档|更正|调整|暂缓|择期|取消|终止|中止|撤回|撤销/
function conflictPausesDate(conflicts) {
  return (conflicts ?? []).some(c => DATE_CONFLICT.test(c?.text ?? ''))
}

// ──────────────────────────────────────────────────────────────────────
// 7. 字段级合并（same 时的增量差异）
// ──────────────────────────────────────────────────────────────────────

function productRecord(p, incoming) {
  return {
    name: p.name, priceText: p.priceText ?? null, method: p.method ?? null,
    channel: p.channel ?? null, limits: [...new Set(p.limits ?? [])].sort(),
    refs: [...new Set(p.refs ?? [])].sort((a, b) => a - b),
    market: incoming.scene?.market ?? null,
    source: sourceRef(incoming),
  }
}

const KNOWN_MARKET = ['cn', 'overseas']
// 适用范围是否「可证明」：市场明确（cn/overseas）且渠道明确。二者缺一则无法证明范围不同。
function provenScope(p) {
  const market = p.market
  const channel = p.channel != null && p.channel !== '' ? norm(p.channel) : null
  if (!channel || !KNOWN_MARKET.includes(market)) return null
  return market + '|' + channel
}

// 每个版本独立编号，冲突值必须与该版本的原句一起保留。
function mergeOneScope(name, records, scopeUnclear) {
  const conflicts = [], pending = []
  const resolveField = field => {
    const involved = records.filter(r => r[field]?.length)
    // 限制按原文给出的整组比较，不将两份不同的限制拼成一条有效规则。
    const vals = dedup(involved.map(r => r[field]), v => JSON.stringify(v))
    if (vals.length <= 1) return vals[0] ?? null
    const evidence = involved.map(r => ({ ...r.source, value: r[field], refs: r.refs }))
    conflicts.push({
      field,
      values: vals.sort(),
      sources: uniqueSources(evidence, s => JSON.stringify([sourceKey(s), s.value, s.refs])),
      refs: [...new Set(involved.flatMap(r => r.refs ?? []))].sort((a, b) => a - b),
    })
    pending.push(field)
    return null
  }
  const priceText = resolveField('priceText')
  const method = resolveField('method')
  const channel = resolveField('channel')
  const limits = resolveField('limits') ?? []
  const refs = [...new Set(records.flatMap(r => r.refs ?? []))].sort((a, b) => a - b)
  const sources = uniqueSources(records.map(r => r.source))
  const rec = { name, priceText, method, channel, limits, refs, sources }
  if (conflicts.length) rec.conflicts = conflicts
  if (pending.length) rec.pending = pending
  if (scopeUnclear) rec.scopeUnclear = true
  return rec
}

// 同商品按名分组，再按「可证明的适用范围」分场：不同范围分别保留；无法证明范围不同时合并并冲突待核。
// 全程集合操作，与输入顺序无关。
function mergeProductList(list) {
  const byName = new Map()
  for (const p of list) {
    const key = norm(p?.name)
    if (!key) continue
    if (!byName.has(key)) byName.set(key, [])
    byName.get(key).push(p)
  }
  const out = []
  for (const [name, records] of byName) {
    const display = records.find(r => typeof r?.name === 'string' && r.name.trim())?.name ?? name
    const scopes = [...new Set(records.map(provenScope).filter(Boolean))]
    if (scopes.length <= 1) {
      out.push(mergeOneScope(display, records, scopes.length === 0))
    } else {
      for (const s of scopes.sort()) {
        out.push(mergeOneScope(display, records.filter(r => provenScope(r) === s), false))
      }
      const unproven = records.filter(r => !provenScope(r))
      if (unproven.length) out.push(mergeOneScope(display, unproven, true))
    }
  }
  return out.sort((a, b) => norm(a.name).localeCompare(norm(b.name)) || (a.channel ?? '').localeCompare(b.channel ?? ''))
}

const RESET_PROTECTED = ['id', 'url', 'pub_date']  // 主 ID / 主链接 / 原发布时间不可重置

function mergeActivity(incoming, activity) {
  const scene = incoming.scene
  const base = incoming.base
  const addedSources = [], addedProducts = [], filled = {}, conflicts = []

  // 追加来源：同版本同片段不重复（版本计入去重键，改稿不丢证据）。
  const source = sourceRef(incoming)
  const key = sourceKey(source)
  if (!(activity.sources ?? []).some(s => sourceKey(s) === key)) addedSources.push(source)

  // 同一片段也可能包含多处报价，留到按范围合并时逐一核对。
  const existingNames = new Set((activity.products ?? []).map(p => norm(p?.name ?? p)))
  for (const p of scene.products ?? []) {
    const key = norm(p?.name)
    if (!key || existingNames.has(key)) continue
    addedProducts.push(productRecord(p, incoming))
  }

  // 补空字段：已有字段空时，取得合格证据（base 准入通过）才补入。
  if (base) {
    if (!activity.start_date && base.start_date) filled.start_date = base.start_date
    if (!activity.end_date && base.end_date) filled.end_date = base.end_date
    if (!activity.region && base.region) filled.region = base.region
    if (!activity.brand && base.brand) filled.brand = base.brand
    if (!activity.ip_name && base.ip_name) filled.ip_name = base.ip_name
  }
  if (!activity.theme && scene.theme?.text) filled.theme = scene.theme.text
  if (!activity.wave && scene.wave) filled.wave = scene.wave

  // 冲突：同场出现价格/日期争议 → 只暂停受影响字段，不覆盖。
  for (const c of scene.conflicts ?? []) conflicts.push({ text: c.text, refs: c.refs ?? [] })

  return { addedSources, addedProducts, filled, conflicts }
}

// ──────────────────────────────────────────────────────────────────────
// 8. 稳定键（含市场/波次/主题，避免独立分场误合）
// ──────────────────────────────────────────────────────────────────────

function stableKey(incoming) {
  const keys = partyKeys(incoming.parties)
  const theme = incoming.scene?.theme?.text ?? ''
  const wave = incoming.scene?.wave ?? ''
  const market = incoming.scene?.market ?? ''
  const areas=marketAreas(incoming.scene)
  return (keys.e || keys.n) + '|theme:' + norm(theme) + '|wave:' + norm(wave) + '|market:' + market + (areas.length?'|areas:'+areas.join(','):'')
}

// 同批同场组的规范键：取各成员非空 theme/wave/market 的并集，主体取组内最全的一篇，
// 保证同场（含主题或主体缺失）共用一键且与输入顺序无关。
function groupStableKey(units) {
  const anchor = [...units].sort((a, b) => (b.parties?.length ?? 0) - (a.parties?.length ?? 0) ||
    (partyKeys(a.parties).e || partyKeys(a.parties).n).localeCompare(partyKeys(b.parties).e || partyKeys(b.parties).n))[0]
  const keys = partyKeys(anchor.parties)
  const theme = units.map(u => u.scene?.theme?.text).find(Boolean) ?? ''
  const wave = units.map(u => u.scene?.wave).find(Boolean) ?? ''
  const market = units.map(u => u.scene?.market).find(m=>m && m!=='unknown') ?? anchor.scene?.market ?? ''
  const areas=units.map(u=>marketAreas(u.scene)).find(a=>a.length)??[]
  return (keys.e || keys.n) + '|theme:' + norm(theme) + '|wave:' + norm(wave) + '|market:' + market + (areas.length?'|areas:'+areas.join(','):'')
}

// ──────────────────────────────────────────────────────────────────────
// 逐 unit 决策（历史匹配 + 证据门 + 版本比对）
// ──────────────────────────────────────────────────────────────────────

function decide(unit, index) {
  const scene = unit.scene
  const candidates = retrieveCandidates(unit, index)
  const gate = evidenceGate(unit)
  const isConfirmed = (scene.type === 'collab' || scene.type === 'licensing') &&
    ['claimed', 'reported'].includes(scene.announcement)

  const base = {
    candidates: candidates.map(c => ({ collab_id: c.collab_id, why: c.why })),
    decision: null, target: null, hit: [], conflicts: [], needsReview: [],
    reason: null, candidateIds: null,
  }

  // 非确认（传闻/撤回/非合作）→ 版本复核，不建新。
  if (!isConfirmed) {
    const vt = candidates.filter(c => {
      const act = index.activities.get(c.collab_id)
      return act && (urlKey(act.url) === urlKey(unit.url) || c.why.includes('主链接或关联链接'))
    })
    if (vt.length) {
      const vd = versionDecision(unit, index.activities.get(vt[0].collab_id))
      base.decision = vd === 'review_change' ? 'review_change' : 'recheck'
      base.target = vt[0].collab_id
      base.needsReview = ['重新核实合作真实性或撤回状态']
      base.reason = '非确认内容，须版本复核'
    } else {
      base.decision = 'hold'
      base.needsReview = ['传闻或撤回，无对应已有活动']
      base.reason = '传闻或撤回，无对应已有活动'
    }
    return base
  }

  // 已确认：先做同 URL 版本比对（改稿检查，不因已找到 same 就跳过）。
  const urlTarget = candidates.find(c => c.why.includes('主链接或关联链接'))
  if (urlTarget) {
    const act = index.activities.get(urlTarget.collab_id)
    const vd = versionDecision(unit, act)
    if (vd === 'unchanged') {
      base.decision = 'unchanged'
      base.target = urlTarget.collab_id
      base.hit = ['主链接或关联链接']
      base.reason = '同来源同版本同片段已确认交付'
      return base
    }
    if (vd === 'review_change') {
      base.decision = 'review_change'
      base.target = urlTarget.collab_id
      base.hit = ['主链接或关联链接']
      base.conflicts = (scene.conflicts ?? []).map(c => ({ text: c.text, refs: c.refs ?? [] }))
      base.needsReview = ['更正、撤回或改稿须复核']
      base.reason = '原链接改文、更正或撤回'
      return base
    }
    // vd === 'recheck'：同 URL 版本变化但内容仍有效 → 继续场次判定（追加新版本来源）。
  }

  // 场次判定：综合所有候选，逐个说明结论，唯一充分同场才合并。
  const sames = [], distincts = [], ambiguouss = []
  for (const [i, c] of candidates.entries()) {
    const act = index.activities.get(c.collab_id)
    if (!act) continue
    const r = matchActivity(unit, act)
    const listed = base.candidates[i]
    listed.verdict = r.decision
    listed.reason = r.reason
    if (r.decision === 'distinct') listed.attach = !!r.attach
    if (r.decision === 'unrelated') continue
    if (r.decision === 'same') sames.push({ collab_id: c.collab_id, ...r })
    else if (r.decision === 'distinct') distincts.push({ collab_id: c.collab_id, ...r })
    else if (r.decision === 'ambiguous') ambiguouss.push({ collab_id: c.collab_id, ...r })
  }

  // 唯一充分同场才合并；多场都可能匹配 → ambiguous（保留候选与待核原因）。
  let chosen = null
  if (sames.length === 1) {
    chosen = sames[0]
  } else if (sames.length > 1) {
    // 同 URL 命中的同场记录优先；其次才按企划、主题、波次或商品的明确依据择一。
    const byUrl = urlTarget && sames.find(s => s.collab_id === urlTarget.collab_id)
    const strongHits = ['波次', '商品', '主题', '企划出处', '商品价格、限制和时段']
    const strong = sames.filter(s => (s.hit ?? []).some(h => strongHits.includes(h)))
    if (byUrl) chosen = byUrl
    else if (strong.length === 1) chosen = strong[0]
    else {
      base.decision = 'ambiguous'
      base.target = null
      base.candidateIds = sames.map(s => s.collab_id).sort((a, b) => a - b)
      base.hit = [...new Set(sames.flatMap(s => s.hit))]
      base.needsReview = ['多个历史活动均可能匹配，缺区分依据（波次/商品）']
      base.reason = '多场都可能匹配'
      return base
    }
  }

  if (chosen) {
    if (gate.kind === 'insufficient') {
      base.decision = 'hold'
      base.target = chosen.collab_id
      base.needsReview = [gate.reason]
      base.reason = gate.reason
      return base
    }
    base.decision = 'same'
    base.target = chosen.collab_id
    base.hit = chosen.hit
    base.conflicts = chosen.conflicts
    return base
  }

  // 参与方子集/证据不足 → ambiguous（保留待比）。
  if (ambiguouss.length) {
    base.decision = 'ambiguous'
    base.target = ambiguouss[0].collab_id
    base.hit = ambiguouss[0].hit
    base.needsReview = ambiguouss[0].needsReview
    base.reason = ambiguouss[0].reason
    return base
  }

  // 无 same → 分场。只挂到参与方组合一致的存量下；仅重合一方的差异候选不构成子场。
  const splits = distincts.filter(d => d.attach)
  if (splits.length) {
    const d = splits[0]
    if (gate.kind === 'insufficient') {
      base.decision = 'hold'
      base.target = d.collab_id
      base.needsReview = [gate.reason]
      base.reason = gate.reason
      return base
    }
    base.decision = 'distinct'
    base.target = d.collab_id
    base.hit = d.hit
    base.conflicts = d.conflicts
    return base
  }

  // 无匹配 → 新建（须通过准入证据核实）。
  // 旧查重跳过（legacy-dedup）不等于证据不足：已确认场景仍交由场次判定与同批聚类，
  // 同场不同网址聚合为一个新活动的多来源；不同波次/企划/市场由 matchActivity 分离，不误合并。
  if (gate.kind === 'insufficient') {
    base.decision = 'hold'
    base.target = null
    base.needsReview = [gate.reason]
    base.reason = gate.reason
    return base
  }
  base.decision = 'new'
  base.target = null
  return base
}

// ──────────────────────────────────────────────────────────────────────
// 9. 主入口：本批 incoming × 历史快照 → matches + changes
// ──────────────────────────────────────────────────────────────────────

function possibleShortName(a,b) {
  const left=listOf(a.n),right=listOf(b.n)
  if (left.length!==2 || right.length!==2 || sameSet(a,b)) return false
  const x=left.filter(n=>!right.includes(n)),y=right.filter(n=>!left.includes(n))
  return x.length===1 && y.length===1 && Math.min(x[0].length,y[0].length)>=2 &&
    (x[0].endsWith(y[0]) || y[0].endsWith(x[0]))
}

// 同系列硬件的总览须能逐篇核对完整型号或品类组合，不能靠另一篇单品稿传递合并。
function hardware(u) {
  const text=(u.text??'').replace(/\s/g,'').toUpperCase()
  const kinds=[...new Set(text.replace(/NUC(?:主机)?/g,'迷你主机').match(/迷你主机|显示器|键盘|鼠标|耳机|机箱|主板|显卡|路由器|水冷/g))]
  const models=text.match(/[A-Z0-9-]{18,}/g)?.filter(v=>/\d/.test(v) && /[A-Z]/.test(v))??[]
  const overview=kinds.length>=5 && /联名(?:系列|装备|定制|产品)|系列联名/.test(text)
  return {kinds,models,overview}
}

function seriesMember(a,b) {
  if (!b.hardware.overview || !sameSet(partyKeys(a.parties),partyKeys(b.parties)) ||
      !(Math.abs(Date.parse(a.date)-Date.parse(b.date))<=21*86400000) ||
      a.scene.market==='overseas' || b.scene.market==='overseas') return false
  const common=a.hardware.kinds.filter(t=>b.hardware.kinds.includes(t))
  return a.hardware.models.some(m=>b.hardware.models.includes(m)) ||
    common.length>=4 || common.length===3 && common.includes('迷你主机') && /联名系列/.test(a.text)
}

// 正文去掉链接、空白与标点后的可比形态：转载与末尾短链变化不该被当成两场。
const plainText = s => (s ?? '').normalize('NFKC')
  .replace(/[a-z0-9][a-z0-9-]*\.[a-z]{2,}(?:\/\S*)?/gi, '').replace(/[\s\p{P}\p{S}]+/gu, '')

// 同一天、同一主体，两篇正文去链后一致或一方完整包含另一方 → 同一场的重复报道。
function repostOf(a, b) {
  if (!a?.text || !b?.text || a.date !== b.date ||
      !sameSet(partyKeys(a.parties), partyKeys(b.parties))) return false
  const x = plainText(a.text), y = plainText(b.text)
  return x.length >= 12 && y.length >= 12 && (x === y || x.includes(y) || y.includes(x))
}

// 组内逐对确认，避免未知市场或缺波次的报道把两个不同场次串起来。
function clusterNew(resolved, decisions) {
  const groups = []
  const idxs = decisions.map((d, i) => d.decision === 'new' ? i : -1).filter(i => i >= 0)
  const activities=resolved.map(asActivity)
  for (const i of idxs) resolved[i].hardware=hardware(resolved[i])
  const order = u => [u.scene.market==='overseas' && u.scene.events?.some(e=>e.kind==='presale' && e.scope) && marketAreas(u.scene).length?2:u.hardware.overview?0:1, u.hardware.overview?20-u.hardware.kinds.length:20, u.base && u.canCreate!==false?0:1,
    u.scene.market==='unknown'?1:0, u.scene.events?.some(e=>e.kind==='sale')?0:1, u.scene.wave?0:1, u.scene.theme?0:1, u.url, u.fragmentId, u.version].join('|')
  for (const i of idxs.sort((a,b)=>order(resolved[a]).localeCompare(order(resolved[b])))) {
    // 有具体境外零售商、型号与预购证据的发售，和不同渠道已开售的系列单独成场。
    const u=resolved[i]
    const localPreorder=marketAreas(u.scene).length && u.scene.products?.some(p=>p.channel &&
      u.scene.marketEvidence.some(m=>m.scope.includes(p.channel)) &&
      u.scene.events?.some(e=>e.kind==='presale' && e.scope===p.name))
    const separate=g=>localPreorder && resolved[g[0]].hardware.overview && g.some(j=>
      resolved[j].scene.market==='unknown' && /开售/.test(resolved[j].text) &&
      resolved[j].scene.marketEvidence?.some(m=>/商城/.test(m.scope))) &&
      g.every(j=>resolved[j].scene.market!=='overseas' && !resolved[j].scene.products?.some(p=>u.scene.products.some(q=>q.name===p.name)))
    const matches=groups.filter(group=>{
      if (separate(group)) return false
      const anchor=seriesMember(resolved[i],resolved[group[0]]) || repostOf(resolved[i],resolved[group[0]])
      return group.every(j=>{
        const decision=matchActivity(resolved[i],activities[j]).decision
        return decision==='same' || anchor && decision==='ambiguous' && sameSet(partyKeys(resolved[i].parties),partyKeys(resolved[j].parties))
      })
    })
    if (matches.length===1) {
      const group=matches[0],hit=matchActivity(resolved[i],activities[group[0]]).hit
      if (seriesMember(resolved[i],resolved[group[0]])) hit.push('系列总览的硬件型号或品类组合')
      else if (repostOf(resolved[i],resolved[group[0]])) hit.push('同场重复报道（正文一致，仅链接差异）')
      decisions[i].hit=hit
      if (resolved[i].url!==resolved[group[0]].url) resolved[i].groupHit=hit
      group.push(i)
    } else if (matches.length || groups.some(g=>!separate(g) && g.some(j=>matchActivity(resolved[i],activities[j]).decision==='ambiguous' &&
        (sameSet(partyKeys(resolved[i].parties),partyKeys(resolved[j].parties)) ||
          possibleShortName(partyKeys(resolved[i].parties),partyKeys(resolved[j].parties)) ||
          partyKeys(resolved[i].parties).n===partyKeys(resolved[j].parties).n))) || groups.some(g=>groupStableKey(g.map(j=>resolved[j]))===groupStableKey([resolved[i]]))) {
      Object.assign(decisions[i],{decision:'ambiguous',reason:'同组合缺唯一同场依据',needsReview:['共同企划或商品依据']})
    } else groups.push([i])
  }
  return groups
}

// 同批的分场建议先按父活动聚类：只在一篇主题/波次缺失时并入证据更全的那场，
// 企划、波次或市场明确不同的仍各自成场，不因稳定键相同就合并。
function clusterSplit(resolved, decisions) {
  const groups = []
  const idxs = decisions.map((d, i) => d.decision === 'distinct' ? i : -1).filter(i => i >= 0)
  const order = u => [(u.scene.theme?.text ? 0 : 1) + (u.scene.products?.length ? 0 : 2),
    (u.parties?.length ?? 0) * -1, u.url, u.fragmentId, u.version].join('|')
  for (const i of idxs.sort((a, b) => order(resolved[a]).localeCompare(order(resolved[b])))) {
    const target = decisions[i].target
    const matches = groups.filter(g => g.target === target && g.idxs.every(j =>
      matchActivity(resolved[i], asActivity(resolved[j])).decision === 'same'))
    if (matches.length === 1) matches[0].idxs.push(i)
    else if (matches.length) Object.assign(decisions[i], { decision: 'ambiguous',
      reason: '同批分场候选无法唯一归属', needsReview: ['共同企划或商品依据'] })
    else groups.push({ target, idxs: [i] })
  }
  return groups
}

function snapshotBefore(act) {  return { url: act.url, brand: act.brand, ip_name: act.ip_name, region: act.region,
    start_date: act.start_date, end_date: act.end_date, theme: act.theme, wave: act.wave,
    products: act.products, title: act.title }
}

const KIND_OF = { same: 'append', distinct: 'split', ambiguous: 'hold', hold: 'hold', review_change: 'review_change' }

function collectChange(byKey, unit, d, index) {
  const decision = d.decision
  if (decision === 'unchanged' || decision === 'recheck') return  // 零增量 / 待核不产生可执行动作

  const kind = KIND_OF[decision]
  let key, target = d.target, activityKey = null, parent = null, before = null
  if (kind === 'split') {
    key = 'split:' + d.target + ':' + stableKey(unit)
    parent = d.target
    target = null
    const act = index.activities.get(d.target)
    before = act ? snapshotBefore(act) : null
  } else {
    const act = index.activities.get(d.target)
    if (act) { key = act.activity_key ?? 'legacy:' + act.collab_id; activityKey = act.activity_key ?? null; before = snapshotBefore(act) }
    else key = d.target != null ? 'legacy:' + d.target : 'hold:' + stableKey(unit)
    target = d.target
  }

  // 待核稿不能与同目标的 append 共用 basis，也不能贡献字段、商品或图片。
  if (kind === 'hold' && target != null) key = 'hold:' + key
  let change = byKey.get(key)
  if (!change) {
    change = { kind: null, actions: new Set(), target, key, activityKey, parent, before,
      sources: [], products: [], filled: {}, conflicts: [], basis: [], candidates: [], holdReason: null }
    byKey.set(key, change)
  }
  const rank = { review_change: 5, split: 4, create: 3, append: 2, hold: 1 }
  if (!change.kind || rank[kind] > rank[change.kind]) change.kind = kind

  if (kind === 'append') {
    const act = index.activities.get(d.target)
    const merged = mergeActivity(unit, act)
    change.sources.push(...merged.addedSources)
    for (const p of merged.addedProducts) change.products.push(p)
    Object.assign(change.filled, merged.filled)
    change.conflicts.push(...merged.conflicts)
  } else if (kind === 'split') {
    change.actions.add('split')
    if (!change.primary || primaryOrder(unit, change.primary) < 0) change.primary = unit
    for (const p of unit.scene?.products ?? []) change.products.push(productRecord(p, unit))
    change.conflicts.push(...(unit.scene?.conflicts ?? []))
    change.sources.push(sourceRef(unit))
  } else if (kind === 'review_change') {
    change.actions.add('review_change')
    change.conflicts.push(...(unit.scene?.conflicts ?? []).map(c => ({ text: c.text, refs: c.refs ?? [] })))
  } else if (kind === 'hold') {
    change.actions.add('hold')
    if (d.candidateIds?.length) change.candidates = [...new Set([...change.candidates, ...d.candidateIds])]
    if (d.reason) change.holdReason = d.reason
  }
  change.basis.push({ ...sourceRef(unit), docId: unit.docId, decision, hit: d.hit })
}

// 先选本场核实的一手稿，其他同场报道只补充各自有依据的事实，不依赖旧指纹的先后顺序。
// 主体更完整的一篇优先作主稿：简讯不得顶替完整报道，也不得把完整报道挤出计划。
function primaryOrder(a, b) {
  return Number(!!b.firstParty) - Number(!!a.firstParty) ||
    (b.parties?.length ?? 0) - (a.parties?.length ?? 0) ||
    Number(!!b.launched) - Number(!!a.launched) ||
    (a.date ?? '').localeCompare(b.date ?? '') || sourceKey(a).localeCompare(sourceKey(b))
}

function collectCreate(byKey, units) {
  const primary = units.filter(u => u.base && u.canCreate !== false).sort(primaryOrder)[0]
  const key = 'new:' + groupStableKey(units)
  let change = byKey.get(key)
  if (!change) {
    change = { kind: 'create', actions: new Set(['create']), target: null, key, activityKey: null,
      parent: null, before: null, sources: [], products: [], filled: {}, conflicts: [],
      basis: [], candidates: [], holdReason: null }
    byKey.set(key, change)
  }
  if (!primary) {
    change.kind = 'hold'
    change.actions = new Set(['hold'])
    change.holdReason = '同批新场缺已准入主记录依据，待核'
    for (const u of units) {
      change.sources.push(sourceRef(u))
      change.basis.push({ ...sourceRef(u), docId: u.docId, decision: 'new', hit: u.groupHit??[] })
    }
    return
  }
  change.primary = primary
  change.filled.theme = units.map(u => u.scene.theme?.text).find(Boolean)
  change.filled.wave = units.map(u => u.scene.wave).find(Boolean)
  change.filled.market = units.map(u => u.scene.market).find(m => m && m !== 'unknown')
  for (const u of units) {
    change.sources.push(sourceRef(u))
    for (const p of u.scene?.products ?? []) change.products.push(productRecord(p, u))
    change.conflicts.push(...(u.scene?.conflicts ?? []).map(c => ({ text: c.text, refs: c.refs ?? [] })))
    change.basis.push({ ...sourceRef(u), docId: u.docId, decision: 'new', hit: u.groupHit??[] })
  }
}

// 同批同一父活动的分场组合并为一条 split：主稿取企划与主体最全的一篇，其余只补来源、商品和冲突。
function collectSplit(byKey, units, target, index) {
  const key = 'split:' + target + ':' + groupStableKey(units)
  let change = byKey.get(key)
  if (!change) {
    const act = index.activities.get(target)
    change = { kind: 'split', actions: new Set(['split']), target: null, key, activityKey: null, parent: target,
      before: act ? snapshotBefore(act) : null, sources: [], products: [], filled: {}, conflicts: [],
      basis: [], candidates: [], holdReason: null }
    byKey.set(key, change)
  }
  const primary = units.filter(u => u.base).sort(splitPrimaryOrder)[0] ?? units[0]
  change.primary = primary
  change.filled.theme = units.map(u => u.scene.theme?.text).find(Boolean)
  change.filled.wave = units.map(u => u.scene.wave).find(Boolean)
  change.filled.market = units.map(u => u.scene.market).find(m => m && m !== 'unknown')
  for (const u of units) {
    change.sources.push(sourceRef(u))
    for (const p of u.scene?.products ?? []) change.products.push(productRecord(p, u))
    change.conflicts.push(...(u.scene?.conflicts ?? []))
    change.basis.push({ ...sourceRef(u), docId: u.docId, decision: 'distinct', hit: u.groupHit ?? [] })
  }
}

// 主稿要能独立撑起这一场：企划、主体完整度优先，其次一手官宣与发布动作。
function splitPrimaryOrder(a, b) {
  return Number(!!b.scene?.theme?.text) - Number(!!a.scene?.theme?.text) ||
    (b.parties?.length ?? 0) - (a.parties?.length ?? 0) || primaryOrder(a, b)
}

// 顺序无关的收尾：来源按版本去重、商品按名合并、冲突暂停日期、重算 append 动作。
function resolveChange(change) {
  change.sources = uniqueSources(change.sources)
  change.products = mergeProductList(change.products)
  change.conflicts = dedup(change.conflicts, c => (c.text ?? '') + '#' + (c.refs ?? []).join(','))
  change.basis = uniqueSources(change.basis)
  if (change.primary) {
    const { primary: u, filled } = change
    delete change.primary
    filled.url = u.url
    filled.pub_date = u.date
    filled.theme ??= u.scene.theme?.text
    filled.wave ??= u.scene.wave
    filled.market ??= u.scene.market
    for (const k of ['title','brand','ip_name','region','start_date','end_date','source','category'])
      filled[k] = u.base?.[k]
    // 来源、审核引文和操作日志都指向同一个版本和片段。
    const first = sourceKey(u)
    for (const rows of [change.sources, change.basis]) {
      const i = rows.findIndex(s => sourceKey(s) === first)
      if (i > 0) rows.unshift(...rows.splice(i, 1))
    }
  }
  for (const k of Object.keys(change.filled)) if (change.filled[k] == null || change.filled[k] === '') delete change.filled[k]
  // 官方延期/更正冲突 → 暂停日期补入，保留历史值与延期依据，不虚构新日期。
  if (conflictPausesDate(change.conflicts)) {
    delete change.filled.start_date
    delete change.filled.end_date
    change.paused = { dates: true, reason: '延期或更正冲突，暂停日期补入' }
  }
  if (change.kind === 'append') {
    const acts = new Set(change.actions)
    if (change.sources.length) acts.add('append_source')
    if (change.products.length) acts.add('append_product')
    if (Object.keys(change.filled).length) acts.add('fill_field')
    change.actions = acts
  }
  change.actions = [...change.actions]
  return change
}

export function planActivities(incoming, snapshot, { now, batch } = {}) {
  const index = buildCandidateIndex(snapshot)
  const resolved = incoming.map(unit => {
    const parties = resolveParties(unit.scene, index)
    let base = unit.base
    if (base) {
      const brand = base.brand ? index.canonicalName(base.brand, 'brand') : base.brand
      const character = base.ip_name && parties.some(p => p.role === 'character' && entityKey(p.name) === entityKey(base.ip_name))
      const ip_name = base.ip_name && !character ? index.canonicalName(base.ip_name, 'ip') : base.ip_name
      if (brand !== base.brand || ip_name !== base.ip_name) base = { ...base, brand, ip_name }
    }
    return { ...unit, parties, base }
  })

  // 1. 逐 unit 决策。
  const decisions = resolved.map(unit => decide(unit, index))

  // 2. 同批分场建议按父活动聚类后再逐组生成一条 split（同 new 组一样只建一次）。
  const splitGroups = clusterSplit(resolved, decisions)

  // 3. 同批 new 单元聚类（同场合并为一个 create，独立市场/波次分离）。
  const groups = clusterNew(resolved, decisions)

  // 同场来源确定后再核对互证和撤回。缺少企划名的同波简讯也不能绕开已经核实的撤回。
  const withdrawn = resolved.filter(u => u.withdrawal)
  if (withdrawn.length || resolved.some(u => u.peer)) {
    const appends = Map.groupBy(decisions.keys().filter(i => decisions[i].decision === 'same'),
      i => 'append:' + decisions[i].target)
    const hold = (i, reason) => Object.assign(decisions[i], { decision: 'hold', reason, needsReview: [reason] })
    for (const group of [...groups, ...splitGroups.map(g => g.idxs), ...appends.values()]) {
      const keys = new Set(group.map(i => sourceKey(resolved[i])))
      for (const i of group) {
        const peer = resolved[i].peer
        if (peer && !keys.has(sourceKey(peer))) hold(i, '互证来源未匹配到同一场')
      }
      const active = group.filter(i => decisions[i].decision !== 'hold')
      const paused = withdrawn.some(u => {
        if (active.some(i => resolved[i] === u)) return true
        const matches = active.map(i => matchActivity(u, asActivity(resolved[i])).decision)
        return matches.includes('same') && !matches.includes('distinct')
      })
      if (paused) for (const i of active) hold(i, '同场原文明确否认或撤回，暂停本场')
    }
  }

  // 4. 构建 changes：new 与分场各自成组，其余逐条 collect。
  const changesByKey = new Map()
  for (let i = 0; i < resolved.length; i++) {
    if (['new', 'distinct'].includes(decisions[i].decision)) continue
    collectChange(changesByKey, resolved[i], decisions[i], index)
  }
  for (const group of groups) {
    const units = group.filter(i => decisions[i].decision === 'new').map(i => resolved[i])
    if (units.length) collectCreate(changesByKey, units)
  }
  for (const { target, idxs } of splitGroups) {
    // 被撤回或互证失败暂停的单元已改判 hold，只能按新结论单独隔离，不再进分场组。
    const units = idxs.filter(i => decisions[i].decision === 'distinct').map(i => resolved[i])
    if (units.length) collectSplit(changesByKey, units, target, index)
  }
  const changes = [...changesByKey.values()].map(resolveChange)

  // 4. 构建 matches（每 unit 一条，可回查候选/目标/结论/依据）。
  const matches = resolved.map((unit, i) => {
    const d = decisions[i]
    return {
      doc: { url: unit.url, docId: unit.docId, version: unit.version, fragmentId: unit.fragmentId },
      input: { participants: unit.parties.map(p => ({ name: p.name, role: p.role, entity_id: p.entity_id })),
        theme: unit.scene?.theme?.text ?? null, wave: unit.scene?.wave ?? null, market: unit.scene?.market ?? null },
      candidates: d.candidates,
      decision: d.decision, target: d.target, hit: d.hit, conflicts: d.conflicts, needsReview: d.needsReview,
      admitted: unit.admitted, skipReason: unit.skipReason ?? null,
      ...(d.candidateIds ? { candidateIds: d.candidateIds } : {}),
    }
  })

  return { batch: batch ?? null, now: now ?? null, matches, changes }
}

function dedup(list, key) {
  const seen = new Set(), out = []
  for (const x of list) { const k = key(x); if (!seen.has(k)) { seen.add(k); out.push(x) } }
  return out
}
