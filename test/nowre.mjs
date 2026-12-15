import assert from 'node:assert/strict'
import { parseNowre } from '../src/nowre.js'

const item = (id, title, tag, slug = 'item') => `<item>
  <title>${title}</title><link>https://nowre.com/fashion/${id}/${slug}/</link>
  <guid isPermaLink="false">https://nowre.com/?p=${id}</guid>
  <category>时尚</category><category><![CDATA[${tag}]]></category>
  <pubDate>Mon, 14 Dec 2026 17:12:00 +0000</pubDate>
  <description><![CDATA[仅限日本发售。]]></description>
</item>`
const oakley = item(1086304, 'Oakley x Kiko Kostadinov Terraforma 限量版即将发售', 'Kiko Kostadinov')
const entries = [
  oakley, oakley.replace('/item/', '/changed-slug/'), oakley.replace('nowre.com/fashion', 'example.org/fashion'),
  oakley.replace('p=1086304', 'p=22'), oakley.replace('14 Dec 2026', 'invalid'),
  item(2, 'PALACE X THE NORTH FACE Purple Label 全新联名系列发布', 'THE NORTH FACE PURPLE LABEL'),
  item(3, 'Our Legacy WORK SHOP 携手瑞士百年品牌 SIGG 推出联名水壶', 'SIGG'),
  item(4, 'KITH 携手 Marvel 推出 Doctor Doom 联名系列', 'Marvel / 漫威').replace('仅限日本', '中国内地'),
  item(5, 'BAPE® × LISA 联名系列正式发布', 'Lisa'),
  item(6, 'Chrome Hearts 推出全新硅胶吊坠系列', 'Chrome Hearts'),
  item(7, '品牌 × 无关词 限量款', '另一个名字'),
  item(8, '多方 × 品牌 × 第三方 联名', '品牌'),
]
const parse = list => parseNowre(`<rss><channel>${list.join('')}</channel></rss>`, 'NOWRE')
const rows = parse(entries)
assert.deepEqual(rows.map(x => [x.brand, x.ip_name]), [
  ['Oakley', 'Kiko Kostadinov'], ['PALACE', 'THE NORTH FACE Purple Label'],
  ['Our Legacy WORK SHOP', 'SIGG'], ['KITH', 'Marvel'], ['BAPE®', 'LISA'],
])
assert.equal(rows[0].date, '2026-12-15')
assert.equal(rows[0].url, 'https://nowre.com/fashion/1086304/item/')
assert.equal(rows[0].region, 'overseas')
assert.equal(rows[3].region, 'cn')
assert.match(rows[0].title, / × /)
assert.equal(rows[0].snippet, '仅限日本发售。')
assert.deepEqual(parse(entries.slice(2, 5)), [])
console.log('NOWRE RSS 解析、上海日期、实体边界与重复过滤通过')
