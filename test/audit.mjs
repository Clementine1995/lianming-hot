import assert from 'node:assert/strict'
import { buildAudit, markdown } from '../src/audit.js'

const today = '2026-12-15'
const url = 'https://socialbeta.com/campaign/1'
const base = { url, date: '2026-12-01', title: '原神 × 小米', brand: '原神', ip_name: '小米', source: '示例' }
const items = [
  { ...base, phase: 'upcoming', start_date: '2026-12-02', guide: [
    { fields: ['商品'], text: '手机壳', url }, { fields: ['商品', '门店'], text: '限门店购买', url }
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
assert.match(markdown(first), /抓取 8，保留 4/)
assert.equal(first.baseline, null)

const second = buildAudit({ items: [], collectedAt: 'B' }, coverage, undefined, first, today)
assert.equal(second.collectionSources, null)
assert.match(markdown(second), /记录 \| 0 \| -4 \| 0 \| -5/)
const rerun = buildAudit({ items, collectedAt: 'B' }, undefined, review, second, today)
assert.deepEqual(rerun.baseline, second.baseline)
assert.equal(rerun.baseline.collectedAt, 'A')
console.log('✓ 质量报告：本轮、历史、风险、证据、跨批次对照')
