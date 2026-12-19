import assert from 'node:assert/strict'
import { applyCalendarEvidence } from '../guide/calendar-evidence.js'

const row = (url, id, verification) => ({
  id, url, title:'测试联名', brand:'品牌', ip_name:'IP', region:'cn',
  pub_date:'2026-12-01', tier:'archive', verification
})

const c = 'https://m.163.com/dy/article/LDI49KGO0519EGA0.html#d9'
const blocked = 'https://socialbeta.com/campaign/29186'
const source = {name:'测试来源',url:'https://example.com/source'}
const rows = applyCalendarEvidence([
  row(c,469,{checkedAt:'2026-12-19T00:00:00Z',events:[]}),
  row(blocked,478,{checkedAt:'2026-12-19T00:00:00Z',events:[]}),
  row('https://www.gamersky.com/news/202611/2255344.shtml',70),
  row('https://example.com/with-event',99,{events:[{date:'2026-12-18',label:'已有节点',scope:'范围',kind:'start',quote:'已有引文',sources:[source]}]})
])

const coco = rows.find(x=>x.id===469)
assert.ok(coco.calendarEvents.some(e=>e[0]==='2026-12-05'))
assert.ok(coco.calendarEvents.some(e=>e[0]==='2026-12-18'))
assert.equal(rows.some(x=>x.id===478 && x.calendarEvents),false)
const pizza = rows.find(x=>x.id===70)
assert.ok(pizza.calendarEvents.some(e=>e[0]==='2026-12-01'))
assert.equal(rows.find(x=>x.id===99).calendarEvents,undefined)
const grenge = rows.find(x=>x.calendarOnly && x.url.includes('grenge.co.jp'))
assert.ok(grenge)
assert.equal(grenge.calendarEvents.length,2)
assert.equal(grenge.tier,undefined)
console.log('日历公开核验白名单、撤回保护与独立条目通过')
