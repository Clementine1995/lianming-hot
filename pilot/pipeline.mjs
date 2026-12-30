// 采集后的共同路径。输入、判断和验收均与调度器和存储地址无关。
import { assemble } from './discover.mjs'
import { prepareCovers } from './covers.mjs'
import { planAdmissions } from './admission.mjs'
import { makeInput,select } from './intake.mjs'
import { calendarReview,checkedSnapshot,verifyDelivery } from './delivery.mjs'
import { checkId,historyIndex,processBatch } from './batch.mjs'
import { reconcileRun } from './reconcile.mjs'
import { plan } from './analyze.mjs'
import { bodyScenes, bodyInput } from './recognition-protocol.mjs'
import { deriveVerification, judgeSameField } from './evidence.mjs'
import { collectIncoming, planActivities } from './match-activity.mjs'
import { freezeChangePlan, assertFrozenChangePlan } from './activity-plan.mjs'
import { marketOf } from './market.mjs'
import { shanghai, titleDiff } from './store.mjs'

export function qualify(pool,before,now,decisions) {
  const admission=planAdmissions(before,pool,now)
  if (decisions?.items?.some(d=>['跳过','撤回'].includes(d.action) && admission.items.some(x=>(x.sourceUrl??x.base.url)===d.url)))
    throw Error('已计划新增被暂停或撤回，请废弃旧计划并另开批次')
  const input=makeInput(pool,before,now)
  const prior=new Map(before.items.map(row=>[row.id,row]))
  const documents=new Map(pool.items.map(x=>[x.url,x]))
  for (const t of input.targets) {
    const normalize=s=>s?.replace(/\/$/,'')
    const same=x=>normalize(x.url)===normalize(t.url)
    if (t.stage==='new' && !admission.items.some(e=>same(e.base)))
      t.blocked=admission.skipped.find(same)?.reason || '未通过本批新增审核'
    if (t.stage==='gap') {
      const row=prior.get(t.id)
      const doc=documents.get(row?.url)??pool.items.find(same)
      // 主表短标题与详情页写法不同不算换稿，只有内容完全不重叠才待核。
      if (!t.blocked && doc?.title && !doc.unavailable && titleDiff(row?.title,doc.title)==='unrelated')
        t.blocked='与主表标题不符，待核是否同篇'
      const detail=before.details.find(x=>x.collab_id===t.id)
      if (detail && !detail.import_batch) t.blocked='人工维护，保留原值'
    }
  }
  const calendar=calendarReview(pool,before,now,{decisions})
  return {admission,input,calendar}
}

export async function prepareRun({raw,before,checks,recognition,now=Date.now(),native=false,covers={offline:true},
  ledger={},config,excerpts={},decisions}) {
  checkId(raw.batch,shanghai(now))
  checkedSnapshot(before,now)
  const assembled=assemble(raw,before,checks,now,{native,recognition})
  const {pool,results}=await prepareCovers(assembled.pool,before,now,covers)
  const {admission,input,calendar}=qualify(pool,before,now,decisions)
  const review=await processBatch(input,{batch:raw.batch,now,base:historyIndex(before),ledger,excerpts,decisions,model:{config}})
  return {pool,admission,input,calendar,review,covers:results,queue:assembled.queue}
}

export function makeEvidence({input,review,calendar,admission,pool},ledger,now) {
  const pending=[]
  for (const doc of select(input,shanghai(now),now).docs) {
    const {id:requestId,lines}=plan(doc)
    if (requestId && !ledger[requestId])
      pending.push({url:doc.url,id:doc.id,requestId,sentences:lines.map((s,i)=>[i+1,s])})
  }
  const {batch,inputHash,items,paused}=review
  // 复用 B3 结构化候选，交接本批日期和逐字原句，供回溯与冻结核对。
  const candidates=input.items.filter(x=>bodyScenes(x.recognition))
    .map(x=>({url:x.url,date:x.date,...x.recognition,sentences:bodyInput(x).sentences}))
  // lead 账号只提供辅助线索。它不进入 official，也不改变准入，但要随私有 evidence 保留，
  // 供同场复核时与独立媒体或版权方材料对照。
  const publisherSupports=(pool?.items??[]).filter(x=>x.publisherSupport).map(x=>({
    url:x.url,...x.publisherSupport,
  }))
  // 核验结论由准入器（admission.mjs evaluate）在冻结前统一给出。这里只把它投影成逐场、
  // 逐节点状态，不独立做第二次语义裁决——保证准入拒绝某日期时核验不会把同一日期标为已核实。
  const verification=candidates.map(c=>deriveVerification(c,admission))
  // A13 · 本批场次依据：结构化候选 + 品牌帖免费路径（无模型）的 proof 主题/波次，统一做两两判定。
  const fieldScenes=new Map()
  for (const c of candidates) {
    const sc=bodyScenes(c)
    if (!c.sections && sc?.length===1) fieldScenes.set(c.url, {...sc[0],date:c.date})
  }
  for (const r of pool?.proposed ?? []) {
    if (r.fragmentId || fieldScenes.has(r.url) || !r.official || !r.brand || !r.ip_name) continue
    fieldScenes.set(r.url, { participants: [{ name: r.brand }, { name: r.ip_name }],
      market: r.region, theme: r.theme ? { text: r.theme } : null, wave: r.wave ?? null })
  }
  const urls=[...fieldScenes.keys()]
  const fields=[]
  for (let i=0;i<urls.length;i++) for (let j=i+1;j<urls.length;j++) {
    const a=fieldScenes.get(urls[i]), b=fieldScenes.get(urls[j])
    if (a && b) fields.push({a:urls[i],b:urls[j],...judgeSameField(a,b)})
  }
  // A17 · 原文失败与替代取证：原失败保留在重试队列（rotation），这里只记录同批是否有
  // 同一合作的独立成功稿。相同品牌+IP 只是查找线索；结合波次、市场、主题核对是否同场，
  // 明确不同场不建立替代关联，证据不足保留待比，不把「另一网址成功」冒充「原稿恢复」。
  const waveRe=/第[一二三四五六七八九十百\d]+[弹波期]/
  const titleWave=t=>{const m=(typeof t==='string'?t:'').match(waveRe);return m?.[0]??null}
  const failedItems=(pool?.items ?? []).filter(x=>x.unavailable && typeof x.title==='string' && x.title)
  const admittedBases=(admission?.items ?? []).map(x=>x.base)
  const recoveries=failedItems.map(f=>{
    const fWave=titleWave(f.title)
    const fMarket=marketOf({title:f.title}).market
    const matching=admittedBases.filter(b=>b.url!==f.url && b.brand && b.ip_name &&
      [b.brand,b.ip_name].every(n=>typeof n==='string' && n.trim().length>=2 && f.title.includes(n)))
    const alt=matching.find(b=>{
      const scene=fieldScenes.get(b.url)
      const bWave=scene?.wave ?? titleWave(b.title)
      if ((fWave||bWave) && fWave!==bWave) return false // 波次不同
      const bMarket=scene?.market ?? b.region
      if (fMarket!=='unknown' && bMarket && bMarket!=='unknown' && bMarket!==fMarket) return false // 市场不同
      // 可靠同场依据：成功稿有明确主题（且失败稿标题含主题）或有明确波次（且一致）。
      // 成功稿仅有双方名、无主题/波次时，证据不足，不冒充「原稿恢复」。
      const themeText=scene?.theme?.text?.trim()
      const themeMatch=!!themeText && f.title.includes(themeText)
      const waveMatch=!!fWave && !!bWave && fWave===bWave
      if (themeText && !themeMatch) return false // 有主题但失败稿标题不含 → 证据不足
      return themeMatch || waveMatch
    })
    const basis = alt ? '同场依据（主题/波次一致），独立报道覆盖同一合作'
      : matching.length ? '双方相同但缺同场依据（主题/波次），待比'
      : '未找到同合作独立报道，待比'
    return { url: f.url, failure: f.failure ?? '未取得完整正文', alternative: alt ? alt.url : null, basis }
  })
  return {batch,inputHash,items,paused,pending,calendar,
    ...(publisherSupports.length?{publisherSupports}:{}),
    ...(candidates.length?{candidates}:{}),...(verification.length?{verification}:{}),
    ...(fields.length?{fields}:{}),...(recoveries.length?{recoveries}:{})}
}

// B6 · 匹配与变更计划：消费准入结果与历史快照，输出可审核的 matches + changes。
// 只做匹配与差异，不执行 SQL、不写库、不付费，支持冻结后独立重算。
export function makeMatch({ input, admission, before, checks }, now) {
  const incoming = collectIncoming({ input, admission, before, checks })
  const { matches, changes } = planActivities(incoming, before, { now, batch: input?.batch })
  return { batch: input?.batch ?? null, matches, changes }
}

// B7 冻结入口。日采只生成受保护计划，不在此执行写入。执行端会再次校验
// raw/evidence/matches/changes 摘要和管理快照，冻结材料变化时拒绝继续。
export const makeProtectedChangePlan = freezeChangePlan
export function recheckProtectedChangePlan(plan, args) {
  assertFrozenChangePlan(plan,args)
  return plan
}

// 这些函数只返回新对象。实际保存由本地适配器在持锁并复查当前版本后完成。
export function applyLocalBase(before,admission,now=Date.now()) {
  const readAt=new Date(now).toISOString()
  const last=before.items.at(-1)?.id??0
  const rows=admission.items.map(({base},i)=>({...base,id:last+i+1,created_at:readAt,
    region_scope:null,cities:null,channels:null,last_verified_at:null}))
  const receipts=rows.map(({id,url})=>({id,url}))
  const after={...before,readAt,items:before.items.concat(rows)}
  reconcileRun({before,admission,after,receipts,now})
  return {after,receipts}
}

export function applyLocalDetails(snapshot,delivery,now=Date.now()) {
  verifyDelivery(delivery,snapshot,'preflight',now)
  const readAt=new Date(now).toISOString()
  const details=new Map(snapshot.details.map(d=>[d.collab_id,d]))
  for (const e of delivery.items) details.set(e.id,{...e.next,revision:(e.old?.revision??0)+1,
    import_batch:e.tag,updated_at:readAt})
  const after={...snapshot,readAt,details:[...details.values()].sort((a,b)=>a.collab_id-b.collab_id)}
  verifyDelivery(delivery,after,'apply',now)
  return after
}
