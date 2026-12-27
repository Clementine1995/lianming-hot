// Node 24，受信 WorkBuddy 会话专用。install 与日常日采隔离，事故回退只生成计划。
import {fileURLToPath} from 'node:url'
import {existsSync,mkdirSync,writeFileSync} from 'node:fs'
import {isDeepStrictEqual as equal} from 'node:util'
import {hash,locked,read,root,save,shanghai} from './store.mjs'
import {checkAccess,cloudSnapshot,commitCloud,frozenInput,rights,workbuddy,writer,appId} from './cloud-adapter.mjs'
import {sameTables} from './activity-check.mjs'
import {management} from './activity-plan.mjs'
import {execute} from './daily.mjs'
import {cacheOnlyStop} from './recognition.mjs'
import {writeCollectionSummary} from './report.mjs'
import {callLimit,dailyCap,loadLedger,totals} from './ledger.mjs'

function create(name,obj) {
  const url=new URL(name,root)
  mkdirSync(new URL('.',url),{recursive:true})
  writeFileSync(url,JSON.stringify(obj,null,2)+'\n',{flag:'wx'})
  if (!equal(read(name),obj)) throw Error('本地证据回读不符')
}
async function backup(query,folder) {
  await checkAccess(query)
  const first=await cloudSnapshot(query)
  const path=folder+'before.json'
  create(path,first.value)
  const saved=read(path)
  management(saved,Date.now())
  const {verifyBackup}=await import('./cloud-backup.mjs')
  const restored=await verifyBackup(saved)
  const second=await cloudSnapshot(query)
  if (first.baseline!==second.baseline || !sameTables(saved,second.value)) throw Error('两次管理快照不一致')
  create(folder+'verified.json',{appId,digest:saved.digest,baseline:first.baseline,counts:saved.counts,restored,
    checkedAt:second.value.readAt})
  return saved
}
function budget() {
  const config=read('deepseek.json',{})
  const state=totals(loadLedger(true,read('ledger.json',null)),Date.now(),config)
  if (config.collect!==true || !config.recognition?.titles?.length || !config.recognition?.bodies?.length ||
      !dailyCap(config) || !callLimit(config) || state.pending) throw Error('模型未启用或需核账')
}
function validRecognition(get,batch) {
  const r=get('recognition')
  const s=r?.summary
  if (r?.batch!==batch || r.mode!=='deepseek' || !s || !(s.calls || s.title.cached || s.body.cached) ||
      s.stopped && !(s.cacheOnly && s.stopped===cacheOnlyStop) &&
      !['本轮调用次数用尽','当日剩余额度或余额不足以预留','当日剩余额度不足以预留'].includes(s.stopped))
    throw Error('前置识别中断或缺有效记录')
}
function batchFiles(batch) {
  const prefix='daily/'+batch+'/'
  const get=k=>read(prefix+k+'.json')
  const put=(k,x)=>create(prefix+k+'.json',x)
  return {prefix,get,put}
}
async function run([cmd,batch,digest,...rest]) {
  if (process.versions.node.split('.')[0]!=='24') throw Error('必须使用 Node 24')
  if (!process.env.CODEBUDDY_MCP_CONFIG) throw Error('缺 WorkBuddy 受信连接')
  const query=workbuddy()
  if (cmd==='install' && batch===undefined) {
    const folder='workbuddy/b9/install-'+Date.now()+'/'
    const before=await backup(query,folder)
    const oid=await writer(query,true)
    await checkAccess(query)
    const {value}=await cloudSnapshot(query)
    if (!sameTables(before,value)) throw Error('安装前后出现数据变化')
    const result={appId,oid,folder,verified:true,counts:before.counts,digest:before.digest}
    create(folder+'installed.json',result)
    return result
  }
  if (!['collect','sample','finish','review','plan','commit','probe','rollback-plan'].includes(cmd) || rest.length ||
      !/^\d{4}-\d\d-\d\d-daily\d{6}$/.test(batch) ||
      (!['probe','rollback-plan'].includes(cmd) && !batch.startsWith(shanghai(Date.now())+'-')) ||
      (cmd==='commit'?!/^[a-f0-9]{64}$/.test(digest):digest!==undefined)) throw Error('命令、日期、批次或摘要错误')
  const {prefix,get,put}=batchFiles(batch)
  const folder='workbuddy/b9/'+batch+'/production/'
  if (cmd==='probe' || cmd==='rollback-plan') {
    await checkAccess(query)
    const {value:current}=await cloudSnapshot(query)
    const path=folder+cmd+'-'+Date.now()+'/'
    create(path+'current.json',current)
    if (cmd==='probe') {
      const rows=current.relations.collection_operations.filter(r=>r.batch===batch)
      return {batch,path,operationsFound:rows.length,baselineUnchanged:sameTables(get('before'),current),
        recordedReceipt:!!get('change-receipts'),verified:false}
    }
    const {rollbackSQL}=await import('./cloud-rollback.mjs')
    const {sql,hiddenIds,expected}=await rollbackSQL({before:get('before'),plan:get('change-plan'),
      receipts:get('change-receipts'),after:get('change-after'),check:get('change-check'),current})
    create(path+'expected.json',expected)
    writeFileSync(new URL(path+'conditional.sql',root),sql,{flag:'wx'})
    return {batch,path,hiddenIds,executed:false}
  }
  if (cmd==='collect' || cmd==='sample') {
    if (existsSync(new URL(prefix,root)) || existsSync(new URL(folder,root))) throw Error('批次已存在，禁止重跑')
    budget()
    await writer(query)
    const before=await backup(query,folder)
    const scan=await execute(['--scan','--managed',fileURLToPath(new URL(folder+'before.json',root)),
      '--include-gaps','--batch',batch,...(cmd==='sample'?['--sources','socialbeta-index']:[])])
    if (get('before')?.digest!==before.digest || !get('scan')?.native) throw Error('扫描与管理基线不符')
    const r=await execute(['--recognize','--batch',batch],{continueRounds:cmd==='collect'})
    budget()
    validRecognition(get,batch)
    const {title,body,recheck,waiting,waitingUrls,waitingByStage,modelDeferred,archived,stopped}=r.summary
    return {batch,listed:scan.listed,received:scan.received,complete:scan.complete,posters:scan.posters,
      pending:scan.pending,failedSources:scan.failedOrEmpty,rounds:r.summary.rounds,title,body,recheck,
      archived,waiting,waitingUrls,waitingByStage,modelDeferred,stopped,usage:r.usage}
  }
  const before=get('before')
  const verified=read(folder+'verified.json')
  if (!before || !equal(read(folder+'before.json'),before) || verified?.digest!==before.digest ||
      verified?.appId!==appId || verified?.restored!==true ||
      get('scan')?.local!==false || get('scan')?.native!==true) throw Error('缺本批可恢复的完整管理基线')
  budget()
  // 显式收尾只允许当日、已扫描但未冻结的批次。原文须重新核对，不发模型请求，不规划或提交。
  if (cmd==='finish') {
    if (['recognition','recognition-pin','recognition-queue','manifest','change-plan','cloud-plan-check',
      'change-start','change-receipts','change-after','cloud-receipts'].some(k=>get(k)!==undefined))
      throw Error('已有冻结或写入痕迹，禁止重新收尾')
    const r=await execute(['--recognize','--batch',batch],{cacheOnly:true})
    validRecognition(get,batch)
    const {title,body,recheck,archived,waiting,waitingUrls,waitingByStage,modelDeferred,stopped}=r.summary
    return {batch,cacheOnly:true,calls:r.calls,batchCalls:r.summary.calls,title,body,recheck,
      archived,waiting,waitingUrls,waitingByStage,modelDeferred,stopped,usage:r.usage}
  }
  validRecognition(get,batch)
  const activityWrite={permissions:rights,approvals:[]}
  if (cmd==='review') {
    if (['change-start','change-plan','cloud-plan-check','change-receipts','change-after'].some(k=>get(k)!==undefined))
      throw Error('已有冻结计划或执行痕迹，禁止重新审核')
    const r=await execute(['--review','--batch',batch],{activityWrite})
    const reviewPlan=get('review-plan')
    if (!reviewPlan || reviewPlan.batch!==batch) throw Error('未生成逐项审核清单')
    return {batch,reviewDigest:reviewPlan.digest,review:reviewPlan.summary,plan:false}
  }
  const planOnce=async()=>{
    await execute(['--plan','--batch',batch],{activityWrite})
    return get('change-plan')
  }
  if (cmd==='plan') {
    if (get('change-start')) throw Error('已有执行痕迹，禁止重新规划')
    if (!get('review-plan')) await execute(['--review','--batch',batch],{activityWrite})
    if (!get('review-plan') || get('review-plan').batch!==batch) throw Error('缺逐项审核清单')
    const first=await planOnce()
    const plan=await planOnce()
    if (!equal(first,plan)) throw Error('两次冻结复算不符')
    const result={batch,digest:plan.digest,status:plan.status,executable:plan.executable,
      operations:plan.operations.length,skipped:plan.skipped.length,review:plan.review??null}
    if (!get('cloud-plan-check')) put('cloud-plan-check',result)
    else if (!equal(result,get('cloud-plan-check'))) throw Error('计划核对记录不符')
    return result
  }
  const plan=get('change-plan'),reviewPlan=get('review-plan')
  if (!reviewPlan || reviewPlan.batch!==batch || plan?.frozen?.review!==hash(reviewPlan))
    throw Error('缺逐项审核清单或与计划不符')
  if (plan?.digest!==digest || get('cloud-plan-check')?.digest!==digest || !plan.executable ||
      get('evidence')?.inputHash!==hash(get('input')) || !get('manifest')?.images)
    throw Error('计划被阻断或证据不完整')
  if (!get('change-start')) await planOnce()
  let error=null
  try {
    const result=await commitCloud({query,plan,input:frozenInput(get,batch),get,put})
    return result
  } catch(e) {
    error=Error('生产执行异常，保留现场，停止重发')
    throw e
  } finally {writeCollectionSummary({read,save},batch,{now:Date.now(),error})}
}
if (fileURLToPath(import.meta.url)===process.argv[1]) {
  try {
    const result=await locked(()=>run(process.argv.slice(2)))
    console.log(JSON.stringify(result))
    if (result.status==='blocked') process.exitCode=2
  } catch(e) {
    // 禁止将凭据、数据库回应、付费材料或原始 SQL 带入任务日志。
    const reason=e.code==='EEXIST'?'锁或证据文件已存在':
      !(e instanceof SyntaxError) && /^[\u4e00-\u9fffA-Za-z0-9 ，、。]{1,65}$/.test(e.message)?e.message:'未收到可核验的受信结果'
    console.error('停止执行，禁止盲重试。'+reason)
    process.exitCode=1
  }
}
