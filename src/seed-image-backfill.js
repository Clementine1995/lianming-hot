// 把 collect 抓到的 image_url 回填到数据库（按 url 匹配，只更新有图的条目）
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const data = JSON.parse(readFileSync(new URL('../data/lianming.json', import.meta.url), 'utf8'))
const withImg = data.items.filter((i) => i.image_url)

const esc = (v) => (v == null ? 'NULL' : "'" + String(v).replace(/'/g, "''") + "'")

// 每批 40 条，用单条 VALUES 批量 UPDATE（避免 178 次单条调用）
const B = 40
const batches = []
for (let i = 0; i < withImg.length; i += B) {
  const chunk = withImg.slice(i, i + B)
  const vals = chunk.map((it) => `(${esc(it.url)}, ${esc(it.image_url)})`).join(',\n')
  batches.push(`UPDATE collabs AS c SET image_url = v.image_url\nFROM (VALUES\n${vals}\n) AS v(url, image_url)\nWHERE c.url = v.url;`)
}

const dir = fileURLToPath(new URL('../data/image-batches', import.meta.url))
rmSync(dir, { recursive: true, force: true })
mkdirSync(dir, { recursive: true })
batches.forEach((b, i) => {
  const n = String(i + 1).padStart(2, '0')
  writeFileSync(`${dir}/ib-${n}.sql`, b, 'utf8')
  writeFileSync(`${dir}/ib-${n}.oneline.sql`, b.replace(/\n/g, ' '), 'utf8')
})
console.log(`${withImg.length} 条有图 -> ${batches.length} 批`)
batches.forEach((b, i) => {
  const n = String(i + 1).padStart(2, '0')
  console.log(`  ib-${n}: ${Buffer.from(b).length} 字节`)
})
