import assert from 'node:assert/strict'
import { buildQueue, nextBatch, recordEvidence } from '../src/review-status.js'
import { statusFor } from '../guide/status.js'

const today = '2026-12-15'
const now = Date.parse(today)
const url = 'https://socialbeta.com/campaign/1'
const cloud = [{ url, region: 'overseas', end_date: '2026-12-18' }]
const local = [{ url, region: 'cn', start_date: '2026-12-18', date_source: '正文日期+后句开售动词' }]
const queue = buildQueue([{ url: url + '2', excerpts: ['此前正文'] }], cloud, local, today)
assert.equal(queue.length, 2)
assert.deepEqual(queue[1].reasons, ['日期冲突', '地区冲突', '临近截止', '未来节点', '日期来源缺失'])
assert.equal(queue[1].cloud.region, 'overseas')
assert.equal(queue[1].local.region, 'cn')
assert.deepEqual(buildQueue(queue, [], [], today), queue)
assert.deepEqual(queue[0].excerpts, ['此前正文'])
assert.equal(queue[1].last_verified_at, undefined)

const sameDay = { url, start_date: today, end_date: today, date_source: '官方' }
assert.deepEqual(buildQueue([], [sameDay], [sameDay], today)[0].reasons, ['临近截止', '未来节点'])
assert.deepEqual(buildQueue([], [], [{ url, phase: 'upcoming', start_date: '2026-12-14', date_source: '多候选' }], today)[0].reasons, ['多候选', '预告过期'])

const old = Array.from({ length: 8 }, (_, i) => ({ url: url + i, reasons: [] }))
const urgent = Array.from({ length: 15 }, (_, i) => ({ url: url + '0' + i, reasons: ['未来节点'] }))
const batch = nextBatch([...old, ...urgent], now)
assert.deepEqual(batch, [...urgent.slice(0, 8), ...old.slice(0, 4)])
for (const item of batch) item.attemptedAt = today
assert.deepEqual(nextBatch([...old, ...urgent], now), [...urgent.slice(8), ...old.slice(4)])
assert.equal(nextBatch(batch, Date.parse('2026-12-21')).length, 0)
assert.equal(nextBatch(batch, Date.parse('2026-12-22')).length, 12)
const rejected = ['https://socialbeta.com.invalid/1', 'http://socialbeta.com/1', 'https://socialbeta.com@localhost/1', 'https://socialbeta.com:8080/1', 'x']
assert.deepEqual(nextBatch(rejected.map(url => ({ url })), now), [])
assert.deepEqual(buildQueue([], [], [{ url: rejected[0] }], today)[0].manualReasons, ['来源需人工复核'])
assert.deepEqual(buildQueue([{ url, error: 'HTTP 503' }], [], [], today)[0].manualReasons, ['抓取失败'])

// 频率按候选、已核节点和热点动态重算。热度、报道日及同组合多篇报道都不能充当核实依据。
const tracked = (row, previous = {}) => buildQueue([{ url, ...previous }], [], [{ url, ...row }], today)[0]
const single = tracked({ title: '第二波上新', also_urls: [url + '2'], date: today })
assert.doesNotMatch(single.reviewReason,/热点/)
assert.equal(single.reviewDays,2)
const [hot] = buildQueue([],[],[url,'https://nowre.com/fashion/2'].map((url,i)=>({
  url,brand:'示例品牌',ip_name:'示例游戏',title:['第一波上新','第二波上新'][i],region:'cn',date:today
})),today)
assert.match(hot.reviewReason, /热点/)
assert.equal(tracked({ brand: '', ip_name: '动画' }).reviewDays, 7)
const waves = tracked({ snippet: '活动分两波上线' })
const preview = tracked({ phase: 'upcoming' })
const standard = tracked({ date: today, pub_date: today, also_urls: '[]' })
for (const [row, days] of [[hot, 1], [waves, 2], [preview, 3], [standard, 7]]) {
  assert.equal(row.reviewDays, days)
  assert.equal(row.verification, undefined)
  const due = Date.parse(today + 'T00:00:00+08:00') + days * 86400000
  row.attemptedAt = today + 'T08:00:12+08:00'
  assert.deepEqual(nextBatch([row], due - 1), [])
  assert.deepEqual(nextBatch([row], due), [row])
}
assert.equal(tracked({ start_date: today, date_source: '发文日推断（标题称已在售）' }).reviewDays, 7)
assert.equal(tracked({ start_date: today, date_source: '正文在售措辞（官宣日下界）' }).reviewDays, 7)
assert.equal(tracked({ start_date: '2026-12-08' }).reviewDays, 1)
assert.equal(tracked({ end_date: '2026-12-22' }).reviewDays, 1)
assert.equal(tracked({ start_date: '2026-12-23' }).reviewDays, 7)
assert.equal(tracked({ start_date: '2026-12-23' }, { cloud: { start_date: '2026-12-24' } }).reviewDays, 2)
assert.equal(tracked({ also_urls: '["https://example.invalid/2"]' }).reviewDays, 2)
const samePair = buildQueue([], [], [
  { url, brand: '品牌', ip_name: 'EVA', source: 'SocialBeta·联名' },
  { url: url + 'b', brand: '品牌', ip_name: '新世纪福音战士', source: '游民星空·联动' },
], today)
assert.ok(samePair.every(x => x.reviewDays === 2 && !x.verification))

const withEvent = (kind, date, label = '节点') => ({ verification: { checkedAt: today, events: [
  { date, label, kind, scope: '活动', quote: date + label },
] } })
const pending = tracked({}, withEvent('pending', '2026-12-20', '第二波'))
assert.equal(pending.reviewDays, 1)
assert.match(pending.reviewReason, /近期节点待核.*分波/)
assert.equal(statusFor(pending, today).events.length, 0)
assert.equal(tracked({}, withEvent('start', '2026-12-22')).reviewDays, 1)
assert.equal(tracked({}, withEvent('end', '2026-12-14')).reviewDays, 7)
assert.equal(tracked({}, withEvent('final', today)).reviewDays, 1)
const ended = tracked(hot.local, withEvent('final', '2026-12-14'))
assert.equal(ended.reviewDays, null)
assert.deepEqual(nextBatch([ended], now), [])
assert.equal(buildQueue([{ ...ended, changedAt: '2026-12-15T10:00:00Z' }], [], [], today)[0].reviewDays, 1)

const blocked = buildQueue([], [], ['https://mp.weixin.qq.com/s/1', 'https://m.163.com/dy/article/weekly.html#d1']
  .map(url => ({ url, brand: '示例品牌', ip_name: '示例IP', snippet: '第一波' })), today)
assert.deepEqual(nextBatch(blocked, now), [])
for (const row of blocked) {
  assert.match(row.searchHint, /补搜.*示例品牌.*示例IP.*授权方.*波次.*日期原句/)
  assert.equal(row.reviewDays, 2)
}
assert.match(tracked({}, { error: 'HTTP 403' }).searchHint, /补搜/)
assert.equal(tracked({}, { searchHint: '过时提示' }).searchHint, undefined)

// 按本轮合并资料判断可信日期。计算结果不冒充人工 verification，也不在快照重复保存。
const stated = { url, brand: '麦当劳', ip_name: '原神', title: '麦当劳 × 原神 联名套餐',
  region: 'cn', date: today, guide: [{ fields: ['活动时间'], source: '正文', date: today, url,
    text: '麦当劳官方宣布与原神联动，联名套餐于2026年12月18日正式上线' }] }
const accepted = tracked(stated)
const laterWave = tracked({...stated,guide:[...stated.guide,
  {...stated.guide[0],text:'第二波（12月20日）推出贴纸及挂件'}]},
  {verification:{checkedAt:today,events:[{date:'2026-12-18',label:'上线',kind:'start',scope:'联名套餐',quote:'12月18日正式上线'}]}})
assert.match(laterWave.reviewReason,/近期节点待核/)
assert.equal(accepted.reviewDays, 1)
assert.match(accepted.reviewReason, /临近已核节点/)
assert.ok(!accepted.verification && !accepted.local.dateEvidence)
const conflict = tracked({ ...stated, start_date: '2026-12-20', date_source: '正文日期' })
assert.ok(conflict.reasons.includes('日期冲突'))
assert.doesNotMatch(conflict.reviewReason, /临近已核节点/)
const withdrawn = tracked({ ...stated, dateReports: [] }, { local: { dateReports: [{ url: url + '2' }] } })
assert.equal(withdrawn.local.dateReports, undefined)

// 即使高优先记录数量超过配额且排在前面，历史仍有四个名额。
const overdue = Array.from({ length: 15 }, (_, i) => ({ ...hot, attemptedAt: null, url: url + 'hot' + i }))
const history = old.map(x => ({ ...x, attemptedAt: '2026-11-30' }))
assert.deepEqual(nextBatch([...overdue, ...history], now), [...overdue.slice(0, 8), ...history.slice(0, 4)])
const daily = overdue.map(x => ({ ...x, attemptedAt: '2026-12-14' }))
const delayed = { ...preview, attemptedAt: '2026-12-01' }
assert.deepEqual(nextBatch([...daily, delayed, ...history], now), [...daily.slice(0, 7), delayed, ...history.slice(0, 4)])

const snapshot = { url, brand: '品牌', guide: [{ text: '原始攻略' }], images: ['封面'] }
const first = buildQueue([], [], [snapshot], today)
const rotated = buildQueue(first, [], [{ url: url + '3' }], today)
assert.deepEqual(rotated[0].local, snapshot)
assert.deepEqual(buildQueue(rotated, [], [{ url, brand: '', guide: [], images: null }], today)[0].local, snapshot)

const evidence = { url, verification: { checkedAt: '2026-12-14T12:00:00Z', events: [
  { date: '2026-12-16', label: '第二波上新', kind: 'start', scope: '赠品', quote: '12月16日上线' },
  { date: '2026-12-18', label: '截止', kind: 'end', scope: '赠品', quote: '12月18日截止' },
] } }
const html = '<aside>9月1日</aside><div class="content"><script>已售罄</script><p>12月16日上线</p><p>12月18日截止</p></div>'
const classify = () => buildQueue([evidence], [], [], today)[0]
recordEvidence(evidence, html, today)
assert.deepEqual(evidence.excerpts, ['12月16日上线', '12月18日截止'])
assert.throws(() => recordEvidence(evidence, '<div>已售罄</div>', today), /未找到文章正文/)
assert.deepEqual(classify().reasons, ['临近截止', '未来节点'])
recordEvidence(evidence, html.replace('9月1日', '8月9日'), today)
assert.equal(evidence.changedAt, undefined)
const change = '2026-12-15T10:00:00Z'
const changedHtml = html.replace('12月18日', '12月19日')
recordEvidence(evidence, changedHtml, change)
assert.deepEqual(evidence.previousEvidence.excerpts, ['12月16日上线', '12月18日截止'])
assert.deepEqual(evidence.excerpts, ['12月16日上线', '12月19日截止'])
recordEvidence(evidence, changedHtml, '2026-12-15T11:00:00Z')
assert.equal(evidence.changedAt, change)
assert.deepEqual(classify().manualReasons, ['正文变化待核'])
assert.deepEqual(statusFor(evidence, today).events, [])
evidence.verification.checkedAt = '2026-12-15T12:00:00Z'
Object.assign(evidence.verification.events[1], { quote: '12月19日截止', date: '2026-12-19' })
assert.deepEqual(classify().manualReasons, [])
assert.equal(statusFor(evidence, today).events.at(-1).date, '2026-12-19')
recordEvidence(evidence, changedHtml.replace('</div>', '<p>全部取消</p></div>'), '2026-12-15T13:00:00Z')
assert.deepEqual(statusFor(evidence, today).events, [])
const legacy = { url, excerpts: ['旧版摘录'] }
recordEvidence(legacy, html, change)
assert.equal(legacy.changedAt, change)
console.log('状态复核快照、动态频率、补搜、冲突、轮转、正文变更和重新确认测试通过')
