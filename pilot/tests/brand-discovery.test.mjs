import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {discover,assemble} from '../discover.mjs'
import {execute} from '../daily.mjs'
import {prepareRun} from '../pipeline.mjs'
import {allowed} from '../intake.mjs'

// 只用合成帖子。引用当前配置以确保测试经过正式账号映射与日采入口。
const {sources}=JSON.parse(readFileSync(new URL('../../sources.json',import.meta.url)))
const source=sources.find(s=>s.id==='brand-posts')
const brand=source.accounts.find(a=>a.role==='brand')
const channel=source.accounts.find(a=>a.role==='channel')
// 指定账号统一 7 日发现窗口：夹具日期须落在窗口内（基准日 2026-12-20 的前 6 天起）。
const time='2026-12-19 19:00',now=Date.parse('2026-12-20T13:00:00Z'),batch='2026-12-20-offline'
const before={local:true,items:[],details:[],detailsAvailable:true,readAt:new Date(now).toISOString()}
const options={now,batch,before,delayMs:0,clock:()=>now}
// 夹具编号按微博 MID 编码生成，与列表/详情显示的发布时间自洽。
const midFor=salt=>String(((BigInt(Math.floor(Date.parse(time.replace(' ','T')+':00+08:00')/1000))-515483462n)<<22n)+
  BigInt(123+salt))
const link=i=>'https://www.sina.cn/news/detail/'+midFor(i)+'.html'
const profile=a=>'https://www.sina.cn/media/'+a.id
const body=brand.brand+' × 《星屿小镇》系列毛绒公仔在上海门店正式发售'
function list(a,posts) {
  return '<div class="shell"><div class="profile"><i class="verify blue-v"></i>'+
    '<div class="name-row"><span class="name">'+a.name+'</span></div><div class="tags"><span>'+a.cert+'</span></div></div>'+
    '<div class="feed">'+posts.map(([i,text])=>'<a class="post-link" href="'+new URL(link(i)).pathname+'">'+
      '<article class="post"><div class="post-head"><i class="ava-verify blue-v"></i><div class="meta">'+
      '<div class="uname">'+a.name+'</div><div class="time">'+time+'</div></div></div>'+
      '<div class="post-text">'+text+'</div></article></a>').join('')+'</div></div>'
}
function detail(a,i,text) {
  const url=link(i),meta={'@type':'NewsArticle',url,datePublished:time,mainEntityOfPage:{'@id':url},
    author:{url:'https://weibo.com/u/'+a.id,name:a.name}}
  return '<head><link rel="canonical" href="'+url+'"><script type="application/ld+json">'+JSON.stringify(meta)+'</script></head>'+
    '<div class="main-content"><div class="user-info"><i class="verified-badge blue-v"></i>'+
    '<div class="username"><span>'+a.name+'</span></div><div class="user-meta"><span class="pub-time">'+time.slice(2)+
    '</span>微博认证：'+a.cert+'</div></div><div class="article-content"><p>'+text+'</p></div></div>'
}
function from(posts) {
  const pages=new Map()
  for (const [account,rows] of posts) {
    pages.set(profile(account),list(account,rows))
    for (const [i,text] of rows) pages.set(link(i),detail(account,i,text))
  }
  return async url=>{
    if (!pages.has(url)) throw Error('未提供离线样本')
    return pages.get(url)
  }
}

test('品牌动态独立于通用搜索。授权新品能被发现，渠道、缺证和外部导入不能签发',async()=>{
  const read=from([[brand,[[1,body],[2,'官宣 | 星屿小镇系列毛绒挂件，线上发售']]], [channel,[[3,body]]]])
  const {raw,coverage}=await discover({...options,sourceIds:[source.id],read})
  assert.equal(coverage.complete,3)
  assert.equal(coverage.stats[0].failures.length,source.accounts.length-2)
  assert.equal(allowed(link(1)),false)
  const {queue,admission,review}=await prepareRun({raw,before,native:true,now})
  assert.deepEqual(admission.items.map(x=>x.base.url),[link(1)])
  assert.equal(admission.items[0].base.ip_name,'星屿小镇')
  assert.equal(admission.items[0].base.start_date,null)
  // 召回优先：缺封面不再降级 archive。
  assert.equal(admission.items[0].base.tier,'featured')
  assert.ok(queue.find(x=>x.url===link(2)).reason)
  assert.ok(queue.find(x=>x.url===link(3)).reason)
  assert.equal(review.coverage.selected,0)
  assert.equal((await prepareRun({raw,before,now})).admission.items.length,0)
  const changed=structuredClone(raw)
  changed.items.find(x=>x.url===link(1)).cert='同名代理公司'
  assert.equal((await prepareRun({raw:changed,before,native:true,now})).admission.items.length,0)
  const row=queue.find(x=>x.url===link(1))
  assert.throws(()=>assemble(raw,before,{batch,items:[{url:row.url,version:row.version,
    official:{url:row.url}}]},now),/手填/)
})

test('跨档：当天媒体稿优先于旧账号帖，账号帖让位不占名额',async()=>{
  const posts=[[1,body],[2,body],[3,body],[4,body],[5,body]]
  const pages=from([[brand,posts],[channel,[[6,body]]]])
  const social=sources.find(x=>x.id==='socialbeta-index')
  const listHtml=Array.from({length:12},(_,i)=>'<li><div class="tit"><a href="https://socialbeta.com/campaign/'+
    (901+i)+'">海风 × 《月光邮局》联名礼盒</a></div><span class="date">2026-12-20</span></li>').join('')
  const read=async url=>url===social.url?listHtml:pages(url)
  const result=await discover({...options,read,sources:[social,source],limit:8})
  assert.equal(result.raw.items.length,8)
  // 12-20 媒体稿为 P1（当天），12-11 账号帖为 P2（9 天前）：跨档当天稿优先，账号帖让位。
  assert.equal(result.raw.items.filter(x=>x.sourceId===source.id).length,0)
  assert.ok(result.raw.items.every(x=>x.sourceId===social.id))
})

test('同档账号帖按账号轮转，各账号轮流取一篇',async()=>{
  const posts=[[1,body],[2,body],[3,body],[4,body],[5,body]]
  const pages=from([[brand,posts],[channel,[[6,body]]]])
  const result=await discover({...options,read:pages,sourceIds:[source.id],limit:2})
  const got=result.raw.items.map(x=>x.accountId)
  assert.equal(new Set(got).size,2,'两个账号各读一篇')
  assert.deepEqual(new Set(got),new Set([brand.id,channel.id]))
})

test('账号相同正文跨日让位给未读或已改帖',async()=>{
  const posts=[[1,body],[2,body],[3,body],[4,body],[5,body]]
  const pages=from([[brand,posts],[channel,[[6,body]]]])
  const data=new Map(),storage={save:(k,v)=>data.set(k,structuredClone(v)),read:(k,d)=>structuredClone(data.get(k)??d)}
  const scan=async (suffix,offset,pages)=>execute(['--scan','--batch',suffix,'--sources',source.id,'--limit','1'],
    {storage,clock:()=>now+offset,collect:opts=>discover({...opts,read:pages,delayMs:0})})
  const a=await scan(batch,0,pages)
  assert.equal(a.brandPosts.read,1)
  const get=b=>data.get('daily/'+b+'/raw.json').items[0].url
  const next='2026-12-21-repeat'
  await scan(next,86400000,pages)
  assert.notEqual(get(batch),get(next))
  const third='2026-12-22-updated'
  await scan(third,2*86400000,from([[brand,[[1,body+'！'],[2,body],[3,body]]]]))
  assert.equal(get(third),link(1))
})
