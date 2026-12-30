import { validGuideFact, validPurchase, placeholderIp } from './info.js'
import { statusFor } from './status.js'
import { verified } from './verified.js'

// 按出版方而非频道计数。门户、自媒体、搜索摘要和单纯的 also_urls 不参与自动确证。
const publishers = new Map([
  ['socialbeta.com', 'SocialBeta'], ['nowre.com', 'NOWRE'], ['www.yystv.cn', '游研社'],
  ['www.scla.com.cn', '新创华'],
  ...['www', 'ol', 'shouyou'].map(sub => [sub + '.gamersky.com', '游民星空'])
])
const uncertain = /传闻|谣言|爆料|疑似|网传|据传|预计|预估|或将|可能|暂定|待定|原定|延期|推迟|调整|改期|变更|取消|更正|辟谣|否认|未定(?!事件簿)|未(?:确认|官宣|公布)|尚未|暂未|未经|未.{0,8}证实|不实|为假|不准确|猜测|推测|待证实|有望|去年|明年|往年|回顾|[？?]|以.{0,12}(?:通知|消息|公告|时间)为准/
const copy = /转载|转自|转引|来源[：:]|据.{1,12}(?:报道|消息称)|编译自|供稿|通稿|援引|摘自/
const compact = s => String(s || '').normalize('NFKC').toLowerCase().replace(/\s/g,'')
const norm = s => compact(s).replace(/[\p{P}\p{S}]/gu,'')
const retracted = /撤回|撤销|撤稿|取消|更正|辟谣|否认|作废|下架|叫停|原定|延期|推迟|改期|变更|延后|调整为|已中止|不再(?:发售|上线|推出|举办)|日期有误/
const wavePattern = /(?:第[一二三四五六七八九十\d]+|首)[波弹批期]/
const waveId = value => value.replace(/(?:首|第[一1])[波弹批期]/g,'第1波').replace(/第[二2][波弹批期]/g,'第2波')
const productPattern = /套餐|礼盒|套装|鞋款|服饰|徽章|挂件|立牌|联名杯|手机壳|充电线|玩偶|盲盒|手办|毛绒|键盘|手柄|卡牌|联名饮品|冰箱贴|贴纸|保温杯|马克杯|耳机|鼠标|腕表|背包|帽子|卫衣|短袖|玩具|香水|联名卡/g
const variantPattern = /「[^」]{2,30}」|“[^”]{2,30}”|[a-z0-9一二三四五六七八九十]+(?:款|号机)|[单双]杯套餐|[红黄蓝黑白绿紫粉]色(?:款|版)?|经典款|限定款|豪华款|普通款/g
const datePattern = /(?<!\d)(?:(\d{4})年)?(\d{1,2})月(\d{1,2})日/g
const only = (s, re) => [...new Set(s.match(re))].sort().join(' · ')
const rawText = body => typeof body === 'string' ? body : body?.text || ''
const hasPair = (s, x) => s.includes(compact(x.brand)) && s.includes(compact(x.ip_name)) && /联名|联动|合作|携手|×/.test(s)
const validDate = d => /^\d{4}-\d\d-\d\d$/.test(d) && Number.isFinite(Date.parse(d)) && new Date(d).toISOString().startsWith(d)
const official = (s, x) => /官方(?:正式)?(?:宣布|公布|确认|官宣|消息|公告|表示)|据官方(?:透露|介绍)|正式官宣联[名动]/.test(s) ||
  [x.brand,x.ip_name].some(name => ['官宣','宣布','正式宣布'].some(v => s.includes(compact(name) + v)))

export function dateWithdrawn(x,body) {
  return retracted.test(compact(x.title + ' ' + rawText(body)))
}

// 只使用较新的原文；同一时间优先保留已核过的上下文，包括明确清空。
function currentBody(x, bodies) {
  const body = bodies?.[x.url]
  if (Array.isArray(x.dateContext) && x.dateContextAt && typeof body?.at === 'string' &&
      Date.parse(x.dateContextAt) >= Date.parse(body.at)) return
  return body
}

// 只保留有合作双方归属的连续原文。一般只看相邻句，授权方的商品规格表可跨过短行。
// 明确返回 [] 可覆盖旧的正文摘录，避免撤回后从旧攻略再次采信。
export function pickDateContext(x,body) {
  const raw = rawText(body), date = x.date || x.pub_date
  if (!raw || !validDate(date) || !x.brand || !x.ip_name || !URL.canParse(x.url) || /#d\d+$/.test(x.url)) return []
  const article = compact(x.title + ' ' + raw).replace(/未经(?:授权|允许)禁止转载/g,'')
  if (dateWithdrawn(x,raw) || uncertain.test(article) || copy.test(article)) return []
  const table = new URL(x.url).hostname === 'www.scla.com.cn'
  const result = []
  let lead = null, spacing = 0
  for (const match of raw.matchAll(/[^。；;！!\n]+[。；;！!\n]*/g)) {
    const line = compact(match[0])
    if (!line) continue
    if (hasPair(line,x)) {
      lead = match.index
      spacing = 0
    } else if (lead !== null) {
      // 跨活动、新主体，或非指向性日期均不借用前句的官宣。
      const continuation = /^(?:其中,)?(?:第.{1,2}[波弹批期]|首[波弹批期]|(?:本次|此次|该|本)?(?:联名|联动)?(?:套餐|系列|活动|周边|礼盒|新品|快闪|预售|预购|预约|预订)|截至|截止|(?:\d{4}年)?\d+月)/.test(line)
      if (/另[一有]|此外|其他|与此同时|此前|上次|联名官宣|分别与|×|携手|官宣|宣布|《[^》]+》/.test(line) ||
          ++spacing > (table ? 5 : 3) || !table && !continuation) lead = null
    }
    if (lead === null || !/\d+月\d+日/.test(line)) continue
    const text = raw.slice(lead,match.index+match[0].length).trim().replace(/\s+/g,' ')
    if (text.length <= 360) {
      if (result.at(-1) && text.startsWith(result.at(-1).text)) result.pop()
      result.push({url:x.url,date,text,source:'正文',...(typeof body?.at==='string' && {at:body.at})})
    }
    if (!wavePattern.test(line) && !/预约|预售|预订|预购|快闪/.test(line)) lead = null
  }
  return result
}

function dayOf(y,m,d,pub) {
  const date = (y || pub.slice(0,4))+'-'+m.padStart(2,'0')+'-'+d.padStart(2,'0')
  return validDate(date) && (y || Math.abs(Date.parse(date)-Date.parse(pub)) <= 90*86400000) ? date : null
}

// 节点只采用带动作的明确日期。局部活动截止不是整场结束。
function actions(text,pub) {
  const matches = [...text.matchAll(datePattern)]
  if (!matches.length || matches.length > 4) return []
  const sections = text.split(/[;；。!！]/).filter(s=>/\d+月\d+日/.test(s))
  if (sections.length>1 && sections.some(s=>/日(?:至|到|[-~—–])/.test(s))) {
    return sections.flatMap(s=>actions(s,pub))
  }
  const range = text.match(/(?:(\d{4})年)?(\d{1,2})月(\d{1,2})日(?:\d{1,2}:\d{2})?(?:至|到|[-~—–])(?:(\d{4})年)?(?:(\d{1,2})月)?(\d{1,2})日/)
  if (range) {
    const [,y,m,d,y2,m2,d2] = range
    const start = dayOf(y,m,d,pub)
    // 明确的 12 月至次年 1 月区间。单个无年份的月日仍按原有窗口核对。
    const endYear = y2 || (start && +m===12 && +m2===1 ? String(+start.slice(0,4)+1) : y)
    const end = dayOf(endYear,m2||m,d2,pub)
    const targets = new Set(text.match(/快闪|预售|预订|预约|预购/g))
    const [target] = targets
    if (!start || !end || start >= end || targets.size!==1 || matches.length !== (m2 ? 2 : 1) ||
        /发货|配送|领取|抽取|收货|兑换|游戏内/.test(text)) return []
    return [{date:start,label:target+'开始',kind:'start'},{date:end,label:target+'截止',kind:'end'}]
  }
  const parts = matches.length===1 ? [text] : text.split(/[;；。!！]|,(?=(?:第.{1,2}[波弹批期]|(?:预约|预售|快闪)?截[止至][到至]?)?(?:\d{4}年)?\d+月)/)
  if (parts.some(p=>(p.match(datePattern)||[]).length>1)) return []
  const result = []
  for (const part of parts) {
    const m = [...part.matchAll(datePattern)][0]
    if (!m) continue
    const date = dayOf(m[1],m[2],m[3],pub)
    if (!date) return []
    const before = part.slice(0,m.index)
    const after = part.slice(m.index+m[0].length).replace(/^(?:起)?[,，]?(?:\d{1,2}:\d{2})?/,'')
    const wave = part.match(wavePattern)?.[0] || ''
    const target = part.match(/快闪|预售|预订|预约|预购/)?.[0] ||
      ((/^(?:截止|截至)/.test(before) || /^(?:截止|结束)/.test(after)) && text.match(/快闪|预售|预订|预约|预购/)?.[0])
    let label
    if (target && (/(?:截止|截至|结束)(?:时间)?[:为到至]*$/.test(before) || /^(?:预售|预约|预购|预订|快闪)?(?:截止|结束)/.test(after))) label=target+'截止'
    else if (/快闪(?:店|活动|空间)?(?:开业|开幕|启动|开始|登陆|开启)|开启.{0,12}快闪/.test(after) ||
      /快闪(?:店|活动|空间)?(?:将于|于)?$/.test(before) && /^(?:开业|开幕|启动|开始|登陆|开启)/.test(after)) label='快闪开始'
    else if (target && /(?:预售|预订|预约|预购)(?:开始)?时间[:为]*$/.test(before)) label=target+'开始'
    else if (target && /(?:预售|预订|预约|预购)(?:将于|于)?$/.test(before) && /^(?:正式)?(?:开始|开启)/.test(after)) label=target+'开始'
    else if (/(?:发售|开售)时间[:为]*$/.test(before)) label='开售'
    else {
      const action = after.replace(/^(?:(?:第[一二三四五六七八九十\d]+|首)[波弹批期])?(?:联名周边|联名套餐|联[动名]活动|该系列|本次联名)?(?:中国大陆地区门店)?(?:全国)?(?:正式|准时|限量|陆续)?/,'')
      const verb = action.match(/^(开启(?:预约|预售|预购|预订)|(?:预约|预售|预购|预订)(?:开始|开启)|开售|开卖|发售|上线|上新|开放购买|活动截止|开启(?=$|[!！,。]|联名活动|联动活动))/)?.[1]
      if (/预约|预购|预售|预订/.test(verb)) label=verb.replace(/开始|开启/g,'')+'开始'
      else if (/开售|开卖|发售|开放购买/.test(verb)) label='开售'
      else if (verb) label=verb
      else if (/^将与.{1,40}推出联[名动]合作,同步上线/.test(after)) label='联动上线'
      else if (/^(?:.{1,24}与.{1,38}的)?(?:主题)?联[名动](?:活动)?(?:第.{1,2}[弹波])?正式上线/.test(after)) label='联动上线'
    }
    if (label) result.push({date,label:wave+label,wave,kind:label.endsWith('截止')?'end':'start'})
  }
  return result
}

function claims(report,body) {
  if (!URL.canParse(report.url) || report.changedAt || report.error || report.dateWithdrawn || report.historyDateConflict ||
      report.verification?.events?.length===0 || report.cloudId!=null || /#d\d+$/.test(report.url)) return []
  const u = new URL(report.url)
  const name = publishers.get(u.hostname)
  if (!name || u.protocol !== 'https:' || u.username || u.password || u.port || u.pathname === '/') return []
  const {brand, ip_name:ip, region, title, url} = report
  const date = report.date || report.pub_date
  if (!validDate(date) || !brand || !ip || placeholderIp(ip) || norm(brand)===norm(ip) || !['cn','overseas'].includes(region)) return []
  const context = body === undefined ? report.dateContext : pickDateContext(report,body)
  const facts = context === undefined ?
    (Array.isArray(report.guide) ? report.guide.filter(g=>validGuideFact(report,g) && g.source==='正文') : []) :
    (Array.isArray(context) ? context.filter(g=>g?.url===url && g.date===date && g.source==='正文' &&
      typeof g.text==='string' && g.text.length<=360) : [])
  const article = compact([title,...facts.map(f=>f.text)].join(' '))
  if (uncertain.test(article) || copy.test(article) || retracted.test(article)) return []
  const results = []
  for (const f of facts) {
    const text = compact(f.text)
    if (/同期|开售的是|发布会|上线的是|正式上线的消息|报道时间/.test(text) ||
        text.split(/[,。!；;]/).some(s=>/与[^「」]{1,20}联[动名]|×/.test(s) && !hasPair(s,report))) continue
    if (!hasPair(text,report) || /版本|资料片|游戏本体|上映|抽奖|抽选|售罄|不参与|前后|直播|倒计时|预告片|宣传片|预热视频|发文日|报道日|开售消息|预售登记|采访|猜想|希望|假如|如果|无关|另外|另一|同日其他|另有|同期推出|此外|与此同时|此前|另行通知/.test(text)) continue
    const market = only(compact(title)+' '+text,/中国大陆|日本|美国|港澳台|香港|澳门|台湾|韩国|海外|全球|上海|北京|广州|深圳|杭州|成都|武汉|东京|大阪|首尔/g)
    if (region==='cn' && /日本|美国|港澳台|香港|澳门|台湾|韩国|海外|东京|大阪|首尔/.test(market) ||
        region==='overseas' && /中国大陆|上海|北京|广州|深圳|杭州|成都|武汉/.test(market)) continue
    const product = only(text,productPattern)
    const variant = only(compact(title)+text,variantPattern)
    const channel = only(text,/全国|线上|线下|门店|官网|小程序|京东|天猫|快闪/g)
    const scope = [market,channel,product].filter(Boolean).join(' · ')
    const stated = official(text,report)
    const source = {name,url,quote:f.text}
    for (const {date:when,kind,wave='',label} of actions(text,date)) {
      const key = [norm(brand),norm(ip),region,when.slice(0,4),scope,norm(report.product),variant,waveId(label)].join('|')
      results.push({key,date:when,label,kind,scope:scope || '联名活动',wave,product,market,channel,variant,
        stated,official:name==='新创华',source})
    }
  }
  return results
}

function compatible(a,b) {
  const title = r => norm(r.title).replace(norm(r.brand),'').replace(norm(r.ip_name),'')
    .replace(/联名|联动|合作|官宣|上线|开售|发售|正式|将于|活动|新品|周边|系列|\d+月\d+日/g,'')
  const x=title(a.report), y=title(b.report)
  if (x===y) return !!(x || a.wave || a.report.product || a.product)
  // 异题只在有具体同款证据时互证，不能仅凭双方相同。
  const goods = c => only(compact(c.report.title),productPattern)
  if (goods(a)!==goods(b) || !a.product) return false
  return !!(a.variant || a.report.product || x.includes(a.product) && y.includes(a.product))
}

function independent(a,b) {
  if (a.source.name===b.source.name || !compatible(a,b)) return false
  const prose = s => norm(s).replace(/正式|将于|准时/g,'').replace(/开卖|发售|开放购买/g,'开售')
  const x=prose(a.source.quote), y=prose(b.source.quote)
  return !x.includes(y) && !y.includes(x)
}

// 只借用有完整归属的一句。日期相同、同名或 also_urls 命中本身都不能证明同款。
function relatedFacts(x, reports, events, bodies) {
  const result = []
  const primary = claims(x,currentBody(x,bodies))
  // 比较完整发售句，保留没有收进词表的城市、店名、型号和口味。
  const sentence=s=>compact(s).replace(/官方(?:宣布|公布|确认)|将于|正式/g,'').replace(/发售|开卖/g,'开售').replace(/[。!]$/,'')
  for (const r of reports) {
    if (r.brand!==x.brand || r.ip_name!==x.ip_name || r.region!==x.region ||
        norm(r.product)!==norm(x.product) || !Array.isArray(r.guide) ||
        !Number.isFinite(Date.parse(r.dateContextAt))) continue
    for (const c of claims(r,currentBody(r,bodies))) {
      if (c.kind!=='start' || !c.product || !(c.wave || c.variant || r.product) ||
          !events.some(e=>e.kind==='start' && e.date===c.date && waveId(e.label)===waveId(c.label))) continue
      const same = primary.some(p=>p.date===c.date && p.label===c.label && p.market===c.market &&
        p.product===c.product && p.variant===c.variant && (!p.channel || p.channel===c.channel) &&
        compatible({...p,report:x},{...c,report:r}) &&
        sentence(c.source.quote).startsWith(sentence(p.source.quote)+','))
      if (!same) continue
      for (const f of r.guide) {
        if (!validGuideFact(r,f) || c.source.quote.replace(/。$/,'')!==f.text || actions(compact(f.text),f.date).length!==1 ||
            !f.fields.some(k=>!['商品','活动时间'].includes(k)) || !hasPair(compact(f.text),r) ||
            result.some(a=>a.text===f.text) || x.guide?.some?.(a=>a?.text===f.text)) continue
        result.push({...f,source:c.source.name,quote:f.text,checkedAt:r.dateContextAt,linked:true,eventDate:c.date,eventLabel:c.label})
      }
    }
  }
  // 同款多份标价或权益不一致时保留原报道，交人工核对。
  for (const field of ['价格','赠品','限定','款式']) {
    if (result.some(f=>f.fields.includes(field)) &&
        (result.filter(f=>f.fields.includes(field)).length>1 || x.guide?.some?.(f=>f?.fields?.includes(field)))) return []
  }
  return result
}

// 只在本地预览及审计中使用，补证不进原文 guide、日期推断或发布数据。
export function applyGuideEvidence(items,{bodies,reviewed=true}={}) {
  const byUrl=new Map(items.map(x=>[x.url,x]))
  return items.map(x=>{
    const owner=byUrl.get(x.relatedEvent?.url)||x
    const empty={...x,purchase:undefined,relatedGuide:[]}
    if ([x,owner].some(r=>r.cloudId!=null || r.changedAt || r.dateWithdrawn || r.dateConflict ||
        r.verification?.events?.length===0 || r.guideProblem || dateWithdrawn(r,currentBody(r,bodies)))) return empty
    const events=statusFor(owner,'').events
    const v=verified[owner.url], note=reviewed && v?.purchase
    if (note) {
      if (!validPurchase(note)) return {...empty,guideProblem:'攻略证据不全'}
      const {brand,ip_name,region,title,product}=owner
      const same = (brand||'')===note.brand && ip_name===note.ip && region===note.region && title===note.title &&
        (product||'')===(note.product||'') && (x===owner || (v.relatedUrl===x.url && x.title===note.relatedTitle &&
        x.brand===brand && x.ip_name===ip_name && x.region===region && !x.product))
      const sale=e=>e.date===note.date && e.label===note.label && e.kind==='start'
      const original=v.events.find(sale)
      if (!same || !original || !events.some(e=>sale(e) && e.scope===original.scope)) return empty
      const reports=[...(owner.dateReports||[]),...(x===owner?[]:x.dateReports||[])]
      if (note.sources.some(s=>[...reports,byUrl.get(s.url)].some(r=>r?.url===s.url &&
          (r.error || r.changedAt || r.dateWithdrawn || r.verification?.events?.length===0)))) return empty
      return {...empty,purchase:note}
    }
    if (x!==owner || !events.length || !Array.isArray(x.also_urls) || !Array.isArray(x.dateReports)) return empty
    const reports=x.dateReports.filter(r=>r && x.also_urls.includes(r.url) && !byUrl.has(r.url))
    return {...empty,relatedGuide:relatedFacts(x,reports,events,bodies)}
  })
}

export function applyDateEvidence(items,{bodies}={}) {
  const rows = items.map(x => ({...x, relatedEvent:undefined, dateEvidence:[], dateConflict:!!x.historyDateConflict}))
  const byUrl = new Map(rows.map(x=>[x.url,x]))
  const groups = new Map()
  for (const x of rows) {
    if (x.cloudId!=null || x.changedAt || x.dateConflict || x.verification?.events?.length===0) continue
    const extra = Array.isArray(x.dateReports) ? x.dateReports : []
    const reports = [x,...extra.filter(r=>r && Array.isArray(x.also_urls) && x.also_urls.includes(r.url) &&
      !byUrl.has(r.url) && r.brand===x.brand && r.ip_name===x.ip_name && r.region===x.region &&
      (!x.product || !r.product || norm(x.product)===norm(r.product)))]
    if (reports.some(r=>r.dateWithdrawn || dateWithdrawn(r,currentBody(r,bodies)))) {
      x.dateConflict=true
      continue
    }
    const primary = claims(x,currentBody(x,bodies))
    const known = statusFor(x,'').timeline
    for (const report of reports) for (const c of report===x ? primary : claims(report,currentBody(report,bodies))) {
      if (known.some(e=>e.date===c.date && e.kind===c.kind)) continue
      if (report!==x && !primary.some(p=>p.key===c.key)) {
        // 追加同场新波次须有原文、原活动及明确波次，不能把同组合的另一款自动挂到这里。
        if (!c.wave) continue
        const differentWave = label => wavePattern.test(label) && !waveId(label).includes(waveId(c.wave))
        const sameActivity = primary.some(p=>differentWave(p.wave) && p.market===c.market &&
          p.product===c.product && p.channel===c.channel && p.variant===c.variant)
        if (!sameActivity && (primary.length || !known.some(e=>differentWave(e.label+e.scope) &&
            only(compact(x.title+e.scope+e.quote),variantPattern)===c.variant &&
            only(compact(x.title+e.scope+e.quote),productPattern)===c.product))) continue
      }
      if (!groups.has(c.key)) groups.set(c.key,[])
      groups.get(c.key).push({...c,report,owner:x})
    }
  }
  for (const group of groups.values()) {
    const {date,kind,wave} = group[0]
    if (group.some(c => {
      const x=c.owner
      const raw=kind==='end' ? x.end_date : x.start_date
      return date!==c.date || (raw && raw!==date && !wave && !/推断|相对/.test(x.date_source)) ||
        (kind==='start' && x.end_date && date>x.end_date) || (kind==='end' && x.start_date && date<x.start_date)
    })) {
      for (const c of group) c.owner.dateConflict=true
      continue
    }
    const proof = group.find(c=>c.official) || group.find(c=>c.stated) || group.find(c=>group.some(d=>independent(c,d)))
    if (!proof) {
      for (const c of group) {
        if (c.owner.dateEvidence.some(e=>e.date===date&&e.label===c.label)) continue
        c.owner.dateEvidence.push({date,kind:'pending',label:c.label,scope:c.scope,quote:c.source.quote,sources:[c.source]})
      }
      continue
    }
    const sources=[proof.source]
    const basis=proof.official?'授权方公告':proof.stated?'媒体转述官方':'两家媒体交叉核实'
    if (!proof.official && !proof.stated) sources.push(group.find(d=>independent(proof,d)).source)
    proof.owner.dateEvidence.push({date,kind,label:proof.label,scope:proof.scope,quote:proof.source.quote,basis,sources})
  }
  for (const x of rows) if (x.dateConflict) x.dateEvidence=[]
  // 经逐条确认的同场报道共用详情时间线。日历和统计仍然只计主报道一次。
  for(const x of rows) {
    const other=byUrl.get(verified[x.url]?.relatedUrl)
    if(!other || other.verification || [x,other].some(r=>r.cloudId!=null||r.dateConflict||r.changedAt||r.dateWithdrawn) ||
      x.brand!==other.brand || x.ip_name!==other.ip_name || x.region!==other.region || statusFor(other,'').timeline.length)continue
    const events=statusFor(x,'').events
    if(events.some(e=>e.date===other.start_date && e.kind==='start'))
      other.relatedEvent={url:x.url,dates:events.map(e=>e.date)}
  }
  return rows
}

// 仅展示近期有正文确证、明确官宣且仍待定档的预告。无日期的条目不占任何一天。
export function announcedWithoutDate(x,today) {
  const age = (Date.parse(today)-Date.parse(x.date))/86400000
  const base = age>=0 && age<=30 && x.phase==='upcoming' && !x.start_date && !x.end_date &&
    !x.pending && !x.dateConflict && !x.status.timeline.length && x.brand && x.ip_name &&
    x.collab_type!=='licensing' && !uncertain.test(x.title)
  if (!base) return false
  // 云端新流水线只在已核官宣、正文确证且尚未定档时写入 phase=upcoming；旧静态数据仍须正文确证与明确官宣标题。
  if (x.cloudId != null) return x.verify?.pass !== false
  return x.verify?.pass===true && /官宣|正式宣布/.test(x.title)
}
