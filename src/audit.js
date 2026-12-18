// 只读现有快照。所有风险都交人工确认，不回写来源、活动或待审数据。
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { roleOf } from './dicts.js'
import { buildQueue, dateReview, mediaName, pairKey } from './review-status.js'
import { planSearch } from './follow-up.js'
import { mergeHistory, needsRecheck, statusFor } from '../guide/status.js'
import { applyDateEvidence } from '../guide/date-evidence.js'
import { info, placeholderIp, validGuideFact } from '../guide/info.js'

const norm = s => String(s || '').normalize('NFKC').toLowerCase().replace(/[\s\p{P}]/gu, '')
const web = url => typeof url === 'string' && /^https?:\/\/[^/\s]+/i.test(url) && URL.canParse(url)
const inc = (counts, key) => { counts[key] = (counts[key] || 0) + 1 }
const link = x => ({ title: x.title, url: x.url, date: x.date || x.pub_date })
const ratio = (n, total) => total ? (100 * n / total).toFixed(1) + '%' : '—'
const saleType = e => e.kind !== 'start' ? '' : /预约|预订|预购|预售/.test(e.label) ? '预约' :
  /发售|开售|开卖|开放购买|上新|上市|套餐上线|周边上线/.test(e.label) ? '开售' : ''

function inspect(items, queue, today, history, bodies) {
  const counts = { 记录: items.length, 重复链接: items.length - new Set(items.map(x => x.url)).size,
    疑似重复组: 0, 可能不同款或波次组: 0, 方向疑似反转: 0, 有攻略: 0, 缺图: 0, 多图: 0, 图片异常: 0,
    缺结束日: 0, 日期冲突: 0, 预告过期: 0, 有可信节点: 0, 可信节点数: 0, 待人工复核: 0,
    原文链接异常: 0, 攻略证据不全: 0, 有购买路径: 0, 茶饮咖啡: 0, 茶饮咖啡有图: 0,
    近期节点待核: 0, 普通节点待核: 0, 近期缺购买攻略: 0 }
  const calendar = new Map()
  const media = {}
  const duplicates = new Set(), seen = new Set(), pairs = Map.groupBy(items, pairKey)
  for (const x of items) {
    if (seen.has(x.url)) duplicates.add(x.url)
    seen.add(x.url)
  }
  const fields = {}, sources = {}, owners = new Map(), manual = [], groups = []
  for (const x of items) {
    const row = queue.get(x.url)
    const risks = new Set(history ? [...row.reasons.filter(r => /冲突|过期|缺失|多候选/.test(r)), ...(row.manualReasons || [])] : [])
    if (/多候选/.test(x.date_source)) risks.add('多候选')
    if ((x.start_date || x.end_date) && !x.date_source) risks.add('日期来源缺失')
    if (x.dateConflict || x.start_date && x.end_date && x.start_date > x.end_date) risks.add('日期冲突')
    if (x.phase === 'upcoming' && x.start_date && x.start_date < today) risks.add('预告过期')
    if (!x.end_date) counts.缺结束日++
    if (!web(x.url)) risks.add('原文链接异常')
    if (duplicates.has(x.url)) risks.add('链接重复待核')
    if (!x.ip_name || placeholderIp(x.ip_name) || (x.brand && norm(x.brand) === norm(x.ip_name)) ||
        [x.brand, x.ip_name].some(s => s && /《》|…|\.{3}|^[\s\p{P}]+$/u.test(s))) risks.add('实体待核')
    const record = { ...x, verification: row.verification || x.verification, changedAt: row.changedAt || x.changedAt }
    const { events, timeline } = statusFor(record, today)
    if (events.length) counts.有可信节点++
    counts.可信节点数 += events.length
    if (timeline.length > events.length) risks.add('待核节点')
    inc(sources, x.source || '来源未知')
    inc(media, mediaName(x.source))
    if (x.brand && x.ip_name) {
      if (roleOf(x.brand) === 'ip' && roleOf(x.ip_name) === 'brand') risks.add('方向疑似反转')
      if (x.source?.startsWith('新创华授权') && x.title?.includes(x.brand + x.ip_name) &&
          roleOf(x.brand) !== 'brand') risks.add('授权标题前缀待核')
    }
    if (x.guide != null && (!Array.isArray(x.guide) || x.guide.some(g => !validGuideFact(x, g)))) risks.add('攻略证据不全')
    if (bodies && x.guide?.length && !risks.has('攻略证据不全')) {
      const raw = /#d\d+$/.test(x.url) ? x.snippet : bodies[x.url]?.text
      if (!raw) risks.add('攻略原文缺失')
      else {
        const quotes = new Set(raw.split(/[。；;\n]/).map(s => s.replace(/\s+/g, ' ').trim()))
        if (x.guide.some(f => !quotes.has(f.text))) risks.add('攻略原句不符')
      }
    }
    const pending = needsRecheck(record)
    if (pending) risks.add('正文变化待核')
    const { facts, categories } = info(pending || risks.has('攻略原句不符') ? { ...x, guide: [] } : x)
    const key = pairKey(x)
    const review = dateReview(x, events, timeline, today, key ? pairs.get(key) : undefined, facts)
    if (review) risks.add(review.urgent ? '近期节点待核' : '普通节点待核')
    const tags = new Set(facts.flatMap(g => g.fields))
    if (facts.length) counts.有攻略++
    for (const f of tags) inc(fields, f)
    const product = tags.has('商品') || tags.has('赠品')
    const path = tags.has('获取方式') || tags.has('渠道') || tags.has('门店')
    if (product && path) counts.有购买路径++
    const missing = []
    for (const e of events) {
      const sale = saleType(e)
      if (sale && e.date >= today && Date.parse(e.date) - Date.parse(today) <= 7 * 86400000 && (!product || !path)) {
        risks.add('近期缺购买攻略')
        missing.push(e.date + ' ' + e.label + ' 缺' + (product ? '获取方式' : path ? '商品' : '商品和获取方式'))
      }
      if (!key || !['cn','overseas'].includes(x.region)) continue
      const slot = [key, x.region === 'cn' ? '国内' : '海外', e.date,
        sale || (e.kind === 'end' ? '截止或结束 ' : '') + e.label].join(' · ')
      if (!calendar.has(slot)) calendar.set(slot, [])
      calendar.get(slot).push({ ...link(x), label: e.label, scope: e.scope })
    }
    if (x.images != null && !Array.isArray(x.images)) risks.add('图片异常')
    const images = Array.isArray(x.images) ? x.images : x.image_url ? [x.image_url] : []
    if (categories.includes('茶饮咖啡')) {
      counts.茶饮咖啡++
      if (web(x.image_url)) counts.茶饮咖啡有图++
    }
    if (!images.length) risks.add('缺图')
    if (images.length > 1) counts.多图++
    if (images.length > 6 || images.some(u => !web(u)) || new Set(images).size < images.length ||
        (images[0] || '') !== (x.image_url || '')) risks.add('图片异常')
    for (const url of images) {
      if (!owners.has(url)) owners.set(url, new Set())
      owners.get(url).add(x.image_source || x.url)
    }
    for (const r of risks) inc(counts, r)
    if (risks.size) manual.push({ ...link(x), reasons: [...risks], ...(review && { dateReview: review }),
      ...(missing.length && { missingGuide: missing }) })
  }
  for (const [pair, records] of pairs) {
    if (!pair || records.length < 2) continue
    const rows = records.map(link)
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
  manual.sort((a, b) => Number(!!b.dateReview?.urgent) - Number(!!a.dateReview?.urgent) || b.reasons.length - a.reasons.length)
  // 不同报道可能是不同商品、渠道或波次，仅提示人工查看同日同类节点。
  const overlaps = [...calendar].filter(([, rows]) => new Set(rows.map(r => r.url)).size > 1)
  counts.日历疑似重复组 = overlaps.length
  return { summary: { counts, fields, sources, media }, manual, groups, sharedImages, overlaps }
}

// 只阻断本批次可确定的数据错误。历史冲突、覆盖度和来源波动保留给人工判断。
function quality({ counts: c, media }, batch) {
  const errors = [], warnings = []
  if (!c.记录) errors.push('本轮无记录')
  for (const key of ['重复链接','原文链接异常','图片异常','攻略证据不全','攻略原句不符']) {
    if (c[key]) errors.push(key + ' ' + c[key] + ' 条')
  }
  if (!batch?.sources) warnings.push('缺少同批覆盖度报告')
  else {
    if (batch.sources.reduce((sum, s) => sum + s.kept, 0) !== c.记录) errors.push('信源保留总数与记录数不符')
    for (const s of batch.sources) {
      if (s.error || !s.raw) warnings.push(s.name + (s.error ? '采集失败' : '无结果'))
      for (const e of s.entries || []) {
        if (e.error || (!e.raw && s.type === 'socialbeta-scenes')) warnings.push(s.name + '·' + e.name + (e.error ? '采集失败' : '无结果'))
      }
    }
    if (batch.guide?.failed || batch.guide?.empty) warnings.push('攻略正文失败 ' + (batch.guide.failed || 0) + '，空正文 ' + (batch.guide.empty || 0))
    if (!batch.recall?.groundTruth) warnings.push('无有效盘点样本')
    else if (batch.recall.hitWithoutDigest < batch.recall.groundTruth) warnings.push('非盘点来源仅命中 ' + batch.recall.hitWithoutDigest + '/' + batch.recall.groundTruth + ' 个盘点小节')
  }
  const [top, n] = Object.entries(media).sort((a,b) => b[1]-a[1])[0] || []
  if (n > c.记录 / 2) warnings.push(top + '占主来源 ' + n + '/' + c.记录 + '（' + ratio(n, c.记录) + '）')
  if (c.攻略原文缺失) warnings.push('攻略原文缺失 ' + c.攻略原文缺失 + ' 条，无法核对原句')
  if (c.缺结束日) warnings.push('缺结束日 ' + ratio(c.缺结束日, c.记录) + '，不推断库存或结束日期')
  if (c.近期节点待核) warnings.push('前后 7 天有 ' + c.近期节点待核 + ' 条候选活动日期需优先核实')
  if (c.近期缺购买攻略) warnings.push('近期缺购买攻略 ' + c.近期缺购买攻略 + ' 条')
  if (c.日历疑似重复组) warnings.push('日历疑似重复 ' + c.日历疑似重复组 + ' 组，仅提示核对')
  if (c.待人工复核 || c.疑似重复组) warnings.push('待人工复核 ' + c.待人工复核 + ' 条，另有疑似重复 ' + c.疑似重复组 + ' 组')
  return { status: errors.length ? '阻塞' : warnings.length ? '提醒' : '通过', errors, warnings }
}

function reviewStats(queue) {
  const reasons = {}
  for (const x of queue.items) {
    const labels = (x.reasons || []).map(r => r.split('：')[0].replace(/「[^」]*」$/, '').trim())
    for (const reason of new Set(labels)) inc(reasons, reason)
  }
  return { size: queue.items.length, reasons }
}

export function buildAudit({ items, collectedAt }, coverage = {}, review = {}, previous = {}, today = new Date(Date.now() + 28800000).toISOString().slice(0, 10), { leads = {}, bodies } = {}) {
  const rows = buildQueue(review.items || [], [], items, today,{bodies})
  const queue = new Map(rows.map(x => [x.url, x]))
  const records=mergeHistory(items,rows)
  const byUrl=new Map(records.map(x=>[x.url,x]))
  const current = inspect(applyDateEvidence(items.map(x=>{
    const row = queue.get(x.url)
    const {dateReports,also_urls,dateContext,dateWithdrawn,dateContextAt}=byUrl.get(x.url)
    return {...x,dateReports,also_urls,dateContext,dateWithdrawn,dateContextAt,
      verification:row.verification || x.verification,changedAt:row.changedAt || x.changedAt}
  }),{bodies}), queue, today, false, bodies)
  const merged = inspect(applyDateEvidence(records,{bodies}), queue, today, true)
  const baseline = previous.collectedAt === collectedAt ? previous.baseline :
    previous.collectedAt && { collectedAt: previous.collectedAt, current: previous.current.summary, merged: previous.merged.summary }
  const batch = collectedAt && coverage.collectedAt === collectedAt ? coverage : null
  const {discovery,jobs}=planSearch({items:records,rows,today,coverage:batch||{},leads,previous:review.tracking})
  const tracking={at:review.tracking?.at,searches:review.tracking?.searches||[],errors:review.tracking?.errors||[],
    manual:review.tracking?.manual||[],
    checked:review.tracking?.checked||0,waiting:review.tracking?.waiting||0,jobs,
    daily:rows.filter(r=>r.reviewDays===1).length,
    hot:rows.filter(r=>r.reviewReason.includes('热点')).map(r=>link(byUrl.get(r.url))),
    updates:rows.flatMap(r=>[r,...(r.dateReports||[])].filter(s=>s.updates?.length||s.dateWithdrawn||s.changedAt)
      .map(s=>({owner:r.url,title:byUrl.get(r.url).title,url:s.url,at:s.fetchedAt,
        changed:!!s.changedAt,withdrawn:!!s.dateWithdrawn,clues:s.updates||[]})))}
  return { collectedAt, today, cloudReadAt: review.cloudReadAt, baseline: baseline || null, current, merged,
    discovery,tracking,
    quality: quality(current.summary, batch), collectionSources: batch?.sources || null,
    recall: batch?.recall || null, guide: batch?.guide || null,
    leads: collectedAt && leads.collectedAt === collectedAt ? reviewStats(leads) : null,
    weekly: batch?.supplements?.leads?.length == null ? null : {
      total: batch.supplements.leads.length, unmatched: batch.supplements.leads.filter(x => !x.possibleMatch).length
    } }
}

export function markdown(report) {
  const { collectedAt, today, baseline, current, merged, cloudReadAt, collectionSources } = report
  const lines = ['# 联名数据质量报告', '', `采集 ${collectedAt} · 复核日 ${today} · 云端快照 ${cloudReadAt || '未提供'}`,
    '', baseline ? `与上次采集 ${baseline.collectedAt} 比较，变化按数量计算。` : '暂无上次采集基准。',
    '', '历史按 URL 合并，旧快照可能缺攻略或图片。日期冲突在合并列另计跨来源差异。图片仅检查链接和字段，风险只供复核。']
  const clean = s => String(s).replace(/[|\r\n]/g, ' ')
  const ref = x => web(x.url) ? `[${clean(x.title).replace(/[\[\]]/g, '')}](<${x.url.replace(/[<>]/g, '')}>)` : clean(x.title)
  const { quality, recall, leads, weekly } = report
  const c = current.summary.counts
  lines.push('', '## 本轮检查 · ' + quality.status, '',
    ...quality.errors.map(s => '- 阻塞　' + clean(s)), ...quality.warnings.map(s => '- 提醒　' + clean(s)),
    '', '有效攻略 ' + ratio(c.有攻略, c.记录) + '，购买路径 ' + ratio(c.有购买路径, c.记录) +
    '，茶饮咖啡有图 ' + c.茶饮咖啡有图 + '/' + c.茶饮咖啡 + '（' + ratio(c.茶饮咖啡有图, c.茶饮咖啡) + '）。',
    '购买路径按商品或赠品同时有获取方式、渠道或门店计算。正文变化待核的旧攻略不计入覆盖。')
  if (recall?.groundTruth) {
    lines.push('', '盘点小节按双方匹配，同一组合跨期可重复，不能据此判断同款或同波次。',
      '- 全库命中 ' + recall.hitAll + '/' + recall.groundTruth + '，排除盘点 ' + recall.hitWithoutDigest + '/' + recall.groundTruth +
      '（' + ratio(recall.hitWithoutDigest, recall.groundTruth) + '），全库未命中 ' + (recall.groundTruth - recall.hitAll))
    for (const issue of recall.issues || []) lines.push('- ' + clean(issue.date || issue.url) + '　全库 ' + issue.hit + '/' + issue.total + '，排除盘点 ' + issue.hitWithoutDigest + '/' + issue.total)
  }
  if (weekly) lines.push('', '腾讯周刊线索 ' + weekly.total + ' 条，其中未匹配 ' + weekly.unmatched + ' 条，须独立核实。')
  const {discovery,tracking}=report
  lines.push('', '## 热门联动查漏与后续追踪','',
    '未收录组合 '+discovery.counts.candidates+' 个，其中库内未见的 IP '+discovery.counts.newIps+' 个。仅列线索，未入库。','',
    ...discovery.candidates.map(x=>'- '+ref(x)+'　'+clean(x.reasons.join('、'))),
    ...discovery.supplements.map(x=>'- 已核实，本地预览补入，原始快照未收录　'+ref(x)),
    '', '每日复核 '+tracking.daily+' 条，其中动态热点 '+tracking.hot.length+' 条。', ...tracking.hot.map(x=>'- '+ref(x)),
    '', '下批补搜建议　'+clean(tracking.jobs.map(x=>x.query).join('、')),
    tracking.at?'上次补搜 '+tracking.at+'，查询 '+tracking.searches.length+' 次，关联原文复核 '+tracking.checked+' 次，待轮查 '+tracking.waiting+' 篇。':'暂无联网补搜记录。',
    ...tracking.errors.map(e=>'- 待重查　'+clean((e.query||e.url)+'　'+e.error)),
    ...tracking.manual.map(x=>'- 同组合站外线索，需核实正文、地区和波次　'+ref(x)))
  if(tracking.updates.length) lines.push('', '### 原文更新及购买线索（需核实单品、门店和库存范围）','',
    ...tracking.updates.map(x=>'- '+ref(x)+'　'+(x.withdrawn?'可能撤回　':x.changed?'正文变更　':'')+
      clean(x.clues.map(c=>c.quote).join(' / '))))
  const missing = merged.manual.filter(x => x.missingGuide)
  if (missing.length) lines.push('', '## 今日至 7 天后开售或预约缺攻略（含历史）', '',
    ...missing.map(x => '- ' + clean(x.missingGuide.join('、')) + '　' + ref(x)))
  if (merged.overlaps?.length) lines.push('', '## 同日同类节点可能重复展示（含历史，仅核对，不合并）', '',
    ...merged.overlaps.map(([slot, rows]) => '- ' + clean(slot) + '　' +
      rows.map(x => ref(x) + ' ' + clean(x.label + ' ' + x.scope)).join('、')))
  const follow = merged.manual.filter(x => x.dateReview)
  if (follow.length) {
    lines.push('', '## 活动日期漏报排查（含历史）', '',
      '复核日前后 7 天优先，其余列出分波、多篇报道、日期冲突或待核节点。日期仅供回查原文，不计入可信节点。', '')
    for (const x of follow) {
      const { dates, urgent, clues } = x.dateReview
      lines.push(`- ${urgent ? '优先' : '普通'}　${dates.join('、')}　${ref(x)}　${clean(clues.join('、'))}`)
    }
  }
  if (leads) {
    lines.push('', '## 待审线索 ' + leads.size + ' 条', '', '含往期线索，每条可有多项原因。与入选记录的人工复核分开统计。', '')
    for (const [r, n] of Object.entries(leads.reasons).sort((a,b) => b[1]-a[1])) lines.push('- ' + clean(r) + '　' + n)
  }
  for (const [key, title] of [['counts','质量指标'], ['fields','攻略字段覆盖条数'], ['media','主来源按媒体合计'], ['sources','按主来源统计的保留条数']]) {
    lines.push('', '## ' + title, '', '| 项目 | 本轮 | 变化 | 含历史 | 变化 |', '|---|---:|---:|---:|---:|')
    const names = new Set([current.summary, merged.summary, baseline?.current, baseline?.merged].flatMap(s => Object.keys(s?.[key] || {})))
    for (const name of names) {
      const cell = (data, old) => {
        const n = data.summary[key][name] || 0
        const delta = n - (old?.[key]?.[name] || 0)
        return `${n} | ${old?.[key] ? (delta > 0 ? '+' : '') + delta : '—'}`
      }
      lines.push(`| ${clean(name)} | ${cell(current, baseline?.current)} | ${cell(merged, baseline?.merged)} |`)
    }
  }
  lines.push('', '## 本轮信源采集', '')
  if (!collectionSources) lines.push('没有同批覆盖度报告。')
  else for (const s of collectionSources) {
    const entry = x => `${clean(x.name)}　抓取 ${x.raw}，保留 ${x.kept}${x.error ? '，采集失败' : ''}`
    lines.push('- ' + entry(s))
    for (const e of s.entries || []) lines.push('  - ' + entry(e))
  }
  lines.push('', '## 本轮待人工复核（前 30 条）', '')
  for (const x of current.manual.slice(0, 30)) lines.push(`- ${x.reasons.join('、')}　${ref(x)}`)
  lines.push('', '## 同组合报道，保留所有波次和款式', '')
  for (const g of merged.groups) lines.push(`- ${g.reason} · ${clean(g.pair)}　${g.rows.map(ref).join('、')}`)
  lines.push('', '## 待人工复核（含历史，前 30 条）', '', '完整清单及跨原文共图见 [audit.json](audit.json)。', '')
  for (const x of merged.manual.slice(0, 30)) lines.push(`- ${x.reasons.join('、')}　${ref(x)}`)
  return lines.join('\n') + '\n'
}

export function writeAudit({ write = true } = {}) {
  const file = name => new URL('../data/' + name, import.meta.url)
  const read = name => existsSync(file(name)) ? JSON.parse(readFileSync(file(name), 'utf8')) : undefined
  const report = buildAudit(read('lianming.json'), read('coverage.json'), read('status-review.json'), read('audit.json'), undefined,
    { leads: read('review-queue.json'), bodies: read('guide-cache.json') || {} })
  if (write) {
    writeFileSync(file('audit.md'), markdown(report))
    writeFileSync(file('audit.json'), JSON.stringify(report, null, 2))
  }
  const c = report.current.summary.counts
  const all = report.merged.summary.counts
  console.log(`质量检查【${report.quality.status}】本轮 ${c.记录} 条，含历史 ${all.记录} 条，${write ? '详见 data/audit.md' : '未写文件'}`)
  console.log(`活动日期复核（含历史）优先 ${all.近期节点待核} 条，普通 ${all.普通节点待核} 条`)
  console.log(`有效攻略 ${c.有攻略}，有购买路径 ${c.有购买路径}，缺图 ${c.缺图}，待审线索 ${report.leads?.size ?? '无同批数据'}`)
  for (const msg of report.quality.errors) console.log('阻塞　' + msg)
  console.log('未收录组合待核',report.discovery.counts.candidates,'个，已核实本地补入',report.discovery.supplements.length,'个，动态热点',report.tracking.hot.length,
    '条，上次联网补搜',report.tracking.at||'无记录')
  for (const msg of report.quality.warnings) console.log('提醒　' + msg)
  return report
}

if (fileURLToPath(import.meta.url) === process.argv[1]) {
  const report = writeAudit({ write: !process.argv.includes('--no-write') })
  if (process.argv.includes('--strict') && report.quality.errors.length) process.exitCode = 1
}
