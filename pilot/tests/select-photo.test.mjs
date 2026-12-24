import test from 'node:test'
import assert from 'node:assert/strict'
import {articleBody,discover,assemble} from '../discover.mjs'
import {prepareCovers} from '../covers.mjs'
import {photoLayout} from '../select-photo.mjs'
import {bodyInput} from '../recognition-protocol.mjs'
import {hash,revision} from '../store.mjs'

const url='https://socialbeta.com/campaign/1138',date='2026-12-20',checkedAt=date+'T13:04:00Z'
const link=n=>'https://socialbeta.oss-cn-hangzhou.aliyuncs.com/upload/photo-'+n+'.jpg'
const img=(n,alt='')=>'<img src="'+link(n)+'" alt="'+alt+'">'
const intro='新雨茶馆今日官宣携手《风灯邮局》，推出联名陶瓷杯。'
const page=content=>'<title>新雨茶馆 × 风灯邮局｜SocialBeta</title><div class="info_cam">'+date+'</div>'+
  '<div class="cont_cam"><div class="content">'+content+'</div></div>'
const scene={type:'collab',docId:'d1',fragmentId:'s1',announcement:'reported',market:'unknown',
  participants:[{name:'新雨茶馆',role:'brand',refs:[1]},{name:'风灯邮局',role:'ip',refs:[1]}],
  issuer:{name:'新雨茶馆',refs:[1]},products:[{name:'陶瓷杯',refs:[1]}],conflicts:[]}

async function run(content,{fresh=content,ocr={},doc={},options={},existing}={}) {
  const html=page(content)
  const article={...articleBody(html,{url}),url,date,checkedAt,public:true,nativeReport:true,photoDigest:photoLayout(html,url).digest}
  article.recognition={docId:'d1',inputHash:hash(bodyInput(article)),status:'recognized',results:[scene]}
  const row={title:article.title,url,brand:'新雨茶馆',ip_name:'风灯邮局',pub_date:date,region:'unknown'}
  const snapshot={items:existing?[{...row,id:1,image_url:existing}]:[],local:true}
  const {results}=await prepareCovers({items:[{...article,...doc}],proposed:existing?[]:[row]},snapshot,Date.parse(checkedAt),{
    fetchHtml:async()=>page(fresh),imageDigest:async u=>hash(u),retries:0,
    posterImage:async u=>({sha256:hash(u),bytes:u}),readPoster:async u=>ocr[u]??'',...options})
  return results[0]
}

test('自动选图优先明确图注和图内双方，允许正文第七张以后，不持久化识别原文',async()=>{
  const content=intro+Array.from({length:8},(_,i)=>img(i)).join('')+img(8,'新雨茶馆 × 风灯邮局')
  const r=await run(content)
  assert.equal(r.cover?.url,link(8))
  assert.equal(r.cover.position,9)
  assert.equal(r.tested,6)
  const ocr={[link(2)]:'新 雨 茶 馆 × 风灯邮局\n独立宣传语'}
  const result=await run(intro+img(1)+img(2),{ocr})
  assert.equal(result.cover?.basis,'image-parties')
  assert.equal(result.cover.url,link(2))
  assert(!JSON.stringify(result).includes('独立宣传语'))
})

test('本机 OCR 无结果仍可依据明确商品段落，直链内容变化、复测失败均留空',async()=>{
  const content=intro+img(1)
  assert.equal((await run(content)).cover?.basis,'joint-paragraph')
  for (const posterImage of [async()=>false,async()=>({sha256:hash('变图')}),async()=>{throw Error()}])
    assert.equal((await run(content,{options:{posterImage}})).cover,null)
  assert.equal(await run(content,{existing:link(9)}),undefined)
})

test('拒绝换图、错误图注、旧图、异地波次、代言及同内容多链接，缺原始图序不猜',async()=>{
  const content=intro+img(1)
  for (const fresh of [intro+img(2),intro+img(1,'新雨茶馆 × 风灯邮局')])
    assert.equal((await run(content,{fresh})).cover,null)
  for (const label of ['广告','往期','新雨茶馆 × 另一游戏','代言人写真','新雨茶馆 × 风灯邮局 港版'])
    assert.equal((await run(intro+img(1,label))).cover,null)
  for (const text of ['新雨茶馆 × 风灯邮局 第二弹','新雨茶馆×其他品牌','新雨茶馆代言人','上期活动'])
    assert.equal((await run(content,{ocr:{[link(1)]:text}})).cover,null)
  assert.equal((await run(content,{doc:{photoDigest:undefined}})).cover,null)
  assert.equal((await run(content+img(2),{options:{imageDigest:async()=>hash(link(1))}})).cover,null)
})

test('自采冻结图序，首次规划无需人工材料，旧记录只为缺图主稿生成补空建议',async()=>{
  const now=Date.parse(checkedAt),batch=date+'-daily'
  const list='<li><div class="tit"><a href="'+url+'">新雨茶馆 × 风灯邮局 联名上新</a></div><div class="date">'+date+'</div></li>'
  const html=page(img(1,'资料图')+intro+img(2))
  const before={local:true,items:[],detailsAvailable:true,details:[],readAt:checkedAt}
  const {raw}=await discover({batch,before,now,clock:()=>now,delayMs:0,sourceIds:['socialbeta-index'],
    read:async u=>u===url?html:list})
  const d=raw.items[0]
  assert.equal(d.photoDigest,photoLayout(html,url).digest)
  const recognition={batch,version:1,supplement:[],items:[{url,docId:'d1',version:revision(d),
    body:{status:'cached',inputHash:hash(bodyInput(d)),results:[scene]}}]}
  const options={fetchHtml:async()=>html,imageDigest:async u=>hash(u),retries:0,
    posterImage:async u=>({sha256:hash(u),bytes:u}),readPoster:async ()=>'新雨茶馆 × 风灯邮局'}
  const collect=async snapshot=>prepareCovers(assemble(raw,snapshot,null,now,{native:true,recognition}).pool,snapshot,now,options)
  const first=await collect(before)
  assert.equal(first.pool.proposed[0].cover?.url,link(2))
  const row={id:1,url,title:d.title,pub_date:date,brand:'新雨茶馆',ip_name:'风灯邮局',region:'unknown',image_url:null}
  const gap=await collect({...before,items:[row]})
  assert.equal(gap.results[0].stage,'gap')
  assert.equal(gap.results[0].cover?.url,link(2))
  assert.equal(row.image_url,null)
  assert.deepEqual((await collect({...before,items:[{...row,image_url:link(3)}]})).results,[])
})
