import { load } from 'cheerio'
import { imageDigest, isJunkImgUrl, normalizeImgUrl } from './imgcheck.js'

const selectors = {
  scla: '.l_bianjqbox', 'scla-news': '.l_bianjqbox',
  socialbeta: '.content', 'socialbeta-scenes': '.content',
  gamersky: '.Mid2L_con', club: 'body', nowre: '.gallary-slick',
  yystv: '.news-wrapper .main-left',
  search: 'article, .article-content, .article_content, #article_content, .article_con, #article-detail',
}
const portalBodies = {
  'www.cqn.com.cn': '.page_ct .page_nr',
  'www.chinanews.com': '.left_zw',
  'www.foodscn.cn': '.newscont .intro',
  'm.cnmo.com': '.page-text .page-con',
  'finance.sina.com.cn': '#artibody',
}

// 一个元素的原图和缩略图只选一个。只在可定位正文的文章里取图。
export function candidates(html, type, url) {
  if (!selectors[type]) return []
  const $ = load(html)
  const body = type === 'search' && portalBodies[new URL(url).hostname]
  const root = $(body || selectors[type]).first()
  root.find('aside,footer,.related,.recommend,.ad,.ads,.advert,.share,.linked-article-list,.main-right').remove()
  const rows = []
  for (const el of root.find('img').toArray()) {
    const a = el.attribs
    if (/二维码|扫码|关注公众号|广告位|赞助商/.test([a.alt,a.title,a.class].join(' '))) continue
    if (+a.width < 100 || +a.height < 100) continue
    const raw = a['data-src'] || a['data-original'] || a.src
    if (!raw) continue
    let src
    try { src = new URL(raw, url) } catch { continue }
    const { hostname: host, pathname: path } = src
    if (type.startsWith('socialbeta') && !(host === 'socialbeta.oss-cn-hangzhou.aliyuncs.com' && path.startsWith('/upload/'))) continue
    if (type.startsWith('scla') && !(host === 'www.scla.com.cn' && path.includes('/ueditor/upload/image/'))) continue
    if (type === 'nowre' && !(host === 'nowre.com' && path.startsWith('/wp-content/uploads/'))
        && !(host === 'files.nowre.com' && path.startsWith('/articles/'))) continue
    if (type === 'yystv' && !(host === 'alioss.yystv.cn' && path.startsWith('/news/'))) continue
    if (type === 'club' && !path.includes('/users/clubcontent/')) continue
    if (type === 'gamersky' && path.includes('/upimg/new_preview/')) continue
    if (['gamersky','club'].includes(type) && !host.endsWith('.gamersky.com')) continue
    src.hash = ''
    const u = normalizeImgUrl(src.href)
    if (!u || isJunkImgUrl(u)) continue
    const hd = ['gamersky','club'].includes(type) ? u.replace(/([/_])small_(\d+)/, '$1origin_$2') : u
    rows.push(hd === u ? [u] : [hd, u])
  }
  return rows
}

export async function gallery(rows, check = imageDigest) {
  const photos = []
  const seen = new Set()
  const hashes = new Set()
  for (const variants of rows) {
    for (const u of variants) {
      if (seen.has(u) || seen.size >= 12) break
      seen.add(u)
      const hash = await check(u)
      if (!hash) continue
      if (!hashes.has(hash)) {
        hashes.add(hash)
        photos.push(u)
      }
      break
    }
    if (photos.length >= 6 || seen.size >= 12) break
  }
  return photos
}

// 盘点正文没有对应小节图。只关联逐条核对过的原文与活动，标题变化后失效。
const verified = [
  ['LE4P088S0519EGA0.html#d5', 'M Stand×Barbour', '29194'],
  ['LDI49KGO0519EGA0.html#d2', '星巴克 × 宝可梦', '29123'],
  ['LD0PEB8O0519EGA0.html#d9', '星巴克×宝可梦', '29123'],
  ['LDI49KGO0519EGA0.html#d11', 'Manner × 韩国设计师品牌Woo Youngmi', '29155'],
  ['LD0PEB8O0519EGA0.html#d8', '茉莉奶白×RIIZE', '28996'],
]
export function supplement(item) {
  const match = verified.find(([key, title]) => item.url.endsWith('/' + key) && item.title === title)
  if (match) return 'https://socialbeta.com/campaign/' + match[2]
  if (item.url.endsWith('/LE4P088S0519EGA0.html#d3') && item.title === '瑞幸咖啡×《原神》') {
    return 'https://upload-bbs.miyoushe.com/upload/2026/12/04/75276539/fc378ad1fa0d16a325f401b44842738c_4519827498200912776.png'
  }
}
