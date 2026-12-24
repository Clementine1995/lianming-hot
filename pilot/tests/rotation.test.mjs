import test from 'node:test'
import assert from 'node:assert/strict'
import {execute} from '../daily.mjs'
import {discover} from '../discover.mjs'
import {priorRotation,deferredReason} from '../rotation.mjs'
import {hash} from '../store.mjs'

const start='2026-12-21'
const url=n=>'https://socialbeta.com/campaign/'+n
const title='灯塔咖啡 × 《星屿邮局》联名礼盒'
const event='灯塔咖啡今日官宣携手《星屿邮局》，在上海门店推出联名陶瓷杯。'
const list=(n,t=title)=>'<li><div class="tit"><a href="'+url(n)+'">'+t+
  '</a></div><span class="date">'+start+'</span></li>'
const page=(body='没有发布依据。')=>'<title>'+title+'｜SocialBeta</title><div class="info_cam">'+start+
  '</div><div class="cont_cam"><div class="content">'+body+'</div></div>'
const memory=()=>{
  const data=new Map()
  return {data,read:(k,d)=>structuredClone(data.get(k)??d),save:(k,v)=>data.set(k,JSON.parse(JSON.stringify(v)))}
}
function mock() {
  const storage=memory(),reads=[]
  const pages=new Map()
  const state={list:'',storage,pages,reads,shift:false}
  const get=(b,name)=>storage.read('daily/'+b+'/'+name+'.json')
  const run=async (day,suffix,...extra)=>{
    const date='2026-12-'+day,batch=date+'-'+suffix
    const clock=()=>Date.parse(date+'T13:10:00Z')+(state.shift?86400000:0)
    const read=async u=>{
      if (u==='https://socialbeta.com/campaign') return state.list
      const id=Number(u.split('/').at(-1))
      reads.push(id)
      if (state.stopAt===id) state.shift=true
      const html=pages.get(id)
      if (html===false) throw Error('故障')
      return html??page()
    }
    const options={clock,storage,collect:o=>discover({...o,read,delayMs:0})}
    const status=await execute(['--scan','--sources','socialbeta-index','--batch',batch,...extra],options)
    return {status,raw:get(batch,'raw'),coverage:get(batch,'discovery'),options,batch}
  }
  return Object.assign(state,{run})
}

test('实际入口不传限额时连续分组，开关关闭不读存量，已有主链和关联链不会挤掉新稿',async()=>{
  const m=mock()
  const old={id:1,url:url(1),also_urls:[url(2)],title,pub_date:start,brand:'灯塔咖啡',ip_name:'星屿邮局',
    region:'cn',tier:'archive',source:'SocialBeta',category:'toy',brand_track:null,collab_type:'collab',
    fingerprint:'bi:灯塔咖啡|星屿邮局|2026-12',completeness:5,product:null,start_date:null,end_date:null,
    phase:null,date_source:null,image_url:null,also_sources:null,created_at:start+'T00:00:00Z',
    region_scope:null,cities:null,channels:null,last_verified_at:null}
  m.storage.save('site.json',{local:true,items:[old],details:[],detailsAvailable:true,readAt:start+'T01:00:00Z'})
  m.list=Array.from({length:209},(_,i)=>list(i+1)).join('')
  const {status,raw}=await m.run(21,'many')
  assert.deepEqual(status.chunks.map(x=>x.read),[100,100,7])
  assert.equal(status.gapReads,0)
  assert.equal(status.deferred,0)
  assert.equal(raw.items.length,207)
  assert.equal(new Set(m.reads).size,207)
  assert.deepEqual(m.reads.slice(0,2),[3,4])
  const closed=await m.run(22,'off','--include-gaps')
  assert.equal(closed.status.includeGaps,false)
  assert.equal(closed.status.noNewCandidates,true)
  assert.equal(closed.status.rotation.unchanged,207)
  assert.equal(closed.status.received,0)
  const idle=await execute(['--plan','--batch',closed.batch,'--no-images'],closed.options)
  assert.deepEqual([idle.planned,idle.calls,idle.targets],[0,0,0])
  m.storage.save('deepseek.json',{collect:true})
  const on=await m.run(22,'on','--include-gaps')
  assert.equal(on.status.gapReads,1)
  assert.equal(on.status.calls,0)
  assert.equal(on.raw.items[0].url,url(1))
  assert.equal(m.storage.data.has('ledger.json'),false)
})

test('跨信源重复按主链接识别，同一文章换栏目不重读，日期或标题变化可重查',async()=>{
  const storage=memory(),reads=[]
  const scan=(day,sourceIds,listing)=> {
    const now=Date.parse('2026-12-'+day+'T11:00:00Z')
    return execute(['--scan','--batch','2026-12-'+day+'-mixed','--sources',sourceIds],{
      storage,clock:()=>now,collect:opts=>discover({...opts,delayMs:0,read:async u=>{
        if (u===url(1)) { reads.push(day);return page() }
        return listing
      }})
    })
  }
  assert.equal((await scan(21,'socialbeta-index',list(1))).received,1)
  assert.equal((await scan(22,'socialbeta-cross',list(1))).rotation.unchanged,1)
  assert.equal((await scan(23,'socialbeta-cross',list(1).replace(start,'2026-12-22'))).rotation.changed,1)
  assert.deepEqual(reads,[21,23])
})

test('限额结束后未读优先，掉榜媒体只用重新取得的详情，失败下轮重试，已读摘要不泄露正文',async()=>{
  const m=mock()
  m.list=list(1)+list(2)+list(3)
  const first=await m.run(21,'one','--limit','1')
  assert.equal(first.status.deferred,2)
  assert.deepEqual(m.reads,[1])
  const progress=m.storage.read('rotation-local.json')
  assert.doesNotMatch(JSON.stringify(progress),/发布依据|灯塔咖啡/)
  m.list=list(1)+list(4)+list(3)
  m.pages.set(3,false)
  const next=await m.run(22,'two','--limit','2')
  assert.deepEqual(m.reads.slice(1).sort(),[2,3])
  assert.equal(next.status.rotation.resumed,2)
  assert.equal(next.status.rotation.retry,1)
  assert.equal(next.status.rotation.unchanged,1)
  assert.equal(next.status.complete,1)
  assert.equal(next.status.deferred,1)
  m.pages.delete(3)
  const third=await m.run(23,'three')
  assert.equal(third.status.rotation.retried,1)
  assert.equal(third.status.rotation.resumed,1)
  assert.deepEqual(m.reads.slice(3),[4,3])
  assert.equal(m.storage.read('rotation-local.json').waiting.length,0)
  m.pages.set(1,page('正文内部有变化。'))
  const fourth=await m.run(24,'four')
  assert.equal(fourth.status.rotation.bodyChanged,1)
  assert.equal(fourth.status.received,1)
  m.list=list(1,title+'新版')
  const fifth=await m.run(25,'five')
  assert.equal(fifth.status.rotation.changed,1)
  assert.equal(fifth.status.received,1)
})

test('超过一百篇可显式限量，跨日中断只保留进度，重新核实未写入的可审稿',async()=>{
  const m=mock()
  m.list=Array.from({length:105},(_,i)=>list(i+1)).join('')
  m.pages.set(12,page(event))
  m.stopAt=101
  await assert.rejects(m.run(21,'broken','--limit','102'),/跨日/)
  assert.equal(m.storage.data.has('daily/'+start+'-broken/scan.json'),false)
  assert.equal(m.storage.read('rotation-local.json').waiting.length,6)
  m.stopAt=null
  m.shift=false
  m.reads.length=0
  const {status,raw}=await m.run(22,'resume')
  assert.deepEqual(m.reads,[101,102,103,104,105,12])
  assert.equal(status.rotation.unchanged,99)
  assert.equal(raw.items.every(x=>x.checkedAt.startsWith('2026-12-22')),true)
  await assert.rejects(m.run(22,'invalid','--limit','0'),/正整数/)
})

test('迁移仅使用匹配的旧正式批次，只保留续读链接和版本，旧审批、试跑及外部导入均不沿用',()=>{
  const storage=memory()
  const name='rotation-managed-active.json'
  storage.save(name,{day:start,urls:[url(1),url(2)]})
  const batches=['daily210000','trial210001','daily210002','daily210003'].map(s=>start+'-'+s)
  storage.listDaily=()=>batches
  for (const [i,batch] of batches.entries()) {
    const path='daily/'+batch+'/'
    const raw={batch,items:[{url:url(1),title,date:start,body:event},{url:url(2),sourceId:'socialbeta-index',unavailable:true}]}
    const before={items:[]}
    const scan={native:i!==2,batch,local:false,source:i===3?'invalid':hash({before,raw})}
    const queue=[{url:url(1),stage:'new',reason:'材料不足'}]
    const discovery={pending:[{url:url(30+i),sourceId:'socialbeta-index',title,reason:deferredReason},
      {url:url(9),sourceId:'socialbeta-index',reason:'旧报道'}]}
    for(const [k,v] of Object.entries({raw,before,scan,queue,discovery})) storage.save(path+k+'.json',v)
  }
  const result=priorRotation(storage,name,'2026-12-22')
  assert.deepEqual(result.waiting.map(x=>x.url),[url(30),url(2)])
  assert.deepEqual(result.seen.map(x=>x.url),[url(1)])
  assert.doesNotMatch(JSON.stringify(result),/灯塔咖啡|材料不足/)
})

test('待办不能指定任意站点、冒用品牌身份、复活过期项或绕过本次标题拦截',async()=>{
  const m=mock()
  m.list=list(1,'网传灯塔咖啡联名星屿邮局')
  const pending=(u,sourceId='socialbeta-index',since=start)=>({url:u,sourceId,since})
  m.storage.save('rotation-local.json',{version:2,day:start,urls:[],waiting:[
    pending(url(1)),pending('https://127.0.0.1/a'),pending(url(3)+'?token=test'),pending(url(4),undefined,'2025-12-20'),
    pending('https://www.sina.cn/news/detail/1234567890123456.html','brand-posts'),pending(url(6),'nowre'),
    pending(url(7)),pending(url(8))]})
  m.pages.set(7,'<div class="content">'+event+'</div>')
  m.pages.set(8,page(event).replace(start,'2025-01-01'))
  const {raw}=await m.run(22,'safe')
  assert.deepEqual(m.reads,[7,8])
  assert.ok(raw.items.every(x=>x.unavailable))
  assert.ok(m.storage.read('rotation-local.json').waiting.some(x=>x.sourceId==='nowre'))
})
