import assert from 'node:assert/strict'
import { isCollab, nearbyPair, parseScla } from '../src/collect.js'

assert.equal(isCollab('lululemon计划退出鞋类业务,ABG拟300亿美元IPO,《流浪地球3》首支...'), false)
assert.equal(isCollab('知名IP推出限定礼盒'), true)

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
console.log('新创华品牌动态、频道校验和跨源别名匹配通过')
