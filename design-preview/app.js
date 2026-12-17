/* 联名速递 · 视觉验证稿
   数据全部来自真实采集（data/lianming.json）与已抓取核对的《一周联名事件》原文。
   没有编造的价格、日期、榜单或用户计数。 */

const $ = (s, r = document) => r.querySelector(s)
const $$ = (s, r = document) => [...r.querySelectorAll(s)]
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const pad = (n) => String(n).padStart(2, '0')
const dstr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const TODAY = dstr(new Date())
const parseD = (s) => { if (!s) return null; const m = String(s).slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null }
const diff = (a, b) => Math.round((parseD(a) - parseD(b)) / 86400000)
const md = (s) => { const d = parseD(s); return d ? `${d.getMonth() + 1}.${pad(d.getDate())}` : '—' }
const cn = (s) => { const d = parseD(s); return d ? `${d.getFullYear()} 年 ${d.getMonth() + 1} 月 ${d.getDate()} 日` : '—' }
const icon = (n) => `<svg aria-hidden="true"><use href="#i-${n}"/></svg>`
const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) } return Math.abs(h) }

const CATS = {
  tea: { label: '茶饮咖啡', glyph: 'cup' }, food: { label: '餐饮零食', glyph: 'cup' },
  toy: { label: '潮玩卡通', glyph: 'plush' }, anime: { label: '动漫', glyph: 'book' },
  game: { label: '游戏', glyph: 'pad' }, fashion: { label: '服饰鞋包', glyph: 'tee' },
  culture: { label: '文创艺术', glyph: 'book' }, beauty: { label: '美妆个护', glyph: 'lip' },
  life: { label: '生活数码', glyph: 'box' },
}
const TRACKS = { tea: '茶饮咖啡', food: '餐饮零食', toy: '潮玩零售', game: '游戏电竞', anime: '动漫周边', fashion: '服饰鞋包', culture: '文创艺术', beauty: '美妆个护', life: '生活数码' }
const GATES = ['免费领', '套餐赠', '加价购', '直接买', '预售', '抽选', '预约', '任务兑', '券兑换', '储值任务', '购机赠', '门店购', '到店领', '游戏内', '未公布']
const STATUS = {
  upcoming: { label: '即将开售', c: 'var(--grape)' },
  ending: { label: '最后冲刺', c: 'var(--red)' },
  live: { label: '进行中', c: 'var(--green)' },
  ended: { label: '已结束', c: 'var(--sub)' },
}

/* ---------------- 数据规整 ---------------- */
const RAW = window.LM_DATA || []
const items = RAW.map((r) => {
  const it = { ...r, track: r.track || 'life', cat: CATS[r.track] ? r.track : (r.cat || 'life') }
  it.cat = CATS[it.cat] ? it.cat : 'life'
  it.start = r.start || null
  it.end = r.end || null
  it.pub = r.date || null
  it.status = status(it)
  it.cd = countdown(it)
  it.heat = 0
  return it
})
function status(it) {
  if (it.start && it.start >= TODAY) return 'upcoming'
  if (it.end && it.end < TODAY) return 'ended'
  if (it.end && diff(it.end, TODAY) <= 3) return 'ending'
  return 'live'
}
function countdown(it) {
  if (it.status === 'upcoming') { const n = diff(it.start, TODAY); return n === 0 ? '今天开售' : `${n} 天后开售` }
  if (it.status === 'ended') return '已结束'
  if (it.end) { const n = diff(it.end, TODAY); return n === 0 ? '今天结束' : `剩 ${n} 天` }
  return '结束日未官宣'
}
const ipCount = {}
items.forEach((it) => { const k = it.ip || '未署名'; ipCount[k] = (ipCount[k] || 0) + 1 })
items.forEach((it) => { it.heat = ipCount[it.ip || '未署名'] || 1 })

/* ---------------- 状态 ---------------- */
const LS = 'lm.preview.v1'
const state = {
  view: 'feed', q: '', status: 'all', cat: 'all', track: 'all', region: 'all', gate: 'all',
  buyOnly: true, verifiedOnly: true, wantOnly: false, sort: 'rec',
  density: window.innerWidth <= 860 ? 2 : 4,
  wants: [], order: [], follows: [], views: [], bulk: [], bulkMode: false,
  theme: 'cream', mode: 'day', ip: null,
}
try { Object.assign(state, JSON.parse(localStorage.getItem(LS) || '{}')) } catch {}
state.bulk = []; state.bulkMode = false; state.ip = null
const save = () => {
  const { wants, order, follows, views, theme, mode, density, sort } = state
  localStorage.setItem(LS, JSON.stringify({ wants, order, follows, views, theme, mode, density, sort }))
}
const wanted = (id) => state.wants.includes(id)

/* ---------------- 筛选与排序 ---------------- */
function matches(it) {
  if (state.buyOnly && !it.buyable) return false
  if (state.verifiedOnly && it.verified === '待核') return false
  if (state.wantOnly && !wanted(it.id)) return false
  if (state.status !== 'all' && it.status !== state.status) return false
  if (state.cat !== 'all' && it.cat !== state.cat) return false
  if (state.track !== 'all' && it.track !== state.track) return false
  if (state.region !== 'all' && it.region !== state.region) return false
  if (state.gate !== 'all' && it.gate !== state.gate) return false
  if (state.q) {
    const hay = `${it.title} ${it.brand} ${it.ip} ${it.sum} ${(it.ch || []).join(' ')} ${(it.cities || []).join(' ')} ${TRACKS[it.track] || ''}`.toLowerCase()
    if (!hay.includes(state.q.toLowerCase())) return false
  }
  return true
}
function recency(it) {
  if (!it.pub) return 0
  const d = diff(TODAY, it.pub)
  if (d <= 3) return 100; if (d <= 7) return 86; if (d <= 14) return 68
  if (d <= 30) return 50; if (d <= 60) return 28; return 8
}
function gateRank(it) {
  if (it.gate === '免费领') return 0
  if (it.price != null) return 1 + Math.min(it.price, 2000) / 2000
  if (['套餐赠', '购机赠', '到店领', '任务兑', '券兑换'].includes(it.gate)) return 1.5
  if (it.gate === '未公布') return 3
  return 2
}
function filtered() {
  const list = items.filter(matches)
  const followed = (it) => state.follows.includes(it.ip) || state.follows.includes(it.brand)
  const cmp = {
    rec: (a, b) => score(b) - score(a) || (b.pub || '').localeCompare(a.pub || ''),
    new: (a, b) => (b.pub || '').localeCompare(a.pub || ''),
    start: (a, b) => {
      const au = a.status === 'upcoming' ? 0 : 1, bu = b.status === 'upcoming' ? 0 : 1
      if (au !== bu) return au - bu
      return (a.start ? diff(a.start, TODAY) : 9999) - (b.start ? diff(b.start, TODAY) : 9999)
    },
    cheap: (a, b) => gateRank(a) - gateRank(b) || (b.pub || '').localeCompare(a.pub || ''),
    hot: (a, b) => b.heat - a.heat || (b.pub || '').localeCompare(a.pub || ''),
  }
  function score(it) {
    let s = recency(it)
    if (it.status === 'upcoming' || it.status === 'ending') s += 14
    if (it.waves.length) s += 10
    if (it.price != null) s += 6
    if (followed(it)) s += 40
    if (wanted(it.id)) s += 12
    if (!it.end && it.pub && diff(TODAY, it.pub) > 45) s -= 30
    return s
  }
  const base = cmp[state.sort] || cmp.rec
  return list.sort((a, b) => (a.status === 'ended' ? 1 : 0) - (b.status === 'ended' ? 1 : 0) || base(a, b))
}

/* ---------------- 封面 ---------------- */
function coverVars(it) {
  const c = CATS[it.cat] || CATS.life
  return `--cc:var(--c-${it.cat});--ci:var(--i-${it.cat})`
}
function pairTint(it) {
  const h = hash(it.ip || it.brand || it.title)
  const hues = [[340, 292], [262, 210], [162, 190], [24, 340], [200, 262], [330, 20]]
  const [a, b] = hues[h % hues.length]
  return `--t1:hsl(${a} 72% 56%);--t2:hsl(${b} 70% 48%)`
}
function quietHTML(it, big) {
  const g = (CATS[it.cat] || CATS.life).glyph
  const b = it.brand || it.ip || '联名'
  return `<div class="quiet">
    <svg class="qg" viewBox="0 0 80 90" aria-hidden="true"><use href="#i-${g}"/></svg>
    <div class="qb">${esc(b)}</div>
    ${it.brand && it.ip ? `<div class="qi">${esc(it.ip)}</div>` : ''}
  </div>`
}
function gateText(it) {
  if (it.gate === '未公布') return '门槛未公布'
  if (it.gate === '免费领') return '免费领'
  if (it.price != null && ['加价购', '直接买', '预售', '券兑换'].includes(it.gate)) {
    const p = it.price < 1 ? it.price.toFixed(2) : Math.round(it.price)
    return `${it.gate} <b>¥${p}</b>`
  }
  return esc(it.gate)
}
function cardHTML(it, i) {
  const st = STATUS[it.status]
  const has = !!it.image
  const fresh = it.pub && diff(TODAY, it.pub) <= 3
  return `<article class="card" data-id="${esc(it.id)}" data-want="${wanted(it.id) ? 1 : 0}" data-fresh="${fresh ? 1 : 0}" style="${coverVars(it)};transition-delay:${Math.min(i, 14) * 22}ms">
    <button class="bulk" data-bulk="${esc(it.id)}" aria-pressed="${state.bulk.includes(it.id)}" aria-label="选择 ${esc(it.title)}">${icon('check')}</button>
    <div class="cover ${has ? 'hasimg' : ''}" data-open="${esc(it.id)}" role="button" tabindex="0" aria-label="查看 ${esc(it.title)} 详情">
      ${has ? `<img src="${esc(it.image)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-fallback="${esc(it.id)}">` : ''}
      ${has ? '' : quietHTML(it)}
      <div class="scrim"></div>
      <span class="badge" data-s="${it.status}"><i></i>${st.label}</span>
      <span class="gate" data-g="${esc(it.gate)}">${gateText(it)}</span>
    </div>
    <button class="want" data-want-btn="${esc(it.id)}" aria-pressed="${wanted(it.id)}" aria-label="${wanted(it.id) ? '移出谷柜' : '加入谷柜'}：${esc(it.title)}">${icon(wanted(it.id) ? 'heart-f' : 'heart')}</button>
    <div class="cbody" data-open="${esc(it.id)}" role="button" tabindex="0">
      <h3 class="ctitle">${it.brand ? `${esc(it.brand)}<span class="x">×</span><span class="ipn">${esc(it.ip)}</span>` : `<span class="ipn">${esc(it.ip)}</span>`}</h3>
      <p class="csum">${esc(it.sum)}</p>
      <span class="ctag">${(CATS[it.cat] || CATS.life).label}${it.region === 'overseas' ? ' · 海外' : ''}${it.kind === 'popup' ? ' · 快闪' : ''}</span>
      <div class="cfoot"><span class="cdate">${it.start ? md(it.start) + (it.end ? ' → ' + md(it.end) : ' 起') : (it.pub ? md(it.pub) + ' 官宣' : '日期未公布')}</span><span class="cstat" data-s="${it.status}">${esc(it.cd)}</span></div>
    </div>
  </article>`
}

/* ---------------- 瀑布流布局 ---------------- */
let layoutRaf = 0
function measureGrid(g) {
  if (!g || !g.children.length) return
  const cs = getComputedStyle(g)
  const row = parseFloat(cs.gridAutoRows) || 6
  const gap = parseFloat(cs.rowGap) || 16
  for (const c of g.children) {
    c.style.gridRowEnd = ''
    const h = c.getBoundingClientRect().height
    if (h > 0) c.style.gridRowEnd = `span ${Math.max(1, Math.ceil((h + gap) / (row + gap)))}`
  }
}
function layout() {
  measureGrid($('#grid'))
  cancelAnimationFrame(layoutRaf)
  layoutRaf = requestAnimationFrame(() => measureGrid($('#grid')))
}
let revealObs = null
function reveal() {
  const cards = $$('#grid .card')
  if (!('IntersectionObserver' in window)) { cards.forEach((c) => c.classList.add('in')); return }
  revealObs?.disconnect()
  revealObs = new IntersectionObserver((es) => {
    es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); revealObs.unobserve(e.target) } })
  }, { rootMargin: '120px' })
  cards.forEach((c) => revealObs.observe(c))
}

/* ---------------- 渲染 ---------------- */
function renderHero() {
  const live = items.filter((x) => x.buyable && x.verified !== '待核')
  const n7 = live.filter((x) => x.pub && diff(TODAY, x.pub) <= 7).length
  const soon = live.filter((x) => x.status === 'upcoming').length
  const last = live.filter((x) => x.status === 'ending').length
  $('#heroN').textContent = n7
  $('#sNew').textContent = n7
  $('#sSoon').textContent = soon
  $('#sLast').textContent = last
  $('#sWant').textContent = state.wants.length
  $('#soonN').textContent = soon + last || ''
  $('#savedN').textContent = state.wants.length || ''
  const d = parseD(TODAY)
  $('#heroDate').textContent = `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())} · 周${'日一二三四五六'[d.getDay()]}`
  $$('.sbtn').forEach((b) => {
    const j = b.dataset.jump
    const on = (j === 'new' && state.q === '' && state.status === 'all' && state.cat === 'all') ? false
      : (j === 'want' ? state.wantOnly : state.status === j)
    b.setAttribute('aria-pressed', on ? 'true' : 'false')
  })
}
function renderRail() {
  const pool = items.filter((x) => x.buyable && x.verified !== '待核')
  const up = pool.filter((x) => x.status === 'upcoming' && x.start).sort((a, b) => a.start.localeCompare(b.start))
  const end = pool.filter((x) => x.status === 'ending' && x.end).sort((a, b) => a.end.localeCompare(b.end))
  const picks = [...end, ...up].slice(0, 8)
  if (picks.length < 4) {
    const fresh = pool.filter((x) => !picks.includes(x) && x.pub).sort((a, b) => b.pub.localeCompare(a.pub)).slice(0, 4 - picks.length)
    picks.push(...fresh)
  }
  $('#soonRail').hidden = picks.length === 0
  $('#rail').innerHTML = picks.map((it) => {
    const dated = it.status === 'upcoming' || it.status === 'ending'
    const urgent = dated && (it.status === 'ending' || diff(it.start, TODAY) <= 3)
    const n = it.status === 'upcoming' ? diff(it.start, TODAY) : it.status === 'ending' ? diff(it.end, TODAY) : 0
    const tail = dated ? (n === 0 ? (it.status === 'upcoming' ? '今天开售' : '今天结束') : `${n} 天${it.status === 'upcoming' ? '后开售' : '后结束'}`) : `${md(it.pub)} 刚官宣`
    return `<button class="ticket" data-open="${esc(it.id)}" data-urgent="${urgent ? 1 : 0}" style="${pairTint(it)}">
      <span class="tm">${esc((it.brand || it.ip || '联').trim().charAt(0))}</span>
      <span class="tb">
        <span class="tn">${esc(it.brand ? it.brand + ' × ' + it.ip : it.ip)}</span>
        <span class="ts">${esc(gateText(it).replace(/<[^>]+>/g, ''))} · ${esc((CATS[it.cat] || CATS.life).label)}</span>
        <span class="tc">${tail}</span>
      </span>
    </button>`
  }).join('')
}
function renderChips() {
  const live = items.filter((x) => (!state.buyOnly || x.buyable) && (!state.verifiedOnly || x.verified !== '待核'))
  const st = [['all', '全部'], ['upcoming', '即将开售'], ['live', '进行中'], ['ending', '最后 3 天']]
  let h = st.map(([k, l]) => {
    const n = k === 'all' ? live.length : live.filter((x) => x.status === k).length
    return `<button class="chip" data-status="${k}" aria-pressed="${state.status === k}">${l}<span class="n">${n}</span></button>`
  }).join('')
  h += Object.entries(CATS).map(([k, v]) => {
    const n = live.filter((x) => x.cat === k).length
    if (!n) return ''
    return `<button class="chip" data-cat="${k}" aria-pressed="${state.cat === k}" style="--cc:var(--c-${k});--ci:var(--i-${k})">${v.label}<span class="n">${n}</span></button>`
  }).join('')
  $('#chips').innerHTML = h
}
function renderFilters() {
  const af = []
  if (state.q) af.push(['q', `搜索「${state.q}」`])
  if (state.track !== 'all') af.push(['track', TRACKS[state.track]])
  if (state.region !== 'all') af.push(['region', state.region === 'cn' ? '国内' : '海外'])
  if (state.gate !== 'all') af.push(['gate', state.gate])
  if (!state.buyOnly) af.push(['buy', '含游戏内联动'])
  if (!state.verifiedOnly) af.push(['verified', '含待核线索'])
  if (state.wantOnly) af.push(['want', '只看我想要的'])
  $('#activeFilters').innerHTML = af.map(([k, l]) => `<span class="af">${esc(l)}<button data-clear="${k}" aria-label="移除 ${esc(l)}">${icon('x')}</button></span>`).join('')
  $('#swBuy').setAttribute('aria-checked', String(state.buyOnly))
  $('#swVerified').setAttribute('aria-checked', String(state.verifiedOnly))
  $('#swWant').setAttribute('aria-checked', String(state.wantOnly))
  $('#trackSel').value = state.track
  $('#regionSel').value = state.region
  $('#gateSel').value = state.gate
  $('#sortSel').value = state.sort
  $('#viewList').innerHTML = state.views.length
    ? state.views.map((v, i) => `<div class="vrow"><button class="apply" data-apply="${i}">${esc(v.name)}</button><button class="del" data-delview="${i}" aria-label="删除视图">${icon('trash')}</button></div>`).join('')
    : '<div style="font-size:11.5px;color:var(--faint)">调好筛选后命名保存，下次一键回到这组条件。</div>'
}
function renderFeed() {
  const list = filtered()
  $('#resCount').textContent = `${list.length} 条`
  $('#resOf').textContent = `· 库内共 ${items.length} 条真实采集`
  const g = $('#grid')
  g.dataset.density = state.density
  g.innerHTML = list.map(cardHTML).join('')
  $('#feedEmpty').innerHTML = list.length ? '' : `<div class="empty">
    <svg viewBox="0 0 80 90" aria-hidden="true"><use href="#i-plush"/></svg>
    <h3>这组条件下还没有联名</h3><p>换个词，或者把「只看能买到的」关掉看看游戏内联动。</p>
    <button id="emptyReset">重置筛选</button></div>`
  $$('#grid img[data-fallback]').forEach((img) => {
    img.addEventListener('error', () => {
      const it = items.find((x) => x.id === img.dataset.fallback)
      const cover = img.closest('.cover')
      img.remove(); cover.classList.remove('hasimg')
      cover.insertAdjacentHTML('afterbegin', quietHTML(it))
      layout()
    }, { once: true })
    img.addEventListener('load', layout, { once: true })
  })
  layout(); reveal()
}
function renderSoon() {
  const pool = items.filter((x) => x.buyable && x.verified !== '待核' && ((x.status === 'upcoming' && x.start) || (x.status === 'ending' && x.end)))
  const groups = {}
  pool.forEach((it) => {
    const d = it.status === 'upcoming' ? it.start : it.end
    ;(groups[d] ||= []).push(it)
  })
  const days = Object.keys(groups).sort()
  $('#soonList').innerHTML = days.length ? days.map((d) => {
    const dt = parseD(d)
    const n = diff(d, TODAY)
    const rel = n === 0 ? '今天' : n === 1 ? '明天' : n > 0 ? `${n} 天后` : `${-n} 天前`
    return `<div class="daygroup">
      <div class="dayhead"><span class="dd">${dt.getMonth() + 1}.${pad(dt.getDate())}</span>
        <span><span class="dw">周${'日一二三四五六'[dt.getDay()]} · ${rel}</span><br><span class="dc">${groups[d].length} 条${groups[d].some((x) => x.status === 'upcoming') ? '开售' : '收尾'}</span></span>
        <span class="line"></span></div>
      ${groups[d].map((it) => `<button class="rowcard" data-open="${esc(it.id)}" data-urgent="${it.status === 'ending' || diff(it.start || it.end, TODAY) <= 3 ? 1 : 0}" style="${coverVars(it)}">
        <span class="rc">${it.image ? `<img src="${esc(it.image)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}<span class="q">${esc((it.brand || it.ip || '联').charAt(0))}</span></span>
        <span><span class="rt">${esc(it.brand ? it.brand + ' × ' + it.ip : it.ip)}</span><span class="rs">${esc(it.sum)}</span></span>
        <span class="rm"><b>${(() => { const n = it.status === 'upcoming' ? diff(it.start, TODAY) : diff(it.end, TODAY); return n === 0 ? '今天' : n + ' 天' })()}</b><span>${it.status === 'upcoming' ? '开售' : '结束'}</span></span>
      </button>`).join('')}
    </div>`
  }).join('') : `<div class="empty"><svg viewBox="0 0 80 90"><use href="#i-cal"/></svg><h3>暂时没有确切日期的开售或收尾</h3><p>原文没写日期的联名不编日期，它们在「上新」里。</p></div>`
}
function renderIpIndex() {
  const q = ($('#ipQ').value || '').trim().toLowerCase()
  const map = {}
  items.filter((x) => x.buyable).forEach((it) => {
    const k = it.ip || '未署名'
    ;(map[k] ||= { n: 0, brands: new Set(), cat: it.cat, last: '' })
    map[k].n++; if (it.brand) map[k].brands.add(it.brand)
    if ((it.pub || '') > map[k].last) map[k].last = it.pub
  })
  const list = Object.entries(map).filter(([k]) => !q || k.toLowerCase().includes(q)).sort((a, b) => b[1].n - a[1].n || b[1].last.localeCompare(a[1].last))
  $('#ipGrid').innerHTML = list.length ? list.map(([k, v]) => `<button class="ipcard" data-ip="${esc(k)}" style="--cc:var(--c-${v.cat});--ci:var(--i-${v.cat})">
    <div class="in">${esc(k)}</div><div class="ic">${v.n} 条联名 · 最近 ${md(v.last)}</div>
    <div class="ib">${esc([...v.brands].slice(0, 3).join(' / ') || '快闪 / 展览')}</div>
    ${state.follows.includes(k) ? '<div class="ic" style="color:var(--berry)">已关注</div>' : ''}
  </button>`).join('') : '<div class="empty"><h3>没找到这个本命</h3><p>库里还没有它的联名，换个词试试。</p></div>'
}
function renderIpDetail() {
  const key = state.ip
  const list = items.filter((x) => (x.ip || '未署名') === key).sort((a, b) => (b.pub || '').localeCompare(a.pub || ''))
  const brands = {}
  list.forEach((x) => { if (x.brand) brands[x.brand] = (brands[x.brand] || 0) + 1 })
  const cat = list[0]?.cat || 'life'
  const on = state.follows.includes(key)
  $('#ipIndex').hidden = true
  const el = $('#ipDetail'); el.hidden = false
  el.innerHTML = `<button class="btn sm" id="ipBack" style="margin-bottom:16px">${icon('left')}全部本命</button>
    <div class="iphead" style="${pairTint({ ip: key })}">
      <div class="big">${esc(key.charAt(0))}</div>
      <div><h2>${esc(key)}</h2><div class="meta">${list.length} 条联名 · 覆盖 ${Object.keys(brands).length} 个品牌 · 最近 ${cn(list[0]?.pub)}</div></div>
      <div class="acts">
        <button class="btn ${on ? 'on' : 'primary'}" id="ipFollow">${icon(on ? 'check' : 'heart')}${on ? '已关注' : '关注本命'}</button>
        <button class="btn" id="ipShare">${icon('share')}分享本命页</button>
      </div>
    </div>
    <div class="sechead"><h2 style="font-size:15px">它最近和谁联名</h2></div>
    <div class="brandchips">${Object.entries(brands).sort((a, b) => b[1] - a[1]).map(([b, n]) => `<span class="bchip">${esc(b)}<span class="n">${n}</span></span>`).join('') || '<span class="bchip">暂无品牌方记录</span>'}</div>
    <div class="sechead"><h2 style="font-size:15px">全部联名时间线</h2></div>
    <div class="grid" data-density="${state.density}" id="ipGridCards">${list.map(cardHTML).join('')}</div>`
  const g = $('#ipGridCards')
  const cs = getComputedStyle(g); const row = parseFloat(cs.gridAutoRows) || 6; const gap = parseFloat(cs.rowGap) || 16
  for (const c of g.children) { c.classList.add('in'); const h = c.getBoundingClientRect().height; if (h) c.style.gridRowEnd = `span ${Math.ceil((h + gap) / (row + gap))}` }
  $$('#ipGridCards img').forEach((img) => img.addEventListener('error', () => {
    const it = items.find((x) => x.id === img.closest('.card').dataset.id)
    const cover = img.closest('.cover'); img.remove(); cover.classList.remove('hasimg')
    cover.insertAdjacentHTML('afterbegin', quietHTML(it))
  }, { once: true }))
}
function orderedWants() {
  const set = new Set(state.wants)
  const ord = state.order.filter((id) => set.has(id))
  state.wants.forEach((id) => { if (!ord.includes(id)) ord.push(id) })
  return ord.map((id) => items.find((x) => x.id === id)).filter(Boolean)
}
function renderSaved() {
  const list = orderedWants()
  $('#savedList').innerHTML = list.map((it) => `<div class="srow" draggable="true" data-sid="${esc(it.id)}" style="${coverVars(it)}">
    <span class="grip" aria-hidden="true">${icon('drag')}</span>
    <span class="th">${it.image ? `<img src="${esc(it.image)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}<span class="q">${esc((it.brand || it.ip || '联').charAt(0))}</span></span>
    <span><span class="st">${esc(it.brand ? it.brand + ' × ' + it.ip : it.ip)}</span><span class="ss">${esc(gateText(it).replace(/<[^>]+>/g, ''))} · ${it.start ? md(it.start) + ' 起' : md(it.pub) + ' 官宣'} · ${esc(it.cd)}</span></span>
    <span class="sa">
      <button class="btn sm" data-open="${esc(it.id)}">详情</button>
      <button class="btn sm" data-share="${esc(it.id)}" aria-label="生成图卡">${icon('share')}</button>
      <button class="btn sm danger" data-unwant="${esc(it.id)}" aria-label="移出谷柜">${icon('trash')}</button>
    </span>
  </div>`).join('')
  $('#savedEmpty').innerHTML = list.length ? '' : `<div class="empty"><svg viewBox="0 0 80 90"><use href="#i-plush"/></svg><h3>谷柜还空着</h3><p>在卡片上点那颗心，把想要的联名收进来，开售前提醒你。</p><button data-gofeed>去逛上新</button></div>`
  bindDrag()
}
function syncBulk() {
  document.body.classList.toggle('bulkmode', state.bulkMode)
  $('#btnBulk').setAttribute('aria-pressed', String(state.bulkMode))
  $('#bulkN').textContent = `已选 ${state.bulk.length} 条`
  $$('[data-bulk]').forEach((b) => b.setAttribute('aria-pressed', String(state.bulk.includes(b.dataset.bulk))))
}
function exitBulk() { state.bulkMode = false; state.bulk = []; syncBulk() }
function renderAll() {
  renderHero(); renderRail(); renderChips(); renderFilters(); renderFeed()
  if (state.view === 'soon') renderSoon()
  if (state.view === 'ip') { state.ip ? renderIpDetail() : ($('#ipIndex').hidden = false, $('#ipDetail').hidden = true, renderIpIndex()) }
  if (state.view === 'saved') renderSaved()
  syncBulk()
}

/* ---------------- toast / undo ---------------- */
function toast(msg, action) {
  const box = $('#toasts')
  while (box.children.length >= 3) box.firstElementChild.remove()
  const el = document.createElement('div')
  el.className = 'toast'
  el.innerHTML = `${icon('sparkle')}<span>${esc(msg)}</span>${action ? `<button>${esc(action.label)}</button>` : ''}`
  $('#toasts').appendChild(el)
  const kill = () => { el.classList.add('out'); setTimeout(() => el.remove(), 260) }
  const t = setTimeout(kill, action ? 6000 : 2600)
  if (action) el.querySelector('button').onclick = () => { clearTimeout(t); action.fn(); kill() }
  return el
}
function patchWant(id) {
  const on = wanted(id)
  $$(`[data-want-btn="${id}"]`).forEach((b) => {
    b.setAttribute('aria-pressed', String(on))
    if (b.classList.contains('btn')) {
      b.classList.toggle('on', on); b.classList.toggle('primary', !on)
      b.innerHTML = icon(on ? 'heart-f' : 'heart') + (on ? '已在谷柜' : '想要')
    } else {
      b.innerHTML = icon(on ? 'heart-f' : 'heart')
      b.setAttribute('aria-label', `${on ? '移出谷柜' : '加入谷柜'}：${items.find((x) => x.id === id)?.title || ''}`)
    }
  })
  $$(`#grid .card[data-id="${id}"], #ipGridCards .card[data-id="${id}"]`).forEach((c) => { c.dataset.want = on ? 1 : 0 })
  renderHero()
  if (state.view === 'saved') renderSaved()
  if (state.wantOnly) renderFeed()
}
function toggleWant(id, silent) {
  const it = items.find((x) => x.id === id); if (!it) return
  const had = wanted(id)
  if (had) { state.wants = state.wants.filter((x) => x !== id); state.order = state.order.filter((x) => x !== id) }
  else { state.wants.push(id); state.order.push(id) }
  save(); patchWant(id)
  if (!silent) toast(had ? `已移出谷柜` : `收进谷柜了，${it.start ? md(it.start) + ' 开售' : '开售前'}提醒你`, {
    label: '撤销', fn: () => {
      if (had) { state.wants.push(id); state.order.push(id) } else { state.wants = state.wants.filter((x) => x !== id); state.order = state.order.filter((x) => x !== id) }
      save(); patchWant(id)
    },
  })
}

/* ---------------- 抽屉 ---------------- */
let lastFocus = null
function openDrawer(id) {
  const it = items.find((x) => x.id === id); if (!it) return
  lastFocus = document.activeElement
  const st = STATUS[it.status]
  const waves = it.waves.length ? it.waves : [{ from: it.start || it.pub, item: it.title, gate: it.gate, price: it.price, channel: (it.ch || []).join(' / ') || null, note: '原文没有列出分波次与商品清单，点下方原文看品牌怎么说。' }]
  $('#drawer').innerHTML = `
    <div class="dcover" style="${coverVars(it)}">
      ${it.image ? `<img src="${esc(it.image)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">` : quietHTML(it, true)}
      <button class="dclose" id="dClose" aria-label="关闭">${icon('x')}</button>
    </div>
    <div class="dbody">
      <h2>${it.brand ? `${esc(it.brand)}<span class="x">×</span>${esc(it.ip)}` : esc(it.ip)}</h2>
      <p class="dsum">${esc(it.sum)}</p>
      <div class="dmeta">
        <span class="pill hot">${icon('clock')}${st.label} · ${esc(it.cd)}</span>
        <span class="pill">${(CATS[it.cat] || CATS.life).label}</span>
        ${it.region === 'overseas' ? `<span class="pill">${icon('pin')}海外</span>` : ''}
        ${it.kind === 'popup' ? '<span class="pill">快闪 / 展览</span>' : ''}
        ${it.verified === '待核' ? '<span class="pill warn">待核 · 社区爆料</span>' : `<span class="pill ok">${icon('check')}${esc(it.verified)}</span>`}
        ${!it.buyable ? '<span class="pill warn">游戏内联动 · 无实物</span>' : ''}
      </div>

      <div class="dsec"><h3>${icon('tag')}怎么拿到 · 分波次</h3>
        ${waves.map((w) => `<div class="wave">
          <div class="wd">${w.from ? md(w.from) : '日期未公布'}${w.to ? '<br>→ ' + md(w.to) : ''}</div>
          <div class="wc"><div class="wi">${esc(w.item)}</div>
            <div class="wr">
              <span class="tag-g" data-g="${esc(w.gate)}">${w.gate === '未公布' ? '门槛未公布' : esc(w.gate)}${w.price != null && w.price > 0 ? ` <b>¥${w.price < 1 ? w.price.toFixed(2) : Math.round(w.price)}</b>` : ''}${w.price === 0 ? ' <b>¥0</b>' : ''}</span>
              ${w.limit ? `<span class="tag-g">${esc(w.limit)}</span>` : ''}
              ${w.channel ? `<span class="tag-g">${icon('pin')}${esc(w.channel)}</span>` : ''}
            </div>
            ${w.note ? `<div class="wn">${esc(w.note)}</div>` : ''}
          </div></div>`).join('')}
      </div>

      <div class="dsec"><h3>${icon('cal')}时间</h3>
        <dl class="kv">
          <dt>官宣</dt><dd>${it.pub ? cn(it.pub) : '<span class="miss">未记录</span>'}</dd>
          <dt>开售</dt><dd>${it.start ? cn(it.start) : '<span class="miss">原文未写，不推断</span>'}</dd>
          <dt>结束</dt><dd>${it.end ? cn(it.end) : '<span class="miss">原文未写，不推断</span>'}</dd>
        </dl>
      </div>

      <div class="dsec"><h3>${icon('pin')}在哪买</h3>
        <dl class="kv">
          <dt>渠道</dt><dd>${(it.ch || []).length ? esc(it.ch.join(' / ')) : '<span class="miss">原文未写</span>'}</dd>
          <dt>门店</dt><dd>${it.stores ? `${it.stores} 家主题门店` : (it.cities || []).length ? esc(it.cities.join(' / ')) : '<span class="miss">未标注限定范围</span>'}</dd>
          <dt>本命</dt><dd><button class="btn sm" data-ipjump="${esc(it.ip)}" style="padding:3px 10px">${esc(it.ip)} 的全部联名 →</button></dd>
        </dl>
        ${it.note ? `<div class="notebox">${esc(it.note)}</div>` : ''}
      </div>

      <div class="dsec"><h3>${icon('book')}证据</h3>
        <div class="evidence">来源：${esc(it.source)}<br><a href="${esc(it.url)}" target="_blank" rel="noopener noreferrer">${esc(it.url)}</a></div>
      </div>

      <div class="dacts">
        <button class="btn ${wanted(it.id) ? 'on' : 'primary'}" data-want-btn="${esc(it.id)}">${icon(wanted(it.id) ? 'heart-f' : 'heart')}${wanted(it.id) ? '已在谷柜' : '想要'}</button>
        <button class="btn" data-ics="${esc(it.id)}">${icon('bell')}开售提醒</button>
        <button class="btn" data-share="${esc(it.id)}">${icon('share')}生成图卡</button>
        <a class="btn" href="${esc(it.url)}" target="_blank" rel="noopener noreferrer">${icon('ext')}看原文</a>
      </div>
    </div>`
  $('#drawer').classList.add('on'); $('#drawer').setAttribute('aria-hidden', 'false')
  $('#scrim').classList.add('on')
  document.body.style.overflow = 'hidden'
  $('#dClose').focus()
}
function closeDrawer() {
  $('#drawer').classList.remove('on'); $('#drawer').setAttribute('aria-hidden', 'true')
  $('#scrim').classList.remove('on')
  document.body.style.overflow = ''
  lastFocus?.focus?.()
}

/* ---------------- 分享图卡 ---------------- */
let shareCtx = null
function openShare(id, listMode) {
  const list = listMode ? orderedWants() : [items.find((x) => x.id === id)].filter(Boolean)
  if (!list.length) { toast('谷柜还空着，先收几条'); return }
  shareCtx = { list, withCover: false, qr: true }
  $('#modal').innerHTML = `<div class="sheet">
    <div class="mhead"><h3>${listMode ? '生成谷柜清单图' : '生成分享图卡'}</h3><span class="sp"></span><button class="icb" id="mClose" aria-label="关闭">${icon('x')}</button></div>
    <div class="mbody">
      <div class="cardprev"><canvas id="shareCanvas" width="1080" height="1440"></canvas></div>
      <div class="mopts">
        <div class="opt"><div><div class="ol">带上原文封面</div><div class="od">默认关闭。封面是品牌物料，版权归原作者；打开后图卡会标注来源，仅适合个人分享。</div></div><button class="sw" id="swCover" role="switch" aria-checked="false" aria-label="带上原文封面"></button></div>
        <div class="opt"><div><div class="ol">二维码</div><div class="od">指向这条联名在本站的详情锚点，不跳品牌、不带推广参数。</div></div><button class="sw" id="swQr" role="switch" aria-checked="true" aria-label="二维码"></button></div>
        <div class="opt"><div><div class="ol">图卡尺寸</div><div class="od">1080 × 1440（3:4），小红书 / 朋友圈竖图比例。</div></div><span class="pill">3:4</span></div>
        <div class="notebox">图卡上的价格、日期、门槛全部来自原文；原文没写的一律显示「未公布」，不补不猜。二维码需要联网加载生成库，加载失败时自动降级成文字链接。</div>
      </div>
    </div>
    <div class="mfoot">
      <button class="btn primary" id="btnDl">${icon('dl')}保存图片</button>
      <button class="btn" id="btnCopy">${icon('copy')}复制链接</button>
      <span class="sp" style="flex:1"></span>
      <span class="pill" id="shareHint"></span>
    </div>
  </div>`
  $('#modal').classList.add('on'); $('#modal').setAttribute('aria-hidden', 'false')
  document.body.style.overflow = 'hidden'
  $('#swCover').onclick = (e) => { shareCtx.withCover = !shareCtx.withCover; e.currentTarget.setAttribute('aria-checked', String(shareCtx.withCover)); drawShare() }
  $('#swQr').onclick = (e) => { shareCtx.qr = !shareCtx.qr; e.currentTarget.setAttribute('aria-checked', String(shareCtx.qr)); drawShare() }
  $('#mClose').onclick = closeModal
  $('#btnDl').onclick = downloadShare
  $('#btnCopy').onclick = async () => {
    const url = shareURL(list[0])
    try { await navigator.clipboard.writeText(url); toast('链接已复制') }
    catch { toast('复制失败，长按链接手动复制') }
  }
  drawShare()
}
function shareURL(it) {
  return `${location.origin}${location.pathname}#c=${encodeURIComponent(it.id)}`
}
function closeModal() {
  $('#modal').classList.remove('on'); $('#modal').setAttribute('aria-hidden', 'true')
  document.body.style.overflow = ''
}
function loadImg(src) {
  return new Promise((res) => {
    const im = new Image()
    im.crossOrigin = 'anonymous'
    im.referrerPolicy = 'no-referrer'
    im.onload = () => res(im)
    im.onerror = () => res(null)
    im.src = src
    setTimeout(() => res(null), 6000)
  })
}
function rr(ctx, x, y, w, h, r) {
  ctx.beginPath()
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath()
}
function wrapText(ctx, text, x, y, maxW, lh, maxLines) {
  const chars = [...String(text)]
  let line = '', lines = []
  for (const c of chars) {
    if (ctx.measureText(line + c).width > maxW && line) { lines.push(line); line = c } else line += c
  }
  if (line) lines.push(line)
  if (maxLines && lines.length > maxLines) { lines = lines.slice(0, maxLines); lines[maxLines - 1] = lines[maxLines - 1].slice(0, -1) + '…' }
  lines.forEach((l, i) => ctx.fillText(l, x, y + i * lh))
  return y + lines.length * lh
}
async function drawShare() {
  const cv = $('#shareCanvas'); if (!cv) return
  const ctx = cv.getContext('2d')
  const W = 1080, H = 1440
  const berry = '#e23a6e', ink = '#2b2130', sub = '#8a7a82', paper = '#fdf7f2'
  ctx.clearRect(0, 0, W, H)
  const g = ctx.createLinearGradient(0, 0, W, H)
  g.addColorStop(0, '#fff9f5'); g.addColorStop(0.5, '#fdf2f6'); g.addColorStop(1, '#f4f0ff')
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H)
  ctx.fillStyle = 'rgba(226,58,110,0.07)'
  for (let y = 40; y < H; y += 34) for (let x = 40; x < W; x += 34) { ctx.beginPath(); ctx.arc(x, y, 1.6, 0, 7); ctx.fill() }

  const it = shareCtx.list[0]
  const multi = shareCtx.list.length > 1
  let y = 76
  ctx.fillStyle = berry; ctx.beginPath(); ctx.arc(76, y - 8, 17, 0, 7); ctx.fill()
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.4; ctx.beginPath(); ctx.arc(76, y - 8, 9, 0, 7); ctx.stroke()
  ctx.fillStyle = ink; ctx.font = '600 34px "PingFang SC","Microsoft YaHei",sans-serif'
  ctx.fillText('联名速递', 106, y + 4)
  ctx.fillStyle = sub; ctx.font = '400 22px "DM Mono",monospace'
  ctx.textAlign = 'right'; ctx.fillText(multi ? `我的谷柜 · ${shareCtx.list.length} 条` : TODAY.replace(/-/g, '.'), W - 72, y + 2); ctx.textAlign = 'left'
  y += 46

  let coverImg = null
  if (shareCtx.withCover && it.image) {
    coverImg = await loadImg(it.image)
    if (!coverImg) $('#shareHint').textContent = '封面跨域取不到，已降级为纯文字卡'
  }
  if (coverImg) {
    const ch = 620
    ctx.save(); rr(ctx, 64, y, W - 128, ch, 28); ctx.clip()
    const s = Math.max((W - 128) / coverImg.width, ch / coverImg.height)
    const dw = coverImg.width * s, dh = coverImg.height * s
    ctx.drawImage(coverImg, 64 + (W - 128 - dw) / 2, y + (ch - dh) / 2, dw, dh)
    ctx.restore()
    y += ch + 34
  } else {
    const ch = multi ? 300 : 430
    const cg = ctx.createLinearGradient(64, y, W - 64, y + ch)
    cg.addColorStop(0, '#ffe6ee'); cg.addColorStop(1, '#e8e4ff')
    ctx.fillStyle = cg; rr(ctx, 64, y, W - 128, ch, 28); ctx.fill()
    ctx.fillStyle = 'rgba(184,31,82,0.16)'
    for (let i = -ch; i < W; i += 26) { ctx.save(); ctx.beginPath(); ctx.rect(64, y, W - 128, ch); ctx.clip(); ctx.fillRect(64 + i, y, 8, ch); ctx.restore() }
    ctx.fillStyle = '#b81f52'; ctx.font = '700 92px "PingFang SC","Microsoft YaHei",sans-serif'
    const nm = multi ? '我的谷柜' : (it.brand || it.ip || '联名')
    wrapText(ctx, nm, 100, y + (multi ? 150 : 210), W - 220, 104, 2)
    if (!multi && it.brand && it.ip) { ctx.font = '600 46px "PingFang SC","Microsoft YaHei",sans-serif'; ctx.fillStyle = 'rgba(184,31,82,0.78)'; wrapText(ctx, '× ' + it.ip, 100, y + 300, W - 220, 56, 1) }
    y += ch + 34
  }

  if (multi) {
    ctx.fillStyle = ink; ctx.font = '700 54px "PingFang SC","Microsoft YaHei",sans-serif'
    ctx.fillText('我蹲的联名清单', 68, y + 10); y += 66
    shareCtx.list.slice(0, 6).forEach((x, i) => {
      ctx.fillStyle = '#fff'; rr(ctx, 64, y, W - 128, 108, 20); ctx.fill()
      ctx.strokeStyle = '#ecdfd6'; ctx.lineWidth = 2; ctx.stroke()
      ctx.fillStyle = berry; ctx.font = '700 30px "DM Mono",monospace'; ctx.fillText(pad(i + 1), 92, y + 66)
      ctx.fillStyle = ink; ctx.font = '700 32px "PingFang SC","Microsoft YaHei",sans-serif'
      wrapText(ctx, x.brand ? `${x.brand} × ${x.ip}` : x.ip, 156, y + 46, W - 420, 36, 1)
      ctx.fillStyle = sub; ctx.font = '400 24px "PingFang SC","Microsoft YaHei",sans-serif'
      wrapText(ctx, `${x.gate}${x.price ? ' ¥' + x.price : ''} · ${x.start ? md(x.start) + ' 起' : md(x.pub) + ' 官宣'}`, 156, y + 84, W - 420, 30, 1)
      y += 122
    })
  } else {
    ctx.fillStyle = ink; ctx.font = '700 60px "PingFang SC","Microsoft YaHei",sans-serif'
    y = wrapText(ctx, it.brand ? `${it.brand} × ${it.ip}` : it.ip, 68, y + 20, W - 136, 74, 2)
    y += 18
    ctx.fillStyle = sub; ctx.font = '400 32px "PingFang SC","Microsoft YaHei",sans-serif'
    y = wrapText(ctx, it.sum, 68, y + 16, W - 136, 48, 3)
    y += 34
    const label = `${it.gate}${it.price != null ? ' ¥' + (it.price < 1 ? it.price.toFixed(2) : Math.round(it.price)) : ''}`
    ctx.font = '700 30px "PingFang SC","Microsoft YaHei",sans-serif'
    const tw = ctx.measureText(label).width + 56
    ctx.fillStyle = '#ffe6ee'; rr(ctx, 68, y, tw, 62, 31); ctx.fill()
    ctx.fillStyle = '#b81f52'; ctx.fillText(label, 96, y + 42)
    const dateLabel = it.start ? `${md(it.start)} 起${it.end ? ' → ' + md(it.end) : ''}` : `${md(it.pub)} 官宣`
    ctx.font = '500 30px "DM Mono",monospace'; const dw2 = ctx.measureText(dateLabel).width + 56
    ctx.fillStyle = '#e8e4ff'; rr(ctx, 68 + tw + 16, y, dw2, 62, 31); ctx.fill()
    ctx.fillStyle = '#5b4bc4'; ctx.fillText(dateLabel, 96 + tw + 16, y + 42)
    y += 100
    ctx.fillStyle = ink; ctx.font = '600 30px "PingFang SC","Microsoft YaHei",sans-serif'
    ctx.fillText(`怎么拿到：${it.gate}`, 68, y); y += 46
    ctx.fillStyle = sub; ctx.font = '400 27px "PingFang SC","Microsoft YaHei",sans-serif'
    y = wrapText(ctx, `在哪买：${(it.ch || []).join(' / ') || '原文未写'}`, 68, y, W - 136, 40, 2)
    y += 14
    ctx.fillStyle = sub; ctx.font = '400 24px "PingFang SC","Microsoft YaHei",sans-serif'
    y = wrapText(ctx, `来源：${it.source}${coverImg ? ' · 封面版权归原作者' : ''}`, 68, y, W - 400, 34, 2)
  }

  const qy = H - 210
  if (shareCtx.qr && typeof window.qrcode === 'function') {
    try {
      const qr = window.qrcode(0, 'M'); qr.addData(shareURL(it)); qr.make()
      const n = qr.getModuleCount(), size = 150, cell = size / n
      ctx.fillStyle = '#fff'; rr(ctx, W - 72 - size - 16, qy - 16, size + 32, size + 32, 16); ctx.fill()
      ctx.fillStyle = ink
      for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) ctx.fillRect(W - 72 - size + c * cell, qy + r * cell, cell + 0.5, cell + 0.5)
      $('#shareHint').textContent = '二维码指向本站详情锚点'
    } catch { $('#shareHint').textContent = '二维码生成失败，已降级' }
  } else {
    ctx.fillStyle = sub; ctx.font = '400 22px "DM Mono",monospace'; ctx.textAlign = 'right'
    wrapText(ctx, shareURL(it), W - 72, qy + 40, 420, 30, 2)
    ctx.textAlign = 'left'
    $('#shareHint').textContent = '二维码库未加载，已显示文字链接'
  }
  ctx.fillStyle = berry; ctx.fillRect(68, H - 96, 54, 5)
  ctx.fillStyle = sub; ctx.font = '400 24px "PingFang SC","Microsoft YaHei",sans-serif'
  ctx.fillText('只收官方已确认 · 日期抽不到就留空', 68, H - 56)
}
function downloadShare() {
  const cv = $('#shareCanvas')
  try {
    const a = document.createElement('a')
    a.download = `联名速递-${shareCtx.list[0].brand || shareCtx.list[0].ip}.png`
    a.href = cv.toDataURL('image/png')
    a.click(); toast('图卡已保存')
  } catch {
    toast('封面跨域导致画布被污染，关掉「带上原文封面」再试')
  }
}

/* ---------------- .ics ---------------- */
function icsFor(list) {
  const stamp = TODAY.replace(/-/g, '') + 'T090000Z'
  const ev = list.filter((x) => x.start).map((x) => {
    const d = x.start.replace(/-/g, '')
    const end = x.end ? x.end.replace(/-/g, '') : d
    return ['BEGIN:VEVENT', `UID:${x.id}@lianming`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${d}`, `DTEND;VALUE=DATE:${end}`,
      `SUMMARY:${(x.brand ? x.brand + ' × ' + x.ip : x.ip).replace(/[,;]/g, ' ')}`,
      `DESCRIPTION:${(x.sum + ' 门槛：' + x.gate + (x.price ? ' ¥' + x.price : '') + ' 原文：' + x.url).replace(/[,;]/g, ' ')}`,
      `URL:${x.url}`, 'BEGIN:VALARM', 'TRIGGER:-P3D', 'ACTION:DISPLAY', 'DESCRIPTION:开售提醒', 'END:VALARM', 'END:VEVENT'].join('\r\n')
  })
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//lianming//preview//CN', 'CALSCALE:GREGORIAN', ...ev, 'END:VCALENDAR'].join('\r\n')
}
function downloadIcs(list) {
  const withDate = list.filter((x) => x.start)
  if (!withDate.length) { toast('这些联名原文没写开售日，导不出提醒'); return }
  const blob = new Blob([icsFor(list)], { type: 'text/calendar;charset=utf-8' })
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = '联名速递-开售提醒.ics'; a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 4000)
  toast(`已导出 ${withDate.length} 条开售提醒（提前 3 天）`)
}

/* ---------------- 拖动排序 ---------------- */
function bindDrag() {
  let dragId = null
  $$('#savedList .srow').forEach((row) => {
    row.addEventListener('dragstart', (e) => { dragId = row.dataset.sid; row.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragId) })
    row.addEventListener('dragend', () => { row.classList.remove('dragging'); $$('#savedList .srow').forEach((r) => r.classList.remove('dragover')) })
    row.addEventListener('dragover', (e) => { e.preventDefault(); row.classList.add('dragover') })
    row.addEventListener('dragleave', () => row.classList.remove('dragover'))
    row.addEventListener('drop', (e) => {
      e.preventDefault(); row.classList.remove('dragover')
      const target = row.dataset.sid
      if (!dragId || dragId === target) return
      const ord = orderedWants().map((x) => x.id)
      const from = ord.indexOf(dragId), to = ord.indexOf(target)
      ord.splice(to, 0, ord.splice(from, 1)[0])
      state.order = ord; save(); renderSaved(); toast('顺序已更新')
    })
  })
}

/* ---------------- 视图切换 ---------------- */
function setView(v) {
  state.view = v
  document.body.dataset.view = v
  $$('.view').forEach((el) => el.dataset.active = el.id === 'view-' + v ? '1' : '0')
  $$('.tab').forEach((t) => t.setAttribute('aria-current', t.dataset.view === v ? 'page' : 'false'))
  $('#toolbar').style.display = v === 'feed' ? '' : 'none'
  $('#soonRail').style.display = v === 'feed' ? '' : 'none'
  if (v === 'soon') renderSoon()
  if (v === 'ip') { state.ip ? renderIpDetail() : ($('#ipIndex').hidden = false, $('#ipDetail').hidden = true, renderIpIndex()) }
  if (v === 'saved') renderSaved()
  if (v === 'feed') layout()
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

/* ---------------- 事件 ---------------- */
document.addEventListener('click', (e) => {
  const t = e.target
  const open = t.closest('[data-open]')
  const wantBtn = t.closest('[data-want-btn]')
  const share = t.closest('[data-share]')
  const unwant = t.closest('[data-unwant]')
  const ics = t.closest('[data-ics]')
  const ipjump = t.closest('[data-ipjump]')
  const ipcard = t.closest('[data-ip]')
  const bulk = t.closest('[data-bulk]')
  const chip = t.closest('.chip')
  const tab = t.closest('.tab')
  const sbtn = t.closest('.sbtn')
  const clear = t.closest('[data-clear]')
  const apply = t.closest('[data-apply]')
  const delview = t.closest('[data-delview]')

  if (wantBtn) { e.preventDefault(); e.stopPropagation(); toggleWant(wantBtn.dataset.wantBtn); return }
  if (bulk) {
    e.stopPropagation()
    const id = bulk.dataset.bulk
    state.bulk = state.bulk.includes(id) ? state.bulk.filter((x) => x !== id) : [...state.bulk, id]
    bulk.setAttribute('aria-pressed', String(state.bulk.includes(id)))
    $('#bulkN').textContent = `已选 ${state.bulk.length} 条`; return
  }
  if (share) { openShare(share.dataset.share); return }
  if (unwant) { toggleWant(unwant.dataset.unwant); return }
  if (ics) { downloadIcs([items.find((x) => x.id === ics.dataset.ics)]); return }
  if (ipjump) { state.ip = ipjump.dataset.ipjump; setView('ip'); closeDrawer(); return }
  if (ipcard) { state.ip = ipcard.dataset.ip; renderIpDetail(); window.scrollTo({ top: 0, behavior: 'smooth' }); return }
  if (open) { openDrawer(open.dataset.open); return }
  if (chip) {
    if (chip.dataset.status) state.status = state.status === chip.dataset.status && chip.dataset.status !== 'all' ? 'all' : chip.dataset.status
    if (chip.dataset.cat) state.cat = state.cat === chip.dataset.cat ? 'all' : chip.dataset.cat
    renderAll(); return
  }
  if (tab) { setView(tab.dataset.view); return }
  if (sbtn) {
    const j = sbtn.dataset.jump
    if (j === 'new') { state.status = 'all'; state.cat = 'all'; state.q = ''; $('#q').value = ''; state.sort = 'new' }
    else if (j === 'want') { state.wantOnly = !state.wantOnly; setView('feed') }
    else { state.status = state.status === j ? 'all' : j; setView('feed') }
    renderAll(); return
  }
  if (clear) {
    const k = clear.dataset.clear
    if (k === 'q') { state.q = ''; $('#q').value = '' }
    else if (k === 'buy') state.buyOnly = true
    else if (k === 'verified') state.verifiedOnly = true
    else if (k === 'want') state.wantOnly = false
    else state[k] = 'all'
    renderAll(); return
  }
  if (apply) {
    const v = state.views[+apply.dataset.apply]
    Object.assign(state, v.s); $('#q').value = state.q; renderAll(); toast(`已套用视图「${v.name}」`); return
  }
  if (delview) { state.views.splice(+delview.dataset.delview, 1); save(); renderFilters(); return }
  if (t.closest('#emptyReset') || t.closest('[data-gofeed]')) { resetFilters(); setView('feed'); return }
  if (t.closest('#ipBack')) { state.ip = null; $('#ipIndex').hidden = false; $('#ipDetail').hidden = true; renderIpIndex(); return }
  if (t.closest('#ipFollow')) {
    const k = state.ip
    state.follows = state.follows.includes(k) ? state.follows.filter((x) => x !== k) : [...state.follows, k]
    save(); renderIpDetail(); renderFeed()
    toast(state.follows.includes(k) ? `关注了 ${k}，它的联名会排前面` : `已取消关注 ${k}`); return
  }
  if (t.closest('#ipShare')) { toast('本命页链接已复制'); navigator.clipboard?.writeText(`${location.origin}${location.pathname}#ip=${encodeURIComponent(state.ip)}`).catch(() => {}); return }
  if (t.closest('#dClose') || t.id === 'scrim') { closeDrawer(); return }
  if (t.closest('#btnMore')) {
    const p = $('#morePop'); const on = p.dataset.on === '1'
    p.dataset.on = on ? '0' : '1'; $('#btnMore').setAttribute('aria-expanded', String(!on)); return
  }
  if (!t.closest('#morePop') && !t.closest('#btnMore')) { $('#morePop').dataset.on = '0'; $('#btnMore').setAttribute('aria-expanded', 'false') }
  if (t.closest('#btnBulk')) { state.bulkMode = !state.bulkMode; state.bulk = []; syncBulk(); return }
  if (t.closest('#bulkCancel')) { exitBulk(); return }
  if (t.closest('#bulkWant')) {
    if (!state.bulk.length) { toast('先选几条'); return }
    const added = state.bulk.filter((id) => !wanted(id))
    added.forEach((id) => { state.wants.push(id); state.order.push(id) })
    save(); exitBulk(); added.forEach((id) => patchWant(id))
    toast(`${added.length} 条收进谷柜`, { label: '撤销', fn: () => { state.wants = state.wants.filter((x) => !added.includes(x)); state.order = state.order.filter((x) => !added.includes(x)); save(); added.forEach((id) => patchWant(id)) } })
    return
  }
  if (t.closest('#bulkShare')) {
    if (!state.bulk.length) { toast('先选几条'); return }
    const added = state.bulk.filter((id) => !wanted(id))
    added.forEach((id) => { state.wants.push(id); state.order.push(id) })
    save(); exitBulk(); added.forEach((id) => patchWant(id)); openShare(null, true); return
  }
  if (t.closest('#btnReset')) { resetFilters(); return }
  if (t.closest('#btnSearch')) { setView('feed'); $('#q').focus(); return }
  if (t.closest('#btnMode')) {
    state.mode = state.mode === 'day' ? 'night' : 'day'
    document.documentElement.dataset.mode = state.mode
    $('#btnMode').innerHTML = `<svg aria-hidden="true"><use href="#i-${state.mode === 'day' ? 'moon' : 'sun'}"/></svg>`
    save(); layout(); return
  }
  if (t.closest('#thCream') || t.closest('#thBerry')) {
    state.theme = t.closest('#thCream') ? 'cream' : 'berry'
    document.documentElement.dataset.theme = state.theme
    $('#thCream').setAttribute('aria-pressed', String(state.theme === 'cream'))
    $('#thBerry').setAttribute('aria-pressed', String(state.theme === 'berry'))
    save(); layout(); return
  }
  if (t.closest('#btnIcs')) { downloadIcs(orderedWants()); return }
  if (t.closest('#btnShareAll')) { openShare(null, true); return }
  if (t.closest('#btnClear')) {
    const backup = [...state.wants], bo = [...state.order]
    state.wants = []; state.order = []; save(); renderHero(); renderSaved()
    backup.forEach((id) => patchWant(id))
    toast('谷柜已清空', { label: '撤销', fn: () => { state.wants = backup; state.order = bo; save(); renderHero(); backup.forEach((id) => patchWant(id)); if (state.view === 'saved') renderSaved() } }); return
  }
  if (t.closest('#btnAddView')) {
    const name = $('#viewName').value.trim()
    if (!name) { toast('先给视图起个名字'); return }
    const { q, status, cat, track, region, gate, buyOnly, verifiedOnly, wantOnly, sort } = state
    state.views.push({ name, s: { q, status, cat, track, region, gate, buyOnly, verifiedOnly, wantOnly, sort } })
    $('#viewName').value = ''; save(); renderFilters(); toast(`视图「${name}」已保存`); return
  }
  if (t.closest('#btnAbout')) { openAbout(); return }
  if (t.closest('#mClose') || t.id === 'modal') { closeModal(); return }
})
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { closeDrawer(); closeModal(); $('#morePop').dataset.on = '0' }
  if (e.key === '/' && !/input|textarea|select/i.test(document.activeElement.tagName)) { e.preventDefault(); setView('feed'); $('#q').focus() }
  if (e.key === 'Enter' && e.target.dataset?.open) openDrawer(e.target.dataset.open)
})
$('#q').addEventListener('input', (e) => { state.q = e.target.value.trim(); renderFeed(); renderFilters(); renderChips() })
$('#ipQ').addEventListener('input', renderIpIndex)
$('#sortSel').addEventListener('change', (e) => { state.sort = e.target.value; save(); renderFeed() })
$('#trackSel').addEventListener('change', (e) => { state.track = e.target.value; renderAll() })
$('#regionSel').addEventListener('change', (e) => { state.region = e.target.value; renderAll() })
$('#gateSel').addEventListener('change', (e) => { state.gate = e.target.value; renderAll() })
;[['swBuy', 'buyOnly'], ['swVerified', 'verifiedOnly'], ['swWant', 'wantOnly']].forEach(([id, key]) => {
  $('#' + id).addEventListener('click', () => { state[key] = !state[key]; renderAll() })
})
$$('.seg button').forEach((b) => b.addEventListener('click', () => {
  state.density = +b.dataset.d
  $$('.seg button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)))
  save(); renderFeed()
}))
let rt = 0
window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { layout(); if (state.view === 'ip' && state.ip) renderIpDetail() }, 140) })

function resetFilters() {
  Object.assign(state, { q: '', status: 'all', cat: 'all', track: 'all', region: 'all', gate: 'all', buyOnly: true, verifiedOnly: true, wantOnly: false, sort: 'rec' })
  $('#q').value = ''; renderAll()
}
function openAbout() {
  $('#modal').innerHTML = `<div class="sheet" style="max-width:660px">
    <div class="mhead"><h3>关于这份验证稿</h3><span class="sp"></span><button class="icb" id="mClose" aria-label="关闭">${icon('x')}</button></div>
    <div style="padding:20px;display:grid;gap:14px;font-size:13.5px;line-height:1.7">
      <p><b>数据是真的。</b>${items.length} 条全部来自项目已采集的 <code>data/lianming.json</code>，以及已抓取核对的腾讯新闻《一周联名事件》2026-11-30 期。价格、限量、门店数、分波次都出自原文，原文没写的一律显示「未公布」。</p>
      <p><b>门槛模型来自原文。</b>那期周报自己总结了四种到手方式：免费领、加价购、抽签、储值任务。卡片只放「门槛 + 起价」，完整商品清单和波次进详情——一个联名往往有多波次多 SKU，卡片放不下也不该放。</p>
      <p><b>没有编造的数字。</b>「本命热度」是该 IP 在本库的真实联名条数；「想要的」只存在这台设备。静态站没有匿名写入端点，所以不显示任何全网计数。</p>
      <p><b>两套主题都在。</b>奶油谷美是新的低饱和方向，莓果贴纸是原来的高饱和硬投影方向，右上角随时切换。</p>
      <p style="color:var(--sub)">这是视觉与交互验证稿，不是生产代码。生产站仍在 <code>index.html</code> + <code>assets/app.js</code>。</p>
    </div>
    <div class="mfoot"><button class="btn primary" id="mClose2">知道了</button></div>
  </div>`
  $('#modal').classList.add('on'); document.body.style.overflow = 'hidden'
  $('#mClose').onclick = closeModal
  $('#mClose2').onclick = closeModal
}

/* ---------------- 启动 ---------------- */
function boot() {
  document.documentElement.dataset.theme = state.theme
  document.documentElement.dataset.mode = state.mode
  $('#thCream').setAttribute('aria-pressed', String(state.theme === 'cream'))
  $('#thBerry').setAttribute('aria-pressed', String(state.theme === 'berry'))
  $('#btnMode').innerHTML = `<svg aria-hidden="true"><use href="#i-${state.mode === 'day' ? 'moon' : 'sun'}"/></svg>`
  $$('.seg button').forEach((x) => x.setAttribute('aria-pressed', String(+x.dataset.d === state.density)))
  $('#trackSel').innerHTML = '<option value="all">全部赛道</option>' + Object.entries(TRACKS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')
  $('#gateSel').innerHTML = '<option value="all">全部方式</option>' + GATES.map((g) => `<option value="${g}">${g}</option>`).join('')
  renderAll()
  const h = new URLSearchParams(location.hash.slice(1))
  if (h.get('c')) { const it = items.find((x) => x.id === h.get('c')); if (it) setTimeout(() => openDrawer(it.id), 300) }
  if (h.get('ip')) { state.ip = h.get('ip'); setView('ip') }
  setTimeout(layout, 400)
  setTimeout(layout, 1400)
}
boot()