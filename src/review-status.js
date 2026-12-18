// 每轮保留云库及本地快照。自动证据供本地展示和复核，不改写原始日期或 last_verified_at。
import { readFile, writeFile, rename } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'
import { load } from 'cheerio'
import { mergeFields, mergeHistory, needsRecheck, statusFor } from '../guide/status.js'
import { applyDateEvidence, pickDateContext, dateWithdrawn } from '../guide/date-evidence.js'
import { buildInterest } from '../guide/interest.js'
import { extractGuide } from './guide.js'
import { followUp, updateClues } from './follow-up.js'
import { canonicalBrand, canonicalIp } from './dicts.js'

const queue = new URL('../data/status-review.json', import.meta.url)
const day = 86400000
const chinaDate = ms => new Date(ms + 8 * 3600000).toISOString().slice(0, 10)
const selectors = new Map([
  ['socialbeta.com', '.content'], ['www.scla.com.cn', '.l_bianjqbox'],
  ['nowre.com', '.info-common-cont'], ['www.yystv.cn', '.news-wrapper'],
  ...['www', 'shouyou', 'ol'].map(sub => [sub + '.gamersky.com', '.Mid2L_con']),
])

async function cloudRows() {
  const app = await readFile(new URL('../assets/app.js', import.meta.url), 'utf8')
  const key = app.match(/publishableKey: '(wbpk_[\w-]+)'/)[1]
  const endpoint = 'https://lianming.app.workbuddy.host/.cloud/database/rest/collabs'
  const fields = 'id,url,title,brand,ip_name,source,region,pub_date,start_date,end_date,date_source,phase,collab_type,image_url,category,product,also_urls,also_sources'
  const rows = []
  while (true) {
    const after = rows.at(-1)?.id || 0
    const res = await fetch(`${endpoint}?select=${fields}&id=gt.${after}&order=id.asc&limit=200`, {
      headers: { 'x-wb-webapp-access-key': key }, redirect: 'error', signal: AbortSignal.timeout(15000),
    })
    if (!res.ok) throw new Error('云库读取失败 HTTP ' + res.status)
    const page = await res.json()
    if (!page.length) return rows
    rows.push(...page)
  }
}

const norm = s => String(s || '').normalize('NFKC').toLowerCase().replace(/[\s\p{P}]/gu, '')
export const pairKey = x => x.brand && x.ip_name &&
  [x.brand, x.ip_name].map(s => norm(canonicalIp(canonicalBrand(s)))).sort().join(' × ')
export const mediaName = source => (source || '来源未知').split('·')[0].replace(/^新创华授权$/, '新创华')

// 分波和多篇报道只影响复核频率，不能据此合并活动或认定独立信源。
function trackingClues(x, pair, facts = [], timeline) {
  const clues = []
  if (x.dateConflict) clues.push('日期冲突')
  const text = [x.title, x.snippet, ...facts.map(f => f?.text), ...timeline.map(e => e.label)].join(' ')
  if (/第[一二三四五六七八九十\d]+[波弹批期]|[首分多]波|分[两二三四五\d]波|分批/.test(text)) clues.push('分波线索')
  if ([x.also_urls, x.also_sources].some(v => Array.isArray(v) ? v.length : /^\s*(?:\[\s*"|https?:\/\/)/.test(v)) ||
      pair?.some(y => y.source && x.source && mediaName(y.source) !== mediaName(x.source))) clues.push('同组合多篇报道')
  return clues
}

// 正文可能只抽取了首波开始日。其余明确日期仅用来找遗漏，不直接作为日历证据。
function missingDates(x, events, facts) {
  const dates = new Set()
  for (const fact of facts || []) {
    if (!fact?.fields?.includes('活动时间') || typeof fact.text !== 'string') continue
    const text = fact.text.replace(/\s/g,'')
    if (!/第.{1,3}[波弹批期]|开售|发售|开启|上新|上线|截止|预约/.test(text)) continue
    if (events.length && !/第.{1,3}[波弹批期]|截止|预约|分[两二三四五\d]波/.test(text)) continue
    const ref = x.date || x.pub_date
    for (const [,y,m,d] of text.matchAll(/(?<!\d)(?:(\d{4})年)?(\d{1,2})月(\d{1,2})日/g)) {
      const date = (y || ref?.slice(0,4)) + '-' + m.padStart(2,'0') + '-' + d.padStart(2,'0')
      if (!y && !(Math.abs(Date.parse(date)-Date.parse(ref)) <= 90*day)) continue
      if (!events.some(e=>e.date===date)) dates.add(date)
    }
  }
  return [...dates]
}

export function dateReview(x, events, timeline, today, pair, facts, signals = trackingClues(x, pair, facts, timeline)) {
  const pending = timeline.filter(e => e.kind === 'pending')
  const inferred = /发文日推断|官宣日下界/.test(x.date_source)
  const candidates = events.length ? [] : [inferred ? null : x.start_date, x.end_date]
  const missing = missingDates(x,events,facts)
  const dates = [...new Set([...candidates, ...pending.map(e => e.date), ...missing])].filter(d =>
    !x.relatedEvent?.dates.includes(d) &&
    /^\d{4}-\d\d-\d\d$/.test(d) && Number.isFinite(Date.parse(d)) && new Date(d).toISOString().startsWith(d)).sort()
  if (!dates.length) return
  const urgent = dates.some(d => Math.abs(Date.parse(d) - Date.parse(today)) <= 7 * day)
  const clues = [...pending.map(e => e.date + ' ' + e.label + '待核'), ...signals]
  if (missing.some(d=>dates.includes(d))) clues.push('正文日期未进日历')
  if (!urgent && !clues.length) return
  if (candidates.some(d => dates.includes(d))) clues.unshift(x.date_source || '日期来源缺失')
  return { dates, urgent, clues }
}

function classify(item, today, record, pair, hot) {
  const { local, cloud, url } = item
  const rows = [local, cloud].filter(Boolean)
  const result = item.reasons = []
  item.manualReasons = []
  if (!selector(url)) item.manualReasons.push('来源需人工复核')
  if (item.error) item.manualReasons.push('抓取失败')
  const changed = needsRecheck(item)
  if (changed) item.manualReasons.push('正文变化待核')
  const { events, timeline, ended } = statusFor(record, today)
  const soon = date => date >= today && Date.parse(date) - Date.parse(today) <= 7 * day
  const differs = key => local?.[key] && cloud?.[key] && local[key] !== cloud[key]
  if (record.dateConflict || differs('start_date') || differs('end_date') ||
    rows.some(x => x.end_date && x.start_date > x.end_date) ||
    (cloud?.start_date && !cloud.end_date && !local?.start_date && cloud.start_date === local?.end_date) ||
    (cloud?.end_date && !cloud.start_date && !local?.end_date && cloud.end_date === local?.start_date)) result.push('日期冲突')
  if (differs('region')) result.push('地区冲突')
  if (rows.some(x => soon(x.end_date)) || events.some(e => e.kind === 'end' && soon(e.date))) result.push('临近截止')
  if (rows.some(x => x.start_date >= today) || events.some(e => e.kind !== 'end' && e.date >= today)) result.push('未来节点')
  if (rows.some(x => /多候选/.test(x.date_source))) result.push('多候选')
  if (rows.some(x => x.phase === 'upcoming' && x.start_date && x.start_date < today)) result.push('预告过期')
  if (rows.some(x => (x.start_date || x.end_date) && !x.date_source)) result.push('日期来源缺失')

  // 仅可信 final 过期才停止，原始 end_date、领奖或预订截止均不能代表整场结束。
  delete item.searchHint
  if (ended) {
    item.reviewDays = null
    item.reviewReason = '已确认整场结束'
    return
  }
  const facts = Array.isArray(record.guide) && !changed ? record.guide : []
  const clues = trackingClues(record, pair, facts, timeline)
  if (!events.length && result.includes('日期冲突') && !clues.includes('日期冲突')) clues.push('日期冲突')
  const review = dateReview(record, events, timeline, today, pair, facts, clues)
  const daily = []
  if (hot) daily.push('热点')
  if (item.dateReports?.some(r=>r.dateWithdrawn || r.changedAt || r.error)) daily.push('关联原文待核')
  if (review?.urgent) daily.push('近期节点待核')
  if (events.some(e => soon(e.date))) daily.push('临近已核节点')
  if (changed) daily.push('正文变化待核')
  const preview = record.phase === 'upcoming' && !record.start_date && !record.end_date && !timeline.length
  item.reviewDays = daily.length ? 1 : clues.length || review ? 2 : preview ? 3 : 7
  item.reviewReason = [...daily, ...clues].join('、') || (review ? '待核节点' : preview ? '无日期预告' : '常规轮查')
  if (item.manualReasons.length) {
    const subject = [record.brand, record.ip_name, record.product].filter(Boolean).join(' ') || record.title || '品牌 IP'
    item.searchHint = '补搜「' + subject + ' 官宣 预约 上新 截止」，核对双方公告、授权方和独立报道的地区、商品及波次，保留原链接与日期原句'
  }
}

export function buildQueue(previous, cloud, local, today, {bodies}={}) {
  const byUrl = new Map(previous.map(x => [x.url, { ...x }]))
  for (const [key, rows] of Object.entries({ cloud, local })) {
    for (const x of rows) {
      const item = byUrl.get(x.url) || { url: x.url }
      item[key] = mergeFields(item[key] || {}, x)
      // 更新当前记录时撤回已缺失的交叉证据，防止下一轮转入历史后恢复旧证据。
      if (key === 'local' && !x.dateReports?.length) delete item.local.dateReports
      if (key === 'local' && Array.isArray(x.dateContext)) item.local.dateContext=x.dateContext
      // 确认重读过正文/盘点小节才接受空结果；缺字段的轮转记录仍保留旧值。
      if (key==='local' && Array.isArray(x.guide) && (Array.isArray(x.dateContext) || /#d\d+$/.test(x.url) && x.snippet))
        item.local.guide=x.guide
      byUrl.set(x.url, item)
    }
  }
  const items = [...byUrl.values()]
  // 只在合并后计算自动证据，不写入 verification。变更时重新评估依赖同一文章来源的记录。
  const records = applyDateEvidence(mergeHistory(local, items),{bodies})
  const interest = buildInterest(records,today)
  const pairs = Map.groupBy(records, pairKey)
  for (const x of records) {
    const key = pairKey(x)
    classify(byUrl.get(x.url), today, x, key ? pairs.get(key) : undefined, interest.get(x.url).hot)
  }
  return items
}

export function selector(url) {
  if (!URL.canParse(url)) return
  const u = new URL(url)
  if (u.protocol === 'https:' && !u.port && !u.username && !u.password) return selectors.get(u.hostname)
}

export function nextBatch(items, now) {
  // 按北京时间日历日轮转，避免每天同一时间启动时因上次抓取有几秒延迟而隔天才到期。
  const today = Date.parse(chinaDate(now))
  const due = items.filter(x => {
    if (x.reviewDays === null || !selector(x.url)) return false
    const last = Date.parse(x.attemptedAt)
    return !Number.isFinite(last) || today - Date.parse(chinaDate(last)) >= (x.reviewDays || 7) * day
  })
  const priority = x => x.reviewDays === 1 ? 4 : x.reviewDays <= 3 ? 3 :
    x.reasons.some(r => r === '临近截止' || r === '未来节点') ? 2 :
    x.reasons.some(r => r.endsWith('冲突') || r === '多候选' || r === '预告过期') ? 1 : 0
  // 8 个优先位中留 1 个按等待时间轮转，避免每日任务占满后其他预告一直得不到复核。
  // 另留 4 个历史位。任一组不足时由另一组补齐。
  const oldest = (a, b) => (a.attemptedAt || '').localeCompare(b.attemptedAt || '')
  const focus = due.filter(priority).sort((a, b) => priority(b) - priority(a) || oldest(a, b))
  const history = due.filter(x => !priority(x)).sort(oldest)
  const waiting = focus.slice(7).sort(oldest)
  return [...focus.slice(0, 7), ...waiting.slice(0, 1), ...history.slice(0, 4),
    ...waiting.slice(1), ...history.slice(4)].slice(0, 12)
}

export function recordEvidence(item, html, fetchedAt) {
  const $ = load(html)
  const body = $(selector(item.url)).first()
  body.find('script,style,noscript').remove()
  body.find('br,p,li').after('。')
  const text = body.text().replace(/\s+/g, ' ').trim()
  if (!text) throw new Error('未找到文章正文')
  const bodyHash = createHash('sha256').update(text).digest('hex')
  const excerpts = text.split(/[。！？；]+/).map(s => s.trim())
    .filter(s => /\d+\s*月\s*\d+|开售|发售|预约|预订|售罄|下架|补货|结束|截止|第.波|第.弹/.test(s))
    .slice(0, 10).map(s => s.slice(0, 240))
  // 旧版快照只有摘录，首次升级时仍能发现已保存段落的变化。
  const changed = item.bodyHash ? item.bodyHash !== bodyHash :
    item.excerpts && JSON.stringify(item.excerpts) !== JSON.stringify(excerpts)
  if (changed) {
    item.previousEvidence = { fetchedAt: item.fetchedAt, bodyHash: item.bodyHash, excerpts: item.excerpts }
    item.changedAt = fetchedAt
  }
  const record = item.local || item.cloud ? {...item.cloud,...item.local,url:item.url} : item
  // 关联报道的购买信息和日期取自同一次读取。空数组也要能覆盖旧版本。
  if (record === item) item.guide = extractGuide(record,text)
  Object.assign(item, { bodyHash, excerpts, fetchedAt, dateContext:pickDateContext(record,text),
    dateWithdrawn:dateWithdrawn(record,text), updates:updateClues(record,text) })
  delete item.error
}

async function readPage(url) {
  const res = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(8000) })
  if (!res.ok) throw new Error('HTTP ' + res.status)
  const bytes = []
  let size = 0
  for await (const part of res.body) {
    size += part.length
    if (size > 3 * 1024 * 1024) throw new Error('页面超过 3MB')
    bytes.push(part)
  }
  const buf = Buffer.concat(bytes)
  const encoding = /gb2312|gbk|gb18030/i.test(res.headers.get('content-type') + buf.toString('latin1', 0, 2048)) ? 'gb18030' : 'utf-8'
  return new TextDecoder(encoding).decode(buf)
}

async function inspect(item) {
  item.attemptedAt = new Date().toISOString()
  try {
    recordEvidence(item, await readPage(item.url), new Date().toISOString())
  } catch (e) {
    item.error = e.message
  }
}

async function main() {
  const offline = process.argv.includes('--offline')
  const previous = JSON.parse(await readFile(queue, 'utf8').catch(e => {
    if (e.code === 'ENOENT') return '{"items":[]}'
    throw e
  }))
  const local = JSON.parse(await readFile(new URL('../data/lianming.json', import.meta.url), 'utf8')).items
  const readLocal = async name=>JSON.parse(await readFile(new URL('../data/'+name+'.json',import.meta.url),'utf8')
    .catch(e=>{if(e.code==='ENOENT')return '{}';throw e}))
  const bodies = await readLocal('guide-cache')
  const snapshotOnly = offline || process.argv.includes('--local-only')
  const cloud = snapshotOnly ? [] : await cloudRows()
  const now = Date.now()
  const cloudReadAt = snapshotOnly ? previous.cloudReadAt : new Date(now).toISOString()
  let items = buildQueue(previous.items, cloud, local, chinaDate(now),{bodies})
  const batch = offline ? [] : nextBatch(items, now)
  for (const item of batch) {
    await inspect(item)
    await sleep(400)
  }
  let tracking=previous.tracking
  if (!offline) {
    items=buildQueue(items, [], local, chinaDate(now),{bodies})
    tracking=await followUp({rows:items,items:mergeHistory(local,items),previous:tracking,now,today:chinaDate(now),
      coverage:await readLocal('coverage'),leads:await readLocal('review-queue'),read:readPage,selector,recordEvidence})
    items=buildQueue(items, [], local, chinaDate(Date.now()),{bodies})
    console.log('补搜',tracking.searches.length,'次，关联原文复核',tracking.checked,'次，失败或空页',tracking.errors.length,'次')
  }
  const tmp = new URL(queue.href + '.tmp')
  await writeFile(tmp, JSON.stringify({ updatedAt: new Date().toISOString(), cloudReadAt, items, tracking }, null, 2))
  await rename(tmp, queue)
  console.log(`云端快照 ${items.filter(x => x.cloud).length}，本地 ${local.length}，保留 ${items.length}，本轮抓取 ${batch.length}，失败 ${batch.filter(x => x.error).length}`)
}

if (fileURLToPath(import.meta.url) === process.argv[1]) await main()
