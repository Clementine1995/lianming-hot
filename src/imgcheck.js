import { createHash } from 'node:crypto'
// 封面图能不能入库，靠实测不靠名单。
// 前端是 <img referrerpolicy="no-referrer">，Node fetch 默认不带 Referer，两者对防盗链图床的判定一致，
// 所以这里用同样方式（无 Referer + 浏览器图片 Accept）真取一次：200 + image/* + 体积够大才算可直链。
// 2026-12-08 起因：新京报那条原文有图，但图床 media.bjnews.com.cn 不在静态白名单里，直接被判无图。
// 白名单从此只做「候选优先级」，不再一票否决——新门户/新图床不用再人工补名单。
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36'
const IMG_CT = /^image\/(jpeg|jpg|png|webp|gif|avif)(?:;|$)/i
const MIN_BYTES = 3072
const MAX_BYTES = 12 * 1024 * 1024
const TIMEOUT_MS = 8000

// 已知媒体 CDN：只用来把候选图排到前面（多半是正文图），命中与否都能用
export const PREFER_IMG_RE =
  /(inews\.gtimg|n\.sinaimg|media\.nfnews|objectmc.*aliyuncs|nimg\.ws\.126|a\.zdmimg|media\.4anet|cdn\.sounova|oss-cn-hangzhou\.aliyuncs|image-cdn\.hypb\.st|upload-bbs\.miyoushe|img\d*\.iqilu\.com|img\d*\.pconline\.com\.cn|media\.bjnews\.com\.cn|img\.jiemian\.com|cbres\.jjckb\.cn)/i
// 已知取不到 / 统计代码：连请求都不用发
export const SKIP_IMG_RE = /(wx\d*\.sinaimg|mmbiz\.qpic|pics\d*\.baidu|hm\.baidu|cnzz|googletagmanager|hm\.js)/i
// 占位图 / logo / 图标：按文件名判，不发请求
const JUNK_RE = /(^|[\/._-])(ad|ads|banner|logo|icon|avatar|qrcode|sprite|loading|default|blank|spacer|placeholder|watermark|share)([\/._-]|$)/i

export const normalizeImgUrl = (u) => {
  if (!u) return ''
  const s = String(u).trim()
  const abs = s.startsWith('//') ? 'https:' + s : s
  return /^https?:\/\//i.test(abs) ? abs.replace(/^http:\/\//i, 'https://') : ''
}
export const isJunkImgUrl = (u) => JUNK_RE.test(u) || /\/(?:origin|small)_202511251946547188\.png(?:[?#]|$)/i.test(u)

// 实测这张图能不能被前端无 referer 加载出来
export async function verifyImage(url) {
  return !!(await imageDigest(url))
}

export async function imageDigest(url) {
  const u = normalizeImgUrl(url)
  if (!u || isJunkImgUrl(u) || SKIP_IMG_RE.test(u)) return false
  const ac = new AbortController()
  const timer = setTimeout(() => ac.abort(), TIMEOUT_MS)
  try {
    const res = await fetch(u, {
      headers: { 'User-Agent': UA, Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8' },
      referrerPolicy: 'no-referrer',
      redirect: 'follow',
      signal: ac.signal,
    })
    if (res.status !== 200) return false
    if (!IMG_CT.test(res.headers.get('content-type') || '')) return false
    const declared = Number(res.headers.get('content-length') || 0)
    if (declared && declared > MAX_BYTES) return false
    const hash = createHash('sha256')
    let size = 0
    for await (const chunk of res.body) {
      size += chunk.length
      if (size > MAX_BYTES) return false
      hash.update(chunk)
    }
    return size >= MIN_BYTES && hash.digest('hex')
  } catch {
    return false
  } finally {
    clearTimeout(timer)
    ac.abort()
  }
}

// 按顺序实测候选图，返回第一张能直链的（都取不到返回 ''）。max 限制单条最多试几张，避免 pathological 页面拖慢整轮。
export async function pickImage(cands, { max = 6 } = {}) {
  const seen = new Set()
  for (const raw of cands) {
    const u = normalizeImgUrl(raw)
    if (!u || seen.has(u) || isJunkImgUrl(u) || SKIP_IMG_RE.test(u)) continue
    seen.add(u)
    if (await verifyImage(u)) return u
    if (seen.size >= max) break
  }
  return ''
}
