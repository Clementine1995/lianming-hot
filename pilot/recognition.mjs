import {readFileSync} from 'node:fs'
import {isCollab} from '../src/collect.js'
import {sourceOf} from './intake.mjs'
import {articleKey,articleReader,privateText,postUrl,linkedTitle} from './discover.mjs'
import {owner} from './publishers.mjs'
import {inactive} from './admission.mjs'
import {callLimit,complete,loadLedger} from './ledger.mjs'
import {day,hash,revision,shanghai} from './store.mjs'
import {orderCandidates,priorityOf} from './scheduling.mjs'
import {bindResult,bodyInput,makeRequest,protocol} from './recognition-protocol.mjs'

const catalog=JSON.parse(readFileSync(new URL('../sources.json',import.meta.url)))
const sources=new Map(catalog.sources.map(s=>[s.id,s]))
const publishers={socialbeta:'SocialBeta','socialbeta-scenes':'SocialBeta',gamersky:'游民星空',yystv:'游研社',
  scla:'新创华','scla-news':'新创华',nowre:'NOWRE'}
function adapted(row) {
  if (row.sourceId==='linked-publisher') return !!sourceOf(row.via) && !!owner(row.url,catalog.publishers)
  const s=sources.get(row.sourceId),publisher=sourceOf(row.url)
  if (s?.type==='sina-media') return postUrl(row.url) &&
    s.accounts.some(a=>a.id===row.accountId && a.name===row.source)
  if (s?.type==='digest') return publisher==='网易新闻' && row.url.startsWith('https://m.163.com/dy/article/')
  if (s?.type==='qq-weekly') return publisher==='腾讯新闻' && s.issues.includes(row.url)
  return !!publisher && s && s.tier!=='review' &&
    (s.type==='search' || publishers[s.type]===publisher) &&
    (publisher!=='新创华' || row.url.includes('/catid/'+(s.type==='scla-news'?'16':'18')+'/'))
}
const permitted=(row,ids)=>Array.isArray(ids) && ids.includes(row.sourceId) && adapted(row)
function bodyIssue(d,row,today,now) {
  if (d.unavailable) return d.failure||'未取得原稿'
  if (d.public!==true || d.truncated || d.snippet) return '非完整公开正文或仅有摘要'
  if (d.notice) return '纯图片公告，无文字正文，待核'
  const body=d.body
  if (!body?.trim()) return '缺少正文'
  if (body.length>5200) return '正文超过 5200 字符，待核'
  if (privateText(body) || privateText(d.title)) return '敏感信息'
  if (!(Date.parse(d.checkedAt)<=now) || shanghai(d.checkedAt)!==today) return '未在当天核读'
  const post=row.sourceId==='brand-posts'
  if (row.conflict || row.dateConflict || (post?d.accountId!==row.accountId || d.mediaDigest!==row.mediaDigest:d.title!==row.title) ||
      !day(d.date) || d.date>today || d.dateConflict || row.date && d.date!==row.date ||
      d.conflict || d.withdrawn || d.omit) return '版本、日期或来源状态待核'
}

function stats(items,stage,calls,missing=0) {
  const list=items.map(d=>d[stage]).filter(Boolean)
  const count=status=>list.filter(x=>x.status===status).length
  const cached=count('cached'),fresh=count('recognized'),failed=count('failed'),deferred=count('deferred')
  const eligible=cached+fresh+failed+deferred+missing+count('excluded')
  return {eligible,cached,fresh,failed,deferred,excluded:count('excluded'),skipped:count('skipped'),
    sent:list.filter(x=>x.sent).length,calls,coverage:eligible?(cached+fresh)/eligible:null}
}

// 只用原账本建逐篇索引。包括已计费的坏响应，校验失败时隔离，不让下一轮换组重发。
function indexRequests(ledger) {
  const index=new Map()
  for (const [id,row] of Object.entries(ledger)) {
    for (const doc of row.recognition?.documents??[]) index.set(doc.key,id)
  }
  return index
}

export async function recognize({raw,titles,ledger,config,clock=Date.now,model={},read,delayMs,maxCalls=100,
  settings,limit,waiting=[],sourceIds,checkpoint,scans=[]}) {
  const scope=config.recognition
  if (config.collect!==true || !Array.isArray(scope?.titles) || !scope.titles.length)
    throw Error('未单独启用前置识别来源')
  const {batch}=raw,today=shanghai(clock())
  if (!batch.startsWith(today+'-')) throw Error('识别批次已跨日')
  loadLedger(true,ledger)
  const mode=model.send?'mock':'deepseek'
  const versions=protocol(settings)
  if (mode==='mock') model={key:()=>'mock',persist:()=>{},...model}
  const index=indexRequests(ledger)
  const docs=new Map(raw.items.map(d=>[articleKey(d.url),d]))
  const getArticle=articleReader({today,read,clock,delayMs})
  const originals=new Map((raw.issues??[]).map(d=>[articleKey(d.url),d]))
  const rows=[...titles]
  function linked(doc,extra=false) {
    for (const page of doc.linked??[]) {
      if (extra) rows.push(linkedTitle(page))
      if (!originals.has(page.url)) originals.set(page.url,page)
      else if (revision(originals.get(page.url))!==revision(page))
        originals.set(page.url,{...page,conflict:true})
    }
  }
  for (const doc of raw.items) linked(doc)
  const items=[],supplement=[],excluded=[],listed=new Set(titles.map(t=>articleKey(t.url)))
  const calls={title:0,body:0},seen=new Map()
  const prior=new Map(waiting.map(w=>[articleKey(w.url),w]))
  const remaining=[]
  let stopped='',duplicates=0
  // 仅普通媒体可掉榜续读。按本日详情恢复标题与日期，不能用昨日缓存冒充本日材料。
  async function obtain(row) {
    const id=articleKey(row.url)
    if (!docs.has(id) && (limit==null || docs.size<limit)) {
      const d=originals.get(id)??await getArticle({...row,source:row.source||sourceOf(row.url)})
      linked(d,true)
      supplement.push(d)
      docs.set(id,d)
    }
    return docs.get(id)
  }
  for (const w of waiting) {
    if (listed.has(articleKey(w.url))) continue
    const s=sources.get(w.sourceId)
    if (!day(w.since) || Date.parse(today)-Date.parse(w.since)>90*86400000) continue
    if (!s || !permitted(w,scope.titles) || sourceIds && !sourceIds.includes(w.sourceId) ||
        ['scla','scla-news','digest','qq-weekly','sina-media'].includes(s.type)) {
      remaining.push(w)
      continue
    }
    const d=await obtain({url:w.url,sourceId:w.sourceId})
    if (!d || d.unavailable) { remaining.push(w);continue }
    rows.push({url:w.url,sourceId:w.sourceId,title:d.title,date:d.date,since:w.since})
  }
  const targets=new Set(),inventory=[]
  function register() {
    const start=items.length
    for (const row of rows.splice(0)) registerTitle(row)
    return items.slice(start)
  }
  function registerTitle(row) {
    const {url,sourceId,title}=row
    const restricted=row.reason || row.public===false || privateText(title) || !title.trim() || title.length>300
    const identity=row.target || (!restricted && hash([articleKey(url),title]))
    if (identity) targets.add(identity)
    const enabled=!restricted && permitted(row,scope.titles)
    inventory.push({sourceId,identity,enabled})
    if (!enabled) {
      const reason=row.reason || (restricted?'非公开、无标题、过长或敏感':!adapted(row)?'来源或单篇路径未适配':'标题来源未启用')
      excluded.push({sourceId,url,reason,target:identity||undefined})
      return
    }
    if (seen.has(identity)) {
      const prev=seen.get(identity)
      if (prev.date && row.date && prev.date!==row.date || prev.accountId!==row.accountId ||
          prev.mediaDigest!==row.mediaDigest || prev.image_url!==row.image_url) prev.conflict=true
      if (!prev.date && row.date) prev.date=row.date
      if (permitted(row,scope.bodies)) prev.sourceId=sourceId
      duplicates++
      return
    }
    const item={...row,listTitle:title,docId:'d'+(items.length+1),since:prior.get(articleKey(url))?.since??row.since??today}
    delete item.title
    seen.set(identity,item)
    items.push(item)
  }
  let pending=register()
  const todo=(item,stage,reason)=>({url:item.url,sourceId:item.sourceId,since:item.since,stage,reason})
  checkpoint?.([...remaining,...items.map(i=>todo(i,'title','中断后重新核读'))])
  const used=Object.values(ledger).filter(r=>r.recognition?.batch===batch).length
  let left=Math.max(0,callLimit(config,maxCalls)-used)
  async function stageRun(stage,group) {
    const due=[],parts=[]
    for (const item of group) {
      const d=docs.get(articleKey(item.url))
      const input=stage==='title'?{title:item.listTitle,date:item.date??null}:bodyInput(d)
      const inputHash=hash(input)
      const key=hash([mode,articleKey(item.url),stage,inputHash,versions.model,versions.schema,versions[stage]])
      const part={key,input,docId:item.docId,item,cached:index.has(key),stage,schema:versions.schema}
      item[stage]={key,inputHash}
      parts.push(part)
      if (!part.cached) due.push(part)
    }
    const jobs=[]
    // 1100 输出 token，常规标题每篇预留约 220，长标题保守缩组。正文一次一篇。
    for (let i=0;i<due.length;) {
      const size=stage==='body'?1:due.slice(i,i+5).some(p=>p.input.title.length>100)?2:5
      jobs.push(makeRequest(batch,stage,due.slice(i,i+size),settings))
      i+=size
    }
    if (jobs.length && left && !stopped) {
      const budget=await complete(jobs,true,ledger,{...model,config,clock,day:today,maxCalls:left})
      left-=budget.calls
      calls[stage]+=budget.calls
      stopped=budget.stopped
      for (const job of jobs) if (ledger[job.id]) {
        for (const d of job.recognition.documents) index.set(d.key,job.id)
      }
    }
    for (const part of parts) {
      const target=part.item[stage],requestId=index.get(part.key)
      if (!requestId) {
        stopped||='本轮调用次数用尽'
        const resume=/当日剩余/.test(stopped)?'下个上海自然日有额度后重新核读':
          /未结算/.test(stopped)?'先核对未结算请求':'下一获准轮次重新核读'
        Object.assign(target,{status:'deferred',reason:stopped,resume})
        remaining.push(todo(part.item,stage,resume))
        continue
      }
      const receipt=ledger[requestId]
      const bound=bindResult(receipt,part)
      if (!receipt.usage) {
        stopped='上次请求未结算，暂停付费'
        bound.reason=stopped
        bound.resume='先核对未结算请求'
        remaining.push(todo(part.item,stage,bound.resume))
      }
      Object.assign(target,{requestId,requestBatch:receipt.recognition.batch,sent:!part.cached,
        status:bound.reason?'failed':part.cached?'cached':'recognized',...bound})
    }
  }

  // 同档先识别标题，再核读本档正文。低优先级标题不能挤占高优先级正文。
  while (pending.length) {
    const ordered=orderCandidates(pending,today)
    const rank=priorityOf(ordered[0],today).rank
    const group=ordered.filter(i=>priorityOf(i,today).rank===rank)
    for (const item of group) item.priority=priorityOf(item,today)
    await stageRun('title',group)
    const bodies=[]
    for (const item of group) item.region??=item.title.results?.[0]?.market
    for (const item of orderCandidates(group,today)) {
      const result=item.title.results?.[0],title=item.listTitle
      const existing=docs.get(articleKey(item.url))??originals.get(articleKey(item.url))
      // 仅在模型排除合作或失败时找相反线索，供决定是否补读；不能用它认定或否决正文。
      const clue=(!result || result.type==='non_collab') && (item.existing || item.changed || existing?.brand ||
        item.image_url || existing?.notice || ['digest','qq-weekly'].includes(sources.get(item.sourceId)?.type) ||
        isCollab(title) || inactive(title) || isCollab(existing?.body) || inactive(existing?.body))
      // 已付费的坏标题结果仍是失败。若有独立线索，只继续正文，不重发或补签标题。
      if (!result && !(item.title.status==='failed' && clue) ||
          result?.type==='non_collab' && !result.needsBody && !clue && !result.participants.length &&
          result.announcement!=='withdrawn') {
        item.body={status:'skipped',reason:result?'明确无关，无相反线索':'待标题识别完成'}
        continue
      }
      item.trigger=!result?'标题失败，保留独立线索':result.type==='non_collab'?'存在相反线索或建议核读':result.type
      const d=await obtain({...item,title})
      const issue=!d?'本轮限读':bodyIssue(d,{...item,title},today,clock())
      if (d) {
        item.version=revision(d)
        item.origin={sourceId:d.sourceId,source:d.source,accountId:d.accountId,accountName:d.accountName,
          role:item.role,cert:d.cert,mediaDigest:d.mediaDigest,via:d.via,titleOrigin:item.titleOrigin,redacted:d.redacted,
          kind:d.notice?'image-only':'article'}
      }
      if (issue || !permitted(item,scope.bodies) || d.sourceId!==item.sourceId && !permitted(d,scope.bodies)) {
        item.body={status:'excluded',reason:issue||'正文未授权，未启用该来源的正文识别',...(!issue?{disabled:true}:{})}
        if (!d || d.unavailable) remaining.push(todo(item,'body','下一轮重新核读原文'))
        continue
      }
      bodies.push(item)
    }
    await stageRun('body',bodies)
    // 补读发现的官网原稿也按本身发布日期排档，不能借用报道日期或来源权限。
    pending=ordered.slice(group.length).concat(register())
  }
  const bySource=[]
  for (const sourceId of new Set([...scans.map(s=>s.id),...inventory.map(t=>t.sourceId)])) {
    const records=inventory.filter(r=>r.sourceId===sourceId),ids=new Set(records.map(r=>r.identity).filter(Boolean))
    const enabled=new Set(records.filter(r=>r.enabled).map(r=>r.identity))
    const group=[...enabled].map(id=>seen.get(id))
    const scan=scans.find(s=>s.id===sourceId)
    const title=stats(group,'title',undefined,ids.size-group.length)
    const failures=scan?.failures??0
    const incomplete=!!(failures || scan?.error || scan?.listed>records.length || scan?.raw && !scan?.listed)
    bySource.push({sourceId,listed:records.length,restricted:records.filter(r=>!r.identity).length,
      missed:ids.size-group.length,title,body:stats(group,'body'),failures,error:scan?.error,incomplete})
  }
  const summary={listed:inventory.length,bySource,incomplete:bySource.some(s=>s.incomplete),
    title:stats(items,'title',calls.title,targets.size-items.length),body:stats(items,'body',calls.body),
    calls:calls.title+calls.body,duplicates,excluded:excluded.length,stopped}
  return {version:1,batch,mode,versions,summary,items,excluded,supplement,waiting:remaining}
}
