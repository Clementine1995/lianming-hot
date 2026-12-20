// 把缺 image_url 的条目逐条抓详情页补图，输出 url→image_url 映射 + UPDATE SQL 批次（供 exec_sql 批量执行）。
// 用法：node src/backfill-images.js
//   清单优先读 data/missing-image-urls.json；没有就自动从 data/lianming.json 里挑缺图的条目。
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { articleGallery, localCoverMaterials } from './cover.js'
import { publicImage } from './imgcheck.js'

const listPath = new URL('../data/missing-image-urls.json', import.meta.url)
const list = existsSync(listPath)
  ? JSON.parse(readFileSync(listPath, 'utf8'))
  : JSON.parse(readFileSync(new URL('../data/lianming.json', import.meta.url), 'utf8')).items
      .filter((i) => !i.image_url)
      .map((i) => ({ url: i.url }))

const materials=localCoverMaterials()
const out = []
const seen=new Set()
for (const [i,item] of list.entries()) {
  if (!publicImage(item?.url) || seen.has(item.url)) {
    out.push({line:i+1,ok:false,reason:'非公开 HTTPS 地址或重复'})
    continue
  }
  seen.add(item.url)
  const {cover,candidates,reason,failures}=await articleGallery({...item,...materials.get(item.url)})
  // 未核实同场的图可交下一次复核，不能直接生成云端变更建议。
  out.push({url:item.url,ok:!!cover,image_url:cover?.url||'',cover,candidates,reason,failures})
  console.log(i+1,'/',list.length,cover?'同场封面实测通过':reason)
  await new Promise(resolve=>setTimeout(resolve,500))
}

const got = out.filter((x) => x.ok)
const stamp = new Date().toISOString().replace(/\D/g, '')
writeFileSync(new URL(`../data/image-backfill-${stamp}.json`, import.meta.url), JSON.stringify(out, null, 2))

const esc = (v) => (v == null ? 'NULL' : "'" + String(v).replace(/'/g, "''") + "'")
const B = 40
const dir = fileURLToPath(new URL(`../data/image-batches-${stamp}`, import.meta.url))
mkdirSync(dir, { recursive: true })
const batches = []
for (let i = 0; i < got.length; i += B) {
  const chunk = got.slice(i, i + B)
  const vals = chunk.map((it) => `(${esc(it.url)}, ${esc(it.image_url)})`).join(',\n')
  const sql = `UPDATE collabs AS c SET image_url = v.image_url\nFROM (VALUES\n${vals}\n) AS v(url, image_url)\nWHERE c.url = v.url AND NULLIF(c.image_url,'') IS NULL RETURNING c.id,c.url;`
  batches.push(sql)
  const n = String(i / B + 1).padStart(2, '0')
  writeFileSync(`${dir}/ib-${n}.sql`, sql, 'utf8')
  writeFileSync(`${dir}/ib-${n}.oneline.sql`, sql.replace(/\n/g, ' '), 'utf8')
}
console.log(`\n${got.length}/${out.length} 抓到图 -> ${batches.length} 批（data/image-batches-${stamp}/）`)
batches.forEach((b, i) => console.log(`  ib-${String(i + 1).padStart(2, '0')}: ${Buffer.from(b).length} 字节`))
