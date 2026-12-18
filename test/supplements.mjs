import assert from 'node:assert/strict'
import { verifyCollab } from '../src/verify.js'
import { reliablePair } from '../src/split.js'
import { collectSupplementEntries, isCollab, nearbyPair, parseScla, sourceCoverage } from '../src/collect.js'

assert.equal(isCollab('lululemon计划退出鞋类业务,ABG拟300亿美元IPO,《流浪地球3》首支...'), false)
assert.equal(isCollab('知名IP推出限定礼盒'), true)
const announcement = { title:'小米携手《原神》推出联名手机壳', brand:'小米', ip_name:'原神' }
assert.deepEqual(reliablePair('卡普空《龙之信条2》官宣重大更新！联动内容上线'), {brand:'',ip_name:'龙之信条2',ok:true})
assert.equal(verifyCollab({...announcement, body:'《原神》官方宣布推出联名手机壳'}, true).pass, false)
assert.equal(verifyCollab({...announcement, body:'小米和《原神》官方宣布推出联名手机壳'}, true).score, 5)
assert.equal(verifyCollab({...announcement, body:'小米和《原神》携手带来联名礼盒'}, true).pass, false)

const tile = (title, date = '2026年11月28日') => `<a href="/Cn/Index/pageView/catid/16/id/1139/ip/10.html">
  <div class="l_wena">${title}</div><div class="l_wenb">${date}</div>
</a>`
const parse = html => parseScla(html, '新创华·品牌动态', '犬夜叉', 'cn', true)
const [row] = parse(tile('QQ音乐 × 犬夜叉限定盲盒装扮惊喜上线'))
assert.deepEqual([row.brand, row.ip_name, row.date], ['QQ音乐', '犬夜叉', '2026-11-28'])
assert.equal(parse(tile('犬夜叉周年回顾') + tile('麦当劳 × EVA') + tile(row.title, '')).length, 0)
const eva = { brand: '麦当劳', ip_name: '新世纪福音战士', date: '2026-12-07' }
assert.equal(nearbyPair({ ...eva, ip_name: 'EVA', date: '2026-12-02' }, [eva]), eva)
assert.equal(nearbyPair({ ...eva, brand: '小杨生煎' }, [eva]), undefined)
assert.equal(nearbyPair({ ...eva, date: '2026-11-15' }, [eva]), undefined)

const scenes = { id: 'scenes', name: '消费场景', type: 'socialbeta-scenes',
  tags: ['餐饮', '潮玩', '美妆', '快闪'], urlTemplate: 'https://example.org/{tag}' }
const stat = { id: scenes.id, name: scenes.name, error: null }
const card = '<div class="tit"><a href="https://example.org/1">小米 × 原神</a></div>'
const items = await collectSupplementEntries(scenes, stat, async url => {
  const tag = decodeURIComponent(url.split('/').at(-1))
  if (tag === '潮玩') throw new Error('HTTP 503')
  return tag === '美妆' ? '' : card
}, 0)
assert.deepEqual(items.map(x => x.source), ['消费场景·餐饮', '消费场景·快闪'])
// 只保留一个主记录，同 URL 的其它入口和其它来源不应重复计入贡献。
const report = sourceCoverage(stat, [
  { ...items[0], sourceId: scenes.id, also_sources: [items[1].source] },
  { ...items[1], sourceId: 'other' },
])
assert.equal(report.error, null)
assert.equal(report.kept, 1)
assert.deepEqual(report.entries, [
  { name: '餐饮', raw: 1, kept: 1, error: null },
  { name: '潮玩', raw: 0, kept: 0, error: 'HTTP 503' },
  { name: '美妆', raw: 0, kept: 0, error: null },
  { name: '快闪', raw: 1, kept: 0, error: null },
])
const failed = {}
await assert.rejects(collectSupplementEntries(scenes, failed, async () => { throw new Error('超时') }, 0), /全部入口抓取失败/)
assert.equal(failed.entries.filter(e => e.error === '超时').length, scenes.tags.length)

const news = { id: 'news', name: '新创华·品牌动态', type: 'scla-news', urlTemplate: 'https://example.org/{ip}' }
const newsStat = { id: news.id, name: news.name }
const articles = await collectSupplementEntries(news, newsStat, async url => {
  if (url.endsWith('/12')) throw new Error('超时')
  return url.endsWith('/10') ? tile(row.title) : ''
}, 0)
const channels = sourceCoverage(newsStat, articles.map(x => ({ ...x, sourceId: news.id }))).entries
assert.equal(channels.find(e => e.name === '名侦探柯南').error, '超时')
assert.deepEqual(channels.find(e => e.name === '犬夜叉'), { name: '犬夜叉', raw: 1, kept: 1, error: null })
console.log('新创华品牌动态、频道校验、跨源别名匹配和补充源入口隔离通过')
