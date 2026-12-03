import { readFileSync } from 'node:fs'

// 读取采集结果 + 手动补充 SocialBeta 漏掉的官方联名
const collected = JSON.parse(readFileSync('data/lianming.json', 'utf8')).items

// 手动补录：官方首发、SocialBeta 尚未收录的联名（含用户点名的瑞幸×海绵宝宝）
const manual = [
  {
    title: '瑞幸咖啡 × 海绵宝宝（比奇堡）「海盐坚果」系列',
    brand: '瑞幸咖啡',
    ip_name: '海绵宝宝（比奇堡）',
    product: '海盐坚果拿铁 / 美式 + 主题杯、贴纸、发条玩具等周边',
    url: 'https://m.weibo.cn/status/5369820347892962',
    source: '瑞幸官方微博',
    date: '2026-11-30',
  },
  {
    title: '库迪咖啡 × 火影忍者疾风传 黄油南瓜派系列',
    brand: '库迪咖啡',
    ip_name: '火影忍者疾风传',
    product: '黄油南瓜派拿铁 / 红茶 + 徽章、温变马克杯等周边',
    url: 'https://m.weibo.cn/u/7904770896',
    source: '库迪官方微博',
    date: '2026-11-09',
  },
]

// 从标题拆分品牌 / IP
function splitTitle(title) {
  const s = title || ''
  const m = s.match(/^(.*?)\s*[×xX×]+\s*(.*)$/)
  if (m) return { brand: m[1].trim(), ip: m[2].trim() }
  const m2 = s.match(/^(.*?)\s*携手\s*(.*)$/)
  if (m2) return { brand: m2[1].trim(), ip: m2[2].trim() }
  return { brand: '', ip: '' }
}

function esc(v) {
  return String(v == null ? '' : v).replace(/'/g, "''").replace(/\\/g, '\\\\')
}

const rows = []

for (const it of collected) {
  const { brand, ip } = splitTitle(it.title)
  const date = (it.date || '').slice(0, 10) // YYYY-MM-DD
  rows.push({ title: it.title, brand, ip_name: ip, product: '', url: it.url, source: it.source, pub_date: date })
}

for (const it of manual) {
  rows.push({
    title: it.title, brand: it.brand, ip_name: it.ip_name,
    product: it.product, url: it.url, source: it.source, pub_date: it.date,
  })
}

// 按 url 去重（manual 优先，避免重复）
const seen = new Set()
const uniq = []
for (const r of rows) {
  if (seen.has(r.url)) continue
  seen.add(r.url)
  uniq.push(r)
}

const values = uniq
  .map(
    (r) =>
      `('${esc(r.title)}','${esc(r.brand)}','${esc(r.ip_name)}','${esc(r.product)}','${esc(r.url)}','${esc(r.source)}','${esc(r.pub_date)}')`,
  )
  .join(',\n')

const sql = `INSERT INTO collabs (title, brand, ip_name, product, url, source, pub_date)
VALUES
${values}
ON CONFLICT (url) DO NOTHING;`

console.log('共 ' + uniq.length + ' 条')
console.log(sql)
