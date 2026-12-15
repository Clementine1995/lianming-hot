// npm run collect 后执行 node test/verify-sources.mjs [扩源前的 lianming.json]
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { nearbyPair } from '../src/collect.js'

const read = path => JSON.parse(readFileSync(path, 'utf8'))
const { items, collectedAt } = read('data/lianming.json')
const report = read('data/coverage.json')
const queue = read('data/review-queue.json').items
const ids = ['scla-news', 'nowre', 'socialbeta-scenes', 'qq-weekly']
assert.equal(report.collectedAt, collectedAt)
assert.equal(new Set(items.map(x => x.url)).size, items.length, '重复 URL')
for (const id of ids) {
  const source = report.sources.find(s => s.id === id)
  assert.equal(source.error, null)
  console.log(id, source.raw, '→', source.kept)
}
const added = items.filter(x => ids.includes(x.sourceId))
for (const x of added) {
  assert.notEqual(x.sourceId, 'qq-weekly')
  assert.ok(x.brand && x.ip_name && x.date, x.title)
  if (x.sourceId !== 'scla-news') {
    assert.equal(x.verify?.pass, true, x.title)
    assert.equal(x.verify.score, 5, x.title)
  }
  assert.ok(!nearbyPair(x, items.filter(y => x !== y)), x.title)
}
const leads = report.supplements.leads
assert.equal(new Set(leads.map(x => x.url)).size, leads.length)
for (const x of leads) {
  if (x.possibleMatch) assert.ok(items.some(y => y.url === x.possibleMatch))
  else assert.equal(queue.filter(y => y.url === x.url).length, 1)
}
console.log('保留', items.length, '补充源贡献', added.length, '有图', added.filter(x => x.image_url).length)
console.log('周刊', leads.length, '可能已收', leads.filter(x => x.possibleMatch).length)
if (process.argv[2]) {
  const before = read(process.argv[2]).items
  const oldUrls = new Set(before.flatMap(x => [x.url, ...(x.also_urls || [])]))
  const fresh = added.filter(x => !oldUrls.has(x.url) && !nearbyPair(x, before))
  console.log('对比前次快照，补充源新增', fresh.length)
  for (const x of fresh) console.log(x.title, x.url)
}
