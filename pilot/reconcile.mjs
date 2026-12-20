// 只读验收：核对管理端完整快照（含撤回项），另按公开页面实际可见范围计数。
import { isDeepStrictEqual as equal } from 'node:util'
import { collisions, projectFingerprint } from './admission.mjs'
import { checkedSnapshot, liveView, verifyDelivery } from './delivery.mjs'
import { identity, insert } from './insert.mjs'
import { publicLink } from './review.mjs'
import { hash, shanghai } from './store.mjs'
import { batchSQL } from '../src/migrate-details.js'

const emptyColumns={region_scope:null,cities:null,channels:null,last_verified_at:null}
const digest=s=>typeof s==='string' && /^[a-f0-9]{64}$/.test(s)

function checkMain(before,admission,receipts,after,now) {
  if (!admission?.batch?.startsWith(shanghai(now)+'-') || admission.baseline!==hash(before.items) ||
      !digest(admission.poolHash) || !Array.isArray(admission.items) || !Array.isArray(admission.skipped) ||
      !Array.isArray(receipts) || receipts.length>admission.items.length)
    throw Error('批次、主表基线或回执清单不符')
  const original=before.items
  if ((before.local===true)!==(after.local===true) || Date.parse(after.readAt)<Date.parse(before.readAt) ||
      original.some((row,i)=>!Object.hasOwn(row,'tier') || !equal(row,after.items[i])) ||
      after.items.length!==original.length+receipts.length)
    throw Error('快照时间、回执数量不符或历史主表已变')

  // 重新计算保护条件，防止把其他批次的 SQL 或临时编造的字段当作已批准的计划。
  const history=original.slice(), keys=history.map(identity)
  for (const [i,{base,sql}] of admission.items.entries()) {
    if (base.id!=null || !['archive','featured'].includes(base.tier) ||
        base.fingerprint!==projectFingerprint(base) || sql!==insert(base,keys,true) ||
        collisions(base,history).some(h=>!h.id || h.why.some(w=>!w.startsWith('同双方'))))
      throw Error('基础计划语句、指纹或重复检查不符，第 '+(i+1)+' 条')
    history.push(base)
    keys.push(identity(base))
    if (i>=receipts.length) continue
    const actual=after.items[original.length+i]
    const {id,created_at}=actual
    // 仅 id 和 created_at 由数据库生成。其余 25 列全部逐项比对。
    if (!Object.hasOwn(actual,'created_at') || receipts[i]?.id!==id || receipts[i].url!==base.url ||
        !equal(actual,{...base,...emptyColumns,id,created_at}))
      throw Error('回执顺序、ID 或新增主表字段不符 #'+id)
  }
}

function checkDetails(prior,current,admission,delivery,before,after,now) {
  const changed=new Set()
  if (delivery!=null) {
    const {digest:sum,...plan}=delivery
    if (sum!==hash(plan) || plan.batch!==admission.batch || !Array.isArray(plan.items) ||
        !Array.isArray(plan.skipped) || !(Date.parse(plan.readAt)>=Date.parse(before.readAt)) ||
        !(Date.parse(plan.readAt)<=Date.parse(after.readAt)))
      throw Error('扩展计划摘要、批次或时间不符')
    for (const item of plan.items) {
      const {id,old,next}=item
      if (changed.has(id) || !equal(old,prior.get(id)??null) || next.collab_id!==id ||
          next.state!=='published' || !digest(item.approval) ||
          Object.entries(batchSQL([item])).some(([k,v])=>item[k]!==v))
        throw Error('扩展计划重复、旧值或审批不符 #'+id)
      if (old && (old.state!=='published' || !old.import_batch || old.guide.some(g=>g?.linked) ||
          ['guide','events','images'].some(k=>old[k].length && !equal(old[k],next[k])) ||
          old.events.length && old.checked_at!==next.checked_at ||
          old.images.length && old.image_source!==next.image_source))
        throw Error('越权覆盖人工、撤回或已有扩展 #'+id)
      changed.add(id)
    }
    // 复用 A6 的修订号、批次标记、内容和页面验收，不以 SQL 返回数代替回读。
    if (changed.size) verifyDelivery(delivery,after,'apply',now)
  }
  for (const id of new Set([...prior.keys(),...current.keys()])) {
    if (!changed.has(id) && !equal(prior.get(id),current.get(id))) throw Error('计划外扩展变动 #'+id)
  }
  return changed
}

// 允许只返回实际成功的连续前缀。未执行项明确标注，不生成任何重试语句。
export function reconcileRun({before,admission,receipts,after,delivery,targets=[],now=Date.now()}) {
  const prior=checkedSnapshot(before,now), current=checkedSnapshot(after,now)
  checkMain(before,admission,receipts,after,now)
  const changed=checkDetails(prior.details,current.details,admission,delivery,before,after,now)
  const visible=liveView({...after,details:after.details.filter(d=>d.state==='published')},now)
  const byUrl=new Map(after.items.map(r=>[r.url,r]))
  const rows=[]
  const recorded=new Set()
  function record(url,stage,status,reason) {
    const row=byUrl.get(url)
    const id=row?.id??null
    const view=visible.get(id)
    const approved=changed.has(id)
    const featured=!!view?.featured
    const delivered=stage==='new' && status==='已交付'
    if (delivered && row.image_url && !view?.images.includes(row.image_url))
      throw Error('封面未按计划展示 #'+id)
    // 早官宣晚开售的旧报道可能须等独立日历批准后才具备展示资格。允许继续核验节点。
    const mismatch=delivered && featured!==(row.tier==='featured')
    if (approved && (!view || view.omit || current.details.get(id).images.some(u=>!view.images.includes(u))))
      throw Error('扩展未按计划展示 #'+id)
    if (url) recorded.add(url)
    rows.push({id,url:publicLink(url)?url:null,stage,status,featured,latestPosition:view?.latestPosition??null,
      detailStatus:approved?'已交付':'未批准',guide:view?.guide.length??0,
      events:view?.events.length??0,images:view?.images.length??0,...(reason?{reason}:{}),
      ...(mismatch?{visibilityReason:'推荐与展示不符，请核对活动时效和已发布节点'}:{})})
  }
  for (const [i,{base}] of admission.items.entries()) {
    const done=i<receipts.length
    record(base.url,'new',done?'已交付':'未交付',done?null:'未收到对应的新增回执')
  }
  for (const id of changed) {
    const {url}=current.rows.get(id)
    if (!recorded.has(url)) record(url,'gap','已交付')
  }
  for (const {id,reason} of delivery?.skipped||[]) {
    const url=current.rows.get(id)?.url
    if (!recorded.has(url)) record(url,'gap','未批准',reason)
    else rows.find(r=>r.id===id).detailReason=reason
  }
  for (const {url,reason} of [...admission.skipped,...targets]) {
    if (!recorded.has(url)) record(url,byUrl.has(url)?'gap':'new','未批准',reason)
  }
  const planned={inserted:admission.items.length,featured:admission.items.filter(x=>x.base.tier==='featured').length,
    details:delivery?.items.length??0}
  const actual={inserted:receipts.length,featured:receipts.filter(r=>visible.get(r.id)?.featured).length,
    details:changed.size}
  const latest=receipts.filter(r=>visible.get(r.id)?.latestPosition).length
  return {batch:admission.batch,complete:planned.inserted===actual.inserted && planned.details===actual.details,
    displayMatches:latest===receipts.length && !rows.some(r=>r.visibilityReason),latest,planned,actual,rows}
}
