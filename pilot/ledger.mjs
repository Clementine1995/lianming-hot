import { officialKey, request, reserve } from '../test/deepseek-guide/model.mjs'
import { day as validDay, hash, read, save, shanghai } from './store.mjs'

export const cap = 1000000 // 北京时间自然日，全项目共用，单位微元（稳态默认 ¥1/天）
// 补积压（backfill）专用上限：仅显式 backfill:true 时生效，默认 ¥50/天，硬顶 ¥100 防 runaway。
export const backfillCap = 50000000
export const backfillMax = 100000000
export const sum = (list,fn) => list.reduce((n,v)=>n+fn(v),0)
// deepseek-flash 高峰价。额度占用逐笔向上取整，不把余额变化或估算写成实扣。
export const estimate = ({input,hit,output}) => (input-hit)*2+hit/25+output*8
export const yuan = n => +(n/1e6).toFixed(8)
const committed = row => row.usage ? Math.ceil(estimate(row.usage)) : row.reserved
// 仅统计同批和受控续轮。正文次数含二次解析，预留尚不能证明已经发送。
export function recognitionUsage(ledger,batch) {
  const rows=Object.values(ledger).filter(({recognition:r})=>
    ['title','body'].includes(r?.stage) && typeof r.batch==='string' &&
    (r.batch===batch || r.batch.startsWith(batch) && /^-r(?:[2-9]|[1-9]\d+)$/.test(r.batch.slice(batch.length))))
  const settled=rows.filter(r=>r.usage)
  const title=settled.filter(r=>r.recognition.stage==='title').length
  const recheck=settled.filter(r=>r.recognition.stage==='body' && r.recognition.recheck===true).length
  return {calls:settled.length,title,body:settled.length-title,recheck,
    pending:rows.filter(r=>!r.usage && !r.isolation).length}
}
export function dailyCap(config) {
  // 补积压模式：显式开关 + 独立额度，不与稳态 dailyCapMicros 混用；关闭时仍硬钳 ¥1。
  if (config.backfill === true) {
    const limit=config.backfillCapMicros??backfillCap
    if (!Number.isSafeInteger(limit) || limit<cap || limit>backfillMax)
      throw Error('补积压额度须在 ¥1–¥100 之间（backfillCapMicros 微元）')
    return limit
  }
  const limit=config.dailyCapMicros??cap
  if (!Number.isSafeInteger(limit) || limit<0) throw Error('每日模型额度须为非负整数微元')
  return Math.min(cap,limit)
}

// 原有配置中的 4 是已退役的默认次数，显式试跑仍可用 --max-calls 4。
export function callLimit(config,limit=100) {
  const configured = config.perRunLimit ?? (config.maxCalls===4 ? 100 : config.maxCalls ?? 100)
  if ([configured,limit].some(n=>!Number.isInteger(n) || n<1 || n>100))
    throw Error('本轮模型调用上限须在 1–100 之间')
  return Math.min(configured,limit)
}

// 换机只有旧预留汇总，不伪造请求、用量或实际扣费。已有完整旧账本无需额外结转。
export function loadLedger(live,ledger=read('ledger.json',live ? null : {})) {
  const {reserved} = totals(ledger)
  if (live && reserved < 488440) throw Error('模型账本未包含历史预留，停止付费，请核对持久目录')
  return ledger
}

function timestamp(at) {
  return typeof at==='string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?(?:Z|[+-]\d\d:\d\d)$/.test(at) &&
    validDay(at.slice(0,10)) && Number.isFinite(Date.parse(at))
}

// 损坏的旧记录不能被当作零费用。缺失用量的请求即使来自上一个自然日也阻断付费。
function validUsage(usage,reserved) {
  const {input,hit,output}=usage||{}
  return [input,hit,output].every(n=>Number.isSafeInteger(n) && n>=0) &&
    input>0 && hit<=input && output<=1100 && input*2+output*8<=reserved
}

export function totals(ledger,now=Date.now(),config={}) {
  if (!ledger || typeof ledger!=='object' || Array.isArray(ledger)) throw Error('模型账本缺失或格式异常')
  const {_meta, ...entries} = ledger
  const rows = Object.values(entries)
  const historical = _meta===undefined ? 0 : _meta?.historicalReserved
  if (!Number.isSafeInteger(historical) || historical<0 ||
      rows.some(r=>!Number.isSafeInteger(r?.reserved) || r.reserved<=0))
    throw Error('模型账本预留异常，停止付费')
  const date=shanghai(now)
  const daily={date,cap:dailyCap(config),paid:0,pending:0,reserved:0,estimate:0,committed:0,actual:null}
  let isolated=0
  for (const [id,row] of Object.entries(entries)) {
    if (row.isolation!==undefined) {
      const {isolation,...original}=row
      if (row.usage!=null || !timestamp(isolation?.at) || Date.parse(isolation.at)<Date.parse(row.at) ||
          isolation.decision!=='manual-full-reserve' || isolation.digest!==hash([id,original]))
        throw Error('人工隔离记录与原始请求不符')
      isolated++
    }
    if (!timestamp(row.at) || (row.settledAt!==undefined && (!timestamp(row.settledAt) ||
        Date.parse(row.settledAt)<Date.parse(row.at))) ||
        (row.usage!=null && !validUsage(row.usage,row.reserved)))
      throw Error('模型账本时间或用量异常，停止付费')
    // 跨午夜的请求在两日均占额度，完整历史仍只有一条。没有请求日期的旧机结转只进入历史。
    if (shanghai(row.at)!==date && (!row.settledAt || shanghai(row.settledAt)!==date)) continue
    daily.reserved+=row.reserved
    daily.committed+=committed(row)
    if (row.usage) {
      daily.estimate+=estimate(row.usage)
      daily.paid++
    } else if (row.isolation) daily.isolated=(daily.isolated??0)+1
    else daily.pending++
  }
  daily.estimate=+daily.estimate.toFixed(2)
  daily.remaining=Math.max(0,daily.cap-daily.committed)
  const done = rows.filter(r=>r.usage)
  return {
    daily,
    paid:done.length, failed:done.filter(r=>r.error).length, pending:rows.length-done.length-isolated,...(isolated?{isolated}:{}),
    reserved:historical+sum(rows,r=>r.reserved), historical,
    estimate:sum(done,r=>estimate(r.usage)),
    input:sum(done,r=>r.usage.input), hit:sum(done,r=>r.usage.hit), output:sum(done,r=>r.usage.output)
  }
}

// CLI 从读取账本到写回共用 run.lock。进程内也禁止对同一份内存账本并行结算。
const active = new WeakSet()
export async function complete(jobs,live,ledger,options={}) {
  if (active.has(ledger)) throw Error('同一账本正在结算，请勿并发')
  active.add(ledger)
  try { return await processJobs(jobs,live,ledger,options) }
  finally { active.delete(ledger) }
}

async function processJobs(jobs, live, ledger, {
  key=officialKey, send=request, persist=()=>save('ledger.json',ledger), maxCalls=100,
  clock=Date.now, day, config=live?read('deepseek.json',{}):{},round
}={}) {
  if (maxCalls!==0) maxCalls=callLimit(config,maxCalls)
  const before = totals(ledger,clock(),config)
  day ??= before.daily.date
  const due = [...new Map(jobs.filter(j=>j.id && !ledger[j.id]).map(j=>[j.id,j])).values()]
  const budget = {due:due.length, calls:0, cached:jobs.filter(j=>ledger[j.id]?.rows).length,
    need:sum(due,j=>reserve(j.payload)), day, stopped:'', delta:null}
  let available = before.daily.remaining
  const changed='上海日期已变，请按新日期重新核读'
  if (before.pending) budget.stopped='上次请求未结算，暂停付费'
  else if (live && before.daily.date!==day) budget.stopped=changed
  else if (live && round && due.length) {
    const spent=Object.values(ledger).filter(r=>r.recognition?.batch===round || r.round===round).length
    maxCalls=Math.max(0,maxCalls-spent)
    if (!maxCalls) budget.stopped='本轮调用次数用尽'
  }
  if (!due.length || !live || budget.stopped || maxCalls===0) return budget
  if (available < Math.min(...due.map(j=>reserve(j.payload)))) {
    budget.stopped='当日剩余额度不足以预留'
    return budget
  }
  let token, start
  try {
    token = key()
    start = await send(token)
    if (!Number.isSafeInteger(start) || start<=0) throw Error('余额异常')
  } catch {
    budget.stopped='DeepSeek 配置或余额检查失败，未发送正文'
    return budget
  }
  available = Math.min(available,start)
  for (const {id,payload,recognition} of due) {
    if (budget.calls>=maxCalls) break
    const reserved = reserve(payload)
    if (!Number.isSafeInteger(reserved) || reserved<=0 || reserved>200000) throw Error('单次预留超出范围')
    if (available < reserved) { budget.stopped='当日剩余额度或余额不足以预留'; continue }
    const at=new Date(clock()).toISOString()
    if (shanghai(at)!==day) { budget.stopped=changed; break }
    ledger[id] = { reserved, at, ...(recognition?{recognition}:round?{round}:{}) }
    persist()
    // 慢磁盘或系统休眠也可能跨日。此处尚未发出请求，只有这笔占位可安全撤销。
    if (shanghai(clock())!==day) {
      delete ledger[id]
      persist()
      budget.stopped=changed
      break
    }
    budget.calls++
    let result
    try {
      result = await send(token,payload,!!recognition)
    } catch(e) {
      // 旧客户端已核验用量才报告这条错误。记录有消耗的无效输出，永不自动重发。
      const message=String(e?.message||'')
      const used = message.match(/^响应结构无效或被截断，已用输入 (\d+)、输出 (\d+)、命中 (\d+)$/)
      if (used) {
        const [,input,output,hit] = used.map(Number)
        result={usage:{input,output,hit},error:'响应结构无效或被截断'}
      } else {
        budget.stopped='请求未结算，已暂停付费。'+(/^DeepSeek HTTP \d+$/.test(message)?message:'请核查本轮请求')
        break
      }
    }
    const settledAt=new Date(clock()).toISOString()
    if (!validUsage(result?.usage,reserved) || settledAt<at) {
      budget.stopped='请求时间或用量异常，未结算，已暂停付费'
      break
    }
    if (recognition) {
      // 结构化结果与旧 facts 隔离。绑定在预留时落盘，进程退出后仍可逐篇追溯。
      const object=result.rows?.length===1?result.rows[0]:null
      result={usage:result.usage,...(object?{object,...(recognition.stage==='body'?{responseHash:hash(object)}:{})}:{error:'响应结构无效或被截断'})}
    }
    Object.assign(ledger[id],result,{reserved,at,settledAt})
    persist()
    available-=committed(ledger[id])
    if (shanghai(settledAt)!==day) { budget.stopped=changed; break }
  }
  try { budget.delta=start-await send(token) } catch { budget.delta=null }
  return budget
}
