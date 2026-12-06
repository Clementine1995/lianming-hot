// 把库中缺 image_url 但信源确实有图的条目（SocialBeta/游民星空/游研社）逐条抓详情页补图，
// 输出 url→image_url 映射 + 生成 UPDATE SQL 批次（供 exec_sql 批量执行）。
// 用法：node src/backfill-images.js   （URL 清单从 data/missing-image-urls.json 读）
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import * as cheerio from 'cheerio'

const list = JSON.parse(readFileSync(new URL('../data/missing-image-urls.json', import.meta.url), 'utf8'))

const IMG_SEL = {
  socialbeta: 'img[src*="oss-cn-hangzhou.aliyuncs.com/upload/"]',
  // 游民星空正文容器 .Mid2L_con 内才是文章主图；裸选择器会先命中频道默认 banner（shouyou 页全是同一张）
  // 图片有两条 CDN：旧 img1…/upimg/、新 img1b…/new/content/
  gamersky: '.Mid2L_con img[src*="gamersky.com/upimg"], .Mid2L_con img[src*="gamersky.com/new/content"]',
  yystv: 'img[src*="alioss.yystv.cn/news/"]',
}
const typeOf = (url) => {
  if (url.includes('socialbeta.com')) return 'socialbeta'
  if (url.includes('gamersky.com')) return 'gamersky'
  if (url.includes('yystv.cn')) return 'yystv'
  return ''
}
// 游民星空 small_ 缩略图 → origin_ 原图（更高清），已是 origin_ 或其它前缀不换
const upgrade = (u, type) => {
  if (type === 'gamersky' && u) return u.replace(/(\/|_)(small)_(\d+)/, '$1origin_$3')
  return u
}

const fetchHtml = async (url) => {
  const r = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36' },
    redirect: 'follow',
  })
  if (!r.ok) throw new Error(`HTTP ${r.status}`)
  return r.text()
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const out = [] // { url, image_url, ok }
const DELAY = 500
for (const [i, item] of list.entries()) {
  const type = typeOf(item.url)
  if (!type || !IMG_SEL[type]) { out.push({ url: item.url, image_url: '', ok: false }); continue }
  try {
    const html = await fetchHtml(item.url)
    const $ = cheerio.load(html)
    let img = $(IMG_SEL[type]).first().attr('src') || ''
    img = upgrade(img, type)
    out.push({ url: item.url, image_url: img, ok: !!img })
    console.log(`${String(i + 1).padStart(3)}/${list.length} ${img ? '✓' : '✗'} ${item.url}${img ? ' -> ' + img.slice(-40) : ''}`)
  } catch (e) {
    out.push({ url: item.url, image_url: '', ok: false })
    console.log(`${String(i + 1).padStart(3)}/${list.length} ✗ ${item.url} (${e.message})`)
  }
  await sleep(DELAY)
}

const got = out.filter((x) => x.ok)
writeFileSync(new URL('../data/image-backfill-2.json', import.meta.url), JSON.stringify(out, null, 2))

const esc = (v) => (v == null ? 'NULL' : "'" + String(v).replace(/'/g, "''") + "'")
const B = 40
const dir = fileURLToPath(new URL('../data/image-batches-2', import.meta.url))
rmSync(dir, { recursive: true, force: true })
mkdirSync(dir, { recursive: true })
const batches = []
for (let i = 0; i < got.length; i += B) {
  const chunk = got.slice(i, i + B)
  const vals = chunk.map((it) => `(${esc(it.url)}, ${esc(it.image_url)})`).join(',\n')
  const sql = `UPDATE collabs AS c SET image_url = v.image_url\nFROM (VALUES\n${vals}\n) AS v(url, image_url)\nWHERE c.url = v.url;`
  batches.push(sql)
  const n = String(i / B + 1).padStart(2, '0')
  writeFileSync(`${dir}/ib2-${n}.sql`, sql, 'utf8')
  writeFileSync(`${dir}/ib2-${n}.oneline.sql`, sql.replace(/\n/g, ' '), 'utf8')
}
console.log(`\n${got.length}/${out.length} 抓到图 -> ${batches.length} 批`)
batches.forEach((b, i) => console.log(`  ib2-${String(i + 1).padStart(2, '0')}: ${Buffer.from(b).length} 字节`))
