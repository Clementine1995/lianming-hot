import assert from 'node:assert/strict'
import { statusFor, mergeHistory, verifiedAdditions } from '../guide/status.js'
import { verified as sources } from '../guide/verified.js'
import { detailLink, importFavorites, drawStamp, stampImages } from '../guide/info.js'
import { readFileSync, readdirSync } from 'node:fs'

// 成品库和详情、打包共用的邮票清单要逐张一致，避免漏掉新动作或重复收录。
const poseFiles = readdirSync(new URL('../guide/mascot-poses/',import.meta.url))
  .filter(file=>/^courier-.*\.png$/.test(file))
  .map(file=>'mascot-poses/'+file)
assert.deepEqual([...stampImages].sort(),poseFiles.sort())
for(const file of stampImages){
  const png=readFileSync(new URL('../guide/'+file,import.meta.url))
  assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a',file)
}
let previousStamp
for(let round=0;round<3;round++){
  const drawn=stampImages.map(()=>drawStamp())
  assert.notEqual(drawn[0],previousStamp)
  assert.deepEqual(new Set(drawn),new Set(stampImages))
  previousStamp=drawn.at(-1)
}

const today = '2026-12-15'
const supplements=verifiedAdditions([])
const grenge=supplements.find(x=>x.url==='https://www.grenge.co.jp/news/?p=2642')
assert.deepEqual(statusFor(grenge,today).events.map(e=>e.date),['2026-12-01','2026-12-27'])
assert.deepEqual(verifiedAdditions(supplements),[])
const another={...grenge,url:'https://example.org/different'}
assert.ok(verifiedAdditions([another]).some(x=>x.url===grenge.url))
assert.ok(!verifiedAdditions([{...another,verification:sources[grenge.url]}]).some(x=>x.url===grenge.url))
assert.equal(statusFor({...grenge,cloudId:8},today).events.length,0)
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
const pending = statusFor(old,today,waves.slice(0,2).map(([d,l])=>[d,l,'待核','pending']))
assert.equal(pending.timeline.length,2)
assert.equal(pending.events.length,0)
const tea={url:'https://m.163.com/dy/article/LE4P088S0519EGA0.html#d3'}
const party=statusFor(tea,'2026-12-21')
assert.deepEqual(party.events.map(e=>e.date.slice(5)),['12-14','12-14','12-18','12-20','12-21'])
assert.equal(party.next.label,'第二弹上新')
assert.match(party.next.scope,/贴纸/)
assert.equal(party.next.sources[1].url,tea.url)
assert.ok(party.events.every(e=>e.sources[0].url.includes('sina.cn/news/detail/')&&!e.final))
assert.equal(statusFor(tea,'2027-01-03').ended,false)
assert.equal(statusFor({...tea,cloudId:99},today).events.length,0)
assert.equal(statusFor({...tea,verification:{checkedAt:today,events:[]}},today).events.length,0)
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
assert.deepEqual(mergeHistory([{url:'a',guide:[]}],[{url:'a',local:{guide:[{text:'过期'}]}}])[0].guide,[])
assert.equal(mergeHistory([{url:'a',ip_name:'作品'}],[{url:'a',cloud:{brand:'作品'}}])[0].brand,'')
// 云端空证据或缺失证据时，禁用预览中的标题推断、首批节点和人工核验样本。
for(const x of [ride,official,{url:Object.keys(sources)[0]}]){
  assert.equal(statusFor({...x,cloudId:7},today).events.length,0)
  assert.equal(statusFor({...x,cloudId:7,verification:{checkedAt:'2020-01-01',events:[]}},today).events.length,0)
}
assert.equal(statusFor({...ride,cloudId:7,verification},today).events[0].label,'第二波上新')
const href='https://example.org/guide/?admin=1&preview=1&sharecode=public&cloud=1&id=8#private'
assert.equal(detailLink(href,42),'https://example.org/guide/?sharecode=public&id=42')
assert.equal(detailLink(href,0),'')
const legacy={favs:[2,'8','9','11'],favOrder:['8','2']}
const items=[{cloudId:2,url:'a'},{cloudId:8,url:'b'},{cloudId:9,url:'c'}]
const state={want:['d'],got:['c']}
assert.ok(importFavorites(state,legacy,items))
assert.deepEqual(state.want,['d','b','a'])
state.want.pop()
assert.equal(importFavorites(state,legacy,items),false)
assert.ok(importFavorites(state,legacy,[...items,{cloudId:11,url:'k'}]))
assert.deepEqual(state.want,['d','b','k'])
assert.deepEqual(legacy.favs,[2,'8','9','11'])
console.log('活动状态、云端隔离、分享链接与旧收藏回归通过')
