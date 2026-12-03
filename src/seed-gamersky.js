import { readFileSync } from 'node:fs'
import { categorize } from './categorize.js'

const data = JSON.parse(readFileSync('data/lianming.json', 'utf8'))

// 库里已有 url（避免重复插入）
const haveIds = `29131 29135 29117 29114 29119 29097 29096 29095 29093 29061 28996 29055 29085 29052 29071 29056 29053 29045 28997 28945 28862 28818 28698 28626 28551 28546 28514 28510 28394 28903 28852 28782 28747 28737 28591 28346 28409 28347 28383 28329 28988 28961 29124 29126 29106 29100 28960 29069 28974 28972 28391 28252 28024 27925 27894 27786 27772 27631 26607 26482 26333 26334 26290 26222 26130 29143`.split(/\s+/)
const have = new Set(haveIds.map((id) => 'https://socialbeta.com/campaign/' + id))
have.add('https://socialbeta.com/article/110875')
have.add('https://m.weibo.cn/status/5369820347892962')
have.add('https://m.weibo.cn/u/7904770896')

const OVERSEAS_RE = /日本|韩国|美国|英国|法国|德国|海外|欧美|全球|国际服|日服|韩服|美服|东南亚|港澳台|台服|港服|繁体|外服/
function detectRegion(title) {
  return OVERSEAS_RE.test(title || '') ? 'overseas' : 'cn'
}

const cutoff = '2026-09-01'
const esc = (v) => String(v == null ? '' : v).replace(/'/g, "''")

const items = data.items.filter(
  (it) => (it.source || '').includes('游民星空') && (it.date || '').slice(0, 10) >= cutoff && !have.has(it.url),
)

const rows = items.map((it) => {
  const title = it.title || ''
  let brand = ''
  let ip = ''
  const m = title.match(/^(.*?)\s*[×xX]\s*(.*)$/)
  if (m) {
    brand = m[1].trim()
    ip = m[2].trim()
  }
  let region = detectRegion(title)
  // 手动修正：必胜客 × 鸣潮 是日本限定活动（标题未写"日本"）
  if (/必胜客/.test(title) && /鸣潮/.test(title)) region = 'overseas'
  const category = categorize(it.source, title, brand, ip)
  const d = (it.date || '').slice(0, 10)
  return `('${esc(title)}','${esc(brand)}','${esc(ip)}','','${esc(it.url)}','${esc(it.source)}',${d ? `'${d}'` : 'NULL'},'${region}','${category}')`
})

console.error(`新增游民星空条目: ${rows.length}`)
console.log(
  `INSERT INTO collabs (title, brand, ip_name, product, url, source, pub_date, region, category) VALUES\n${rows.join(',\n')}\nON CONFLICT (url) DO NOTHING;`,
)
