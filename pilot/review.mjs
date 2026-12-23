import { baseline, day, hash, index, read, revision, save, shanghai } from './store.mjs'
import { plan, analyze } from './analyze.mjs'
import { marketOf, marketOrder } from './market.mjs'
import { articleURL } from './scan.mjs'
import { guideIssue } from '../guide/info.js'
import { brandTrack, categorize } from '../src/categorize.js'
import { fingerprint } from '../src/collect.js'
import { singleScene } from './recognition-protocol.mjs'

// 队列与审核共用同一份版本检查。空数组表示已核读但没有可摘录事实。
export function hasExcerpt(job,note) {
  return !!job.id && note?.requestId===job.id && Array.isArray(note.facts) &&
    note.facts.every(row=>Array.isArray(row) && Array.isArray(row[2]) && row[2].length &&
      row[2].every(n=>Number.isSafeInteger(n) && n>=1 && n<=job.lines.length))
}

// 扫描、离线交接和预览从同一份当前正文重新解析，绝不信任可编辑的报告或上次白名单。
export function prepareWindow(state,base,since,today) {
  if (!day(since) || since>today) throw Error('请检查增量起始日')
  const docs = Object.values(state).filter(d=>d.date>=since && d.date<=today && !base.known(d.url))
    .sort((a,b)=>a.firstSeen.localeCompare(b.firstSeen))
  if (docs.some(doc=>state[doc.url]!==doc || !articleURL(doc.url) || revision(doc)!==doc.id))
    throw Error('本地正文或网址指纹不一致，请先核查')
  return prepareArticles(docs,base)
}

// 两个入口分别确定允许处理的正文。WorkBuddy 同批补缺需保留已有网址，仅供对照。
export function prepareArticles(docs,base) {
  const jobs = docs.map(doc=>{
    const scene=singleScene(doc.recognition)
    const scope=scene?{market:scene.market,marketEvidence:(scene.marketEvidence??[]).map(m=>m.scope)}:marketOf(doc)
    return {...plan(doc),...scope,articleId:doc.id}
  })
  function resolve(ledger,excerpts={}) {
    const batch=index([])
    const rows = docs.map((doc,i)=>{
      const job = jobs[i]
      const cached=ledger[job.id]
      const note=excerpts[doc.id]
      const supplied=!cached && hasExcerpt(job,note)
      const analysis = analyze(doc,job,cached?.usage ? cached : supplied ? {rows:note.facts} : null)
      if (supplied && analysis.method==='模型与原文核对') analysis.method='外部摘录与原文核对'
      const {market,marketEvidence,marketNote} = job
      const item = {...doc,...analysis,requestId:job.requestId??job.id,market,marketEvidence,marketNote,
        needsExcerpt:!!job.id && !cached && !supplied && !doc.previous}
      const history=base.link(item)
      const match=history.kind==='未匹配' ? batch.link(item) : history
      if (match.other) match.reference=base.reference(match.other)||batch.reference(match.other)
      if (match.other && !publicLink(match.other)) {
        match.note='历史对照地址含参数或不可用，已省略'
        delete match.other
      }
      if (analysis.status==='候选') batch.add(item)
      return {...item,...match}
    })
    return rows.sort((a,b)=>marketOrder(a,b) || b.date.localeCompare(a.date))
  }
  return {jobs,resolve}
}

export function publicLink(url) {
  if (typeof url!=='string' || !/^https:\/\/[^\s?\\]+$/.test(url) || !URL.canParse(url)) return false
  const u=new URL(url)
  return !u.username && !u.password && !u.port && /^[a-z0-9.-]+\.[a-z]{2,}\.?$/i.test(u.hostname) && !/\.(?:local|internal|localhost)\.?$/i.test(u.hostname) && (!u.hash || /^#(?:d\d+|pair-[\w-]+)$/.test(u.hash))
}

const fields={单品价:'价格',套餐价:'价格',起售价:'价格',限制:'限定',时间:'活动时间',抽选:'获取方式',加价购:'获取方式',兑换:'获取方式'}
// 同一原句合并标签。多句上下文及过长的句子留在审核包，不能拆去适用条件。
export function clippings(row) {
  const quotes=new Map(), held=[]
  const cache={[row.url]:{text:row.body}}
  const conflict=new Set(row.facts.filter(f=>f.warning?.includes('冲突')).flatMap(f=>f.refs))
  for (const f of row.facts) {
    if (f.warning) continue
    const table=f.literal && f.type==='单品价' && f.evidence.length===2 && /^商品(?:名|名称)[：:]/.test(f.evidence[0])
    const text=f.evidence.map(s=>s.replace(/[。；]$/,'').replace(/\s+/g,' ').trim()).join('\n')
    const field=fields[f.type] || f.type
    const g={text,fields:[field],url:row.url,date:row.date,source:'正文'}
    if (f.refs.some(n=>conflict.has(n)) || (!table && f.evidence.length!==1) ||
        /https?:\/\/|\S+@\S+|[？?]$/.test(text) || guideIssue({...row,guide:[g]},cache)) {
      held.push({type:f.type,refs:f.refs,reason:f.refs.some(n=>conflict.has(n))?'同句时间冲突':'需核对完整上下文或摘录长度'})
      continue
    }
    if (!quotes.has(text)) quotes.set(text,{g,types:new Set()})
    const {g:quote,types}=quotes.get(text)
    types.add(f.type)
    if (!quote.fields.includes(field)) quote.fields.push(field)
  }
  const guide=[]
  for (const {g,types} of quotes.values()) {
    const prices=[...types].filter(t=>t.endsWith('价'))
    if (prices.length) g.label=prices.length===1 ? prices[0] : '价格'
    if (types.has('赠品')) g.fields=g.fields.filter(t=>t!=='商品')
    guide.push(g)
  }
  return {guide,held}
}

const norm=s=>s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
export function approved(item,d,now) {
  const {brand,ip_name,region,checkedAt,official,guide}=d
  const {url,version,names,source,date,title,market}=item
  if (names.length!==2 || brand===ip_name || !names.includes(brand) || !names.includes(ip_name))
    return '需核实品牌与 IP 角色，多方不能压成两方'
  if (!['cn','overseas'].includes(region) || item.marketNote || (market!=='unknown' && region!==market))
    return '活动市场冲突或不明'
  if (!Number.isFinite(Date.parse(checkedAt)) || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(checkedAt) ||
      !day(checkedAt.slice(0,10)) || Date.parse(checkedAt)>now ||
      !(Date.parse(checkedAt)>=Date.parse(item.updated)) || shanghai(checkedAt)!==shanghai(now) ||
      !(Date.parse(item.checked)<=now) || shanghai(item.checked)!==shanghai(now))
    return '需当日重读原文并核实公告'
  if (!publicLink(official?.url) || typeof official.name!=='string' || !official.name.trim() ||
      !day(official.date) || official.date>shanghai(checkedAt) ||
      typeof official.quote!=='string' || official.quote.length>180 ||
      !names.every(n=>norm(official.quote).includes(norm(n))) ||
      !/联名|联动|合作|携手|推出|上新|发售|発売|コラボ|×/.test(official.quote) ||
      /取消|待定|传闻|推迟|撤回|辟谣|延期|未官宣|尚未确认|停止发售|售罄|已结束|已过期|未定档|进行洽谈|猜测|或将/.test(official.quote))
    return '缺双方一手公告、日期或有效短引文'
  if (typeof official.product!=='string' || norm(official.product).length<2 ||
      names.some(n=>norm(n)===norm(official.product)) || /^(联名|联动|周边|商品|新品|系列|限定|产品|品牌|礼盒|套餐)$/.test(norm(official.product)) ||
      !norm(official.quote).includes(norm(official.product)) ||
      ![...item.evidence,...item.guide.filter(g=>g.fields.includes('商品')).map(g=>g.text)].some(t=>norm(t).includes(norm(official.product))))
    return '公告与本篇报道需指向同款商品'
  if (item.dateNote?.includes('推定') && d.reportDate!==date) return '需确认报道年份'
  if (!Array.isArray(guide) || new Set(guide).size!==guide.length ||
      guide.some(i=>!Number.isInteger(i) || !item.guide[i-1])) return '请核对购买原句序号'
  const waves=s=>new Set([...s.matchAll(/(?:第[一二三四五六七八九十\d]+|首)[弹波批期]/g)]
    .map(([w])=>w.slice(0,-1).replace(/首|第一/,'第1').replace('第二','第2')))
  const reported=waves([title,...item.evidence,...guide.map(i=>item.guide[i-1].text)].join(' '))
  const announced=waves(official.quote)
  if ((reported.size || announced.size) && (reported.size!==1 || announced.size!==1 || !announced.has([...reported][0])))
    return '公告与报道波次待核'
  const host=new URL(official.url).hostname.replace(/\.+$/,'')
  if (/(^|\.)(socialbeta\.com|nowre\.com|gamersky\.com|yystv\.cn|bjnews\.com\.cn|163\.com|jjckb\.cn|esportstw\.com|dongman\.la|zol\.com\.cn|itbear\.com\.cn|smzdm\.com|juksy\.com|news\.qq\.com)$/.test(host) ||
      /(^|\.)prtimes\.com$/.test(host) && (url!==official.url || item.issuer!==official.name || !item.evidence.includes(official.quote)))
    return '媒体不能替代一手公告，企业稿须核实发布方和原句'
  const scope=marketOf({body:official.quote,feed:url===official.url && item.issuer?'jp':undefined})
  if (scope.marketNote || (scope.market==='unknown' ? market==='unknown' : scope.market!==region))
    return '公告与报道地区不一致或缺市场依据'
  if (guide.length && item.restrictions.some(s=>!guide.some(i=>s.includes(item.guide[i-1].text))))
    return '所选攻略遗漏排除条件，请保留完整限制或仅交基础信息'
  const base={title,brand,ip_name,url,source,pub_date:date,region,
    category:categorize(source,title,brand,ip_name),brand_track:brandTrack(brand,title),collab_type:'collab',
    fingerprint:fingerprint({title,brand,ip_name,date}),completeness:5}
  return {base,guide:guide.map(i=>item.guide[i-1]),proof:{version,checkedAt,official,revision:item.id}}
}

export function buildReview(rows,decisions={items:[]},now=Date.now(),acceptURL=articleURL) {
  if (!Array.isArray(decisions.items)) throw Error('审核记录需要 items 数组')
  const byUrl=new Map()
  for (const d of decisions.items) {
    if (!acceptURL(d?.url) || byUrl.has(d.url)) throw Error('审核记录网址无效或重复')
    byUrl.set(d.url,d)
  }
  const ready=[],items=[],paused=[]
  const related=new Set(rows.filter(x=>x.status==='候选' && x.other).map(x=>x.other))
  for (const row of rows) {
    const {url,id,title,names,source,issuer,date,dateNote,checked,updated,market,marketNote,marketEvidence,
      warnings,evidence,restrictions,other,reference,status}=row
    const decision=byUrl.get(url)
    byUrl.delete(url)
    if (status!=='候选') {
      paused.push({url,id,title,status,hadDecision:!!decision})
      continue
    }
    const kind=related.has(url) && row.kind==='未匹配' ? '同批另文待比' : row.kind
    const item={url,id,title,names,source,issuer,date,dateNote,checked,updated,market,marketNote,marketEvidence,
      kind,other,reference,warnings,evidence,restrictions,...clippings(row)}
    item.version=hash([id,updated,row.requestId,row.method,source,issuer,dateNote,kind,reference,names,evidence,
      market,marketNote,warnings,restrictions,item.guide])
    let reason=kind==='未匹配' ? '待核一手公告' : kind
    if (decision) {
      if (decision.version!==item.version) reason='版本已变，原审核失效'
      else if (['跳过','撤回'].includes(decision.action)) { paused.push({url,id,title,status:'已'+decision.action}); continue }
      else if (kind!=='未匹配') reason=['同场补充','新波次'].includes(decision.action) ? decision.action+'待核' : kind
      else if (decision.action==='新增') {
        const entry=approved(item,decision,now)
        if (typeof entry==='string') reason=entry
        else {
          ready.push(entry)
          reason='已审待对库'
        }
      } else reason='审核结论待核'
    }
    items.push({...item,reason})
  }
  const compare=items.filter(x=>x.kind!=='未匹配').length
  return {items,paused,ready,outside:byUrl.size,
    counts:{candidates:items.length,unmatched:items.length-compare,compare,paused:paused.length,ready:ready.length}}
}

export function currentWindow(since,today) {
  const base=baseline()
  const {resolve}=prepareWindow(read('state.json',{}),base,since,today)
  return {rows:resolve(read('ledger.json',{}),read('excerpts.json',{})),count:base.count}
}

export function saveReview(rows,since,baselineCount) {
  const {ready,...review}=buildReview(rows,read('decisions.json',{items:[]}))
  const at=new Date().toISOString()
  const pending=rows.filter(r=>r.needsExcerpt).map(r=>({
    id:r.id,requestId:r.requestId,url:r.url,title:r.title,date:r.date,market:r.market,
    sentences:plan(r).lines.map((s,i)=>[i+1,s])
  }))
  save('pending.json',{at,since,items:pending})
  save('review.json',{at,since,baseline:baselineCount,...review})
  save('ready.json',{at,since,items:ready})
  console.log('独立审核',review.counts,'历史基线',baselineCount,'待按原文摘录',pending.length,'窗口外或已在库的审核记录',review.outside)
  return ready
}
