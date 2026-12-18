import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { digestPage, recallAgainst, recallSummary } from '../src/recall.js'

const sourceId = 'canbaodian-weekly'
const source = '餐宝典·一周茶咖·2026-12-07'
const issue = 'https://example.invalid/a.html'
const sample = (n, brand, ip_name) => ({
  sourceId, date: '2026-12-07', url: issue + '#d' + n,
  title: brand + ' × ' + ip_name, brand, ip_name, pairOk: true,
})
const a = sample(1, '麦当劳', 'EVA')
const b = sample(2, '瑞幸咖啡', '原神')
const c = sample(3, '库迪咖啡', '蓝精灵')
const d = sample(4, '蜜雪冰城', '盗墓笔记')
const e = { ...a, date: '2026-11-30', url: 'https://example.invalid/b.html#d8' }

// 收录、盘点独有和全库漏采分开计数。同一小节去重，跨期不合并，实体不可信不进分母。
const rows = [
  { brand: '麦当劳', ip: '新世纪福音战士', source: 'SocialBeta', also_urls: [a.url] },
  { ...b, also_urls: [issue, e.url], also_sources: [source] },
  { title: '库迪咖啡携手《蓝精灵》推出限定商品' },
]
const report = recallSummary(rows, [a, a, b, c, d, e, { ...sample(5, '甲方', '乙方'), pairOk: false },
  sample(6, '', '原神'), sample(7, '原神', ''), sample(8, '原神', '《原神》')])
assert.equal(report.groundTruth, 5)
assert.equal(report.hitAll, 4)
assert.equal(report.hitWithoutDigest, 3)
assert.equal(report.recallAll, 0.8)
assert.equal(report.recallWithoutDigest, 0.6)
assert.deepEqual(report.coveredOnlyByDigest.map(m => m.url), [b.url])
assert.deepEqual(report.misses.map(m => [m.url, m.n, m.issue]), [[d.url, 4, d.date]])
assert.deepEqual(report.issues.map(i => [i.docid, i.total, i.hit, i.miss, i.hitWithoutDigest, i.recallWithoutDigest]),
  [['a', 4, 3, 1, 2, 0.5], ['b', 1, 1, 0, 1, 1]])
assert.equal(recallAgainst(rows, [a, b, c, d]).hit, 3)

// 盘点为主记录时也要保留其他信源贡献，兼容云库 JSON 字符串和旧行缺字段。
for (const merged of [
  { also_urls: ['https://example.invalid/other'] },
  { also_urls: JSON.stringify([e.url, 'https://example.invalid/other']) },
  { also_sources: [source, 'SocialBeta'] },
  { also_sources: JSON.stringify(['SocialBeta']) },
  { also_sources: 'SocialBeta' },
]) assert.equal(recallSummary([{ ...b, ...merged }], [b]).hitWithoutDigest, 1)

for (const digest of [{ source }, { sourceId }, { url: b.url }, { source, also_sources: [source] }]) {
  assert.equal(recallSummary([{ brand: b.brand, ip_name: b.ip_name, ...digest }], [b]).hitWithoutDigest, 0)
}
const empty = recallSummary(rows, [{ ...a, pairOk: false }])
assert.equal(empty.recallAll, null)
assert.equal(empty.recallWithoutDigest, null)
assert.equal(empty.issues[0].recallWithoutDigest, null)

// --offline 优先于索引强制刷新。缺缓存直接跳过，已有缓存仅读取。
const file = new URL('./fixtures-digest-index.html', import.meta.url)
assert.equal(await digestPage(file, issue, true, true), readFileSync(file, 'utf8'))
assert.equal(await digestPage(new URL('./absent-cache.html', import.meta.url), issue, true, true), null)
console.log('召回统计回归通过（分期、独立信源、全库漏采、离线缓存）')
