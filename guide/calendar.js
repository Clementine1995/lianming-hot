const pad = n => String(n).padStart(2, '0')
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
let selected
let includeReports = false

export function calendar(items, saved, open) {
  const root = document.createElement('section')
  root.className = 'journal'
  const today = iso(new Date())
  const days = new Map()
  function add(item, { date, label, kind, scope }) {
    if (!date) return
    if (!days.has(date)) days.set(date, [])
    days.get(date).push({ item, label, kind, scope })
  }
  function indexDays() {
    days.clear()
    for (const item of items) {
      for (const event of item.status.events) add(item, event)
      if (includeReports) add(item, { date: item.date, label: '报道', kind: 'report' })
    }
    for (const events of days.values()) {
      events.sort((a, b) => Number(a.kind === 'report') - Number(b.kind === 'report')
        || Number(saved.has(b.item.url)) - Number(saved.has(a.item.url)))
    }
  }
  indexDays()
  const inMonth = month => [...days.keys()].filter(day => day.startsWith(month)).sort()
  if (!selected) {
    const current = inMonth(today.slice(0, 7))
    selected = current.find(day => day >= today) || current.at(-1) || today
  }
  root.innerHTML = `
    <div class="j-paper">
      <div class="j-head">
        <h2></h2>
        <button data-jump="-1" aria-label="上个月">‹</button>
        <button data-jump="0">今天</button>
        <button data-jump="1" aria-label="下个月">›</button>
      </div>
      <div class="j-week">${[...'一二三四五六日'].map(d => `<span>${d}</span>`).join('')}</div>
      <div class="j-grid"></div>
      <div class="j-key">
        <span data-kind="start">预约 / 上新 / 开始</span><span data-kind="end">截止</span>
        <label><input type="checkbox">包含报道</label>
      </div>
    </div>
    <div class="j-list" aria-live="polite"></div>`

  function draw() {
    const [year, month, day] = selected.split('-').map(Number)
    const first = new Date(year, month - 1, 1)
    const grid = root.querySelector('.j-grid')
    root.querySelector('h2').innerHTML = `<b>${pad(month)}</b> 月 <small>${year}</small>`
    grid.replaceChildren()
    for (let d = 1; d <= new Date(year, month, 0).getDate(); d++) {
      const date = selected.slice(0, 8) + pad(d)
      const events = days.get(date) || []
      const btn = document.createElement('button')
      if (d === 1) btn.style.gridColumnStart = first.getDay() || 7
      btn.dataset.date = date
      btn.setAttribute('aria-pressed', date === selected)
      btn.setAttribute('aria-label', `${month}月${d}日，${events.length} 条联名动态`)
      if (date === today) btn.setAttribute('aria-current', 'date')
      btn.innerHTML = `<b>${d}</b>`
      if (events.length) {
        const { item, kind } = events[0]
        const tag = document.createElement('span')
        tag.dataset.kind = kind
        tag.textContent = item.ip_name || item.brand || item.title
        btn.append(tag)
        if (events.length > 1) btn.insertAdjacentHTML('beforeend', `<small>+${events.length - 1}</small>`)
      }
      grid.append(btn)
    }
    const list = root.querySelector('.j-list')
    list.innerHTML = `<h3>${pad(month)}.${pad(day)} <span>星期${'日一二三四五六'[new Date(year, month - 1, day).getDay()]}</span></h3>`
    const events = days.get(selected) || []
    if (!events.length) {
      const when = inMonth(selected.slice(0, 7)).length ? '这天' : '本月'
      list.insertAdjacentHTML('beforeend', `<p>${when}${includeReports ? '还没有收录联名动态。' : '暂无已核实的活动安排。勾选「包含报道」可查看发布记录。'}</p>`)
    }
    for (const { item, label, kind, scope } of events) {
      const row = document.createElement('button')
      row.innerHTML = '<span></span><strong></strong><i>↗</i>'
      row.firstChild.dataset.kind = kind
      row.firstChild.textContent = label
      row.querySelector('strong').textContent = (saved.has(item.url) ? '♥ ' : '') + item.title + (scope ? ' · ' + scope : '')
      row.onclick = () => open(item)
      list.append(row)
    }
  }
  const reports = root.querySelector('input')
  reports.checked = includeReports
  reports.onchange = () => {
    includeReports = reports.checked
    indexDays()
    draw()
  }
  root.onclick = e => {
    const btn = e.target.closest('button')
    if (!btn) return
    if (btn.dataset.date) {
      selected = btn.dataset.date
      draw()
      root.querySelector('[aria-pressed="true"]').focus({ preventScroll: true })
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
