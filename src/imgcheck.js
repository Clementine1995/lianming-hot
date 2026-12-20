import { createHash } from 'node:crypto'
import { lookup } from 'node:dns'
import { BlockList, isIP } from 'node:net'
import { Agent } from 'undici'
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
// 媒体对象存储的 /default/年月/日/ 是正文目录，仍拦截 default.jpg 等占位文件。
export const isJunkImgUrl = (u) => JUNK_RE.test(String(u).replace(/\/default\/(?=20\d{4}\/\d{2}\/)/gi,'/')) ||
  /\/(?:origin|small)_202511251946547188\.png(?:[?#]|$)/i.test(u)

// 封面来源、图床和跳转使用相同的地址边界。不向调试日志转抄失败 URL。
export function publicImage(url) {
  if (typeof url!=='string' || url.length>4096 || !url.startsWith('https://') || !URL.canParse(url) ||
      /[\\\s#\x00-\x1f\x7f]|%(?:00|0a|0d|25|5c)|(?:^|\/)(?:\.|%2e){1,2}\//i.test(url)) return false
  const u=new URL(url)
  if (u.port || u.username || u.password || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(u.hostname) ||
      /(^|\.)(local|localhost|lan|internal|home|arpa|onion|localdomain|intranet)$/.test(u.hostname)) return false
  let decoded
  try { decoded=decodeURIComponent(url) } catch { return false }
  if (/[\x00-\x1f\x7f\\]|(?:token|password|passwd|sharecode|authorization|cookie|secret|credential|signature|access[_-]?key|api[_-]?key|session[_-]?id)\s*[:=]|[?&](key|auth|sig|sid)=|(?:sk-|wbpk_)[\w-]{10,}|https?:\/\/[^/?#\s]*@/i.test(decoded)) return false
  // 部分图床有嵌套的原图参数，禁止把内部地址带入代理 URL。
  for (const [,nested] of u.searchParams) if (/^(?:https?:)?\/\//i.test(nested)) {
    const inner=normalizeImgUrl(nested)
    if (!inner || !publicImage(inner)) return false
  }
  return true
}

// 在建立连接的同一次 DNS 查找中核实实际目标，避免先检查再重新解析。
const blocked = new BlockList()
for (const [addr,bits] of [
  ['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],
  ['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],['192.88.99.0',24],['192.168.0.0',16],
  ['198.18.0.0',15],['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',3]
]) blocked.addSubnet(addr,bits)
const global6 = new BlockList()
global6.addSubnet('2000::',3,'ipv6')
for (const [addr,bits] of [['2001::',23],['2001:db8::',32],['2002::',16],['3fff::',20]])
  blocked.addSubnet(addr,bits,'ipv6')
export function publicAddress(address) {
  const family=isIP(address)
  if (family===4) return !blocked.check(address)
  return family===6 && global6.check(address,'ipv6') && !blocked.check(address,'ipv6')
}
const dispatcher = new Agent({connect:{lookup(host,opts,cb) {
  lookup(host,{...opts,all:true},(error,records)=>{
    if (error) return cb(error)
    if (!records.length || !records.every(r=>publicAddress(r.address))) return cb(Error('非公开 DNS 地址'))
    if (opts.all) cb(null,records)
    else cb(null,records[0].address,records[0].family)
  })
}}})

// 兼容门户及旧站字符集。封面原文禁止静默跳到另一篇文章。
export async function publicHtml(url,{agent=UA,timeout=15000,follow=false}={}) {
  const signal=AbortSignal.timeout(timeout)
  for (let i=0;i<=3;i++) {
    if (!publicImage(url)) throw Error('非公开 HTTPS 地址')
    const res=await fetch(url,{dispatcher,redirect:'manual',referrerPolicy:'no-referrer',signal,
      headers:{'User-Agent':agent,Accept:'text/html,application/xhtml+xml,application/rss+xml'}})
    if (res.status!==200) {
      const loc=res.headers.get('location')
      await res.body?.cancel()
      if (follow && loc && [301,302,303,307,308].includes(res.status)) {
        url=new URL(loc,url).href
        continue
      }
      throw Object.assign(Error('HTTP '+res.status),{status:res.status})
    }
    const parts=[]
    let size=0
    for await (const part of res.body) {
      size+=part.length
      if (size>8*1024*1024) throw Error('来源页过大')
      parts.push(part)
    }
    const buf=Buffer.concat(parts)
    const header=(res.headers.get('content-type')||'')+' '+buf.subarray(0,2048).toString('latin1')
    const charset=header.match(/charset=["']?([\w-]+)/i)?.[1] || 'utf-8'
    try { return new TextDecoder(/gb2312|gbk|gb18030/i.test(charset)?'gb18030':charset).decode(buf) }
    catch { return buf.toString('utf8') }
  }
  throw Error('来源页跳转过多')
}

// 实测这张图能不能被前端无 referer 加载出来
export async function verifyImage(url) {
  return !!(await imageDigest(url))
}

export async function imageDigest(url,options={}) {
  return checkedImage(url,{reportRefusal:options.reportRefusal})
}

// 本地文字识别复用直链校验。仅按需在内存保留通过检验的同源图片。
export async function posterImage(url) {
  return checkedImage(url,{poster:true})
}

async function checkedImage(url,{reportRefusal=false,poster=false}={}) {
  const u = normalizeImgUrl(url)
  if (!publicImage(u) || isJunkImgUrl(u) || SKIP_IMG_RE.test(u)) return false
  const ac = new AbortController()
  const timer = setTimeout(() => ac.abort(), TIMEOUT_MS)
  try {
    let target=u, res
    for (let i=0;i<=3;i++) {
      if (!publicImage(target) || isJunkImgUrl(target) || SKIP_IMG_RE.test(target)) return false
      res=await fetch(target,{
        headers:{'User-Agent':UA, Accept:'image/avif,image/webp,image/apng,image/*,*/*;q=0.8'},
        dispatcher,referrerPolicy:'no-referrer',redirect:'manual',signal:ac.signal
      })
      if (![301,302,303,307,308].includes(res.status)) break
      const loc=res.headers.get('location')
      if (poster || !loc) return false
      await res.body?.cancel()
      target=new URL(loc,target).href
    }
    if (res.status !== 200) {
      if (reportRefusal && [400,401,403,404,410,429].includes(res.status))
        throw Object.assign(Error('HTTP '+res.status),{status:res.status})
      return false
    }
    if (!IMG_CT.test(res.headers.get('content-type') || '')) return false
    const declared = Number(res.headers.get('content-length') || 0)
    if (declared && declared > MAX_BYTES) return false
    const hash = createHash('sha256')
    const parts=poster?[]:null
    let size = 0
    for await (const chunk of res.body) {
      size += chunk.length
      if (size > MAX_BYTES) return false
      hash.update(chunk)
      parts?.push(chunk)
    }
    if (size < MIN_BYTES) return false
    const sha256=hash.digest('hex')
    return poster ? {sha256,bytes:Buffer.concat(parts)} : sha256
  } catch (error) {
    if (reportRefusal && error.status) throw error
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
