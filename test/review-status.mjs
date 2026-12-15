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
console.log('状态复核快照、冲突、轮转、正文变更和重新确认测试通过')
