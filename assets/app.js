/* 联名速递 · 应用逻辑
   数据层：全量分页拉取 collabs → 客户端筛选/排序/搜索。
   这样既修掉了旧版 .limit(100) 的静默截断，也让新列（start_date 等）缺失时能自动降级。 */
'use strict'

/* ===================== 常量 ===================== */
const CATS = [
  { k: 'toy',     label: '潮玩卡通', c: '#e62e6b', c1: '#ff3d7f', c2: '#7a45e8', target: 40, glyph: 'plush' },
  { k: 'anime',   label: '动漫',     c: '#7a45e8', c1: '#7a45e8', c2: '#2e93d6', target: 45, glyph: 'mask' },
  { k: 'game',    label: '游戏',     c: '#2e93d6', c1: '#2e93d6', c2: '#1fa86b', target: 45, glyph: 'pad' },
  { k: 'food',    label: '茶饮餐饮', c: '#e07a00', c1: '#e07a00', c2: '#e62e6b', target: 35, glyph: 'cup' },
  { k: 'beauty',  label: '美妆个护', c: '#f0453a', c1: '#f0453a', c2: '#ff3d7f', target: 18, glyph: 'lip' },
  { k: 'fashion', label: '服饰运动', c: '#1fa86b', c1: '#1fa86b', c2: '#a67c00', target: 18, glyph: 'tee' },
  { k: 'culture', label: '文创艺术', c: '#0e8f86', c1: '#0e8f86', c2: '#4c5fd5', target: 20, glyph: 'book' },
  { k: 'lux',     label: '奢品珠宝', c: '#a67c00', c1: '#c99a1e', c2: '#2a1720', target: 10, glyph: 'bag' },
  { k: 'life',    label: '家居数码', c: '#4c5fd5', c1: '#4c5fd5', c2: '#0e8f86', target: 18, glyph: 'dev' },
  { k: 'other',   label: '其他',     c: '#8b7268', c1: '#a89086', c2: '#4a3a44', target: 0,  glyph: 'box' },
]
const CATMAP = Object.fromEntries(CATS.map((c) => [c.k, c]))
const TRACKS = [
  { k: 'food', label: '茶饮餐饮' }, { k: 'toy', label: '潮玩谷子' }, { k: 'beauty', label: '美妆个护' },
  { k: 'fashion', label: '服饰运动' }, { k: 'lux', label: '奢品珠宝' }, { k: 'culture', label: '文创艺术' },
  { k: 'life', label: '家居数码' },
]
const TRACKMAP = Object.fromEntries(TRACKS.map((t) => [t.k, t.label]))
const PATS = ['dots', 'stripes', 'grid', 'rays', 'waves', 'check', 'confetti', 'rings']
const STATUS = {
  upcoming: { label: '即将开售', c: 'var(--grape)' },
  live:     { label: '进行中',   c: 'var(--matcha)' },
  ending:   { label: '最后 3 天', c: 'var(--chili)' },
  ended:    { label: '已结束',   c: 'var(--faint)' },
  gone:     { label: '已结束（推定）', c: 'var(--faint)' },
  unknown:  { label: '日期待补', c: 'var(--amber)' },
}
// 原文没写结束日 ≠ 长期有效（实测 230 条里只有 2 条抽到了结束日）。超过这个天数还没结束日的，按「已结束（推定）」处理，
// 不写进数据库、只在展示层判定；改这个数就改这一处。
const ASSUME_ENDED_DAYS = 45
const GLYPHS = {
  cup: '<path d="M18 26h44l-5 52a8 8 0 0 1-8 7H31a8 8 0 0 1-8-7z"/><path d="M62 34h10a10 10 0 0 1 0 20h-8"/><path d="M24 18c4-6 10-6 14 0M40 14c4-6 10-6 14 0" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round"/>',
  plush: '<circle cx="40" cy="46" r="26"/><circle cx="20" cy="22" r="11"/><circle cx="60" cy="22" r="11"/><circle cx="32" cy="42" r="3.6" fill="#000" opacity=".35"/><circle cx="48" cy="42" r="3.6" fill="#000" opacity=".35"/><path d="M34 54q6 6 12 0" fill="none" stroke="#000" stroke-opacity=".35" stroke-width="3.4" stroke-linecap="round"/>',
  pad: '<rect x="10" y="28" width="60" height="34" rx="17"/><circle cx="26" cy="45" r="4" fill="#000" opacity=".3"/><path d="M22 45h8M26 41v8" stroke="#000" stroke-opacity=".3" stroke-width="3"/><circle cx="54" cy="41" r="3.4" fill="#000" opacity=".3"/><circle cx="60" cy="48" r="3.4" fill="#000" opacity=".3"/>',
  mask: '<path d="M40 10l9 20 22 3-16 15 4 22-19-11-19 11 4-22L9 33l22-3z"/>',
  lip: '<rect x="30" y="42" width="20" height="38" rx="5"/><path d="M32 42V22l16-10v30z"/><rect x="27" y="38" width="26" height="7" rx="3"/>',
  tee: '<path d="M28 16l-18 10 8 14 8-4v44h28V36l8 4 8-14-18-10-8 6h-8z"/>',
  bag: '<rect x="14" y="30" width="52" height="46" rx="8"/><path d="M28 30V22a12 12 0 0 1 24 0v8" fill="none" stroke="currentColor" stroke-width="6"/><circle cx="40" cy="52" r="5" fill="#000" opacity=".28"/>',
  book: '<path d="M12 18h22a8 8 0 0 1 8 8v48a8 8 0 0 0-8-8H12z"/><path d="M68 18H46a8 8 0 0 0-8 8v48a8 8 0 0 1 8-8h22z" opacity=".72"/>',
  dev: '<rect x="22" y="10" width="36" height="70" rx="8"/><rect x="27" y="18" width="26" height="48" rx="3" fill="#000" opacity=".26"/><circle cx="40" cy="72" r="3.4" fill="#000" opacity=".3"/>',
  box: '<path d="M40 10l30 16v38L40 80 10 64V26z"/><path d="M10 26l30 16 30-16M40 42v38" fill="none" stroke="#000" stroke-opacity=".24" stroke-width="3.4"/>',
}
const CONTRIB_SEED = [
  { name: '谷子猎人小满', note: '门店物料 · 区域限定', pts: 128 },
  { name: 'chiikawa 收集册', note: '日系治愈 IP 爆料', pts: 96 },
  { name: '奶茶不加冰', note: '茶饮联名首发', pts: 74 },
  { name: '吧唧摆阵中', note: '漫展现场情报', pts: 51 },
  { name: '拆盒手速选手', note: '潮玩上新核对', pts: 33 },
]

/* ===================== 工具 ===================== */
const $ = (s, r = document) => r.querySelector(s)
const $$ = (s, r = document) => [...r.querySelectorAll(s)]
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const pad2 = (n) => String(n).padStart(2, '0')
function todayStr() { const d = new Date(); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}` }
function dstr(d) { return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}` }
function parseD(s) { if (!s) return null; const m = String(s).slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null }
function dayDiff(a, b) { return Math.round((parseD(a) - parseD(b)) / 86400000) }
function addDays(s, n) { const d = parseD(s); d.setDate(d.getDate() + n); return dstr(d) }
function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) } return Math.abs(h) }
function fmtMD(s) { const d = parseD(s); return d ? `${d.getMonth() + 1}.${pad2(d.getDate())}` : '—' }
function fmtCN(s) { const d = parseD(s); return d ? `${d.getFullYear()} 年 ${d.getMonth() + 1} 月 ${d.getDate()} 日` : '—' }
const icon = (n, cls = '') => `<svg class="${cls}" aria-hidden="true"><use href="#i-${n}"/></svg>`

// 判断 ip_name 是否是可展示的有效 IP：拆词 bug 会产出「款 / 机 / 礼盒 / ...」这类后缀或单字，这些不该当 IP 展示
const IP_SUFFIX_RE = /^(款|机|礼盒|礼包|周边|系列|单品|套餐|同款|新品|上新|限定|版本|套装|款型|发售|开售|上市)$/
function validIp(ip) {
  const s = (ip || '').trim()
  if (!s || s.length === 1) return false
  if (/^[.…·]+$/.test(s)) return false
  if (IP_SUFFIX_RE.test(s)) return false
  return true
}

// 排序分层（0 最前 → 3 最后）：女性向热门 > 其它年轻人热门 > 中性 > 冷门 / 中年男性向。
// 判断顺序：女性向 > 热门 > 冷门，避免「泡泡玛特×某政务号」「合肥轨道×一人之下」这类被误压。
const GIRL_IP_RE = /(chiikawa|吉伊卡哇|三丽鸥|hello ?kitty|库洛米|美乐蒂|布丁狗|大耳狗|肉桂狗|泡泡玛特|labubu|skullpanda|dimoo|molly|hirono|小甜豆|the monsters|线条小狗|loopy|黄油小熊|卡皮巴拉|水豚|mofusand|猫福珊迪|森贝儿|角落生物|轻松熊|rilakkuma|星黛露|玲娜贝儿|达菲|雪莉玫|杰拉多尼|可琦安|魔卡少女樱|百变小樱|犬夜叉|名侦探柯南|柯南|初音未来|恋与深空|光与夜之恋|未定事件簿|时空中的绘旅人|食物语|食之契约|世界之外|闪耀暖暖|无限暖暖|奇迹暖暖|以闪亮之名|代号鸢|如鸢|偶像梦幻祭|扭曲仙境|催眠麦克风|刀剑乱舞|碧蓝航线|赛马娘|世界计划|偶像大师|公主连结|天官赐福|魔道祖师|狐妖小红娘|时光代理人|罗小黑|非人哉|一人之下|斩神|斗罗大陆|斗破苍穹|全职高手|宝可梦|皮卡丘|迪士尼|吉卜力|龙猫|千与千寻|哈尔|芭比|哆啦a梦|蜡笔小新|樱桃小丸子|海绵宝宝|史努比|carebears|line ?friends|小黄人|疯狂动物城|星之卡比|姆明)/i
// 女性向品类词（按标题/品牌命中）。刻意不收「手办/盲盒/扭蛋/毛绒」——那类词在授权周边上新里满地都是，会把整批周边顶到最前。
const GIRL_CAT_RE = /(谷子|吧唧|立牌|小卡|痛包|美妆|彩妆|口红|唇釉|眼影|香水|香氛|护肤|面膜|美甲|穿戴甲|手账|贴纸|饰品|项链|手链|耳环|发饰|奶茶|拿铁|蛋糕|甜品|烘焙|下午茶|巧克力|冰淇淋|洛丽塔|JK)/
const HOT_IP_RE = /(原神|王者荣耀|崩坏|绝区零|明日方舟|英雄联盟|无畏契约|鹅鸭杀|恋与深空|如鸢|光遇|剑来|影之刃|鸣潮|第五人格|蛋仔派对|火影|海贼王|jojo|一人之下|时光代理人|天官赐福|狐妖小红娘|间谍过家家|进击的巨人|葬送的芙莉莲|芙莉莲|新世纪福音战士|eva|名侦探柯南|初音未来|奥特曼|假面骑士|哈利波特|霍格沃茨|吉卜力|龙猫|千与千寻|哈尔|咒术回战|鬼灭之刃|宝可梦|迪士尼|米奇|唐老鸭|漫威|复仇者|蜘蛛侠|钢铁侠|星球大战|星战|芭比|哆啦a梦|蜡笔小新|樱桃小丸子|chiikawa|吉伊卡哇|海绵宝宝|三丽鸥|泡泡玛特|labubu|the monsters|史努比|hellokitty|carebears|line ?friends|小黄人|神偷奶爸|疯狂动物城|星之卡比|马里奥|索尼克|芝麻街|姆明)/i
const LOW_IP_RE = /(航展|白酒|茅台|五粮液|酒业|酒类|展会|博览会|政务|纪念币|纪念钞|银行|保险|地产|军工|航空展|南方\+|汽车|轿车|越野|摩托|重卡|轮胎|柴油|工程机械|挖掘机|显卡|主板|内存|硬盘|散热器|机箱|电竞椅|体育|足球|篮球|世界杯|奥运|高尔夫|钓鱼|钓具|剃须|男装|证券|基金|理财|烟草|香烟|保健品)/
function ipHeat(it) {
  const s = `${it.ip || ''} ${it.brand || ''} ${it.title || ''}`
  if (GIRL_IP_RE.test(s) || GIRL_CAT_RE.test(s)) return 0
  if (HOT_IP_RE.test(s)) return 1
  if (LOW_IP_RE.test(s)) return 3
  return 2
}

// 「为你推荐」= 新鲜度 + 年轻人偏好 加权打分（不是硬分层）。
// 以前是「热度分档 → 档内才比日期」，结果三个月前的女性向条目能压过昨天刚官宣的中性条目；
// 现在两者加权：新的尽量靠前，年轻人喜欢的也靠前，但热度再高也顶不动一条真正的新消息。
// 调权重只改这三张表，别改回硬分层。
const HEAT_PTS = [30, 20, 0, -15]           // 对应 ipHeat 的 0/1/2/3
const URGENCY_PTS = 8                       // 即将开售 / 最后 3 天：信息价值高，但不盖过新鲜度
function recencyPts(it) {
  if (!it.pubDate) return 0
  const days = dayDiff(todayStr(), it.pubDate)
  if (days <= 3) return 100
  if (days <= 7) return 85
  if (days <= 14) return 70
  if (days <= 30) return 55
  if (days <= 60) return 35
  if (days <= 90) return 15
  return 0
}
function youngScore(it) {
  const urgency = it.status === 'upcoming' || it.status === 'ending' ? URGENCY_PTS : 0
  return recencyPts(it) + HEAT_PTS[ipHeat(it)] + urgency
}

/* ===================== 权限：站长口令 ===================== */
// 带 ?admin=<口令> 才显示后台能力（采集台 / 收藏夹 / 爆料 / 删除 / 补全）。
// 这是「软门槛」：前端源码对访客可见，口令只能挡住普通访客、不是真安全；真要鉴权得上云服务登录。
// 想换口令，改下面这个常量即可（例如改成 ?admin=mysecret）。
const ADMIN_KEY = 'lm2026'
const isAdmin = new URLSearchParams(location.search).get('admin') === ADMIN_KEY
document.body.dataset.admin = isAdmin ? '1' : '0'

/* ===================== 状态 ===================== */
const LS = 'lianming.radar.v1'
const PREFS_VER = 2 // 默认偏好版本：改动「默认紧凑 + 默认国内」时 +1，老用户存量偏好一次性迁移
const state = {
  view: 'radar',
  q: '', cat: 'all', track: 'all', status: 'all', region: 'cn', window: 'active', sort: 'young',
  density: 'compact', theme: 'day',
  items: [], loading: true, error: null, truncated: false, preview: false,
  page: 1, perPage: 24,
  favs: [], favOrder: [], reminders: {}, leads: [], leadDone: [], subs: [], contrib: [],
  views: [], keywords: [], leadDays: 3, swEnding: true, swFavOnly: false,
  drawerId: null, drawerEdit: false, modal: null,
  calMonth: null, calDay: null,
  sourceHealth: {},
  loadedAt: null,
}

function persist() {
  try {
    localStorage.setItem(LS, JSON.stringify({
      theme: state.theme, density: state.density, favs: state.favs, favOrder: state.favOrder,
      reminders: state.reminders, leads: state.leads, leadDone: state.leadDone, subs: state.subs, contrib: state.contrib,
      views: state.views, keywords: state.keywords, leadDays: state.leadDays,
      swEnding: state.swEnding, swFavOnly: state.swFavOnly,
      overrides: state.overrides || {}, deleted: state.deleted || [], extra: state.extra || [],
      changeBase: state.changeBase || {},
      cat: state.cat, track: state.track, status: state.status, region: state.region,
      window: state.window, sort: state.sort, prefsVer: PREFS_VER,
    }))
  } catch (e) { /* 隐私模式下 localStorage 不可用，功能降级为不持久化 */ }
}
function restore() {
  try {
    const raw = localStorage.getItem(LS)
    if (!raw) return
    const s = JSON.parse(raw)
    Object.assign(state, {
      theme: s.theme || 'day', density: s.density || 'compact', favs: s.favs || [], favOrder: s.favOrder || [],
      reminders: s.reminders || {}, leads: s.leads || [], leadDone: s.leadDone || [], subs: s.subs || [], contrib: s.contrib || [],
      views: s.views || [], keywords: s.keywords || [], leadDays: s.leadDays ?? 3,
      swEnding: s.swEnding !== false, swFavOnly: !!s.swFavOnly,
      overrides: s.overrides || {}, deleted: s.deleted || [], extra: s.extra || [],
      changeBase: s.changeBase || {},
      cat: s.cat || 'all', track: s.track || 'all', status: s.status || 'all',
      region: s.region || 'cn', window: s.window || 'active', sort: s.sort === 'ending' ? 'young' : (s.sort || 'young'),
    })
    // 2026-12-09 默认改成「紧凑 + 国内」：老用户浏览器里存的是旧默认值，靠版本号一次性迁移
    if (s.prefsVer !== PREFS_VER) { state.density = 'compact'; state.region = 'cn'; persist() }
  } catch (e) { /* 损坏的本地数据直接忽略 */ }
}

/* ===================== 数据加载 ===================== */
const CLOUD_CFG = {
  endpoint: 'https://lianming.app.workbuddy.host',
  publishableKey: 'wbpk_xJcfplAzA3ksc3kOcjhCiz_skTBoN3RjKP4OxECxFEmspRn7G2wpQSF',
}
function isPreviewMode() {
  const p = new URLSearchParams(location.search)
  return location.protocol === 'file:' || p.has('preview') || typeof WorkBuddyCloud === 'undefined'
}

async function fetchCloudRows() {
  const cloud = WorkBuddyCloud.createWorkBuddyCloud(CLOUD_CFG)
  const PAGE = 200
  let from = 0, out = [], guard = 0
  for (;;) {
    let res = await cloud.database.from('collabs').select('*')
      .order('pub_date', { ascending: false, nullsFirst: false })
      .range(from, from + PAGE - 1)
    // 个别 SDK 版本不支持 range：首次失败就退回单次大 limit，并标记可能截断
    if (res.error && from === 0) {
      res = await cloud.database.from('collabs').select('*')
        .order('pub_date', { ascending: false, nullsFirst: false }).limit(2000)
      if (res.error) throw new Error(res.error.message || JSON.stringify(res.error))
      const rows = res.data || []
      return { rows, truncated: rows.length >= 2000 }
    }
    if (res.error) throw new Error(res.error.message || JSON.stringify(res.error))
    const rows = res.data || []
    out = out.concat(rows)
    guard++
    if (rows.length < PAGE || guard > 40) break
    from += PAGE
  }
  return { rows: out, truncated: false }
}

async function loadData() {
  state.loading = true; state.error = null
  renderGrid()
  try {
    let rows
    if (isPreviewMode()) {
      state.preview = true
      rows = (window.PREVIEW_ROWS || []).slice()
      seedReviewLeads()
      await new Promise((r) => setTimeout(r, 420)) // 让骨架屏可见，避免闪烁
    } else {
      const r = await fetchCloudRows()
      rows = r.rows
      state.truncated = r.truncated
    }
    exportRows = new Map(state.preview ? [] : rows.map(r => [String(r.id), r]))
    state.items = rows.map(normalize).filter(Boolean)
    applyLocalMutations()
    state.loading = false
    state.loadedAt = new Date()
    buildSourceHealth()
    renderAll()
  } catch (e) {
    state.loading = false
    state.error = String(e && e.message ? e.message : e)
    renderAll()
  }
}

/* 归一化：兼容旧表（无 start_date 等列）与新表 */
function normalize(r, i) {
  if (!r || !r.title) return null
  const id = String(r.id != null ? r.id : (r.url || r.title) + '#' + i)
  const pub = r.pub_date ? String(r.pub_date).slice(0, 10) : (r.date ? String(r.date).slice(0, 10) : null)
  const start = r.start_date ? String(r.start_date).slice(0, 10) : null
  const end = r.end_date ? String(r.end_date).slice(0, 10) : null
  const cat = CATMAP[r.category] ? r.category : 'other'
  const brand = (r.brand || '').trim()
  const ip = (r.ip_name || '').trim()
  const h = hash(id + r.title)
  const meta = CATMAP[cat]
  const track = r.brand_track || guessTrack(brand, r.title)
  // 授权动态（只有 IP、无品牌方）vs 联名（品牌×IP 双方都有）
  const ctype = r.collab_type || (brand ? 'collab' : 'licensing')
  const it = {
    id, title: String(r.title).trim(), brand, ip, product: r.product || '',
    url: r.url || '', source: r.source || '', pubDate: pub,
    createdAt: r.created_at || null, cat, track, ctype,
    region: r.region === 'overseas' ? 'overseas' : 'cn',
    start, end, phase: r.phase || '', dateSource: r.date_source || '',
    alsoUrls: parseArr(r.also_urls), alsoSources: parseArr(r.also_sources),
    cities: parseArr(r.cities), channels: parseArr(r.channels),
    regionScope: r.region_scope || '',
    image: r.image_url || '',
    seed: h, c1: meta.c1, c2: meta.c2, pat: PATS[h % PATS.length], glyph: pickGlyph(cat, r.title),
    local: !!r._local,
  }
  it.status = computeStatus(it)
  it.missing = missingFields(it)
  it.completeness = Math.round(((6 - it.missing.length) / 6) * 100)
  return it
}
function parseArr(v) {
  if (!v) return []
  if (Array.isArray(v)) return v
  try { const p = JSON.parse(v); return Array.isArray(p) ? p : [] } catch (e) { return [] }
}
function guessTrack(brand, title) {
  const t = `${brand} ${title}`
  if (/瑞幸|喜茶|奈雪|霸王茶姬|茶百道|古茗|沪上阿姨|蜜雪|库迪|MANNER|星巴克|Tims|麦当劳|肯德基|必胜客|汉堡王|塔斯汀|好利来|寿司郎|茉酸奶|茉莉奶白|爷爷不泡茶|金典|伊利|百事|可口可乐|农夫山泉|旺旺|Peets|M Stand/.test(t)) return 'food'
  if (/泡泡玛特|名创优品|卡游|TOP TOY|布鲁可|52TOYS|酷乐潮玩|万代|三丽鸥|chiikawa|线条小狗|Loopy/.test(t)) return 'toy'
  if (/丝芙兰|屈臣氏|完美日记|花西子|橘朵|珂拉琪|观夏|野兽派|舒客/.test(t)) return 'beauty'
  if (/优衣库|UR|太平鸟|安踏|李宁|Nike|adidas|CLOT|VEJA|波司登|蕉内|Ubras/.test(t)) return 'fashion'
  if (/周大福|宝珀|GUCCI|DIOR|LV|COACH|施华洛世奇|潘多拉/.test(t)) return 'lux'
  if (/晨光|得力|广博|故宫|敦煌|陕历博|中国邮政|人美社|丰子恺|单向空间|茑屋/.test(t)) return 'culture'
  if (/华为|小米|一加|索尼|任天堂|CASETiFY|网易云|宜家|摩飞|戴森|TANITA|Fender|上海交通卡/.test(t)) return 'life'
  return ''
}
function pickGlyph(cat, title) {
  const t = String(title || '')
  if (/手办|毛绒|公仔|盲盒|扭蛋|一番赏|玩偶|搪胶/.test(t)) return 'plush'
  if (/卡牌|卡池|卡包|吧唧|徽章|立牌|小卡|闪卡/.test(t)) return 'box'
  if (/口红|唇釉|眼影|香水|面膜|护肤|彩妆|浴球/.test(t)) return 'lip'
  if (/鞋|T恤|卫衣|外套|裙|裤|包|帽/.test(t)) return 'tee'
  if (/笔|文具|手账|日历|书|绘本|画册|唱片/.test(t)) return 'book'
  if (/手机|耳机|手柄|键盘|体温计|吉他|交通卡|数据线|音箱|相机/.test(t)) return 'dev'
  if (/奶茶|咖啡|拿铁|蛋糕|汉堡|套餐|杯面|下午茶/.test(t)) return 'cup'
  return CATMAP[cat].glyph
}
function computeStatus(it) {
  const t = todayStr()
  if (it.start && it.start > t) return 'upcoming'
  if (it.end && it.end < t) return 'ended'
  if (it.end && dayDiff(it.end, t) <= 3) return 'ending'
  if (it.end) return 'live'
  // 官方还在预告（phase=upcoming）的优先，不能因为官宣久就推定已结束
  if (it.phase === 'upcoming') return 'upcoming'
  // 没有结束日：原文没写，不代表长期有效。按开始日（没开始日就用官宣日）算日龄，过久就推定已结束
  const ref = it.start || it.pubDate
  if (!ref) return 'unknown'
  if (dayDiff(t, ref) > ASSUME_ENDED_DAYS) return 'gone'
  return 'live'
}
function missingFields(it) {
  const m = []
  if (!it.brand) m.push('品牌')
  if (!it.ip) m.push('IP 名')
  if (!it.pubDate) m.push('官宣日')
  if (!it.start) m.push('开始日')
  if (!it.end) m.push('结束日')
  if (!it.product) m.push('商品')
  return m
}
/* 本地增删改叠加在云端数据之上：站长补全 / 采纳爆料 / 删除都先落本地，可导出回灌 */
function applyLocalMutations() {
  const ov = state.overrides || {}
  const del = new Set(state.deleted || [])
  state.items = state.items.filter((it) => !del.has(it.id))
  for (const it of state.items) {
    if (ov[it.id]) Object.assign(it, ov[it.id])
    if (ov[it.id]) { it.status = computeStatus(it); it.missing = missingFields(it); it.completeness = Math.round(((6 - it.missing.length) / 6) * 100) }
  }
  for (const raw of state.extra || []) {
    const it = normalize(raw, state.items.length)
    if (it && !state.items.some((x) => x.id === it.id)) state.items.unshift(it)
  }
}

/* ===================== 筛选 / 排序 ===================== */
function inWindow(it, w) {
  if (w === 'all') return true
  const t = todayStr()
  if (w === 'active') {
    if (it.status === 'ended') return false
    // 推定已结束的保留展示（打标签 + 排序靠后），不默认隐藏——用户明确要求看得到记录
    if (it.status === 'gone') return true
    if (it.start || it.end) return true
    return !!it.pubDate && dayDiff(t, it.pubDate) <= 45
  }
  const since = addDays(t, -parseInt(w, 10))
  return !it.pubDate || it.pubDate >= since
}
function matches(it) {
  if (state.cat !== 'all' && it.cat !== state.cat) return false
  if (state.track !== 'all' && it.track !== state.track) return false
  if (state.region !== 'all' && it.region !== state.region) return false
  if (state.status !== 'all') {
    if (state.status === 'unknown' ? it.status !== 'unknown' : it.status !== state.status) return false
  }
  if (!inWindow(it, state.window)) return false
  const q = state.q.trim().toLowerCase()
  if (q) {
    const hay = `${it.title} ${it.brand} ${it.ip} ${it.product} ${it.source} ${it.cities.join(' ')} ${TRACKMAP[it.track] || ''} ${CATMAP[it.cat].label}`.toLowerCase()
    if (!hay.includes(q)) return false
  }
  return true
}
function ipFrequency() {
  const m = {}
  for (const it of state.items) if (it.ip) m[it.ip] = (m[it.ip] || 0) + 1
  return m
}
function filtered() {
  const list = state.items.filter(matches)
  const freq = ipFrequency()
  const t = todayStr()
  const cmp = {
    ending: (a, b) => {
      const ae = a.end ? dayDiff(a.end, t) : 99999
      const be = b.end ? dayDiff(b.end, t) : 99999
      if (ae !== be) return ae - be
      return (b.pubDate || '').localeCompare(a.pubDate || '')
    },
    newest: (a, b) => (b.pubDate || '').localeCompare(a.pubDate || '') || (b.createdAt || '').localeCompare(a.createdAt || ''),
    start: (a, b) => {
      const au = a.status === 'upcoming' ? 0 : 1, bu = b.status === 'upcoming' ? 0 : 1
      if (au !== bu) return au - bu
      const as = a.start ? dayDiff(a.start, t) : 99999, bs = b.start ? dayDiff(b.start, t) : 99999
      return as - bs || (b.pubDate || '').localeCompare(a.pubDate || '')
    },
    ipfreq: (a, b) => (freq[b.ip] || 0) - (freq[a.ip] || 0) || (b.pubDate || '').localeCompare(a.pubDate || ''),
    az: (a, b) => (a.brand || a.title).localeCompare(b.brand || b.title, 'zh-Hans-CN'),
  }
  const base = cmp[state.sort] || cmp.newest
  // 排序优先级：未结束 > 已结束（确认或推定）> 缺 IP 联名 > 授权动态（只有 IP、无品牌方）
  const expired = (it) => (it.status === 'ended' || it.status === 'gone' ? 1 : 0)
  const quality = (it) => (it.ctype === 'licensing' ? 2 : (validIp(it.ip) ? 0 : 1))
  // 「为你推荐」走加权分（新鲜度 + 年轻人偏好）；其它排序是用户明确选的，按其语义纯排，不再被热度分档打乱
  const tail = state.sort === 'young'
    ? (a, b) => youngScore(b) - youngScore(a) || (b.pubDate || '').localeCompare(a.pubDate || '')
    : base
  return list.sort((a, b) => expired(a) - expired(b) || quality(a) - quality(b) || tail(a, b))
}

/* ===================== 封面 ===================== */
function coverHTML(it, extraClass = '') {
  const isLic = it.ctype === 'licensing'
  const b = it.brand || '联名'
  const ipn = validIp(it.ip) ? it.ip : ''
  const img = it.image
    ? `<img class="cimg" src="${esc(it.image)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">`
    : ''
  // 授权动态：左上显示 IP 名 + 灰色「授权动态」标签，右下不显示「×」（无对家品牌）
  const top = isLic
    ? `<div class="top"><span class="bname">${esc(it.ip || '授权动态')}</span><span class="catpill lic">授权动态</span></div>`
    : `<div class="top"><span class="bname">${esc(b)}</span><span class="catpill">${esc(CATMAP[it.cat].label)}</span></div>`
  const bottom = !isLic && ipn
    ? `<div class="bottom"><span class="xmark">×</span><div class="ipname">${esc(ipn)}</div></div>`
    : ''
  return `<div class="cover ${extraClass}${isLic ? ' lic' : ''}" data-pat="${it.pat}" style="--c1:${it.c1};--c2:${it.c2}">
    ${img}
    <div class="pat"></div>
    <svg class="glyph" viewBox="0 0 80 90" fill="currentColor" aria-hidden="true">${GLYPHS[it.glyph]}</svg>
    ${top}
    ${bottom}
  </div>`
}
function markHTML(it) {
  const ch = (it.brand || it.ip || '联').trim().charAt(0).toUpperCase()
  return `<span style="--c1:${it.c1};--c2:${it.c2}">${esc(ch)}</span>`
}

/* ===================== 标题高亮 ===================== */
function highlight(it) {
  let t = esc(it.title)
  const q = state.q.trim()
  const put = (needle, cls) => {
    if (!needle || needle.length > 24) return
    const e = esc(needle)
    if (t.includes(e)) t = t.split(e).join(`<mark class="${cls}">${e}</mark>`)
  }
  if (validIp(it.ip)) put(it.ip, 'hl-i')
  put(it.brand, 'hl-b')
  if (q && q.length >= 1) {
    const e = esc(q)
    const re = new RegExp(e.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi')
    t = t.replace(re, (m) => `<mark class="hl-q">${m}</mark>`)
  }
  return t
}

/* ===================== 渲染：英雄区 / 跑马灯 ===================== */
let swapTimer = null, cdTimer = null, swapIdx = 0
function renderHero() {
  const items = state.items
  const live = items.filter((i) => i.status === 'live' || i.status === 'ending').length
  const ips = new Set(items.map((i) => i.ip).filter(Boolean)).size
  const gap = items.filter((i) => i.missing.length >= 3).length
  $('#statTotal').textContent = items.length
  $('#statLive').textContent = live
  $('#statIps').textContent = ips
  $('#statGap').textContent = gap
  $('#ledeCats').textContent = CATS.length - 1
  const gb = $('#gapBadge')
  const leads = buildLeads().length
  gb.hidden = leads === 0; gb.textContent = leads
  const fb = $('#favBadge')
  fb.hidden = state.favs.length === 0; fb.textContent = state.favs.length

  // 轮换的品牌 × IP 对：只挑短到能排进一行的
  const pairs = items.filter((i) => i.brand && i.ip && (i.brand + i.ip).length <= 15)
    .sort((a, b) => (b.pubDate || '').localeCompare(a.pubDate || '')).slice(0, 14)
  if (swapTimer) clearInterval(swapTimer)
  const setSwap = () => {
    const el = $('#heroSwap')
    if (!el) return
    if (!pairs.length) { el.innerHTML = '<span>联名雷达</span>'; return }
    const p = pairs[swapIdx % pairs.length]; swapIdx++
    el.innerHTML = `<span>${esc(p.brand)} × ${esc(p.ip)}</span>`
  }
  setSwap()
  if (pairs.length > 1) swapTimer = setInterval(setSwap, 3600)

  // 票券堆：2 条即将结束 + 1 条即将开售
  const t = todayStr()
  const ending = items.filter((i) => i.end && i.status !== 'ended').sort((a, b) => a.end.localeCompare(b.end)).slice(0, 2)
  const upcoming = items.filter((i) => i.status === 'upcoming').sort((a, b) => (a.start || '').localeCompare(b.start || ''))[0]
  const picks = [...ending, ...(upcoming ? [upcoming] : [])].slice(0, 3)
  const stack = $('#ticketStack')
  stack.innerHTML = '<span class="stacklabel">Ending / Upcoming</span>' + (picks.length ? picks.map((it) => {
    const urgent = it.end && dayDiff(it.end, t) <= 3
    const cd = it.status === 'upcoming'
      ? { v: it.start ? `${dayDiff(it.start, t)} 天` : '待定', l: '后开售' }
      : { v: it.end ? `${dayDiff(it.end, t)} 天` : '未官宣', l: it.end ? '后结束' : '结束日' }
    return `<button class="ticket" data-open="${esc(it.id)}" data-urgent="${urgent ? 1 : 0}" style="--tc1:${it.c1};--tc2:${it.c2}" aria-label="查看 ${esc(it.title)}">
      <span class="tmark">${esc((it.brand || it.ip || '联').charAt(0))}</span>
      <span class="tbody"><b>${esc(it.brand || it.ip)} × ${esc(it.ip || it.title)}</b><span>${esc(CATMAP[it.cat].label)} · ${it.start ? fmtMD(it.start) + ' 起' : fmtMD(it.pubDate) + ' 官宣'}</span></span>
      <span class="tcount"><b>${esc(cd.v)}</b><span>${esc(cd.l)}</span></span>
    </button>`
  }).join('') : `<div class="ticket" style="--tc1:#e62e6b;--tc2:#7a45e8"><span class="tmark">♡</span><span class="tbody"><b>暂无带活动期的条目</b><span>采集到日期后会自动出现在这里</span></span><span class="tcount"><b>—</b><span>等待</span></span></div>`)

  // 跑马灯：最新 12 条
  const recent = items.slice().sort((a, b) => (b.pubDate || '').localeCompare(a.pubDate || '')).slice(0, 12)
  const one = recent.map((it) => `<span class="titem"><i></i>${esc(it.brand || it.source)} × ${esc(it.ip || '新联名')}<em>${fmtMD(it.pubDate)}</em></span>`).join('')
  $('#tickerTrack').innerHTML = one + one
}

/* ===================== 渲染：工具条 ===================== */
function renderToolbar() {
  const counts = {}
  for (const it of state.items) counts[it.cat] = (counts[it.cat] || 0) + 1
  $('#catChips').innerHTML =
    `<button class="chip" data-cat="all" aria-pressed="${state.cat === 'all'}" style="--cc:var(--berry)"><span class="dot"></span>全部<span class="n">${state.items.length}</span></button>` +
    CATS.map((c) => `<button class="chip" data-cat="${c.k}" aria-pressed="${state.cat === c.k}" style="--cc:${c.c}"><span class="dot"></span>${c.label}<span class="n">${counts[c.k] || 0}</span></button>`).join('')

  const ts = $('#trackSel')
  const tc = {}
  for (const it of state.items) if (it.track) tc[it.track] = (tc[it.track] || 0) + 1
  ts.innerHTML = '<option value="all">品牌赛道 · 全部</option>' + TRACKS.map((t) => `<option value="${t.k}">${t.label}（${tc[t.k] || 0}）</option>`).join('')
  ts.value = state.track
  $('#statusSel').value = state.status
  $('#regionSel').value = state.region
  $('#windowSel').value = state.window
  $('#sortSel').value = state.sort
  $('#selTrack').dataset.active = state.track !== 'all' ? 1 : 0
  $('#selStatus').dataset.active = state.status !== 'all' ? 1 : 0
  $('#selRegion').dataset.active = state.region !== 'cn' ? 1 : 0
  $('#selWindow').dataset.active = state.window !== 'active' ? 1 : 0
  $('#selSort').dataset.active = state.sort !== 'young' ? 1 : 0
  $('#btnDensity').setAttribute('aria-pressed', String(state.density === 'compact'))
  $('#grid').dataset.density = state.density
  $('#searchBox').dataset.filled = state.q ? '1' : '0'
  if ($('#q').value !== state.q) $('#q').value = state.q

  // 已生效筛选的可移除标签
  const af = []
  if (state.q) af.push(['q', `搜索「${state.q}」`])
  if (state.cat !== 'all') af.push(['cat', CATMAP[state.cat].label])
  if (state.track !== 'all') af.push(['track', TRACKMAP[state.track]])
  if (state.status !== 'all') af.push(['status', { live: '进行中', ending: '最后 3 天', upcoming: '即将开售', ended: '已结束', gone: '已结束（推定）', unknown: '日期待补' }[state.status]])
  if (state.region !== 'cn') af.push(['region', state.region === 'overseas' ? '海外' : '全部地区'])
  if (state.window !== 'active') af.push(['window', { 7: '近 7 天', 30: '近 30 天', 90: '近 90 天', all: '全部时间' }[state.window]])
  $('#activeFilters').innerHTML = af.map(([k, label]) => `<span class="af">${esc(label)}<button data-clear="${k}" aria-label="移除筛选 ${esc(label)}">${icon('x')}</button></span>`).join('')

  const list = filtered()
  $('#resultCount').textContent = `${list.length} 条`
  $('#resultOf').textContent = state.truncated ? '（云端返回已达上限，可能未取全）' : `· 库内共 ${state.items.length} 条`
  const kwHit = state.keywords.length ? list.filter((it) => state.keywords.some((k) => `${it.title}${it.brand}${it.ip}`.toLowerCase().includes(k.toLowerCase()))).length : 0
  $('#dataFlag').innerHTML = (state.preview ? '<span class="previewflag">本地预览数据</span>' : '') +
    (kwHit ? `<span class="previewflag" style="background:var(--grape-wash);color:var(--grape);border-color:color-mix(in srgb,var(--grape) 30%,transparent)">订阅命中 ${kwHit}</span>` : '')
  renderViewList()
}
function renderViewList() {
  const el = $('#viewList')
  el.innerHTML = state.views.length
    ? state.views.map((v, i) => `<div class="vrow"><button class="apply" data-apply="${i}">${esc(v.name)}</button><button class="del" data-delview="${i}" aria-label="删除视图 ${esc(v.name)}">${icon('trash')}</button></div>`).join('')
    : '<div class="empty">还没有保存的视图。调好筛选后在下方命名保存。</div>'
}

/* ===================== 渲染：卡片网格 ===================== */
function cardHTML(it, idx) {
  const st = STATUS[it.status]
  const fav = state.favs.includes(it.id)
  const rem = !!state.reminders[it.id]
  const t = todayStr()
  let period = ''
  if (it.start || it.end) {
    const total = it.start && it.end ? Math.max(1, dayDiff(it.end, it.start)) : 0
    const gone = it.start && it.end ? Math.min(total, Math.max(0, dayDiff(t, it.start))) : 0
    const ended = it.status === 'ended' || it.status === 'gone'
    const pct = total ? Math.round((gone / total) * 100) : (it.status === 'upcoming' ? 0 : ended ? 100 : 50)
    const cd = it.status === 'upcoming'
      ? `${dayDiff(it.start, t)} 天后开售`
      : it.status === 'ended' ? '已结束' : it.end ? `剩 ${dayDiff(it.end, t)} 天` : '结束日未官宣'
    const urgent = it.end && dayDiff(it.end, t) <= 3 && !ended
    period = `<div class="period" data-urgent="${urgent ? 1 : 0}" data-ended="${ended ? 1 : 0}">
      <span>${fmtMD(it.start || it.pubDate)}${it.end ? ' → ' + fmtMD(it.end) : ''}</span>
      <span class="bar"><i style="width:${pct}%"></i></span>
      <span class="cd" ${it.end && !ended ? `data-cd="${esc(it.id)}"` : ''}>${esc(cd)}</span>
    </div>`
  } else {
    const gone = it.status === 'gone'
    const cd = gone ? '结束日未官宣' : '日期见原文'
    period = `<div class="period" data-ended="${gone ? 1 : 0}"><span>${it.pubDate ? fmtMD(it.pubDate) + ' 官宣' : '日期未知'}</span><span class="bar"><i style="width:${gone ? '100%' : '18%'};${gone ? '' : 'opacity:.4'}"></i></span><span class="cd"${gone ? '' : ' style="color:var(--amber)"'}>${cd}</span></div>`
  }
  const tags = []
  if (it.region === 'overseas') tags.push(`<span class="tag" data-tone="overseas">${icon('pin')}海外</span>`)
  if (it.track) tags.push(`<span class="tag" data-tone="track" style="--cat:${CATMAP[it.cat].c}">${esc(TRACKMAP[it.track] || it.track)}</span>`)
  if (it.cities.length) tags.push(`<span class="tag" data-tone="city">${icon('pin')}${esc(it.cities.slice(0, 2).join('/'))}</span>`)
  if (it.product) tags.push(`<span class="tag">${esc(String(it.product).slice(0, 14))}</span>`)
  if (it.missing.length >= 3) tags.push(`<span class="tag" data-admin-only style="color:var(--amber);border-color:color-mix(in srgb,var(--amber) 30%,transparent)">缺 ${it.missing.length} 项</span>`)

  return `<article class="card" data-cat="${it.cat}" data-id="${esc(it.id)}" data-fav="${fav ? 1 : 0}" style="--cat:${CATMAP[it.cat].c};animation-delay:${Math.min(idx, 12) * 26}ms">
    ${it.status !== 'live' ? `<span class="ribbon" data-s="${it.status}" style="--rc:${st.c}"><i></i>${st.label}</span>` : `<span class="ribbon" data-s="live" style="--rc:${st.c}"><i></i>${st.label}</span>`}
    <button data-open="${esc(it.id)}" style="display:block;width:100%;text-align:left" aria-label="查看 ${esc(it.title)} 详情">${coverHTML(it)}</button>
    <div class="cardbody">
      <h3 class="cardtitle"><a href="${esc(it.url)}" target="_blank" rel="noopener noreferrer" data-stop>${highlight(it)}</a></h3>
      <div class="cardmeta">${tags.join('')}</div>
      ${period}
      <div class="cardfoot">
        <span class="src" title="${esc(it.source)}">${esc(it.source || '来源未知')}</span>
        <button class="act" data-admin-only data-act="remind" data-id="${esc(it.id)}" aria-pressed="${rem}" aria-label="${rem ? '取消' : '设置'}开售提醒：${esc(it.title)}">${icon('bell')}</button>
        <button class="act" data-admin-only data-act="fav" data-id="${esc(it.id)}" aria-pressed="${fav}" aria-label="${fav ? '取消收藏' : '收藏'}：${esc(it.title)}">${icon(fav ? 'heart-fill' : 'heart')}</button>
        <button class="act" data-act="open" data-id="${esc(it.id)}" aria-label="查看详情：${esc(it.title)}">${icon('right')}</button>
      </div>
    </div>
  </article>`
}
function skeletonHTML(n = 6) {
  return Array.from({ length: n }, () => '<div class="skel"><div class="sc"></div><div class="sl"></div><div class="sl s"></div></div>').join('')
}
/* ===================== 触屏：卡片滚动揭示 ===================== */
// 移动端没有 hover 抬起，改成「贴纸贴到纸上」：卡片滚进视口才落位（CSS 只在 ≤720px 认 data-reveal）。
// 桌面端不受影响；不支持 IntersectionObserver 时直接全部显示。
let revealObserver = null
const revealedIds = new Set()
function revealCards() {
  const cards = document.querySelectorAll('#grid .card')
  if (!cards.length) return
  const show = (c) => { c.dataset.reveal = '1'; if (c.dataset.id) revealedIds.add(c.dataset.id) }
  if (!('IntersectionObserver' in window)) { cards.forEach(show); return }
  // 视口高度为 0（隐藏 iframe / 预渲染 webview / 后台标签页）时 fold 会算成 0，所有卡片都被判成「首屏外」，
  // 而 IntersectionObserver 在零高度根下永远不触发 → 卡片永久隐形。这种情况下直接全部显示。
  const vh = Math.max(window.innerHeight, document.documentElement.clientHeight)
  if (!vh) { cards.forEach(show); return }
  if (!revealObserver) {
    revealObserver = new IntersectionObserver((entries) => {
      for (const en of entries) {
        if (!en.isIntersecting) continue
        show(en.target)
        revealObserver.unobserve(en.target)
      }
    }, { rootMargin: '0px 0px -6% 0px', threshold: 0.08 })
  } else {
    // 只在 renderGrid() 刚换完 innerHTML 后调用，旧卡片全部已脱离文档；不 disconnect 的话它们会一直挂在观察列表里
    revealObserver.disconnect()
  }
  const fold = vh * 0.92
  cards.forEach((c, i) => {
    if (c.dataset.reveal) return
    // 首屏内的卡片直接显示，不做揭示（避免首屏闪一下）；已经揭示过的（筛选/加载更多后重渲染）也直接显示
    if (revealedIds.has(c.dataset.id) || c.getBoundingClientRect().top < fold) { show(c); return }
    c.style.setProperty('--rot', `${i % 2 ? 1.1 : -1.1}deg`)
    c.dataset.reveal = '0'
    revealObserver.observe(c)
  })
}

function renderGrid() {
  const g = $('#grid')
  if (state.loading) { g.innerHTML = skeletonHTML(6); $('#loadMore').hidden = true; return }
  if (state.error) {
    g.innerHTML = `<div class="state error">
      <svg class="art" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4"><use href="#i-alert"/></svg>
      <h3>没能读到联名库</h3>
      <div class="msg">${esc(state.error)}</div>
      <p>分享链接可能缺 sharecode，或云端暂时不可达。也可以先看本地预览数据确认页面本身正常。</p>
      <div class="row"><button class="btn primary" id="btnRetry">${icon('refresh')}重试</button><button class="btn" id="btnPreview">${icon('eye')}本地预览</button></div>
    </div>`
    $('#loadMore').hidden = true
    return
  }
  const list = filtered()
  if (!list.length) {
    const hasFilter = state.q || state.cat !== 'all' || state.track !== 'all' || state.status !== 'all' || state.region !== 'cn' || state.window !== 'active'
    g.innerHTML = `<div class="state">
      <svg class="art" viewBox="0 0 80 90" fill="currentColor">${GLYPHS.plush}</svg>
      <h3>${hasFilter ? '这个组合下暂时没有联名' : '联名库还是空的'}</h3>
      <p>${hasFilter ? '换一组筛选，或把时间窗口放宽到「全部」。也可能是这个赛道确实还没被源覆盖——去 IP 图谱看缺口。' : '等首轮采集入库。'}</p>
      <div class="row">${hasFilter ? `<button class="btn primary" id="btnEmptyReset">${icon('refresh')}清空筛选</button><button class="btn" data-goto="ips">${icon('chart')}看覆盖缺口</button>` : (isAdmin ? `<button class="btn primary" id="btnEmptySubmit">${icon('sparkle')}爆料一条</button>` : '')}</div>
    </div>`
    $('#loadMore').hidden = true
    return
  }
  const shown = list.slice(0, state.page * state.perPage)
  g.innerHTML = shown.map(cardHTML).join('')
  $('#loadMore').hidden = shown.length >= list.length
  $('#btnMore').innerHTML = `${icon('down')}加载更多（还有 ${list.length - shown.length} 条）`
  revealCards()
}

/* ===================== 渲染：详情抽屉 ===================== */
// 移动端系统「返回」手势（iOS 左缘右滑 / Android 侧滑返回）会直接离开页面，
// 打开抽屉时压一条 history，让返回手势先变成「关抽屉」。
let drawerPushed = false
function pushDrawerHistory() {
  if (drawerPushed) return
  history.pushState({ lmDrawer: 1 }, '')
  drawerPushed = true
}
window.addEventListener('popstate', () => {
  drawerPushed = false
  if (state.drawerId) closeDrawer()
})

function openDrawer(id, edit = false) {
  const it = state.items.find((x) => x.id === id)
  if (!it) return
  state.drawerId = id; state.drawerEdit = edit
  renderDrawer()
  $('#drawer').dataset.on = '1'
  $('#drawer').setAttribute('aria-hidden', 'false')
  $('#scrim').dataset.on = '1'
  document.body.style.overflow = 'hidden'
  pushDrawerHistory()
  setTimeout(() => { const f = $('#drawer .dclose'); if (f) f.focus() }, 60)
}
function closeDrawer() {
  state.drawerId = null; state.drawerEdit = false
  $('#drawer').dataset.on = '0'
  $('#drawer').setAttribute('aria-hidden', 'true')
  if (!$('#modal').dataset.on || $('#modal').dataset.on === '0') {
    $('#scrim').dataset.on = '0'
    document.body.style.overflow = ''
  }
  if (drawerPushed) { drawerPushed = false; history.back() }
}
function renderDrawer() {
  const it = state.items.find((x) => x.id === state.drawerId)
  if (!it) { closeDrawer(); return }
  const d = $('#drawer')
  const st = STATUS[it.status]
  const fav = state.favs.includes(it.id)
  const rem = !!state.reminders[it.id]
  const t = todayStr()

  if (state.drawerEdit) { d.innerHTML = editFormHTML(it); return }

  const tl = [
    { k: '官宣', d: it.pubDate, done: !!it.pubDate && it.pubDate <= t },
    { k: '开售 / 开始', d: it.start, done: !!it.start && it.start <= t, now: it.status === 'live' || it.status === 'ending' },
    { k: '结束', d: it.end, na: '未官宣', done: !!it.end && it.end < t, now: it.status === 'ending' },
  ]
  const srcs = [{ name: it.source || '原始来源', url: it.url }]
    .concat((it.alsoSources || []).map((s, i) => ({ name: s, url: (it.alsoUrls || [])[i] || '' })))
    .filter((s) => s.url || s.name)
  const rel = state.items.filter((x) => x.id !== it.id && ((it.ip && x.ip === it.ip) || (it.brand && x.brand === it.brand))).slice(0, 5)
  const circumference = 2 * Math.PI * 17
  const off = circumference * (1 - it.completeness / 100)

  d.innerHTML = `
  <div class="dhead">
    ${coverHTML(it, 'dcover')}
    <button class="dclose" aria-label="关闭详情">${icon('x')}</button>
    <span class="ribbon" data-s="${it.status}" style="--rc:${st.c};top:14px"><i></i>${st.label}</span>
  </div>
  <div class="dbody">
    <h2 class="dtitle">${esc(it.title)}</h2>
    <div class="dchips">
      <span class="tag" data-tone="track" style="--cat:${CATMAP[it.cat].c}">${esc(CATMAP[it.cat].label)}</span>
      ${it.track ? `<span class="tag">${esc(TRACKMAP[it.track] || it.track)}</span>` : ''}
      <span class="tag" data-tone="${it.region === 'overseas' ? 'overseas' : ''}">${it.region === 'overseas' ? '海外' : '国内'}</span>
      ${it.cities.map((c) => `<span class="tag" data-tone="city">${esc(c)}</span>`).join('')}
    </div>

    <div class="dsec">
      <h4>活动期</h4>
      <div class="timeline">
        ${tl.map((x) => `<div class="tl" data-done="${x.done ? 1 : 0}" data-now="${x.now ? 1 : 0}"><b>${x.k}</b><span>${x.d ? fmtCN(x.d) : (x.na || '待补全')}</span></div>`).join('')}
      </div>
      ${it.dateSource ? `<p style="font-size:11.6px;color:var(--faint);margin-top:9px">日期来源：${esc(it.dateSource)}</p>` : ''}
      ${it.status === 'gone' ? `<p style="font-size:12.5px;font-weight:700;color:var(--faint);margin-top:9px">原文没写结束日，距${it.start ? '开始' : '官宣'}已 ${dayDiff(t, it.start || it.pubDate)} 天，按已结束处理（超过 ${ASSUME_ENDED_DAYS} 天）</p>` : ''}
      ${it.status === 'upcoming' && it.start ? `<p style="font-size:13px;font-weight:800;color:var(--grape);margin-top:9px">${dayDiff(it.start, t)} 天后开售</p>` : ''}
      ${it.end && it.status !== 'ended' ? `<p style="font-size:13px;font-weight:800;color:${dayDiff(it.end, t) <= 3 ? 'var(--chili)' : 'var(--berry)'};margin-top:5px">距结束还有 ${dayDiff(it.end, t)} 天</p>` : ''}
    </div>

    <div class="dsec">
      <h4>基本信息</h4>
      <dl class="kv">
        <dt>品牌</dt><dd>${it.brand ? esc(it.brand) : '<span class="miss">待补全</span>'}</dd>
        <dt>IP</dt><dd>${it.ip ? esc(it.ip) : '<span class="miss">待补全</span>'}</dd>
        <dt>商品</dt><dd>${it.product ? esc(it.product) : '<span class="miss">待补全</span>'}</dd>
        <dt>渠道</dt><dd>${it.channels.length ? esc(it.channels.join(' / ')) : '<span class="miss">待补全</span>'}</dd>
        <dt>限定</dt><dd>${it.regionScope ? esc({ national: '全国', city: '城市限定', online: '仅线上', overseas: '海外限定' }[it.regionScope] || it.regionScope) : (it.cities.length ? esc(it.cities.join(' / ')) : '未标注')}</dd>
        <dt>官宣日</dt><dd class="mono">${it.pubDate || '—'}</dd>
        <dt data-admin-only>入库</dt><dd class="mono" data-admin-only>${it.createdAt ? String(it.createdAt).slice(0, 10) : '—'}</dd>
      </dl>
    </div>

    <div class="dsec" data-admin-only>
      <h4>数据完整度</h4>
      <div class="comp" data-low="${it.completeness < 70 ? 1 : 0}">
        <svg class="ring" viewBox="0 0 42 42" aria-hidden="true">
          <circle class="bg" cx="21" cy="21" r="17"/>
          <circle class="fg" cx="21" cy="21" r="17" stroke-dasharray="${circumference.toFixed(1)}" stroke-dashoffset="${off.toFixed(1)}"/>
        </svg>
        <div class="ct"><b>${it.completeness}% 完整</b><span>${it.missing.length ? '还缺 ' + it.missing.length + ' 项，补全后会自动移出待补队列' : '字段齐全，无需补全'}</span></div>
      </div>
      <div class="checklist">
        ${['品牌', 'IP 名', '官宣日', '开始日', '结束日', '商品'].map((f) => {
          const ok = !it.missing.includes(f)
          return `<span class="ck" data-ok="${ok ? 1 : 0}">${icon(ok ? 'check' : 'alert')}${f}</span>`
        }).join('')}
      </div>
    </div>

    <div class="dsec">
      <h4>来源与溯源</h4>
      <div class="srclist">
        ${srcs.map((s) => s.url
          ? `<a class="srcrow" href="${esc(s.url)}" target="_blank" rel="noopener noreferrer"><span class="si">${icon('ext')}</span><span class="sn">${esc(s.name)}</span><span class="su">原文</span></a>`
          : `<div class="srcrow"><span class="si">${icon('info')}</span><span class="sn">${esc(s.name)}</span><span class="su">无链接</span></div>`).join('')}
      </div>
      ${it.alsoUrls && it.alsoUrls.length ? `<p style="font-size:11.6px;color:var(--faint);margin-top:8px">已合并 ${it.alsoUrls.length} 条跨源重复报道</p>` : ''}
    </div>

    ${rel.length ? `<div class="dsec"><h4>同 IP / 同品牌</h4><div class="related">
      ${rel.map((r) => `<button class="rel" data-open="${esc(r.id)}" style="--c1:${r.c1};--c2:${r.c2};--cat:${CATMAP[r.cat].c}"><span class="rm">${esc((r.brand || r.ip || '联').charAt(0))}</span><span class="rt">${esc(r.title)}</span><span class="rd">${fmtMD(r.pubDate)}</span></button>`).join('')}
    </div></div>` : ''}
  </div>
  <div class="dfoot">
    <button class="btn ${fav ? '' : 'primary'}" data-admin-only data-act="fav" data-id="${esc(it.id)}">${icon(fav ? 'heart-fill' : 'heart')}${fav ? '已收藏' : '收藏'}</button>
    <button class="btn" data-admin-only data-act="remind" data-id="${esc(it.id)}" aria-pressed="${rem}">${icon('bell')}${rem ? '已提醒' : '提醒'}</button>
    <span class="spacer"></span>
    <button class="btn sm" data-admin-only data-act="edit" data-id="${esc(it.id)}">${icon('edit')}补全</button>
    <button class="btn sm danger" data-admin-only data-act="delete" data-id="${esc(it.id)}" aria-label="删除这条联名">${icon('trash')}</button>
  </div>`
}
function editFormHTML(it) {
  return `<div class="dhead" style="padding:18px 22px 0;display:flex;align-items:flex-start;gap:12px">
      <div style="flex:1"><h2 class="dtitle" style="font-size:19px;margin:0">补全 / 编辑</h2>
      <p style="font-size:12.4px;color:var(--sub);margin-top:4px">${esc(it.title)}</p></div>
      <button class="dclose" style="position:static" aria-label="关闭">${icon('x')}</button>
    </div>
    <div class="dbody">
      <form id="editForm" novalidate>
        <div class="f2">
          <div class="field"><label for="e_brand">品牌</label><input id="e_brand" name="brand" value="${esc(it.brand)}" maxlength="40"></div>
          <div class="field"><label for="e_ip">IP 名</label><input id="e_ip" name="ip" value="${esc(it.ip)}" maxlength="40"></div>
        </div>
        <div class="field"><label for="e_title">标题 <span class="req">*</span></label><input id="e_title" name="title" value="${esc(it.title)}" required maxlength="160"><div class="err">标题不能为空</div></div>
        <div class="f2">
          <div class="field"><label for="e_start">开始日</label><input id="e_start" name="start" type="date" value="${it.start || ''}"><div class="hint">留空表示未知</div></div>
          <div class="field"><label for="e_end">结束日</label><input id="e_end" name="end" type="date" value="${it.end || ''}"><div class="hint">留空表示长期</div></div>
        </div>
        <div class="f2">
          <div class="field"><label for="e_cat">IP 类型</label><select id="e_cat" name="cat">${CATS.map((c) => `<option value="${c.k}" ${c.k === it.cat ? 'selected' : ''}>${c.label}</option>`).join('')}</select></div>
          <div class="field"><label for="e_track">品牌赛道</label><select id="e_track" name="track"><option value="">未归类</option>${TRACKS.map((x) => `<option value="${x.k}" ${x.k === it.track ? 'selected' : ''}>${x.label}</option>`).join('')}</select></div>
        </div>
        <div class="field"><label for="e_product">商品 / 周边</label><input id="e_product" name="product" value="${esc(it.product)}" maxlength="80" placeholder="如 联名拿铁 / 杯套 / 吧唧"></div>
        <div class="f2">
          <div class="field"><label for="e_scope">限定范围</label><select id="e_scope" name="regionScope"><option value="">未标注</option><option value="national" ${it.regionScope === 'national' ? 'selected' : ''}>全国</option><option value="city" ${it.regionScope === 'city' ? 'selected' : ''}>城市限定</option><option value="online" ${it.regionScope === 'online' ? 'selected' : ''}>仅线上</option><option value="overseas" ${it.regionScope === 'overseas' ? 'selected' : ''}>海外限定</option></select></div>
          <div class="field"><label for="e_region">地区</label><select id="e_region" name="region"><option value="cn" ${it.region === 'cn' ? 'selected' : ''}>国内</option><option value="overseas" ${it.region === 'overseas' ? 'selected' : ''}>海外</option></select></div>
        </div>
        <div class="field"><label for="e_cities">限定城市</label><input id="e_cities" name="cities" value="${esc(it.cities.join('、'))}" placeholder="多个用、分隔，如 上海、成都"><div class="hint">区域限定是机器最容易漏的一类</div></div>
        <div class="field"><label for="e_channels">渠道</label><input id="e_channels" name="channels" value="${esc(it.channels.join('、'))}" placeholder="如 全国门店、小程序、天猫旗舰店"></div>
        <div class="field"><label for="e_url">官方来源链接</label><input id="e_url" name="url" type="url" value="${esc(it.url)}" placeholder="https://"><div class="err">请填写 http(s) 链接</div></div>
        <div class="field"><label for="e_image">封面图链接</label><input id="e_image" name="image" type="url" value="${esc(it.image)}" placeholder="https://…（留空则用渐变封面）" oninput="var p=document.getElementById('e_imgPrev');if(p){p.src=this.value;p.style.display=this.value?'block':'none'}"><div class="hint">填能直接打开的图片直链；留空就渲染渐变封面</div><div class="err">请填写 http(s) 图片链接</div>
          <img id="e_imgPrev" src="${esc(it.image)}" alt="" referrerpolicy="no-referrer" style="display:${it.image ? 'block' : 'none'};max-width:100%;margin-top:8px;border-radius:10px;border:1px solid var(--line)" onerror="this.style.display='none'">
        </div>
      </form>
    </div>
    <div class="dfoot">
      <button class="btn" data-act="cancelEdit">取消</button>
      <span class="spacer"></span>
      <button class="btn primary" id="btnSaveEdit">${icon('check')}保存补全</button>
    </div>`
}
function saveEdit() {
  const it = state.items.find((x) => x.id === state.drawerId)
  if (!it) return
  const f = $('#editForm')
  const title = f.title.value.trim()
  const url = f.url.value.trim()
  const image = f.image.value.trim()
  let bad = false
  const mark = (name, invalid) => { const el = f[name].closest('.field'); el.dataset.invalid = invalid ? '1' : '0'; if (invalid) bad = true }
  mark('title', !title)
  mark('url', !!url && !/^https?:\/\/.+/i.test(url))
  mark('image', !!image && !/^https?:\/\/.+/i.test(image))
  if (bad) { toast('请先修正标红的字段', 'bad'); return }
  const start = f.start.value || null
  const end = f.end.value || null
  if (start && end && end < start) { toast('结束日不能早于开始日', 'bad'); mark('end', true); return }
  const patch = {
    title, brand: f.brand.value.trim(), ip: f.ip.value.trim(), start, end,
    cat: f.cat.value, track: f.track.value, product: f.product.value.trim(),
    regionScope: f.regionScope.value, region: f.region.value,
    cities: f.cities.value.split(/[、,，]/).map((s) => s.trim()).filter(Boolean),
    channels: f.channels.value.split(/[、,，]/).map((s) => s.trim()).filter(Boolean),
    url: url || it.url, image, dateSource: '人工补全',
  }
  const meta = CATMAP[patch.cat]
  patch.c1 = meta.c1; patch.c2 = meta.c2; patch.glyph = pickGlyph(patch.cat, title)
  rememberExportBase(it.id)
  state.overrides = state.overrides || {}
  state.overrides[it.id] = { ...(state.overrides[it.id] || {}), ...patch }
  Object.assign(it, patch)
  it.status = computeStatus(it); it.missing = missingFields(it); it.completeness = Math.round(((6 - it.missing.length) / 6) * 100)
  persist()
  state.drawerEdit = false
  renderDrawer(); renderAll()
  toast(`已补全「${it.brand || it.ip || it.title}」，完整度 ${it.completeness}%`, 'ok')
}

/* ===================== 渲染：日历 ===================== */
/* 手帐月历：每天一个「主角」（名牌写「品牌 × IP」），空日用涂鸦填，不留白格子。
   刻意不放封面图/品牌 logo：格子只有 45~160px 宽，再塞一张图会把日期和名字都挤掉。
   节点只放固定公历日期——农历每年不同，硬编码必错，宁可少放。 */
const CAL_NODES = {
  '01-01': '元旦', '02-14': '情人节', '03-08': '妇女节', '05-01': '劳动节', '06-01': '儿童节',
  '10-01': '国庆', '11-11': '双11', '12-12': '双12', '12-24': '平安夜', '12-25': '圣诞', '12-31': '跨年',
}
const CAL_MONTH_EN = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
const CAL_HAND = '联名上新日历'
const CAL_HAND_C = ['var(--berry)', 'var(--grape)', 'var(--matcha)', 'var(--amber)', 'var(--berry-hot)', 'var(--sky)']
// 涂鸦：空日按日期哈希取一个，同一天永远同一枚（不会每次渲染换图）
const CAL_DOODLES = [
  { u: 'heart-fill', c: 'var(--berry-hot)' },
  { u: 'sparkle', c: 'var(--grape)' },
  { u: 'star', c: 'var(--amber)' },
  { u: 'flower', c: 'var(--matcha)' },
  { c: 'var(--grape)', s: '<path d="M3 15q4.5-8 9 0t9 0" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>' },
  { c: 'var(--berry)', s: '<path d="M12 12 4 6.5v11zM12 12l8-5.5v11z" fill="currentColor"/><circle cx="12" cy="12" r="2.7" fill="currentColor"/>' },
]
// 一天内的排序：当天开售的排最前 → 还在架/要开售的 → 已结束；同档按官宣日新的在前
const CAL_STATUS_RANK = { ending: 0, live: 1, upcoming: 2, unknown: 3, gone: 4, ended: 5 }

// 把每条联名的活动期摊成「日期 → 条目数组」。没有结束日的按单日算（不推定结束日，见 ASSUME_ENDED_DAYS）
function calDayMap() {
  const map = new Map()
  for (const it of state.items) {
    const s = it.start || it.pubDate
    if (!s || !parseD(s)) continue
    const e = it.end && it.end >= s ? it.end : s
    const span = Math.min(Math.max(dayDiff(e, s) || 0, 0), 400) // 脏数据兜底：最多铺 400 天
    for (let i = 0; i <= span; i++) {
      const ds = addDays(s, i)
      const arr = map.get(ds)
      if (arr) arr.push(it); else map.set(ds, [it])
    }
  }
  return map
}
function calSortDay(list, ds) {
  return [...list].sort((a, b) => {
    const sa = a.start === ds ? 0 : 1, sb = b.start === ds ? 0 : 1
    if (sa !== sb) return sa - sb
    const ra = CAL_STATUS_RANK[a.status] ?? 9, rb = CAL_STATUS_RANK[b.status] ?? 9
    if (ra !== rb) return ra - rb
    return (b.pubDate || '').localeCompare(a.pubDate || '')
  })
}
function calPlateName(it) {
  const b = (it.brand || '').trim(), ip = validIp(it.ip) ? it.ip.trim() : ''
  if (b && ip) return `${b} × ${ip}`
  if (ip) return ip
  if (b) return b
  return (it.title || '').trim()
}
// 窄格（≤720px）只放得下一个名字：优先给 IP（粉丝认的是 IP），其次品牌，最后标题
function calShortName(it) {
  const b = (it.brand || '').trim(), ip = validIp(it.ip) ? it.ip.trim() : ''
  return ip || b || (it.title || '').trim()
}
function calPlate(it) {
  return `<span class="plate"><span class="pl-full">${esc(calPlateName(it))}</span><span class="pl-short">${esc(calShortName(it))}</span></span>`
}
function calDoodle(ds) {
  const d = CAL_DOODLES[hash(ds) % CAL_DOODLES.length]
  return `<span class="doodle" style="color:${d.c}" aria-hidden="true"><svg viewBox="0 0 24 24" focusable="false">${d.s || `<use href="#i-${d.u}"/>`}</svg></span>`
}

function renderCalendar() {
  if (!state.calMonth) { const n = new Date(); state.calMonth = new Date(n.getFullYear(), n.getMonth(), 1) }
  if (!state.calDay) state.calDay = todayStr()
  const m = state.calMonth
  const y = m.getFullYear(), mo = m.getMonth()
  const map = calDayMap()
  const t = todayStr()

  $('#calTitle').textContent = `${y} 年 ${mo + 1} 月`
  $('#calNum').textContent = String(mo + 1)
  $('#calSide').textContent = `LIANMING · ${y}.${pad2(mo + 1)}`
  $('#calHand').innerHTML = [...CAL_HAND].map((c, i) => `<span style="color:${CAL_HAND_C[i % CAL_HAND_C.length]}">${esc(c)}</span>`).join('')
  $('#calDow').innerHTML = ['一', '二', '三', '四', '五', '六', '日'].map((d, i) => `<div class="caldow"${i === 5 ? ' data-w="sa"' : i === 6 ? ' data-w="su"' : ''}>${d}</div>`).join('')
  $('#calLegend').innerHTML = '<span><i class="lg-plate"></i>名牌 = 这天上新/开售</span><span><i class="lg-sell"></i>开售日</span><span><i class="lg-node"></i>节日节点</span><span><i class="lg-doodle"></i>这天没有上新</span>'

  const first = new Date(y, mo, 1)
  const lead = (first.getDay() + 6) % 7
  const gridStart = new Date(first); gridStart.setDate(1 - lead)
  const dim = new Date(y, mo + 1, 0).getDate()
  let daysWith = 0, sellDays = 0, monthActive = new Set()
  const cells = []
  for (let i = 0; i < 42; i++) {
    const d = new Date(gridStart); d.setDate(gridStart.getDate() + i)
    const ds = dstr(d)
    const wi = (d.getDay() + 6) % 7
    const inMonth = d.getMonth() === mo
    const list = calSortDay(map.get(ds) || [], ds)
    // 「上新」= 这一天开始（开售日 / 只有官宣日的按官宣日算）；跨多天的长期联名只算在开始那天，
    // 否则一条跨月联名会把整月每格都占成同一个名字（实测 piapro characters 12-10→01-10 就是这样）
    const fresh = list.filter((it) => (it.start || it.pubDate) === ds)
    const ongoing = list.length - fresh.length
    const sells = list.filter((it) => it.start === ds).length
    if (inMonth) {
      if (fresh.length) daysWith++
      if (sells) sellDays++
      for (const it of list) { if (it.status === 'live' || it.status === 'ending' || it.status === 'upcoming') monthActive.add(it.id) }
    }
    const node = CAL_NODES[ds.slice(5)]
    // 格子里只放一条主角名牌，其余用 +N 计数（点开当天面板看全部）
    const body = fresh.length
      ? `${calPlate(fresh[0])}${fresh.length > 1 ? `<span class="more">+${fresh.length - 1}</span>` : ''}`
      : `${calDoodle(ds)}${ongoing ? `<span class="ongoing">在架 ${ongoing}</span>` : ''}`
    cells.push(`<button class="calcell" data-day="${ds}" data-out="${inMonth ? 0 : 1}" data-today="${ds === t ? 1 : 0}"${wi === 5 ? ' data-w="sa"' : wi === 6 ? ' data-w="su"' : ''} aria-pressed="${ds === state.calDay}" aria-label="${ds}${node ? ' ' + node : ''}，${fresh.length ? '上新 ' + fresh.length + ' 条' : '没有上新'}${ongoing ? '，另有 ' + ongoing + ' 条在架' : ''}">
      <span class="chead"><span class="d">${d.getDate()}</span>${node ? `<span class="node">${esc(node)}</span>` : ''}${sells ? `<span class="sell">开售${sells > 1 ? ' ' + sells : ''}</span>` : ''}</span>
      ${body}
    </button>`)
  }
  $('#calGrid').innerHTML = cells.join('')
  $('#calSub').textContent = `本月 ${dim} 天里有 ${daysWith} 天有上新 · ${monthActive.size} 条在架或待开售${sellDays ? ` · ${sellDays} 天有开售` : ''}`
  renderDayPanel(map)
}

function renderDayPanel(map) {
  const ds = state.calDay
  const list = calSortDay((map || calDayMap()).get(ds) || [], ds)
  const starting = list.filter((it) => it.start === ds)
  const node = CAL_NODES[ds.slice(5)]
  $('#dayPanel').innerHTML = `<h3>${fmtCN(ds)}${node ? ` · ${esc(node)}` : ''}</h3>
    <p class="sub">${list.length ? `当天在架 ${list.length} 条${starting.length ? ` · 其中 ${starting.length} 条当天开售` : ''}` : '这一天没有在架联名'}</p>
    ${list.length ? `<div class="daylist">${list.map((it) => `<button class="rel" data-open="${esc(it.id)}" style="--c1:${it.c1};--c2:${it.c2};--cat:${CATMAP[it.cat].c}">
      <span class="rm">${esc((it.brand || it.ip || '联').charAt(0))}</span>
      <span class="rt">${esc(calPlateName(it))}<small>${esc(it.title)}</small></span>
      <span class="rd">${it.start === ds ? '开售' : fmtMD(it.start || it.pubDate) + ' 起'}</span></button>`).join('')}</div>`
    : '<p style="color:var(--sub);font-size:13px">换个贴纸日看看，或者翻到有「开售」标记的格子——那是联名开售的日子。</p>'}`
}

/* ===================== 渲染：IP 图谱 ===================== */
function renderIps() {
  const counts = {}, ipmap = {}, bmap = {}
  for (const it of state.items) {
    counts[it.cat] = (counts[it.cat] || 0) + 1
    if (it.ip) { (ipmap[it.ip] = ipmap[it.ip] || { n: 0, cat: it.cat, brands: new Set() }).n++; if (it.brand) ipmap[it.ip].brands.add(it.brand) }
    if (it.brand) { (bmap[it.brand] = bmap[it.brand] || { n: 0, cat: it.cat }).n++ }
  }
  const max = Math.max(1, ...CATS.map((c) => counts[c.k] || 0))
  $('#covBars').innerHTML = CATS.filter((c) => c.k !== 'other').map((c, i) => {
    const n = counts[c.k] || 0
    const pct = Math.round((n / max) * 100)
    const tp = c.target ? Math.min(100, Math.round((c.target / max) * 100)) : 0
    const gap = c.target && n < c.target
    return `<div class="covrow" data-gap="${gap ? 1 : 0}" style="--cc:${c.c}">
      <button class="cl" data-jumpcat="${c.k}"><i data-p="${i % 3}"></i>${c.label}</button>
      <span class="track"><span class="fill" style="width:${pct}%"></span>${c.target ? `<span class="target" style="left:${tp}%" title="目标 ${c.target} 条"></span>` : ''}</span>
      <span class="cv"><b>${n}</b>${c.target ? ' / ' + c.target : ''}</span>
    </div>`
  }).join('') + (counts.other ? `<div class="covrow" style="--cc:#8b7268"><button class="cl" data-jumpcat="other"><i></i>其他</button><span class="track"><span class="fill" style="width:${Math.round((counts.other / max) * 100)}%"></span></span><span class="cv"><b>${counts.other}</b></span></div>` : '')

  const ips = Object.entries(ipmap).sort((a, b) => b[1].n - a[1].n).slice(0, 40)
  const imax = ips.length ? ips[0][1].n : 1
  $('#ipRank').innerHTML = ips.length ? ips.map(([name, v], i) => `<button class="rank" data-jumpq="${esc(name)}" style="--cc:${CATMAP[v.cat].c}">
    <span class="no">${pad2(i + 1)}</span>
    <span class="nm">${esc(name)}<small>${esc([...v.brands].slice(0, 3).join(' · ') || '品牌待补')}</small></span>
    <span class="ct2"><span class="mini"><i style="width:${Math.round((v.n / imax) * 100)}%"></i></span><span class="n2">${v.n}</span></span>
  </button>`).join('') : '<p style="color:var(--sub);font-size:13px">还没有可统计的 IP。</p>'

  const bs = Object.entries(bmap).sort((a, b) => b[1].n - a[1].n).slice(0, 40)
  const bmax = bs.length ? bs[0][1].n : 1
  $('#brandRank').innerHTML = bs.length ? bs.map(([name, v], i) => `<button class="rank" data-jumpq="${esc(name)}" style="--cc:${CATMAP[v.cat].c}">
    <span class="no">${pad2(i + 1)}</span><span class="nm">${esc(name)}</span>
    <span class="ct2"><span class="mini"><i style="width:${Math.round((v.n / bmax) * 100)}%"></i></span><span class="n2">${v.n}</span></span>
  </button>`).join('') : '<p style="color:var(--sub);font-size:13px">还没有可统计的品牌。</p>'

  const gaps = []
  for (const c of CATS) {
    if (c.k === 'other') continue
    const n = counts[c.k] || 0
    if (c.target && n < c.target * 0.5) gaps.push({ t: `${c.label}覆盖不足`, d: `仅 ${n} 条，目标 ${c.target} 条。优先补该赛道的品牌源，而不是等 IP 自己浮出来。`, q: c.k })
  }
  const noBrand = state.items.filter((i) => !i.brand).length
  if (noBrand) gaps.push({ t: `${noBrand} 条缺品牌名`, d: 'brand 为空会让品牌轴筛选与静默检测失效。多为纯周边上新标题，可在待补队列里逐条补。', q: '' })
  const noPeriod = state.items.filter((i) => !i.start && !i.end).length
  if (noPeriod) gaps.push({ t: `${noPeriod} 条缺活动期`, d: '只有官宣日时，展示层无法判断「还能不能买到」。这是当前最大的漏报风险面。', q: '' })
  $('#gapList').innerHTML = gaps.length ? gaps.map((g) => `<div class="gapcard">
    <span class="gi">${icon('alert')}</span>
    <span class="gt"><b>${esc(g.t)}</b><span>${esc(g.d)}</span></span>
    ${g.q ? `<button class="btn sm" data-jumpcat="${g.q}">查看</button>` : ''}
  </div>`).join('') : '<p style="color:var(--sub);font-size:13px">当前没有检出明显缺口。</p>'
}

/* ===================== 渲染：采集台 ===================== */
// 预览模式把本地采集的「待审队列」（discovery 源没过正文确证的条目）灌进线索队列。
// 线上读不到本地文件，所以只有预览/站长本地能看；采纳后走「导出回灌云端」写进 collabs。
function seedReviewLeads() {
  const incoming = window.PREVIEW_LEADS || []
  if (!incoming.length) return
  const done = new Set(state.leadDone || [])
  const have = new Set((state.leads || []).map((l) => l.id))
  const add = incoming.filter((l) => !done.has(l.id) && !have.has(l.id))
  if (!add.length) return
  state.leads = [...add, ...(state.leads || [])]
  persist()
}
function buildLeads() {
  const auto = state.items.filter((it) => it.missing.length >= 3)
    .sort((a, b) => b.missing.length - a.missing.length || (b.pubDate || '').localeCompare(a.pubDate || ''))
    .slice(0, 40)
    .map((it) => ({ kind: 'item', id: it.id, title: it.title, sub: `缺 ${it.missing.join(' / ')}`, conf: it.completeness }))
  const manual = (state.leads || []).map((l) => ({ kind: 'lead', id: l.id, title: l.title, sub: l.sub || '人工线索', conf: l.conf || 60, raw: l }))
  return [...manual, ...auto]
}
function buildSourceHealth() {
  const m = {}
  for (const it of state.items) {
    const key = (it.source || '未知来源').split('·')[0]
    const s = m[key] || (m[key] = { name: key, n: 0, noBrand: 0, noPeriod: 0, latest: '', ids: [] })
    s.n++
    if (!it.brand) s.noBrand++
    if (!it.start && !it.end) s.noPeriod++
    if (it.pubDate && it.pubDate > s.latest) s.latest = it.pubDate
  }
  const t = todayStr()
  state.sourceHealth = Object.values(m).map((s) => {
    const stale = s.latest ? dayDiff(t, s.latest) : 999
    const brandRate = s.n ? s.noBrand / s.n : 0
    let h = 'ok'
    if (stale > 21 || brandRate > 0.75) h = 'down'
    else if (stale > 10 || brandRate > 0.45) h = 'warn'
    if (state.sourceOverride && state.sourceOverride[s.name]) h = state.sourceOverride[s.name]
    return { ...s, stale, health: h }
  }).sort((a, b) => b.n - a.n)
}
function renderConsole() {
  const items = state.items
  const leads = buildLeads()
  const noPeriod = items.filter((i) => !i.start && !i.end).length
  const noBrand = items.filter((i) => !i.brand).length
  const avgComp = items.length ? Math.round(items.reduce((a, b) => a + b.completeness, 0) / items.length) : 0
  const down = state.sourceHealth.filter((s) => s.health === 'down').length
  $('#consoleMetrics').innerHTML = [
    { v: items.length, l: '库内条目', t: 'info' },
    { v: state.sourceHealth.length, l: '活跃信源', t: 'ok' },
    { v: down, l: '异常信源', t: down ? 'bad' : 'ok' },
    { v: noPeriod, l: '缺活动期', t: noPeriod ? 'warn' : 'ok' },
    { v: noBrand, l: '缺品牌名', t: noBrand ? 'warn' : 'ok' },
    { v: avgComp + '%', l: '平均完整度', t: avgComp >= 70 ? 'ok' : 'warn' },
    { v: leads.length, l: '待补线索', t: 'warn' },
    { v: (state.subs || []).filter((s) => s.status === 'pending').length, l: '待审爆料', t: 'info' },
  ].map((x) => `<div class="metric" data-tone="${x.t}"><b>${x.v}</b><span>${x.l}</span></div>`).join('')

  $('#srcGrid').innerHTML = state.sourceHealth.length ? state.sourceHealth.map((s) => {
    const hl = { ok: '正常', warn: '偏弱', down: '异常', sync: '采集中' }[s.health]
    return `<div class="srccard">
      <div class="sh"><b>${esc(s.name)}</b><span class="health" data-h="${s.health}"><i></i>${hl}</span></div>
      <div class="sm"><span><b>${s.n}</b>入库</span><span><b>${s.stale > 900 ? '—' : s.stale + 'd'}</b>最近</span><span><b>${Math.round((1 - (s.n ? s.noBrand / s.n : 0)) * 100)}%</b>有品牌</span></div>
      ${s.health === 'down' ? `<div class="serr">最近入库距今 ${s.stale} 天或品牌缺失率过高，源可能已失效</div>` : ''}
      ${s.health !== 'ok' ? `<button class="retry" data-retry="${esc(s.name)}">${icon('refresh')} 重新采集</button>` : ''}
    </div>`
  }).join('') : '<p style="color:var(--night-sub);font-size:13px">暂无信源数据。</p>'

  $('#leadCount').textContent = `（${leads.length}）`
  $('#leadList').innerHTML = leads.length ? leads.slice(0, 30).map((l) => `<div class="leadrow">
    <span class="lt"><b>${esc(l.title)}</b><span>${esc(l.sub)}</span></span>
    <span class="conf">${l.conf}%</span>
    <span class="lb">
      ${l.kind === 'item'
        ? `<button class="edit" data-open="${esc(l.id)}" data-edit="1">补全</button>`
        : `<button class="take" data-takelead="${esc(l.id)}">采纳</button><button class="skip" data-skiplead="${esc(l.id)}">忽略</button>`}
    </span>
  </div>`).join('') : '<p style="color:var(--night-sub);font-size:13px">队列已清空，字段完整度良好。</p>'

  const subs = state.subs || []
  $('#subQueue').innerHTML = subs.length ? subs.map((s) => `<div class="leadrow">
    <span class="lt"><b>${esc(s.brand || '未填品牌')} × ${esc(s.ip || '未填 IP')}</b>
    <span>${esc(s.catLabel || '')} · ${esc(s.start || '日期未填')} · ${esc(s.status === 'pending' ? '待审核' : s.status === 'accepted' ? '已采纳' : '已忽略')}${s.note ? ' · ' + esc(s.note) : ''}</span></span>
    ${s.status === 'pending' ? `<span class="lb"><button class="take" data-accept="${esc(s.id)}">采纳入库</button><button class="skip" data-reject="${esc(s.id)}">忽略</button></span>` : `<span class="conf">${s.status === 'accepted' ? '已入库' : '已忽略'}</span>`}
  </div>`).join('') : `<p style="color:var(--night-sub);font-size:13px">还没有访客爆料。点右上角「爆料联名」可以模拟一条提交，走完整审核闭环。</p>`

  const contrib = [...CONTRIB_SEED, ...(state.contrib || [])].sort((a, b) => b.pts - a.pts).slice(0, 8)
  $('#contribList').innerHTML = contrib.map((c, i) => `<div class="crow">
    <span class="av">${esc(c.name.charAt(0))}</span>
    <span class="cn2">${esc(c.name)}<small>${esc(c.note || '')}</small></span>
    <span class="pts">${c.pts}</span>
  </div>`).join('')
}

/* ===================== 渲染：收藏夹 ===================== */
function orderedFavs() {
  const set = new Set(state.favs)
  const order = (state.favOrder || []).filter((id) => set.has(id))
  for (const id of state.favs) if (!order.includes(id)) order.push(id)
  return order.map((id) => state.items.find((x) => x.id === id)).filter(Boolean)
}
function renderSaved() {
  const list = orderedFavs()
  $('#savedCount').textContent = `（${list.length}）`
  $('#leadDays').textContent = `${state.leadDays} 天`
  $('#swEnding').setAttribute('aria-checked', String(state.swEnding))
  $('#swFavOnly').setAttribute('aria-checked', String(state.swFavOnly))
  $('#kwTags').innerHTML = state.keywords.length
    ? state.keywords.map((k, i) => `<span class="kw">${esc(k)}<button data-delkw="${i}" aria-label="取消订阅 ${esc(k)}">${icon('x')}</button></span>`).join('')
    : '<span style="font-size:11.8px;color:var(--faint)">还没有订阅关键词</span>'
  $('#savedGrid').innerHTML = list.length ? list.map((it, i) => `<div class="srow" draggable="true" data-sid="${esc(it.id)}" style="--c1:${it.c1};--c2:${it.c2}">
    <span class="grip" aria-hidden="true">${icon('drag')}</span>
    <span class="sm2">${esc((it.brand || it.ip || '联').charAt(0))}</span>
    <span class="st"><b>${esc(it.title)}</b><span>${esc(CATMAP[it.cat].label)} · ${it.start ? fmtMD(it.start) + ' 开售' : fmtMD(it.pubDate) + ' 官宣'}${it.end ? ' → ' + fmtMD(it.end) : ''} · ${STATUS[it.status].label}</span></span>
    <span class="sa">
      <button class="act" data-move="up" data-id="${esc(it.id)}" aria-label="上移" ${i === 0 ? 'disabled style="opacity:.3;pointer-events:none"' : ''}>${icon('up')}</button>
      <button class="act" data-move="down" data-id="${esc(it.id)}" aria-label="下移" ${i === list.length - 1 ? 'disabled style="opacity:.3;pointer-events:none"' : ''}>${icon('down')}</button>
      <button class="act" data-act="remind" data-id="${esc(it.id)}" aria-pressed="${!!state.reminders[it.id]}" aria-label="提醒">${icon('bell')}</button>
      <button class="act" data-open="${esc(it.id)}" aria-label="查看详情">${icon('right')}</button>
      <button class="act" data-act="fav" data-id="${esc(it.id)}" aria-pressed="true" aria-label="取消收藏">${icon('heart-fill')}</button>
    </span>
  </div>`).join('') : `<div class="state" style="padding:40px 20px">
    <svg class="art" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.3"><use href="#i-heart"/></svg>
    <h3>清单还是空的</h3><p>在雷达里点心形收藏联名，这里会生成你自己的抢购顺序，可导出到系统日历。</p>
    <div class="row"><button class="btn primary" data-goto="radar">${icon('grid')}去雷达挑</button></div></div>`
}

/* ===================== Toast / 撤销 ===================== */
let undoStack = null
function toast(msg, tone = 'ok', undo = null) {
  const el = document.createElement('div')
  el.className = 'toast'; el.dataset.tone = tone
  const ic = { ok: 'check', warn: 'alert', bad: 'alert', info: 'info' }[tone] || 'check'
  el.innerHTML = `<span class="ti">${icon(ic)}</span><span class="tt">${esc(msg)}</span>` + (undo ? '<button class="undo">撤销</button>' : '')
  $('#toasts').appendChild(el)
  if (undo) {
    undoStack = undo
    el.querySelector('.undo').addEventListener('click', () => {
      const fn = undoStack; undoStack = null
      if (fn) fn()
      dismiss()
      toast('已撤销', 'info')
    })
  }
  const dismiss = () => { el.dataset.out = '1'; setTimeout(() => el.remove(), 240) }
  setTimeout(dismiss, undo ? 6200 : 3200)
  while ($('#toasts').children.length > 3) $('#toasts').firstElementChild.remove()
}

/* ===================== 变更操作 ===================== */
function toggleFav(id, silent = false) {
  const i = state.favs.indexOf(id)
  const it = state.items.find((x) => x.id === id)
  if (i >= 0) {
    state.favs.splice(i, 1)
    state.favOrder = state.favOrder.filter((x) => x !== id)
    if (!silent) toast(`已取消收藏「${(it && (it.brand || it.ip)) || '联名'}」`, 'info')
  } else {
    state.favs.push(id)
    if (!state.favOrder.includes(id)) state.favOrder.push(id)
    if (!silent) toast(`已收藏「${(it && (it.brand || it.ip)) || '联名'}」`, 'ok')
  }
  persist(); renderAll()
}
function toggleRemind(id) {
  const it = state.items.find((x) => x.id === id)
  if (state.reminders[id]) { delete state.reminders[id]; toast('已取消开售提醒', 'info') }
  else {
    state.reminders[id] = { at: Date.now(), lead: state.leadDays }
    toast(`已设提醒：开售前 ${state.leadDays} 天${it && it.start ? '（' + fmtMD(it.start) + '）' : ''}`, 'ok')
  }
  persist(); renderAll()
}
function deleteItems(ids) {
  for (const id of ids) rememberExportBase(id)
  const snapshot = { deleted: [...(state.deleted || [])], extra: [...(state.extra || [])], favs: [...state.favs], favOrder: [...state.favOrder] }
  const removed = state.items.filter((x) => ids.includes(x.id))
  state.deleted = [...new Set([...(state.deleted || []), ...ids])]
  state.extra = (state.extra || []).filter((x) => !ids.includes(String(x.id)))
  state.favs = state.favs.filter((x) => !ids.includes(x))
  state.favOrder = state.favOrder.filter((x) => !ids.includes(x))
  if (ids.includes(state.drawerId)) closeDrawer()
  applyLocalMutations(); persist(); buildSourceHealth(); renderAll()
  toast(`已删除 ${removed.length} 条（本地标记，可导出回灌云端）`, 'warn', () => {
    state.deleted = snapshot.deleted; state.extra = snapshot.extra
    state.favs = snapshot.favs; state.favOrder = snapshot.favOrder
    applyLocalMutations(); persist(); buildSourceHealth(); renderAll()
  })
}
function moveFav(id, dir) {
  const order = orderedFavs().map((x) => x.id)
  const i = order.indexOf(id)
  const j = dir === 'up' ? i - 1 : i + 1
  if (i < 0 || j < 0 || j >= order.length) return
  ;[order[i], order[j]] = [order[j], order[i]]
  state.favOrder = order
  persist(); renderSaved()
}

/* ===================== .ics 导出 ===================== */
function icsEscape(s) { return String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n') }
function buildICS(list) {
  const now = new Date()
  const stamp = `${now.getUTCFullYear()}${pad2(now.getUTCMonth() + 1)}${pad2(now.getUTCDate())}T${pad2(now.getUTCHours())}${pad2(now.getUTCMinutes())}${pad2(now.getUTCSeconds())}Z`
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//lianming-hot//collab radar//CN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:联名速递 · 我的联名清单']
  for (const it of list) {
    const s = it.start || it.pubDate
    if (!s) continue
    const dt = s.replace(/-/g, '')
    const e = it.end ? addDays(it.end, 1).replace(/-/g, '') : addDays(s, 1).replace(/-/g, '')
    lines.push('BEGIN:VEVENT', `UID:${icsEscape(it.id)}@lianming`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${dt}`, `DTEND;VALUE=DATE:${e}`)
    lines.push(`SUMMARY:${icsEscape((it.brand ? it.brand + ' × ' : '') + (it.ip || it.title))}`)
    lines.push(`DESCRIPTION:${icsEscape(it.title + (it.product ? '｜商品：' + it.product : '') + (it.url ? '｜原文：' + it.url : ''))}`)
    if (it.url) lines.push(`URL:${icsEscape(it.url)}`)
    lines.push(`CATEGORIES:${icsEscape(CATMAP[it.cat].label)}`)
    if (it.status !== 'ended') {
      lines.push('BEGIN:VALARM', `TRIGGER:-P${state.leadDays}D`, 'ACTION:DISPLAY', `DESCRIPTION:${icsEscape('开售提醒：' + it.title)}`, 'END:VALARM')
      if (state.swEnding && it.end) lines.push('BEGIN:VALARM', 'TRIGGER:-P3D', 'ACTION:DISPLAY', `DESCRIPTION:${icsEscape('即将结束：' + it.title)}`, 'END:VALARM')
    }
    lines.push('END:VEVENT')
  }
  lines.push('END:VCALENDAR')
  return lines.join('\r\n')
}
function download(name, text, mime = 'text/calendar;charset=utf-8') {
  const blob = new Blob([text], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = name
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1500)
}

/* ===================== 模态：爆料 / 导出 ===================== */
function openModal(kind, payload) {
  state.modal = kind
  const m = $('#modal')
  m.innerHTML = kind === 'submit' ? submitFormHTML() : exportHTML(payload)
  m.dataset.on = '1'; m.setAttribute('aria-hidden', 'false')
  $('#scrim').dataset.on = '1'
  document.body.style.overflow = 'hidden'
  setTimeout(() => { const f = m.querySelector('input,button,select'); if (f) f.focus() }, 60)
}
function closeModal() {
  state.modal = null
  const m = $('#modal')
  m.dataset.on = '0'; m.setAttribute('aria-hidden', 'true'); m.innerHTML = ''
  if ($('#drawer').dataset.on !== '1') { $('#scrim').dataset.on = '0'; document.body.style.overflow = '' }
}
function submitFormHTML() {
  return `<div class="sheet">
    <div class="mhead"><div><h3>爆料一条联名</h3><p>机器抓不到门店物料、区域限定和海外快闪。你补的这条会进采集台审核队列，采纳后计入贡献榜。</p></div>
      <button class="iconbtn" data-close-modal aria-label="关闭">${icon('x')}</button></div>
    <div class="mbody"><form id="subForm" novalidate>
      <div class="f2">
        <div class="field"><label for="s_brand">品牌 <span class="req">*</span></label><input id="s_brand" name="brand" placeholder="如 瑞幸咖啡" maxlength="40" required><div class="err">请填写品牌</div></div>
        <div class="field"><label for="s_ip">IP <span class="req">*</span></label><input id="s_ip" name="ip" placeholder="如 线条小狗" maxlength="40" required><div class="err">请填写 IP 名</div></div>
      </div>
      <div class="field"><label for="s_title">一句话说明 <span class="req">*</span></label><input id="s_title" name="title" placeholder="如 瑞幸 × 线条小狗 冬季回归，买指定饮品送杯套" maxlength="120" required><div class="err">请写一句说明</div></div>
      <div class="f2">
        <div class="field"><label for="s_cat">IP 类型</label><select id="s_cat" name="cat">${CATS.map((c) => `<option value="${c.k}">${c.label}</option>`).join('')}</select></div>
        <div class="field"><label for="s_region">地区</label><select id="s_region" name="region"><option value="cn">国内</option><option value="overseas">海外</option></select></div>
      </div>
      <div class="f2">
        <div class="field"><label for="s_start">开始日</label><input id="s_start" name="start" type="date"></div>
        <div class="field"><label for="s_end">结束日</label><input id="s_end" name="end" type="date"><div class="hint">长期活动可留空</div></div>
      </div>
      <div class="f2">
        <div class="field"><label for="s_scope">限定范围</label><select id="s_scope" name="scope"><option value="national">全国</option><option value="city">城市限定</option><option value="online">仅线上</option><option value="overseas">海外限定</option></select></div>
        <div class="field"><label for="s_cities">限定城市</label><input id="s_cities" name="cities" placeholder="上海、成都"></div>
      </div>
      <div class="field"><label for="s_url">官方来源链接 <span class="req">*</span></label><input id="s_url" name="url" type="url" placeholder="https://官方微博 / 公众号 / 门店公告" required><div class="err">需要 http(s) 链接，只收官方已确认</div><div class="hint">传闻、网传、疑似一律不收</div></div>
      <div class="field"><label for="s_note">补充说明</label><textarea id="s_note" name="note" placeholder="商品、价格、抢购难度、门店位置…" maxlength="300"></textarea></div>
    </form></div>
    <div class="mfoot"><span style="font-size:11.8px;color:var(--sub)">提交后进入待审队列</span><span class="spacer"></span>
      <button class="btn" data-close-modal>取消</button>
      <button class="btn primary" id="btnDoSubmit">${icon('send')}提交爆料</button></div>
  </div>`
}
function doSubmit() {
  const f = $('#subForm')
  let bad = false
  const mark = (n, invalid) => { const el = f[n].closest('.field'); el.dataset.invalid = invalid ? '1' : '0'; if (invalid) bad = true }
  mark('brand', !f.brand.value.trim())
  mark('ip', !f.ip.value.trim())
  mark('title', !f.title.value.trim())
  const url = f.url.value.trim()
  mark('url', !/^https?:\/\/.+/i.test(url))
  if (bad) { toast('请先补齐标红的必填项', 'bad'); return }
  if (f.start.value && f.end.value && f.end.value < f.start.value) { mark('end', true); toast('结束日不能早于开始日', 'bad'); return }
  const rumor = /传闻|网传|或将|疑似|据传|爆料|谣言|有望|未定(?!事件簿)/
  if (rumor.test(f.title.value) || rumor.test(f.note.value)) { toast('只收官方已确认，传闻类线索不予收录', 'warn'); return }
  const cat = f.cat.value
  const sub = {
    id: 'sub-' + Date.now(), brand: f.brand.value.trim(), ip: f.ip.value.trim(), title: f.title.value.trim(),
    cat, catLabel: CATMAP[cat].label, region: f.region.value, start: f.start.value || null, end: f.end.value || null,
    regionScope: f.scope.value, cities: f.cities.value.split(/[、,，]/).map((s) => s.trim()).filter(Boolean),
    url, note: f.note.value.trim(), status: 'pending', at: Date.now(),
  }
  state.subs = [sub, ...(state.subs || [])]
  persist(); closeModal(); renderAll()
  toast('爆料已提交，去采集台审核采纳', 'ok')
  setView('console')
}
function acceptSub(id) {
  const s = (state.subs || []).find((x) => x.id === id)
  if (!s || s.status !== 'pending') return
  const raw = {
    id: 'local-' + s.id, title: s.title, brand: s.brand, ip_name: s.ip, url: s.url,
    source: '访客爆料·' + s.brand, pub_date: dstr(new Date(s.at)), category: s.cat, region: s.region,
    start_date: s.start, end_date: s.end, brand_track: guessTrack(s.brand, s.title),
    region_scope: s.regionScope, cities: JSON.stringify(s.cities), product: s.note.slice(0, 60),
    date_source: '爆料人工录入', _local: true,
  }
  state.extra = [raw, ...(state.extra || [])]
  s.status = 'accepted'
  state.contrib = [...(state.contrib || []), { name: '我（站长采纳）', note: s.brand + ' × ' + s.ip, pts: 20 }]
  applyLocalMutations(); persist(); buildSourceHealth(); renderAll()
  toast(`已采纳入库：${s.brand} × ${s.ip}`, 'ok', () => {
    state.extra = (state.extra || []).filter((x) => x.id !== raw.id)
    s.status = 'pending'
    state.contrib = (state.contrib || []).filter((c) => !(c.name === '我（站长采纳）' && c.note === s.brand + ' × ' + s.ip))
    applyLocalMutations(); persist(); buildSourceHealth(); renderAll()
  })
}
// 仅在首次变更时记录原始云行。刷新后不可用更新的云值给旧草稿补证。
let exportRows = new Map()
function rememberExportBase(id) {
  state.changeBase ||= {}
  if (state.preview || !exportRows.has(id)) { delete state.changeBase[id]; return }
  if (state.overrides?.[id] || state.deleted?.includes(id)) return
  state.changeBase[id] = exportRows.get(id)
}
function exportHTML(payload) {
  const text = payload || ''
  return `<div class="sheet">
    <div class="mhead"><div><h3>导出回灌云端</h3><p>下载 JSON，再跑 <code style="font-family:var(--font-mono);font-size:12px">node src/ingest-leads.js &lt;json路径&gt;</code> 生成待审核 SQL。预览和缺少原始云行的变更不能回灌，新增只列候选。</p></div>
      <button class="iconbtn" data-close-modal aria-label="关闭">${icon('x')}</button></div>
    <div class="mbody">
      <div class="field"><label>变更内容</label><textarea readonly style="min-height:220px;font-family:var(--font-mono);font-size:11.6px">${esc(text)}</textarea></div>
    </div>
    <div class="mfoot"><span class="spacer"></span><button class="btn" data-close-modal>关闭</button>
      <button class="btn" id="btnCopyExport">${icon('copy')}复制</button>
      <button class="btn primary" id="btnDlExport">${icon('download')}下载 JSON</button></div>
  </div>`
}
function exportPayload() {
  const before = {}, changes = {}
  for (const id of new Set([...Object.keys(state.overrides || {}), ...(state.deleted || [])])) {
    const row = state.changeBase?.[id]
    if (!row || state.preview || !exportRows.has(id)) continue
    before[id] = row
    const original = normalize(row)
    const diff = Object.entries(state.overrides?.[id] || {}).filter(([k,v]) => JSON.stringify(original[k]) !== JSON.stringify(v))
    changes[id] = Object.fromEntries(diff)
    if (!diff.some(([k]) => k === 'start' || k === 'end')) delete changes[id].dateSource
  }
  return JSON.stringify({
    exportedAt: new Date().toISOString(),
    cloudExport: !state.preview && exportRows.size > 0, before, changes,
    overrides: state.overrides || {},
    deleted: state.deleted || [],
    extra: state.extra || [],
    acceptedSubs: (state.subs || []).filter((s) => s.status === 'accepted'),
  }, null, 2)
}

/* ===================== 视图切换 ===================== */
function setView(v) {
  // 非管理员不可进入后台视图（采集台 / 收藏夹）
  if (!isAdmin && (v === 'console' || v === 'saved')) return
  state.view = v
  document.body.dataset.view = v
  $$('.view').forEach((el) => { el.dataset.active = el.id === 'view-' + v ? '1' : '0' })
  $$('.navtab').forEach((b) => { if (b.dataset.view === v) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current') })
  const showHero = v === 'radar'
  $('#hero').style.display = showHero ? '' : 'none'
  $('.ticker').style.display = showHero ? '' : 'none'
  $('#toolbar').style.display = (v === 'radar') ? '' : 'none'
  if (v === 'calendar') renderCalendar()
  if (v === 'ips') renderIps()
  if (v === 'console') renderConsole()
  if (v === 'saved') renderSaved()
  if (v === 'radar') renderGrid()
  window.scrollTo({ top: 0, behavior: 'smooth' })
}
function renderAll() {
  renderHero(); renderToolbar()
  if (state.view === 'radar') renderGrid()
  if (state.view === 'calendar') renderCalendar()
  if (state.view === 'ips') renderIps()
  if (state.view === 'console') renderConsole()
  if (state.view === 'saved') renderSaved()
  if (state.drawerId) renderDrawer()
  $('#footNote').textContent = state.preview
    ? '本地预览数据 · 真实站点读云数据库'
    : `数据每日 08:00 自动采集 · 最近读取 ${state.loadedAt ? state.loadedAt.toLocaleTimeString('zh-CN') : '—'}`
}

/* ===================== 事件 ===================== */
function bind() {
  // 导航
  $('#navTabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-view]'); if (b) setView(b.dataset.view)
  })
  document.addEventListener('click', (e) => {
    const g = e.target.closest('[data-goto]'); if (g) { setView(g.dataset.goto); return }
    const jc = e.target.closest('[data-jumpcat]')
    if (jc) { state.cat = jc.dataset.jumpcat; state.page = 1; persist(); setView('radar'); renderAll(); return }
    const jq = e.target.closest('[data-jumpq]')
    if (jq) { state.q = jq.dataset.jumpq; state.cat = 'all'; state.page = 1; persist(); setView('radar'); renderAll(); return }
    const op = e.target.closest('[data-open]')
    if (op) { openDrawer(op.dataset.open, op.dataset.edit === '1'); return }
    const act = e.target.closest('[data-act]')
    if (act) {
      const id = act.dataset.id
      if (act.dataset.act === 'fav') { toggleFav(id); act.classList.add('pop'); setTimeout(() => act.classList.remove('pop'), 380) }
      else if (act.dataset.act === 'remind') toggleRemind(id)
      else if (act.dataset.act === 'open') openDrawer(id)
      else if (act.dataset.act === 'edit') { state.drawerEdit = true; renderDrawer() }
      else if (act.dataset.act === 'cancelEdit') { state.drawerEdit = false; renderDrawer() }
      else if (act.dataset.act === 'delete') deleteItems([id])
      return
    }
    const mv = e.target.closest('[data-move]'); if (mv) { moveFav(mv.dataset.id, mv.dataset.move); return }
    const cm = e.target.closest('[data-close-modal]'); if (cm) { closeModal(); return }
    const cl = e.target.closest('[data-clear]')
    if (cl) {
      const k = cl.dataset.clear
      if (k === 'q') state.q = ''
      else if (k === 'cat') state.cat = 'all'
      else if (k === 'track') state.track = 'all'
      else if (k === 'status') state.status = 'all'
      else if (k === 'region') state.region = 'cn'
      else if (k === 'window') state.window = 'active'
      state.page = 1; persist(); renderAll(); return
    }
    const av = e.target.closest('[data-apply]')
    if (av) {
      const v = state.views[+av.dataset.apply]
      if (v) { Object.assign(state, v.f); state.page = 1; $('#viewPop').dataset.on = '0'; $('#btnSaveView').setAttribute('aria-expanded', 'false'); persist(); renderAll(); toast(`已应用视图「${v.name}」`, 'info') }
      return
    }
    const dv = e.target.closest('[data-delview]')
    if (dv) {
      const i = +dv.dataset.delview; const removed = state.views[i]
      state.views.splice(i, 1); persist(); renderViewList()
      toast(`已删除视图「${removed.name}」`, 'warn', () => { state.views.splice(i, 0, removed); persist(); renderViewList() })
      return
    }
    const tk = e.target.closest('[data-takelead]')
    if (tk) {
      const id = tk.dataset.takelead
      const l = (state.leads || []).find((x) => x.id === id)
      if (l) {
        // 待审队列来的线索（l.review）保留原文的来源/日期/地区/分类/活动期，回灌云端时不丢溯源
        const raw = {
          id: 'lead-' + id, title: l.title, brand: l.brand || '', ip_name: l.ip || '', url: l.url || '',
          source: l.review ? (l.source || '人工线索') : '人工线索',
          pub_date: l.review ? (l.pub || dstr(new Date())) : dstr(new Date()),
          category: l.cat || 'other', region: l.region || 'cn',
          start_date: l.start || null, end_date: l.end || null,
          date_source: l.review ? '待审队列采纳' : '人工线索采纳',
          _local: true,
        }
        state.extra = [raw, ...(state.extra || [])]
        state.leads = state.leads.filter((x) => x.id !== id)
        state.leadDone = [...new Set([...(state.leadDone || []), id])]
        applyLocalMutations(); persist(); buildSourceHealth(); renderAll()
        toast('线索已采纳入库', 'ok', () => {
          state.extra = (state.extra || []).filter((x) => x.id !== raw.id)
          state.leads = [l, ...state.leads]
          state.leadDone = (state.leadDone || []).filter((x) => x !== id)
          applyLocalMutations(); persist(); buildSourceHealth(); renderAll()
        })
      }
      return
    }
    const sk = e.target.closest('[data-skiplead]')
    if (sk) {
      const id = sk.dataset.skiplead; const l = (state.leads || []).find((x) => x.id === id)
      state.leads = state.leads.filter((x) => x.id !== id)
      state.leadDone = [...new Set([...(state.leadDone || []), id])]
      persist(); renderConsole()
      toast('已忽略该线索', 'info', () => {
        state.leads = [l, ...state.leads]
        state.leadDone = (state.leadDone || []).filter((x) => x !== id)
        persist(); renderConsole()
      })
      return
    }
    const ac = e.target.closest('[data-accept]'); if (ac) { acceptSub(ac.dataset.accept); return }
    const rj = e.target.closest('[data-reject]')
    if (rj) {
      const s = (state.subs || []).find((x) => x.id === rj.dataset.reject)
      if (s) { s.status = 'rejected'; persist(); renderConsole(); toast('已忽略该爆料', 'info', () => { s.status = 'pending'; persist(); renderConsole() }) }
      return
    }
    const rt = e.target.closest('[data-retry]')
    if (rt) {
      const name = rt.dataset.retry
      state.sourceOverride = state.sourceOverride || {}
      state.sourceOverride[name] = 'sync'
      renderConsole()
      setTimeout(() => {
        // 重试后按最近入库与完整度重新判定，而不是无条件变绿
        buildSourceHealth()
        const s = state.sourceHealth.find((x) => x.name === name)
        state.sourceOverride[name] = s && s.health === 'down' ? 'warn' : 'ok'
        buildSourceHealth(); renderConsole()
        toast(`「${name}」重新采集完成`, state.sourceOverride[name] === 'ok' ? 'ok' : 'warn')
      }, 1100)
      return
    }
    const dk = e.target.closest('[data-delkw]')
    if (dk) { const i = +dk.dataset.delkw; const k = state.keywords[i]; state.keywords.splice(i, 1); persist(); renderSaved(); toast(`已取消订阅「${k}」`, 'info'); return }
    const day = e.target.closest('[data-day]')
    if (day) { state.calDay = day.dataset.day; renderCalendar(); return }
    // 点击空白关闭 popover
    if (!e.target.closest('.popwrap') && $('#viewPop').dataset.on === '1') {
      $('#viewPop').dataset.on = '0'; $('#btnSaveView').setAttribute('aria-expanded', 'false')
    }
  })

  // 卡片标题里的原文链接不应触发抽屉
  $('#grid').addEventListener('click', (e) => { if (e.target.closest('[data-stop]')) e.stopPropagation() }, true)

  // 搜索
  let qt = null
  $('#q').addEventListener('input', (e) => {
    clearTimeout(qt)
    const v = e.target.value
    qt = setTimeout(() => { state.q = v; state.page = 1; renderToolbar(); renderGrid() }, 130)
  })
  $('#clearQ').addEventListener('click', () => { state.q = ''; $('#q').value = ''; state.page = 1; renderAll(); $('#q').focus() })
  $('#btnSearch').addEventListener('click', () => { setView('radar'); setTimeout(() => $('#q').focus(), 120) })

  // 筛选
  $('#catChips').addEventListener('click', (e) => {
    const b = e.target.closest('[data-cat]'); if (!b) return
    state.cat = b.dataset.cat; state.page = 1; persist(); renderAll()
  })
  const selBind = (id, key, extra) => $(id).addEventListener('change', (e) => {
    state[key] = e.target.value; state.page = 1; persist(); renderAll(); if (extra) extra()
  })
  selBind('#trackSel', 'track'); selBind('#statusSel', 'status'); selBind('#regionSel', 'region')
  selBind('#windowSel', 'window'); selBind('#sortSel', 'sort')
  $('#btnDensity').addEventListener('click', () => { state.density = state.density === 'cozy' ? 'compact' : 'cozy'; persist(); renderAll() })
  $('#btnClearFilters').addEventListener('click', () => {
    Object.assign(state, { q: '', cat: 'all', track: 'all', status: 'all', region: 'cn', window: 'active', sort: 'young', page: 1 })
    $('#q').value = ''; persist(); renderAll(); toast('筛选已重置', 'info')
  })
  $('#btnMore').addEventListener('click', () => { state.page++; renderGrid() })

  // 保存视图
  $('#btnSaveView').addEventListener('click', (e) => {
    e.stopPropagation()
    const p = $('#viewPop'); const open = p.dataset.on === '1'
    p.dataset.on = open ? '0' : '1'
    $('#btnSaveView').setAttribute('aria-expanded', String(!open))
    if (!open) setTimeout(() => $('#viewName').focus(), 60)
  })
  $('#btnAddView').addEventListener('click', () => {
    const name = $('#viewName').value.trim()
    if (!name) { toast('先给视图起个名字', 'warn'); $('#viewName').focus(); return }
    state.views.push({ name, f: { q: state.q, cat: state.cat, track: state.track, status: state.status, region: state.region, window: state.window, sort: state.sort } })
    $('#viewName').value = ''; persist(); renderViewList(); toast(`视图「${name}」已保存`, 'ok')
  })
  $('#viewName').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#btnAddView').click() } })

  // 抽屉 / 模态
  $('#scrim').addEventListener('click', () => { if (state.modal) closeModal(); else closeDrawer() })
  $('#drawer').addEventListener('click', (e) => {
    if (e.target.closest('.dclose')) { if (state.drawerEdit) { state.drawerEdit = false; renderDrawer() } else closeDrawer() }
    if (e.target.closest('#btnSaveEdit')) saveEdit()
  })
  // 抽屉内右滑跟手关闭；只有横向占优才接管，纵向留给正文滚动，编辑态不拦截（避免和输入框手势打架）
  {
    const dEl = $('#drawer')
    let sw = null
    dEl.addEventListener('touchstart', (e) => {
      if (state.drawerEdit || e.touches.length !== 1) { sw = null; return }
      sw = { x: e.touches[0].clientX, y: e.touches[0].clientY, dx: 0, on: false }
    }, { passive: true })
    dEl.addEventListener('touchmove', (e) => {
      if (!sw) return
      const dx = e.touches[0].clientX - sw.x
      const dy = e.touches[0].clientY - sw.y
      if (!sw.on) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return
        if (dx <= 0 || Math.abs(dx) < Math.abs(dy) * 1.2) { sw = null; return }
        sw.on = true
        dEl.style.transition = 'none'
      }
      sw.dx = Math.max(0, dx)
      dEl.style.transform = `translateX(${sw.dx}px)`
    }, { passive: true })
    const endSwipe = () => {
      if (!sw) return
      const s = sw
      sw = null
      dEl.style.transition = ''
      dEl.style.transform = ''
      if (s.on && s.dx > Math.min(120, dEl.offsetWidth * 0.3)) closeDrawer()
    }
    dEl.addEventListener('touchend', endSwipe)
    dEl.addEventListener('touchcancel', endSwipe)
  }
  $('#modal').addEventListener('click', (e) => {
    if (e.target === $('#modal')) closeModal()
    if (e.target.closest('#btnDoSubmit')) doSubmit()
    if (e.target.closest('#btnCopyExport')) {
      const text = exportPayload()
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(() => toast('已复制到剪贴板', 'ok')).catch(() => fallbackCopy(text))
      } else fallbackCopy(text)
    }
    if (e.target.closest('#btnDlExport')) { download('lianming-changes.json', exportPayload(), 'application/json;charset=utf-8'); toast('已下载变更 JSON', 'ok') }
  })
  function fallbackCopy(text) {
    const ta = document.createElement('textarea')
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0'
    document.body.appendChild(ta); ta.select()
    try { document.execCommand('copy'); toast('已复制到剪贴板', 'ok') } catch (e) { toast('复制失败，请手动选择文本', 'warn') }
    ta.remove()
  }
  $('#btnSubmit').addEventListener('click', () => openModal('submit'))

  // 主题
  $('#btnTheme').addEventListener('click', () => {
    state.theme = state.theme === 'day' ? 'night' : 'day'
    applyTheme(); persist()
  })

  // 日历
  $('#calPrev').addEventListener('click', () => { state.calMonth = new Date(state.calMonth.getFullYear(), state.calMonth.getMonth() - 1, 1); renderCalendar() })
  $('#calNext').addEventListener('click', () => { state.calMonth = new Date(state.calMonth.getFullYear(), state.calMonth.getMonth() + 1, 1); renderCalendar() })
  $('#calToday').addEventListener('click', () => { const n = new Date(); state.calMonth = new Date(n.getFullYear(), n.getMonth(), 1); state.calDay = todayStr(); renderCalendar() })

  // 收藏夹 / 订阅
  $('#leadMinus').addEventListener('click', () => { state.leadDays = Math.max(0, state.leadDays - 1); persist(); renderSaved() })
  $('#leadPlus').addEventListener('click', () => { state.leadDays = Math.min(30, state.leadDays + 1); persist(); renderSaved() })
  $('#swEnding').addEventListener('click', () => { state.swEnding = !state.swEnding; persist(); renderSaved() })
  $('#swFavOnly').addEventListener('click', () => { state.swFavOnly = !state.swFavOnly; persist(); renderSaved() })
  $('#kwAdd').addEventListener('click', addKeyword)
  $('#kwInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addKeyword() } })
  function addKeyword() {
    const v = $('#kwInput').value.trim()
    if (!v) return
    if (state.keywords.includes(v)) { toast('已经订阅过了', 'warn'); return }
    state.keywords.push(v); $('#kwInput').value = ''; persist(); renderSaved(); renderToolbar()
    toast(`已订阅「${v}」`, 'ok')
  }
  $('#btnExportIcs').addEventListener('click', () => {
    let list = orderedFavs()
    if (state.swFavOnly === false && !list.length) list = filtered().slice(0, 60)
    if (!list.length) { toast('没有可导出的条目', 'warn'); return }
    download('lianming-favorites.ics', buildICS(list))
    toast(`已导出 ${list.length} 条到系统日历（.ics）`, 'ok')
  })
  $('#btnClearFav').addEventListener('click', () => {
    if (!state.favs.length) { toast('清单已经是空的', 'info'); return }
    const snapF = [...state.favs], snapO = [...state.favOrder]
    state.favs = []; state.favOrder = []; persist(); renderAll()
    toast(`已清空 ${snapF.length} 条收藏`, 'warn', () => { state.favs = snapF; state.favOrder = snapO; persist(); renderAll() })
  })

  // 拖拽排序
  let dragId = null
  const sg = $('#savedGrid')
  sg.addEventListener('dragstart', (e) => {
    const row = e.target.closest('[data-sid]'); if (!row) return
    dragId = row.dataset.sid; row.dataset.drag = '1'
    e.dataTransfer.effectAllowed = 'move'
    try { e.dataTransfer.setData('text/plain', dragId) } catch (err) { /* 某些浏览器限制 */ }
  })
  sg.addEventListener('dragend', (e) => {
    const row = e.target.closest('[data-sid]'); if (row) row.dataset.drag = '0'
    $$('.srow', sg).forEach((r) => { r.dataset.over = '0' })
    dragId = null
  })
  sg.addEventListener('dragover', (e) => {
    e.preventDefault()
    const row = e.target.closest('[data-sid]'); if (!row || row.dataset.sid === dragId) return
    $$('.srow', sg).forEach((r) => { r.dataset.over = r === row ? '1' : '0' })
    e.dataTransfer.dropEffect = 'move'
  })
  sg.addEventListener('drop', (e) => {
    e.preventDefault()
    const row = e.target.closest('[data-sid]'); if (!row || !dragId) return
    const order = orderedFavs().map((x) => x.id)
    const from = order.indexOf(dragId), to = order.indexOf(row.dataset.sid)
    if (from < 0 || to < 0 || from === to) return
    order.splice(to, 0, order.splice(from, 1)[0])
    state.favOrder = order; persist(); renderSaved()
    toast('顺序已更新', 'info')
  })

  // 错误态按钮（动态渲染，用委托）
  document.addEventListener('click', (e) => {
    if (e.target.closest('#btnRetry')) { state.preview = false; loadData() }
    if (e.target.closest('#btnPreview')) { state.preview = true; state.error = null; loadData() }
    if (e.target.closest('#btnEmptyReset')) { $('#btnClearFilters').click() }
    if (e.target.closest('#btnEmptySubmit')) openModal('submit')
    if (e.target.closest('#btnExportChanges')) openModal('export', exportPayload())
  })

  // 键盘
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (state.modal) closeModal()
      else if (state.drawerId) { if (state.drawerEdit) { state.drawerEdit = false; renderDrawer() } else closeDrawer() }
      else if ($('#viewPop').dataset.on === '1') { $('#viewPop').dataset.on = '0'; $('#btnSaveView').setAttribute('aria-expanded', 'false') }
    }
    if (e.key === '/' && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) {
      e.preventDefault(); setView('radar'); setTimeout(() => $('#q').focus(), 100)
    }
  })

  // 导出变更入口（页脚，仅站长）
  const f = document.createElement('button')
  f.className = 'btn sm'; f.id = 'btnExportChanges'
  f.setAttribute('data-admin-only', '')
  f.innerHTML = icon('download') + '导出本地变更'
  f.style.marginLeft = '10px'
  $('footer .wrap').appendChild(f)
}
function applyTheme() {
  document.documentElement.dataset.theme = state.theme
  $('#btnTheme').setAttribute('aria-pressed', String(state.theme === 'night'))
  $('#btnTheme').innerHTML = icon(state.theme === 'night' ? 'sun' : 'moon')
  $('#btnTheme').setAttribute('aria-label', state.theme === 'night' ? '切换日间模式' : '切换夜间模式')
  const mt = document.querySelector('meta[name="theme-color"]')
  if (mt) mt.content = state.theme === 'night' ? '#170e1c' : '#fff6ee'
}

/* ===================== 计时器 ===================== */
function startTimers() {
  if (cdTimer) clearInterval(cdTimer)
  cdTimer = setInterval(() => {
    const t = todayStr()
    $$('[data-cd]').forEach((el) => {
      const it = state.items.find((x) => x.id === el.dataset.cd)
      if (!it || !it.end) return
      const n = dayDiff(it.end, t)
      el.textContent = n >= 0 ? `剩 ${n} 天` : '已结束'
    })
  }, 30000)
}

/* ===================== 启动 ===================== */
restore()
applyTheme()
bind()
startTimers()
renderToolbar()
loadData()
