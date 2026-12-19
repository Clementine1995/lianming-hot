import { officialKey, request, reserve } from '../test/deepseek-guide/model.mjs'
import { save } from './store.mjs'

export const cap = 1000000 // 整个独立试运行共用，单位微元（2026-12-19 放宽至 1 元，保留历史账本）
export const sum = (list,fn) => list.reduce((n,v)=>n+fn(v),0)
export const estimate = ({input,hit,output}) => (input-hit)*2+hit*0.04+output*8
export const yuan = n => +(n/1e6).toFixed(7)

export function totals(ledger) {
  const rows = Object.values(ledger)
  const done = rows.filter(r=>r.usage)
  return {
    paid:done.length, failed:done.filter(r=>r.error).length, pending:rows.length-done.length,
    reserved:sum(rows,r=>r.reserved), estimate:sum(done,r=>estimate(r.usage)),
    input:sum(done,r=>r.usage.input), hit:sum(done,r=>r.usage.hit), output:sum(done,r=>r.usage.output)
  }
}

// 调用者独占整个运行目录。先落盘再发出请求，网络异常时保留预留且阻止重试。
export async function complete(jobs, live, ledger, {
  key=officialKey, send=request, persist=()=>save('ledger.json',ledger)
}={}) {
  const before = totals(ledger)
  const due = [...new Map(jobs.filter(j=>j.id && !ledger[j.id]).map(j=>[j.id,j])).values()]
  const budget = {due:due.length, calls:0, cached:jobs.filter(j=>ledger[j.id]?.rows).length,
    need:sum(due,j=>reserve(j.payload)), stopped:'', delta:null}
  let available = cap-before.reserved
  if (before.pending) budget.stopped='上次请求未结算，暂停付费'
  if (!due.length || !live || budget.stopped) return budget
  if (available < Math.min(...due.map(j=>reserve(j.payload)))) {
    budget.stopped='累计预留不足'
    return budget
  }
  const token = key()
  const start = await send(token)
  available = Math.min(available,start)
  for (const {id,payload} of due) {
    const reserved = reserve(payload)
    if (available < reserved) { budget.stopped='累计预留或余额不足'; continue }
    available -= reserved
    ledger[id] = { reserved, at:new Date().toISOString() }
    persist()
    budget.calls++
    try {
      const result = await send(token,payload)
      Object.assign(ledger[id],result)
      persist()
    } catch(e) {
      // 旧客户端已核验用量才报告这条错误。记录有消耗的无效输出，永不自动重发。
      const used = e.message.match(/^响应结构无效或被截断，已用输入 (\d+)、输出 (\d+)、命中 (\d+)$/)
      if (used) {
        const [,input,output,hit] = used.map(Number)
        Object.assign(ledger[id],{usage:{input,output,hit},error:'响应结构无效或被截断'})
        persist()
        continue
      }
      budget.stopped='请求未结算，已暂停付费。'+e.message
      break
    }
  }
  try { budget.delta=start-await send(token) } catch { budget.delta=null }
  return budget
}
