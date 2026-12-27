// B9 可信执行边界。命令行只从 WorkBuddy 获取受信客户端，绝不读取文章提供的 SQL 或权限。
import {isDeepStrictEqual as equal} from 'node:util'
import {assertFrozenChangePlan, validatePlan} from './activity-plan.mjs'
import {projectOperation, receiptFile, sameTables} from './activity-check.mjs'
import {reconcileEvidence} from './reconcile.mjs'
import {accessSQL,applySQL,decodeSnapshot,inspectSQL,installSQL,snapshotSQL} from './cloud-sql.mjs'

export const appId='wbapp_xJcfplAzA3ksc3kOcjhCiz'
export const rights=Object.freeze({baseInsert:true,baseUpdate:true,relations:true,products:false,extensions:false,a6:false})
export function workbuddy() {
  const server=JSON.parse(process.env.CODEBUDDY_MCP_CONFIG||'{}').mcpServers?.['genie-baas']
  if (!server?.url) throw Error('缺 WorkBuddy 受信连接')
  const url=new URL(server.url)
  if (url.protocol!=='https:' && !(url.protocol==='http:' && ['localhost','127.0.0.1','[::1]'].includes(url.hostname)))
    throw Error('受信工具地址异常')
  let seq=0
  // 每次调用仅发送一次。连接中断、响应不完整或数据库错误一律交独立查询，不自动重试。
  return async (mode,sql,parameters)=>{
    const args={applicationId:appId,mode,...(mode==='migrate'?{sqlBase64:Buffer.from(sql).toString('base64')}:{sql})}
    if (parameters) args.parameters=parameters
    const id=++seq
    const response=await fetch(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(90000),
      headers:{...server.headers,'Content-Type':'application/json',Accept:'application/json, text/event-stream'},
      body:JSON.stringify({jsonrpc:'2.0',id,method:'tools/call',params:{
        name:'workbuddy_cloudservice_db_exec_sql',arguments:args}})})
    if (!response.ok) throw Error('WorkBuddy 服务未确认')
    const raw=await response.text()
    const lines=raw.split(/\r?\n/).filter(line=>line.startsWith('data:'))
    const message=lines.length?lines.map(line=>JSON.parse(line.slice(5))).find(m=>m.id===id):JSON.parse(raw)
    if (message?.id!==id || message.error || !message.result || message.result.isError)
      throw Error('WorkBuddy 未返回确认结果')
    if (mode==='migrate') return // DDL 不采信文字提示，必须重新查询函数正文和权限
    const rows=JSON.parse(message.result.content[0].text)
    if (!Array.isArray(rows)) throw Error('数据库返回格式异常')
    return rows
  }
}

export async function checkAccess(query) {
  const rows=await query('read',accessSQL)
  if (rows.length!==1 || rows[0].ok!==true) throw Error('管理角色、索引或访问策略不符')
}
export async function writer(query,install=false) {
  const rows=await query('read',inspectSQL)
  if (install && !rows.length) {
    await query('migrate',installSQL)
    return writer(query)
  }
  if (rows.length!==1 || rows[0].ok!==true) throw Error('生产函数未安装、版本不同或权限不符')
  return rows[0].id
}
export async function cloudSnapshot(query,clock=Date.now) {
  const rows=await query('read',snapshotSQL)
  return decodeSnapshot(rows,clock())
}

export function frozenInput(get,batch) {
  return {batch,...Object.fromEntries(['before','raw','scan','checks','recognition','covers','decisions',
    'evidence','matches','changes'].map(k=>[k,get(k)])),pin:get('recognition-pin'),queue:get('recognition-queue'),
    review:get('review-plan')}
}
export function payloadFor(plan,input,baseline,now) {
  validatePlan(plan,now)
  assertFrozenChangePlan(plan,{...input,now,permissions:rights,approvals:[]})
  if (!/^[a-f0-9]{64}$/.test(baseline)) throw Error('缺云端基线')
  const ops=plan.operations.map(op=>{
    const {main,relations}=projectOperation(plan,op,op.target.collab_id??null,op.expected.main?.created_at??null)
    if (op.after.products.length || op.kind==='append' && input.before.relations.collection_operations
      .some(row=>row.collab_id===op.target.collab_id && row.changes?.kind==='rollback'))
      throw Error('需单独审核商品或已隔离记录')
    return {operation_id:op.operation_id,kind:op.kind,expected:op.expected,main,relations}
  })
  return {batch:plan.batch,planDigest:plan.digest,expiresAt:plan.expiresAt,baseline,ops}
}
function returned(plan,rows) {
  const r=rows?.[0]?.result
  if (rows?.length!==1 || r?.batch!==plan.batch || r.planDigest!==plan.digest ||
      !Number.isFinite(Date.parse(r.writtenAt)) || !Array.isArray(r.receipts) ||
      r.receipts.length!==plan.operations.length || r.receipts.some((x,i)=>
        x?.operation_id!==plan.operations[i].operation_id || x.status!=='written' ||
        !Number.isSafeInteger(x.collab_id) || !x.url || !x.created_at))
    throw Error('未收到完整同批 RETURNING')
  return r
}

// 仅在取得真实 RETURNING 后落写入回执。回读、对账通过才签发最终成功记录。
export async function commitCloud({query,plan,input,get,put,clock=Date.now}) {
  const {before,batch}=input
  validatePlan(plan,clock())
  assertFrozenChangePlan(plan,{...input,now:clock(),permissions:rights,approvals:[]})
  await checkAccess(query)
  await writer(query)
  const {value:current,baseline}=await cloudSnapshot(query,clock)
  const prior=get('change-start')
  if (prior || ['change-after','change-check','cloud-receipts','change-receipts','cloud-returning'].some(k=>get(k)!=null)) {
    const receipts=get('change-receipts'),check=get('change-check'),cloud=get('cloud-receipts')
    if (prior?.planDigest===plan.digest && prior.batch===batch && check?.complete &&
        cloud?.batch===batch && cloud.status==='success' && cloud.confirmed===plan.operations.length &&
        cloud.readback?.confirmed===cloud.confirmed && cloud.receiptDigest===receipts?.digest &&
        cloud.planDigest===plan.digest && sameTables(get('change-after'),current) &&
        equal(check,reconcileEvidence({before,plan,receipts,after:get('change-after'),now:Date.parse(check.checkedAt)}))) {
      if (plan.operations.length && !equal(returned(plan,[{result:get('cloud-returning')}]).receipts,receipts.receipts))
        throw Error('回执不一致')
      return {batch,status:'unchanged',writes:0,priorConfirmed:check.confirmed}
    }
    throw Error('已有执行痕迹或回读漂移，禁止重发')
  }
  if (!sameTables(before,current) || current.relations.collection_operations.some(row=>row.batch===batch))
    throw Error('写前已变动或同批已执行')
  const payload=payloadFor(plan,input,baseline,clock())
  put('change-start',{batch,planDigest:plan.digest,baseline,at:new Date(clock()).toISOString()})
  let tx
  if (payload.ops.length) {
    const rows=await query('write',applySQL,[JSON.stringify(payload)])
    tx=returned(plan,rows)
    put('cloud-returning',tx)
  }
  const receipts=receiptFile(plan,tx?.receipts??[])
  put('change-receipts',receipts)
  const {value:after}=await cloudSnapshot(query,clock)
  put('change-after',after)
  const check=reconcileEvidence({before,after,plan,receipts,now:clock()})
  put('change-check',check)
  if (!check.complete || check.confirmed!==payload.ops.length || check.actual!==check.confirmed)
    throw Error('独立回读不一致，暂停写入')
  const cloud={batch,status:'success',planDigest:plan.digest,receiptDigest:receipts.digest,
    confirmed:receipts.receipts.length,readback:{confirmed:check.confirmed,afterDigest:after.digest},
    transaction:tx?{writtenAt:tx.writtenAt}:null}
  put('cloud-receipts',cloud)
  return {batch,status:check.status,writes:check.actual,counts:check.countActual,confirmed:cloud.confirmed,
    readback:cloud.readback.confirmed}
}
