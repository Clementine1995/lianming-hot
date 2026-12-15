// 只读现有快照。所有风险都交人工确认，不回写来源、活动或待审数据。
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { canonicalBrand, canonicalIp, roleOf } from './dicts.js'
import { buildQueue } from './review-status.js'
import { mergeHistory, statusFor } from '../guide/status.js'

const norm = s => s.normalize('NFKC').toLowerCase().replace(/[\s\p{P}]/gu, '')
const web = url => /^https?:\/\/[^/\s]+\//i.test(url)
const inc = (counts, key) => { counts[key] = (counts[key] || 0) + 1 }
const link = x => ({ title: x.title, url: x.url, date: x.date || x.pub_date })

function inspect(items, queue, today, history) {
  const counts = { 记录: items.length, 重复链接: items.length - new Set(items.map(x => x.url)).size,
    疑似重复组: 0, 可能不同款或波次组: 0, 方向疑似反转: 0, 有攻略: 0, 缺图: 0, 多图: 0, 图片异常: 0,
    缺结束日: 0, 日期冲突: 0, 预告过期: 0, 有可信节点: 0, 可信节点数: 0, 待人工复核: 0 }
  const fields = {}, sources = {}, pairs = new Map(), owners = new Map(), manual = [], groups = []
  for (const x of items) {
    const row = queue.get(x.url)
    const risks = new Set(history ? [...row.reasons.filter(r => /冲突|过期|缺失|多候选/.test(r)), ...(row.manualReasons || [])] : [])
    if (/多候选/.test(x.date_source)) risks.add('多候选')
    if ((x.start_date || x.end_date) && !x.date_source) risks.add('日期来源缺失')
    if (x.start_date && x.end_date && x.start_date > x.end_date) risks.add('日期冲突')
    if (x.phase === 'upcoming' && x.start_date && x.start_date < today) risks.add('预告过期')
    if (!x.end_date) counts.缺结束日++
    const { events, timeline } = statusFor({ ...x, verification: row.verification || x.verification, changedAt: row.changedAt }, today)
    if (events.length) counts.有可信节点++
    counts.可信节点数 += events.length
    if (timeline.length > events.length) risks.add('待核节点')
    inc(sources, x.source || '来源未知')
    if (x.brand && x.ip_name) {
      if (roleOf(x.brand) === 'ip' && roleOf(x.ip_name) === 'brand') risks.add('方向疑似反转')
      const key = [x.brand, x.ip_name].map(s => norm(canonicalIp(canonicalBrand(s)))).sort().join(' × ')
      if (!pairs.has(key)) pairs.set(key, [])
      pairs.get(key).push(link(x))
    }
    if (x.guide?.length) {
      counts.有攻略++
      for (const f of new Set(x.guide.flatMap(g => g.fields || []))) inc(fields, f)
      if (x.guide.some(g => !g.text || !web(g.url) || !g.fields?.length)) risks.add('攻略证据不全')
    }
    const images = x.images || (x.image_url ? [x.image_url] : [])
    if (!images.length) risks.add('缺图')
    if (images.length > 1) counts.多图++
    if (images.length > 6 || images.some(u => !web(u)) || new Set(images).size < images.length ||
        (images[0] || '') !== (x.image_url || '')) risks.add('图片异常')
    for (const url of images) {
      if (!owners.has(url)) owners.set(url, new Set())
      owners.get(url).add(x.image_source || x.url)
    }
    for (const r of risks) inc(counts, r)
    if (risks.size) manual.push({ ...link(x), reasons: [...risks] })
  }
  for (const [pair, rows] of pairs) {
    if (rows.length < 2) continue
    // 同一组合出现多次很常见。仅同题且相邻的报道列为疑似重复。
    const repeated = rows.some((a, i) => rows.slice(i + 1).some(b => norm(a.title) === norm(b.title)
      && Math.abs(Date.parse(a.date) - Date.parse(b.date)) <= 14 * 86400000))
    const reason = repeated ? '疑似重复组' : '可能不同款或波次组'
    counts[reason]++
    groups.push({ pair, reason, rows })
  }
  const sharedImages = [...owners].filter(([, urls]) => urls.size > 1).map(([image, urls]) => ({ image, urls: [...urls] }))
  counts.跨原文共用图片数 = sharedImages.length
  counts.待人工复核 = manual.length
  manual.sort((a, b) => b.reasons.length - a.reasons.length)
  return { summary: { counts, fields, sources }, manual, groups, sharedImages }
}

export function buildAudit({ items, collectedAt }, coverage = {}, review = {}, previous = {}, today = new Date(Date.now() + 28800000).toISOString().slice(0, 10)) {
  const rows = buildQueue(review.items || [], [], items, today)
  const queue = new Map(rows.map(x => [x.url, x]))
  const current = inspect(items, queue, today, false)
  const merged = inspect(mergeHistory(items, rows), queue, today, true)
  const baseline = previous.collectedAt === collectedAt ? previous.baseline :
    previous.collectedAt && { collectedAt: previous.collectedAt, current: previous.current.summary, merged: previous.merged.summary }
  return { collectedAt, today, cloudReadAt: review.cloudReadAt, baseline: baseline || null, current, merged,
    collectionSources: coverage.collectedAt === collectedAt ? coverage.sources : null }
}

export function markdown(report) {
  const { collectedAt, today, baseline, current, merged, cloudReadAt, collectionSources } = report
  const lines = ['# 联名数据质量报告', '', `采集 ${collectedAt} · 复核日 ${today} · 云端快照 ${cloudReadAt || '未提供'}`,
    '', baseline ? `与上次采集 ${baseline.collectedAt} 比较，变化按数量计算。` : '暂无上次采集基准。',
    '', '历史按 URL 合并，旧快照可能缺攻略或图片。日期冲突在合并列另计跨来源差异。图片仅检查链接和字段，风险只供复核。']
  const clean = s => String(s).replace(/[|\r\n]/g, ' ')
  const ref = x => web(x.url) ? `[${clean(x.title).replace(/[\[\]]/g, '')}](<${x.url.replace(/[<>]/g, '')}>)` : clean(x.title)
  for (const [key, title] of [['counts','质量指标'], ['fields','攻略字段覆盖条数'], ['sources','按主来源统计的保留条数']]) {
    lines.push('', '## ' + title, '', '| 项目 | 本轮 | 变化 | 含历史 | 变化 |', '|---|---:|---:|---:|---:|')
    const names = new Set([current.summary, merged.summary, baseline?.current, baseline?.merged].flatMap(s => Object.keys(s?.[key] || {})))
    for (const name of names) {
      const cell = (data, old) => {
        const n = data.summary[key][name] || 0
        const delta = n - (old?.[key][name] || 0)
        return `${n} | ${old ? (delta > 0 ? '+' : '') + delta : '—'}`
      }
      lines.push(`| ${clean(name)} | ${cell(current, baseline?.current)} | ${cell(merged, baseline?.merged)} |`)
    }
  }
  lines.push('', '## 本轮信源采集', '')
  if (!collectionSources) lines.push('没有同批覆盖度报告。')
  else for (const s of collectionSources) lines.push(`- ${clean(s.name)}　抓取 ${s.raw}，保留 ${s.kept}${s.error ? '，采集失败' : ''}`)
  lines.push('', '## 同组合报道，保留所有波次和款式', '')
  for (const g of merged.groups) lines.push(`- ${g.reason} · ${clean(g.pair)}　${g.rows.map(ref).join('、')}`)
  lines.push('', '## 待人工复核（含历史，前 30 条）', '', '完整清单及跨原文共图见 [audit.json](audit.json)。', '')
  for (const x of merged.manual.slice(0, 30)) lines.push(`- ${x.reasons.join('、')}　${ref(x)}`)
  return lines.join('\n') + '\n'
}

export function writeAudit() {
  const file = name => new URL('../data/' + name, import.meta.url)
  const read = name => existsSync(file(name)) ? JSON.parse(readFileSync(file(name), 'utf8')) : undefined
  const report = buildAudit(read('lianming.json'), read('coverage.json'), read('status-review.json'), read('audit.json'))
  writeFileSync(file('audit.md'), markdown(report))
  writeFileSync(file('audit.json'), JSON.stringify(report, null, 2))
  console.log(`质量报告 data/audit.md，本轮 ${report.current.summary.counts.记录} 条，含历史 ${report.merged.summary.counts.记录} 条`)
}

if (fileURLToPath(import.meta.url) === process.argv[1]) writeAudit()
