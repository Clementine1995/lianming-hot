import assert from 'node:assert/strict'
import { discoverMissing } from '../src/discovery.js'

const today = '2026-12-18'
const url = 'https://news.example/weekly'
const items = [
  { brand: '麦当劳', ip_name: '新世纪福音战士', date: today, url: url + '#d1', also_urls: JSON.stringify([url + '#d2']) },
  { title: '喜茶 × 《原神》联动上线', url: url + '#d3', pub_date: today },
]
const fresh = { title: '新乐饮 × 《星际之歌》联名官宣', url: url + '#d4', date: today }
const weekly = { title: '云岚饮品 × 云梦纪元：联名正式开售', url: url + '#pair-Y', possibleMatch: null }
const missed = { pair: '库迪 × 蓝精灵', ip: '蓝精灵', brand: '库迪', issue: '2026-12-12',
  url: url + '#d5', source: '某周刊', entityOk: true }
const input = { today, items,
  coverage: { supplements: { leads: [weekly, { ...fresh, url: url + '#pair-X', possibleMatch: url + '#d1' }] },
    recall: { misses: [missed], coveredOnlyByDigest: [{ ...fresh, url: url + '#d6' }] } },
  recall: { misses: [missed] },
  leads: { items: [{ ...weekly, date: today, source: '周报', reasons: ['周刊线索，等待独立官方证据'] },
    { title: 'EVA × 麦当劳', url: url + '#d7', date: today },
    { title: '喜茶联动原神', url: url + '#d8', date: today }, { ...fresh, url: url + '#d2' }] },
  external: [fresh, { ...fresh, title: '新乐饮 × 《星际之歌》礼盒开售', url: 'https://second.example/news/1', query: '本周 联动 上新' },
    { ...fresh, url: 'https://second.example/news/1?utm_campaign=2#top' }] }
const before = structuredClone(input)
const result = discoverMissing(input)
assert.deepEqual(input, before)
assert.deepEqual(result, discoverMissing(input))
assert.equal(result.counts.known, 4)
assert.equal(result.counts.duplicate, 3)
assert.equal(result.counts.candidates, 3)
assert.equal(result.counts.newIps, 3)
assert.equal(result.counts.confirmed, 0)
const [top] = result.candidates
assert.equal(top.ip_name, '星际之歌')
assert.equal(top.sources.length, 2)
assert.equal(top.sources[1].query, '本周 联动 上新')
assert.ok(top.reasons.includes('多站提及'))
assert.equal(result.candidates.find(x => x.url === weekly.url).source, '周报')
assert.equal(result.candidates.find(x => x.url === missed.url).brand, '库迪咖啡')
assert.ok(result.candidates.every(x => x.status === '待核实' && !x.verification && !x.events))
assert.ok(result.queries.includes(top.query))
assert.ok(result.queries.includes('星际之歌 联动 官宣'))
assert.ok(result.queries.includes('原神 联名 周边'))
assert.equal(new Set(result.queries).size, result.queries.length)
const copy = discoverMissing({ items: [], today, external: [fresh, { ...fresh, url: 'https://mirror.example/post' },
  { ...fresh, title: fresh.title + '（转载）', url: 'https://another.example/post' }] })
assert.equal(copy.candidates.length, 1)
assert.ok(!copy.candidates[0].reasons.includes('多站提及'))

// 空库同样先提出非定向查询。搜索结果只是线索，不接受传闻、错误日期、虚构的确证字段或失效报道。
const empty = discoverMissing({ items: [], today })
assert.ok(empty.queries[0].includes('联名') && empty.queries[1].includes('联动'))
const invalid = [
  { title: '网传新乐饮 × 星际之歌将联名' }, { title: '粉丝联名要求复刻' }, { title: '员工发出联名信' },
  { date: '2026-02-30' }, { date: '2026-12-19' }, { date: '2026-10-02' }, { end_date: '2026-12-17' },
  { pairOk: false }, { reasons: ['正文自述传闻/猜测/洽谈中，尚未官宣'] }, { url: 'javascript:alert(1)' },
  { url: 'https://user:secret@example.invalid/post' },
].map((x, i) => ({ ...fresh, url: url + i, ...x }))
assert.equal(discoverMissing({ items: [], today, external: invalid }).counts.filtered, invalid.length)
const future = { ...fresh, date: '2026-10-02', start_date: '2026-12-19', verification: { events: [today] } }
const [candidate] = discoverMissing({ items: [], today, external: [future] }).candidates
assert.equal(candidate.status, '待核实')
assert.equal(candidate.verification, undefined)
assert.equal(candidate.start_date, undefined)
assert.equal(candidate.date, future.date)
const existingIp = discoverMissing({ today, items, external: [{ title: '星光咖啡 × EVA', url }] }).candidates[0]
assert.equal(existingIp.newIp, false)
assert.ok(existingIp.reasons.includes('报道日待核'))
assert.throws(() => discoverMissing({ items, today: '明天' }), /复核日/)
console.log('站外查漏、组合去重、新 IP、时效、证据边界与宽搜通过')
