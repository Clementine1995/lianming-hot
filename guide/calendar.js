const pad = n => String(n).padStart(2, '0')
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
let selected

export function calendar(items, saved, open) {
  const root = document.createElement('section')
  root.className = 'journal'
  const today = iso(new Date())
  const days = new Map()
  function add(day, item, label) {
    if (!day) return
    if (!days.has(day)) days.set(day, [])
    days.get(day).push({ item, label })
  }
  for (const item of items) {
    const source = item.date_source || ''
    if (!item.start_date || /推断|下界|相对|结束措辞/.test(source)) {
      add(item.date, item, '报道')
    } else {
      add(item.start_date, item, /开售/.test(source) ? '开售' : '开始')
    }
    if (item.end_date !== item.start_date) add(item.end_date, item, '结束')
  }
  for (const events of days.values()) {
    events.sort((a, b) => Number(saved.has(b.item.url)) - Number(saved.has(a.item.url))
      || Number(a.label === '报道') - Number(b.label === '报道'))
  }
  const dates = [...days.keys()].sort()
  const inMonth = month => dates.filter(day => day.startsWith(month))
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
      <div class="j-key"><span>开售 / 开始</span><span>结束</span><span>报道</span></div>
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
        const { item, label } = events[0]
        const tag = document.createElement('span')
        tag.dataset.kind = label
        tag.textContent = item.ip_name || item.brand || item.title
        btn.append(tag)
        if (events.length > 1) btn.insertAdjacentHTML('beforeend', `<small>+${events.length - 1}</small>`)
      }
      grid.append(btn)
    }
    const list = root.querySelector('.j-list')
    list.innerHTML = `<h3>${pad(month)}.${pad(day)} <span>星期${'日一二三四五六'[new Date(year, month - 1, day).getDay()]}</span></h3>`
    const events = days.get(selected) || []
    if (!events.length) list.insertAdjacentHTML('beforeend', '<p>这天还没有收录联名动态。</p>')
    for (const { item, label } of events) {
      const row = document.createElement('button')
      row.innerHTML = `<span data-kind="${label}">${label}</span><strong></strong><i>↗</i>`
      row.querySelector('strong').textContent = (saved.has(item.url) ? '♥ ' : '') + item.title
      row.onclick = () => open(item)
      list.append(row)
    }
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
