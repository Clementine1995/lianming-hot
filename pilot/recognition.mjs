import { reserve } from '../test/deepseek-guide/model.mjs'
import { BODY_LIMIT } from './collection-schema.mjs'
import {readFileSync} from 'node:fs'
import {platformFor} from '../src/account-platforms.js'
import {publicHtml} from '../src/imgcheck.js'
import {setTimeout as sleep} from 'node:timers/promises'
import {isCollab,parseSearch} from '../src/collect.js'
import {extractPeriod} from '../src/period.js'
import {withinWindow} from '../src/discovery-window.js'
import {sourceOf} from './intake.mjs'
import {assemble,articleKey,articleReader,privateText,linkedTitle} from './discover.mjs'
import {owner} from './publishers.mjs'
import {WEIBO,WEIBO_ACCOUNT,entryUrl,platformIds,platformOf} from './platform-posts.mjs'
import {collaboration,inactive,participantIssue,reportSourceGrade} from './admission.mjs'
import {callLimit,complete,loadLedger} from './ledger.mjs'
import {day,hash,revision,shanghai,titleDiff} from './store.mjs'
import {ageDays,orderCandidates,priorityOf} from './scheduling.mjs'
import {bindResult,bodyInput,legacyRecognitionKey,legacyRecognitionKeys,makeRequest,protocol,recognitionKey} from './recognition-protocol.mjs'

const catalog=JSON.parse(readFileSync(new URL('../sources.json',import.meta.url)))
// 定向扫描信源已下线；supplement 只提供周刊/存量组合的按参与方补搜，不进入每日 discover 轮扫。
const sources=new Map([...catalog.sources,...(catalog.supplement?[catalog.supplement]:[])].map(s=>[s.id,s]))
const publishers={socialbeta:'SocialBeta','socialbeta-scenes':'SocialBeta',gamersky:'游民星空',yystv:'游研社',
  scla:'新创华','scla-news':'新创华',nowre:'NOWRE'}
// 指定账号直接发现的微博原帖：发布者必须是已核配置账号（数字 ID 与名称同时命中）。
const weiboAccounts=new Set(catalog.sources.flatMap(s=>(s.accounts??[]).map(a=>String(a.id)+'|'+a.name)))
function adapted(row,registry=sources) {
  if (row.sourceId==='linked-publisher') return !!sourceOf(row.via) && !!owner(row.url,catalog.publishers)
  // 指定账号主动发现的原帖：无报道 via，凭编号平台与已核账号身份放行；
  // 微信图文与微博主帖按网址判定入口，报道原页只作发现线索，不改变主稿的来源等级。
  if (row.sourceId===WEIBO_ACCOUNT)
    return platformOf(row.url)===WEIBO && weiboAccounts.has(String(row.accountId)+'|'+row.account)
  if (platformIds.includes(row.sourceId)) return !!platformOf(row.url) && entryUrl(row.via)
  const s=registry.get(row.sourceId),publisher=sourceOf(row.url)
  if (platformFor(s)) return platformFor(s).isPost(row.url) &&
    s.accounts.some(a=>a.id===row.accountId && a.name===row.source)
  if (s?.type==='digest') return publisher==='网易新闻' && row.url.startsWith('https://m.163.com/dy/article/')
  if (s?.type==='qq-weekly') return publisher==='腾讯新闻' && s.issues.includes(row.url)
  return !!publisher && s && s.tier!=='review' &&
    (s.type==='search' || publishers[s.type]===publisher) &&
    (publisher!=='新创华' || row.url.includes('/catid/'+(s.type==='scla-news'?'16':'18')+'/'))
}
const permitted=(row,ids,registry=sources)=>Array.isArray(ids) && ids.includes(row.sourceId) && adapted(row,registry)
// 媒体发行主体：同一媒体旗下不同栏目共用稿件时，历史旧键允许互相核对复用。
// 账号帖、微博/微信原帖和带 via/账号/媒体摘要身份约束的入口不跨栏目复用。
function publisherIdentity(source) {
  if (!source) return null
  if (publishers[source.type]) return 'publisher:' + publishers[source.type]
  try { return 'host:' + new URL(source.url ?? source.urlTemplate ?? '').hostname.replace(/^www\./,'') } catch { return null }
}
export function columnPeers(source) {
  const current = sources.get(source.sourceId)
  if (!current || platformFor(current) || source.accountId || source.mediaDigest ||
      source.identity?.author || source.via || current.accounts?.length) return []
  const identity = publisherIdentity(current)
  if (!identity) return []
  const peers = []
  for (const candidate of sources.values()) {
    if (candidate.id === current.id || platformFor(candidate) || candidate.accounts?.length) continue
    if (['sina-media','digest','qq-weekly','search'].includes(candidate.type)) continue
    if (publisherIdentity(candidate) !== identity) continue
    peers.push(candidate.id)
  }
  return peers
}
export const cacheOnlyStop='仅核对已有缓存，缺失识别留待续跑'
const archiveReason='超过报道窗口且无有效活动或变更线索，已归档'
// 日采的原始列表早于 discover 的时效筛选。保留清单和归档原因，避免等待提级把 P5 旧稿重新排进付费队列。
// 日期和变更在此只用于决定是否继续读，准入仍须核实当日原稿。
function outsideWindow(row,today,known,previous) {
  // 指定账号微博原帖共用统一近 7 日发现窗口（北京自然日，含今天及前 6 天）：
  // 窗外原帖不再付费识别；有可信未来节点或变更线索的仍保留处理机会。
  if (row.sourceId===WEIBO_ACCOUNT) {
    if (!day(row.date) || row.changed || row.conflict || row.dateConflict) return false
    if (withinWindow(row.date,today)) return false
    const title=row.listTitle??row.title??''
    return ![row,known,extractPeriod(title,row.date)].some(r=>r &&
      !/模糊|推定|推断|发文日|在售措辞/.test(r.date_source??'') &&
      [r.start_date,r.end_date].some(d=>day(d) && d>=today))
  }
  if (!day(row.date) || ageDays(row.date,today)<=catalog.publishedAfterDays ||
      row.changed || row.conflict || row.dateConflict) return false
  const title=row.listTitle??row.title??''
  if (previous?.listTitle && previous.listTitle!==title || /改期|延期|延长至|撤回|取消合作|更正/.test(title)) return false
  return ![row,known,extractPeriod(title,row.date)].some(r=>r &&
    !/模糊|推定|推断|发文日|在售措辞/.test(r.date_source??'') &&
    [r.start_date,r.end_date].some(d=>day(d) && d>=today))
}
function bodyIssue(d,row,today,now) {
  if (d.unavailable) return d.failure||'未取得原稿'
  if (d.public!==true || d.truncated || d.snippet) return '非完整公开正文或仅有摘要'
  if (d.notice) return '纯图片公告，无文字正文，待核'
  const body=d.body
  if (!body?.trim()) return '缺少正文'
  if (body.length>BODY_LIMIT) return `正文超过 ${BODY_LIMIT} 字符，待核`
  if (privateText(body) || privateText(d.title)) return '敏感信息'
  if (!(Date.parse(d.checkedAt)<=now) || shanghai(d.checkedAt)!==today) return '未在当天核读'
  const post=platformFor(sources.get(row.sourceId))
  const direct=row.sourceId===WEIBO_ACCOUNT
  // 列表短标题、站点后缀与详情页写法不同不是换稿。微博账号原帖按主帖身份（发布者数字 ID
  // 与正文版本）核对；真正判错页的是没有任何内容重叠，或日期与来源状态对不上。
  if (row.conflict || row.dateConflict || (post||direct ?
      (direct ? d.accountId!==row.accountId || d.bodyDigest!==row.bodyDigest :
        d.accountId!==row.accountId || d.mediaDigest!==row.mediaDigest) :
      titleDiff(row.title,d.title)==='unrelated') ||
      !day(d.date) || d.date>today || d.dateConflict || row.date && d.date!==row.date ||
      d.conflict || d.withdrawn || d.omit) return '版本、日期或来源状态待核'
}

function stats(items,stage,calls,missing=0) {
  const list=items.map(d=>stage==='recheck'?(d.firstBody?d.recheckAttempt??d.body:null):d[stage]).filter(Boolean)
  const count=status=>list.filter(x=>x.status===status).length
  const cached=count('cached'),fresh=count('recognized'),failed=count('failed'),deferred=count('deferred')
  const eligible=cached+fresh+failed+deferred+missing+count('excluded')
  return {eligible,cached,fresh,failed,deferred,excluded:count('excluded'),skipped:count('skipped'),
    sent:stage==='body'?items.filter(i=>i.body?.sent || i.firstBody?.sent).length:list.filter(x=>x.sent).length,calls,coverage:eligible?(cached+fresh)/eligible:null}
}

// 只用原账本建逐篇索引。包括已计费的坏响应，校验失败时隔离，不让下一轮换组重发。
function indexRequests(ledger) {
  const index=new Map()
  for (const [id,row] of Object.entries(ledger)) {
    for (const doc of row.recognition?.documents??[]) index.set(doc.key,id)
  }
  return index
}

// 只复核能由原文解决的问题。明确否定、撤回和缺少可选字段均不触发补解析。
function recheckIssue(bound,item,input,repair,only) {
  if (bound.reason && !bound.partial) return bound.reason
  const scenes=bound.results??bound.partial
  const issues=new Set()
  for (const [i,scene] of scenes.entries()) {
    if (only && scene!==only) continue
    if (scene.announcement==='withdrawn' || scene.type==='rumor') continue
    // 检索提示词时限定本场范围；核对 refs 时仍按全篇原句号寻址。
    const lines=scenes.length>1 ? input.sentences.slice(Number(scene.fragmentId.slice(1))-1,
      scenes[i+1]?Number(scenes[i+1].fragmentId.slice(1))-1:undefined) : input.sentences
    if (!repair && ['non_collab','licensing'].includes(scene.type) && item.accountId &&
        lines.some(([,line])=>/正版授权|系列毛绒挂件|公仔款|联名系列/.test(line)) &&
        !lines.some(([,line])=>/本周.，?正式官宣/.test(line)))
      issues.add('核对原帖内品牌与外部作品、授权商品或自有新品，未列合作双方不要推断')
    if (scene.type==='non_collab') continue
    if (scene.announcement==='unconfirmed') issues.add('区分证据不足与原文明示否认，核对宣布主体及确认原句')
    if (scene.type==='uncertain') issues.add('合作性质与原文依据')
    if (scene.type!=='collab') continue
    const issue=participantIssue(scene)
    if (issue) issues.add(issue)
    const core=scene.participants.flatMap(p=>p.refs.map(n=>input.sentences[n-1]?.[1])).join('')
    const games=scene.participants.filter(p=>p.role==='ip')
    if (scene.participants.length>2 && scene.issuer && games.length &&
        scene.participants.some(p=>p.name===scene.issuer.name) &&
        /宣布[，,《]|宣布.*《.+》.*联动/.test(core))
      issues.add('区分单纯宣布人和实际合作主体，核实是否作品之间联动')
    if (scene.participants.length>=3 && !games.length && /《[^》]+》联名版/.test(core))
      issues.add('核对联名版本所指的实际作品及明示共同合作各方')
    if (games.length===2 && scene.participants.length>2 &&
        !games[0].refs.some(n=>games[1].refs.includes(n)) && /与此同时|此外|另一(?:款|项|场)/.test(core))
      issues.add('分别核实不同作品的独立合作，同一品牌与多个作品分别合作时必须逐段拆场，每场的参与方及引用不得跨段')
    if ((!repair || scene.participants.length>2) && games.length && scene.participants.some(p=>p.role==='character') &&
        lines.some(([,line])=>/多款游戏|[两三四]款游戏|多项联动/.test(line)))
      issues.add('多款作品分别联动，人物不能代替来源作品')
    if (games.length>=3 && /多项联动|多款游戏|分别是|分别与|其次是|多个游戏/.test(core) &&
        !/三方共同|三方联合|三方联动|三方合作/.test(core))
      issues.add('多款作品分别联动，严禁拼成一场。按原文段落逐场拆出独立合作，每场只列来源作品与目标作品，客串人物放 contextParties，开发商非合作方。第一场可含导语，后场从本场段落首句开始，refs 只能引用本场至下一场之前，缺明示依据留待核')
    if (!games.length && /旗下\s*IP.{1,24}携手|为即将上映的电影《.+》推出/i.test(core))
      issues.add('核实作为联名对象的作品或旗下IP，区分作品与运营方')
    if (item.accountId && /[|｜].{1,24}毛绒/.test(core) && scene.participants.every(p=>p.role==='brand'))
      issues.add('核对商品所属作品，系列名不能当成联名品牌')
    if (scene.participants.length>2 && !/(?:联名|联动).{0,60}(?:共同|深度|联合)合作/.test(core) &&
        !(repair && scene.participants.every(p=>p.refs.some(n=>{
          const line=input.sentences[n-1][1]
          return line.includes(p.name) && /联名|联动/.test(line) && scene.participants.some(q=>q!==p && line.includes(q.name))
        })) && !/旗下|现已上线/.test(core)) && (/旗下\s*(?:IP|品牌)|现已上线[^。]{1,24}×/i.test(core) ||
        !scene.contextParties?.length &&
        scene.participants.some(p=>['character','organization'].includes(p.role))))
      issues.add('区分核心合作主体与出镜角色、背景组织及下属产品线')
    if (scene.announcement==='unknown' || !scene.issuer && issue || scene.issuer && !scene.publisherRelation && !scene.participants.some(p=>p.name===scene.issuer?.name)) issues.add('宣布主体及合作确认原句')
    const account=sources.get(item.sourceId)?.accounts?.find(a=>a.id===item.accountId)
    if (!repair && account && lines.some(([,line])=>line.includes(account.brand)) && !scene.publisherRelation && scene.issuer?.name!==account.brand &&
        !scene.participants.some(p=>p.name===account.brand))
      issues.add('核对账号主体与旗下 IP 或子品牌的明确归属原句，缺依据不得推断')
  }
  return [...issues].join('、')
}

// 只把已在原文出现的公开品牌名作为复核线索。认证与归属仍由独立的发布证据校验。
function repairFocus(doc,reason) {
  const tips=[]
  const account=sources.get(doc.sourceId)?.accounts?.find(a=>a.id===doc.accountId)
  if (doc.identity && account?.role==='brand' && doc.body.includes(account.brand))
    tips.push('原帖署名品牌为'+account.brand+'。只按正文评估。品牌直接发布具名外部作品周边时，核对系列、商品、话题、发布动作各句，将实际推出方和授权作品列为核心，不把子系列名当合作方。已明确合作开启的预热可为 claimed，裸话题、普通自有新品仍不算。')
  if (account && /预热/.test(doc.body) && /系列.{0,8}挂件/.test(doc.body))
    tips.push('原帖明确给出外部作品、角色、具名挂件系列及登场动作时，判断是否已发布该商品预告。只有存在外部作品依据才列为合作，角色为商品主题时列角色和品牌，作品放背景；仅一个自有角色或模糊预告不能认定合作。')
  if (/结构校验失败/.test(reason) && /联名[^。]{0,12}套餐/.test(doc.body))
    tips.push('跨段套餐：品牌主体可在首句，合作方在后文。逐字检查“某某联名某商品”中的独立商号，确认为商品联名商号时角色为 brand，不能把商品名当参与方。')
  if (/引用不符/.test(reason) && /×[^，。]{2,18}联名版/.test(doc.body))
    tips.push('优先用×右侧、联名版左侧逐字出现的作品短名及该句编号。禁止把不同编号里的文字连缀成名字。×左侧如果是品牌+型号+商品，用正文其他位置单独出现的品牌原名，严禁把型号或商品写入参与方。')
  if (/多款作品分别联动/.test(reason) && /本家作品|本作角色/.test(doc.body)) {
    const starts=bodyInput(doc).sentences.filter(([,line])=>/^(?:首先是|其次是|最后则是)/.test(line)).map(([n])=>n)
    tips.push('逐段判断。分段起点为'+starts.join('、')+'。后段没有同时列出来源作品与目标作品时，绝不回引导语或上一段，保留能引用的游戏名与客串角色，角色的role是character；本家作品预告属于non_collab。角色所属不明不能猜。禁止把加入游戏日期当end。')
  }
  if (/分别核实不同作品/.test(reason))
    tips.push('每场核心方只引一条同时包含双方和动作的句子。若第N句是另一场起点，前场全部 refs 必须小于N。请勿给第一场补引后续场次。')
  if (/区分核心/.test(reason) && /现已上线[^。]{1,24}×/.test(doc.body))
    tips.push('甲上线乙×丙联名时，合作方为乙、丙，不列甲；若甲乙原文有完整连写，才可采用全称。')
  return tips.join('')
}

export async function recognize({raw,titles,ledger,config,clock=Date.now,model={},read,delayMs,maxCalls=100,
  settings,limit,searchCache=new Map(),before={items:[]},waiting=[],sourceIds,checkpoint,scans=[],
  archiveStale=false,cacheOnly=false,catalog}) {
  const scope=config.recognition
  // 调用方可用 catalog 注入下线信源的最小描述（回归夹具）；默认只用 sources.json 现有信源。
  const registry=catalog?.length?new Map([...sources,...catalog.map(s=>[s.id,s])]):sources
  if (config.collect!==true || !Array.isArray(scope?.titles) || !scope.titles.length)
    throw Error('未单独启用前置识别来源')
  const {batch}=raw,today=shanghai(clock())
  if (!batch.startsWith(today+'-')) throw Error('识别批次已跨日')
  const mode=model.send?'mock':'deepseek'
  // 零额度模拟可诊断残缺历史，正式识别始终核验账本。
  loadLedger(!(mode==='mock' && config.dailyCapMicros===0 && !config.backfill),ledger)
  const versions=protocol(settings)
  if (mode==='mock') model={key:()=>'mock',persist:()=>{},...model}
  const index=indexRequests(ledger)
  const docs=new Map(raw.items.map(d=>[articleKey(d.url),d]))
  const getArticle=articleReader({today,read,clock,delayMs,origins:new Map()})
  const originals=new Map((raw.issues??[]).map(d=>[articleKey(d.url),d]))
  const rows=[...titles]
  function linked(doc,extra=false) {
    for (const page of doc.linked??[]) {
      if (extra) rows.push(linkedTitle(page))
      if (!originals.has(page.url)) originals.set(page.url,page)
      else if (revision(originals.get(page.url))!==revision(page))
        originals.set(page.url,{...page,conflict:true})
    }
  }
  for (const doc of raw.items) linked(doc)
  const items=[],supplement=[],excluded=[],listed=new Set(titles.map(t=>articleKey(t.url)))
  const calls={title:0,body:0,recheck:0},seen=new Map()
  const prior=new Map(waiting.filter(w=>day(w.since) && Date.parse(today)-Date.parse(w.since)<=90*86400000)
    .map(w=>[articleKey(w.url),w]))
  const remaining=[],weekly=new Map()
  // 条目网址带 #dN，独立于整篇的标题、正文待办。掉榜时仅恢复检索线索，不复用昨日正文签发。
  for (const [id,w] of prior) if (w.stage==='search' && w.itemNo) {
    prior.delete(id)
    const url=id.split('#')[0]
    const current=originals.get(url)
    if (current && !current.unavailable && !current.digestLeads?.some(l=>l.url===id)) continue
    if (registry.get(w.sourceId)?.type==='digest' && adapted({url,sourceId:w.sourceId},registry) &&
        !(archiveStale && outsideWindow(w,today)) &&
        id===url+'#d'+w.itemNo && ![w.brand,w.partner,w.pair,w.quote].some(privateText)) weekly.set(id,w)
  }
  const unseen=new Map(prior)
  const known=new Map(before.items.map(r=>[articleKey(r.url),r]))
  const stale=row=>{
    // 指定账号微博原帖：统一 7 日发现窗口是硬约束，本地与管理批次一致生效，不依赖 archiveStale。
    if (row.sourceId===WEIBO_ACCOUNT) return outsideWindow(row,today,known.get(articleKey(row.url)),
      prior.get(articleKey(row.url)))
    if (!archiveStale) return false
    const id=articleKey(row.url),prev=prior.get(id)
    // 同网址在两个栏目同时展示不同标题，不能把另一条在榜标题当作一次改稿。
    const unchanged=prev?.listTitle && seen.has(hash([id,prev.listTitle]))
    return outsideWindow(row,today,known.get(id),unchanged?null:prev)
  }
  let stopped='',duplicates=0,modelDeferred=0
  // 免费拆出的条目即使没有整篇识别结果，也可按现有授权查找独立原文。
  for (const d of raw.issues??[]) {
    if (registry.get(d.sourceId)?.type!=='digest' || !adapted(d,registry) || d.unavailable || d.conflict || d.withdrawn ||
        !d.public || stale(d)) continue
    for (const {n,url,brand,partner,pair,quote} of d.digestLeads??[]) {
      if (url!==d.url+'#d'+n || !n || [brand,partner,pair,quote].some(privateText)) continue
      const old=weekly.get(url)
      if (old?.pair===pair && old.quote===quote) continue
      weekly.set(url,{url,sourceId:d.sourceId,date:d.date,stage:'search',itemNo:n,brand,partner,pair,quote,since:today})
    }
  }
  // 仅普通媒体可掉榜续读。按本日详情恢复标题与日期，不能用昨日缓存冒充本日材料。
  async function obtain(row) {
    const id=articleKey(row.url)
    // 品牌账号（平台源）与微博原帖行的原文核读由 discover 轮转按 maxPostReads 统一限额并守 7 日窗口；
    // 识别阶段只消费已取到的原文，不在这里补读——否则会绕过上限、重读窗外旧帖。
    if (platformFor(registry.get(row.sourceId)) || row.sourceId===WEIBO_ACCOUNT) return docs.get(id)
    if (!docs.has(id) && (limit==null || docs.size<limit)) {
      const d=originals.get(id)??await getArticle({...row,source:row.source||sourceOf(row.url)})
      linked(d,true)
      supplement.push(d)
      docs.set(id,d)
    }
    return docs.get(id)
  }
  for (const w of prior.values()) {
    if (listed.has(articleKey(w.url))) continue
    if (stale(w)) {
      unseen.delete(articleKey(w.url))
      excluded.push({sourceId:w.sourceId,url:w.url,reason:archiveReason})
      continue
    }
    const s=registry.get(w.sourceId)
    if (!s || !permitted(w,scope.titles,registry) || sourceIds && !sourceIds.includes(w.sourceId) ||
        platformFor(s) || ['scla','scla-news','digest','qq-weekly'].includes(s.type)) continue
    const d=await obtain({url:w.url,sourceId:w.sourceId})
    if (!d || d.unavailable) continue
    rows.push({url:w.url,sourceId:w.sourceId,title:d.title,date:d.date,since:w.since})
  }
  const targets=new Set(),inventory=[],scanned=new Map()
  function register() {
    const start=items.length
    for (const row of rows.splice(0)) registerTitle(row)
    const added=items.slice(start)
    // 掉榜补读可能再次发现官网，按实际登记结果接管旧待办。
    for (const item of added) {
      unseen.delete(articleKey(item.url))
      if (!stale(item)) continue
      item.priority=priorityOf(item,today)
      item.archived=true
      item.title={status:'skipped',reason:archiveReason}
      item.body={status:'skipped',reason:archiveReason}
    }
    if (!start || added.length) checkpoint?.([...weekly.values(),...unseen.values(),...items.filter(i=>!i.archived).map(i=>
      prior.get(articleKey(i.url))??todo(i,'title','中断后重新核读'))])
    return added.filter(i=>!i.archived)
  }
  function registerTitle(row) {
    const {url,sourceId,title}=row
    const restricted=row.reason || row.public===false || privateText(title) || !title.trim() || title.length>300
    const identity=row.target || (!restricted && hash([articleKey(url),title]))
    if (identity) targets.add(identity)
    const fits=!restricted && adapted(row,registry)
    const enabled=fits && Array.isArray(scope.titles) && scope.titles.includes(sourceId)
    inventory.push({sourceId,identity,enabled})
    // 已适配且当日有可用标题的入口，无论本轮是否授权，都留下应启用未启用的对账依据。
    if (fits) {
      if (!scanned.has(sourceId)) scanned.set(sourceId,new Set())
      scanned.get(sourceId).add(articleKey(url))
    }
    if (!enabled) {
      const reason=row.reason || (restricted?'非公开、无标题、过长或敏感':!fits?'来源或单篇路径未适配':'标题来源未启用')
      excluded.push({sourceId,url,reason,target:identity||undefined})
      return
    }
    if (seen.has(identity)) {
      const prev=seen.get(identity)
      if (prev.date && row.date && prev.date!==row.date || prev.accountId!==row.accountId ||
          prev.mediaDigest!==row.mediaDigest || prev.image_url!==row.image_url) prev.conflict=true
      if (!prev.date && row.date) prev.date=row.date
      if (row.changed) prev.changed=true
      for (const field of ['start_date','end_date']) if (row[field]) prev[field]=row[field]
      // 同一主帖由指定账号直接发现（weibo-account）又被报道外链（linked-weibo）引用时，
      // 已授权的直接发现入口不被外链覆盖；确实需要换源时带过来源适配字段（如 via），
      // 否则换源后会因缺少 via 被误判正文未授权。
      if (permitted(row,scope.bodies,registry)) {
        const keepDirect=prev.sourceId===WEIBO_ACCOUNT &&
          permitted(prev,scope.bodies,registry) && row.sourceId!==WEIBO_ACCOUNT
        if (keepDirect) {
          if (row.via && !prev.via) prev.via=row.via
        } else {
          prev.sourceId=sourceId
          for (const field of ['via','accountId','account','postId','bodyDigest'])
            if (row[field]!==undefined && (field==='via' || prev[field]===undefined)) prev[field]=row[field]
        }
      }
      duplicates++
      return
    }
    const item={...row,listTitle:title,docId:'d'+(items.length+1),since:prior.get(articleKey(url))?.since??row.since??today}
    delete item.title
    seen.set(identity,item)
    items.push(item)
  }
  const todo=(item,stage,reason)=>({url:item.url,sourceId:item.sourceId,since:item.since,stage,reason,
    listTitle:item.listTitle,date:item.date,accountId:item.accountId,lastFailure:stopped||reason,next:reason})
  let pending=register()
  const used=Object.values(ledger).filter(r=>r.recognition?.batch===batch).length
  let left=Math.max(0,callLimit(config,maxCalls)-used)
  // 新键未命中时按改造前的旧键再查一次，兼容已结算的历史账本。命中返回的是原请求记录里的键，
  // 账本本身只读不写，requestId 与结算信息保持原样可追溯。
  const resolveKey=(source,stage,inputHash,versions,item)=>{
    const fresh=recognitionKey(mode,articleKey(item.url),stage,inputHash,versions,source)
    if (index.has(fresh)) return fresh
    const urlKey=articleKey(item.url)
    // 先查当前栏目的旧键；未命中再看同一发行主体其他普通媒体栏目的历史旧键。
    // 旧键仍由完整 URL、阶段、输入摘要、模型协议和身份字段共同约束，requestId 原样复用。
    const legacyKeys=legacyRecognitionKeys(mode,urlKey,stage,inputHash,versions,source,columnPeers(source))
    const usable=[]
    for (const key of legacyKeys) {
      if (!index.has(key)) continue
      const receipt=ledger[index.get(key)]
      if (receipt?.usage && receipt.object && receipt.recognition?.stage===stage) return key
      usable.push(key)
    }
    return usable.length?usable[0]:fresh
  }
  async function stageRun(stage,group,repair=false) {
    const phase=repair?'recheck':stage
    const due=[],parts=[]
    for (const item of group) {
      const d=docs.get(articleKey(item.url))
      const input=stage==='title'?{title:item.listTitle,date:item.date??null}:bodyInput(d)
      const inputHash=hash(input)
      const reason=repair?item.firstBody.reason||Object.values(item.firstBody.issues).join('、'):undefined
      const focus=repair && repairFocus(d,reason)
      const recheck=focus?reason+'。'+focus:reason
      const key=repair?hash([item.firstBody.key,versions.recheck,...(focus?[recheck]:[])]):
        resolveKey(stage==='body'?d:item,stage,inputHash,versions,item)
      const part={key,input,recheck,docId:item.docId,item,cached:index.has(key),stage,schema:versions.schema}
      item[stage]={key,inputHash}
      parts.push(part)
      if (!part.cached) due.push(part)
    }
    const jobs=[]
    // 1100 输出 token，常规标题每篇预留约 220，长标题保守缩组。正文一次一篇。
    for (let i=0;i<due.length;) {
      const size=stage==='body'?1:due.slice(i,i+5).some(p=>p.input.title.length>100)?2:5
      const job=makeRequest(batch,stage,due.slice(i,i+size),settings)
      // 大量极短句的编号可能使合规字数的正文超出单次预留，不能拖垮其他原稿。
      if (stage==='body' && reserve(job.payload)>200000)
        Object.assign(due[i].item.body,{status:'excluded',reason:'原文编号后超出单次预留，待核'})
      else jobs.push(job)
      i+=size
    }
    if (cacheOnly && jobs.length) stopped||=cacheOnlyStop
    if (!cacheOnly && jobs.length && left && !stopped) {
      const budget=await complete(jobs,true,ledger,{...model,config,clock,day:today,maxCalls:left})
      left-=budget.calls
      calls[stage]+=budget.calls
      if (repair) calls.recheck+=budget.calls
      stopped=budget.stopped
      for (const job of jobs) if (ledger[job.id]) {
        for (const d of job.recognition.documents) index.set(d.key,job.id)
      }
    }
    for (const part of parts) {
      const target=part.item[stage],requestId=index.get(part.key)
      if (target.status==='excluded') continue
      if (!requestId) {
        stopped||='本轮调用次数用尽'
        modelDeferred++
        const resume=/当日剩余/.test(stopped)?'下个上海自然日有额度后重新核读':
          /未结算/.test(stopped)?'先核对未结算请求':'下一获准轮次重新核读'
        Object.assign(target,{status:'deferred',reason:stopped,resume})
        // 只有列表标题的账号帖不留待办：账号页次日仍会列出，采集轮转负责把它读进来。
        if (!(phase==='title' && listOnly(part.item))) remaining.push(todo(part.item,phase,resume))
        continue
      }
      const receipt=ledger[requestId]
      if (receipt.responseHash && receipt.responseHash!==hash(receipt.object??null)) {
        Object.assign(target,{requestId,status:'failed',reason:'缓存响应已变，待核'})
        continue
      }
      const bound=bindResult(receipt,part)
      if (!receipt.usage) {
        stopped='上次请求未结算，暂停付费'
        bound.reason=stopped
        bound.resume='先核对未结算请求'
        remaining.push(todo(part.item,phase,bound.resume))
      } else if (stage==='body') {
        const issue=recheckIssue(bound,part.item,part.input,repair)
        if (issue && bound.results?.length>1) {
          bound.issues=Object.fromEntries(bound.results.map(s=>[s.fragmentId,recheckIssue(bound,part.item,part.input,repair,s)]).filter(([,why])=>why))
          if (!repair) target.needsRecheck=true
        } else if (issue) {
          if (bound.results) {
            bound.partial=bound.results
            delete bound.results
          }
          bound.reason=repair?'二次解析仍待核：'+issue:issue
          if (!repair) target.needsRecheck=true
        }
      }
      Object.assign(target,{requestId,requestBatch:receipt.recognition.batch,sent:!part.cached,
        status:bound.reason?'failed':part.cached?'cached':'recognized',...bound})
    }
  }

  // 首轮和二次解析结束后只补搜一次。复用正式组装判断，单篇独立取证，搜索摘要不送模型。
  const searches=[]
  const compact=s=>s.normalize('NFKC').toLowerCase().replace(/\s/g,'')
  const assembledQueue=()=>assemble(raw,before,null,clock(),{native:true,
    recognition:{batch,version:1,items,excluded,supplement}}).queue
  // 链接只标记从哪条线索找到原文。结清须有当日重读、核验成功的同一场，不能借用另一场的主体。
  function settleWeekly(queue) {
    if (!weekly.size) return
    const verified=Map.groupBy(queue.filter(q=>q.stage==='new' && !q.reason && q.docId),q=>q.url)
    for (const w of weekly.values()) {
      const candidates=(w.urls??[]).flatMap(url=>verified.get(url)??[])
      if (candidates.some(q=>{
        const results=items.find(i=>i.docId===q.docId)?.body?.results
        const scene=results?.find(s=>!q.fragmentId || s.fragmentId===q.fragmentId)
        return scene && [w.brand,w.partner].every(n=>scene.participants.some(p=>compact(p.name)===compact(n)))
      })) weekly.delete(w.url)
    }
  }
  async function searchMissing() {
    const source=registry.get('so-news')
    const enabled=source && scope.titles.includes(source.id) && scope.bodies?.includes(source.id) &&
      (!sourceIds || sourceIds.includes(source.id)) && (mode!=='mock' || !!read)
    if (!enabled && !weekly.size) return
    const queue=assembledQueue()
    settleWeekly(queue)
    const missing=new Set(queue.filter(q=>q.stage==='new' && q.reason).map(q=>articleKey(q.url)))
    const queries=new Map()
    for (const item of enabled?items:[]) {
      const id=articleKey(item.url),d=docs.get(id)
      if (!missing.has(id) || !d || d.withdrawn || d.conflict || d.ended || d.dateConflict ||
          !['recognized','cached','failed'].includes(item.body?.status)) continue
      // 引用校验失败时最多使用已核过的标题实体进行检索，不能用失败响应签发。
      const scenes=item.body.results??item.body.partial??item.firstBody?.partial??item.title.results
      for (const s of scenes??[]) {
        if (s.announcement==='withdrawn' || s.type==='rumor') continue
        if (scenes.length>1 && !queue.some(q=>articleKey(q.url)===id && q.fragmentId===s.fragmentId && q.reason)) continue
        if (!['collab','uncertain'].includes(s.type) || s.events?.some(e=>e.kind==='end' && e.date && e.date<today)) continue
        const names=[...new Set(s.participants.map(p=>p.name))].sort()
        if (names.length<2 || names.some(n=>privateText(n) || !/^[\p{L}\p{N}·&. -]{2,32}$/u.test(n))) continue
        if (names.length===2 && d.digestLeads?.some(l=>names.includes(l.brand) && names.includes(l.partner))) continue
        const query=names.join(' ')+' 联名'
        if (!queries.has(query)) queries.set(query,{names,docIds:[],leads:[]})
        queries.get(query).docIds.push(item.docId)
      }
    }
    // 同一查询沿用缓存和每批上限，未排到的条目在下次优先于已经查过的条目。
    for (const w of [...weekly.values()].sort((a,b)=>(a.lastTried??'').localeCompare(b.lastTried??''))) {
      const names=[w.brand,w.partner].sort()
      if (compact(names[0])===compact(names[1]) || names.some(n=>!/^[\p{L}\p{N}·&.：:’'（）() -]{2,32}$/u.test(n))) {
        w.reason='合作方名称待核'
        continue
      }
      const query=names.join(' ')+' 联名'
      if (!queries.has(query)) queries.set(query,{names,docIds:[],leads:[]})
      const q=queries.get(query),item=items.find(i=>i.url===w.url.split('#')[0])
      if (item && !q.docIds.includes(item.docId)) q.docIds.push(item.docId)
      q.leads.push({n:w.itemNo,pair:w.pair,quote:w.quote,url:w.url})
    }
    for (const [query,{names,docIds,leads=[]}] of queries) {
      const report={query,docIds,urls:[],failures:[],...(leads.length?{leads}:{})}
      searches.push(report)
      if (!enabled) {report.reason='本批未启用 so-news 补搜';continue}
      if (cacheOnly || searches.length>3 || stopped || !left || limit!=null && docs.size>=limit) {
        report.reason=stopped||(cacheOnly?cacheOnlyStop:!left?'调用次数用尽':'本轮补搜或正文限额')
        continue
      }
      let hits
      for (const lead of leads) weekly.get(lead.url).lastTried=today
      try {
        if (searches.length>1) await sleep(delayMs??source.delayMs)
        if (!searchCache.has(query)) searchCache.set(query,Promise.resolve().then(()=>
          (read??publicHtml)(source.urlTemplate.replace('{keyword}',encodeURIComponent(query)))))
        const html=await searchCache.get(query)
        hits=parseSearch(html,source.name,new Date(clock()))
      } catch { report.reason='补搜请求失败';continue }
      for (const hit of hits) {
        const url=hit.url.replace(/^http:/,'https://'),id=articleKey(url)
        if (listed.has(id) || docs.has(id) || !sourceOf(url) || !reportSourceGrade(url) ||
            !adapted({sourceId:source.id,url},registry)) continue
        if (report.urls.length+report.failures.length>=2 || limit!=null && docs.size>=limit) break
        const d=await obtain({url,sourceId:source.id})
        if (!d || d.unavailable || !d.originalMetadata || bodyIssue(d,d,today,clock()) ||
            !names.every(n=>leads.length?compact(d.body).includes(compact(n)):d.body.includes(n)) ||
            /盘点|汇总|合集|周报|转载自|个人投稿/.test(d.title)) {
          report.failures.push({url,reason:d?.failure||'原稿不完整、非单篇或未覆盖合作方'})
          continue
        }
        report.urls.push(url)
        listed.add(id)
        rows.push({url,title:d.title,date:d.date,sourceId:source.id,source:d.source})
      }
      if (!report.urls.length) report.reason='未取得新的适配原文'
    }
  }

  let searched=false
  const retries=[]
  // 账号页每天可见上千行列表，本批真正核读到原文的只是轮转选中的少数。列表行没有当日正文，
  // 先让已取得原文的稿件付费，账号帖按下一档排队；次日列表仍在，采集轮转会继续负责未读到的。
  const listOnly=i=>!!platformFor(registry.get(i.sourceId)) && !docs.has(articleKey(i.url)) && !originals.has(articleKey(i.url))
  // 指定账号微博原帖：免费核读已取得完整正文与发布者身份，不再单独送标题模型，直接进入正文识别。
  const directBody=i=>i.sourceId===WEIBO_ACCOUNT &&
    !!(docs.get(articleKey(i.url))??originals.get(articleKey(i.url))) &&
    !(docs.get(articleKey(i.url))??originals.get(articleKey(i.url)))?.unavailable
  // 品牌账号弱信号列表行没有当日原文时，只有标题结果已在账本缓存（往日已识别过同一列表
  // 标题）才复用；否则本轮跳过标题与正文，待免费原帖核读后按正文识别。标题本身带明确
  // 联名词的行（含「传闻已澄清」这类被词表误伤的澄清稿）不跳过，沿用标题识别与正文排队。
  const listPending=i=>listOnly(i) && !isCollab(i.listTitle) && (()=>{
    const inputHash=hash({title:i.listTitle,date:i.date??null})
    return !index.has(resolveKey(i,'title',inputHash,versions,i))})()
  const rankOf=i=>Math.max(0,priorityOf(i,today).rank-Math.max(0,ageDays(i.since,today)??0)+(listOnly(i)?1:0))
  // 同档先识别标题，再核读本档正文。低优先级标题不能挤占高优先级正文。
  while (pending.length || !searched && (items.length || weekly.size)) {
    if (!pending.length) {
      searched=true
      await searchMissing()
      pending=register()
      continue
    }
    const ordered=orderCandidates(pending,today).sort((a,b)=>rankOf(a)-rankOf(b) || a.since.localeCompare(b.since) ||
      Number(listOnly(a))-Number(listOnly(b)))
    const group=ordered.filter(i=>rankOf(i)===rankOf(ordered[0]) && i.since===ordered[0].since &&
      listOnly(i)===listOnly(ordered[0]))
    for (const item of group) item.priority=priorityOf(item,today)
    // 微博账号原帖已免费核读到完整正文：跳过标题模型直接正文识别，弱标题不占付费额度。
    const direct=group.filter(directBody)
    for (const item of direct) {
      item.title={status:'skipped',reason:'微博原帖已核读，直接识别正文'}
      item.trigger='微博原帖正文'
    }
    // 未核读到原文的品牌列表行只复用已有标题缓存，其余本轮跳过。
    const pending0=group.filter(i=>listPending(i))
    for (const item of pending0) {
      item.title={status:'skipped',reason:'账号列表行，待原帖核读'}
      item.body={status:'skipped',reason:'账号列表行，待原帖核读'}
    }
    // 日期待核且读取失败、或平台账号稿日期待核时不送付费标题模型，也不进入正文识别：
    // 留待核读/复核后按有效日期重判；普通媒体读取成功的日期待核稿维持原待核路径。
    const heldForReview=i=>{
      const d=docs.get(articleKey(i.url))??originals.get(articleKey(i.url))
      if (!(i.dateConflict || d?.dateConflict)) return false
      return !!(platformFor(registry.get(i.sourceId)) || i.sourceId===WEIBO_ACCOUNT || d?.unavailable)
    }
    const pending1=group.filter(i=>!pending0.includes(i) && !directBody(i) && heldForReview(i))
    for (const item of pending1) {
      item.title={status:'skipped',reason:'日期待核或原文未取得，待重核'}
      item.body={status:'skipped',reason:'日期待核或原文未取得，待重核'}
    }
    await stageRun('title',group.filter(i=>!directBody(i) && !pending0.includes(i) && !pending1.includes(i)))
    const bodies=[]
    for (const item of group) item.region??=item.title.results?.[0]?.market
    for (const item of orderCandidates(group,today)) {
      if (pending1.includes(item)) continue
      const skipTitle=directBody(item)
      const result=item.title.results?.[0],title=item.listTitle
      const id=articleKey(item.url),waiting=prior.get(id)
      // 分得清「取得有效正文 / 读取失败 / 本轮没读」：obtain 会把失败稿也写进 docs，
      // 所以不能只看这条在不在 docs 里。上一轮排队读正文的稿件先补读一次再判。
      const stateOf=d=>!d?'absent':d.unavailable?'failed':'ready'
      const current=()=>docs.get(id)??originals.get(id)
      let existing=current(),state=stateOf(existing)
      if (state!=='ready' && waiting?.stage==='body') state=stateOf(existing=await obtain({...item,title})??current())
      // 仅在模型排除合作或失败时找相反线索，供决定是否补读；不能用它认定或否决正文。
      // 正文线索取 isCollab 与准入合作词表的并集：新增口径只放宽拦截，不能让原有线索变窄。
      const clue=(!result || result.type==='non_collab') && (item.existing || item.changed || existing?.brand ||
        item.image_url || existing?.notice || ['digest','qq-weekly'].includes(registry.get(item.sourceId)?.type) ||
        /[?？]/.test(title) || isCollab(title) || inactive(title) || isCollab(existing?.body) ||
        collaboration.test(existing?.body??'') ||
        /官宣(?![^。！？\n]{0,32}出任(?:品牌)?代言人)|联手|携手|联合推出|主题快闪/.test(existing?.body) || inactive(existing?.body))
      // 已付费的坏标题结果仍是失败。若有独立线索，只继续正文，不重发或补签标题。
      // 微博账号原帖已核读正文：跳过标题结论闸门，正文本身就是识别输入。
      if (!skipTitle && (!result && !(item.title.status==='failed' && clue) ||
          result?.type==='non_collab' && !result.needsBody && !clue && !result.participants.length &&
          result.announcement!=='withdrawn')) {
        if (state!=='ready' && waiting?.stage==='body') {
          // 没有当日有效原文时不能结清：读取失败不是「无合作事实」，待办按原等待时间续办。
          item.body={status:'deferred',reason:existing?.failure||'未取得当日原文，待重读',
            resume:'下一轮重新核读原文',carried:true}
          remaining.push(waiting)
        } else item.body={status:'skipped',
          reason:item.body?.reason??(result?'明确无关，无相反线索':'待标题识别完成')}
        continue
      }
      if (!skipTitle) item.trigger=!result?'标题失败，保留独立线索':
        result.type==='non_collab'?'存在相反线索或建议核读':result.type
      const d=await obtain({...item,title})
      const issue=!d?(platformFor(registry.get(item.sourceId))?'账号列表行，待原帖核读':'本轮限读'):
        bodyIssue(d,{...item,title},today,clock())
      if (d) {
        item.version=revision(d)
        // 记录列表标题与详情页标题的差异类别，供日报和后续复核区分正常表达差异与真正冲突。
        item.titleDrift=titleDiff(title,d.title)
        item.origin={sourceId:d.sourceId,source:d.source,accountId:d.accountId,accountName:d.accountName,
          role:item.role,cert:d.cert,mediaDigest:d.mediaDigest,identity:d.identity,via:d.via,
          // 派生原页的编号、署名与正文版本随 origin 一起留痕，证据文件可回指到具体主帖。
          account:d.account,postId:d.postId,accountBiz:d.accountBiz,msgId:d.msgId,bodyDigest:d.bodyDigest,
          titleOrigin:item.titleOrigin,redacted:d.redacted,
          kind:d.notice?'image-only':'article'}
      }
      if (issue || !permitted(item,scope.bodies,registry) || d.sourceId!==item.sourceId && !permitted(d,scope.bodies,registry)) {
        item.body={status:'excluded',reason:issue||'正文未授权，未启用该来源的正文识别',...(!issue?{disabled:true}:{})}
        const previous=prior.get(articleKey(item.url))
        if (!d || d.unavailable) remaining.push(todo(item,'body','下一轮重新核读原文'))
        else if (previous && item.body.disabled) remaining.push(previous)
        continue
      }
      bodies.push(item)
    }
    await stageRun('body',bodies)
    retries.push(...bodies.filter(item=>item.body.needsRecheck))
    const done=new Set(group)
    pending=ordered.filter(i=>!done.has(i)).concat(register())
    if (pending.length) continue
    const retry=retries.splice(0)
    for (const item of retry) item.firstBody=item.body
    if (retry.length) await stageRun('body',retry,true)
    for (const item of retry) {
      const first=item.firstBody
      if (!first.results?.length) continue
      // 同场边界不变才使用补解析结果。额度不足也保留首轮已核场次。
      const next=item.body
      if (next.results?.length!==first.results.length ||
          next.results.some((s,i)=>s.fragmentId!==first.results[i].fragmentId)) {
        item.recheckAttempt=next
        item.body={...first,needsRecheck:false}
        continue
      }
      next.isolated=[...(first.isolated??[]).filter(x=>!first.issues[x.fragmentId]),
        ...(next.isolated??[]).filter(x=>first.issues[x.fragmentId])]
      if (!next.isolated.length) delete next.isolated
      next.results=first.results.map((s,i)=>first.issues[s.fragmentId]?next.results[i]:s)
      next.issues=Object.fromEntries(Object.entries(next.issues??{}).filter(([id])=>first.issues[id]))
    }
  }
  for (const search of searches) for (const lead of search.leads??[]) {
    const w=weekly.get(lead.url)
    if (search.urls.length) w.urls=search.urls
    w.reason=search.reason||'补搜原文尚未核实本场合作'
  }
  if (searches.some(s=>s.leads && s.urls.length)) settleWeekly(assembledQueue())
  for (const search of searches) if (search.reason) for (const docId of search.docIds) {
    const item=items.find(i=>i.docId===docId)
    if (item && !search.leads?.some(l=>l.url===item.url+'#d'+l.n) &&
        !remaining.some(w=>w.url===item.url)) remaining.push(todo(item,'search',search.reason))
  }
  remaining.push(...weekly.values(),...unseen.values())
  // 逐篇的「标题来源未启用」里混着同一篇已被别的入口识别的情况。只有拿到可用正文结果才算已识别，
  // 标题有结果、正文延期或失败的仍算缺口，否则日报会把漏说成已覆盖。
  const bodyDone=new Map()
  for (const registered of items.filter(i=>!i.archived)) {
    if (!['recognized','cached'].includes(registered.body?.status)) continue
    const id=articleKey(registered.url)
    if (!bodyDone.has(id)) bodyDone.set(id,new Set())
    bodyDone.get(id).add(registered.sourceId)
  }
  for (const row of excluded) if (row.reason==='标题来源未启用' &&
      [...bodyDone.get(articleKey(row.url))??[]].some(s=>s!==row.sourceId)) row.alsoRecognized=true
  const bodyGaps=new Map()
  for (const i of items) if (i.body?.disabled) {
    if (!bodyGaps.has(i.sourceId)) bodyGaps.set(i.sourceId,new Set())
    bodyGaps.get(i.sourceId).add(articleKey(i.url))
  }
  const stageKey={titles:'recognition.titles',bodies:'recognition.bodies'}
  const unwired=[]
  for (const [sourceId,urls] of scanned) {
    // stages 只报真正没列入的数组；正文实际来源没授权另计 bodyDisabled，不谎报缺失键。
    const stages=[...(scope.titles.includes(sourceId)?[]:['titles']),
      ...((scope.bodies??[]).includes(sourceId)?[]:['bodies'])]
    if (stages.length || bodyGaps.has(sourceId)) {
      const lost=[...urls].filter(u=>!bodyDone.has(u))
      unwired.push({sourceId,stages,config:stages.map(s=>stageKey[s]).join(', '),listed:urls.size,
        recognizedElsewhere:[...urls].filter(u=>[...bodyDone.get(u)??[]].some(s=>s!==sourceId)).length,
        bodyDisabled:[...(bodyGaps.get(sourceId)??[])].length,
        withBody:lost.filter(u=>docs.get(u)?.body && !docs.get(u).unavailable).length})
    }
  }
  const bySource=[]
  for (const sourceId of new Set([...scans.map(s=>s.id),...inventory.map(t=>t.sourceId)])) {
    const records=inventory.filter(r=>r.sourceId===sourceId),ids=new Set(records.map(r=>r.identity).filter(Boolean))
    const enabled=new Set(records.filter(r=>r.enabled).map(r=>r.identity))
    const group=[...enabled].map(id=>seen.get(id))
    const scan=scans.find(s=>s.id===sourceId)
    const title=stats(group,'title',undefined,ids.size-group.length)
    const failures=scan?.failures??0
    const incomplete=!!(failures || scan?.error || scan?.listed>records.length || scan?.raw && !scan?.listed)
    bySource.push({sourceId,listed:records.length,restricted:records.filter(r=>!r.identity).length,
      missed:ids.size-group.length,title,body:stats(group,'body'),recheck:stats(group,'recheck'),failures,error:scan?.error,incomplete})
  }
  const summary={listed:inventory.length,bySource,searches,unwired,incomplete:bySource.some(s=>s.incomplete),
    archived:items.filter(i=>i.archived).length+excluded.filter(i=>i.reason===archiveReason).length,
    waitingByStage:Object.fromEntries(Object.entries(Object.groupBy(remaining,w=>w.stage)).map(([k,v])=>[k,v.length])),
    waitingUrls:new Set(remaining.map(w=>articleKey(w.url))).size,modelDeferred,
    title:stats(items,'title',calls.title,targets.size-items.length),body:stats(items,'body',calls.body),
    recheck:stats(items,'recheck',calls.recheck),waiting:remaining.length,
    calls:calls.title+calls.body,duplicates,excluded:excluded.length,stopped}
  return {version:1,batch,mode,versions,summary,items,excluded,supplement,waiting:remaining}
}
