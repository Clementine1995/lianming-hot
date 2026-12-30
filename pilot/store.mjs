import { createHash, randomUUID } from 'node:crypto'
import fs, { existsSync, mkdirSync, readFileSync, openSync, closeSync, unlinkSync } from 'node:fs'
import { mergeHistory, verifiedAdditions } from '../guide/status.js'
import { pairKey } from '../src/collect.js'

export const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex')
export const shanghai = time => new Date(new Date(time).getTime() + 8 * 3600000).toISOString().slice(0,10)
export const day = date => /^\d{4}-\d\d-\d\d$/.test(date) && Number.isFinite(Date.parse(date)) &&
  new Date(date).toISOString().startsWith(date)
export const root = new URL('./local/', import.meta.url)
export async function locked(fn) {
  mkdirSync(root,{recursive:true})
  const lock = new URL('run.lock',root)
  const fd = openSync(lock,'wx')
  try { return await fn() } finally { closeSync(fd); unlinkSync(lock) }
}
const json = file => JSON.parse(readFileSync(file,'utf8').replace(/^\uFEFF/,''))
export function read(name, missing) {
  const file = new URL(name,root)
  return existsSync(file) ? json(file) : missing
}
export function save(name, data) {
  const file = new URL(name,root)
  const tmp = new URL(name+'.'+randomUUID()+'.tmp',root)
  mkdirSync(new URL('.',file), { recursive:true })
  // 字符串（如 Markdown 日报）按正常文本保存，不做 JSON.stringify，避免变成带引号转义换行的单行串。
  const text = typeof data === 'string' ? data.replace(/\n*$/,'\n') : JSON.stringify(data,null,2)+'\n'
  fs.writeFileSync(tmp,text,{flag:'wx'})
  // Windows 短暂占用时只重试同一份文件的原子替换。失败保留原文件和独立临时副本供核账。
  const delays = [20,50,100,200,400]
  for (let i=0;;i++) {
    try { return fs.renameSync(tmp,file) }
    catch (error) {
      if (i>=delays.length || !['EPERM','EBUSY','EACCES'].includes(error.code)) throw error
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,delays[i])
    }
  }
}

export function urlKey(url,documentOnly=false) {
  const u = new URL(url)
  if (documentOnly || !/^#(?:d\d+|pair-)/.test(u.hash)) u.hash = ''
  for (const k of [...u.searchParams.keys()]) if (/^utm_|^fbclid$/i.test(k)) u.searchParams.delete(k)
  return u.href.replace(/\/$/,'')
}

const norm = s => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
// 列表卡片、详情页与站点后缀常是同一篇稿件的不同写法。这里只回答「是不是同一篇」，不做相似度评分。
// 全半角与中英标点、空白换行、书名号等装饰符号不参与比较；联名连接符 ×、x、X 归成一个记号。
const titleKey = s => {
  const spaced = String(s ?? '').normalize('NFKC')
    .replace(/[×✕✖⨯]|\s+[xX]\s+/g,'×').toLowerCase().replace(/[^\p{L}\p{N}×]/gu,'')
  // 中文之间贴着写的 X 也是连接符（「致态固态硬盘X吹雪联名版」）。
  return spaced.replace(/(?<=\p{Script=Han})x(?=\p{Script=Han})/gu,'×')
}
// 中文没有词界，按相邻两字取内容词；西文与数字整段取。只用重叠与否判定，不计算比例。
const titleWords = s => {
  const out = new Set()
  for (const [run] of titleKey(s).matchAll(/[\p{Script=Han}]+|[a-z][a-z0-9.]*|\d[\d.]+/gu)) {
    if (/[^\p{Script=Han}]/u.test(run[0])) out.add(run)
    else for (let i = 0; i + 1 < run.length; i++) out.add(run.slice(i, i + 2))
  }
  return out
}
// 只表示合作或发布动作的词不足以证明是同一篇稿件。
const genericWord = /^(?:联名|聯名|联动|聯動|官宣|官方|新品|推出|发售|开售|开卖|上线|上市|活动|系列|图赏|预告|详情|来了|最新|正式|宣布|合作|限定|周边|合集|笔记|分享)$/
// same=归一后相同；variant=一方整段被另一方包含（列表截断、栏目前缀或站点名称后缀）；
// rewritten=措辞不同但有共同内容词；unrelated=没有任何内容重叠，按疑似错页或换稿处理。
export function titleDiff(a, b) {
  const x = titleKey(a ?? ''), y = titleKey(b ?? '')
  if (!x || !y) return 'unrelated'
  if (x === y) return 'same'
  const [short, long] = x.length < y.length ? [x, y] : [y, x]
  // 列表卡片常在两端截断，详情标题也可能带栏目前缀或站点后缀。整段被另一方包含才算可解释差异。
  if (short.length >= 4 && (long.startsWith(short) || long.endsWith(short))) return 'variant'
  const other = titleWords(b)
  return [...titleWords(a)].some(w => w.length >= 2 && other.has(w) && !genericWord.test(w)) ? 'rewritten' : 'unrelated'
}
function pairs(names) {
  const keys = new Set()
  for (const [i,a] of names.entries()) for (const b of names.slice(i+1)) {
    if (!a || !b || !norm(a) || !norm(b) || norm(a) === norm(b)) continue
    for (const [brand,ip_name] of [[a,b],[b,a]]) {
      keys.add(pairKey({brand,ip_name}).split('|').map(norm).sort().join('|'))
    }
  }
  return keys
}
export function associatedUrls(value) {
  let also = value || []
  if (typeof also === 'string' && !URL.canParse(also)) also = JSON.parse(also) || []
  if (typeof also === 'string') also = [also]
  if (!Array.isArray(also) || also.some(url=>typeof url!=='string' || !/^https?:\/\//i.test(url) || !URL.canParse(url)))
    throw Error('关联网址格式异常，请核查历史数据')
  return also
}
export function index(items) {
  const urls = new Set(), titles = new Map(), groups = new Map()
  const references = new Map(), originals = new Map()
  // 只保留 v2 已核实的小节主链接。旧数据仍按原规则忽略普通页面锚点。
  const sections = new Set()
  const sectionKey = url => urlKey(url,true)+new URL(url).hash
  function lookup(url) {
    if (sections.size && url.includes('#')) {
      const key = sectionKey(url)
      if (sections.has(key)) return key
    }
    return urlKey(url)
  }
  function add(item) {
    const also = associatedUrls(item.also_urls)
    for (const url of [item.url,...also]) if (URL.canParse(url)) {
      if (url===item.url && /^v2:[a-f0-9]{64}$/.test(item.fingerprint) && new URL(url).hash)
        sections.add(sectionKey(url))
      const key = lookup(url)
      urls.add(key)
      originals.set(key,item.url)
    }
    references.set(item.url,{title:item.title,date:item.date || item.pub_date,
      id:Number.isSafeInteger(item.id)?item.id:undefined,key:hash(item.url)})
    if (item.title) titles.set(norm(item.title),item.url)
    for (const k of pairs(item.names || [item.brand,item.ip_name])) groups.set(k,item.url)
  }
  items.forEach(add)
  return {
    count:items.length, urls, add, known:url => urls.has(lookup(url)), reference:url=>references.get(url),
    knownReference:url=>references.get(originals.get(lookup(url))),
    link(item) {
      if (urls.has(lookup(item.url))) return { kind:'已有网址' }
      const title = titles.get(norm(item.title))
      if (title) return { kind:'同题待比', other:title }
      for (const key of pairs(item.names || [])) {
        if (groups.has(key)) return { kind:'同组合待比', other:groups.get(key) }
      }
      // 历史记录常缺一侧或把品牌和作品拼成一个字段。只提示两处独立命中，不合并。
      for (const [title,url] of titles) {
        const hits = (item.names || []).map(norm).filter(n=>n.length>=2 && title.includes(n))
        if (hits.some(a=>hits.some(b=>!a.includes(b) && !b.includes(a)))) {
          return { kind:'旧标题含双方待比', other:url }
        }
      }
      return { kind:'未匹配' }
    }
  }
}
export function baseline() {
  const snapshot = json(new URL('../data/lianming.json',import.meta.url))
  const history = json(new URL('../data/status-review.json',import.meta.url))
  const merged = mergeHistory(snapshot.items,history.items)
  return index(merged.concat(verifiedAdditions(merged)))
}

export function revision(doc) {
  return hash([doc.url,doc.title,doc.date,doc.body])
}
export function record(state, doc, time) {
  const before = state[doc.url]
  const id = revision(doc)
  const change = !before ? '初见' : before.id !== id ? '改文' : '未变'
  state[doc.url] = { ...doc, id, firstSeen:before?.firstSeen || time, checked:time,
    updated:change === '未变' && !before.unavailable ? before.updated : time,
    previous:change === '改文' ? before.id : before?.previous }
  return change
}
