import { writeFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { baseline, day, hash, locked, read, root, save, shanghai } from './store.mjs'
import { scan, sources } from './scan.mjs'
import { callLimit, complete, loadLedger, totals, yuan } from './ledger.mjs'
import { hasExcerpt, prepareWindow, saveReview } from './review.mjs'
import { render, stats } from './report.mjs'
import { follow, evidence } from './follow.mjs'
import { marketOrder } from './market.mjs'

const {values:opt} = parseArgs({ options:{
  scan:{type:'boolean'}, live:{type:'boolean'}, since:{type:'string'}, feeds:{type:'string'}, limit:{type:'string'},
  follow:{type:'boolean'}, photos:{type:'string'}, recheck:{type:'boolean'}, review:{type:'boolean'},
  'max-calls':{type:'string'}
}})
const today = shanghai(new Date().toISOString())
const since = opt.since ?? new Date(Date.parse(today)-2*86400000).toISOString().slice(0,10)
const limit = Number(opt.limit ?? 16)
const photos = Number(opt.photos ?? 0)
const config=opt.live?read('deepseek.json',{}):{}
if (opt.live && config.collect!==true) throw Error('本机付费开关未开启')
const maxCalls = callLimit(config,Number(opt['max-calls'] ?? 100))
const feeds = [...new Set((opt.feeds ?? Object.keys(sources).join(',')).split(','))]
if ((opt.recheck && !opt.scan) || !Number.isInteger(photos) || photos<0 || photos>3 || (photos && !(opt.follow && opt.live)) ||
    !day(since) || since>today || !Number.isInteger(limit) || limit<1 || limit>24 ||
    feeds.some(k=>!Object.hasOwn(sources,k)) || (!opt.scan && (opt.limit || opt.feeds))) {
  throw Error('请检查日期、入口和每轮正文上限（1–24）。--feeds 和 --limit 仅用于 --scan')
}

async function run() {
  const base = baseline()
  const urls = base.urls.size
  const state = read('state.json',{})
  const ledger = loadLedger(opt.live)
  const excerpts = read('excerpts.json',{})
  const history = read('history.json',[])
  let batch
  if (opt.scan) {
    batch = await scan({feeds,since,today,limit,base,state,recheck:opt.recheck})
    for (const {url,id} of batch.entries) save('articles/'+id+'.json',state[url])
    save('state.json',state)
    save('scans/'+hash(batch)+'.json',batch)
    save('last.json',batch)
  } else batch = read('last.json',null)
  const {jobs,resolve} = prepareWindow(state,base,since,today)
  // 付费优先级独立于首次发现顺序，避免更改同场对照指向。
  const queue = jobs.filter(j=>ledger[j.id] || !hasExcerpt(j,excerpts[j.articleId]))
  const budget = await complete(queue.sort(marketOrder),!!opt.live,ledger,{maxCalls,day:today})
  budget.skippedExcerpts = jobs.length - queue.length
  const rows = resolve(ledger,excerpts)
  let extra = read('follow.json',{})
  if (opt.follow && !budget.stopped) {
    const {jobs:images,next} = await follow(rows,extra,photos)
    extra = next
    if (images.length) {
      const visual = await complete(images,true,ledger,{maxCalls:maxCalls-budget.calls,day:today})
      const incomplete=(budget.calls && budget.delta===null) || (visual.calls && visual.delta===null)
      for (const k of ['calls','need','cached','due']) budget[k]+=visual[k]
      if (incomplete) budget.delta=null
      else if (visual.delta!==null) budget.delta=(budget.delta||0)+visual.delta
      budget.stopped=visual.stopped
      for (const e of Object.values(extra)) for (const p of e.photos||[]) {
        if (!ledger[p.id] && p.id) { delete p.id; p.error='预算不足' }
      }
    }
    save('follow.json',extra)
  }
  for (const row of rows) row.extra=evidence(extra[row.id],ledger)
  const summary = {at:new Date().toISOString(),mode:(opt.recheck?'复读':opt.scan?'扫描':'回放')+(opt.follow?'＋原链':'')+(opt.live?'＋模型':''),
    since,today,baseline:base.count,urls,
    ...(opt.scan && {feeds:batch.feeds,first:batch.entries.filter(e=>e.inWindow && e.change==='初见').length,
      changed:batch.entries.filter(e=>e.change==='改文').length, same:batch.entries.filter(e=>e.change==='未变').length,
      errors:batch.errors.length}), ...stats(rows), ...budget, totals:totals(ledger)}
  if (opt.scan || opt.live || opt.follow) {
    history.push(summary)
    save('history.json',history)
  }
  const report = {summary,history,batch,rows}
  save('report.json',report)
  writeFileSync(new URL('report.html',root),render(report))
  console.log(summary)
  const {daily}=summary.totals
  console.log('上海日',daily.date,'高峰估算',yuan(daily.estimate),'元，累计请求前预留',yuan(daily.reserved),
    '元，剩余预算',yuan(daily.remaining),'元。实扣以官方账单为准。pilot/local/report.html')
  if (opt.review) saveReview(rows,since,base.count)
  if (summary.totals.pending || (opt.live && budget.stopped) || (opt.scan && !Object.keys(batch.feeds).length)) process.exitCode=1
}

await locked(run)
