import { load } from 'cheerio'
import { imageDigest, isJunkImgUrl, normalizeImgUrl, publicImage } from './imgcheck.js'

const selectors = {
  scla: '.l_bianjqbox', 'scla-news': '.l_bianjqbox',
  socialbeta: '.content', 'socialbeta-scenes': '.content',
  gamersky: '.Mid2L_con', club: 'body', nowre: '.gallary-slick',
  yystv: '.news-wrapper .main-left',
  search: 'article, .article-content, .article_content, #article_content, .article_con, #article-detail',
}
const portalBodies = {
  'www.bjnews.com.cn': '.article-text .content-name',
  'www.163.com': '.post_body',
  'm.163.com': '.article-body',
  'm.dongman.la': 'article .content-body',
  'www.cqn.com.cn': '.page_ct .page_nr, .detail_content #content, .detail_content .content',
  'www.chinanews.com': '.left_zw',
  'www.foodscn.cn': '.newscont .intro',
  'm.cnmo.com': '.page-text .page-con',
  'finance.sina.com.cn': '#artibody',
  'cj.sina.com.cn': '#artibody',
  'k.sina.com.cn': '#artibody',
  'tech.china.com': '#chan_newsDetail, .chan_newsDetail',
  '3w.huanqiu.com': '.a-con',
  'ol.3dmgame.com': '.warp_center',
  'www.cqcb.com': '.sycontent',
  'news.qq.com': '.rich_media_content',
  'www.macaodaily.com': '#ozoom, .ozoom',
  'www.ithome.com': '#paragraph, .paragraph',
  'www.xinhuanet.com': '#detailContent',
  'zt.ztgame.com': '.detail',
  '3g.ali213.net': '#Content, .Content',
  'crd.cn': '.conrighttop',
  'www.4anet.com': '#post-body, .post-body',
  'post.smzdm.com': '.J_article',
  'news.mydrivers.com': '.news_info',
}

function articleIdentity(url) {
  const u=new URL(url)
  for (const key of [...u.searchParams.keys()]) if (/^(?:utm_.+|finpagefr|adChannelId|agt)$/i.test(key)) u.searchParams.delete(key)
  if (['m.dongman.la','www.dongman.la'].includes(u.hostname)) u.hostname='www.dongman.la'
  if (['k.sina.cn','k.sina.com.cn'].includes(u.hostname)) u.hostname='k.sina.com.cn'
  // 游侠移动文章在 canonical 中增加年月；只接受同一数字文章编号。
  const ali=u.hostname==='3g.ali213.net' ? u.pathname.match(/^\/news\/html\/(\d+)\.html$/) :
    u.hostname==='www.ali213.net' ? u.pathname.match(/^\/news\/html\/\d{4}-\d{2}\/(\d+)\.html$/) : null
  if (ali) return 'ali213:'+ali[1]
  return u.href.replace(/\/$/,'')
}

// 一个元素的原图和缩略图只选一个。只在可定位正文的文章里取图。
export function candidates(html, type, url) {
  if (!selectors[type]) return []
  const $ = load(html)
  const article = new URL(url)
  const ref=$('link[rel=canonical]').attr('href') || $('meta[property="og:url"]').attr('content')
  if (ref && (!URL.canParse(ref,url) || articleIdentity(new URL(ref,url).href)!==articleIdentity(article.href))) return []
  const juksy = article.hostname === 'www.juksy.com' && article.pathname.match(/^\/article\/(\d+)$/)
  const body = type === 'search' && portalBodies[new URL(url).hostname]
  const campaign = type.startsWith('socialbeta') && $('.cont_cam').length
  const root = $(campaign ? '.cont_cam .content' : body || selectors[type]).first()
  root.find('aside,footer,.related,.recommend,.ad,.ads,.advert,.share,.linked-article-list,.main-right').remove()
  const rows = []
  // JUKSY 图片地址内含文章 ID。主图有时在 article 外面，只接受当前报道的目录。
  if (type === 'search' && juksy) {
    for (const el of $('meta[property="og:image"],meta[name="twitter:image"],img').toArray()) {
      const a=el.attribs
      const u=normalizeImgUrl(a.content || a['data-src'] || a['data-original'] || a.src)
      if (publicImage(u) && new URL(u).hostname==='assets.juksy.com' &&
          new URL(u).pathname.startsWith('/files/articles/'+juksy[1]+'/') && !isJunkImgUrl(u)) rows.push([u])
    }
    return rows
  }
  const imageSelector=body && article.hostname==='post.smzdm.com' ? '.img_desc img' : 'img'
  for (const el of root.find(imageSelector).toArray()) {
    const a = el.attribs
    if (/二维码|扫码|关注公众号|广告位|赞助商/.test([a.alt,a.title,a.class].join(' '))) continue
    if (+a.width < 100 || +a.height < 100) continue
    const raw = a['data-src'] || a['data-original'] || a['data-lazy-src'] || a.src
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
    if (!publicImage(u) || isJunkImgUrl(u)) continue
    const hd = ['gamersky','club'].includes(type) ? u.replace(/([/_])small_(\d+)/, '$1origin_$2') : u
    rows.push(hd === u ? [u] : [hd, u])
  }
  // 没有可定位正文图时才回退文章元数据。页面明确指向其它文章时不沿用封面。
  if (type==='search' && !rows.length) {
    if (ref || $('meta[property="og:type"][content="article"]').length) {
      for (const el of $('meta[property="og:image"],meta[name="twitter:image"]').toArray()) {
        const u=normalizeImgUrl(el.attribs.content)
        if (publicImage(u) && !isJunkImgUrl(u)) rows.push([u])
      }
    }
  }
  return rows
}

// 已通过公开阅读器核对的同页候选。无法直接读取的文章不猜文件名或绕过权限。
export function readerCandidates(page,article) {
  if (!publicImage(article) || !page || page.article!==article || page.sameEvent!==true || !Array.isArray(page.images)) return []
  const origin=new URL(article)
  const juksy=origin.hostname==='www.juksy.com' && origin.pathname.match(/^\/article\/(\d+)$/)
  return page.images.filter(u=>publicImage(u) && !isJunkImgUrl(u) && (juksy ?
    (new URL(u).hostname==='assets.juksy.com' && new URL(u).pathname.startsWith('/files/articles/'+juksy[1]+'/')) :
    new URL(u).hostname!=='assets.juksy.com'))
    .map(u=>[u])
}

export async function gallery(rows, check = imageDigest) {
  const photos = []
  const seen = new Set()
  const hashes = new Set()
  for (const variants of rows) {
    for (const u of variants) {
      if (seen.size >= 12) break
      if (seen.has(u)) continue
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
