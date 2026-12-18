import { existsSync } from 'node:fs'
import { root, read, shanghai } from './store.mjs'
import { currentWindow, buildReview } from './review.mjs'
import { markets } from './market.mjs'

const labels={cn:'国内联名',unknown:'地区待核',overseas:'海外联名'}

// 浏览器只接收候选名、公开原文入口和已核对过归属的短摘录。审批材料、全文和账本不出本机。
export function project({items,counts,ready},view='all') {
  const rows=[]
  for (const x of items) {
    const {url,title,source,date,names,kind,other,reason,checked,held}=x
    const match=kind!=='未匹配'
    const entry=ready.find(r=>r.base.url===url)
    if ((view==='compare' && !match) || (view==='new' && match) || (view==='ready' && !entry)) continue
    const region=entry?.base.region || x.market
    const guide=entry?.guide || x.guide
    const notes=[reason,shanghai(checked)+' 核读']
    if (!entry && x.dateNote?.includes('推定')) notes.push('报道年份待核')
    if (x.reference) notes.push('对照'+(x.reference.id?' #'+x.reference.id:'')+'《'+x.reference.title+'》')
    if (x.marketNote) notes.push('地区信息有冲突')
    if (x.warnings.some(w=>w.includes('待核'))) notes.push('报道时态待核')
    if (held.length) notes.push('部分摘录待复核')
    if (x.restrictions.some(s=>!guide.some(g=>s.includes(g.text)))) notes.push('另有地区或供应限制，请核对原文')
    rows.push({url,title,source,date,region,guide,displayName:names.join(' × '),stamp:names.at(-1),
      caption:labels[region]+' · '+(match?'关联待比':entry?'已审待对库':'候选'),
      reviewNote:notes.join(' · '),compareURL:other})
  }
  return {pilot:{counts,view},items:rows.sort((a,b)=>markets.indexOf(a.region)-markets.indexOf(b.region))}
}

export function preview(view) {
  if (existsSync(new URL('run.lock',root))) throw Error('独立采集进行中')
  const {since,at}=read('review.json',{})
  const {rows}=currentWindow(since,shanghai(Date.now()))
  const review=buildReview(rows,read('decisions.json',{items:[]}))
  return {...project(review,view),collectedAt:at}
}
