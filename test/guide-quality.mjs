import assert from 'node:assert/strict'
import { cloudSnapshot, publicData } from '../guide/cloud.js'
import { availablePhotos, recommendable, validPhoto } from '../guide/info.js'
import { statusFor } from '../guide/status.js'

const today='2026-12-19'
const bad='https://img1.gamersky.com/upimg/pic/2025/11/25/origin_202511251946547188.png'
const good='https://img1.gamersky.com/image2026/12/cover.jpg'
const base={id:12,title:'示例联名',url:'https://example.test/news',pub_date:today,image_url:good,tier:'featured'}
const current=(row,details=[])=>{
  const [x]=publicData({items:[row],details}).items
  return {...x,status:statusFor(x,today)}
}
const show=(x,failed=new Set(),preview=false)=>recommendable(x,availablePhotos(x,failed).length>0,preview)
assert.ok(show(current(base)))
for(const tier of [undefined,null,'','archive','other'])assert.equal(show(current({...base,tier})),false)
const {tier,...unrated}=base
assert.equal(show(current(unrated)),false)
assert.ok(show(current(unrated),new Set(),true))
assert.equal(show(current({...base,tier:'archive'}),new Set(),true),false)
assert.equal(show({...current(base),pending:true}),false)

assert.equal(validPhoto(bad+'?size=small'),false)
assert.equal(validPhoto(bad.replace('origin_','small_')),false)
assert.equal(validPhoto('javascript:alert(1)'),false)
const blank=current({...base,image_url:bad})
assert.equal(blank.image_url,'')
assert.ok(show(blank))  // 召回优先：坏图被剥后仍进推荐（前端生成封面兜底）
assert.equal(blank.cloudId,12)  // 无图条目仍可按原分享 ID 打开。
const fallback='https://example.test/second.jpg'
const details=[{collab_id:12,state:'published',images:[bad,good,good,fallback]}]
const album=current({...base,image_url:bad},details)
assert.deepEqual(album.images,[good,fallback])
const failed=new Set([good])
assert.deepEqual(availablePhotos(album,failed),[fallback])
assert.ok(show(album,failed))
failed.add(fallback)
assert.ok(show(album,failed))  // 召回优先：全部图片失败仍进推荐
const local='covers/news.jpg'
assert.deepEqual(availablePhotos(album,failed,local),[local])
failed.add(local)
assert.deepEqual(availablePhotos(album,failed,local),[])
assert.ok(show(current({...base,image_url:null},[{...details[0],state:'withheld'}])))  // 召回优先：无图且扩展撤回仍进推荐

const stale={...base,pub_date:'2026-11-03',end_date:'2027-01-01'}
assert.equal(show(current(stale)),false)
assert.ok(show(current({...stale,pub_date:'2026-11-04'})))
assert.equal(current({...base,end_date:'2026-12-01'}).status.ended,false)
const period={...details[0],checked_at:'2026-12-12T03:00:00Z',
  events:[{kind:'final',date:today,scope:'本次联名',label:'售卖截止',quote:'12 月 19 日售卖截止'}]}
const verified=current(stale,[period])
assert.ok(show(verified))
const tomorrow=statusFor(verified,'2026-12-20')
assert.equal(tomorrow.ended,true)
assert.equal(show({...verified,status:tomorrow}),false)
assert.equal(show(current(stale,[{...period,events:[{...period.events[0],quote:''}]}])),false)
assert.equal(current({...base,date_source:'角研社周刊（上线日）'}).status.text,'12.19 周刊标注上线')

// 旧表拒绝扩展列时保留基础记录。权限错误与全量迁移请求不降级。
const request=code=>async href=>{
  const {pathname,searchParams}=new URL(href)
  if(pathname.endsWith('collab_details'))return Response.json([],{headers:{'content-range':'*/0'}})
  const fields=searchParams.get('select')
  if(fields.includes('tier')||fields==='*')return new Response('',{status:code})
  return Response.json([fields==='id'?{id:12}:unrated],{headers:{'content-range':'0-0/1'}})
}
const older=await cloudSnapshot(false,request(400))
assert.equal(older.items[0].url,base.url)
assert.equal(show(current(older.items[0])),false)
await assert.rejects(cloudSnapshot(false,request(403)),/HTTP 403/)
await assert.rejects(cloudSnapshot(true,request(400)),/HTTP 400/)
console.log('推荐资格、轮播共用范围、封面回退、跨日与旧表兼容通过')
