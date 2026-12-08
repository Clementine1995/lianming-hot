// 把缺 image_url 的条目逐条抓详情页补图，输出 url→image_url 映射 + UPDATE SQL 批次（供 exec_sql 批量执行）。
// 用法：node src/backfill-images.js
//   清单优先读 data/missing-image-urls.json；没有就自动从 data/lianming.json 里挑缺图的条目。
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import * as cheerio from 'cheerio'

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
// 门户文章（360 资讯来的条目）没有固定选择器：og:image 优先，否则扫正文图，只收可无 referer 直链的 CDN
const PORTAL_IMG_RE = /(inews\.gtimg|n\.sinaimg|media\.nfnews|objectmc.*aliyuncs|nimg\.ws\.126|a\.zdmimg|media\.4anet|cdn\.sounova|oss-cn-hangzhou\.aliyuncs|img\d*\.iqilu\.com|img\d*\.pconline\.com\.cn)/i
const typeOf = (url) => {
  if (url.includes('socialbeta.com')) return 'socialbeta'
  if (url.includes('gamersky.com')) return 'gamersky'
  if (url.includes('yystv.cn')) return 'yystv'
  return 'portal'
}
// 游民星空 small_ 缩略图 → origin_ 原图（更高清），已是 origin_ 或其它前缀不换
const upgrade = (u, type) => {
  if (type === 'gamersky' && u) return u.replace(/(\/|_)(small)_(\d+)/, '$1origin_$3')
  return u
}
const httpsify = (u) => (u.startsWith('//') ? 'https:' + u : u).replace(/^http:\/\//, 'https://')

const fetchHtml = async (url) => {
  const r = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36' },
    redirect: 'follow',
  })
  if (!r.ok) throw new Error(`HTTP ${r.status}`)
  return r.text()
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const portalImage = ($) => {
  const og = $('meta[property="og:image"]').attr('content') || $('meta[name="og:image"]').attr('content') || ''
  if (og && /\.(jpg|jpeg|png|webp)/i.test(og) && !/logo|share|avatar|default|blank/i.test(og)) return httpsify(og)
  // data-src 优先：不少门户用 src="blank.gif" 占位、真图放在 data-src（pconline 就是这样）
  const imgs = $('img').toArray().flatMap((e) => [e.attribs['data-src'], e.attribs.src]).filter(Boolean)
  const hit = imgs.find((s) => PORTAL_IMG_RE.test(s) && /\.(jpg|jpeg|png|webp)/i.test(s) && !/logo|icon|avatar|qrcode|sprite|loading|default|blank/i.test(s))
  return hit ? httpsify(hit) : ''
}

// 游民星空「重定向页」正文是 1.5KB 空壳，图在 data-link 指向的 club 活动页里
const gamerskyClubImage = async (html) => {
  const link = (html.match(/data-link=["']([^"']+)["']/i) || [])[1]
  if (!link) return ''
  try {
    const $ = cheerio.load(await fetchHtml(link))
    const src = $('img[src*="gamersky.com"]').toArray()
      .flatMap((e) => [e.attribs['data-src'], e.attribs.src])
      .find((s) => s && /users\/clubcontent/.test(s) && !/\/icon\.(jpg|png)$/i.test(s))
    return src ? upgrade(httpsify(src), 'gamersky') : ''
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
    if (type === 'portal') {
      img = portalImage(cheerio.load(html))
    } else {
      // 取正文容器内第一张非 icon / 非占位的图（部分 shouyou 文首图是游戏 icon.jpg，专题页里还有 blank.png）
      img = cheerio.load(html)(IMG_SEL[type]).toArray()
        .map((e) => e.attribs.src || e.attribs['data-src'] || '')
        .find((s) => s && !/\/icon\.(jpg|png)$/i.test(s) && !/blank|spacer|logo/i.test(s)) || ''
      img = upgrade(img, type)
      if (type === 'gamersky' && !img) img = await gamerskyClubImage(html)
    }
  } catch (e) {
    err = e.message
  }
  out.push({ url: item.url, image_url: img, ok: !!img })
  console.log(`${String(i + 1).padStart(3)}/${list.length} ${img ? '✓' : '✗'} ${item.url}${img ? ' -> ' + img.slice(-40) : err ? ' (' + err + ')' : ''}`)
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
