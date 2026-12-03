import { readFileSync } from 'node:fs'
import { categorize } from './categorize.js'

// 给数据库现有数据回填 category 字段，生成一条 UPDATE SQL（CASE WHEN url）

const collected = JSON.parse(readFileSync('data/lianming.json', 'utf8')).items

// 手动补录的 2 条（不在 lianming.json 里）
const manual = [
  { url: 'https://m.weibo.cn/status/5369820347892962', title: '瑞幸咖啡 × 海绵宝宝（比奇堡）', brand: '瑞幸咖啡', ip_name: '海绵宝宝（比奇堡）', source: '瑞幸官方微博' },
  { url: 'https://m.weibo.cn/u/7904770896', title: '库迪咖啡 × 火影忍者疾风传', brand: '库迪咖啡', ip_name: '火影忍者疾风传', source: '库迪官方微博' },
]

const rows = [...collected.map((it) => ({ url: it.url, title: it.title, brand: '', ip_name: '', source: it.source })), ...manual]

// 从标题里拆 brand/ip，供分类判断
function splitTitle(title) {
  const m = (title || '').match(/^(.*?)\s*[×xX×]+\s*(.*)$/)
  if (m) return { brand: m[1].trim(), ip: m[2].trim() }
  const m2 = (title || '').match(/^(.*?)\s*携手\s*(.*)$/)
  if (m2) return { brand: m2[1].trim(), ip: m2[2].trim() }
  return { brand: '', ip: '' }
}

const esc = (v) => String(v == null ? '' : v).replace(/'/g, "''")

const cases = rows.map((r) => {
  const { brand, ip } = splitTitle(r.title)
  const cat = categorize(r.source, r.title, brand || r.brand, ip || r.ip_name)
  return `WHEN '${esc(r.url)}' THEN '${cat}'`
})

const sql = `UPDATE collabs SET category = CASE url\n${cases.join('\n')}\nELSE 'other' END;`

console.log(sql)
