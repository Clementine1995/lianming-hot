// 常规采集已入本地基线的报道只做攻略补缺，不作为增量新增候选。
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { analyze, plan } from './analyze.mjs'
import { callLimit, complete, loadLedger, totals, yuan } from './ledger.mjs'
import { marketOf, marketOrder } from './market.mjs'
import { clippings, hasExcerpt } from './review.mjs'
import { allowed as publicArticle, sensitive } from './intake.mjs'
import { day, locked, read, revision, save, shanghai } from './store.mjs'

export { publicArticle }
const compact = text => text.replace(/\s+/g,'')

export function collectedJobs(items,bodies,state,today) {
  const since=new Date(Date.parse(today)-2*86400000).toISOString().slice(0,10)
  const tasks=[]
  for (const item of items) {
    const {url,title,date,source}=item
    const raw=bodies[url]
    if (!publicArticle(url) || !day(date) || date<since || date>today || !title ||
        !day(raw?.at) || raw.at<since || raw.at>today || !raw.text?.trim() ||
        sensitive.test((title+'\n'+raw.text).normalize('NFKC')) ||
        item.dateWithdrawn || item.dateConflict || item.guideProblem || item.guide?.length) continue
    if (/DLC|游戏内联动/i.test(title) && !/周边|联名款|赠品|快闪|主题店|套餐|实物/.test(raw.text)) continue
    // 增量解析器已剔除署名和站点尾注。沿用相同版本的正文、标题与分句编号。
    const old=state[url]
    if (old?.unavailable || old?.previous) continue
    const same=old?.date===date && old.url===url && revision(old)===old.id && old.body &&
      compact(raw.text).startsWith(compact(old.body)) &&
      /^(?:来源[^。！？]*|\[SocialBeta\])?$/.test(compact(raw.text).slice(compact(old.body).length))
    const doc=same ? old : {url,title,date,source,body:raw.text}
    if (same && sensitive.test((doc.title+'\n'+doc.body).normalize('NFKC'))) continue
    const job=plan(doc)
    if (job.id) tasks.push({doc,job,articleId:revision(doc),...marketOf(doc)})
  }
  return tasks.sort(marketOrder)
}

export async function reviewCollected(tasks,ledger,excerpts,live,options) {
  const queue=tasks.filter(({job,articleId})=>ledger[job.id] || !hasExcerpt(job,excerpts[articleId]))
  const budget=await complete(queue.map(t=>t.job),live,ledger,options)
  budget.skippedExcerpts=tasks.length-queue.length
  const items=tasks.map(({doc,job,articleId,market})=>{
    const cached=ledger[job.id]
    const note=excerpts[articleId]
    const supplied=!cached && hasExcerpt(job,note)
    const result=cached?.usage ? cached : supplied ? {rows:note.facts} : null
    const row={...doc,...analyze(doc,job,result)}
    return {url:doc.url,title:doc.title,date:doc.date,articleId,requestId:job.id,market,
      method:supplied?'外部摘录':cached?.usage?'DeepSeek':'规则',status:row.status,
      names:row.names,warnings:row.warnings,restrictions:row.restrictions,
      ...(row.status==='候选' ? clippings(row) : {guide:[],held:[]})}
  })
  return {budget,items,totals:totals(ledger)}
}

async function run() {
  if (process.argv.slice(2).some(x=>x!=='--offline')) throw Error('旧采集只作离线回放。付费补缺请走 daily.mjs 的已核批次')
  const live=false
  const maxCalls=callLimit({})
  const json=name=>JSON.parse(readFileSync(new URL('../data/'+name+'.json',import.meta.url),'utf8'))
  const {items,collectedAt}=json('lianming')
  const today=shanghai(Date.now())
  const tasks=collectedJobs(items,json('guide-cache'),read('state.json',{}),today)
  const report=await reviewCollected(tasks,loadLedger(live),read('excerpts.json',{}),live,{maxCalls,day:today})
  save('collected-review.json',{collectedAt,at:new Date().toISOString(),live,...report})
  const {daily}=report.totals
  console.log('攻略补缺',live?'DeepSeek 已开启':'离线',report.budget,'上海日',daily.date,
    '高峰估算',yuan(daily.estimate),'元，累计请求前预留',yuan(daily.reserved),'元，剩余预算',yuan(daily.remaining),
    '元。实扣以官方账单为准。待核原句',report.items.reduce((n,x)=>n+x.guide.length,0),'见 pilot/local/collected-review.json')
  if (live && report.budget.stopped) process.exitCode=1
}

if (process.argv[1] && fileURLToPath(import.meta.url)===process.argv[1]) await locked(run)
