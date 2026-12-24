import assert from 'node:assert/strict'
import test from 'node:test'
import { allowed, makeInput } from '../intake.mjs'
import { index } from '../store.mjs'
import { dailyBatch, historyIndex, processBatch } from '../workbuddy.mjs'

const date='2026-12-18', batch=date+'-01', checkedAt=date+'T02:00:00Z'
const now=Date.parse(checkedAt)+60000
const url='https://socialbeta.com/campaign/12345'
const names=['灯塔咖啡','星屿城']
const doc={url,title:names.join(' × ')+' 冬季联名',date,checkedAt,public:true,
  body:'灯塔咖啡携手星屿城正式推出联名陶瓷杯。联名陶瓷杯售价29元。12月23日在上海门店发售。'}
const facts=[['合作',names,[1]],['商品','联名陶瓷杯',[1]],['单品价','联名陶瓷杯',[2],'29元']]
const official={url:'https://brand.example.org/post',name:'灯塔咖啡官方',date,product:'陶瓷杯',
  quote:'灯塔咖啡 × 星屿城联名陶瓷杯将在上海门店发售。'}
const decision=({batch,inputHash,items})=>({batch,inputHash,items:[{
  url,action:'新增',version:items[0].version,brand:names[0],ip_name:names[1],
  region:'cn',guide:[1,2],checkedAt,official,
}]})

// 所有分支都注入内存账本、模拟余额 / 模型及持久化函数。禁止触碰本机密钥和付费接口。
function fixture({history=[],fail=false}={}) {
  const ledger={_meta:{historicalReserved:488440}}
  const sent=[],saved=[],access=[]
  const model={clock:()=>now,
    key(){ access.push('key'); return 'stub' },
    async send(token,payload){
      if (!payload) { access.push('balance'); return 5e6 }
      sent.push(payload)
      if (fail) throw Error('模拟断线')
      return {usage:{input:80,hit:0,output:40},rows:structuredClone(facts)}
    },
    persist(){ saved.push(structuredClone(ledger)) },
  }
  const run=(items=[doc],options={})=>processBatch({batch,items},
    {batch,now,base:index(history),ledger,model,...options})
  return {run,sent,saved,access,ledger,model}
}

test('WorkBuddy 仅处理指定上海日批次，默认离线且不读密钥',async()=>{
  const {run,sent,saved,access}=fixture()
  const report=await run()
  assert.equal(report.batch,batch)
  assert.equal(report.budget.calls,0)
  assert.equal(report.ready.length,0)
  await assert.rejects(run([doc],{live:true,batch:date+'-02'}))
  await assert.rejects(run([doc],{live:true,now:Date.parse(date+'T16:00:00Z')}))
  await assert.rejects(run([doc],{live:true,maxCalls:101}))
  assert.deepEqual([sent,saved,access],[[],[],[]])
})

test('WorkBuddy 跳过非合作、过期、私有、未标公开、核读时间异常和传闻文章',async()=>{
  const {run,access,sent}=fixture()
  const invalid=[
    {title:'冬日杯具清洗方法',body:'清洗后请务必擦干。'},
    {date:'2026-12-15'}, {date:'2026-12-19'},
    {url:'https://private.example.org/doc'}, {url:url+'?token=example'},
    {public:false}, {public:undefined},
    {body:doc.body+'ＡＰＩ＿ＫＥＹ＝internal'}, {body:doc.body+'手机 13800000000'},
    {hasGuide:true}, {dateWithdrawn:true}, {dateConflict:true}, {unavailable:true},
    {title:'联名报道 token=private'}, {body:doc.body+' 联系人 service@example.org'},
    {checkedAt:'2026-12-17T02:00:00Z'}, {checkedAt:date+'T02:09:00Z'}, {checkedAt:'bad'},
    {title:'网传灯塔咖啡 × 星屿城联名'}, {body:'尚未官宣。'+doc.body},
  ].map((change,i)=>({...doc,url:url+i,...change}))
  const report=await run(invalid,{live:true})
  assert.equal(report.skipped.length+report.paused.length,invalid.length)
  assert.equal(report.ready.length,0)
  assert.deepEqual([sent,access],[[],[]])
})

test('WorkBuddy 同一网址重复只分析一次，正文冲突时整组拒绝',async()=>{
  const same=fixture()
  const report=await same.run([doc,{...doc}],{live:true})
  assert.equal(same.sent.length,1)
  assert.equal(report.items.length,1)
  const conflict=fixture()
  const held=await conflict.run([doc,{...doc,body:doc.body.replace('29元','39元')},doc],{live:true})
  assert.equal(conflict.sent.length,0)
  assert.equal(held.items.length,0)
  assert.equal(held.ready.length,0)
})

test('WorkBuddy 只发送本批正文，按缺口补齐，较低上限生效',async()=>{
  const items=Array.from({length:5},(_,i)=>({...doc,url:url+i,body:doc.body+'本轮样本'+i+'。'}))
  for (const [options,limit] of [[{},5],[{maxCalls:1},1]]) {
    const {run,sent}=fixture()
    const result=await run(items,{live:true,...options})
    assert.equal(result.budget.calls,limit)
    assert.equal(sent.length,limit)
    for (const payload of sent) assert.match(payload,/本轮样本[0-4]/)
    assert.equal(result.ready.length,0)
  }
})

test('WorkBuddy 按当日计费，预算用尽时不读密钥也不发正文',async()=>{
  const {run,ledger,access,sent}=fixture()
  ledger.used={at:checkedAt,reserved:1000000,usage:{input:500000,hit:0,output:0}}
  const report=await run([doc],{live:true})
  assert.equal(report.totals.daily.committed,1000000)
  assert.match(report.budget.stopped,/不足/)
  assert.deepEqual([access,sent],[[],[]])
})

test('WorkBuddy 同批重放命中账本，需本批当日一手核验才能交出基础建议',async()=>{
  const {run,sent,saved}=fixture()
  const first=await run([doc],{live:true})
  assert.equal(first.ready.length,0)
  assert.equal(first.items[0].guide.length,2)
  assert.equal(first.totals.paid,1)
  assert.ok(first.totals.reserved>488440)
  assert.equal(saved.length,2)
  const decisions=decision(first)
  const replay=await run([doc],{live:true})
  assert.equal(replay.budget.cached,1)
  await assert.rejects(run([doc],{live:true,decisions}))
  await assert.rejects(run([doc],{decisions:{...decisions,batch:date+'-03'}}))
  await assert.rejects(run([{...doc,body:doc.body.replace('29元','39元')}],{decisions}))
  const again=await run([doc],{decisions})
  assert.equal(again.inputHash,first.inputHash)
  assert.equal(again.budget.calls,0)
  assert.equal(sent.length,1)
  assert.equal(again.ready.length,1)
  assert.equal(again.ready[0].base.url,url)
  assert.equal(again.ready[0].guide[1].text,'联名陶瓷杯售价29元')
  for (const patch of [{version:'旧版本'},{official:null},{official:{...official,url}},
    {official:{...official,url:'https://socialbeta.com./campaign/12345'}},
    {checkedAt:'2026-12-17T02:00:00Z'}]) {
    const held=await run([doc],{decisions:{...decisions,items:[{...decisions.items[0],...patch}]}})
    assert.equal(held.ready.length,0)
  }
})

test('NOWRE 尾斜杠不重复支付，选中的价格句也要核对波次',async()=>{
  const nowre={...doc,url:'https://nowre.com/fashion/12345/test'}
  const {run,sent}=fixture()
  await run([nowre,{...nowre,url:nowre.url+'/'}],{live:true})
  assert.equal(sent.length,1)
  const items=[{...doc,body:doc.body.replace('联名陶瓷杯售价','第二弹联名陶瓷杯售价')}]
  const first=await run(items,{live:true})
  const review=await run(items,{decisions:decision(first)})
  assert.equal(review.ready.length,0)
  assert.match(review.items[0].reason,/波次/)
})

test('WorkBuddy 已收录的主链接和关联链接只待比，不能新增',async()=>{
  for (const old of [{url},{url:'https://brand.example.org/old',also_urls:JSON.stringify([url])}]) {
    const {run}=fixture({history:[{id:21,title:doc.title,pub_date:date,...old}]})
    const reviewed=await run([doc],{live:true})
    assert.equal(reviewed.items[0].kind,'已有网址')
    assert.equal(reviewed.items[0].reference.id,21)
    const held=await run([doc],{decisions:decision(reviewed)})
    assert.equal(held.ready.length,0)
  }
})

test('WorkBuddy 模型断线不自动审批，未结算时重放零重试',async()=>{
  const {run,sent}=fixture({fail:true})
  for (let i=0;i<2;i++) {
    const report=await run([doc],{live:true})
    assert.equal(report.ready.length,0)
    assert.equal(report.totals.pending,1)
    assert.match(report.budget.stopped,/未结算/)
  }
  assert.equal(sent.length,1)
})

test('同日补跑只付未处理的第五篇，先落账后发送，旧标记不再阻拦',async()=>{
  const {model,ledger,sent,access}=fixture()
  const disk=new Map()
  const storage={read:k=>disk.get(k),save:(k,v)=>disk.set(k,structuredClone(v))}
  const send=model.send
  model.send=async(key,payload)=>{
    if (payload) {
      assert.equal(disk.get('workbuddy/'+date+'-paid.json').batch,'old')
      const pending=Object.values(disk.get('ledger.json')).filter(r=>r.reserved && !r.usage)
      assert.equal(pending.length,1)
    }
    return send(key,payload)
  }
  const items=Array.from({length:5},(_,i)=>({...doc,url:url+i}))
  const daily=(id,live,maxCalls)=>dailyBatch({batch:id,items},{batch:id,live,now,ledger,model,maxCalls,base:index([])},storage)
  await daily(batch,false)
  assert.equal(disk.size,0)
  disk.set('workbuddy/'+date+'-paid.json',{batch:'old'})
  assert.equal((await daily(batch,true,4)).budget.calls,4)
  assert.equal((await daily(date+'-02',true)).budget.calls,1)
  const before=access.length
  for (const id of [batch,date+'-02']) {
    const result=await daily(id,true)
    assert.equal(result.replay,true)
    assert.equal(result.budget.calls,0)
    assert.equal(result.budget.cached,5)
  }
  assert.equal(access.length,before)
  assert.equal(sent.length,5)
})

test('国内优先，正文里带凭据和过长文章不交给模型，其他输入字段不进请求',async()=>{
  const {run,sent}=fixture()
  const overseas={...doc,url:url+'1',body:doc.body.replace('上海','东京')}
  const result=await run([overseas,{...doc,internal:'站长内部备注'},
    {...doc,url:url+'2',body:doc.body+'?sharecode=mock'},
    {...doc,url:url+'3',body:doc.body+'测'.repeat(20001)}],{live:true,maxCalls:1})
  assert.equal(result.skipped.length,2)
  assert.equal(sent.length,1)
  assert.match(sent[0],/上海/)
  assert.doesNotMatch(sent[0],/东京|内部备注|sharecode/)
})

test('自动选稿对齐主链接、当批拟新增和已入库缺口，同档按市场排序并逐条算覆盖',async()=>{
  const a={...doc,title:'灯塔咖啡的新搭档？',date}
  const b={...doc,url:'https://www.gamersky.com/hardware/202612/1234567.shtml',body:doc.body.replace('上海','东京')}
  const c={...doc,url:'https://www.bjnews.com.cn/detail/123456789.html'}
  const missing={...doc,url:'https://www.163.com/dy/article/ABCDEFGH12345678.html'}
  const target=({url,title,date},id)=>({url,title,pub_date:date,id,brand:names[0],ip_name:names[1],region:'cn',
    official:{...official,region:'cn',action:'已核官宣',checkedAt}})
  const snapshot={readAt:checkedAt,items:[target(a,21),target(c,23)],detailsAvailable:true,
    details:[{collab_id:23,state:'withheld'}]}
  const pool={batch,proposed:[target(b),target(missing)],items:[b,a,c,{...doc,url:url+'9'}]}
  const {model,ledger,sent}=fixture()
  const input=makeInput(pool,snapshot,now)
  const report=await processBatch(input,{batch,now,base:index(snapshot.items),ledger,model,live:true})
  assert.equal(report.coverage.unrelated,1)
  assert.equal(report.coverage.rate,0.5)
  assert.equal(report.coverage.reviewed,2)
  assert.equal(sent.length,2)
  // 同档（都是当天 P1）时国内先于海外：a 为国内，b 为东京。
  assert.match(sent[0],/上海/)
  assert.equal(report.items.find(x=>x.url===b.url).source,'游民星空')
  assert.match(report.coverage.results.find(x=>x.id===23).reason,/撤回/)
  assert.match(report.coverage.results.find(x=>x.url===missing.url).reason,/未读/)
  assert.throws(()=>makeInput(pool,{...snapshot,detailsAvailable:false},now))
  assert.throws(()=>makeInput(pool,{...snapshot,readAt:'2026-12-17T01:00:00Z'},now))
})

test('跨档：海外 P1 先于国内 P4，只够一篇时先发海外当天稿',async()=>{
  // 海外当天稿（P1）与国内 40 天前稿（P4）都合格，模拟只发送一次，应先发海外 P1。
  const fresh={...doc,url:'https://www.gamersky.com/hardware/202612/1234567.shtml',
    body:doc.body.replace('上海','东京')}
  const old={...doc,url:'https://socialbeta.com/campaign/500',date:'2026-11-10'}
  const tgt=(r,id)=>({url:r.url,title:r.title,pub_date:r.date,id,brand:names[0],ip_name:names[1],
    region:r===old?'cn':'overseas',official:{...official,region:r===old?'cn':'overseas',action:'已核官宣',checkedAt}})
  const snapshot={readAt:checkedAt,items:[tgt(fresh,31),tgt(old,32)],detailsAvailable:true,details:[]}
  const pool={batch,proposed:[],items:[fresh,old]}
  const {model,ledger,sent}=fixture()
  const input=makeInput(pool,snapshot,now)
  const report=await processBatch(input,{batch,now,base:index(snapshot.items),ledger,model,live:true,maxCalls:1})
  assert.equal(report.coverage.rate,1)
  assert.equal(sent.length,1)
  assert.match(sent[0],/东京/, '海外 P1 先于国内 P4')
})

test('问句和扩展路径仍须有双方、实物及发布依据，不能借标题、过期、私有或片段绕过',async()=>{
  for(const bad of ['https://127.0.0.1/n/1','https://user@www.bjnews.com.cn/detail/12.html',
    'https://www.163.com.evil.org/dy/article/1234567890123456.html',url+'?a=1',
    'https://socialbeta.com/foo/../campaign/12',url+'#d1','http://www.juksy.com/article/123'])
    assert.equal(allowed(bad),false,bad)
  const changes=[{body:'有望推出联名周边。'},{body:'灯塔咖啡与另一方正式合作推出联名周边。'},
    {title:'为什么要联名？'},{body:'灯塔咖啡与星屿城推出联名皮肤，仅游戏内发售。'},
    {body:'灯塔咖啡与星屿城联名信已正式推出。'},{truncated:true},{body:doc.body+' http://127.0.0.1/test'}]
  const items=changes.map((x,i)=>({...doc,url:url+i,title:'灯塔咖啡新搭档？',...x}))
  const targets=items.map(x=>({url:x.url,stage:'new',brand:names[0],ip_name:names[1]}))
  const {model,ledger,sent}=fixture()
  const result=await processBatch({batch,items,targets},{batch,now,base:index([]),ledger,model,live:true})
  assert.equal(result.coverage.selected,0)
  assert.equal(sent.length,0)
})

test('同一存量网址遇到本批撤回、冲突、待核或结束标记，任一层都阻挡付费',async()=>{
  const row={id:777,url,title:doc.title,brand:names[0],ip_name:names[1],region:'cn',pub_date:date}
  const before={items:[row],readAt:checkedAt,detailsAvailable:true,details:[]}
  const {model,ledger,sent}=fixture()
  for (const key of ['pending','conflict','withdrawn','ended']) {
    for (const where of ['items','proposed']) {
      const pool={batch,proposed:[{...row}],items:[{...doc}]}
      pool[where][0][key]=true
      const report=await processBatch(makeInput(pool,before,now),
        {batch,now,base:historyIndex(before),ledger,model,live:true})
      assert.equal(report.coverage.selected,0)
      assert.match(report.coverage.results[0].reason,/冲突|撤回/)
    }
  }
  const beforeLicense={...before,items:[{...row,collab_type:'licensing',brand:null}]}
  const report=await processBatch(makeInput({batch,proposed:[],items:[doc]},beforeLicense,now),
    {batch,now,base:historyIndex(beforeLicense),ledger,model,live:true})
  assert.match(report.coverage.results[0].reason,/授权/)
  assert.equal(sent.length,0)
})

test('同批原始快照绑定输入摘要，批内已有主链接和关联链接均按真实 ID 核对',async()=>{
  const row={id:888,url,title:doc.title,brand:names[0],ip_name:names[1],region:'cn',pub_date:date,
    also_urls:JSON.stringify([url+'8'])}
  const before={items:[row],readAt:checkedAt,detailsAvailable:true,details:[]}
  const pool={batch,proposed:[],items:[doc]}
  const input=makeInput(pool,before,now)
  const base=historyIndex(before)
  assert.equal(base.knownReference(url+'8').id,888)
  assert.notEqual(input.baseline,makeInput(pool,{...before,items:[{...row,also_urls:null}]},now).baseline)
  const {model,ledger}=fixture()
  const report=await processBatch(input,{batch,now,base,ledger,model,live:true})
  assert.equal(report.items[0].kind,'已有网址')
  assert.equal(report.items[0].reference.id,888)
  const reviewed=await processBatch(input,{batch,now,base,ledger,model,decisions:decision(report)})
  assert.equal(reviewed.ready.length,0)
})
