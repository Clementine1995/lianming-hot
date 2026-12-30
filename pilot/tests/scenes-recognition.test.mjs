// SocialBeta 消费场景（socialbeta-scenes）的标题与正文识别接通回归。
// 三日审核里 52 篇消费场景稿件全部记为「标题来源未启用」，其中 46 篇已有可用正文。
// 这里用离线页面复现该链路，不发送任何真实模型请求。
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {execute} from '../daily.mjs'
import {discover,articleKey} from '../discover.mjs'
import {bodyInput,legacyRecognitionKey,legacyRecognitionKeys,recognitionKey,protocol} from '../recognition-protocol.mjs'
import {columnPeers} from '../recognition.mjs'
import {hash,shanghai} from '../store.mjs'

const {sources}=JSON.parse(readFileSync(new URL('../../sources.json',import.meta.url)))
const byId=id=>sources.find(s=>s.id===id)
const indexId='socialbeta-index',scenesId='socialbeta-scenes'
const date='2026-12-20',tags=['餐饮','快闪','限定产品']

// A：标题读不出双方（无关键词、只出现品牌一方）；正文用「合作」写明双方与赠品，不含 isCollab 词表里的字。
const blindTitle={id:29401,list:'MANNER 冬日限定新杯型上线',alt:'MANNER 冬日限定新杯型上线',
  body:'MANNER 与 KIRSH 合作推出冬日限定杯套，1月5日起在杭州门店随单赠送。'}
// B：标题写明联名，只在消费场景出现。
const scenesOnly={id:29402,list:'茉莉奶白 × 葡萄成熟时 主题快闪',alt:'茉莉奶白 × 葡萄成熟时 主题快闪',
  body:'茉莉奶白与《葡萄成熟时》合作的快闪店落地上海，联名杯套和徽章12月26日在静安门店发售。'}
// C：普通新品营销稿，标题与正文都没有合作事实。
const marketing={id:29403,list:'燕麦拿铁冬季回归',alt:'燕麦拿铁冬季回归',
  body:'MANNER 冬季回归燕麦拿铁，全国门店同步上线新杯型，会员可在小程序下单。'}
// D：总索引与消费场景同时发现同一篇，两个栏目给的是同一个标题（SocialBeta 列表与详情一致）。
const shared={id:29404,list:'喜茶 × 许飞 把歌写进杯子里',alt:'喜茶 × 许飞 把歌写进杯子里',
  body:'喜茶宣布与许飞联名，推出杯贴与小卡，12月25日在深圳门店发售。'}
// E：陌生品牌与陌生作品，词表里没有。
const unknown={id:29405,list:'青苔制造 × 雾中灯塔 首发',alt:'青苔制造 × 雾中灯塔 首发',
  body:'青苔制造与《雾中灯塔》联合推出联名徽章，12月28日在成都门店首发。'}
// F：只有「周边」这类旧词表才认得的合作，正文不含准入词表里的词。
const merch={id:29406,list:'这家店把角色做成了小东西',alt:'这家店把角色做成了小东西',
  body:'奈雪的茶把雾中灯塔角色做成了周边，12月30日在杭州门店随单赠送。'}
const all=[blindTitle,scenesOnly,marketing,shared,unknown,merch]
const url=a=>'https://socialbeta.com/campaign/'+a.id
const names=a=>a===unknown?['青苔制造','雾中灯塔']:a===shared?['喜茶','许飞']:
  a===scenesOnly?['茉莉奶白','葡萄成熟时']:a===blindTitle?['MANNER','KIRSH']:
  a===merch?['奈雪的茶','雾中灯塔']:[]
const scopeOf=line=>/杭州/.test(line)?'杭州门店':/静安|上海/.test(line)?'静安门店':
  /成都/.test(line)?'成都门店':/深圳/.test(line)?'深圳门店':'杭州门店'
const productOf=line=>/杯套/.test(line)?'冬日限定杯套':/徽章/.test(line)?'联名徽章':
  /杯贴/.test(line)?'杯贴':/周边/.test(line)?'周边':'联名杯套'

// 标题阶段只能看见标题文本，读不出双方时模型给出 non_collab。
const titleAnswer=(d,[brand,ip])=>{
  if (!brand) return {type:'non_collab',participants:[],announcement:'unknown',market:'unknown',needsBody:false}
  if (!d.title.includes(brand)||!d.title.includes(ip))
    return {type:'non_collab',participants:[],announcement:'unknown',market:'unknown',needsBody:false}
  return {type:'collab',participants:[{name:brand,role:'brand',refs:[0]},{name:ip,role:'ip',refs:[0]}],
    announcement:'unknown',market:'unknown',needsBody:true}
}
const bodyAnswer=(d,[brand,ip])=>{
  if (!brand) return {type:'non_collab',participants:[],announcement:'unknown',market:'unknown'}
  const line=d.sentences[0][1]
  if (!line.includes(brand)||!line.includes(ip))
    return {type:'uncertain',participants:[{name:brand,role:'brand',refs:[1]}],announcement:'unknown',market:'unknown'}
  return {fragmentId:'s1',type:'collab',announcement:'claimed',market:'cn',
    participants:[{name:brand,role:'brand',refs:[1]},{name:ip,role:brand==='MANNER'?'brand':'ip',refs:[1]}],
    issuer:{name:brand,refs:[1]},marketEvidence:[{scope:scopeOf(line),refs:[1]}],
    products:[{name:productOf(line),refs:[1]}],contextParties:[],conflicts:[],missing:['end_date']}
}
const reply=(d,stage)=>{
  const article=all.find(a=>a.list===d.title||a.alt===d.title)
  if (!article) throw Error('离线样本外的标题 '+d.title)
  return {docId:d.docId,...(stage==='title'?titleAnswer:bodyAnswer)(d,names(article))}
}

function harness({scope,entries=[byId(indexId),{...byId(scenesId),tags}]}) {
  const blocked=new Set(),pages=new Map()
  const card=(a,field)=>`<li><div class="tit"><a href="${url(a)}">${a[field]}</a></div><div class="date">${date}</div></li>`
  pages.set(byId(indexId).url,[shared].map(a=>card(a,'list')).join(''))
  for (const tag of tags)
    pages.set(byId(scenesId).urlTemplate.replace('{tag}',encodeURIComponent(tag)),all.map(a=>card(a,'alt')).join(''))
  for (const a of all) pages.set(url(a),`<title>${a.list}｜SocialBeta</title>`+
    `<div class="info_cam">${date}</div><div class="cont_cam"><div class="content">${a.body}</div></div>`)
  const disk={'ledger.json':{_meta:{historicalReserved:488440}},
    'deepseek.json':{collect:true,perRunLimit:20,dailyCapMicros:1000000,...(scope?{recognition:scope}:{})}}
  const storage={read:(k,v)=>structuredClone(disk[k]??v),save:(k,v)=>{disk[k]=JSON.parse(JSON.stringify(v))}}
  const sent=[],reads=[]
  let now=Date.parse(date+'T12:00:00Z'),batch
  const model={send:async (_,payload)=>{
    if(!payload)return 2000000
    const {stage,documents}=JSON.parse(JSON.parse(payload).messages[1].content)
    sent.push({stage,ids:documents.map(d=>d.docId),titles:documents.map(d=>d.title)})
    return {usage:{input:100,hit:0,output:50},
      rows:[{schemaVersion:1,stage,results:documents.toReversed().map(d=>reply(d,stage))}]}
  }}
  const read=async u=>{reads.push(u);if(blocked.has(u))throw Error('原文读取失败');if(!pages.has(u))throw Error('缺离线页面 '+u);return pages.get(u)}
  const options={clock:()=>now,storage,model,readArticle:read,delayMs:0,
    collect:o=>discover({...o,read,delayMs:0,sources:entries})}
  const run=async (mode,...args)=>execute(['--'+mode,'--batch',batch,...args],options)
  return {disk,sent,reads,run,
    scan:async name=>{batch=shanghai(now)+'-'+name;return run('scan','--sources',entries.map(s=>s.id).join(',')
    )},
    file:k=>disk['daily/'+batch+'/'+k+'.json'],
    batchName:()=>batch,now:()=>now,
    block:u=>blocked.add(u),unblock:u=>blocked.delete(u),
    tomorrow:()=>{now+=86400000}}
}
// 生产当前配置：只启用总索引。
const prod={titles:[indexId],bodies:[indexId]}
// 接通消费场景：标题与正文两阶段都列入。
const both={titles:[indexId,scenesId],bodies:[indexId,scenesId]}
const reportOf=h=>h.file('recognition')
const item=(h,u)=>reportOf(h).items.find(i=>i.url===u)
const bodyTitles=h=>h.sent.filter(s=>s.stage==='body').flatMap(s=>s.titles)

test('消费场景未列入识别范围时逐篇留原因，整批单列待接通入口',async()=>{
  const h=harness({scope:prod})
  await h.scan()
  const {summary}=await h.run('recognize')
  const scenes=summary.bySource.find(s=>s.sourceId===scenesId)
  assert.equal(scenes.title.fresh,0,'未启用的入口不该声称已识别')
  assert.ok(scenes.missed>=4)
  const disabled=reportOf(h).excluded.filter(x=>x.sourceId===scenesId)
  assert.ok(disabled.length&&disabled.every(x=>x.reason==='标题来源未启用'))
  // 总索引已识别的那一篇不算损失，其余四篇整篇没进识别，且正文都已在手
  const lost=[...new Set(disabled.filter(x=>!x.alsoRecognized).map(x=>x.url))].sort()
  assert.deepEqual(lost,[blindTitle,scenesOnly,marketing,unknown,merch].map(url).sort())
  assert.ok(disabled.some(x=>x.url===url(shared)&&x.alsoRecognized),'同一篇由其他入口识别应标出来')
  assert.equal(lost.filter(u=>h.file('raw').items.some(d=>d.url===u&&d.body)).length,5,'消费场景正文应已在手')
  // 报告必须单独说明「入口已适配但未启用」、涉及多少篇、多少篇已有正文，以及要改的配置键
  assert.ok(Array.isArray(summary.unwired),'summary.unwired 缺失')
  const gap=summary.unwired.find(x=>x.sourceId===scenesId)
  assert.ok(gap,'未单列消费场景入口缺口')
  assert.deepEqual(gap.stages,['titles','bodies'])
  assert.equal(gap.config,'recognition.titles, recognition.bodies')
  assert.equal(gap.listed,6)
  assert.equal(gap.recognizedElsewhere,1)
  assert.equal(gap.withBody,5)
})

test('消费场景接通后同一篇进入标题与正文两阶段识别',async()=>{
  const h=harness({scope:both})
  await h.scan()
  const {summary}=await h.run('recognize')
  for (const a of [scenesOnly,unknown]) {
    const i=item(h,url(a))
    assert.ok(i,`${a.list} 未登记`)
    assert.equal(i.title.status,'recognized',`${a.list} 标题未识别`)
    assert.equal(i.body.status,'recognized',`${a.list} 正文未识别：${i.body.reason??''}`)
    assert.equal(i.sourceId,scenesId)
  }
  assert.equal(summary.unwired.find(x=>x.sourceId===scenesId),undefined)
  assert.equal(summary.body.fresh,5)
  assert.equal(summary.calls,7)
  await h.run('plan','--no-images')
  const admitted=h.file('admission').items.map(x=>x.base.url)
  for (const a of [blindTitle,scenesOnly,unknown]) assert.ok(admitted.includes(url(a)),a.list+' 未准入')
  assert.ok(!admitted.includes(url(marketing)),'普通新品不应随信源接通一起放行')
})

test('标题读不出双方时不凭标题丢弃已有有效正文',async()=>{
  const h=harness({scope:both})
  await h.scan()
  await h.run('recognize')
  const i=item(h,url(blindTitle))
  assert.equal(i.title.results[0].type,'non_collab')
  assert.equal(i.body.status,'recognized','仅凭标题否决了已有正文的潜在联名：'+(i.body.reason??''))
  assert.equal(i.body.results[0].participants.length,2)
  assert.equal(item(h,url(marketing)).body.status,'skipped')
  assert.match(item(h,url(marketing)).body.reason,/明确无关/)
})

test('陌生品牌与陌生作品不因词表缺失在标题阶段丢弃',async()=>{
  const h=harness({scope:both})
  await h.scan()
  await h.run('recognize')
  assert.equal(item(h,url(unknown)).body.status,'recognized')
  await h.run('plan','--no-images')
  const row=h.file('pool').proposed.find(r=>r.url===url(unknown))
  assert.ok(row,'陌生组合未生成本轮目标')
  assert.deepEqual([row.brand,row.ip_name],['青苔制造','雾中灯塔'])
})

test('总索引与消费场景发现同一篇只留一条并只发一次正文请求',async()=>{
  const h=harness({scope:both})
  await h.scan()
  const {summary}=await h.run('recognize')
  const same=reportOf(h).items.filter(i=>i.url===url(shared))
  assert.equal(same.length,1,'同一篇应合并为一条识别记录')
  assert.equal(same[0].sourceId,scenesId,'合并后应按已授权的正文入口登记')
  assert.equal(bodyTitles(h).filter(t=>t===shared.list).length,1,'同一份正文重复计费')
  assert.equal(summary.duplicates,13,'三个栏目的重复清单未合并')
  assert.equal(summary.body.fresh,5)
  assert.equal(summary.body.calls,5)
  await h.run('plan','--no-images')
  assert.equal(h.file('pool').items.filter(x=>x.url===url(shared)).length,1)
  assert.equal(h.file('admission').items.filter(x=>x.base.url===url(shared)).length,1)
})

test('次日重复发现同一篇只核对缓存，不重复付费',async()=>{
  const h=harness({scope:both})
  await h.scan()
  assert.ok((await h.run('recognize')).summary.calls)
  h.tomorrow()
  await h.scan('reuse')
  const day2=await h.run('recognize')
  assert.equal(day2.summary.calls,0,'同一篇正文次日重新付费核读')
  assert.equal(day2.summary.title.cached,6)
  assert.equal(day2.summary.body.cached,3)
  assert.deepEqual(reportOf(h).items.map(i=>[i.url.slice(-5),i.title.status,i.body.status]),
    [[29404,'cached','cached'],[29401,'cached','skipped'],[29402,'cached','cached'],
      [29403,'cached','skipped'],[29405,'cached','cached'],[29406,'cached','skipped']].map(([id,a,b])=>[String(id),a,b]))
})

test('接通消费场景不改变总索引原有识别与准入',async()=>{
  const pick=s=>{const x=s.summary.bySource.find(y=>y.sourceId===indexId)
    return [x.listed,x.restricted,x.missed,x.title.fresh,x.title.calls,x.body.fresh,x.body.calls]}
  const a=harness({scope:prod})
  await a.scan()
  const before=await a.run('recognize')
  const b=harness({scope:both})
  await b.scan()
  const after=await b.run('recognize')
  assert.deepEqual(pick(before),pick(after),'总索引识别结果因消费场景接通而变化')
  assert.ok(!after.summary.bySource.find(s=>s.sourceId===scenesId).error)
  await a.run('plan','--no-images')
  await b.run('plan','--no-images')
  assert.deepEqual(b.file('admission').items.map(x=>x.base.url).filter(u=>u===url(shared)),
    a.file('admission').items.map(x=>x.base.url).filter(u=>u===url(shared)))
})

test('识别配置整体缺失时明确报错，不静默当作模型判定无合作',async()=>{
  const h=harness({scope:undefined})
  await h.scan()
  await assert.rejects(h.run('recognize'),/未单独启用前置识别来源/)
})

// 整改 P0：正文线索只能放宽，不能把原先只认「周边」「IP」的有效线索变成漏放。
test('正文只写「周边」时仍按旧词表进入识别',async()=>{
  const h=harness({scope:both})
  await h.scan()
  await h.run('recognize')
  const i=item(h,url(merch))
  assert.equal(i.title.results[0].type,'non_collab')
  assert.equal(i.body.status,'recognized','旧词表认得的合作被新条件跳过：'+(i.body.reason??''))
  assert.equal(i.body.results[0].products[0].name,'周边')
})

// 整改 P0：首日因额度停住的正文，次日不能因为扫描清单没带正文就仅凭标题结清并丢掉待办。
test('首日正文延期后次日既不静默结清也不丢待办',async()=>{
  const h=harness({scope:both})
  await h.scan()
  const day1=await h.run('recognize','--max-calls','1')
  assert.ok(day1.summary.body.deferred,'首日没有延期样本')
  const queued=reportOf(h).waiting.filter(w=>w.stage==='body').map(w=>w.url)
  assert.ok(queued.includes(url(blindTitle)),JSON.stringify(reportOf(h).waiting.map(w=>[w.stage,w.url])))
  h.tomorrow()
  await h.scan('carry')
  assert.ok(!h.file('raw').items.some(d=>d.url===url(blindTitle)&&d.body),'本用例需要次日扫描不带该正文')
  await h.run('recognize')
  const i=item(h,url(blindTitle))
  if (i.body.status==='skipped')
    assert.ok(reportOf(h).waiting.some(w=>w.stage==='body'&&w.url===url(blindTitle)),
      '延期正文次日既没识别也没保留待办，属跨日漏收')
  else assert.ok(['recognized','cached'].includes(i.body.status),i.body.reason)
})

// 整改 P1：同一篇从总索引切到消费场景，内容逐字未变时不得重新付费。
test('入口切换后内容未变仍复用识别缓存',async()=>{
  const scope={titles:[indexId],bodies:[indexId]}
  const h=harness({scope})
  await h.scan()
  await h.run('recognize')
  assert.equal(item(h,url(shared)).sourceId,indexId)
  assert.ok(bodyTitles(h).includes(shared.list))
  const before=h.sent.length
  h.tomorrow()
  scope.titles.push(scenesId)
  scope.bodies.push(scenesId)
  await h.scan('switched')
  await h.run('recognize')
  const i=item(h,url(shared))
  assert.equal(i.sourceId,scenesId,'入口未切换说明样本无效')
  assert.equal(i.body.status,'cached','同一篇正文换栏目后重新付费')
  assert.ok(!h.sent.slice(before).filter(s=>s.stage==='body').flatMap(s=>s.titles).includes(shared.list),
    '同一份正文重复发送')
})

// 整改 P1：未接通告警要真正进入日报，延期条目不能被算成已由其他入口识别。
test('未接通告警进入日报且延期条目不计为已识别',async()=>{  const h=harness({scope:prod})
  await h.scan()
  await h.run('recognize','--max-calls','1')
  const report=reportOf(h)
  const gap=report.summary.unwired.find(x=>x.sourceId===scenesId)
  assert.ok(gap)
  // 总索引那一篇正文还在延期，没有可用正文结果，不能算已覆盖
  assert.equal(gap.recognizedElsewhere,0,JSON.stringify(report.items.map(i=>[i.url.slice(-5),i.body.status])))
  assert.equal(gap.withBody,gap.listed)
  assert.ok(!report.excluded.some(x=>x.alsoRecognized))
  const {collectionSummary,renderSummaryMd}=await import('../report.mjs')
  const summary=collectionSummary(h.batchName(),{
    'recognition.json':report,'raw.json':h.file('raw'),'scan.json':h.file('scan'),
    'discovery.json':h.file('discovery'),'queue.json':h.file('queue'),
    'admission.json':h.file('admission')},{mode:'model',now:h.now()})
  assert.deepEqual(summary.recognition.unwired.map(x=>x.sourceId),[scenesId],'未接通告警没进日报数据层')
  assert.match(renderSummaryMd(summary),/应启用未接通/)
  assert.match(renderSummaryMd(summary),new RegExp(scenesId))
})

// 整改 P0：升级前已结算的账本用旧键（含 sourceId）。新键未命中时须回查旧键，
// 且只能读、不得改写历史请求，同一篇未变化的文章升级前后不应再产生模型调用。
test('旧版账本升级到去 sourceId 的新键后不重复付费且不改历史',async()=>{
  const h=harness({scope:both})
  await h.scan()
  const day1=await h.run('recognize')
  assert.ok(day1.summary.calls)
  const rep=h.file('recognition'),v=rep.versions,mode=rep.mode
  const before=structuredClone(h.disk['ledger.json'])
  const ids=Object.keys(before).filter(k=>before[k].usage)
  assert.ok(ids.length)
  // 把首日账本里的文档键换成改造前的旧公式，模拟执行机升级后留下的历史缓存。
  const docs=new Map(h.file('raw').items.map(d=>[articleKey(d.url),d]))
  for (const id of ids) {
    const row=before[id]
    if (row.recognition.recheck) continue
    for (const doc of row.recognition.documents) {
      const item=rep.items.find(i=>i.docId===doc.docId)
      const stage=row.recognition.stage
      const source=stage==='body'?docs.get(articleKey(item.url)):item
      doc.key=legacyRecognitionKey(mode,articleKey(item.url),stage,item[stage].inputHash,v,source)
    }
  }
  h.disk['ledger.json']=before
  h.tomorrow()
  await h.scan('upgraded')
  const day2=await h.run('recognize')
  assert.equal(day2.summary.calls,0,'旧账本升级后同一篇未变化的文章重新付费')
  assert.ok(day2.summary.body.cached>=1,JSON.stringify(day2.summary.body))
  assert.ok(day2.summary.title.cached>=1)
  // 历史账本只读：原始请求、结算记录和预留全部原样保留，未新增也未改写。
  const after=h.disk['ledger.json']
  assert.deepEqual(Object.keys(after).sort(),Object.keys(before).sort(),'升级复用改写或新增了账本记录')
  for (const id of ids) assert.deepEqual(after[id],before[id],id+' 历史账本被改写')
  // 复用必须仍指向原请求记录，保留 requestId 与 requestBatch 可追溯。
  for (const i of h.file('recognition').items) for (const stage of ['title','body']) {
    const t=i[stage]
    if (!t?.requestId) continue
    assert.ok(ids.includes(t.requestId),`${stage} 未绑定原始 requestId`)
    assert.equal(t.requestBatch,day1.summary.batch??before[t.requestId].recognition.batch)
    assert.ok(before[t.requestId].usage,`${stage} 绑到了未结算请求`)
  }
})

// 整改 P0：首日额度不足延期，次日原文读取失败不得判为无关，待办按原等待时间保留，第三日恢复。
test('首日延期、次日原文失败、第三日恢复仍能识别',async()=>{
  const h=harness({scope:both})
  await h.scan()
  const day1=await h.run('recognize','--max-calls','2')
  const queued1=reportOf(h).waiting.filter(w=>w.stage==='body'&&w.url===url(blindTitle))
  assert.equal(queued1.length,1,JSON.stringify(reportOf(h).waiting.map(w=>[w.stage,w.url])))
  assert.equal(queued1[0].since,date,'首日待办未记录等待时间')
  assert.ok(item(h,url(blindTitle)).body.status==='deferred')
  h.tomorrow()
  h.block(url(blindTitle))
  await h.scan('readfail')
  await h.run('recognize')
  const i2=item(h,url(blindTitle))
  assert.notEqual(i2.body.status,'skipped','原文读取失败被当成无合作事实结清')
  assert.equal(i2.body.status,'deferred')
  assert.ok(i2.body.reason,i2.body.reason)
  const queued2=reportOf(h).waiting.filter(w=>w.stage==='body'&&w.url===url(blindTitle))
  assert.equal(queued2.length,1,'次日原文失败后待办丢失')
  assert.equal(queued2[0].since,date,'待办未沿用原始等待时间')
  h.tomorrow()
  h.unblock(url(blindTitle))
  await h.scan('recovered')
  const day3=await h.run('recognize')
  const i3=item(h,url(blindTitle))
  assert.equal(i3.body.status,'recognized','第三日原文恢复后仍未识别：'+(i3.body.reason??''))
  assert.equal(i3.body.results[0].participants.length,2)
  assert.ok(!day3.summary.waitingByStage?.body,'恢复后仍留有正文待办')
})


// P1-1：旧缓存键只按当前入口查找时，换栏目后的同一篇文章会标题延期、正文跳过。
// 同一规范 URL、相同输入摘要、相同协议和同一发行主体时，允许验证完整历史请求后跨栏目复用。
test('同发行主体换栏目：旧缓存键跨栏目安全复用且不改写历史账本',async()=>{
  const entries=[byId(indexId)]
  const day1Scope={titles:[indexId],bodies:[indexId]}
  const h=harness({scope:day1Scope,entries})
  await h.scan()
  const first=await h.run('recognize')
  assert.ok(first.summary.calls>0)
  const rep=h.file('recognition'),v=rep.versions,mode=rep.mode
  const before=structuredClone(h.disk['ledger.json'])
  const ids=Object.keys(before).filter(k=>before[k].usage)
  assert.ok(ids.length)
  const docs=new Map(h.file('raw').items.map(d=>[articleKey(d.url),d]))
  // 模拟升级前账本：文档键仍带旧栏目 sourceId（总索引）。
  for (const id of ids) {
    const row=before[id]
    if (row.recognition.recheck) continue
    for (const doc of row.recognition.documents) {
      const item=rep.items.find(i=>i.docId===doc.docId)
      const stage=row.recognition.stage
      const source=stage==='body'?docs.get(articleKey(item.url)):item
      doc.key=legacyRecognitionKey(mode,articleKey(item.url),stage,item[stage].inputHash,v,source)
    }
  }
  h.disk['ledger.json']=before
  // 次日只从消费场景入口发现同一篇文章，且识别范围也只保留该入口。
  entries.splice(0,entries.length,{...byId(scenesId),tags})
  const day2Scope={titles:[scenesId],bodies:[scenesId]}
  Object.assign(h.disk['deepseek.json'],{recognition:day2Scope})
  const sentBefore=h.sent.length
  h.tomorrow()
  await h.scan('cross-column')
  await h.run('recognize')
  const row=item(h,url(shared))
  assert.equal(row.sourceId,scenesId)
  assert.equal(row.title.status,'cached','标题未复用跨栏目旧缓存')
  assert.equal(row.body.status,'cached','正文未复用跨栏目旧缓存')
  assert.ok(ids.includes(row.title.requestId)&&ids.includes(row.body.requestId),'必须保留原 requestId')
  // 同一篇换栏目后不再发送模型请求；其他新发现稿件正常处理。
  assert.ok(!h.sent.slice(sentBefore).flatMap(s=>s.stage==='title'?s.titles:s.titles).includes(shared.list),
    '同一篇换栏目后重复付费')
  // 历史账本条目只读且响应完整保留，新稿件另记新请求。
  const after=h.disk['ledger.json']
  for (const id of ids) assert.deepEqual(after[id],before[id],'历史账本被改写 '+id)
})

test('跨栏目旧键只限普通媒体；带账号、媒体摘要、原帖作者或 via 的入口不得跨栏目复用',()=>{
  const versions={model:'m',schema:1,body:'b',title:'t'}
  const base={sourceId:'socialbeta-index',title:'同一篇'}
  const scenes={sourceId:'socialbeta-scenes',title:'同一篇'}
  assert.equal(recognitionKey('deepseek','u','title','h',versions,base),recognitionKey('deepseek','u','title','h',versions,scenes),
    '新键不应包含 sourceId')
  assert.notEqual(legacyRecognitionKey('deepseek','u','title','h',versions,base),legacyRecognitionKey('deepseek','u','title','h',versions,scenes))
  const peers=['socialbeta-index','socialbeta-crossmarketing']
  const keys=legacyRecognitionKeys('deepseek','u','title','h',versions,scenes,peers)
  assert.equal(keys.length,3)
  assert.ok(keys.includes(legacyRecognitionKey('deepseek','u','title','h',versions,base)))
  // 输入摘要或协议变化：旧键不命中。
  assert.ok(!keys.includes(legacyRecognitionKey('deepseek','u','title','h2',versions,base)))
  assert.ok(!legacyRecognitionKeys('deepseek','u','title','h',{...versions,model:'m2'},scenes,peers)
    .includes(legacyRecognitionKey('deepseek','u','title','h',versions,base)))
  // 身份约束入口禁止跨栏目候选键。
  for (const extra of [{accountId:'acc1'},{mediaDigest:'md1'},{identity:{author:'作者'}},{via:'https://media.example/a'}]) {
    assert.deepEqual(legacyRecognitionKeys('deepseek','u','title','h',versions,{...scenes,...extra},peers),
      [legacyRecognitionKey('deepseek','u','title','h',versions,{...scenes,...extra})],JSON.stringify(extra))
  }
  // 实际栏目配置：SocialBeta 普通栏目可互为候选；品牌账号/微博/微信入口不跨栏目。
  assert.ok(columnPeers({sourceId:'socialbeta-scenes'}).includes('socialbeta-index'))
  assert.deepEqual(columnPeers({sourceId:'socialbeta-scenes',accountId:'1726303567'}),[])
  assert.deepEqual(columnPeers({sourceId:'brand-posts',accountId:'1726303567'}),[])
  assert.deepEqual(columnPeers({sourceId:'linked-weibo',via:'https://socialbeta.com/campaign/1'}),[])
})
