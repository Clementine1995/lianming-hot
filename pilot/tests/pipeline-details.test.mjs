import test from 'node:test'
import assert from 'node:assert/strict'
import { prepareRun, makeEvidence, applyLocalBase, applyLocalDetails } from '../pipeline.mjs'
import { planDelivery } from '../delivery.mjs'
import { reconcileRun } from '../reconcile.mjs'
import { hash } from '../store.mjs'
import { fingerprint } from '../../src/collect.js'

// 全新本地空库，正文、公告、图片摘要均系合成样本。没有密钥和历史账本也能走完审核和回读。
const date='2026-12-19',batch=date+'-offline',checkedAt=date+'T03:00:00.000Z',now=Date.parse(checkedAt)+1000
const brand='灯塔咖啡',ip_name='星屿城',region='cn',url='https://www.bjnews.com.cn/detail/12345.html'
const doc={url,title:'灯塔咖啡 × 星屿城 冬季联名',date,checkedAt,public:true,
  body:'灯塔咖啡携手星屿城正式推出联名陶瓷杯。联名陶瓷杯售价29元。12月23日在上海门店发售。'}
const raw={batch,items:[doc]}
const before={readAt:checkedAt,local:true,items:[],detailsAvailable:true,details:[]}
const image='https://media.bjnews.com.cn/image/cup.jpg'
const html='<div class="article-text"><div class="content-name"><img data-src="'+image+'"></div></div>'
const covers={offline:true,materials:{items:[{url,html,coverReview:{article:url,sameEvent:true,images:[image]}}],
  digests:{[image]:{sha256:'a'.repeat(64),checkedAt}}}}
const official={action:'已核官宣',name:'灯塔咖啡官方',region,checkedAt,date,url:'https://brand.example.org/winter',
  product:'陶瓷杯',quote:'灯塔咖啡 × 星屿城联名陶瓷杯2026年12月23日在上海门店发售。',quotes:['联名陶瓷杯售价29元。']}
const facts=[['合作',[brand,ip_name],[1]],['商品','联名陶瓷杯',[1]],['单品价','联名陶瓷杯',[2],'29元'],['渠道','上海门店',[3]]]
const event={date:'2026-12-23',kind:'start',label:'发售',scope:'上海门店',quote:official.quote}
const prepare=extra=>prepareRun({raw,before,now,covers,...extra})

async function sample() {
  const unverified=await prepare()
  assert.equal(unverified.admission.items.length,0)
  assert.equal(unverified.queue.length,1)
  assert.equal(unverified.queue[0].stage,'new')
  const checks={batch,items:[{url,version:unverified.queue[0].version,brand,ip_name,region,official}]}
  const approved=await prepare({checks})
  assert.equal(approved.review.budget.calls,0)
  assert.equal(approved.review.coverage.selected,1)
  assert.equal(approved.admission.items.length,1)
  const {base}=approved.admission.items[0]
  assert.equal(base.tier,'featured')
  assert.equal(base.image_url,image)
  assert.equal(base.fingerprint,fingerprint({...base,date:base.pub_date}))
  const {pending}=makeEvidence(approved,{},now)
  assert.equal(pending.length,1)
  const [{id,requestId}]=pending
  const excerpts={[id]:{requestId,facts}}
  const result=await prepare({checks,excerpts})
  const {review,admission,pool}=result
  assert.equal(review.budget.calls,0)
  assert.equal(review.items.length,1)
  assert.equal(review.items[0].guide.length,3)
  assert.equal(hash(admission),hash(approved.admission))
  const {after,receipts}=applyLocalBase(before,admission,now)
  assert.deepEqual(receipts,[{id:1,url}])
  const d={...receipts[0],version:review.items[0].version,action:'批准补缺',brand,ip_name,region,checkedAt,
    official,guide:[1,2,3],events:[event]}
  const payload={batch,inputHash:review.inputHash,receipts,items:[d]}
  const build=(patch={},snapshot=after)=>planDelivery(snapshot,review,{...payload,...patch},now,{pool,before})
  return {result,d,receipts,after,build,checks,excerpts}
}

test('统一流程从本地空库核实新商品，保留同场封面、价格、渠道与发售节点，无账本也可交付',async t=>{
  const network=t.mock.method(globalThis,'fetch',async()=>assert.fail('离线测试不得请求网络'))
  const {result,receipts,after:base,build}=await sample()
  assert.equal(base.details.length,0)
  assert.equal(before.items.length,0)
  assert.equal(result.calendar.items[0].stage,'new')
  const delivery=build()
  assert.deepEqual(delivery.skipped,[])
  assert.equal(delivery.items.length,1)
  assert.doesNotMatch(delivery.items[0].apply,/审批|requestId|<img|inputHash|ledger/)
  const after=applyLocalDetails(base,delivery,now)
  const out=reconcileRun({before,admission:result.admission,receipts,after,delivery,now})
  assert.equal(out.complete,true)
  assert.equal(out.displayMatches,true)
  assert.deepEqual(out.actual,{inserted:1,featured:1,details:1})
  const [item]=out.rows
  assert.deepEqual([item.id,item.url,item.guide,item.events,item.images],[1,url,3,1,1])
  assert.match(after.details[0].guide[1].text,/29元/)
  assert.equal(after.details[0].events[0].sources[0].url,official.url)
  assert.throws(()=>applyLocalDetails(after,delivery,now))
  assert.equal(network.mock.callCount(),0)
})

test('新商品原文改变、审批版本失配、回执错位或公告缺定价都不能擅补攻略',async()=>{
  const {d,build,after,checks,excerpts}=await sample()
  await assert.rejects(prepare({raw:{batch,items:[{...doc,body:doc.body+'更正。'}]},checks,excerpts}),/版本/)
  for(const patch of [{receipts:[]},{receipts:[{id:2,url}]},{items:[{...d,version:'过期'}]},
    {items:[{...d,official:{...official,quotes:[]}}]},{items:[{...d,events:[{...event,date:'2026-12-20'}]}]}])
    assert.equal(build(patch).items.length,0)
  assert.equal(build({},{...after,items:[{...after.items[0],title:'另篇'}]}).items.length,0)
})

test('商品渠道、价格和市场核对同款一手原句，跳过与撤回不因另有批准而恢复',async()=>{
  const {d,build,after,result,receipts,excerpts,checks}=await sample()
  for (const patch of [{quote:official.quote.replace('上海门店','北京门店')},
      {quotes:['联名抱枕售价29元。']},{quotes:[...official.quotes,'本款已结束。']},{region:'overseas'}]) {
    const held=build({items:[{...d,events:[],official:{...official,...patch}}]})
    assert.equal(held.items.length,0,JSON.stringify(patch))
  }
  const {review,pool}=result
  const payload={batch,inputHash:review.inputHash,receipts,items:[d]}
  for (const action of ['撤回','跳过']) {
    const decisions={...payload,items:[{url,action}]}
    const held=planDelivery(after,review,payload,now,{pool,before,decisions})
    assert.equal(held.items.length,0)
    await assert.rejects(prepare({checks,excerpts,decisions}),/已计划新增被暂停或撤回/)
  }
  const old={collab_id:1,state:'published',revision:1,import_batch:'prior',
    guide:[],images:[],events:[],image_source:null,checked_at:checkedAt,updated_at:checkedAt}
  assert.equal(build({},{...after,details:[old]}).items.length,0)
  const previous={...after,details:[old]}
  const current=await prepareRun({raw,before:previous,now,excerpts})
  const actual={...payload,inputHash:current.review.inputHash,receipts:[],
    items:[{...d,version:current.review.items[0].version}]}
  const run=(snapshot,approval=actual)=>planDelivery(snapshot,current.review,approval,now,
    {pool:current.pool,before:previous})
  assert.match(run(previous).skipped[0].reason,/已核空日历/)
  const guideOnly={...actual,items:[{...actual.items[0],events:[]}]}
  assert.equal(run(previous,guideOnly).items.length,1)
  assert.equal(run({...previous,items:[{...previous.items[0],product:'新增人工备注'}]},guideOnly).items.length,0)
  assert.equal(run({...previous,details:[{...old,revision:2}]},guideOnly).items.length,0)
})
