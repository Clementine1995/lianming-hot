// 仅作历史回归。使用冻结的公开主文和原批快照的内存副本。
// 不访问网络、不读模型账本、不写入审批文件，演练用一手引文和短期版本不得用于生产。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { replayInput } from './replay-1219.mjs'
import { applyLocalDetails, prepareRun } from './pipeline.mjs'
import { planDelivery } from './delivery.mjs'
import { reconcileRun } from './reconcile.mjs'

// 行号仅用于断言历史样本。送稿、主表和日历筛选统一交给 prepareRun。
// 原文核对见 data/repair-1219/research.md。仅在本机内存验证两份一手依据能否通过独立日历审核。
function simulatedApproval(target,checkedAt) {
  const {id,url,brand,ip_name,region,version}=target
  const base={id,url,brand,ip_name,region,version,checkedAt,kind:'calendar',action:'批准补缺',guide:[]}
  if (id===583) {
    const quote='Available From: December 18th, 2026, at 02:00:00 (UTC)'
    const official={name:'Marvel Rivals',url:'https://www.marvelrivals.com/gameupdate/20261216/41548_1323098.html',
      region,date:'2026-12-16',aliasConfirmed:true,aliases:{brand:'Marvel Rivals',ip_name:'Avengers: Doomsday'},
      quote:'Captain America - Avengers: Doomsday Bundle',quotes:[quote]}
    return {...base,official,events:[
      {date:'2026-12-18',kind:'start',label:'制服上线',scope:'美国队长电影联动制服，仅游戏内',quote}
    ]}
  }
  assert.equal(id,587)
  const official={name:'NetEase Interactive Entertainment Pte. Ltd',
    url:'https://prtimes.jp/main/html/rd/p/000000703.000071247.html',date:'2026-12-17',region,
    aliasConfirmed:true,aliases:{brand:'荒野行動',ip_name:'ブラッククローバー'},
    reportAliases:{brand:'荒野行動',ip_name:'黑色五葉草夢幻騎士團'},
    quote:'『荒野行動』は、2026年12月17日（木）から12月31日（木）までの期間、TVアニメ「ブラッククローバー」との初コラボイベントを開催いたします。'}
  const anchor={quote:'2026年12月17日（木）から12月31日（木）まで',yearConfirmed:true,scope:'日本游戏内活动'}
  return {...base,official,events:[
    {...anchor,date:'2026-12-17',kind:'start',label:'游戏联动开始'},
    {...anchor,date:'2026-12-31',kind:'final',label:'游戏联动结束',whole:true}
  ]}
}

export async function replayPipeline() {
  const snapshot=JSON.parse(readFileSync(new URL('../data/repair-1219/before.json',import.meta.url),'utf8'))
  const {input,now}=replayInput(snapshot)
  const rows=snapshot.items.filter(r=>r.id>=583 && r.id<=592)
  assert.equal(rows.length,10)
  assert.equal(input.items.length,10)
  assert.deepEqual(new Set(input.items.map(x=>x.url)),new Set(rows.map(r=>r.url)))
  const execute=async(before,suffix)=>{
    const raw={batch:input.batch+suffix,items:structuredClone(input.items)}
    const result=await prepareRun({raw,before,now,covers:{offline:true}})
    assert.equal(result.review.budget.calls,0)
    assert.equal(result.admission.items.length,0)
    assert.deepEqual(new Set(result.queue.map(x=>x.url)),new Set(rows.map(r=>r.url)))
    return result
  }

  // 场景一。十条都已入库，两个纯游戏条目不能交商品模型，也不能因此失去日历。
  const before={...snapshot,local:true}
  const {calendar,review,pool,admission}=await execute(before,'-gap')
  const simulated=calendar.items.filter(i=>[583,587].includes(i.id))
  assert.equal(simulated.length,2)
  for (const item of simulated) assert.ok(review.coverage.results.find(r=>r.url===item.url)?.reason)
  const approval={batch:pool.batch,inputHash:review.inputHash,receipts:[],
    items:simulated.map(item=>simulatedApproval(item,before.readAt))}
  const delivery=planDelivery(before,review,approval,now,{pool,before})
  assert.deepEqual(delivery.skipped,[])
  assert.equal(delivery.items.length,2)
  const after=await applyLocalDetails(structuredClone(before),delivery,now)
  assert.deepEqual(after.items,before.items)
  const checked=reconcileRun({before,admission,delivery,receipts:[],after,now,targets:review.coverage.results})
  assert.equal(checked.actual.details,2)
  assert.equal(checked.rows.find(x=>x.id===583).events,1)
  assert.equal(checked.rows.find(x=>x.id===587).events,2)

  // 场景二。移除本批新增及其扩展，只交原始正文。不得根据已知旧结果预填双方、封面或公告。
  const ids=new Set(rows.map(x=>x.id))
  const prior={...snapshot,local:true,items:snapshot.items.filter(x=>!ids.has(x.id)),
    details:snapshot.details.filter(d=>!ids.has(d.collab_id))}
  const fresh=await execute(prior,'-new')
  assert.ok(fresh.queue.every(x=>x.stage==='new'))
  const pending=reconcileRun({before:prior,admission:fresh.admission,receipts:[],after:prior,
    targets:fresh.review.coverage.results,now})
  assert.equal(pending.actual.inserted,0)
  assert.equal(pending.rows.length,10)
  const results=rows.map(({id,url})=>{
    const product=review.coverage.results.find(x=>x.url===url)
    const event=checked.rows.find(x=>x.id===id)
    const reason=pending.rows.find(x=>x.url===url)?.reason||fresh.queue.find(x=>x.url===url)?.reason
    assert.ok(reason,'新线索缺少待查说明 #'+id)
    const status=event?.events ? event.events+' 节点（模拟）' :
      calendar.skipped.find(x=>x.url===url)?.reason||'可另核一手公告'
    return {id,商品审核:product?.reason||product?.status||'待核',日历:status,
      仿真新稿:reason}
  })
  return {results,summary:{articles:rows.length,selected:review.coverage.selected,calendarCandidates:calendar.items.length,
    simulatedDetails:checked.actual.details,simulatedEvents:checked.rows.reduce((n,x)=>n+x.events,0),
    newLeads:fresh.queue.length,approvedNew:pending.actual.inserted,calls:0,cloudWrites:0}}
}

if (process.argv[1]===fileURLToPath(import.meta.url)) {
  const {results,summary}=await replayPipeline()
  console.log('2026-12-19 原批离线复核与模拟重新收录。仅在内存演练，不作线上结果。')
  console.table(results)
  console.log(summary)
}
