import test from 'node:test'
import assert from 'node:assert/strict'
import {groups,score,importSample,audit} from '../real-recall.mjs'
import {hash} from '../store.mjs'
import {bindResult,bodyInput} from '../recognition-protocol.mjs'
import {reportedRelease,sceneIssue} from '../admission.mjs'
import {planActivities} from '../match-activity.mjs'

test('R1 原稿冻结与评分分离，旧支付摘要不能覆盖改稿或改身份',()=>{
  const doc={url:'https://example.org/1',body:'原文',sourceId:'a'}
  const sample={rows:[{i:1,url:doc.url}],raw:{items:[doc]},titles:[doc],truth:['1 - 排除']}
  const paid={pin:hash(sample)}
  const original=importSample(sample,paid)
  const revised={...sample,truth:['1 ? 待核']}
  assert.equal(original.inputHash,importSample(revised,{pin:hash(revised)}).inputHash)
  assert(!('truth' in original.input))
  for(const change of [{body:'改稿'},{sourceId:'b'}]) {
    const edited={...sample,raw:{items:[{...doc,...change}]}}
    assert.throws(()=>importSample(edited,paid))
    assert.notEqual(original.inputHash,importSample(edited,{pin:hash(edited)}).inputHash)
  }
  const duplicate={...sample,rows:[...sample.rows,{i:2,url:doc.url}]}
  assert.throws(()=>importSample(duplicate,{pin:hash(duplicate)}))
})

test('R1 同稿两场、反例混入、缺号与未完成回放',()=>{
  const lines=['1 甲×乙 第一场','1 甲×丙 第二场','2 - 无关','3 ? 待核']
  const labels=groups(lines,[1,2,3])
  assert.throws(()=>groups(lines,[1,2,3,4]))
  const ops=[{id:1,ids:[1],parties:['甲','乙']},{id:2,ids:[1],parties:['甲','丙']}]
  const checked=Object.fromEntries(ops.map((op,i)=>[hash(op),{event:hash(labels[i]),content:true,market:true,wave:true,parties:true}]))
  assert.equal(score(labels,ops).hit,0)
  assert.equal(score(labels,ops,checked).hit,2)
  const bad=score(labels,[{...ops[0],ids:[1,2]}],checked)
  assert.equal(bad.hit,0)
  assert.deepEqual(bad.merged,[[1,2]])
  const gaps=audit({rows:[1,2,3].map(i=>({i})),issues:{},rounds:[]},labels)
  assert.equal(gaps.summary.negativeCompleted,0)
  assert.equal(gaps.missed.length,2)
})

const body='星河茶铺携手《雨城》正式开启联名快闪。第二场是别家。'
const participants=[{name:'星河茶铺',role:'brand',refs:[1]},{name:'雨城',role:'ip',refs:[1]}]
const scene={docId:'d1',type:'collab',fragmentId:'s1',participants,market:'unknown',announcement:'reported'}
function bind(...results) {
  return bindResult({usage:{},recognition:{stage:'body',documents:[{docId:'d1',key:'x'}]},
    object:{stage:'body',results,schemaVersion:1}},{input:bodyInput({body}),stage:'body',key:'x',docId:'d1'})
}

test('R3 主题、波次、商品和节点分别隔离，保留另一场的结构错误',()=>{
  const input={...scene,theme:{text:'无据',refs:[2]},wave:{text:'第一波',refs:[1]},
    products:[{name:'快闪',priceText:{},channel:123,refs:[1]}, {name:null,refs:[1]}],
    events:[{raw:'周末',kind:'sale',refs:[1]}]}
  const r=bind(input,{...scene,fragmentId:'s2',participants:[null]})
  assert.equal(r.results[0].type,'collab')
  assert.equal(r.results[0].products.length,1)
  assert.equal(r.results[0].events.length,0)
  assert.equal(r.results[1].type,'uncertain')
  assert(r.isolated.every(i=>i.path && i.reason))
  assert.deepEqual(input.wave.refs,[1])
})

test('R2 报道明确快闪可缺宣布人、商品和市场，纯代言不可签发',()=>{
  const url='https://socialbeta.com/campaign/53423',date='2026-12-24',checkedAt=date+'T03:00:00Z'
  const row={url,title:'没想到吧？',brand:'星河茶铺',ip_name:'雨城',pub_date:date,region:'unknown'}
  const check=body=>reportedRelease(row,[{url,body,title:row.title,public:true,checkedAt,date,nativeReport:true,
    recognition:{docId:'d1',status:'cached',inputHash:hash(bodyInput({...row,body,date})),results:[scene]}}],Date.parse(checkedAt))
  assert(check(body))
  assert(!check('星河茶铺联合雨城推出女性主题内容。短片讲述职业女性的日常。'))
  assert(!check('星河茶铺携手雨城推出一支人物故事视频。'))
  assert(!check('作为雨城赛事合作品牌，星河茶铺推出应援活动。'))
  assert(!check('星河茶铺官宣雨城为品牌大使，推出限定礼盒。'))
})

test('R6 不能因另一场共享一个参与方就把缺少同场依据的旧稿当成独立波次',()=>{
  const unit={scene,url:'https://example.org/3',version:'v',fragmentId:'s1',date:'2026-12-24',admitted:true}
  const items=['雨城','风城'].map((ip_name,i)=>({id:i+1,brand:'星河茶铺',ip_name,url:'https://example.org/'+i}))
  assert.equal(planActivities([unit],{items}).matches[0].decision,'ambiguous')
})

import {prepareCovers} from '../covers.mjs'
import {articleBody} from '../discover.mjs'
test('R7 同篇分场图注、直链实测、缺证和相同图片隔离',async()=>{
  const url='https://socialbeta.com/campaign/53423',date='2026-12-24',checkedAt=date+'T03:00:00Z'
  const links=['first','second'].map(x=>'https://socialbeta.oss-cn-hangzhou.aliyuncs.com/upload/'+x+'.jpg')
  async function run(alt,same=false) {
    const html='<title>城市快闪｜SocialBeta</title><div class="info_cam">'+date+'</div><div class="cont_cam"><div class="content">'+
      '<p>星河茶铺携手《雨城》正式开启联名快闪。</p><img src="'+links[0]+'" alt="星河茶铺×雨城">'+
      '<p>星河茶铺携手《云城》正式开启联名快闪。</p><img src="'+links[1]+'" alt="'+alt+'"></div></div>'
    const source={...articleBody(html,{url}),url,date,checkedAt,public:true,nativeReport:true}
    const items=['雨城','云城'].map((name,i)=>{
      const fragmentId='s'+(i+1)
      const result={...scene,fragmentId,participants:participants.map((p,j)=>({...p,name:j?name:p.name,refs:[i+1]}))}
      return {...source,fragmentId,recognition:{docId:'d1',inputHash:hash(bodyInput(source)),sections:['s1','s2'],status:'cached',results:[result]}}
    })
    const proposed=items.map(d=>({url,title:d.title,pub_date:date,region:'unknown',fragmentId:d.fragmentId}))
    const {results}=await prepareCovers({items,proposed},{items:[],local:true},Date.parse(checkedAt),
      {fetchHtml:async()=>html,imageDigest:async u=>(same||u===links[0]?'a':'b').repeat(64),retries:0})
    return results.map(x=>x.cover?.url??x.reason)
  }
  assert.deepEqual(await run('星河茶铺×云城'),links)
  assert.match((await run('资料图'))[1],/图注/)
  assert(!(await run('星河茶铺×云城',true)).some(x=>links.includes(x)))
})

import {assemble} from '../discover.mjs'
import {revision} from '../store.mjs'
import {evaluate} from '../admission.mjs'
import {database,rights} from '../activity-fixture.mjs'
import {collectionSnapshot} from '../collection-migration.mjs'
import {qualify,makeEvidence,makeMatch} from '../pipeline.mjs'
import {buildReviewPlan} from '../item-review.mjs'
import {buildChangePlan} from '../activity-plan.mjs'
test('R4 两篇独立同场报道合证，排除转载、错版、跨场、传闻、同站',async t=>{
  const date='2026-12-24',checkedAt=date+'T03:00:00Z',now=Date.parse(checkedAt),batch=date+'-pair'
  const a={sourceId:'socialbeta-index',url:'https://socialbeta.com/campaign/23001',body:'星河茶铺和雨城的联名计划名为冬雪奇缘。'}
  const b={sourceId:'gamersky',url:'https://www.gamersky.com/news/202612/1234567.shtml',body:'星河茶铺、雨城今日正式开启冬雪奇缘！'}
  function pair(patch,before,extra=[]) {
    const items=[a,{...b,...patch},...extra].map((d,i)=>({title:'报道'+i,...d,date,checkedAt,public:true}))
    const recognition={batch,version:1,supplement:[],items:items.map((d,i)=>({
      url:d.url,docId:'d'+i,version:revision(d),body:{status:'cached',inputHash:hash(bodyInput(d)),
        results:[{...scene,docId:'d'+i,theme:{text:'冬雪奇缘',refs:[1]}}]}}))}
    const raw={batch,items}
    return {raw,recognition,...assemble(raw,before,null,now,{native:true,recognition})}
  }
  function check(patch) {
    const {pool}=pair(patch,{items:[],local:true})
    return pool.proposed.map((r,i)=>evaluate(r,[pool.items[i]],now,true))
  }
  const result=check()
  assert.deepEqual(result.map(r=>r.report?.peer?.url),[b.url,a.url])
  for (const patch of [{body:'转载自某报，'+b.body},{body:'网传'+b.body},{body:b.body.replace('冬雪奇缘','盛夏光年')},
    {url:a.url+'1',sourceId:a.sourceId},{truncated:true},{body:a.body}])
    assert(check(patch).every(r=>typeof r==='string'))

  await t.test('互证双方共同进入一份计划，一方仅为开箱稿时另一方不能独立建档',async t=>{
    const before=await collectionSnapshot(await database(t),now)
    function plan(patch,extra) {
      const {raw,recognition,pool,queue}=pair(patch,before,extra)
      const qualified=qualify(pool,before,now)
      const {input,admission}=qualified
      const scan={batch,native:true,local:false,source:hash({before,raw})}
      const pin={source:hash(scan),queue:hash(queue),result:hash(recognition)}
      const evidence=makeEvidence({...qualified,pool,review:{batch,items:[]}},{},now)
      const args={batch,before,raw,recognition,admission,input,now,scan,pin,queue,covers:[],evidence,
        permissions:rights,...makeMatch({input,admission,pool,before},now)}
      const review=buildReviewPlan(args)
      const {operations}=buildChangePlan(JSON.parse(JSON.stringify({...args,review})))
      return {review,changes:args.changes,operations}
    }
    const valid=plan()
    assert.equal(valid.changes.filter(c=>c.kind==='create').length,1)
    assert.equal(valid.review.summary.pass,1)
    assert.equal(valid.operations.length,1)
    const sources=valid.operations[0].after.sources
    assert.equal(sources.length,2)
    for (const [doc,peer] of [[a,b],[b,a]]) {
      const source=sources.find(s=>s.original_url===doc.url)
      assert.deepEqual(source.evidence.quotes,[[1,doc.body]])
      assert.equal(source.evidence.peer.url,peer.url)
    }
    const held=plan({title:'冬雪奇缘开箱测评'})
    assert.ok(held.review.items.some(i=>i.sources.some(s=>s.url===b.url && s.status==='HOLD')))
    assert.equal(held.review.summary.pass,0)
    assert.equal(held.operations.length,0)
    const official={sourceId:'scla',url:'https://www.scla.com.cn/Cn/Index/pageView/catid/18/id/110/ip/911.html',
      body:'星河茶铺携手雨城正式发布冬雪奇缘联名。'}
    const independent=plan({title:'冬雪奇缘开箱测评'},[official])
    assert.deepEqual(independent.operations.flatMap(op=>op.sources.map(s=>s.original_url)),[official.url])
  })
})

test('R6 海外同款分区、独立国行、同系列多篇合一，另一市场独立',()=>{
  function run(scopes) {
    const units=scopes.map((scope,i)=>{
      const url='https://example.org/'+i
      const market=scope==='国行'?'cn':'overseas'
      return {url,base:{url,region:market},version:'v'+i,date:'2026-12-24',fragmentId:'s1',admitted:true,
        scene:{...scene,market,theme:{text:'冬雪奇缘',refs:[1]},marketEvidence:[{scope,refs:[1]}]}}
    })
    return planActivities(units,{items:[]}).changes.filter(c=>c.kind==='create').map(c=>c.sources.length).sort()
  }
  assert.deepEqual(run(['国行','国行','美欧日','港版']),[1,1,2])
  assert.deepEqual(run([...Array(8).fill('国行'),'越南']),[1,8])
})

test('R1 待核发布不计反例，核对记录不能跨市场、版本或标签复用',()=>{
  const labels=groups(['1 甲×乙 秋季','2 ? 待核'],[1,2])
  const op={id:1,ids:[1],parties:['甲','乙'],market:'cn',evidence:'v1'}
  const verdict={[hash(op)]:{event:hash(labels[0]),content:true,market:true,wave:true,parties:true}}
  assert.equal(score(labels,[op],verdict).hit,1)
  assert.equal(score(labels,[{...op,market:'unknown'}],verdict).hit,0)
  assert.equal(score(labels,[{...op,evidence:'v2'}],verdict).hit,0)
  assert.equal(score([{...labels[0],note:'冬季'}],[op],verdict).hit,0)
  assert.deepEqual(score(labels,[{...op,ids:[2]}]).wrong,[])
})

test('R3 联名角色、所属机构、代言人与短片创作者不计入核心，明确三方仍保留',()=>{
  for (const [text,name,role,context,partnerRole] of [
    ['星河茶铺上线雨城主题联名，小猫等经典角色集体亮相。','小猫','character','character','ip'],
    ['星河茶铺携手晨光集团旗下人气角色雨城推出联名系列。','晨光集团','organization','organization','character'],
    ['星河茶铺携手雨城推出联名。品牌代言人蓝杉站台。','蓝杉','unknown','spokesperson','organization'],
    ['星河茶铺携手博主 @白果发布新春短片。此外品牌携手雨城，共创手作周边。','白果','unknown','creator','organization'],
    ['星河茶铺和雨城联合蓝杉共同设计联名套装。','蓝杉','organization',null,'ip']
  ]) {
    const roles=[participants[0],{...participants[1],role:partnerRole,refs:[context==='creator'?2:1]},
      {name,role,refs:[context==='spokesperson'?2:1]}]
    const r=bindResult({usage:{},recognition:{stage:'body',documents:[{docId:'d1',key:'x'}]},
      object:{stage:'body',schemaVersion:1,results:[{...scene,participants:roles}]}},
      {input:bodyInput({body:text}),stage:'body',key:'x',docId:'d1'})
    assert.equal(r.results[0].participants.length,context?2:3)
    if (context) assert.equal(r.results[0].contextParties[0].role,context)
    assert.equal(roles.length,3)
  }
})

test('R3 宣布人同名但未在所引句出现，仅清空该字段，错场引用仍拒绝',()=>{
  const result=bind({...scene,issuer:{name:'星河茶铺',refs:[2]}})
  assert.equal(result.results[0].issuer,null)
  assert.equal(result.isolated[0].path,'s1.issuer')
  assert(bind({...scene,issuer:{name:'星河茶铺',refs:[3]}}).reason)
})

test('R4 可选商品引用的无关发布不能拼成确认',()=>{
  const date='2026-12-24',checkedAt=date+'T03:00:00Z',url='https://socialbeta.com/campaign/12345'
  const row={url,title:'冬日',brand:'星河茶铺',ip_name:'雨城',pub_date:date,region:'unknown'}
  const doc={url,title:row.title,date,public:true,checkedAt,nativeReport:true,body:'星河茶铺与雨城联名。另一家企业正式上线会员系统。'}
  doc.recognition={docId:'d1',status:'cached',inputHash:hash(bodyInput(doc)),results:[{...scene,products:[{name:'会员系统',refs:[2]}]}]}
  assert(!reportedRelease(row,[doc],Date.parse(checkedAt)))
})

test('R7 代言人出镜的首图无独立图注时不自动采用',async()=>{
  const {leadPhoto}=await import('../discover.mjs')
  const doc={url:'https://socialbeta.com/campaign/12345',body,
    recognition:{status:'cached',results:[{...scene,contextParties:[{role:'spokesperson',name:'白果',refs:[2]}]}]}}
  const url='https://socialbeta.oss-cn-hangzhou.aliyuncs.com/upload/popup.jpg'
  const html=alt=>'<div class="cont_cam"><div class="content">'+body.split('。')[0]+'。<img src="'+url+'" alt="'+alt+'"></div></div>'
  assert.equal(leadPhoto(html('白果'),doc),undefined)
  assert.equal(leadPhoto(html('星河茶铺×雨城'),doc),url)
})

test('正文结束节点缺年份、同月区间与局部抽奖范围分别处理',()=>{
  const check=(raw,kind,scope,refs=[1])=>sceneIssue({...scene,events:[{kind,raw,scope,date:null,refs}]},{pub_date:'2026-11-05'},'2026-12-24')
  assert.match(check('11 月 25 日','end','活动'),/已过/)
  assert.match(check('11 月 15 日至 25 日','announce','展览'),/已过/)
  assert(!check('11月15日至25日','announce','开业期间'))
  assert(!check('11月15日至25日','sale','限定款',[2]))
  assert(!check('11月25日','end','抽奖'))
  assert(!check('12月25日','end','活动'))
  assert(!check('12月25日至1月2日','announce','展览'))
  assert(!check('11月25日','announce','活动'))
})

test('渠道的大量品牌促销与单纯服务更新不能当成联名',()=>{
  assert.match(sceneIssue({...scene,participants:[participants[0],{...participants[1],name:'18大品牌'}]}),/品牌数量/)
  const date='2026-12-24',checkedAt=date+'T03:00:00Z',url='https://socialbeta.com/campaign/12345'
  const row={url,title:'更新',brand:'星河茶铺',ip_name:'雨城',pub_date:date,region:'unknown'}
  const doc={url,title:row.title,date,public:true,checkedAt,nativeReport:true,body:'星河茶铺正式发布更新，加入对手机联动服务雨城的支持。'}
  doc.recognition={docId:'d1',status:'cached',inputHash:hash(bodyInput(doc)),results:[scene]}
  assert(!reportedRelease(row,[doc],Date.parse(checkedAt)))
})

test('R3 转盘仅限门店，未标范围的节点不能结束联名商品。明确联名截止仍有效',()=>{
  for (const [line,count] of [['主题店购物可参与转盘活动',0],['联名活动截止',1]]) {
    const raw='11月12日至15日'
    const result={...scene,products:[{name:'联名套餐',refs:[1]}],events:[{kind:'end',raw,refs:[2]}]}
    const checked=bindResult({usage:{},recognition:{stage:'body',documents:[{docId:'d1',key:'x'}]},
      object:{stage:'body',schemaVersion:1,results:[result]}},{input:bodyInput({body:'星河茶铺与雨城推出联名套餐。'+raw+line+'。'}),stage:'body',key:'x',docId:'d1'})
    assert.equal(checked.results[0].events.length,count)
    if (!count) assert(checked.isolated.some(x=>x.path==='s1.events[0].scope'))
  }
})
