// 本机只读重算，同批主记录回读后独立交 A6 审核。这里没有联网、执行 SQL 或付费入口。
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual as equal, parseArgs } from 'node:util'
import { publicData } from '../guide/cloud.js'
import { applyCalendarEvidence } from '../guide/calendar-evidence.js'
import { info, placeholderIp, validGuideFact } from '../guide/info.js'
import { feedItems } from '../guide/feed.js'
import { needsRecheck, statusFor } from '../guide/status.js'
import { batchSQL } from '../src/migrate-details.js'
import { isRumor } from '../src/collect.js'
import { inactive } from './admission.mjs'
import { approvedEvents, calendarIdentity, calendarReview, checkedSnapshot, clean, compact,
  firstParty, iso, pending, unchangedCalendar } from './calendar.mjs'
export { calendarReview, calendarCandidates, checkedSnapshot } from './calendar.mjs'
import { plan } from './analyze.mjs'
import { approved } from './review.mjs'
import { makeInput, select } from './intake.mjs'
import { historyIndex, processBatch } from './batch.mjs'
import { hash, locked, read, save, shanghai } from './store.mjs'

// 场馆公告可以只证明活动日期。要求原报道与官方说明中都出现同一场馆、城市、IP 和具体活动标识。
// 此分支不认定任何商品、票价、渠道或获赠条件。
function venueOnly(item,d) {
  const {city,venue,occasion,quote}=d.official
  if (d.guide.length || !d.events.length || item.market!==d.region || item.marketNote ||
      ![city,venue,occasion].every(s=>clean(s,40) && compact(s).length>=2) ||
      ![venue,city].every(s=>compact(d.brand).includes(compact(s))) ||
      ![venue,city,occasion,d.ip_name].every(s=>[quote,item.evidence.join(' ')].every(t=>compact(t).includes(compact(s)))) ||
      !/活动|展览|快闪|巡演|巡展/.test(quote) || !/开启|开始|举办|举行|开幕|开展/.test(quote) ||
      !/周年|「.+」|“.+”/.test(occasion) || item.dateNote?.includes('推定') && d.reportDate!==item.date)
    return '场馆活动需要核实同城、同场、同 IP 的一手日期，不能据此批准攻略'
  return {guide:[]}
}

function candidate(row,item,d,now,context) {
  if (!item || d.version!==item.version || d.action!=='批准补缺' || row?.url!==item.url ||
      row.pub_date!==item.date || row.title!==item.title || row.region!==d.region ||
      !['cn','overseas'].includes(row.region) || row.end_date && row.end_date<shanghai(now) ||
      ![d.brand,d.ip_name].every(n=>clean(n,100) && item.names.includes(n)) || d.brand===d.ip_name ||
      item.names.length!==2 || compact(row.brand||'')!==compact(d.brand) || compact(row.ip_name||'')!==compact(d.ip_name))
    return '主记录、正文版本、双方、地区、时效或独立批准不符'
  if (!iso(d.checkedAt) || !(Date.parse(d.checkedAt)>=Date.parse(item.checked)) ||
      Date.parse(d.checkedAt)>now || shanghai(d.checkedAt)!==shanghai(now) || shanghai(item.checked)!==shanghai(now) ||
      !Array.isArray(d.guide) || !Array.isArray(d.events) || !firstParty(d.official,item.url) ||
      d.official.date>shanghai(now) || !Array.isArray(d.official.quotes??[])) return '须当日核读原文和公开一手公告'
  const proof=[d.official.quote,...(d.official.quotes||[])]
  const article=context?.pool.items.find(x=>x.url===item.url)
  if (d.official.region!=null && d.official.region!==d.region ||
      !proof.every(s=>clean(s) && !pending.test(s) && !inactive(s) && !isRumor(s) &&
        (d.official.url!==row.url || article?.body?.includes(s)))) return '附加公告引文或适用地区待核'
  const entry=d.official.venue ? venueOnly(item,d) : approved(item,d,now)
  if (typeof entry==='string') return entry
  for (const g of entry.guide) {
    if (!validGuideFact(row,g) || !clean(g.text)) return '攻略非主文或含非公开信息'
    // 渠道和权益必须能逐字比回公告。不能用仅确认合作或商品的公告代替具体发售条件。
    if (g.fields.some(k=>['渠道','门店','限定','获取方式','赠品','活动时间'].includes(k)) &&
        !proof.some(q=>compact(q).includes(compact(g.text)))) return '渠道、活动时间或适用条件缺公告原句'
    if (!g.fields.includes('价格')) continue
    const amounts=s=>compact(s).match(/(?:[¥$£]\d[\d,.]*|\d[\d,.]*(?:[日港美欧]?元|円|rmb|usd|jpy|cny))起?/g)||[]
    const prices=amounts(g.text)
    if (!prices.length || !prices.every(a=>proof.some(q=>amounts(q).includes(a) &&
      compact(q).includes(compact(d.official.product)) &&
      /售价|定价|单价|价格|価格|元起/.test(q) && /套餐/.test(q)===/套餐/.test(g.text) &&
      !/赠|加购|加价|运费|定金|订金|满减|价值/.test(q)))) return '价格或适用档位缺公告佐证'
  }
  const events=approvedEvents(d,proof,row,null,now)
  return typeof events==='string' ? events : {guide:entry.guide,events}
}

// 与正式页面相同的云端读取和日历合并路径，不读本地预览日期或攻略。
export function liveView(snapshot,now=Date.now()) {
  const data=publicData(snapshot)
  const items=applyCalendarEvidence(data.items,{detailsAvailable:data.detailsAvailable})
  const today=shanghai(now)
  const records=items.map((x,id)=>{
    if (placeholderIp(x.ip_name)) x={...x,ip_name:''}
    const pending=x.pending===true || needsRecheck(x)
    return {...x,id,...info({...x,pending}),pending,status:statusFor(x,today)}
  })
  const latest=new Map(feedItems(records,{tab:'最新',today}).map((x,i)=>[x.cloudId,i+1]))
  const featured=new Set(feedItems(records,{tab:'推荐',today,hasPhoto:x=>!!x.images?.length}).map(x=>x.cloudId))
  return new Map(records.filter(x=>x.cloudId).map(x=>[x.cloudId,{
    guide:x.facts,events:x.status.events,images:x.images,featured:featured.has(x.cloudId),
    latestPosition:latest.get(x.cloudId)??null,omit:x.omit
  }]))
}

export function planDelivery(snapshot,report,delivery,now=Date.now(),context) {
  const {rows,details}=checkedSnapshot(snapshot,now)
  const calendar=context && calendarReview(context.pool,context.before,now,{decisions:context.decisions})
  const summary=report??calendar
  if (!summary || report!=null && report.live!==false || !summary.batch?.startsWith(shanghai(now)+'-') ||
      calendar && (summary.batch!==calendar.batch || Date.parse(context.before.readAt)>Date.parse(snapshot.readAt)) ||
      delivery?.batch!==summary.batch || delivery.inputHash!==summary.inputHash || !Array.isArray(delivery.items) ||
      !delivery.items.length || new Set(delivery.items.map(d=>d.id)).size!==delivery.items.length ||
      new Set(delivery.items.map(d=>d.url)).size!==delivery.items.length) throw Error('批次、输入摘要或审批清单异常')
  const items=[],skipped=[],before=liveView(snapshot,now)
  for (const d of delivery.items) {
    const {id,url}=d
    const skip=reason=>skipped.push({id,reason})
    if (context?.decisions?.items.some(x=>x.url===url && ['跳过','撤回'].includes(x.action)) ||
        report?.paused?.some(x=>x.url===url && ['已跳过','已撤回'].includes(x.status))) {
      skip('本批已跳过或撤回')
      continue
    }
    const independent=d.kind==='calendar'
    const target=independent ? calendar?.items.find(x=>x.url===url) :
      report?.coverage.results.find(x=>x.url===url && !x.reason)
    if (!target || (target.stage==='gap' ? target.id!==id : target.stage!=='new' ||
        !delivery.receipts?.some(r=>r.id===id && r.url===url))) {
      skip('本批未接收、原 ID 不符或缺实际新增回执')
      continue
    }
    const base=rows.get(id), old=details.get(id)||null
    if (!base || context && !unchangedCalendar(target,base,old,context.before)) {
      skip('主表或原始扩展已变')
      continue
    }
    let result
    if (independent) {
      if (!calendarIdentity(target,base,d,now)) {
        skip('原文版本、批准或主表身份不符')
        continue
      }
      const events=approvedEvents(d,null,base,target,now)
      result=typeof events==='string'?events:{guide:[],events}
    } else result=candidate(base,report.items.find(x=>x.url===url),d,now,context)
    if (typeof result==='string') { skip(result); continue }
    if (old && (old.state!=='published' || !old.import_batch)) { skip('人工维护或撤回，保留原值'); continue }
    if (old?.checked_at && !old.events.length && result.events.length) { skip('已核空日历，保留原值'); continue }
    // 即使只补节点，写入和回退也会各递增一次 revision，旧攻略的绑定将失效。
    if (old?.guide.some(g=>g?.linked)) { skip('已有版本绑定攻略，须单独复核整组'); continue }
    const next={collab_id:id,guide:[],events:[],images:old?.images||[],image_source:old?.image_source??null,
      checked_at:old?.checked_at??null,state:'published'}
    for (const key of ['guide','events']) next[key]=old?.[key].length ? old[key] : result[key]
    if (!old?.events.length && next.events.length) next.checked_at=d.checkedAt
    if (equal(next.guide,old?.guide||[]) && equal(next.events,old?.events||[])) { skip('没有可补空缺'); continue }
    const view=before.get(id)
    if (view.omit || view.guide.length>(old?.guide.length||0) || view.events.length>(old?.events.length||0) ||
        view.images.some(img=>img!==base.image_url && !old?.images.includes(img))) {
      skip('已有静态图文或节点依赖当前版本，须单独审核')
      continue
    }
    const entry={id,base,old,next,approval:hash(d)}
    items.push({...entry,...batchSQL([entry])})
  }
  const plan={batch:summary.batch,inputHash:summary.inputHash,readAt:snapshot.readAt,items,skipped}
  return {...plan,digest:hash(plan)}
}

export function verifyDelivery(plan,snapshot,mode='apply',now=Date.now()) {
  const {digest,...raw}=plan
  if (digest!==hash(raw) || !['preflight','apply','rollback'].includes(mode) ||
      !plan.items.length || !(Date.parse(snapshot.readAt)>=Date.parse(plan.readAt)) ||
      mode==='preflight' && shanghai(plan.readAt)!==shanghai(now)) throw Error('计划已变、为空或验收时间/模式不符')
  const {rows,details}=checkedSnapshot(snapshot,now), view=liveView(snapshot,now)
  return plan.items.map(({id,base,old,next,tag})=>{
    const expected=mode==='apply'?{...next,import_batch:tag}:old ||
      {guide:[],events:[],images:[],image_source:null,checked_at:null,state:'withheld',import_batch:null}
    const actual=details.get(id)
    const revision=(old?.revision||0)+({preflight:0,apply:1,rollback:2})[mode]
    if (!equal(rows.get(id),base) || (mode==='preflight' ? !equal(actual||null,old) :
        actual?.revision!==revision || !Object.is(Date.parse(actual.checked_at),Date.parse(expected.checked_at)) ||
        ['guide','events','images','image_source','state','import_batch'].some(k=>!equal(actual[k],expected[k]))))
      throw Error('主表或扩展回读不符 #'+id)
    const {guide,events,featured}=view.get(id)
    if (mode==='apply' && (!equal(guide,next.guide) || events.length!==next.events.length))
      throw Error('正式展示未接收全部攻略或日历节点 #'+id)
    return {id,revision,featured,guide:guide.length,events:events.length}
  })
}

async function run({batch,plan:planFile,mode,snapshot,'calendar-only':calendarOnly}) {
  const load=path=>JSON.parse(readFileSync(path,'utf8').replace(/^\uFEFF/,''))
  if (planFile || mode) {
    if (batch || calendarOnly || !snapshot || !planFile || !mode) throw Error('对账需要 --plan、--snapshot 和 --mode')
    console.log(verifyDelivery(load(planFile),load(snapshot),mode))
    return
  }
  const now=Date.now(),today=shanghai(now)
  if (!/^\d{4}-\d\d-\d\d-[A-Za-z0-9_-]{1,40}$/.test(batch) || !batch.startsWith(today+'-'))
    throw Error('请提供上海当天 --batch 批次号')
  const folder='workbuddy/'+batch+'/'
  const local=name=>read(folder+name+'.json')
  const pool=local('pool'),before=local('before'),decisions=local('decisions')
  if (pool?.batch!==batch) throw Error('正文池批次不一致')
  const context={pool,before,decisions}
  const calendar=calendarReview(pool,before,now,{decisions})
  let input,ledger,report
  if (!calendarOnly) {
    input=local('input')
    const initial=local('review')
    if (initial?.batch!==batch || initial.inputHash!==hash(input) ||
        hash(input)!==hash(makeInput(pool,before,now)))
      throw Error('需要先 --prepare，且原始批次、快照、输入及报告摘要须一致')
    ledger=read('ledger.json',{})
    const excerpts={...local('excerpts'),...read('excerpts.json',{})}
    report=await processBatch(input,{batch,now,base:historyIndex(before),ledger,excerpts,decisions})
  }
  if (shanghai(Date.now())!==today || report && hash(local('input'))!==report.inputHash ||
      hash({pool:local('pool'),before:local('before')})!==calendar.inputHash ||
      !equal(decisions,local('decisions'))) throw Error('运行跨日或原始材料变化')
  if (!snapshot) {
    if (calendarOnly) {
      save(folder+'calendar-evidence.json',calendar)
      console.log({batch,inputHash:calendar.inputHash,calendar:calendar.items.length,skipped:calendar.skipped.length,
        file:'pilot/local/'+folder+'calendar-evidence.json',calls:0,cloudWrites:0})
      return
    }
    const pending=[]
    for (const doc of select(input,today,now).docs) {
      const {id:requestId,lines}=plan(doc)
      if (!requestId || ledger[requestId]) continue
      pending.push({url:doc.url,id:doc.id,requestId,sentences:lines.map((line,i)=>[i+1,line])})
    }
    const {items,paused,inputHash}=report
    save(folder+'evidence.json',{batch,inputHash,items,paused,pending,calendar})
    console.log({batch,inputHash,candidates:items.length,calendar:calendar.items.length,paused:paused.length,pending:pending.length,
      file:'pilot/local/'+folder+'evidence.json',calls:0,cloudWrites:0})
    return
  }
  const result=planDelivery(load(snapshot),report,local('delivery'),now,context)
  const file=folder+'a6-'+result.digest+'.json'
  save(file,result)
  console.log({batch,file:'pilot/local/'+file,digest:result.digest,ids:result.items.map(e=>e.id),
    skipped:result.skipped,calls:0,cloudWrites:0})
  if (!result.items.length) process.exitCode=2
}

if (process.argv[1]===fileURLToPath(import.meta.url)) {
  const {values}=parseArgs({options:{batch:{type:'string'},snapshot:{type:'string'},
    plan:{type:'string'},mode:{type:'string'},'calendar-only':{type:'boolean'}}})
  locked(()=>run(values)).catch(e=>{
    console.error(e instanceof SyntaxError ? 'JSON 格式错误' : e.code ? '本地文件或锁异常 '+e.code : e.message)
    process.exitCode=1
  })
}
