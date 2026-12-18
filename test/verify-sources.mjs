// npm run collect 后执行 node test/verify-sources.mjs [扩源前的 lianming.json]
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { nearbyPair } from '../src/collect.js'
import { verifyCollab } from '../src/verify.js'

const read = path => JSON.parse(readFileSync(path, 'utf8'))
const { items, collectedAt } = read('data/lianming.json')
const report = read('data/coverage.json')
const { items: queue, collectedAt: queuedAt } = read('data/review-queue.json')
const { sources } = read('sources.json')
const cache = read('data/guide-cache.json')
const ids = sources.filter(s => ['scla-news','nowre','socialbeta-scenes','qq-weekly'].includes(s.type)).map(s => s.id)
assert.equal(report.collectedAt, collectedAt)
assert.equal(queuedAt, collectedAt)
assert.deepEqual(report.sources.map(s=>s.id).sort(), sources.map(s=>s.id).sort(), '配置与覆盖度报告的信源不一致')
assert.equal(report.totals.kept, items.length)
assert.equal(report.sources.reduce((n,s)=>n+s.raw,0), report.totals.raw)
assert.equal(report.sources.reduce((n,s)=>n+s.kept,0), items.length)
assert.equal(new Set(items.map(x => x.url)).size, items.length, '重复 URL')
for (const source of report.sources) {
  const config = sources.find(s => s.id === source.id)
  assert.equal(source.type, config.type)
  assert.equal(source.error, null, config.id + ' ' + source.error)
  assert.ok(Number.isInteger(source.raw) && source.raw >= source.kept, config.id)
  assert.equal(source.kept, items.filter(x=>x.sourceId===config.id).length, config.id)
  if (ids.includes(config.id)) console.log(config.id, source.raw, '→', source.kept)
  if (!['socialbeta-scenes','scla-news'].includes(config.type)) continue
  if (!source.entries) {
    console.log(config.id, '旧快照无逐入口数据，当前配置的入口尚待实抓核验')
    continue
  }
  const names = config.tags || sources.find(s=>s.type==='scla').ips.map(ip=>ip.name)
  assert.deepEqual(source.entries.map(e=>e.name).sort(), [...names].sort())
  assert.equal(source.entries.reduce((n,e)=>n+e.raw,0), source.raw)
  assert.equal(source.entries.reduce((n,e)=>n+e.kept,0), source.kept)
  for (const e of source.entries) {
    assert.equal(e.error, null, e.name + ' ' + e.error)
    assert.equal(e.kept, items.filter(x=>x.sourceId===config.id && x.source===config.name+'·'+e.name).length)
    assert.ok(Number.isInteger(e.raw) && e.raw >= e.kept)
    if (!e.raw && config.type==='socialbeta-scenes') console.warn(e.name, '空结果，需检查入口')
  }
}
const added = items.filter(x => ids.includes(x.sourceId))
for (const x of added) {
  assert.notEqual(x.sourceId, 'qq-weekly')
  assert.ok(x.brand && x.ip_name && x.date, x.title)
  if (x.sourceId !== 'scla-news') {
    assert.equal(x.verify?.pass, true, x.title)
    assert.equal(x.verify.score, 5, x.title)
    assert.equal(verifyCollab({...x, body:cache[x.url]?.text}, true).pass, true, '缓存正文无法独立确证双方 ' + x.title)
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
