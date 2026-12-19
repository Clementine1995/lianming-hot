import assert from 'node:assert/strict'
import {articles} from '../guide/articles.js'
import {publicData} from '../guide/cloud.js'
import {validGuideFact,validPhoto,buyingGuide} from '../guide/info.js'
import {statusFor} from '../guide/status.js'
import {scopedGuide,sourcedEvent} from '../guide/published.js'
import {isJunkImgUrl} from '../src/imgcheck.js'

const fields=['id','url','title','brand','ip_name','pub_date','region']
const identity=a=>({...Object.fromEntries(fields.map(k=>[k,a[k]])),tier:'featured'})
const only=(x,keys)=>assert.deepEqual(Object.keys(x).filter(k=>!keys.includes(k)),[])
const view=(a,details=[],detailsAvailable=true,changes={})=>publicData({
  items:[{...identity(a),...changes}],details,detailsAvailable
}).items[0]
assert.equal(new Set(articles.map(x=>x.id)).size,articles.length)
assert.equal(new Set(articles.map(x=>x.url)).size,articles.length)
for (const a of articles) {
  only(a,[...fields,'revision','updated_at','guide','images','checked_at','events','omit'])
  for(const url of [a.url,...a.images||[]]){
    const u=new URL(url)
    assert.equal(u.protocol,'https:')
    assert.equal(u.search+u.username+u.password,'')
  }
  assert.ok(a.revision===null || Number.isInteger(a.revision)&&Number.isFinite(Date.parse(a.updated_at)))
  for(const f of a.guide||[]){
    only(f,['fields','text','source','url','date'])
    assert.ok(validGuideFact(a,f))
  }
  assert.ok(a.images?.every(u=>validPhoto(u)&&!isJunkImgUrl(u))??true)
  assert.ok(!a.images||a.images.length<=6&&new Set(a.images).size===a.images.length)
  for(const e of a.events||[])only(e,['label','date','scope','quote','kind'])
  const details=a.revision===null?[]:[{collab_id:a.id,state:'published',revision:a.revision,updated_at:a.updated_at}]
  const x=view(a,details)
  assert.equal(statusFor(x,'2026-12-19').events.length,a.events?.length||0)
  assert.deepEqual(x.guide,a.guide||[])
  assert.deepEqual(x.images,a.images||[])
  assert.equal(view(a,[],false).guide.length,0)
  assert.equal(view(a,[{collab_id:a.id,state:'withheld'}]).images.length,0)
  if(a.revision!==null) {
    assert.equal(view(a).guide.length,0)
    assert.equal(view(a,[{...details[0],revision:a.revision+1}]).images.length,0)
    assert.equal(view(a,[{...details[0],updated_at:'changed'}]).guide.length,0)
  }
}
assert.ok(isJunkImgUrl('https://img1.gamersky.com/a/small_202511251946547188.png'))
const a=articles.find(x=>x.revision===null && x.guide?.length && x.images?.length)
for(const key of [...fields,'tier']) {
  const row=view(a,[],true,{[key]:key==='id'?999999:key==='url'?a.url+'#d1':'changed'})
  assert.equal(row.guide.length+row.images.length,0)
}
const fresh={collab_id:a.id,state:'published',revision:1,images:['https://example.org/new.png'],
  guide:[{...a.guide[0],text:'新一批商品已经更新'}]}
assert.deepEqual(view(a,[fresh]).guide,fresh.guide)
assert.deepEqual(view(a,[fresh]).images,fresh.images)
assert.deepEqual(publicData({items:[],details:[],detailsAvailable:true}).items,[])
assert.equal(view(articles.find(x=>x.id===267)).omit,true)
const scla='https://www.scla.com.cn/Cn/Index/pageView/catid/18/id/'
const old=[{text:'相关周边商品已在圆谷官方线上商店「圆谷商店ONLINE」开启先行预约！'}]
assert.deepEqual(scopedGuide({url:scla+'4931/ip/18.html'},old,[
  {label:'先行预约截止',date:'2026-12-13',kind:'end'}]),[])
const prices=['▪红凯 小玩偶挂件｜1200 日元（含税）','▪欧布奥特曼 擦手巾｜1320 日元（含税）']
const facts=scopedGuide({url:scla+'4930/ip/18.html'},prices.map(text=>({text,fields:['商品','价格']})),[])
assert.deepEqual(buyingGuide({facts}).map(r=>r[0]),['线上店','门店限定'])
assert.deepEqual(sourcedEvent(a,{url:'https://example.org/news'}).sources,[{name:'日期来源',url:'https://example.org/news'}])
console.log('公开图文、云端优先、撤回、分组及来源校验通过')
