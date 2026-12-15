import assert from 'node:assert/strict'
import { parseQQWeekly } from '../src/qq-weekly.js'

const url = 'https://news.qq.com/rain/a/20261207A0743I00'
const html = '<title>【一周联名事件】这一周，IP开始按周发货_腾讯新闻</title>' +
  '<meta name="author" content="旺旺碎山楂"><p class="media-meta"><span>2026-12-07 12:27</span></p>' +
  '<div class="rich_media_content"><h3><span>1｜Shake Shack × 泡泡玛特：五款挂饰</span></h3><p>联名套餐</p>' +
  '<h3>7｜12 月 1 日–5 日 《波可龙迷宫》× EVA：碇源堂登场</h3><p>第三次联动</p>' +
  '<h3>8｜12 月 4 日 洽洽 × 如鸢：五款礼盒</h3><p>线上首发</p><h3>点评</h3><p>评论</p></div>'
const parse = h => parseQQWeekly(h, url + '?ref=feed#old', '腾讯新闻·一周联名事件')
const rows = parse(html)
assert.deepEqual(rows.map(r => [r.brand, r.ip_name, r.snippet]), [
  ['Shake Shack', '泡泡玛特', '联名套餐'], ['波可龙迷宫', '新世纪福音战士', '第三次联动'], ['洽洽', '如鸢', '线上首发'],
])
assert.ok(rows.every(r => r.date === '2026-12-07' && r.url.startsWith(url + '#')))
assert.equal(new Set(rows.map(r => r.url)).size, 3)
assert.equal(parse(html.replace('8｜', '2｜'))[2].url, rows[2].url)
assert.equal(parse(html.replace('点评', '9｜洽洽 × 如鸢：重复')).length, 3)
for (const s of ['旺旺碎山楂', '一周联名事件', '2026-12-07']) assert.deepEqual(parse(html.replace(s, '')), [])
