import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { index, record, hash } from '../store.mjs'
import { buildReview, prepareWindow, clippings, hasExcerpt } from '../review.mjs'
import { collectedJobs, reviewCollected } from '../collected.mjs'
import { createPlan, reconcile } from '../handoff.mjs'
import { project } from '../preview.mjs'
import { guideIssue, info, buyingGuide, importFavorites } from '../../guide/info.js'
import { publicData } from '../../guide/cloud.js'
import { statusFor } from '../../guide/status.js'

const date='2026-12-18', at='2026-12-18T02:00:00Z', now=Date.parse(at)+60000
const url='https://socialbeta.com/campaign/12345'
const names=['灯塔咖啡','星屿城']
const doc={url,title:names.join(' × ')+' 冬季联名',date,source:'SocialBeta',feed:'social',
  body:'灯塔咖啡携手星屿城正式推出联名陶瓷杯。联名陶瓷杯售价29元。12月23日在上海门店发售。未列入小笺的私有测试文本。'}
const facts=[['合作',names,[1]],['商品','联名陶瓷杯',[1]],['单品价','联名陶瓷杯',[2],'29元'],['渠道','上海门店',[3]]]
const state={}
record(state,doc,at)
function resolve(state,old=[],rows=facts) {
  const {jobs,resolve}=prepareWindow(state,index(old),date,date)
  return resolve(Object.fromEntries(jobs.map(job=>[job.id,{usage:{},rows}])))
}
const rows=resolve(state)
const candidate=buildReview(rows).items[0]
const official={name:'灯塔咖啡官方',date,url:'https://brand.example.org/post',
  quote:'灯塔咖啡 × 星屿城联名陶瓷杯将在上海门店发售。',product:'陶瓷杯'}
const yes={url,action:'新增',version:candidate.version,checkedAt:at,official,region:'cn',brand:names[0],ip_name:names[1],guide:[1,2]}
const review=(d,items=rows,time=now)=>buildReview(items,{items:[d]},time)

test('日采和补缺共享编号摘录与用量。版本改变才重读，规则原句、撤回和私有来源不外发',async()=>{
  const next={...doc,url:url+'6'}
  const cached={at:date,text:doc.body+'[SocialBeta]'}
  const docs=[{...doc,title:'本地规范化标题'},next]
  const bodies={[url]:cached,[next.url]:cached}
  for (const patch of [{guide:[{}]},{dateWithdrawn:true},{dateConflict:true},{date:'2026-12-10'},
    {url:'https://private.example.com/1'},{url:url+'?token=x'}]) {
    const x={...doc,...patch}
    assert.equal(collectedJobs([x],{[x.url]:cached},state,date).length,0)
  }
  const jobs=collectedJobs(docs,bodies,state,date)
  const job=prepareWindow(state,index([]),date,date).jobs[0]
  assert.equal(jobs[0].job.id,job.id)
  const note={requestId:job.id,facts}
  assert.ok(hasExcerpt(job,note))
  assert.ok(!hasExcerpt(job,{...note,requestId:'旧版本'}))
  assert.ok(!hasExcerpt(job,{...note,facts:[['合作',names,[999]]]}))
  const notes={[job.articleId]:note},ledger={}
  let sent=0
  const stub={key:()=>1,persist:()=>{},maxCalls:1,send:async(_,payload)=>{
    if(!payload)return 5e6
    sent++
    return {usage:{input:80,hit:0,output:40},rows:facts}
  }}
  const first=await reviewCollected(jobs,ledger,notes,true,stub)
  assert.equal(first.budget.skippedExcerpts,1)
  assert.equal(first.budget.calls,1)
  assert.equal(first.items[1].method,'DeepSeek')
  assert.equal(first.items[1].guide.length,3)
  assert.doesNotMatch(JSON.stringify(first),/未列入小笺|payload/)
  const again=await reviewCollected(jobs,ledger,notes,true,{key:()=>assert.fail()})
  assert.equal(again.budget.calls,0)
  assert.equal(again.budget.cached,1)
  const changed=collectedJobs(docs,{...bodies,[url]:{...cached,text:doc.body+'更换发售门店。'}},state,date)
  assert.notEqual(changed[0].job.id,job.id)
  const limited=await reviewCollected(changed,{},notes,true,stub)
  assert.equal(limited.budget.due,2)
  assert.equal(limited.budget.calls,1)
  assert.equal(sent,2)
})

test('新品牌从当前原文到小笺，选摘与一手核验分别保存，不泄露私有材料',()=>{
  assert.equal(candidate.guide.length,3)
  assert.equal(buildReview(rows).ready.length,0)
  const result=review(yes)
  assert.equal(result.ready.length,1)
  assert.equal(result.ready[0].base.region,'cn')
  assert.equal(result.ready[0].guide.length,2)
  const data=project(result,'ready')
  assert.equal(data.items.length,1)
  assert.doesNotMatch(JSON.stringify(data),/未列入小笺|brand\.example|checkedAt|proof|version|ledger|requestId|上海门店发售/)
  const [x]=data.items
  assert.equal(guideIssue(x,{[url]:{text:doc.body}}),undefined)
  assert.equal(guideIssue(x,{[url]:{text:doc.body.replace('29元','99元')}}),'攻略原句不符')
  assert.equal(statusFor(x,date).events.length,0)
  assert.deepEqual(buyingGuide({...x,...info(x),status:statusFor(x,date)}).map(x=>x[0]),['有什么','单品价'])
  assert.equal(project(result,'compare').items.length,0)
  assert.equal(project(result,'new').items.length,1)
  const offline={}
  record(offline,{...doc,body:'灯塔咖啡 | 星屿城 联名限定系列将于1月19日在上海官网发售。'},at)
  const raw=prepareWindow(offline,index([]),date,date).resolve({})
  assert.equal(raw[0].method,'原文署名')
  assert.equal(buildReview(raw).ready.length,0)
})

test('无付费缓存时可用编号摘录，来源变动与错误行号失效，不能伪造用量或覆盖有效缓存',()=>{
  const run=(extra,ledger={})=>prepareWindow(state,index([]),date,date).resolve(ledger,extra)[0]
  const raw=run({})
  assert.equal(raw.needsExcerpt,true)
  const note={requestId:raw.requestId,facts}
  const ledger={}
  const supplied=run({[raw.id]:note},ledger)
  assert.equal(supplied.method,'外部摘录与原文核对')
  assert.deepEqual(ledger,{})
  assert.deepEqual(clippings(supplied),clippings(rows[0]))
  assert.equal(review(yes,[supplied]).ready.length,0)
  for(const bad of [{...note,requestId:'old'},{...note,facts:[['合作',names,[8]]]}])
    assert.notEqual(run({[raw.id]:bad}).status,'候选')
  assert.equal(run({[raw.id]:note},{[raw.requestId]:{usage:{},rows:[]}}).status,'未识别实体合作')
  assert.notEqual(run({[raw.id]:note},{[raw.requestId]:{reserved:10}}).status,'候选')
})

test('拒绝媒体冒充官方、缺商品或市场、推定年、角色错、过期、重复和越界审批',()=>{
  for (const d of [{version:'旧版'},{action:'撤回'},{brand:'新品牌'},{region:'overseas'},
    {checkedAt:'2026-12-19T00:00:00Z'},{guide:[0]},{guide:[1,1]},{guide:[4]},{official:null},
    ...[{url},{url:official.url+'?token=demo'},{date:'2026-02-30'},{quote:'合作待定'},
      {quote:official.quote+'取消'},{product:'蛋糕'},{quote:official.quote.replace('上海','大阪')},
      {quote:'第二弹'+official.quote}].map(o=>({official:{...official,...o}}))])
    assert.equal(review({...yes,...d}).ready.length,0,JSON.stringify(d))
  assert.equal(review(yes,rows,now+86400000).ready.length,0)
  assert.throws(()=>buildReview(rows,{items:[yes,yes]}))
  assert.equal(review({...yes,action:'跳过'}).items.length,0)
  assert.equal(review({...yes,action:'撤回'}).items.length,0)
  const modify=changes=>[{...rows[0],...changes}]
  const restricted=modify({restrictions:['仅西街门店售罄。']})
  assert.equal(review({...yes,version:buildReview(restricted).items[0].version},restricted).ready.length,0)
  for (const changes of [{names:[...names,'第三方']},{market:'unknown',marketNote:'冲突'},{dateNote:'年份推定'}]) {
    const input=modify(changes)
    const version=buildReview(input).items[0].version
    assert.equal(review({...yes,version},input).ready.length,0)
  }
  const unknown=modify({market:'unknown'})
  const version=buildReview(unknown).items[0].version
  assert.equal(review({...yes,version},unknown).ready.length,1)
  assert.equal(review({...yes,version,official:{...official,quote:official.quote.replace('上海','')}} ,unknown).ready.length,0)
})

test('旧标题与新波次同组合搁置，站外参数不公开，批内两篇均不得直入',()=>{
  const old={url:'https://example.org/post?token=demo',id:71,title:'年末灯塔咖啡和星屿城携手',pub_date:date}
  const input=resolve(state,[old])
  const item=buildReview(input).items[0]
  assert.equal(item.kind,'旧标题含双方待比')
  assert.equal(item.reference.id,71)
  assert.doesNotMatch(JSON.stringify(project(buildReview(input))),/token=demo/)
  for (const action of ['新增','新波次','同场补充']) assert.equal(review({...yes,version:item.version,action},input).ready.length,0)
  for (const also_urls of [url,JSON.stringify([url]),[url]]) assert.equal(resolve(state,[{...old,also_urls}]).length,0)
  const batch=structuredClone(state)
  record(batch,{...doc,url:url+'6',title:'星屿城与灯塔咖啡第二弹'},at)
  const duplicate=review(yes,resolve(batch))
  assert.equal(duplicate.counts.compare,2)
  assert.equal(duplicate.ready.length,0)
})

test('改文、撤回、失败暂停；同文恢复后旧审批也失效',()=>{
  const changed=structuredClone(state)
  changed[url].body+='自行改文'
  assert.throws(()=>resolve(changed),/指纹/)
  for (const extra of ['价格调整至59元。','官方已撤回。']) {
    record(changed,{...doc,body:doc.body+extra},at)
    const result=review(yes,resolve(changed))
    assert.equal(result.items.length,0)
    assert.equal(result.ready.length,0)
  }
  const missing=structuredClone(state)
  missing[url].unavailable=true
  assert.equal(review(yes,resolve(missing)).items.length,0)
  record(missing,doc,'2026-12-18T02:00:01Z')
  assert.equal(review(yes,resolve(missing)).ready.length,0)
})

test('不能切去附加条件、抽签或冲突时态，整张相邻价表才允许归属',()=>{
  const one=(type,evidence,extra={})=>({type,evidence,refs:[1],...extra})
  const e=['买指定套餐即可随机获得联名徽章。']
  const table=['商品名：封面','価格：¥1,100（税込み）']
  const facts=[one('商品',e),one('赠品',e),one('单品价',table,{literal:true,refs:[2,3]}),
    one('时间',['首轮时间有争议。'],{refs:[4],warning:'发生时间与报道日冲突'}),
    one('渠道',['首轮时间有争议。'],{refs:[4]})]
  const body=[...e,...table,'首轮时间有争议。'].join('\n')
  const {guide}=clippings({...doc,facts,body})
  assert.deepEqual(guide.map(g=>g.fields),[['赠品'],['价格']])
  assert.equal(clippings({...doc,facts,body:body.replace('価格','另一款\n価格')}).guide.length,1)
  assert.equal(clippings({...doc,facts,body:body.replace('指定套餐','其他套餐')}).guide.length,1)
})

test('审核到隔离主表，回执核对后仅给本批新 ID 交接攻略，支持受保护回退',async t=>{
  const db = new PGlite()
  t.after(()=>db.close())
  const query=async sql=>(await db.query(sql)).rows
  await db.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE TABLE collabs ('+
    'id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, title text NOT NULL, url text UNIQUE, fingerprint text UNIQUE,'+
    'brand text, ip_name text, product text, source text, pub_date date, created_at timestamptz DEFAULT now(),'+
    'category text, region text, start_date date, end_date date, date_source text, phase text, brand_track text,'+
    'also_urls text, also_sources text, region_scope text, cities text, channels text, completeness smallint,'+
    'last_verified_at timestamptz, image_url text, collab_type text);'+
    "INSERT INTO collabs(title,url,product) VALUES ('旧文','https://old.test','原人工修正');")
  await db.exec(readFileSync(new URL('../../db/details.sql',import.meta.url),'utf8'))
  const read=async(readAt)=>({readAt,detailsAvailable:true,details:[],
    items:(await query('SELECT to_jsonb(c) AS data FROM collabs c ORDER BY id')).map(r=>r.data)})
  const before=await read(at)
  const {ready}=review(yes)
  assert.throws(()=>createPlan(before,ready,now+86400000),/当天/)
  const plan=createPlan(before,ready,now)
  assert.equal(plan.items.length,1)
  const received={batch:hash(plan),items:await query(plan.items[0].sql)}
  const after=await read(new Date(now).toISOString())
  const check=(snap=after,rec=received)=>reconcile(before,snap,ready,rec,now)
  assert.equal(check().added,1)
  assert.equal(check({...after,detailsAvailable:false}).items.length,0)
  assert.equal(check({...after,details:[{collab_id:2,state:'withheld'}]}).items.length,0)
  assert.throws(()=>check(after,{...received,items:[{url,id:1}]}))
  assert.throws(()=>check(after,{...received,batch:'旧审核'}))
  assert.throws(()=>reconcile(before,after,[],received,now))
  const mutated=structuredClone(after)
  mutated.items[0].product='人工改动'
  assert.throws(()=>check(mutated))
  const [item]=check().items
  assert.equal(item.guide.length,2)
  assert.equal((await query(item.apply)).length,1)
  assert.equal((await query(item.apply)).length,0)
  const cloud=async()=>publicData({...after,details:await query('SELECT * FROM collab_details')}).items
  const list=await cloud()
  assert.equal(list[0].cloudId,1)
  assert.equal(list[0].product,'原人工修正')
  assert.equal(info(list[1]).facts.length,2)
  assert.equal(statusFor(list[1],date).events.length,0)
  const state={want:[],got:[]}
  importFavorites(state,{favs:[1]},list)
  assert.deepEqual(state.want,['https://old.test'])
  assert.equal((await query(item.rollback)).length,1)
  assert.equal((await query(item.rollback)).length,0)
  assert.equal(info((await cloud())[1]).facts.length,0)
  assert.equal((await cloud()).length,2)
})
