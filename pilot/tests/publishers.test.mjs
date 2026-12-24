import test from 'node:test'
import assert from 'node:assert/strict'
import {assemble,discover} from '../discover.mjs'
import {readPublisher,publisherProof} from '../publishers.mjs'
import {planAdmissions} from '../admission.mjs'
import {prepareCovers} from '../covers.mjs'

const date='2026-12-20',batch=date+'-press',checkedAt=date+'T02:00:00Z',now=Date.parse(checkedAt)
const before={local:true,readAt:checkedAt,items:[],details:[],detailsAvailable:true}
const url='https://socialbeta.com/campaign/12345',link='https://www.mcdonalds.com.cn/news/test/'
const quote='麦当劳携手风灯邮局正式推出联名套餐，在上海门店发售'
const title='麦当劳 × 风灯邮局 冬季联名'
const list='<li><div class="tit"><a href="'+url+'">'+title+'</a></div><span class="date">'+date+'</span></li>'
const article='<title>'+title+'｜SocialBeta</title><div class="info_cam">'+date+'<a href="'+link+'">原文链接</a></div>'+
  '<div class="cont_cam"><div class="content"><p>'+quote+'。</p></div></div>'
const press='<section class="news-detail"><div class="title-box"><time>'+date+'</time></div>'+
  '<div class="cmsPage"><p>'+quote+'。</p></div></section>'
const config=[{origin:new URL(link).origin,path:'/news/',brand:'麦当劳',region:'cn',
  body:'.cmsPage',published:'.title-box time'}]
const doc={title,url,body:quote,links:[link],date,public:true,checkedAt}

test('只有自采媒体与已核官网同场、同句、同市场时新增，导入稿不能自证',async()=>{
  const result=await discover({batch,before,now,clock:()=>now,sourceIds:['socialbeta-index'],delayMs:0,
    read:async u=>u===url?article:u===link?press:list})
  const {raw}=result
  assert.equal(raw.items[0].publisher?.quote,quote)
  const {pool}=assemble(raw,before,null,now,{native:true})
  assert.equal(planAdmissions(before,pool,now).items.length,1)
  assert.equal(planAdmissions(before,assemble(raw,before,null,now).pool,now).items.length,0)
  assert.equal(publisherProof(raw.items[0],{...pool.proposed[0],brand:'另一品牌'},now,config),undefined)
})
test('拒绝仿冒域名、站外转跳、日期错位、跨场、未发布、已下架和转载',async()=>{
  let calls=0
  for(const address of [link.replace('.cn/','.cn.invalid/'),link.replace('/news/','/user/'),link+'?x=1']){
    assert.equal(await readPublisher({...doc,links:[address]},config,async()=>{calls++;return press}),undefined)
  }
  assert.equal(calls,0)
  for(const html of [press.replace(date,'2026-12-10'),press.replace(date,'2026-12-21'),press.replace('上海','东京'),
      press.replace('推出','计划推出'),press.replace('套餐','餐盒'),press.replace('。</p>','。活动已结束</p>'),
      '<link rel="canonical" href="/news/unrelated">'+press]){
    assert.equal(await readPublisher(doc,config,async()=>html),undefined)
  }
  assert.equal(await readPublisher(doc,config,async()=>{throw Error('timeout')}),undefined)
})

test('媒体正文图必须与同一条官宣的正文及分享图对应，URL 不同按实测字节比对',async()=>{
  const source='https://officiaweb-afd.mcdonalds.com.cn/public/upload/123.jpg'
  const media='https://socialbeta.oss-cn-hangzhou.aliyuncs.com/upload/new.jpg'
  const page=article.replace('</p>','<img src="'+media+'"></p>')
  const news='<meta property="og:image" content="'+source+'">'+press.replace('</p>','<img src="'+source+'"></p>')
  const {raw}=await discover({batch,before,now,clock:()=>now,sourceIds:['socialbeta-index'],delayMs:0,
    read:async u=>u===url?page:u===link?news:list})
  const {pool}=assemble(raw,before,null,now,{native:true})
  for (const same of [true,false]) {
    const checked=await prepareCovers(pool,before,now,{fetchHtml:async()=>page,
      imageDigest:async u=>u===media || same?'a'.repeat(64):'b'.repeat(64)})
    const [entry]=planAdmissions(before,checked.pool,now).items
    assert.equal(entry.base.image_url,same?media:null)
    // 召回优先：封面是否核验通过只决定 image_url，不再决定 tier。
    assert.equal(entry.base.tier,'featured')
  }
  const failed=await prepareCovers(pool,before,now,{fetchHtml:async()=>page,
    imageDigest:u=>{if (u===source) throw Error('timeout'); return 'a'.repeat(64)}})
  assert.equal(failed.results[0].cover,null)
  assert.ok(failed.results[0].failures.includes('品牌官网配图复查失败'))
  assert.equal(planAdmissions(before,failed.pool,now).items[0].base.tier,'featured')
})
