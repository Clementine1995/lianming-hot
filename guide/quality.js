import { reviews, reportGroups, productNotes } from './quality-data.js'
import { shoppingNotes } from './shopping-data.js'
import { validPhoto } from './info.js'

const same = (item, bind) => Object.entries(bind).every(([key,value]) =>
  (key==='id' ? item.cloudId ?? item.id : item[key]) === value)
const paused = x => x.pending || x.withdrawn || x.valid===false || x.officialConfirmed===false ||
  x.verify?.pass===false || ['withdrawn','withheld','rejected','invalid','pending'].includes(x.state)

const index = rows => new Map(rows.map(r=>[r.bind.id,r]))
const covers = index(reviews)
const notes = index(productNotes)
const shopping = index(shoppingNotes)
function current(x,r,byId) {
  if (!r || paused(x) || !same(x,r.bind) || !byId) return false
  const d=byId.get(r.bind.id)
  return r.detail===null ? !d : d?.state==='published' && d.revision===r.detail.revision && d.updated_at===r.detail.updated_at
}

// 每张补图都对应一个核过的公开版本。仅替换空图或已核实失效的那个地址。
export function applyReviewedImages(items, {byId,detailsAvailable} = {}) {
  if (!detailsAvailable) return items
  return items.map(x=>{
    const r=covers.get(x.cloudId ?? x.id)
    if (!current(x,r,byId) || (r.replaces ? x.image_url!==r.replaces : validPhoto(x.image_url)) ||
        x.images?.some(u=>validPhoto(u) && u!==r.replaces)) return x
    return {...x,image_url:r.image,images:[r.image],image_source:r.source || x.url,reviewedCover:r.bind.id}
  })
}

export function reviewedLocalCover(x) {
  const r=covers.get(x.reviewedCover)
  return r && !paused(x) && same(x,r.bind) && x.image_url===r.image && x.image_source===(r.source || x.url)
    ? 'covers/quality-'+r.bind.id+'.jpg' : ''
}

// 仅补展示信息，保留原始标题、地区、分享和收藏身份。
export function applyProductNotes(items,{byId,detailsAvailable}) {
  if (!detailsAvailable) return items
  return items.map(x=>{
    const note=notes.get(x.cloudId)
    const item=current(x,note,byId) ? {...x,...note.display} : x
    const extra=shopping.get(x.cloudId)
    // 编辑整理的小笺仅对应复核过的版本。已撤回、发生变更或已有专项攻略时不追加。
    if (!current(x,extra,byId) || x.purchase || x.omit || x.guideProblem || x.changedAt ||
        x.dateConflict || x.dateWithdrawn || x.error) return item
    const guide=byId.get(x.cloudId)?.guide
    if (guide!=null && (!Array.isArray(guide) || guide.some(f=>f?.linked))) return item
    return {...item,shopping:extra,...(extra.caption ? {caption:extra.caption} : {}),
      ...(extra.reportedOn ? {reportedOn:extra.reportedOn} : {})}
  })
}

const norm = value => String(value||'').normalize('NFKC').toLowerCase().replace(/[\s《》「」“”‘’！!，,。·]/gu,'')
function reportKey(x) {
  const pair=[norm(x.brand),norm(x.ip_name)].sort()
  if (!pair[0] || !norm(x.title) || !x.region || paused(x)) return
  return JSON.stringify([pair,norm(x.title),norm(x.product),x.region,x.start_date||'',x.end_date||'',x.collab_type])
}

// 只归并当前可见列表，原记录、分享、收藏均保留。主稿不可见时，其他报道自动恢复。
export function collapseReports(items,{calendar=false,matches}={}) {
  const hidden=new Set()
  const matched=matches && new Set(items.filter(matches))
  const byId=new Map(items.map(x=>[x.cloudId ?? x.id,x]))
  const canHide=x=>!calendar || !x.status?.events?.length
  for (const group of reportGroups) {
    let primary
    for (const bind of group) {
      const x=byId.get(bind.id)
      if (!x || paused(x) || !same(x,bind)) continue
      if (!primary) primary=x
      else if (canHide(x)) {
        hidden.add(x)
        // 副稿保留搜索入口，同场别名也能命中有图的主稿。
        if (matched?.has(x)) matched.add(primary)
      }
    }
  }
  // 同双方不足以判重。只比较同款、同市场、同活动期的报道，且相距不超过三周。
  const kept=[], dates=new Map()
  for (const x of items) {
    if (hidden.has(x) || matched && !matched.has(x)) continue
    const key=reportKey(x)
    const date=Date.parse(x.pub_date || x.date)
    if (key && Number.isFinite(date)) {
      const prior=dates.get(key) || []
      if (canHide(x) && prior.some(d=>Math.abs(date-d)<=21*86400000)) continue
      prior.push(date)
      dates.set(key,prior)
    }
    kept.push(x)
  }
  return kept
}
