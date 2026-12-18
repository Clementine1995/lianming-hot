// 离线回放同一批采集结果，不刷新正文缓存或改写快照。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { extractGuide } from '../src/guide.js'
import { validGuideFact } from '../guide/info.js'

const read = path => JSON.parse(readFileSync(new URL('../' + path, import.meta.url), 'utf8'))
const { items, collectedAt } = read('data/lianming.json')
const cache = read('data/guide-cache.json')
const types = new Map(read('sources.json').sources.map(s => [s.id, s.type]))
const snapshot = { covered: 0, sentences: 0, fields: {} }
const replay = { covered: 0, sentences: 0, fields: {} }
const removed = [], prices = []

for (const item of items) {
  const type = types.get(item.sourceId)
  assert.ok(type, '缺少信源配置 ' + item.sourceId)
  // collect 只缓存指定正文容器的内容。盘点文只认本条小节，保留 URL 的 #dN。
  const body = type === 'digest' ? '' : cache[item.url]?.text || ''
  const raw = type === 'digest' ? item.snippet || '' : body
  const quotes = new Set(raw.split(/[。；;\n]/).map(s => s.replace(/\s+/g, ' ').trim()))
  const previous = item.guide || []
  const facts = extractGuide(item, body, type)
  for (const [stats, entries] of [[snapshot, previous], [replay, facts]]) {
    if (!entries.length) continue
    stats.covered++
    stats.sentences += entries.length
    for (const fact of entries) {
      const context = item.url + ' ' + fact.text
      assert.ok(fact.text && quotes.has(fact.text), '找不到原句 ' + context)
      assert.equal(fact.url, item.url, context)
      assert.equal(fact.source, type === 'digest' ? '摘要' : '正文', context)
      assert.equal(fact.date, item.date, context)
      assert.ok(validGuideFact(item, fact), context)
    }
    for (const field of new Set(entries.flatMap(f => f.fields))) {
      stats.fields[field] = (stats.fields[field] || 0) + 1
    }
  }
  for (const old of previous) {
    if (!facts.some(f => f.text === old.text)) removed.push([item.url, old.text])
  }
  for (const fact of facts) {
    if (fact.fields.includes('价格') && !previous.some(f => f.text === fact.text && f.fields.includes('价格'))) {
      prices.push([item.url, fact.text])
    }
  }
}

console.log('采集时间', collectedAt, '总条数', items.length)
for (const [name, stats] of [['快照', snapshot], ['离线回放', replay]]) {
  console.log(name, '有攻略', stats.covered, '原句', stats.sentences, '各字段覆盖条数', stats.fields)
}
for (const [name, rows] of [['未再提取的旧句', removed], ['新增价格句', prices]]) {
  console.log(name, rows.length)
  for (const [url, text] of rows) console.log(url, text)
}
