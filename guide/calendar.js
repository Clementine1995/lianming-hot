import { stars, trail, yarn, illustration } from './calendar-art.js'
import { announcedWithoutDate } from './date-evidence.js'

const pad = n => String(n).padStart(2, '0')
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
let selected
let includeReports = false

export function calendarEntries(item, reports = false) {
  const events = item.status.events
  // 周刊的上线日不再重复生成一条虚构的报道。
  const date=item.reportedOn || (!/周刊.*上线日/.test(item.date_source) && item.date)
  return reports && date ? [...events, {date, label:item.reportedOn?'官宣':'报道', kind:'report'}] : events
}

export function calendar(items, saved, { open, name, pic, icon, envelope, initialDay, following = () => false, interest = new Map() }) {
  const root = document.createElement('section')
  root.className = 'journal'
  root.setAttribute('aria-label', '上新日历')
  const today = iso(new Date())
  const score = item => interest.get(item.url)?.score || 0
  const preference = (a,b) => Number(saved.has(b.url)) - Number(saved.has(a.url))
    || Number(following(b)) - Number(following(a))
    || score(b) - score(a)
    || Number(a.region === 'overseas') - Number(b.region === 'overseas')
  const days = new Map()
  function add(item, { date, label, kind, scope, sources }) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return
    if (!days.has(date)) days.set(date, [])
    // 同一篇预约报道还可能有发货、截止等节点，避免把原标题里的动作当成当天安排。
    if (scope === '授权方标题明示') scope = ''
    const title = scope && !item.brand && item.ip_name ? item.ip_name : name(item)
    days.get(date).push({ item, label, kind, scope, title, references: sources?.length || 0 })
  }
  function indexDays() {
    days.clear()
    for (const item of items) {
      for (const event of calendarEntries(item, includeReports)) add(item, event)
    }
    for (const events of days.values()) {
      events.sort((a, b) => Number(a.kind === 'report') - Number(b.kind === 'report')
        || preference(a.item,b.item)
        || b.references - a.references)
    }
  }
  indexDays()
  const inMonth = month => [...days.keys()].filter(day => day.startsWith(month)).sort()
  if (!selected) {
    const current = inMonth(today.slice(0, 7))
    selected = initialDay || current.find(day => day >= today) || current.at(-1) || today
  }
  root.innerHTML = `
    <div class="j-paper">
      <div class="j-head">
        <h2 aria-live="polite"></h2>
        ${envelope}
        <div class="j-turn">
          <button data-jump="-1" aria-label="上个月">${icon('left')}</button>
          <button data-jump="0">今天</button>
          <button data-jump="1" aria-label="下个月">${icon('right')}</button>
        </div>
      </div>
      <div class="j-week">${[...'一二三四五六日'].map(d => `<span>周${d}</span>`).join('')}</div>
      <div class="j-grid"></div>
      <div class="j-key">
        <span data-kind="start" title="预约、上新和活动开始等">上新动态</span>
        <span data-kind="end">截止 / 结束</span>
        <label>包含报道<input type="checkbox" role="switch"></label>
      </div>
    </div>
    <section class="j-list" aria-labelledby="j-selected"></section>`

  function eventCard({ item, label, kind, scope, title }) {
    const row = document.createElement('button')
    row.className = 'j-event'
    row.setAttribute('aria-haspopup', 'dialog')
    row.innerHTML = `<span class="j-thumb" aria-hidden="true">${pic(item)}</span>
      <span class="j-copy">
        <span class="j-meta"><span></span></span>
        <strong></strong>
        <span class="j-scope"></span>
      </span>${icon('right')}`
    const meta = row.querySelector('.j-meta')
    meta.firstChild.dataset.kind = kind
    meta.firstChild.textContent = label
    if (item.region === 'overseas') meta.append('海外')
    if (saved.has(item.url)) meta.insertAdjacentHTML('beforeend',
      `<span role="img" aria-label="已加入心愿单">${icon('心愿单')}</span>`)
    row.querySelector('strong').textContent = title
    row.querySelector('.j-scope').textContent = kind === 'report' ? (item.reportedOn ? item.brand : item.source) : scope || item.caption || ''
    row.onclick = () => open(item)
    return row
  }

  const announced = items.filter(x=>announcedWithoutDate(x,today)).sort(preference)
  if (announced.length) {
    const more = document.createElement('section')
    more.className = 'j-list'
    more.innerHTML = '<h3>即将上新<small>已官宣 · 日期待定</small></h3>'
    more.append(...announced.map(item=>eventCard({item, title:name(item), label:'已官宣', kind:'report'})))
    root.append(more)
  }

  function drawMonth(year, month) {
    const offset = (new Date(year, month - 1, 1).getDay() + 6) % 7
    const length = new Date(year, month, 0).getDate()
    const cells = Math.ceil((offset + length) / 7) * 7
    const grid = root.querySelector('.j-grid')
    root.querySelector('h2').innerHTML = `<small>${year}年</small><b>${month}月</b>`
    grid.replaceChildren()
    for (let d = 1 - offset; d <= cells - offset; d++) {
      if (d < 1 || d > length) {
        const blank = document.createElement('span')
        blank.setAttribute('aria-hidden', 'true')
        grid.append(blank)
        continue
      }
      const date = selected.slice(0, 8) + pad(d)
      const events = days.get(date) || []
      const btn = document.createElement('button')
      btn.dataset.date = date
      const summary = events.map(e => e.label + ' · ' + e.title)
      // 同场的报名和上新留在明细，第二行让给其他活动。
      const visible = events.slice(0, 1)
      const second = events.find(e => e.item.url !== events[0].item.url && e.kind !== 'report')
      if (second) visible.push(second)
      const more = events.length - visible.length
      btn.setAttribute('aria-label', [`${month}月${d}日`, `${events.length} 条联名动态`, ...visible.map(e => e.label + ' · ' + e.title)].join('，'))
      if (date === today) btn.setAttribute('aria-current', 'date')
      btn.innerHTML = `<span class="j-number"><b>${d}</b>${more ? `<small>+${more}</small>` : ''}</span>`
      if (events.length) {
        btn.dataset.kind = events[0].kind
        btn.title = summary.join('\n')
        btn.insertAdjacentHTML('beforeend', illustration(events[0]))
        if (second) btn.classList.add('j-pair')
        for (const {item,kind} of visible) {
          const span = document.createElement('span')
          span.className = 'j-preview'
          span.dataset.kind = kind
          const ip = item.ip_name?.split(/[：:]/)[0]
          span.textContent = ip && ip.length <= 6 ? ip : item.brand || ip || item.title
          btn.append(span)
        }
      }
      grid.append(btn)
    }
    // 装饰只横跨同一周的两个空位，日期和点击区域仍然独立。
    const slots = [...grid.children]
    const pairs = slots.filter((cell, i) =>
      i % 7 < 6 && !cell.dataset.kind && !cell.nextElementSibling.dataset.kind)
    const cat = pairs.at(-1)
    if (cat) cat.insertAdjacentHTML('beforeend', `<span class="j-cat" aria-hidden="true">${yarn}</span>`)
    const sparkle = pairs.find(cell => cell !== cat && cell.nextElementSibling !== cat)
    if (sparkle) sparkle.insertAdjacentHTML('beforeend', `<span class="j-stars" aria-hidden="true">${stars}</span>`)
    const week = cell => Math.floor(slots.indexOf(cell) / 7)
    const middle = sparkle && pairs.findLast(cell => week(cell) > week(sparkle) && week(cell) < week(cat))
    if (middle) middle.insertAdjacentHTML('beforeend', `<span class="j-trail" aria-hidden="true">${trail}</span>`)
  }

  function draw(refresh = false) {
    const [year, month, day] = selected.split('-').map(Number)
    const grid = root.querySelector('.j-grid')
    if (refresh || !grid.querySelector(`[data-date="${selected}"]`)) drawMonth(year, month)
    for (const btn of grid.querySelectorAll('button')) btn.setAttribute('aria-pressed', btn.dataset.date === selected)
    const list = root.querySelector('.j-list')
    const events = days.get(selected) || []
    const weekday = '日一二三四五六'[new Date(year, month - 1, day).getDay()]
    list.innerHTML = `<h3 id="j-selected" aria-live="polite" aria-atomic="true">
      <time datetime="${selected}">${month}月${day}日</time>
      <span>${selected === today ? '今天 · ' : ''}周${weekday}</span>
      <small>${events.length} 条动态</small>
    </h3>`
    if (!events.length) {
      const when = inMonth(selected.slice(0, 7)).length ? '当天' : '本月'
      const next = [...days.keys()].filter(d => d > selected).sort()[0]
      list.insertAdjacentHTML('beforeend', `<div class="j-empty">${icon('mail')}
        <p>${when}${includeReports ? '还没有联名动态' : '暂无已核实的活动安排'}</p>
        ${next ? `<button data-date="${next}">去看 ${next.slice(0,4) === String(year) ? '' : next.slice(0,4)+'年'}${Number(next.slice(5,7))}月${Number(next.slice(8))}日的动态 ${icon('right')}</button>` : ''}
      </div>`)
    } else list.append(...events.map(eventCard))
  }
  const reports = root.querySelector('input')
  reports.checked = includeReports
  reports.onchange = () => {
    includeReports = reports.checked
    indexDays()
    draw(true)
  }
  root.onclick = e => {
    const btn = e.target.closest('button')
    if (!btn) return
    if (btn.dataset.date) {
      selected = btn.dataset.date
      draw()
      root.querySelector('.j-grid [aria-pressed="true"]').focus({ preventScroll: true })
    } else if (btn.dataset.jump) {
      const jump = Number(btn.dataset.jump)
      const [year, month] = selected.split('-').map(Number)
      const first = iso(new Date(year, month - 1 + jump, 1))
      selected = jump ? inMonth(first.slice(0, 7))[0] || first : today
      draw()
    }
  }
  draw()
  return root
}
