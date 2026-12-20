import {verified} from './verified.js'
// 只按原文 URL 关联已核对的节点。end 仅指该节点，final 才代表整场结束。
const scla = 'https://www.scla.com.cn/Cn/Index/pageView/catid/18/id/'
const news = 'https://www.gamersky.com/news/'
const reviewed = {
  [scla+'4882/ip/31.html']: [
    ['2026-11-25','开启预约','Made in Japan Godzilla Telecaster'],
    ['2026-12-04','发售','Made in Japan Godzilla Telecaster']
  ],
  [scla+'4931/ip/18.html']: [
    ['2026-11-17','预约开始','圆谷商店线上先行预约'],
    ['2026-12-13','预约截止','圆谷商店线上先行预约','end'],
    ['2026-12-18','陆续发货','圆谷商店先行预约商品'],
    ['2026-12-25','活动开始','东京巨蛋城新年祭'],
    ['2027-01-03','活动结束','东京巨蛋城新年祭','final']
  ],
  [scla+'4877/ip/24.html']: [['2027-01-20','发售','超级战队主题歌 CD-BOX']],
  [scla+'4892/ip/16.html']: [
    ['2026-12-10','满赠开始','广博满赠，数量有限'],
    ['2027-01-10','满赠截止','仅限满赠活动','end']
  ],
  [scla+'4885/ip/16.html']: [
    ['2026-11-25','预订开始','联动体温计'],
    ['2026-12-14','预订截止','原文标注 15:00','end']
  ],
  [news+'202612/2265891.shtml']: [['2026-12-31','抽奖截止','Xbox 官方 Instagram 限定主机抽奖','end']],
  [news+'202612/2266613.shtml']: [
    ['2026-12-18','巡游开始','上海「幻影猛兽」彩蛋车'],
    ['2026-12-31','巡游结束','上海「幻影猛兽」彩蛋车','final']
  ],
  [news+'202611/2255344.shtml']: [
    ['2026-12-01','活动开始','日本必胜客指定渠道，赠品按门店库存发放'],
    ['2027-01-11','活动结束','日本必胜客联动活动','final']
  ],
  [news+'202612/2258792.shtml']: [
    ['2026-12-02','联动上线','当日维护结束后'],
    ['2026-12-16','联动结束','《鬼武者》游戏联动','final']
  ],
  [news+'202612/2266080.shtml']: [['2027-03-19','纪念版发售','含联动服装的周年纪念版']]
}

export function mergeFields(base,incoming){
  const merged={...base}
  for(const [k,v] of Object.entries(incoming||{})){
    if(v!=null && (typeof v!=='string'||v.trim()) && (!Array.isArray(v)||v.length))merged[k]=v
  }
  return merged
}

// 仅展示已经人工确认且快照没有收录的原文。线上构建会清空本地核验表。
export function verifiedAdditions(items){
  return Object.entries(verified).flatMap(([url,v])=>{
    const x=v.supplement
    if(!x||!v.events.length||!v.events.every(validEvent))return []
    const names=[x.brand,x.ip_name]
    const known=items.some(y=>y.url===url||(
      y.region===x.region&&names.includes(y.brand)&&names.includes(y.ip_name)&&y.brand!==y.ip_name&&
      (y.title===x.title||y.also_urls?.includes(url))&&
      statusFor(y,'').events.some(e=>v.events.some(s=>s.date===e.date&&s.kind===e.kind))))
    return known?[]:[{...x,url}]
  })
}

export function mergeHistory(local, rows) {
  const byUrl = new Map(local.map(x=>[x.url,x]))
  for(const {cloud,local,url,verification,changedAt,dateContext,dateWithdrawn,fetchedAt,dateReports} of rows){
    const key=url||cloud?.url||local.url
    const saved=mergeFields(local,byUrl.get(key))
    const x=mergeFields({...cloud,date:cloud?.pub_date},saved)
    // 明确重算为空时，不能再从历史合并回已被否决的攻略。无本轮字段仍沿用快照。
    if (Array.isArray(byUrl.get(key)?.guide)) {
      x.guide=byUrl.get(key).guide
      x.guideProblem=byUrl.get(key).guideProblem
    }
    if (byUrl.has(key)) x.dateReports=byUrl.get(key).dateReports
    const latest=byUrl.get(key)
    if(Array.isArray(latest?.dateContext)) x.dateContext=latest.dateContext
    if(Array.isArray(dateContext) && !(Date.parse(x.dateContextAt)>Date.parse(fetchedAt))){
      Object.assign(x,{dateContext,dateWithdrawn,dateContextAt:fetchedAt})
    }
    if(dateReports?.length){
      const reports=new Map((x.dateReports||[]).map(r=>[r.url,r]))
      for(const r of dateReports){
        if(!(Date.parse(reports.get(r.url)?.dateContextAt)>Date.parse(r.dateContextAt))) reports.set(r.url,r)
      }
      x.dateReports=[...reports.values()]
      x.also_urls=[...new Set([...(Array.isArray(x.also_urls)?x.also_urls:[]),...reports.keys()])]
    }
    // 不用旧库拆反的实体拼出「IP × IP」，日期也不得跨来源拼接成区间。
    if(!saved.brand && saved.ip_name && (x.brand===saved.ip_name||cloud?.ip_name&&cloud.ip_name!==saved.ip_name))x.brand=''
    if(saved.start_date||saved.end_date){
      x.start_date=saved.start_date
      x.end_date=saved.end_date
      x.date_source=saved.date_source
    }
    if(cloud?.region && saved.region && cloud.region!==saved.region)x.region='unknown'
    if(['start_date','end_date'].some(k=>cloud?.[k] && saved[k] && cloud[k]!==saved[k]))x.historyDateConflict=true
    byUrl.set(key,{...x,url:key,verification,changedAt})
  }
  return [...byUrl.values()].map(x=>x.url===news+'202611/2255344.shtml'?{...x,region:'overseas'}:x)
}

// 授权方标题写明完整年月日和动作，且与采集日期一致，才自动收录单一节点。
function officialTitle(x){
  if(x.historyDateConflict||!x.url?.startsWith(scla)||/预计|原定|暂定|延期|取消|调整|或将|待定|售罄|截止|结束|至|\d+月.*\d+月/.test(x.title))return []
  const match=x.title.match(/(\d{4})年(\d{1,2})月(\d{1,2})日(?:正式)?(开启预约|开启预售|发售|开售)(?=[！!。 ，,]|$)/)
  if(!match)return []
  const [,year,month,day,label]=match
  const date=year+'-'+month.padStart(2,'0')+'-'+day.padStart(2,'0')
  if(x.start_date!==date||!/^标题年月日/.test(x.date_source)||!Number.isFinite(Date.parse(date))||
    new Date(date).toISOString().slice(0,10)!==date)return []
  return [[date,label,'授权方标题明示']]
}

function validSources(e){
  if(e.sources===undefined)return true
  return Array.isArray(e.sources)&&e.sources.length>0&&e.sources.every((s,i)=>
    typeof s?.name==='string'&&s.name.trim()&&typeof s.url==='string'&&/^https:\/\/[^\s]+$/.test(s.url)&&URL.canParse(s.url)&&
    !new URL(s.url).username&&!new URL(s.url).password&&
    (i===0&&s.quote===undefined||typeof s.quote==='string'&&s.quote.trim()))
}

function validEvent(e){
  return e && [e.quote,e.scope,e.label].every(s=>typeof s==='string'&&s.trim())&&/^\d{4}-\d\d-\d\d$/.test(e.date)&&
    Number.isFinite(Date.parse(e.date))&&new Date(e.date).toISOString().startsWith(e.date)&&
    ['start','end','final','pending'].includes(e.kind)&&validSources(e)
}

function evidence(x){
  if(x.cloudId!=null)return x.verification
  if(x.verification?.events?.length===0)return x.verification
  const saved=verified[x.url]
  return saved&&(!x.verification||Date.parse(saved.checkedAt)>Date.parse(x.verification.checkedAt))?saved:x.verification
}

export function needsRecheck(x){
  const v=evidence(x)
  return !!x.changedAt && !(Date.parse(v?.checkedAt)>Date.parse(x.changedAt) &&
    Array.isArray(v.events)&&v.events.every(validEvent))
}

function checkedEvents(x){
  if(needsRecheck(x))return []
  const v=evidence(x)
  if(v&&(!Number.isFinite(Date.parse(v.checkedAt))||!Array.isArray(v.events)))return []
  const fixed=v?v.events.filter(validEvent).map(e=>[e.date,e.label,e.scope,e.kind,e.quote,e.sources]):
    x.cloudId!=null?[]:reviewed[x.url]||officialTitle(x)
  if(x.cloudId!=null||v&&!fixed.length||x.dateConflict||fixed.some(e=>e[3]==='final'))return fixed
  // 不能用自动线索覆盖人工日期。只追加明确不同的波次或尚未记录的独立环节。
  const extra=(x.dateEvidence||[]).filter(validEvent).filter(e=>{
    if(!fixed.length)return true
    const step=e.label.match(/第.{1,2}[波弹批期]|首[波弹批期]|预约|预订|预售|预购|快闪/)?.[0]
    if(!step||e.kind==='pending')return false
    const same=s=>s.replace(/(?:首|第[一1])[波弹批期]/g,'第1波').replace(/第[二2][波弹批期]/g,'第2波')
    return !fixed.some(([d,label,scope,kind='start'])=>kind==='pending'||kind===e.kind&&
      (d===e.date||same(label+scope).includes(same(step))))
  }).map(e=>[e.date,e.label,e.scope,e.kind,e.quote,e.sources,e.basis])
  return [...fixed,...extra]
}

export function statusFor(x,today,records=checkedEvents(x)){
  const timeline=records.map(([date,label,scope,kind='start',quote,sources,basis])=>({
    date,label,scope,quote,sources,basis,kind:kind==='final'?'end':kind,final:kind==='final'
  })).sort((a,b)=>a.date.localeCompare(b.date))
  const events=timeline.filter(e=>e.kind!=='pending')
  const next=events.find(e=>e.date>=today)
  const last=events.at(-1)
  const ended=!!last?.final && last.date<today
  const ref=[x.reportedOn || x.date,last?.date].filter(Boolean).sort().at(-1)
  const old=!!ref && (Date.parse(today)-Date.parse(ref))/86400000>45
  const short=d=>d.slice(d.slice(0,4)===today.slice(0,4)?5:0).replaceAll('-','.')
  const focus=next||last
  // 整场上线和局部活动分开。卡片保留上线日，日历及详情仍突出最近的实际节点。
  if (!ended && x.campaignLaunch && today>=x.campaignLaunch &&
      events.some(e=>e.kind==='start' && e.date===x.campaignLaunch)) {
    const wave=events.find(e=>e.kind==='start' && e.date===x.purchase?.date && e.label===x.purchase?.label)
    const waveCaption=wave ? (wave.date===today?'今日':short(wave.date))+' '+wave.label : ''
    const text=today===x.campaignLaunch?'今日上线':short(x.campaignLaunch)+' 已上线'
    return {events,timeline,next,ended,old,text,waveCaption}
  }
  const text=focus?(focus.date===today?'今日':short(focus.date))+' '+focus.label:
    x.reportedOn?short(x.reportedOn)+' 官宣':
    x.date?short(x.date)+(/周刊.*上线日/.test(x.date_source)?' 周刊标注上线':' 报道'):x.source
  return {events,timeline,next,ended,old,text}
}
