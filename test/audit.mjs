import assert from 'node:assert/strict'
import { buildAudit, markdown } from '../src/audit.js'

const today = '2026-12-15'
const url = 'https://socialbeta.com/campaign/1'
const base = { url, date: '2026-12-01', title: '原神 × 小米', brand: '原神', ip_name: '小米', source: '示例' }
const fact = { fields: ['商品'], text: '推出联名手机壳', url, date: base.date, source: '正文' }
const items = [
  { ...base, phase: 'upcoming', start_date: '2026-12-02', guide: [
    fact, { ...fact, fields: ['商品', '门店'], text: '限门店购买' }
  ] },
  { ...base, url: url + '2', brand: '小米', ip_name: '原神', images: [url, url], image_url: url },
  { ...base, url: url + '3', brand: '喜茶', title: '喜茶原神第一波', ip_name: '原神', image_url: url },
  { ...base, url: url + '4', brand: '喜茶', title: '喜茶原神第二波', ip_name: '原神', start_date: '2026-12-18', date_source: '多候选' }
]
const review = { items: [
  { url, cloud: { url, start_date: '2026-12-03' }, verification: { checkedAt: today, events: [
    { date: today, label: '上新', kind: 'start', scope: '全国', quote: '今日上新' },
    { date: '2026-12-22', label: '第二波', kind: 'pending', scope: '全国', quote: '第二波有望于22日上新' }
  ] } },
  { url: url + '5', cloud: { url: url + '5', title: '历史记录', pub_date: today, source: '云库' } }
] }
const before = JSON.stringify({ items, review })
const coverage = { collectedAt: 'A', sources: [{ name: '示例', kept: 4, raw: 8 }] }
const first = buildAudit({ items, collectedAt: 'A' }, coverage, review, undefined, today)
assert.equal(JSON.stringify({ items, review }), before)
const { counts, fields, sources } = first.current.summary
assert.equal(counts.记录, 4)
assert.equal(counts.疑似重复组, 1)
assert.equal(counts.可能不同款或波次组, 1)
assert.equal(counts.方向疑似反转, 1)
assert.equal(counts.可信节点数, 1)
assert.equal(counts.预告过期, 1)
assert.equal(counts.多候选, 1)
assert.equal(counts.缺图, 2)
assert.equal(counts.图片异常, 1)
assert.equal(counts.跨原文共用图片数, 1)
assert.deepEqual(fields, { 商品: 1, 门店: 1 })
assert.deepEqual(sources, { 示例: 4 })
assert.equal(first.merged.summary.counts.记录, 5)
assert.equal(first.merged.summary.counts.日期冲突, 1)
assert.ok(first.merged.manual.find(x => x.url === url).reasons.includes('待核节点'))
// 已核第一波不应掩盖第二波待核，也不再追踪更早的候选日。
const partial = first.merged.manual.find(x => x.url === url).dateReview
assert.deepEqual(partial.dates, ['2026-12-22'])
assert.equal(partial.urgent, true)
assert.match(markdown(first), /2026-12-22 第二波待核/)
assert.match(markdown(first), /抓取 8，保留 4/)
assert.equal(first.baseline, null)
assert.deepEqual(first.quality.errors, ['图片异常 1 条'])
assert.equal(counts.有购买路径, 1)
assert.equal(first.quality.status, '阻塞')

const second = buildAudit({ items: [], collectedAt: 'B' }, coverage, undefined, first, today)
assert.equal(second.collectionSources, null)
assert.deepEqual(second.quality.errors, ['本轮无记录'])
assert.doesNotMatch(markdown(second), /NaN|Infinity|undefined/)
assert.match(markdown(second), /记录 \| 0 \| -4 \| 0 \| -5/)
const rerun = buildAudit({ items, collectedAt: 'B' }, undefined, review, second, today)
assert.deepEqual(rerun.baseline, second.baseline)
assert.equal(rerun.baseline.collectedAt, 'A')
const record = { ...base, brand: '小米', ip_name: '原神', guide: [fact], image_url: url, source: '新创华授权·国内' }
const batch = { collectedAt: 'C', items: [record, { ...record, url: url + '2', guide: [], source: '新创华·品牌动态' }] }
const covered = { collectedAt:'C', sources:[{ name:'场景', type:'socialbeta-scenes', raw:3, kept:2,
  entries:[{name:'餐饮', raw:0, kept:0, error:'HTTP 503'}, {name:'快闪',raw:0,kept:0}] }],
  recall:{groundTruth:3, hitAll:3, hitWithoutDigest:1}, supplements:{leads:[{}, {possibleMatch:url}]} }
const leads = { collectedAt:'C', items:[{reasons:['原文抓取失败：URL1']}, {reasons:['原文抓取失败：URL2']}] }
const report = buildAudit(batch, covered, {items:[{url,changedAt:today}]}, {}, today, {leads})
assert.equal(report.quality.status, '提醒')
assert.equal(report.current.summary.counts.有攻略, 0)
assert.equal(report.current.summary.media.新创华, 2)
assert.equal(report.leads.reasons.原文抓取失败, 2)
assert.equal(report.weekly.unmatched, 1)
for (const term of ['新创华占主来源 2/2','餐饮采集失败','快闪无结果','排除盘点 1/3','正文变化待核']) assert.ok(markdown(report).includes(term), term)
const stale = buildAudit(batch, coverage, {}, {}, today, {leads:{...leads,collectedAt:'B'}})
assert.equal(stale.leads, null)
assert.equal(stale.recall, null)
assert.equal(stale.current.summary.counts.有攻略, 1)
const mismatch = buildAudit(batch, covered, {}, {}, today, {bodies:{[url]:{text:'另一篇报道'}}})
assert.deepEqual(mismatch.quality.errors, ['攻略原句不符 1 条'])
assert.equal(mismatch.current.summary.counts.有攻略, 0)
const dirty = buildAudit({items:[{...record,ip_name:'内容'},
  {...record,url:url+'3',brand:'欧布',ip_name:'奥特曼',title:'欧布奥特曼10周年新品',guide:[]}]})
assert.equal(dirty.current.summary.counts.实体待核, 1)
assert.equal(dirty.current.summary.counts.授权标题前缀待核, 1)
for (const invalid of [null, {...fact,date:'2026-02-30'}, {...fact,url:url+'9'}, {...fact,source:'摘要'}, {...fact,fields:['未知']}]) {
  const bad = buildAudit({items:[{...record, guide:[invalid]}]})
  assert.deepEqual(bad.quality.errors, ['攻略证据不全 1 条'])
  assert.equal(bad.current.summary.counts.有攻略, 0)
}
const dup = buildAudit({items:[record, record]})
assert.deepEqual(dup.quality.errors, ['重复链接 1 条'])
assert.equal(dup.current.manual.length, 2)
assert.deepEqual(buildAudit({items:[{...record, guide:[], url:'bad', images:'bad'}]}).quality.errors,
  ['原文链接异常 1 条','图片异常 1 条'])

const candidate = (id, fields) => ({...record, guide: [], url: url + id, brand: '品牌' + id,
  date: today, date_source: '正文日期', ...fields})
const dated = [
  candidate(1, {start_date:'2026-12-07', title:'联名第一波'}),
  candidate(2, {start_date:'2026-12-08', end_date:'2026-12-08'}),
  candidate(3, {end_date:'2026-12-22'}),
  candidate(4, {start_date:'2026-12-23', also_urls:'[]'}),
  candidate(5, {start_date:'2026-12-23', also_sources:'["另一媒体"]'}),
  candidate(6, {start_date:'2026-12-23'}),
  candidate(7, {brand:'品牌6', source:'另一媒体'}),
  candidate(8, {start_date:today, date_source:'发文日推断（标题称已在售）'}),
  candidate(9, {title:'第二波待定', start_date:'2026-02-30'}),
  candidate(10, {start_date:today, region:'cn', title:'品牌10 × 原神', guide:[
    {...fact, url:url+'10', date:today, text:'品牌10宣布与原神联名，12月16日正式开售限定礼盒'}
  ]}),
  candidate(12, {start_date:'2026-12-23', brand:''}),
  candidate(13, {brand:'', source:'另一媒体'})
]
const past = candidate(11, {title:'历史活动', start_date:today})
const tracking = buildAudit({items:dated}, {}, {items:[{url:past.url, cloud:past}]}, {}, today)
const follow = tracking.current.manual.filter(x => x.dateReview)
assert.deepEqual(follow.filter(x => x.dateReview.urgent).map(x => x.url).sort(), [url+'10',url+'2',url+'3'])
assert.deepEqual(follow.filter(x => !x.dateReview.urgent).map(x => x.url).sort(), [url+'1',url+'5',url+'6'])
assert.deepEqual(follow.find(x => x.url === url+'2').dateReview.dates, ['2026-12-08'])
assert.equal(tracking.current.manual[0].dateReview.urgent, true)
assert.equal(tracking.current.summary.counts.日期冲突, 1)
assert.ok(follow.find(x => x.url === url+'10').dateReview.clues.includes('日期冲突'))
assert.equal(tracking.current.groups.length, 1)
assert.equal(tracking.current.summary.counts.近期节点待核, 3)
assert.equal(tracking.merged.summary.counts.近期节点待核, 4)
assert.equal(tracking.merged.summary.counts.普通节点待核, 3)
assert.equal(tracking.merged.summary.counts.可信节点数, 0)
assert.deepEqual(tracking.quality.errors, [])
assert.ok(tracking.quality.warnings.some(x => x.includes('前后 7 天')))
const md = markdown(tracking)
for (const term of ['优先　2026-12-15　[历史活动](<'+past.url+'>)', '普通　2026-12-07', '分波线索', '同组合多篇报道']) assert.ok(md.includes(term), term)
const matched = {...dated.find(x => x.url === url+'10'), start_date:'2026-12-16'}
const accepted = buildAudit({items:[matched]}, {}, {}, {}, today)
assert.equal(accepted.current.summary.counts.可信节点数, 1)
assert.equal(accepted.current.summary.counts.近期节点待核, 0)
const changed = buildAudit({items:[matched]}, {}, {items:[{url:matched.url, changedAt:today}]}, {}, today)
assert.equal(changed.current.summary.counts.可信节点数, 0)
assert.equal(changed.current.summary.counts.近期节点待核, 1)

const sale = (id, label, date, fields = [], region = 'cn', kind = 'start') => {
  const item = candidate(id, {brand:'小米', region})
  if (fields.length) item.guide = [{...fact, url:item.url, date:today, fields}]
  return {url:item.url, local:item, verification:{checkedAt:today, events:[
    {date, kind, label, quote:'原文日期', scope:'门店' + id}
  ]}}
}
const rows = [
  sale(21,'发售',today,['商品']), sale(22,'首发开售',today,['赠品','门店']),
  sale(23,'开启预约','2026-12-22',['渠道']), sale(24,'预约截止',today,[],'cn','end'),
  sale(25,'预购','2026-12-23'), sale(26,'开卖','2026-12-14'), sale(27,'发售',today,[],'cn','pending'),
  sale(28,'发售',today,['商品','获取方式'],'overseas'), sale(29,'开启预约',today), sale(30,'陆续发货',today)
]
const calendar = buildAudit({items:[rows[0].local]}, {}, {items:rows}, {}, today)
assert.equal(calendar.current.summary.counts.近期缺购买攻略, 1)
assert.equal(calendar.current.summary.counts.日历疑似重复组, 0)
assert.equal(calendar.merged.summary.counts.近期缺购买攻略, 3)
assert.equal(calendar.merged.summary.counts.日历疑似重复组, 1)
assert.deepEqual(calendar.merged.overlaps[0][1].map(x => x.url), [url+'21',url+'22'])
assert.equal(calendar.merged.summary.counts.可信节点数, 9)
assert.deepEqual(calendar.quality.errors, [])
const calendarMd = markdown(calendar)
for (const term of ['发售 缺获取方式','2026-12-22 开启预约 缺商品','开启预约 缺商品和获取方式','仅核对，不合并','首发开售 门店22'])
  assert.ok(calendarMd.includes(term),term)
console.log('✓ 质量报告：本轮、历史、风险、证据、跨批次对照')
