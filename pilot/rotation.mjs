// 轮转文件只决定下一次读哪些链接。不能从中恢复正文、认证身份或上次审批。
import {readdirSync} from 'node:fs'
import {day,hash,revision,root} from './store.mjs'

const days=(today,date)=>(Date.parse(today)-Date.parse(date))/86400000
export const deferredReason='超出本批，待续读'
export const chunkSize=100
export function listDaily() {
  try {
    return readdirSync(new URL('daily/',root),{withFileTypes:true}).filter(d=>d.isDirectory()).map(d=>d.name)
  } catch(e) {
    if (e.code==='ENOENT') return []
    throw e
  }
}

// 旧版游标只保留当天读过的网址。仅从同日、同环境、原生且基线匹配的旧批次迁移。
export function priorRotation(storage,name,today) {
  const last=storage.read(name)
  if (!last || !day(last.day) || last.day>today || !Array.isArray(last.urls)) return {}
  if (last.version===2) return last
  if (!storage.listDaily || days(today,last.day)>90) return {day:last.day,urls:last.urls}
  const local=name==='rotation-local.json',trial=name==='rotation-managed-trial.json'
  const urls=new Set(last.urls),waiting=new Map(),seen=new Map()
  for (const b of storage.listDaily().sort()) {
    if (!/^\d{4}-\d\d-\d\d-[a-zA-Z0-9_-]{1,40}$/.test(b) || b.slice(0,10)!==last.day ||
        !local && !(trial?/^\d{4}-\d\d-\d\d-trial\d{6}$/i:/^\d{4}-\d\d-\d\d-daily\d{6}$/i).test(b)) continue
    const get=k=>storage.read('daily/'+b+'/'+k+'.json')
    const scan=get('scan')
    if (scan?.native!==true || scan.batch!==b || scan.local!==local) continue
    const raw=get('raw'),before=get('before')
    if (raw?.batch!==b || !raw.items?.length || !before || scan.source!==hash({before,raw}) ||
        !raw.items.every(d=>urls.has(d.url))) continue
    const pending=get('discovery')?.pending??[]
    for (const row of pending) if (row.reason===deferredReason && !urls.has(row.url) && row.sourceId!=='gap')
      waiting.set(row.url,{url:row.url,sourceId:row.sourceId,since:last.day})
    const held=new Set((get('queue')??[]).filter(x=>x.stage==='new' && x.reason).map(x=>x.url))
    for (const d of raw.items) {
      if (d.unavailable) {
        seen.delete(d.url)
        waiting.set(d.url,{url:d.url,sourceId:d.sourceId,since:last.day,retry:true})
      } else if (held.has(d.url) && d.body && !d.conflict && !d.dateConflict) {
        seen.set(d.url,{url:d.url,day:last.day,legacy:summary(d),revision:revision(d)})
      }
    }
  }
  return {day:last.day,urls:last.urls,waiting:[...waiting.values()],seen:[...seen.values()],migrated:true}
}

const summary=row=>hash(row.mediaDigest?[row.accountId,row.mediaDigest]:[row.title,row.date])
const signature=row=>hash([summary(row),row.date,row.brand,row.ip_name,row.region,row.image_url,row.snippet,
  row.mediaTime,row.conflict])

// 列表版本能提前发现标题、摘要、日期或配图变化。纯正文编辑由到期复读检测。
export function rotationQueue({prior,today,key,known,valid,sources}) {
  const seen=new Map(),waiting=new Map(),stale=new Map()
  for (const p of prior.seen??[]) {
    if (p && day(p.day) && p.day<=today && days(today,p.day)<=30 && valid(p.url) && !known(p.url)) {
      seen.set(key(p.url),p)
      // 已核读但尚未入库（HOLD/待核/未写入）的旧线索，距上次核读三日后再低频续查；
      // 掉出列表时仍能按网址重新取证，避免待办永久丢失。已入库项由 known 过滤。
      if (days(today,p.lastCheck??p.day)>=3 && p.sourceId) stale.set(key(p.url),p)
    }
  }
  for (const p of prior.waiting??[]) {
    if (!p || !day(p.since) || p.since>today || !valid(p.url) || known(p.url)) continue
    const source=sources.find(s=>s.id===p.sourceId)
    if (!source || days(today,p.since)>(source.freshnessDays??90)) continue
    // 保留可信发文日仅作排序；无发文日的掉榜项由 priorityOf 单列 P_MISSING。
    waiting.set(key(p.url),{url:p.url,since:p.since,sourceId:p.sourceId,retry:p.retry===true,date:p.date,
      ...(p.stale?{stale:true}:{})})
  }
  const stats={carried:waiting.size,resumed:0,retried:0,changed:0,unchanged:0,rechecked:0,bodyChanged:0,
    awaitingList:0,retry:0,migrated:!!prior.migrated}
  function classify(row) {
    const id=key(row.url),prev=seen.get(id)
    if (row.existing) return 'new'
    if (prev && !row.fromQueue) {
      const same=prev.legacy?prev.legacy===summary(row):prev.digest===signature(row)
      if (!same) { stats.changed++;return 'changed' }
      if (!waiting.has(id) && days(today,prev.day)<3) { stats.unchanged++;return 'skip' }
    }
    return waiting.has(id)?'waiting':'new'
  }
  function enqueue(row) {
    if (row.existing) return
    const id=key(row.url),prev=waiting.get(id)
    // 保留列表可信发文日（仅作排序）；掉榜续读项由 priorityOf 单列，不冒充近期发文。
    waiting.set(id,{url:row.url,sourceId:row.sourceId,since:prev?.since??today,retry:prev?.retry===true,
      date:prev?.date??row.date,...(prev?.stale||row.fromStale?{stale:true}:{})})
  }
  function record(row,doc,ready) {
    if (row.existing) return
    const id=key(row.url),prev=seen.get(id)
    // 已撤回或明确不收：从轮转和等待中清理，不再占用后续额度。
    if (doc.withdrawn || doc.omit) {
      waiting.delete(id)
      seen.delete(id)
      return
    }
    if (doc.unavailable || doc.conflict || doc.dateConflict || doc.notice?.ocr==='未识别') {
      waiting.get(id).retry=true
      stats.retry++
      seen.delete(id)
      return
    }
    // 审核可继续不代表已经入库。未收到主表回读前保留网址，下次必须重新取证。
    if (ready) waiting.get(id).retry=true
    else waiting.delete(id)
    const fingerprint=doc.notice?hash([revision(doc),doc.notice.sha256,doc.notice.first]):revision(doc)
    if (prev) {
      stats.rechecked++
      if (prev.revision!==fingerprint) stats.bodyChanged++
    }
    // 详情单独恢复的链接没有本日列表版本，不伪造列表摘要。
    // 仍缺证或待核的掉榜线索保留在 seen 并记录本次核读日，三日后再次低频续查，不永久丢失；
    // 已可继续推进的 done 项仍留在 waiting/retry，待主表回读后由 known 清理。
    if (row.fromQueue) {
      // 掉榜到期复查仍缺证时保留续查记录（低频，三日后再次）；普通等待项按原逻辑回到下一次列表检查。
      if (!ready && row.fromStale)
        seen.set(id,{url:row.url,day:prev?.day??today,lastCheck:today,digest:signature(row),
          revision:fingerprint,sourceId:row.sourceId})
      else seen.delete(id)
    } else seen.set(id,{url:row.url,day:today,digest:signature(row),revision:fingerprint,sourceId:row.sourceId})
  }
  const state=()=>({waiting:[...waiting.values()],seen:[...seen.values()]})
  return {waiting,stale,stats,classify,enqueue,record,state}
}
