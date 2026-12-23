import test from 'node:test'
import assert from 'node:assert/strict'
import { assemble, discover, leadPhoto } from './discover.mjs'
import { planAdmissions } from './admission.mjs'
import { prepareCovers } from './covers.mjs'
import { qualify, applyLocalBase } from './pipeline.mjs'
import { reconcileRun } from './reconcile.mjs'
import { select } from './intake.mjs'

const date='2026-12-20', batch=date+'-daily210000', checkedAt=date+'T13:04:00Z',now=Date.parse(checkedAt)
const before={local:true,readAt:checkedAt,items:[],details:[],detailsAvailable:true}
const url='https://socialbeta.com/campaign/1138'
const title='新雨茶馆 × 《风灯邮局》 冬季联名'
const body='新雨茶馆今日官宣携手《风灯邮局》，在上海门店推出联名陶瓷杯。'
const doc={url,title,body,date,checkedAt,public:true,sourceId:'socialbeta-index',source:'SocialBeta'}
const image='https://socialbeta.oss-cn-hangzhou.aliyuncs.com/upload/123456-new.jpg'
const page=(content=body,link=image)=>'<title>'+title+'｜SocialBeta</title><div class="info_cam">'+date+'</div>'+
  '<div class="cont_cam"><div class="content">'+content+'<br><img src="'+link+'"></div></div>'
const mock={fetchHtml:async()=>page(),imageDigest:async u=>u===image?'a'.repeat(64):null,retries:0}
const assembleDocs=(items,native=true)=>assemble({batch,items},before,null,now,{native}).pool
const check=(patch,native=true)=>planAdmissions(before,assembleDocs([{...doc,...patch}],native),now)

test('14 天内正常转述，15 天旧稿仅正文线索保留待核不新增',()=>{
  // 当天与 14 天：正常新增。
  assert.equal(check({}).items.length,1)
  assert.equal(check({date:'2026-12-06'}).items.length,1)
  // 15 天旧稿：超过 14 天，正文仍有官宣+动作，但仅文本线索 → 待核，不新增。
  const old=check({date:'2026-12-05'})
  assert.equal(old.items.length,0)
  assert.ok(old.skipped.some(x=>x.url===doc.url), '待核来源可查（url 保留）')
  assert.ok(old.skipped.some(x=>x.reason), '待核原因保留')
})

test('自采单篇明确转述已官宣，只进基础计划。拒绝把媒体当一手、写日期或送商品模型',()=>{
  const pool=assembleDocs([doc])
  const {admission,input}=qualify(pool,before,now)
  assert.equal(admission.items.length,1)
  const [{base,sql,report}]=admission.items
  assert.equal(report.kind,'reported-release')
  assert.equal(pool.proposed[0].official,undefined)
  assert.equal(base.tier,'archive')
  assert.deepEqual([base.start_date,base.end_date,base.date_source,base.image_url],[null,null,null,null])
  assert.ok(!sql.includes(report.quote))
  assert.deepEqual(select(input,date,now).docs,[])
  assert.equal(check({nativeReport:true,official:{action:'已核官宣'}},false).items.length,0)
  assert.equal(check({sourceId:'canbaodian-weekly'}).items.length,0)
  assert.equal(check({url:'https://www.163.com/dy/article/ABCD1234567890.html',sourceId:'so-news'}).items.length,0)
  const {after,receipts}=applyLocalBase(before,admission,now)
  const reportRead=reconcileRun({before,admission,after,receipts,now})
  assert.equal(reportRead.latest,1)
  assert.equal(reportRead.rows[0].latestPosition,1)
  assert.equal(reportRead.actual.featured,0)
  const other=assembleDocs([{...doc,url:url+'9'}])
  assert.match(planAdmissions(after,other,now).skipped[0].reason,/重复/)
  assert.equal(planAdmissions(before,assembleDocs([doc,{...doc,url:url+'8'}]),now).items.length,1)
})

test('主体不明、非定论、标题猜测、正文冲突、市场不明及过时信息不新增',()=>{
  for(const bad of [
    body.replace('今日官宣',''),body.replace('今日官宣','计划下周官宣'),
    body.replace('今日官宣','尚未官宣'),body.replace('今日官宣','今日可能官宣'),
    body.replace('今日官宣','粉丝宣布'),body.replace('上海','当地'),body.replace('。','？'),
    body.replace('风灯邮局','另一家公司'),body.replace('风灯邮局','未定的其他品牌')+'风灯邮局也在上海门店开售。',
    body+'本次活动已结束。',body+'消息未经证实，网传联名。',body+'该活动已取消。'
  ]) assert.equal(check({body:bad}).items.length,0,bad)
  for(const patch of [{snippet:true},{public:false},{conflict:true},{withdrawn:true},{truncated:true},
    {date:'2026-12-05'},{date:'2026-12-21'},{dateConflict:true},{checkedAt:'2026-12-19T13:00:00Z'},
    {title:'疑似'+title},{title:'联名传闻'},{sourceId:'unknown'}]) assert.equal(check(patch).items.length,0)
})

test('自采带书名号的作品与品牌按角色入库，市场按活动正文判定',()=>{
  const plan=check({title:'《风灯邮局》联动肯德基',body:'日本肯德基12月19日宣布，与《风灯邮局》在日本全国门店推出联动套餐。',
    url:'https://www.gamersky.com/news/202612/1001234.shtml',sourceId:'gamersky',source:'游民星空'})
  assert.deepEqual(plan.items.map(x=>[x.base.brand,x.base.ip_name,x.base.region]),[['肯德基','风灯邮局','overseas']])
})

test('自采首图须紧邻官宣导语且同版复测，图片失败保留基础记录，改文暂停',async()=>{
  const list='<li><div class="tit"><a href="'+url+'">'+title+'</a></div><div class="date">'+date+'</div></li>'
  const result=await discover({batch,before,now,clock:()=>now,delayMs:0,sourceIds:['socialbeta-index'],
    read:async u=>u===url?page():list})
  assert.equal(result.raw.items[0].lead,image)
  const pool=assembleDocs(result.raw.items)
  const plan=async options=>{
    const prepared=await prepareCovers(pool,before,now,{...mock,...options})
    return planAdmissions(before,prepared.pool,now)
  }
  const accepted=await plan({})
  assert.deepEqual(accepted.items.map(x=>[x.base.tier,x.base.image_url]),[['featured',image]])
  assert.equal((await plan({imageDigest:async()=>false})).items[0].base.tier,'archive')
  assert.equal((await plan({fetchHtml:async()=>page(body,image.replace('new','other'))})).items[0].base.image_url,null)
  assert.equal((await plan({fetchHtml:async()=>page(body+'本次取消。')})).items.length,0)
  assert.equal(leadPhoto(page().replace('<img','<img alt="广告"'),doc),undefined)
  assert.equal(leadPhoto(page(body+'此前的活动。'),{...doc,body:body+'此前的活动。'}),undefined)
  const duplicate=assembleDocs([{...doc,lead:image},{...doc,url:url+'6',lead:image}])
  const prepared=await prepareCovers(duplicate,before,now,mock)
  assert.ok(prepared.results.every(x=>!x.cover && /多篇/.test(x.reason)))
})
