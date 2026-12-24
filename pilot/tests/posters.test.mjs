import test from 'node:test'
import assert from 'node:assert/strict'
import {discover,assemble} from '../discover.mjs'
import {inspectNotice} from '../posters.mjs'
import {prepareCovers} from '../covers.mjs'
import {applyLocalBase,qualify} from '../pipeline.mjs'
import {select} from '../intake.mjs'
import {execute} from '../daily.mjs'
import {collectionSummary} from '../report.mjs'

const date='2026-12-20',batch=date+'-notices',now=Date.parse(date+'T01:00:00Z')
const before={local:true,readAt:new Date(now).toISOString(),items:[],details:[],detailsAvailable:true}
const site='https://www.scla.com.cn'
const url=site+'/Cn/Index/pageView/catid/16/id/1/ip/7.html'
const card=site+'/Public/Uploads/uploadfile/images/20261220/1.png'
const image=site+'/Public/Uploads/ueditor/upload/image/20261220/2.jpg'
const title='新雨茶馆 × 风灯邮局 联名陶瓷杯正式上线'
const header='<div class="l_dtzw"><div class="l_dong">'+title+'</div><div class="l_donga">2026年12月20日</div></div>'
const html=header+'<div class="l_bianjqbox"><img src="'+image+'"></div>'
const tile='<a href="'+url+'"><img src="'+card+'"><div class="l_wena">'+title+'</div><div class="l_wenb">'+date+'</div></a>'
const source={id:'scla-news',name:'新创华·品牌动态',type:'scla-news',ips:[{id:7,name:'风灯邮局'}],
  urlTemplate:site+'/Cn/Index/listView/catid/16/ip/{ip}.html'}
const imageDigest=async u=>u===card?'a'.repeat(64):u===image?'b'.repeat(64):false
const images={imageDigest,fetchHtml:async()=>html,retries:0}
const scan=(page=html,list=tile,ocr='新品上市',options={})=>discover({...options,before,now,batch,
  sources:[source],delayMs:0,clock:()=>now,read:async u=>u===url?page:list,
  inspectPoster:notice=>inspectNotice(notice,async u=>({sha256:await imageDigest(u)}),async()=>ocr)})
async function plan(raw,opts=images,native=true) {
  const {pool}=assemble(raw,before,null,now,{native})
  const result=await prepareCovers(pool,before,now,opts)
  return qualify(result.pool,before,now)
}

test('官方列表与图片公告相符可自动新增，图文不伪装正文，不生成价格、日历或付费请求',async()=>{
  const {raw,coverage}=await scan()
  assert.deepEqual([coverage.complete,coverage.posters],[0,1])
  const summary=collectionSummary(batch,{'raw.json':raw,'discovery.json':coverage},{now})
  assert.equal(summary.read.imageOnly,1)
  assert.equal(summary.experience.noticeOnly,1)
  const {admission,input,calendar}=await plan(raw)
  assert.equal(admission.items.length,1)
  const {base}=admission.items[0]
  assert.equal(base.image_url,card)
  assert.equal(base.start_date,null)
  assert.equal(calendar.items.length,0)
  assert.equal(select(input,date,now).docs.length,0)
  assert.equal(raw.items[0].body,'')
  const {after}=applyLocalBase(before,admission,now)
  assert.equal(after.items.length,1)
  const again=qualify((await prepareCovers(assemble(raw,before,null,now,{native:true}).pool,before,now,images)).pool,after,now)
  assert.equal(again.admission.items.length,0)
})

test('数字装扮公告进普通报道，不误报为游戏内联动',async()=>{
  const digital=s=>s.replace('陶瓷杯','数字装扮')
  const {raw}=await scan(digital(html),digital(tile))
  const {admission}=await plan(raw,{...images,fetchHtml:async()=>digital(html)})
  const [entry]=admission.items
  // 召回优先：纯虚拟/数字装扮也收，不再降级 archive。
  assert.equal(entry.base.tier,'featured')
  assert.deepEqual(entry.reason,[])
})

test('伪造导入、改文、未官宣、过期、海报变更和重复封面均不通过',async()=>{
  const {raw}=await scan()
  assert.equal((await plan(raw,images,false)).admission.items.length,0)
  for (const opts of [{offline:true},{fetchHtml:async()=>html.replace(title,'新稿')},
    {imageDigest:async u=>u===card?'c'.repeat(64):imageDigest(u)},
    {imageDigest:async u=>u===image?'c'.repeat(64):imageDigest(u)}]){
    assert.equal((await plan(raw,{...images,...opts})).admission.items.length,0)
  }
  for (const result of [await scan(html.replace(title,'另一场')),await scan(html,tile,'联名已结束'),await scan(html,tile,''),
    await scan(html,tile.replace(card,'https://example.org/cover.png')),
    await scan(html.replace('正式上线','敬请期待'),tile.replace('正式上线','敬请期待')),
    await scan(html.replace('12月20','11月01'),tile.replace(date,'2026-11-01')),
    await scan(html,tile+tile.replace('/id/1','/id/2'))]){
    assert.equal((await plan(result.raw)).admission.items.length,0)
  }
})

test('纯图片公告可冻结重放，重复执行不重取图片或产生二次写入',async()=>{
  const files=new Map()
  const storage={save:(k,v)=>files.set(k,JSON.parse(JSON.stringify(v))),read:(k,d)=>structuredClone(files.get(k)??d)}
  const run=mode=>execute(['--'+mode,'--batch',batch],{storage,clock:()=>now,collect:()=>scan(),images})
  assert.equal((await run('scan')).posters,1)
  assert.equal((await run('plan')).planned,1)
  const again=await run('plan')
  assert.deepEqual([again.planned,again.provenCovers,again.calls,again.cloudWrites],[1,1,0,0])
  await run('apply-local')
  await run('apply-local')
  assert.equal(files.get('site.json').items.length,1)
  assert.equal(files.has('ledger.json'),false)
})

test('A17 · OCR 为空、仅重复标题、其他品牌活动与图文矛盾均不自动签发',async()=>{
  // OCR 为空 → 未识别，不签发。
  const empty=await scan(html,tile,'')
  assert.equal(empty.raw.items[0].notice.ocr,'未识别')
  assert.equal((await plan(empty.raw)).admission.items.length,0)
  // OCR 仅重复标题（标题截图，无独立海报信息）→ 待核，不签发。
  const echo=await scan(html,tile,title)
  assert.equal(echo.raw.items[0].notice.ocr,'待核')
  assert.equal((await plan(echo.raw)).admission.items.length,0)
  // OCR 描述其他品牌活动（图文矛盾）→ 不签发。
  const conflict=await scan(html,tile,'清泉书店 × 海风旅途 联名背包仅日本发售')
  assert.equal((await plan(conflict.raw)).admission.items.length,0)
  // 正常对照：OCR 含标题双方且补充门店信息 → 已读，签发。
  const ok=await scan(html,tile,'新雨茶馆 × 风灯邮局 联名陶瓷杯在上海门店正式上线')
  assert.equal(ok.raw.items[0].notice.ocr,'已读')
  assert.equal((await plan(ok.raw)).admission.items.length,1)
})
