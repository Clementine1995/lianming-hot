import assert from 'node:assert/strict'
import { statusFor, mergeHistory } from '../guide/status.js'
import { verified as sources } from '../guide/verified.js'

const today = '2026-12-15'
const old = {url:'old',date:'2026-10-30',start_date:'2026-10-30',phase:'upcoming'}
assert.equal(statusFor(old,today).old,true)
assert.equal(statusFor(old,today).ended,false)
assert.equal(statusFor(old,today).text,'10.30 报道')
assert.equal(statusFor({...old,date:'2026-10-31'},today).old,false)
assert.equal(statusFor({...old,end_date:'2026-12-01'},today).events.length,0)
const waves = [['2026-12-14','第一波'],['2026-12-21','第二波'],['2026-12-30','赠品截止','','end']]
assert.equal(statusFor(old,today,waves).text,'12.21 第二波')
assert.equal(statusFor(old,'2026-12-21',waves).text,'今日 第二波')
assert.equal(statusFor(old,'2027-01-01',waves).ended,false)
const pending = statusFor({url:'https://m.163.com/dy/article/LE4P088S0519EGA0.html#d3'},today)
assert.equal(pending.timeline.length,2)
assert.equal(pending.events.length,0)
const news = 'https://www.gamersky.com/news/202612/'
const ride = {url:news+'2266613.shtml'}
assert.equal(statusFor(ride,'2026-12-31').ended,false)
assert.equal(statusFor(ride,'2027-01-01').ended,true)
assert.equal(statusFor({url:news+'2265891.shtml'},today).text,'12.31 抽奖截止')
const official = {url:'https://www.scla.com.cn/Cn/Index/pageView/catid/18/id/4912/ip/13.html',
  title:'一番赏 2026年12月5日发售！',start_date:'2026-12-05',date_source:'标题年月日+开售动词'}
assert.equal(statusFor(official,today).events.length,1)
assert.equal(statusFor(official,today).events[0].kind,'start')
assert.equal(statusFor({...official,title:official.title+'延期'},today).events.length,0)
assert.equal(statusFor({...official,url:'other'},today).events.length,0)
const joined = mergeHistory([old],[{cloud:{...old,phase:'live'}},{cloud:{url:'extra',pub_date:today}}])
assert.equal(joined.length,2)
assert.equal(joined[0].phase,'upcoming')
assert.equal(joined[1].date,today)
const event = {date:today,label:'第二波上新',kind:'start',quote:'12月15日第二波上线',scope:'仅限门店'}
const verification = {checkedAt:today,events:[event,{...event,date:'2026-02-30'},{...event,quote:''}]}
const verified = mergeHistory([old],[{url:old.url,verification}])[0]
assert.equal(statusFor(verified,today).events.length,1)
assert.equal(statusFor(verified,today).text,'今日 第二波上新')
for(const [url,v] of Object.entries(sources)){
  assert.equal(statusFor({url},today).timeline.length,v.events.length,url)
  assert.equal(statusFor({url,changedAt:'2099-01-01'},today).events.length,0,url)
}
const [saved]=mergeHistory([{url:'a',ip_name:'作品',brand:'',images:[]}],[{
  url:'a',cloud:{ip_name:'作品',brand:'品牌',image_url:'https://example.com/a.jpg'},
  local:{guide:[{text:'原文'}]}
}])
assert.equal(saved.brand,'品牌')
assert.equal(saved.image_url,'https://example.com/a.jpg')
assert.equal(saved.guide[0].text,'原文')
assert.equal(mergeHistory([{url:'a',ip_name:'作品'}],[{url:'a',cloud:{brand:'作品'}}])[0].brand,'')
console.log('活动状态回归通过')
