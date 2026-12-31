// 命令行调度、文件适配器和运行期间的保护。所有筛选和审批判断均可脱离调度器调用。
import { randomUUID } from 'node:crypto'
import { readFileSync,lstatSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { hash,locked,read,save,shanghai } from './store.mjs'
import { windowStart } from '../src/discovery-window.js'
import { loadLedger,totals,callLimit,dailyCap,yuan,recognitionUsage } from './ledger.mjs'
import { assemble,discover } from './discover.mjs'
import {recognize} from './recognition.mjs'
import {protocol} from './recognition-protocol.mjs'
import { priorRotation,listDaily,deferredReason } from './rotation.mjs'
import {prepareCovers} from './covers.mjs'
import { checkId,dailyBatch,historyIndex,processBatch } from './batch.mjs'
import { checkedSnapshot,planDelivery } from './delivery.mjs'
import { reconcileRun } from './reconcile.mjs'
import { writeCollectionSummary } from './report.mjs'
import { applyLocalBase,applyLocalDetails,makeEvidence,makeMatch,makeProtectedChangePlan,recheckProtectedChangePlan,prepareRun,qualify } from './pipeline.mjs'
import { buildReviewPlan } from './item-review.mjs'

const actions=['check','init-local','scan','local-run','recognize','inspect','review','plan','live','apply-local','restore-local','reconcile','details','verify-details','apply-changes']
const strings=['batch','from','managed','sources','limit','max-calls']
const file=name=>{
  const stat=lstatSync(name)
  if (!stat.isFile() || stat.size>50000000) throw Error('仅可导入 50MB 内的普通 JSON 文件')
  return JSON.parse(readFileSync(name,'utf8').replace(/^\uFEFF/,''))
}
const same=(a,b)=>hash(a??null)===hash(b??null)
const site='site.json'
const iso=ms=>new Date(ms).toISOString()
const localSnapshot=(current,now)=>{
  if (current===undefined) return {local:true,readAt:iso(now),items:[],detailsAvailable:true,details:[]}
  if (current?.local!==true || !Number.isFinite(Date.parse(current.readAt)) || Date.parse(current.readAt)>now)
    throw Error('本地站点标记或时间异常，不覆盖')
  return {...current,readAt:iso(now)}
}
function usage(ledger,now,config) {
  const {daily,pending}=totals(ledger,now,config)
  return {date:daily.date,pending,estimatedYuan:yuan(daily.estimate),reservedYuan:yuan(daily.reserved),
    remainingYuan:yuan(daily.remaining),actualYuan:null}
}
function offlineLedger(storage) {
  try {
    const ledger=storage.read('ledger.json')
    if (ledger) {
      const config=storage.read('deepseek.json',{})
      dailyCap(config)
      return {ledger:loadLedger(false,ledger),config}
    }
  } catch {return {ledger:{},notice:'账本不可用，仅离线处理。请核查原账本，禁止付费'}}
  return {ledger:{},notice:'未配置模型账本，仅离线处理'}
}

async function executeInner(args,{storage={read,save,listDaily},clock=Date.now,load=file,collect=discover,
  model,continueRounds=false,cacheOnly=false,images={},readArticle,delayMs,settings,activityWrite,catalog}={},ctx={}) {
  const {values:v}=parseArgs({args,options:Object.fromEntries([['no-images',{type:'boolean'}],['include-gaps',{type:'boolean'}],...actions.map(k=>[k,{type:'boolean'}]),
    ...strings.map(k=>[k,{type:'string'}])])})
  const modes=actions.filter(k=>v[k])
  if (modes.length!==1) throw Error('一次请选择一个操作 --'+actions.join(' / --'))
  const [mode]=modes
  if (v['apply-changes'] && !activityWrite) throw Error('未提供离线受保护写入端')
  const scan=mode==='scan'||mode==='local-run'
  const allowed=scan?['batch','from','sources','limit',...(v.scan?['managed']:[])]:
    v['init-local']?['from']:v.check?[]:v.live||v.recognize?['batch','max-calls']:['batch']
  if (v['no-images'] && !(v.plan || v['local-run']) || strings.some(k=>v[k]!==undefined && (!allowed.includes(k)||!v[k].trim())) ||
      v.from && (v.sources||v.limit) || v['include-gaps'] && (!scan || v.from)) throw Error('操作与参数不匹配')
  const today=shanghai(clock())
  const current=()=>{const n=clock(); if(shanghai(n)!==today) throw Error('运行跨日，须重新核读'); return n}
  const status={mode,day:today,calls:0,cloudWrites:0}
  if (v.check) {
    const snapshot=localSnapshot(storage.read(site),current())
    checkedSnapshot(snapshot,current())
    const {ledger,notice,config}=offlineLedger(storage)
    return {...status,localRows:snapshot.items.length,notice,usage:notice?null:usage(ledger,current(),config)}
  }
  if (v['init-local']) {
    if (!v.from || storage.read(site)!==undefined) throw Error('初始化需要完整快照，且不能覆盖站点')
    const source=load(v.from)
    checkedSnapshot(source,current())
    if (!source.items.length || source.items.some(row=>!Object.hasOwn(row,'tier')))
      throw Error('请确认主记录非空且包含分级')
    const copy={readAt:source.readAt,local:true,items:source.items,detailsAvailable:true,details:source.details}
    if (storage.read(site)!==undefined) throw Error('站点已经初始化')
    storage.save(site,copy)
    if (!same(storage.read(site),copy)) throw Error('本地初始化回读不符')
    return {...status,localRows:copy.items.length,details:copy.details.length}
  }
  const imported=v.from?load(v.from):null
  const batch=v.batch??(v.from?imported?.batch:scan?today+'-'+randomUUID():null)
  checkId(batch,v['restore-local'] && typeof batch==='string'?batch.slice(0,10):today)
  const path='daily/'+batch+'/'
  ctx.batch=batch
  Object.assign(status,{batch,folder:'pilot/local/'+path})
  const get=k=>storage.read(path+k+'.json')
  const put=(k,x)=>storage.save(path+k+'.json',x)
  const need=k=>{const x=get(k);if(x==null) throw Error('缺少本批 '+k+'.json');return x}
  const unchanged=(k,x)=>{if(!same(get(k),x)) throw Error(k+'.json 与批次不符或已变动')}
  const freeze=(k,x)=>{
    if (get(k)===undefined) put(k,x)
    else unchanged(k,x)
  }
  // 回退只认本机保存前后两份快照的摘要。撤回决定、隔日、外部服务失败均不能阻止复原。
  if (v['restore-local']) {
    const pin=need('local-commit'), before=need('before'), meta=need('scan')
    const old=meta.originalAt?{...before,readAt:meta.originalAt}:before
    const stored=storage.read(site)
    if (!meta.local || !before.local || !stored?.local || pin.batch!==batch || pin.prior!==hash(old) ||
        !pin.applied.includes(hash(stored)) || get('restored')) throw Error('缺本地写入记录或站点已变，禁止回退')
    storage.save(site,old)
    if (!same(storage.read(site),old)) throw Error('回退核对失败')
    put('restored',{at:iso(current()),from:hash(stored),to:hash(old)})
    return {...status,restored:true}
  }
  let pages
  if (scan) {
    if (get('raw')!==undefined || get('scan')!==undefined || get('before')!==undefined)
      throw Error('批次已存在，不覆盖原稿')
    const old=v.managed?undefined:storage.read(site)
    const before=v.managed?load(v.managed):localSnapshot(old,current())
    if (v.managed && before?.local!==undefined) throw Error('管理快照不能使用本地标记')
    checkedSnapshot(before,current())
    if (before.items.some(row=>!Object.hasOwn(row,'tier'))) throw Error('主记录缺少分级')
    const native=!v.from
    // 试跑读过的文章仍须在正式任务中重新核读。旧 managed 游标未区分两种用途，保留但不沿用。
    const trial=/^\d{4}-\d\d-\d\d-trial/i.test(batch)
    const rotation='rotation-'+(v.managed?(trial?'managed-trial':'managed-active'):'local')+'.json'
    const prior=native?priorRotation(storage,rotation,today):{}
    const recent=prior.day===today?prior.urls:[]
    const checkpoint=progress=>storage.save(rotation,{version:2,day:today,urls:recent,...progress})
    // 默认只读新增。补缺须显式选择，且本机采集模型已启用。扫描本身绝不付费。
    const includeGaps=!!v['include-gaps'] && storage.read('deepseek.json',{})?.collect===true
    const result=native?await collect({batch,before,now:current(),clock,recent,prior,checkpoint,includeGaps,
      keepPages:!!v['local-run'],sourceIds:v.sources?.split(','),limit:v.limit===undefined?undefined:Number(v.limit)}):
      {raw:imported,coverage:{imported:true,received:imported?.items?.length}}
    const {raw,coverage}=result
    pages=result.pages
    if (raw?.batch!==batch) throw Error('导入的批次号不符')
    const {queue}=assemble(raw,before,null,current(),{native})
    const meta={batch,native,local:!v.managed,original:hash(old??null),originalAt:old?.readAt,source:hash({before,raw})}
    if (native && result.titles) {
      freeze('titles',result.titles)
      Object.assign(meta,{titles:hash(result.titles),queue:hash(queue),sourceIds:v.sources?.split(','),
        scans:coverage.stats?.map(({id,error,listed,raw,failures,entries})=>({id,error,listed,raw,
          failures:(failures?.length??0)+(entries?.filter(e=>e.error).length??0)})),
        limit:v.limit?Number(v.limit):undefined})
      status.listed=result.titles.length
    }
    for(const [name,data] of Object.entries({before,raw,queue,discovery:coverage,scan:meta})) freeze(name,data)
    if (native) {
      checkpoint({...result.progress,urls:[...new Set([...recent,...raw.items.map(x=>x.url)])]})
      status.chunks=coverage.chunks
      status.rotation=coverage.rotation
      status.gapReads=coverage.gaps?.read
      status.includeGaps=includeGaps
    }
    const posts=coverage.stats?.find(s=>s.id==='brand-posts')
    if (posts) {
      const accounts=posts.accounts??[]
      const windowDays=posts.freshnessDays??7
      status.brandPosts={queued:posts.queued,read:posts.read,complete:posts.complete,
        deferred:posts.deferred,unchanged:posts.unchanged,failedAccounts:posts.failures?.length??0,
        accounts:accounts.length,
        listed:accounts.reduce((n,a)=>n+(a.listed??0),0),
        // 首屏有内容不等于覆盖完整窗口：账号可见最早日期晚于窗口起点时单独计数。
        windowGaps:accounts.filter(a=>a.earliest && a.earliest>windowStart(today,windowDays)).length,
        weibo:posts.weibo}
    }
    const failed=coverage.stats?.filter(s=>s.error || s.empty).map(s=>s.id)??[]
    Object.assign(status,{received:raw.items.length,complete:coverage.complete,pending:coverage.pending?.length,
      deferred:coverage.pending?.filter(x=>x.reason===deferredReason).length,posters:coverage.posters,
      failedOrEmpty:failed,needsCheck:queue.filter(x=>x.reason).length})
    const idle=native && !raw.items.length && (v.scan && !!status.listed || !!coverage.stats?.some(s=>s.raw>0))
    if (idle) status.noNewCandidates=true
    const unreadable=native && !idle && !coverage.complete && !coverage.posters
    if (v.scan || unreadable) return {...status,stopped:unreadable?'无可核读正文，请查 discovery.json':undefined}
  }

  const meta=need('scan'),raw=need('raw'),before=need('before')
  const now=current()
  checkedSnapshot(before,now)
  if (meta.source!==hash({before,raw}) || raw.batch!==batch || meta.batch!==batch ||
      meta.local!==(before.local===true)) throw Error('批次原稿、基线或存储类型已变')
  const local=meta.local
  const titles=meta.titles?need('titles'):undefined
  if (meta.titles && (hash(titles)!==meta.titles || hash(need('queue'))!==meta.queue))
    throw Error('标题清单或排队文件已变')
  const initial=get('manifest')===undefined
  const recognition=get('recognition'),pin=get('recognition-pin')
  if (recognition || pin) {
    if (!recognition || !pin || !same(pin,{source:hash(meta),result:hash(recognition),queue:hash(need('recognition-queue'))}) ||
        !same(recognition.versions,protocol(settings))) throw Error('识别结果、队列或协议已变，请另开批次')
  }
  if (v.recognize) {
    ctx.mode=model?.send?'mock':'model'
    if (!initial || !meta.native || !titles || get('decisions') || get('receipts') || get('delivery'))
      throw Error('仅允许原生扫描后、首次冻结前识别')
    if (local && hash(storage.read(site)??null)!==meta.original) throw Error('站点已变，请重新采集')
    if (recognition) return {...status,replay:true,summary:recognition.summary}
    const config=storage.read('deepseek.json',{})
    const ledger=storage.read('ledger.json',null)
    if (cacheOnly && (totals(ledger,current(),config).pending || !recognitionUsage(ledger,batch).calls))
      throw Error('未找到本批已结算请求或有未结算请求，不能收尾')
    const lane=local?'local':/^\d{4}-\d\d-\d\d-trial/i.test(batch)?'managed-trial':'managed-active'
    const pending='recognition-pending-'+lane+'.json'
    const recovery='recognition-recovery-'+lane+'.json'
    const rounds=[],searchCache=new Map(),pages=new Map()
    // 恢复清单保住未冻结、可能掉榜的来源。只有最近一轮完成后的待办才是上一轮剩余量。
    const interrupted=storage.read(recovery,[])
    const waitingAtStart=[...interrupted,...storage.read(pending,[])]
    const checkpoint=rows=>{
      storage.save(recovery,rows)
      if (!rounds.length && !interrupted.length && !cacheOnly) storage.save(pending,rows)
    }
    const fetchArticle=readArticle??(!model?.send && (await import('../src/imgcheck.js')).publicHtml)
    const readOnce=fetchArticle?(url=>{
      if (!pages.has(url)) pages.set(url,Promise.resolve().then(()=>fetchArticle(url)))
      return pages.get(url)
    }):undefined
    let report
    // 同一采集快照只冻结一份最终计划。续轮仅改变请求批次，重启按原批次和逐篇缓存恢复。
    for (let n=1;;n++) {
      const id=n===1?batch:batch+'-r'+n
      const previous=Object.values(ledger??{}).filter(e=>e.recognition?.batch===id).length
      report=await recognize({raw:{...raw,batch:id},titles,before,config,ledger,clock,read:readOnce,delayMs,settings,
        maxCalls:Number(v['max-calls']??100),limit:meta.limit,sourceIds:meta.sourceIds,scans:meta.scans,
        archiveStale:!local || !meta.sourceIds,cacheOnly,...(catalog?{catalog}:{}),
        waiting:waitingAtStart,searchCache,checkpoint,model:{...model,persist:()=>storage.save('ledger.json',ledger)}})
      current()
      const {calls,waiting,stopped}=report.summary
      const stages=Object.fromEntries(['title','body','recheck'].map(k=>{
        const {calls,sent}=report.summary[k]
        return [k,{calls,sent}]
      }))
      const {archived,waitingUrls,waitingByStage,modelDeferred}=report.summary
      rounds.push({batch:id,calls,previous,waiting,waitingUrls,waitingByStage,modelDeferred,stopped,stages})
      if (!cacheOnly) {
        put('recognition-progress',{batch,archived,rounds,completedAt:iso(current())})
        storage.save(pending,report.waiting)
      }
      if (cacheOnly || !continueRounds || v['max-calls'] || !waiting || stopped!=='本轮调用次数用尽' ||
          totals(ledger,current(),config).pending || !calls && !previous) break
    }
    if (continueRounds) {
      report.batch=batch
      report.summary.rounds=rounds
      for (const stage of ['title','body','recheck']) for (const k of ['calls','sent'])
        report.summary[stage][k]=rounds.reduce((sum,r)=>sum+r.stages[stage][k],0)
      report.summary.calls=rounds.reduce((sum,r)=>sum+r.calls,0)
    }
    const newCalls=report.summary.calls
    if (cacheOnly) {
      if (newCalls || totals(ledger,current(),config).pending ||
          !(report.summary.title.cached || report.summary.body.cached)) throw Error('缺少有效缓存或有未结算请求，不能收尾')
      const prior=recognitionUsage(ledger,batch)
      for (const k of ['title','body','recheck']) report.summary[k].calls=prior[k]
      report.summary.calls=prior.calls
      report.summary.cacheOnly=true
    }
    current()
    for (const [k,x] of Object.entries({scan:meta,before,raw,titles})) unchanged(k,x)
    const {queue}=assemble(raw,before,null,current(),{native:true,recognition:report})
    freeze('recognition-queue',queue)
    freeze('recognition',report)
    freeze('recognition-pin',{source:hash(meta),result:hash(report),queue:hash(queue)})
    if (cacheOnly) storage.save(pending,report.waiting)
    storage.save(recovery,[])
    return {...status,calls:newCalls,summary:report.summary,stopped:report.summary.stopped||undefined,
      usage:usage(ledger,current(),config)}
  }
  const articles=recognition?raw.items.concat(recognition.supplement):raw.items
  const writeLocal=v['apply-local']||v['local-run']
  if (!local && writeLocal) throw Error('禁止把管理快照写入本地站点')
  const checks=get('checks'),materials=get('materials')
  let reviewPlan=get('review-plan')
  if (materials!==undefined && (materials?.batch!==batch || !Array.isArray(materials.items) ||
      materials.items.some(x=>!articles.some(d=>d.url===x.url)))) throw Error('封面材料须与原稿同批同链接')
  const shared=storage.read('excerpts.json',{}),notes=get('excerpts')
  const excerpts={...shared,...notes}
  const decisions=get('decisions')
  const sources={meta,checks,materials,pin}
  function checkFiles(){
    current()
    for(const [k,x] of Object.entries({scan:meta,before,raw,checks,materials,decisions,excerpts:notes,
      ...(get('review-plan')!==undefined?{'review-plan':get('review-plan')}:{})})) unchanged(k,x)
    unchanged('recognition',recognition)
    unchanged('recognition-pin',pin)
    if (meta.titles && (hash(need('titles'))!==meta.titles || hash(need('queue'))!==meta.queue) ||
        pin && hash(need('recognition-queue'))!==pin.queue) throw Error('排队文件已变')
    if (!same(storage.read('excerpts.json',{}),shared)) throw Error('编号摘录已改变')
  }
  if (v.inspect) {
    if (!initial) throw Error('计划已冻结，请查看 covers.json')
    const {pool,queue}=assemble(raw,before,checks,now,{native:meta.native,recognition})
    const {results}=await prepareCovers(pool,before,now,{...images,materials,offline:false})
    checkFiles()
    put('candidates',{batch,queue,results})
    return {...status,articles:queue.length,withCandidates:results.filter(r=>r.candidates.length).length}
  }
  if (initial && !(v.plan || v['local-run'] || v.review)) throw Error('请先用 --plan 冻结本批计划')
  const protectedBatch=before.schemaVersion===2 && !local && (activityWrite || get('change-plan')?.executable)
  if (v['apply-changes'] && (!protectedBatch || initial || get('restored') || get('receipts') || get('after') || get('a6')))
    throw Error('缺少独立冻结计划或已进入其他交付流程')
  if (protectedBatch && !v.plan && !v.review && !v['apply-changes']) throw Error('受保护批次须独立核对，不混用其他交付流程')
  const {ledger,notice,config}=v['apply-changes']?{ledger:{}}:v.live ? {ledger:loadLedger(true,storage.read('ledger.json',null)),
    config:storage.read('deepseek.json',{})}:offlineLedger(storage)
  if (decisions && (initial || v.live)) throw Error('请在计划生成及模型审核后单独核对 decisions.json')
  let pool,admission,input,calendar,review,covers
  if (initial) {
    const opts=v['no-images']?{skipImages:true}:
      {...images,materials,offline:false}
    if (pages?.size && !v['no-images']) {
      const {publicHtml}=await import('../src/imgcheck.js')
      opts.fetchHtml=url=>pages.get(url)??publicHtml(url)
    }
    const plan=await prepareRun({raw,before,checks,recognition,now,native:meta.native,ledger,config,excerpts,covers:opts})
    ;({pool,admission,input,calendar,review,covers}=plan)
    checkFiles()
    const manifest={batch,images:!v['no-images'],materials:hash(sources),reports:hash({pool,admission,input,covers})}
    for(const [k,x] of Object.entries({pool,input,covers,admission,manifest})) freeze(k,x)
  } else {
    const manifest=need('manifest')
    pool=need('pool')
    covers=need('covers')
    const original=assemble(raw,before,checks,now,{native:meta.native,recognition}).pool
    for (const row of original.proposed) {
      const proof=covers.find(c=>c.stage==='new' && c.url===row.url && c.fragmentId===row.fragmentId)
      if (proof?.offline || proof?.cover?.offline) throw Error('离线封面不能签发计划')
      if (proof?.articleChanged) row.conflict=true
      row.cover=proof?.cover??null
    }
    if (!same(original,pool)) throw Error('规则或原稿已变，须重新核实')
    ;({admission,input,calendar}=qualify(pool,before,now,decisions))
    unchanged('admission',admission)
    unchanged('input',input)
    if (v['no-images'] && manifest.images) throw Error('此批已核图，请另开批次')
    if (!same(manifest,{batch,images:manifest.images,materials:hash(sources),reports:hash({pool,admission,input,covers})}))
      throw Error('已核计划或证据变动，请另开批次')
    if (v['apply-changes']) {
      checkFiles()
      const frozen={batch,before,raw,scan:meta,checks,recognition,pin,queue:get('recognition-queue'),covers,decisions,
        evidence:need('evidence'),matches:need('matches'),changes:need('changes'),review:reviewPlan}
      if (frozen.evidence.inputHash!==hash(input)) throw Error('冻结证据与输入不符')
      const {permissions,approvals,db,atomic}=activityWrite
      const plan=recheckProtectedChangePlan(need('change-plan'),{...frozen,permissions,approvals,now})
      if (!plan.executable || !db || atomic!==true) return {...status,writes:0,changeStatus:'plan-only'}
      const {executeProtectedWrite,independentReadback}=await import('./activity-write.mjs')
      const prior=get('change-start') || get('change-receipts') || get('change-after') || get('change-check')
      let writes=0
      if (!prior) {
        freeze('change-start',{batch,planDigest:plan.digest})
        const applied=await executeProtectedWrite(db,plan,{input:frozen,permissions,approvals,now})
        freeze('change-receipts',applied.file)
        writes=applied.receipts.filter(x=>x.status==='written').length
      }
      const read=await independentReadback(db,plan,{before,receipts:get('change-receipts'),now:current()})
      if (!read.snapshot) throw Error(read.issues[0].reason)
      if (!get('change-after')) freeze('change-after',read.snapshot)
      if (!get('change-check')) freeze('change-check',read.check)
      if (!read.ok) return {...status,writes,changeStatus:read.check.status,check:read.check}
      const {reconcileEvidence}=await import('./reconcile.mjs')
      const saved=need('change-check')
      unchanged('change-check',reconcileEvidence({before,plan,after:need('change-after'),
        receipts:need('change-receipts'),now:Date.parse(saved.checkedAt)}))
      return {...status,writes,changeStatus:read.check.status,check:read.check}
    }
    let maxCalls=100
    if (v.live) {
      if (config.collect!==true) throw Error('本机付费开关未开启')
      if (get('receipts') || get('after') || get('delivery') || get('a6')) throw Error('已进入交付阶段，禁止同批再付费')
      if (local && hash(storage.read(site)??null)!==meta.original) throw Error('站点已变，禁止按旧计划付费')
      maxCalls=callLimit(config,Number(v['max-calls']??100))
      checkFiles()
    }
    // 与 prepareRun 首次冻结使用同一个纯核验入口。dailyBatch 额外的 replay
    // 只表示付费执行状态，不能混进冻结的 review 或改变同批材料。
    const reviewBatch=protectedBatch && !v.live?processBatch:dailyBatch
    review=await reviewBatch(input,{batch,now,base:historyIndex(before),live:!!v.live,
      ledger,excerpts,decisions,maxCalls,model:{...model,clock,config,round:recognition?batch:undefined}},storage)
    checkFiles()
    unchanged('input',input)
    unchanged('decisions',decisions)
  }
  const evidence=makeEvidence({input,review,calendar,admission,pool},ledger,now)
  const saveReport=protectedBatch?freeze:put
  saveReport('review',review)
  saveReport('evidence',evidence)
  // B6 · 匹配与变更计划：只生成 matches.json / changes.json，不执行 SQL、不写库。
  const match=makeMatch({input,admission,before,checks},now)
  saveReport('matches',match.matches)
  saveReport('changes',match.changes)
  // 逐项业务审核：未冻结的候选审核清单先落盘并绑定当前材料；正式计划只接纳 PASS 项。
  if (protectedBatch && reviewPlan===undefined) {
    reviewPlan=buildReviewPlan({batch,before,raw,checks,recognition,covers,decisions,evidence:need('evidence'),
      matches:need('matches'),changes:need('changes'),admission,input,now})
    freeze('review-plan',reviewPlan)
    reviewPlan=get('review-plan')
  }
  const frozen={batch,raw,before,scan:meta,checks,recognition,pin,queue:get('recognition-queue'),covers,decisions,
    evidence:need('evidence'),matches:need('matches'),changes:need('changes'),review:reviewPlan,now,
    permissions:activityWrite?.permissions,approvals:activityWrite?.approvals}
  if (v.review) {
    if (!reviewPlan) throw Error('缺逐项审核清单')
    return {...status,review:{digest:reviewPlan.digest,...reviewPlan.summary},plan:false}
  }
  if (protectedBatch && !initial && get('change-plan')!==undefined) recheckProtectedChangePlan(need('change-plan'),frozen)
  else saveReport('change-plan',makeProtectedChangePlan(frozen))
  const {budget,coverage}=review
  Object.assign(status,{local,notice,usage:notice?null:usage(ledger,now,config),calls:budget.calls,cached:budget.cached,
    stopped:budget.stopped||undefined,inputHash:review.inputHash,targets:coverage.targets,selected:coverage.selected,
    reviewed:coverage.reviewed,calendar:calendar.items.length,planned:admission.items.length,
    skipped:admission.skipped.length,provenCovers:covers.filter(x=>x.cover).length,
    ...(reviewPlan?{review:{digest:reviewPlan.digest,...reviewPlan.summary}}:{})})
  if (v.plan || v.live) return status

  const targets=coverage.results
  const reconcile=(after,receipts,delivery)=>reconcileRun({before,admission,receipts,after,delivery,now,targets})
  const commit=(from,to)=>{
    checkFiles()
    if (hash(storage.read(site)??null)!==from) throw Error('站点已更新，禁止覆盖')
    for(const [k,data] of Object.entries({pool,input,admission,covers})) unchanged(k,data)
    const prior=hash(meta.originalAt?{...before,readAt:meta.originalAt}:before)
    const applied=[...new Set([hash(need('after')),hash(to)])]
    put('local-commit',{batch,prior,applied})
    storage.save(site,to)
    if (!same(storage.read(site),to)) throw Error('本地写后回读不符')
  }
  if (get('restored')) throw Error('该批已回退，须另开批次')
  if (writeLocal && !get('after')) {
    const planned=applyLocalBase(before,admission,now)
    freeze('receipts',planned.receipts)
    freeze('after',planned.after)
  }
  const receipts=need('receipts'),after=need('after')
  if (local) {
    const expected=applyLocalBase(before,admission,Date.parse(after.readAt))
    if (!same(expected.after,after) || !same(expected.receipts,receipts)) throw Error('本地主表或回执与程序重算不符')
  }
  const baseCheck=reconcile(after,receipts)
  const expected=hash(after)
  if (writeLocal && !get('a6') && hash(storage.read(site)??null)!==expected)
    commit(meta.original,after)
  put('base-check',baseCheck)
  if (v.reconcile || writeLocal && !get('a6')) {
    if (local && !same(storage.read(site),after)) throw Error('本地当前站点与回执不符')
    return {...status,actual:baseCheck.actual,latest:baseCheck.latest,complete:baseCheck.complete,displayMatches:baseCheck.displayMatches}
  }
  if (!baseCheck.complete) throw Error('主表回执不完整，暂停扩展')
  const approval=need('delivery')
  if (approval.receipts && !same(approval.receipts,receipts)) throw Error('审批包含不符的回执')
  const a6=planDelivery(after,review,{...approval,receipts},now,{pool,before,decisions})
  checkFiles()
  unchanged('delivery',approval)
  unchanged('after',after)
  unchanged('receipts',receipts)
  if (v.details) {
    if (local && !same(storage.read(site),after)) throw Error('扩展前站点已变')
    if (a6.items.length) freeze('a6',a6)
    else put('a6-skipped',a6)
    return {...status,details:a6.items.length,held:a6.skipped.length,digest:a6.digest}
  }
  if (!a6.items.length) throw Error('无可核实的扩展计划')
  unchanged('a6',a6)
  if (writeLocal && !get('final')) freeze('final',applyLocalDetails(after,a6,now))
  const final=need('final')
  if (local && !same(final,applyLocalDetails(after,a6,Date.parse(final.readAt))))
    throw Error('本地扩展与程序重算不符')
  const report=reconcile(final,receipts,a6)
  if (writeLocal && !same(storage.read(site),final)) commit(expected,final)
  if (local && !same(storage.read(site),final)) throw Error('本地站点与扩展回执不符')
  put('final-check',report)
  return {...status,actual:report.actual,complete:report.complete,displayMatches:report.displayMatches}
}

// B8 整改 · 日采主流程接入自动日报：成功或异常均用本批真实材料独立复核，
// 生成同源 collection-summary.json / .md，保留可确认的最后阶段、数量与原因。绝不抛错。
export async function execute(args,deps={}) {
  const ctx={}
  let error=null
  try { return await executeInner(args,deps,ctx) }
  catch(e) { error=e; throw e }
  finally {
    const storage=deps.storage??{read,save,listDaily}
    const clock=deps.clock??Date.now
    if (ctx.batch) writeCollectionSummary(storage,ctx.batch,{now:clock(),mode:ctx.mode,error})
  }
}

export async function main(args=process.argv.slice(2)) {
  try {
    if (+process.versions.node.split('.')[0]<24) throw Error('请使用 Node.js 24 或更高版本')
    const result=await locked(()=>execute(args))
    console.log(JSON.stringify(result,null,2))
    if (result.stopped && ['recognize','live'].includes(result.mode) || !result.noNewCandidates && (result.received===0 || result.complete===0 && !result.posters) || result.complete===false || result.displayMatches===false ||
        result.held || result.mode==='details' && !result.details) process.exitCode=2
  } catch(e) {
    // 不打印正文、凭据、响应、SQL 或解析器回显的 JSON。
    const reason=e instanceof SyntaxError?'JSON 解析失败':e.code==='EEXIST'?'采集锁已存在':
      e.code==='ENOENT'?'缺少文件':e.code||(/^[^\r\n]{1,100}$/.test(e.message) && !/[{}@:/\\]/.test(e.message)?e.message:'输入或运行环境异常')
    console.error('本轮停止，勿用旧报告。'+reason)
    process.exitCode=1
  }
}
if (fileURLToPath(import.meta.url)===process.argv[1]) await main()
