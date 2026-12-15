// 每轮保留云库及本地快照。正文摘录只供人工核查，不改写任何日期或 last_verified_at。
import { readFile, writeFile, rename } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'
import { load } from 'cheerio'
import { mergeFields, needsRecheck, statusFor } from '../guide/status.js'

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
  const fields = 'id,url,title,brand,ip_name,source,region,pub_date,start_date,end_date,date_source,phase,collab_type,image_url,category,product'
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

function classify(item, today) {
  const { local, cloud, url, verification, changedAt } = item
  const rows = [local, cloud].filter(Boolean)
  const result = item.reasons = []
  item.manualReasons = []
  if (!selector(url)) item.manualReasons.push('来源需人工复核')
  if (item.error) item.manualReasons.push('抓取失败')
  if (needsRecheck(item)) item.manualReasons.push('正文变化待核')
  const { events } = statusFor({ ...cloud, ...local, url, verification, changedAt }, today)
  const soon = date => date >= today && Date.parse(date) - Date.parse(today) <= 7 * day
  const differs = key => local?.[key] && cloud?.[key] && local[key] !== cloud[key]
  if (differs('start_date') || differs('end_date') ||
    rows.some(x => x.end_date && x.start_date > x.end_date) ||
    (cloud?.start_date && !cloud.end_date && !local?.start_date && cloud.start_date === local?.end_date) ||
    (cloud?.end_date && !cloud.start_date && !local?.end_date && cloud.end_date === local?.start_date)) result.push('日期冲突')
  if (differs('region')) result.push('地区冲突')
  if (rows.some(x => soon(x.end_date)) || events.some(e => e.kind === 'end' && soon(e.date))) result.push('临近截止')
  if (rows.some(x => x.start_date >= today) || events.some(e => e.kind !== 'end' && e.date >= today)) result.push('未来节点')
  if (rows.some(x => /多候选/.test(x.date_source))) result.push('多候选')
  if (rows.some(x => x.phase === 'upcoming' && x.start_date && x.start_date < today)) result.push('预告过期')
  if (rows.some(x => (x.start_date || x.end_date) && !x.date_source)) result.push('日期来源缺失')
}

export function buildQueue(previous, cloud, local, today) {
  const byUrl = new Map(previous.map(x => [x.url, { ...x }]))
  for (const [key, rows] of Object.entries({ cloud, local })) {
    for (const x of rows) {
      const item = byUrl.get(x.url) || { url: x.url }
      item[key] = mergeFields(item[key] || {}, x)
      byUrl.set(x.url, item)
    }
  }
  const items = [...byUrl.values()]
  for (const x of items) classify(x, today)
  return items
}

function selector(url) {
  if (!URL.canParse(url)) return
  const u = new URL(url)
  if (u.protocol === 'https:' && !u.port && !u.username && !u.password) return selectors.get(u.hostname)
}

export function nextBatch(items, now) {
  const due = items.filter(x => selector(x.url) && (!x.attemptedAt || now - Date.parse(x.attemptedAt) >= 7 * day))
  const priority = x => x.reasons.some(r => r === '临近截止' || r === '未来节点') ? 2 :
    x.reasons.some(r => r.endsWith('冲突') || r === '多候选' || r === '预告过期') ? 1 : 0
  // 每批留四个位置给历史记录，先抓从未尝试过的，避免同一批问题记录反复占满队列。
  const oldest = (a, b) => (a.attemptedAt || '').localeCompare(b.attemptedAt || '')
  const focus = due.filter(priority).sort((a, b) => priority(b) - priority(a) || oldest(a, b)).slice(0, 8)
  return [...focus, ...due.filter(x => !focus.includes(x)).sort(oldest)].slice(0, 12)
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
  Object.assign(item, { bodyHash, excerpts, fetchedAt })
  delete item.error
}

async function inspect(item) {
  item.attemptedAt = new Date().toISOString()
  try {
    const res = await fetch(item.url, { redirect: 'error', signal: AbortSignal.timeout(8000) })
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
    recordEvidence(item, new TextDecoder(encoding).decode(buf), new Date().toISOString())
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
  const cloud = offline ? [] : await cloudRows()
  const now = Date.now()
  const cloudReadAt = offline ? previous.cloudReadAt : new Date(now).toISOString()
  const items = buildQueue(previous.items, cloud, local, chinaDate(now))
  const batch = offline ? [] : nextBatch(items, now)
  for (const item of batch) {
    await inspect(item)
    classify(item, chinaDate(Date.now()))
    await sleep(400)
  }
  const tmp = new URL(queue.href + '.tmp')
  await writeFile(tmp, JSON.stringify({ updatedAt: new Date().toISOString(), cloudReadAt, items }, null, 2))
  await rename(tmp, queue)
  console.log(`云端快照 ${items.filter(x => x.cloud).length}，本地 ${local.length}，保留 ${items.length}，本轮抓取 ${batch.length}，失败 ${batch.filter(x => x.error).length}`)
}

if (fileURLToPath(import.meta.url) === process.argv[1]) await main()
