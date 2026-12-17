import { info } from '/guide/info.js'
import { mergeHistory, needsRecheck, statusFor } from '/guide/status.js'

const get = name => fetch('/data/' + name + '.json').then(r => r.json()).then(data => data.items)
const records = Promise.all([get('lianming'), get('status-review').catch(() => [])])
  .then(([items, history]) => mergeHistory(items, history)).catch(() => [])

export function setupDetails(cards, hero, render, notify) {
  const dialog = document.querySelector('#detail')
  const find = selector => dialog.querySelector(selector)
  const notice = document.querySelector('#notice')
  const heart = () => document.querySelector('#like').content.cloneNode(true)
  const picture = find('.picture')
  const poster = picture.querySelector('img')
  const save = find('.save')
  save.prepend(heart())
  let active, ip, photos, index, touch

  // 独立预览不读写正式版的心愿单。
  const storage = 'collab.preview.v2'
  const lists = { want: new Set(), follow: new Set(), got: new Set() }
  try {
    const data = JSON.parse(localStorage.getItem(storage) || '{}')
    for (const key in lists) lists[key] = new Set(data[key])
  } catch { /* 存储受限时仍可在当前页面体验 */ }

  function toggle(key, value) {
    const list = lists[key]
    if (list.has(value)) list.delete(value)
    else list.add(value)
    try {
      localStorage.setItem(storage, JSON.stringify(lists, (_, v) => v instanceof Set ? [...v] : v))
    } catch { notify('仅在本次浏览中保留') }
    updateActions()
    if (!dialog.open) render()
  }

  const url = card => card.querySelector('a').href
  function updateActions() {
    for (const card of cards) card.querySelector('button').setAttribute('aria-pressed', lists.want.has(url(card)))
    if (!active) return
    const wanted = lists.want.has(url(active))
    save.setAttribute('aria-pressed', wanted)
    save.querySelector('span').textContent = wanted ? '已加入心愿单' : '加入心愿单'
    const got = lists.got.has(url(active))
    find('.got').setAttribute('aria-pressed', got)
    find('.got').textContent = got ? '✓ 已入手' : '标记入手'
    find('.follow').hidden = !ip
    find('.follow').setAttribute('aria-pressed', lists.follow.has(ip))
    find('.follow').textContent = (lists.follow.has(ip) ? '✓ 已关注 ' : '＋ 关注 ') + ip
  }
  function collect(card) {
    const id = url(card)
    notify(lists.want.has(id) ? '已移出心愿单' : '已收进心愿单')
    toggle('want', id)
  }
  save.onclick = () => collect(active)
  find('.got').onclick = () => toggle('got', url(active))
  find('.follow').onclick = () => toggle('follow', ip)

  function showPhoto(step = 0) {
    const count = photos.length
    find('.prev').hidden = find('.next').hidden = count < 2
    find('.counter').hidden = count < 2
    picture.hidden = !count
    if (!count) {
      find('.wash').removeAttribute('src')
      return
    }
    index = (index + step + count) % count
    find('.wash').src = poster.src = photos[index]
    poster.alt = find('h2').textContent + ' 第 ' + (index + 1) + ' 张'
    find('.counter').textContent = (index + 1) + ' / ' + count
    picture.scrollTop = 0
  }
  poster.onerror = () => {
    photos.splice(index, 1)
    showPhoto()
  }
  find('.prev').onclick = () => showPhoto(-1)
  find('.next').onclick = () => showPhoto(1)
  picture.ontouchstart = e => { touch = e.touches.length === 1 ? e.touches[0] : null }
  picture.ontouchend = e => {
    if (!touch) return
    const dx = e.changedTouches[0].clientX - touch.clientX
    const dy = e.changedTouches[0].clientY - touch.clientY
    if (Math.abs(dx) > Math.max(40, Math.abs(dy) * 1.4)) {
      e.preventDefault()
      showPhoto(dx < 0 ? 1 : -1)
    } else if (e.cancelable && Math.hypot(dx, dy) < 8) {
      // 快速滑动后有些浏览器会吞掉紧接着的合成 click。
      e.preventDefault()
      picture.click()
    }
    touch = null
  }
  dialog.onkeydown = e => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault()
      showPhoto(e.key === 'ArrowRight' ? 1 : -1)
    }
  }

  function line(parent, tag, text) {
    const el = document.createElement(tag)
    el.textContent = text
    find(parent).append(el)
  }
  async function open(card) {
    const items = await records
    const id = url(card)
    if (history.state?.previewCard !== id) return
    active = card
    const item = items.find(x => x.url === id) || { url: id, title: card.querySelector('p').textContent }
    ip = item.ip_name
    const pending = needsRecheck(item)
    const facts = pending ? [] : info(item).facts.filter(f => !f.url || f.url === id)
    const { events } = statusFor(item, new Intl.DateTimeFormat('sv-SE').format(new Date()))
    find('h2').textContent = card.querySelector('h2').textContent
    find('.category').textContent = card.dataset.cat
    find('time').textContent = item.date ? item.date.replaceAll('-', '.') + ' 报道' : card.querySelector('time').textContent
    find('.facts').replaceChildren()
    let lastLabel
    const headings = ['获取方式', '门店', '渠道', '赠品', '款式', '活动时间', '商品']
    for (const fact of facts) {
      const label = headings.find(field => fact.fields.includes(field)) || fact.fields.join(' · ')
      if (label !== lastLabel) line('.facts', 'h3', label)
      line('.facts', 'p', fact.text)
      lastLabel = label
    }
    if (!facts.length) {
      line('.facts', 'h3', '原文标题')
      line('.facts', 'p', item.title)
    }
    find('.dates').replaceChildren()
    for (const e of events) line('.dates', 'p', e.date + '　' + e.label + ' · ' + e.scope)
    if (pending) line('.dates', 'p', '原文有更新，时间与攻略待重新核实。')
    else if (!events.some(e => e.final)) line('.dates', 'p', '暂未查到结束时间，库存以实际渠道为准。')
    find('.source').href = id
    const source = new URL(id).hostname === 'www.chinanews.com' ? '中国新闻网' : item.source?.split('·')[0]
    find('.source').textContent = (source || new URL(id).hostname) + ' · 查看原文 ↗'
    const cover = card.querySelector('img').src
    photos = [...new Set([cover, ...(item.images || []).filter(src => src !== item.image_url)])]
    index = 0
    showPhoto()
    updateActions()
    notice.classList.remove('show')
    dialog.append(notice)
    dialog.showModal()
    find('.story').scrollTop = find('.reader').scrollTop = 0
  }

  function bind(link, card) {
    link.setAttribute('aria-haspopup', 'dialog')
    link.onclick = e => {
      e.preventDefault()
      history.pushState({ previewCard: url(card) }, '')
      open(card)
    }
  }
  for (const card of cards) {
    bind(card.querySelector('a'), card)
    const button = card.querySelector('button')
    button.append(heart())
    button.onclick = () => collect(card)
  }
  bind(hero, document.querySelector('#featured'))
  updateActions()

  // 手机返回键依次退出大图、详情，保留原列表和筛选。
  function zoom(big) {
    dialog.classList.toggle('zoom', big)
    picture.setAttribute('aria-label', big ? '返回详情' : '放大查看图片')
    find('.dismiss').setAttribute('aria-label', big ? '返回详情' : '关闭详情')
    picture.scrollTop = 0
  }
  picture.onclick = () => {
    if (dialog.classList.contains('zoom')) return history.back()
    history.pushState({ ...history.state, zoom: true }, '')
    zoom(true)
  }
  dialog.oncancel = e => { e.preventDefault(); history.back() }
  find('.dismiss').onclick = () => history.back()
  dialog.onclick = e => { if (e.target === dialog) history.back() }
  function restore() {
    const card = cards.find(c => url(c) === history.state?.previewCard)
    zoom(!!card && !!history.state.zoom)
    if (card && !dialog.open) open(card)
    if (!card && dialog.open) {
      dialog.close()
      document.body.append(notice)
      render()
    }
  }
  window.addEventListener('popstate', restore)
  restore()
}
