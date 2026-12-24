import test from 'node:test'
import assert from 'node:assert/strict'
import { assemble, discover, leadPhoto } from '../discover.mjs'
import { planAdmissions, reportSourceGrade } from '../admission.mjs'
import { prepareCovers } from '../covers.mjs'
import { qualify, applyLocalBase } from '../pipeline.mjs'
import { reconcileRun } from '../reconcile.mjs'
import { bodyInput } from '../recognition-protocol.mjs'
import { hash } from '../store.mjs'
import { select } from '../intake.mjs'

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

test('报道来源按等级判断，已适配媒体可用，搜索结果和未适配域名不可用',()=>{
  assert.equal(reportSourceGrade('https://socialbeta.com/campaign/1138'),'trusted')
  assert.equal(reportSourceGrade('https://www.163.com/dy/article/ABCD1234567890.html'),'adapted')
  assert.equal(reportSourceGrade('https://news.so.com/ns?q=联名'),undefined)
  assert.equal(reportSourceGrade('https://example.com/article/1'),undefined)
})

test('正文首图核对合作双方和宣布原句，商品可在图后，跨场、换图和广告不得配图',async()=>{
  const intro='新雨茶馆携手《风灯邮局》正式推出冬季联名。'
  const product='在上海门店开售联名陶瓷杯。'
  const html=page(intro).replace('</div></div>',product+'</div></div>')
  const article={...doc,body:intro+'\n'+product}
  const scene={type:'collab',docId:'d1',fragmentId:'s1',announcement:'reported',market:'cn',
    participants:[{name:'新雨茶馆',role:'brand',refs:[1]},{name:'风灯邮局',role:'ip',refs:[1]}],
    issuer:{name:'新雨茶馆',refs:[1]},products:[{name:'陶瓷杯',refs:[2]}],conflicts:[]}
  article.recognition={docId:'d1',inputHash:hash(bodyInput(article)),status:'recognized',results:[scene]}
  article.lead=leadPhoto(html,article)
  article.nativeReport=true
  const row={title,url,brand:'新雨茶馆',ip_name:'风灯邮局',pub_date:date,region:'cn'}
  const cover=async fresh=>(await prepareCovers({batch,items:[article],proposed:[row]},before,now,
    {...mock,fetchHtml:async()=>fresh})).results[0].cover
  assert.equal((await cover(html))?.url,image)
  assert.equal(leadPhoto('<div class="content"><img src="'+image+'9"></div>'+html,article),image)
  assert.equal(leadPhoto(html.replace('<br>','[SocialBeta]<br>'),article),image)
  for (const fresh of [html.replace('<img','<img alt="往期海报"'),html.replace('<img','<img alt="另一品牌 × 其他游戏"'),
    html.replace(image,image+'9'),html.replace('<img','<img class="advert"')]) assert.equal(await cover(fresh),null)
  scene.participants[1].refs=[2]
  assert.equal(await cover(html),null)
})

test('90 天召回窗口内转述均入库（14 天只是优先），超窗仅留线索待核',()=>{
  // 当天、14 天、15 天、90 天边界：召回优先均新增。
  assert.equal(check({}).items.length,1)
  assert.equal(check({date:'2026-12-06'}).items.length,1)
  assert.equal(check({date:'2026-12-05'}).items.length,1)
  assert.equal(check({date:'2026-09-21'}).items.length,1)
  // 91 天旧稿：超出 90 天召回窗口 → 待核，不新增。
  const old=check({date:'2026-09-20'})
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
  // 召回优先：缺封面仍 featured，日期/封面仍留空（不猜）。
  assert.equal(base.tier,'featured')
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
  assert.equal(reportRead.actual.featured,1)
  const other=assembleDocs([{...doc,url:url+'9'}])
  assert.match(planAdmissions(after,other,now).skipped[0].reason,/重复/)
  assert.equal(planAdmissions(before,assembleDocs([doc,{...doc,url:url+'8'}]),now).items.length,1)
})

test('主体不明、非定论、标题猜测、正文冲突及超窗信息不新增（市场不明/15 天旧稿放行）',()=>{
  for(const bad of [
    body.replace('今日官宣',''),body.replace('今日官宣','计划下周官宣'),
    body.replace('今日官宣','尚未官宣'),body.replace('今日官宣','今日可能官宣'),
    body.replace('今日官宣','粉丝宣布'),body.replace('。','？'),
    body.replace('风灯邮局','另一家公司'),body.replace('风灯邮局','未定的其他品牌')+'风灯邮局也在上海门店开售。',
    body+'本次活动已结束。',body+'消息未经证实，网传联名。',body+'该活动已取消。'
  ]) assert.equal(check({body:bad}).items.length,0,bad)
  for(const patch of [{snippet:true},{public:false},{conflict:true},{withdrawn:true},{truncated:true},
    {date:'2026-09-20'},{date:'2026-12-21'},{dateConflict:true},{checkedAt:'2026-12-19T13:00:00Z'},
    {title:'疑似'+title},{title:'联名传闻'},{sourceId:'unknown'}]) assert.equal(check(patch).items.length,0)
  // 召回优先：市场不明（去掉「上海」）与 15 天旧稿仍入库。
  assert.equal(check({body:body.replace('上海','当地')}).items.length,1)
  assert.equal(check({date:'2026-12-05'}).items.length,1)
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
  // 召回优先：图片核验失败仍保留基础记录且 featured（image_url 留空）。
  assert.equal((await plan({imageDigest:async()=>false})).items[0].base.tier,'featured')
  assert.equal((await plan({fetchHtml:async()=>page(body,image.replace('new','other'))})).items[0].base.image_url,null)
  assert.equal((await plan({fetchHtml:async()=>page(body+'本次取消。')})).items.length,0)
  assert.equal(leadPhoto(page().replace('<img','<img alt="广告"'),doc),undefined)
  assert.equal(leadPhoto(page(body+'此前的活动。'),{...doc,body:body+'此前的活动。'}),undefined)
  const duplicate=assembleDocs([{...doc,lead:image},{...doc,url:url+'6',lead:image}])
  const prepared=await prepareCovers(duplicate,before,now,mock)
  assert.ok(prepared.results.every(x=>!x.cover && /多篇/.test(x.reason)))
})
