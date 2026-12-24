import test from 'node:test'
import assert from 'node:assert/strict'
import { backfillCap, backfillMax, callLimit, cap, complete, dailyCap, loadLedger, totals } from '../ledger.mjs'
import { prepare, reserve, request } from '../../test/deepseek-guide/model.mjs'
import { collectedJobs, reviewCollected } from '../collected.mjs'
import { processBatch } from '../workbuddy.mjs'
import { hash, index } from '../store.mjs'

const first='2026-12-19T15:59:59.000Z', second='2026-12-19T16:00:00.000Z'
const date='2026-12-19'
const article={title:'雨湖 × 云梦 联名',date,url:'https://www.bjnews.com.cn/detail/12345.html',
  body:'雨湖携手云梦正式推出联名保温杯。'}
const job=prepare(article), next=prepare({...article,url:'https://example.org/other'})
const cost=reserve(job.payload)
const account=()=>({_meta:{historicalReserved:488440}})
const billed=n=>({at:first,reserved:n,usage:{input:n/2,hit:0,output:0}})
const result={usage:{input:40,hit:1,output:20},rows:[]}

function mock(ledger) {
  const state={time:first,sent:0,checks:0,disk:null,balance:2*cap}
  state.api={clock:()=>Date.parse(state.time),key:()=>'mock',persist:()=>{state.disk=structuredClone(ledger)},
    send:async(_,payload)=>{
      if (!payload) { state.checks++; return state.balance }
      state.sent++
      assert.equal(totals(state.disk,state.time).pending,1)
      return result
    }}
  return state
}

test('自然日按上海午夜切换，历史结转不抵扣今日，缓存跨日有效',async()=>{
  const ledger=account()
  ledger.old=billed(cap)
  const m=mock(ledger)
  assert.match((await complete([job],true,ledger,m.api)).stopped,/当日/)
  assert.equal(m.checks,0)
  m.time=second
  assert.equal(totals(ledger,second).daily.remaining,cap)
  assert.equal((await complete([job],true,ledger,m.api)).calls,1)
  const {daily,reserved}=totals(ledger,second)
  assert.deepEqual(daily,{date:'2026-12-20',cap,paid:1,pending:0,estimate:238.04,committed:239,
    reserved:cost,remaining:cap-239,actual:null})
  assert.equal(reserved,488440+cap+cost)
  m.time='2026-12-20T16:00:00.000Z'
  assert.equal((await complete([job],true,ledger,m.api)).cached,1)
  assert.equal(m.sent,1)
})

test('逐笔按已核验用量释放多余预留，预留不足时不发，恰好够时可发',async()=>{
  for (const gap of [0,2]) {
    const ledger=account()
    ledger.old=billed(cap-cost+gap)
    const m=mock(ledger)
    const run=await complete([job,next],true,ledger,m.api)
    assert.equal(run.calls,gap?0:1)
    assert.match(run.stopped,/预留/)
    assert.ok(totals(ledger,first).daily.committed<=cap)
  }
  const ledger=account()
  ledger.old=billed(cap-cost-240)
  const m=mock(ledger)
  assert.equal((await complete([job,next],true,ledger,m.api)).calls,2)
  assert.ok(totals(ledger,first).daily.reserved>cap)
  assert.equal(totals(ledger,first).daily.remaining,cost+240-2*239)
  assert.equal(m.sent,2)
})

test('上轮未结算即使隔日也停付，未知用量和畸形用量不释放预留',async()=>{
  for (const usage of [undefined,{input:5,hit:6,output:1},{input:cost,hit:1,output:1}]) {
    const ledger=account(), m=mock(ledger)
    const bad={...m.api,send:async(_,p)=>p?{usage}:cap}
    assert.match((await complete([job,next],true,ledger,bad)).stopped,/未结算/)
    assert.equal(totals(m.disk,first).daily.committed,cost)
    m.time=second
    assert.match((await complete([next],true,ledger,m.api)).stopped,/未结算/)
    assert.equal(m.checks,0)
  }
  for (const patch of [{at:'bad'},{at:'2026-02-30T00:00:00Z'},{usage:{input:10,hit:-1,output:0}},
    {settledAt:'2026-12-18T09:00:00Z'}]) {
    assert.throws(()=>loadLedger(true,{...account(),bad:{...billed(100),...patch}}))
  }
})

test('跨日检查覆盖余额查询、预留落盘和响应返回，跨日响应在两天都留足额度',async()=>{
  for (const stage of ['preflight','balance','save','reply']) {
    const ledger=account(), m=mock(ledger)
    if (stage==='preflight') m.time=second
    const api={...m.api,day:date,
      send:async(k,p)=>{
        const value=await m.api.send(k,p)
        if ((!p && stage==='balance') || (p && stage==='reply')) m.time=second
        return value
      },
      persist:()=>{m.api.persist(); if (stage==='save') m.time=second}}
    const run=await complete([job,next],true,ledger,api)
    assert.match(run.stopped,/上海日期已变/)
    assert.equal(m.sent,stage==='reply'?1:0)
    for (const now of [first,second]) {
      assert.equal(totals(ledger,now).daily.committed,m.sent*239)
      assert.equal(totals(ledger,now).pending,0)
    }
    assert.equal(totals(ledger).paid,m.sent)
  }
})

test('同一账本并发拒绝，写盘失败和余额不足均不发送',async()=>{
  const ledger=account(),m=mock(ledger)
  const active=complete([job],true,ledger,m.api)
  await assert.rejects(complete([job],true,ledger,m.api),/并发/)
  await active
  assert.equal(m.sent,1)
  m.balance=cost-1
  assert.match((await complete([next],true,ledger,m.api)).stopped,/余额不足/)
  m.balance=cap
  await assert.rejects(complete([next],true,ledger,{...m.api,persist:()=>{throw Error('模拟写入失败')}}),/写入失败/)
  assert.equal(m.sent,1)
})

test('迁移旧默认次数，保留显式试跑和低限。新增公开来源同样拦截敏感信息',()=>{
  assert.equal(callLimit({maxCalls:4}),100)
  assert.equal(callLimit({maxCalls:4},1),1)
  assert.equal(callLimit({maxCalls:2}),2)
  assert.equal(callLimit({maxCalls:4,perRunLimit:4}),4)
  for (const n of [0,101,1.1,'4']) assert.throws(()=>callLimit({perRunLimit:n}))
  const tasks=extra=>collectedJobs([article],{[article.url]:{at:date,text:article.body+extra}},{},date)
  assert.equal(tasks('').length,1)
  assert.equal(tasks(' 联系人 service@example.org').length,0)
})

test('常规补缺、WorkBuddy 和独立调用共享请求缓存和当日可用额度',async()=>{
  const doc={...article,title:'雨湖 × 云梦 正式推出联名保温杯',body:'雨湖携手云梦正式推出联名保温杯。联名保温杯现已开售。'}
  const tasks=collectedJobs([doc],{[doc.url]:{at:date,text:doc.body}},{},date)
  const ledger=account(),m=mock(ledger)
  const batch=date+'-only'
  const wb=()=>processBatch({batch,items:[{...doc,public:true,checkedAt:first}]},{
    batch,now:Date.parse(first),base:index([]),ledger,model:m.api,live:true})
  assert.equal((await reviewCollected(tasks,ledger,{},true,m.api)).budget.calls,1)
  assert.equal((await wb()).budget.cached,1)
  const used=totals(ledger,first).daily.committed
  ledger.other=billed(cap-used-1)
  assert.match((await complete([job],true,ledger,m.api)).stopped,/当日/)
  assert.equal((await wb()).budget.cached,1)
  assert.equal(m.sent,1)
})

test('旧图文和日期评测请求按同一官方客户端校验用量，余额差不计入实扣',async t=>{
  const ledger=account(),m=mock(ledger)
  const body={model:'deepseek-flash',usage:{prompt_tokens:40,prompt_cache_hit_tokens:1,
    prompt_cache_miss_tokens:39,completion_tokens:20,total_tokens:60}}
  let count=0
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    assert.equal(opts.redirect,'error')
    if (!opts.body) return Response.json({is_available:true,
      balance_infos:[{currency:'CNY',total_balance:count?'1.90':'2.00'}]})
    const data=count++?{start_date:null}:{facts:[]}
    return Response.json({...body,choices:[{finish_reason:'stop',message:{content:JSON.stringify(data)}}]})
  })
  const live={...m.api,send:request}
  const budget=await complete([job],true,ledger,live)
  assert.equal(budget.delta,100000)
  assert.equal((await complete([next],true,ledger,{...live,send:(k,p)=>request(k,p,true)})).calls,1)
  assert.deepEqual(ledger[job.id].rows,[])
  assert.deepEqual(ledger[next.id].rows,[{start_date:null}])
  const {daily}=totals(ledger,first)
  assert.equal(daily.actual,null)
  assert.equal(daily.committed,478)
})

test('B3 A11 · 低于一元按低额，结构化与攻略共用锁、次数与已结算金额',async()=>{
  const ledger=account(),m=mock(ledger),batch=date+'-guard'
  const recognition={batch,stage:'title',documents:[{docId:'d1',key:'key1'}]}
  const config={dailyCapMicros:cost}
  const send=async(k,p,objectMode)=>{
    if (!p) return cap
    assert.equal(objectMode,true)
    assert.deepEqual(m.disk[job.id].recognition,recognition)
    return await m.api.send(k,p)
  }
  const action=complete([{...job,recognition}],true,ledger,{...m.api,send,config})
  await assert.rejects(complete([next],true,ledger,m.api),/并发/)
  assert.equal((await action).calls,1)
  assert.equal(ledger[job.id].rows,undefined)
  assert.match((await complete([next],true,ledger,{...m.api,round:batch,maxCalls:1})).stopped,/次数/)
  assert.match((await complete([next],true,ledger,{...m.api,config})).stopped,/预留/)
  assert.equal(totals(ledger,first,config).daily.remaining,cost-239)
  assert.equal(totals(ledger,first,{dailyCapMicros:cap+1}).daily.cap,cap)
  assert.throws(()=>totals(ledger,first,{dailyCapMicros:-1}),/微元/)
  assert.equal(m.sent,1)
})

test('补积压模式显式抬高日额度，稳态仍硬钳 ¥1，越界拒绝',async()=>{
  // 稳态：dailyCapMicros 超过 ¥1 仍被钳回；不开 backfill 不放宽。
  assert.equal(dailyCap({}),cap)
  assert.equal(dailyCap({dailyCapMicros:cap+1}),cap)
  assert.equal(dailyCap({backfill:false,dailyCapMicros:cap+1}),cap)
  // 补积压：默认 ¥50，可自定义 ¥1–¥100，越界拒绝。
  assert.equal(dailyCap({backfill:true}),backfillCap)
  assert.equal(dailyCap({backfill:true,backfillCapMicros:10000000}),10000000)
  assert.equal(dailyCap({backfill:true,backfillCapMicros:backfillMax}),backfillMax)
  for (const bad of [cap-1,0,-1,backfillMax+1,1.5,'10'])
    assert.throws(()=>dailyCap({backfill:true,backfillCapMicros:bad}),/补积压/)
  // 额度抬升后当日可用随之增加，已用预留仍按同一账本累计。
  const ledger=account()
  ledger.old=billed(cap) // 已用满稳态 ¥1
  assert.equal(totals(ledger,first).daily.remaining,0)
  const config={backfill:true,backfillCapMicros:10000000}
  assert.equal(totals(ledger,first,config).daily.cap,10000000)
  assert.equal(totals(ledger,first,config).daily.remaining,10000000-cap)
  // 补积压额度下可继续发送（稳态会因当日额度用尽而停）。
  const m=mock(ledger)
  assert.match((await complete([job],true,ledger,m.api)).stopped,/当日/)
  assert.equal((await complete([job],true,ledger,{...m.api,config})).calls,1)
})

test('人工隔离绑定原始请求，全额占用，不伪造用量，原请求不可重发',async()=>{
  const original={reserved:cost,at:first}
  const ledger={[job.id]:{...original,isolation:{at:first,decision:'manual-full-reserve',digest:hash([job.id,original])}}}
  const t=totals(ledger,Date.parse(first))
  assert.equal(t.pending,0)
  assert.equal(t.daily.isolated,1)
  assert.equal(t.daily.committed,cost)
  assert.equal(t.daily.paid,0)
  assert.equal(t.daily.actual,null)
  const m=mock(ledger)
  assert.equal((await complete([job],true,ledger,m.api)).calls,0)
  assert.equal((await complete([next],true,ledger,m.api)).calls,1)
  ledger[job.id].reserved++
  assert.throws(()=>totals(ledger),/隔离/)
})
