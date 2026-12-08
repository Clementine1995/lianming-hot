// 把缺 image_url 的条目逐条抓详情页补图，输出 url→image_url 映射 + UPDATE SQL 批次（供 exec_sql 批量执行）。
// 用法：node src/backfill-images.js
//   清单优先读 data/missing-image-urls.json；没有就自动从 data/lianming.json 里挑缺图的条目。
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import * as cheerio from 'cheerio'
import { pickImage, normalizeImgUrl, PREFER_IMG_RE } from './imgcheck.js'

const listPath = new URL('../data/missing-image-urls.json', import.meta.url)
const list = existsSync(listPath)
  ? JSON.parse(readFileSync(listPath, 'utf8'))
  : JSON.parse(readFileSync(new URL('../data/lianming.json', import.meta.url), 'utf8')).items
      .filter((i) => !i.image_url)
      .map((i) => ({ url: i.url }))

const IMG_SEL = {
  socialbeta: 'img[src*="oss-cn-hangzhou.aliyuncs.com/upload/"]',
  // 游民星空正文容器 .Mid2L_con 内才是文章主图；裸选择器会先命中频道默认 banner（shouyou 页全是同一张）
  // 图片 CDN 有三条：旧 img1…/upimg/、新 img1b…/new/content/、图文 img1…/imageYYYY/，故直接按域名匹配（容器内全是正文图）
  gamersky: '.Mid2L_con img[src*="gamersky.com"]',
  yystv: 'img[src*="alioss.yystv.cn/news/"]',
}
const typeOf = (url) => {
  if (url.includes('socialbeta.com')) return 'socialbeta'
  if (url.includes('gamersky.com')) return 'gamersky'
  if (url.includes('yystv.cn')) return 'yystv'
  return 'portal'
}
const srcAttrs = (els) => els.flatMap((e) => [e.attribs['data-src'], e.attribs.src]).filter(Boolean)
// 游民星空 small_ 缩略图 → origin_ 原图（更高清），origin_ 实测取不到时退回 small_
const hdFirst = (urls) => {
  const up = (u) => u.replace(/(\/|_)(small)_(\d+)/, '$1origin_$3')
  return [...new Set(urls.flatMap((u) => [up(u), u]))]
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

// 门户文章没有固定选择器：og:image 优先 → 已知媒体 CDN → 其余按文档顺序；能不能用由 imgcheck 实测决定
const portalCandidates = ($) => {
  const og = $('meta[property="og:image"]').attr('content') || $('meta[name="og:image"]').attr('content') || ''
  const rest = srcAttrs($('img').toArray()).map(normalizeImgUrl).filter(Boolean)
  return [normalizeImgUrl(og), ...rest.filter((u) => PREFER_IMG_RE.test(u)), ...rest.filter((u) => !PREFER_IMG_RE.test(u))].filter(Boolean)
}

// 游民星空「重定向页」正文是 1.5KB 空壳，图在 data-link 指向的 club 活动页里
const gamerskyClubImage = async (html) => {
  const link = (html.match(/data-link=["']([^"']+)["']/i) || [])[1]
  if (!link) return ''
  try {
    const $ = cheerio.load(await fetchHtml(link))
    const cands = srcAttrs($('img[src*="gamersky.com"]').toArray()).filter((s) => s && /users\/clubcontent/.test(s))
    return pickImage(hdFirst(cands))
  } catch {
    return ''
  }
}

const out = [] // { url, image_url, ok }
const DELAY = 500
for (const [i, item] of list.entries()) {
  const type = typeOf(item.url)
  let img = ''
  let err = ''
  try {
    const html = await fetchHtml(item.url)
    const $ = cheerio.load(html)
    img = await pickImage(type === 'portal' ? portalCandidates($) : hdFirst(srcAttrs($(IMG_SEL[type]).toArray())))
    if (type === 'gamersky' && !img) img = await gamerskyClubImage(html)
  } catch (e) {
    err = e.message
  }
  out.push({ url: item.url, image_url: img, ok: !!img })
  console.log(`${String(i + 1).padStart(3)}/${list.length} ${img ? '✓' : '✗'} ${item.url}${img ? ' -> ' + img.slice(-40) : err ? ' (' + err + ')' : ''}`)
  await sleep(DELAY)
}

const got = out.filter((x) => x.ok)
const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '')
writeFileSync(new URL(`../data/image-backfill-${stamp}.json`, import.meta.url), JSON.stringify(out, null, 2))

const esc = (v) => (v == null ? 'NULL' : "'" + String(v).replace(/'/g, "''") + "'")
const B = 40
const dir = fileURLToPath(new URL(`../data/image-batches-${stamp}`, import.meta.url))
rmSync(dir, { recursive: true, force: true })
mkdirSync(dir, { recursive: true })
const batches = []
for (let i = 0; i < got.length; i += B) {
  const chunk = got.slice(i, i + B)
  const vals = chunk.map((it) => `(${esc(it.url)}, ${esc(it.image_url)})`).join(',\n')
  const sql = `UPDATE collabs AS c SET image_url = v.image_url\nFROM (VALUES\n${vals}\n) AS v(url, image_url)\nWHERE c.url = v.url;`
  batches.push(sql)
  const n = String(i / B + 1).padStart(2, '0')
  writeFileSync(`${dir}/ib-${n}.sql`, sql, 'utf8')
  writeFileSync(`${dir}/ib-${n}.oneline.sql`, sql.replace(/\n/g, ' '), 'utf8')
}
console.log(`\n${got.length}/${out.length} 抓到图 -> ${batches.length} 批（data/image-batches-${stamp}/）`)
batches.forEach((b, i) => console.log(`  ib-${String(i + 1).padStart(2, '0')}: ${Buffer.from(b).length} 字节`))
