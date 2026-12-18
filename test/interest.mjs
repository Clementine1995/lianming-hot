import assert from 'node:assert/strict'
import {buildInterest, recommendations} from '../guide/interest.js'
import {statusFor} from '../guide/status.js'

const today = '2026-12-18'
const row = (n, extra={}) => ({url:'https://media'+n+'.example/a', title:'联名报道'+n,
  brand:'示例品牌',ip_name:'作品甲',date:today,region:'cn',...extra})
const current = row(1), other = row(2)
const signal = (list,state,picks) => buildInterest(list,today,state,picks).get(list[0].url)
const solo = signal([current])
assert.equal(solo.hot,false)
const cross = signal([current,other])
assert.equal(cross.sources,2)
assert.equal(cross.growth,2)
assert.ok(cross.hot && cross.heat>solo.heat)
const slow = signal([current,{...other,date:'2026-12-11'}])
assert.equal(slow.growth,0)
assert.ok(!slow.hot && slow.heat<cross.heat)
for (const extra of [
  {url:'https://mobile.media1.example/b'}, {title:'联 名，报道1！'}, {title:'转载：示例品牌合作'},
  {region:'overseas'}, {date:'2026-12-04'}, {date:'2026-12-19'}, {date:null}, {date:'2026-02-30'},
  {changedAt:today}, {url:'not a URL'}
]) assert.equal(signal([current,row(2,extra)]).sources,1, JSON.stringify(extra))
const snippet = '这是一篇来自同一篇文章的完整摘录，换标题后不能拿来重复计算报道数量'
assert.equal(signal([{...current,snippet},{...other,snippet}]).sources,1)
const linked = {...current,also_urls:[other.url],also_sources:['另一个入口']}
assert.equal(signal([linked]).sources,1)
assert.deepEqual(signal([{...linked,dateReports:[other,other]},other]),cross)
assert.deepEqual(signal([{...linked,dateReports:[other]}]),cross)
const partners = signal([current,row(2,{brand:'另一品牌'}),row(3,{ip_name:'另一作品'})])
assert.equal(partners.ipPartners,2)
assert.equal(partners.brandPartners,2)
assert.ok(partners.heat>solo.heat && !partners.hot)

const start = date => ({date,kind:'start',label:'上新',scope:'商品',quote:'商品确认上新'})
const events = (...events) => ({verification:{checkedAt:today,events}})
const first = start('2026-12-14'), next = start('2026-12-22')
const wave = row(3,events(first,next))
assert.ok(signal([wave]).soon && signal([wave]).hot)
assert.equal(signal([row(3,events(first,{...next,kind:'pending'}))]).soon,false)
assert.equal(signal([row(3,{start_date:today,end_date:today})]).soon,false)
assert.equal(signal([row(3,{date:'2026-12-01',...events(first,next)})]).hot,false)
assert.equal(signal([row(3,{date:null,...events(first,next)})]).hot,false)
for (const x of [
  row(3,events({...first,kind:'final'})), row(3,{date:'2026-09-12'}),
  row(3,{date:'2026-12-20'}), row(3,{date:''}), row(3,{changedAt:today})
]) {
  const r = signal([x,other],{follow:[x.ip_name],want:[x.url]},[x])
  assert.ok(!r.hot && !r.heat && !r.score)
}

const list = [current,row(3,{brand:'另一品牌'}),row(4,{ip_name:'另一作品'})]
const base = signal(list)
for (const state of [{follow:['作品甲']},{want:[list[1].url]},{got:[list[2].url]}]) {
  const personalized = signal(list,state)
  assert.ok(personalized.score>base.score)
  assert.equal(personalized.hot,base.hot)
  assert.equal(personalized.heat,base.heat)
}
assert.ok(signal([current],{},[current]).score>solo.score)
const unseen = row(10,{ip_name:'全新作品',brand:'全新品牌'})
const items = [current,other,wave,unseen].map(x=>({...x,status:statusFor(x,today)}))
const before = structuredClone(items)
const interest = buildInterest(items,today)
const sorted = recommendations(items,interest)
assert.equal(sorted[0].url,wave.url)
assert.ok(sorted.indexOf(items[3])<3)
assert.deepEqual(items,before)
assert.deepEqual(recommendations([...items].reverse(),interest),sorted)
// 发现页国内联名优先；关注页仍按临近节点，历史记录仍沉底。
const markets = [row(20,{region:'overseas',...events(next)}),row(21,{region:'unknown'}),
  row(22,{title:'国内单城抽签限定'}),row(23,{date:'2026-09-12'})]
  .map(x=>({...x,status:statusFor(x,today)}))
const marketInterest = buildInterest(markets,today)
assert.deepEqual(recommendations(markets,marketInterest,true),[markets[2],markets[1],markets[0],markets[3]])
assert.equal(recommendations(markets,marketInterest)[0],markets[0])
assert.deepEqual([...buildInterest(items,today)].map(([,r])=>r.heat),[...interest].map(([,r])=>r.heat))
assert.ok([...buildInterest(items.map(({status,...x})=>x),'2027-03-01').values()].every(r=>!r.heat))
console.log('动态推荐：独立来源、周增速、伙伴、临近节点、时效、兴趣、精选及新 IP 通过')
