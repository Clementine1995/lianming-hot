import assert from 'node:assert/strict'
import { applyDateEvidence, announcedWithoutDate, pickDateContext, dateWithdrawn } from '../guide/date-evidence.js'
import { statusFor, mergeHistory } from '../guide/status.js'
import { extractGuide } from '../src/guide.js'

const today = '2026-12-13'
function article(text, domain='socialbeta.com', overrides={}) {
  const record = {url:'https://'+domain+'/news/123', title:'晴天 × 星星 联名套餐',
    brand:'晴天', ip_name:'星星', region:'cn', date:today, ...overrides}
  record.guide = extractGuide(record,text)
  return record
}
const events = (...items) => applyDateEvidence(items).flatMap(x=>statusFor(x,today).events)
const quoted = '晴天官方宣布与星星联名，套餐将于12月16日正式开售'
const official = article(quoted)
assert.equal(events(official)[0].basis,'媒体转述官方')
assert.equal(events(official)[0].sources[0].url,official.url)
const wave = article('晴天官方宣布与星星联名，12月21日第二弹联名周边准时上线')
assert.equal(events(wave)[0].label,'第二弹上线')
assert.deepEqual(events(...mergeHistory([{...official,start_date:'2026-12-16'}],
  [{url:official.url,cloud:{start_date:'2026-12-17'}}])),[])
const body = '晴天与星星联名套餐将于12月16日正式开售'
assert.equal(events(article(body,'www.scla.com.cn'))[0].basis,'授权方公告')
const first = article(body)
assert.equal(statusFor(applyDateEvidence([first])[0],today).timeline[0].kind,'pending')
const teaser={...first,title:'晴天官宣联动星星',phase:'upcoming',status:{timeline:[]},verify:{pass:true}}
assert.ok(announcedWithoutDate(teaser,today))
for (const extra of [{pending:true},{verify:{}},{date:'2026-10-23'},{start_date:today},{title:'疑似官宣联动'}]) {
  assert.ok(!announcedWithoutDate({...teaser,...extra},today))
}
// 云端新流水线：已核官宣且未定档由后端写 phase=upcoming，不再依赖旧静态数据的 verify 字段。
const cloudTeaser={...teaser,cloudId:656,brand:'王者荣耀',ip_name:'喜羊羊与灰太狼',
  title:'国民手游《王者荣耀》联动国民级IP！喜羊羊实机首曝',collab_type:'collab',verify:undefined}
assert.ok(announcedWithoutDate(cloudTeaser,today))
for (const extra of [{pending:true},{phase:null},{date:'2026-10-23'},{start_date:today},{brand:''},{ip_name:''},
  {collab_type:'licensing'},{verify:{pass:false}},{status:{timeline:[{date:today}]}},{title:'网传联动'}]) {
  assert.ok(!announcedWithoutDate({...cloudTeaser,...extra},today),JSON.stringify(extra))
}
const second = article('星星×晴天联名套餐，12月16日发售','www.gamersky.com')
const both = events(first,second)
assert.equal(both.length,1)
assert.equal(both[0].basis,'两家媒体交叉核实')
assert.deepEqual(both[0].sources.map(s=>s.url),[first.url,second.url])
assert.deepEqual(events({...first,also_urls:[second.url]}),[])
const combined = {...first,also_urls:[second.url],dateReports:[second]}
assert.equal(events(combined).length,1)
assert.deepEqual(events(...mergeHistory([first],[{url:first.url,local:combined}])),[])
assert.deepEqual(events(combined,{...second,changedAt:today}),[])
assert.deepEqual(events({...combined,dateReports:[{...second,changedAt:today}]}),[])
assert.deepEqual(events(first,{...second,product:'另一份套餐'}),[])
assert.deepEqual(events(first,{...second,region:'overseas'}),[])
assert.deepEqual(events(first,article(body,'nowre.com')),[])
assert.deepEqual(events(first,article('转载自某媒体，星星×晴天联名套餐12月16日开售','nowre.com')),[])
assert.deepEqual(events(first,article(body.replace('套餐','第二波套餐'),'nowre.com')),[])
assert.deepEqual(events(first,article(body.replace('套餐','周边'),'nowre.com')),[])
assert.deepEqual(events(first,article(body.replace('开售','开启预约'),'nowre.com')),[])
assert.deepEqual(events(first,article(body.replace('12月','2027年12月'),'nowre.com')),[])
assert.deepEqual(events(second,article(body,'shouyou.gamersky.com')),[])
assert.deepEqual(events(article(body.replace('套餐','手机壳')),article(body.replace('套餐','充电线'),'nowre.com')),[])
const later = article(body.replace('16日','17日'),'nowre.com')
const disputed = applyDateEvidence([first,second,later])
assert.ok(disputed.every(x=>x.dateConflict && !statusFor(x,today).events.length))
assert.deepEqual(events(official,later),[])
assert.deepEqual(events({...official,start_date:'2026-12-19'}),[])
assert.deepEqual(events({...official,verification:{checkedAt:today,events:[]}}),[])
assert.deepEqual(events({...official,changedAt:today}),[])
assert.deepEqual(events({...official,cloudId:1}),[])
assert.deepEqual(events({...official,guide:[{...official.guide[0],url:second.url}]}),[])
assert.deepEqual(events({...first,start_date:today,date_source:'发文日推断'}),[])
assert.deepEqual(events(article(quoted,'socialbeta.com.example.org')),[])
assert.deepEqual(events(article(quoted.replace('12月16日','2月30日'))),[])
for (const s of ['暂未得到证实','仅为谣言','的消息为假','只是猜测','延期','取消','或将改期','预计','？']) {
  assert.deepEqual(events(article(quoted+s)),[],s)
}
for (const s of ['开启直播','开启倒计时','开启抽选报名','上线预告片','开启游戏本体','上线台湾地区']) {
  assert.deepEqual(events(article(quoted.replace('开售',s))),[],s)
}
assert.deepEqual(events(article('晴天与星星联动，官方宣布二周年版本于12月16日正式上线')),[])
assert.deepEqual(events(article('晴天与星星联动，周边价格12元，本文发表于12月16日')),[])

const fromBody = (text, item=official) => applyDateEvidence([item],{bodies:{[item.url]:{text,at:today}}})[0]
const dates = x => statusFor(x,today).events.map(e=>[e.date,e.label,e.kind])
assert.deepEqual(dates(fromBody('晴天官方宣布与星星联名，12月18日至1月3日开启快闪店。')),
  [['2026-12-18','快闪开始','start'],['2027-01-03','快闪截止','end']])
const intro = '晴天官方宣布与星星联名。'
const waves = intro+'第一波套餐于12月16日开售。第二波套餐于12月21日开售。'
const context = pickDateContext(official,{text:waves,at:today})
assert.equal(context[0].at,today)
assert.equal(context[0].text,waves)
const two = [['2026-12-16','第一波开售','start'],['2026-12-21','第二波开售','start']]
assert.deepEqual(dates(fromBody(waves)),two)
assert.deepEqual(dates(applyDateEvidence([{...official,dateContext:context}])[0]),two)
assert.ok(!('at' in pickDateContext(official,waves)[0]))
const stored = {...official,dateContext:context,dateContextAt:today}
assert.deepEqual(dates(fromBody('公告撤回',stored)),two)
assert.deepEqual(dates(fromBody('公告撤回',{...stored,dateContextAt:'2026-12-14'})),two)
assert.deepEqual(dates(fromBody('公告撤回',{...stored,dateContextAt:'2026-12-12'})),[])
assert.deepEqual(dates(fromBody(waves,{...stored,dateContext:[]})),[])
assert.deepEqual(events({...official,dateContext:[]}),[])
assert.deepEqual(events({...official,dateContext:[{...context[0],url:second.url}]}),[])
assert.deepEqual(dates(fromBody(intro+'本次联名套餐于12月16日开启预约，12月19日预约截止。')),
  [['2026-12-16','预约开始','start'],['2026-12-19','预约截止','end']])
assert.deepEqual(dates(fromBody(intro+'联名快闪店12月16日至19日在上海营业。')),
  [['2026-12-16','快闪开始','start'],['2026-12-19','快闪截止','end']])
assert.deepEqual(dates(fromBody(intro+'预约将于12月16日开始，截止至12月18日。')),
  [['2026-12-16','预约开始','start'],['2026-12-18','预约截止','end']])
assert.deepEqual(dates(fromBody(intro+'快闪店12月16日开始。12月18日结束。')),
  [['2026-12-16','快闪开始','start'],['2026-12-18','快闪截止','end']])
assert.deepEqual(dates(fromBody('晴天×星星\n限量盲盒\n预售时间：12月16日 20:00—12月19日 23:59',article('','www.scla.com.cn'))),
  [['2026-12-16','预售开始','start'],['2026-12-19','预售截止','end']])
for (const text of [intro+'另一品牌套餐于12月16日开售。',intro+'月亮×太阳于12月16日开售。',
  '晴天官方宣布与星星联名，月亮与太阳联名套餐12月16日开售。',quoted+'仅为推测',quoted+'以官方消息为准',
  intro+'游戏本体于12月16日上线。', intro+'快闪店12月19日至16日在上海营业。', waves+'官方宣布取消。',
  '转载自另一媒体。'+waves, '仅供参考', quoted+'。声明撤回。', quoted+'。已改期。']) {
  assert.deepEqual(dates(fromBody(text)),[],text)
}
assert.equal(dateWithdrawn(official,{text:'官方已撤回该活动'}),true)
assert.deepEqual(events({...official,dateWithdrawn:true}),[])
const variant = {...second,title:'星星联名晴天套餐亮相'}
assert.equal(events(first,variant).length,1)
for (const [a,b] of [['A款','B款'],['单杯','双杯'],['红色','蓝色'],['北京','上海'],['「暖冬」','「夏日」']]) {
  assert.deepEqual(events(article(body.replace('套餐',a+'套餐')),
    article('星星×晴天推出'+b+'套餐，12月16日发售','nowre.com')),[],a+b)
}
const extra = article('晴天官方宣布与星星联名第二波套餐于12月21日开售','nowre.com')
const combinedWave = {...article('晴天官方宣布与星星联名第一波套餐于12月16日开售'),
  also_urls:[extra.url],dateReports:[extra]}
assert.deepEqual(dates(applyDateEvidence([combinedWave])[0]),two)
const reviewedWave = {...combinedWave,verification:{checkedAt:today,events:[
  {date:'2026-12-16',label:'第一波开售',kind:'start',scope:'联名套餐',quote:'第一波套餐于12月16日开售'}
]}}
assert.deepEqual(dates(applyDateEvidence([reviewedWave])[0]),two)
assert.deepEqual(events({...combinedWave,dateReports:[{...extra,dateWithdrawn:true}]}),[])
for (const fields of [{changedAt:today},{error:'未能读取正文'},{region:'overseas'},{verification:{checkedAt:today,events:[]}},
  article('晴天官方宣布与星星联名第二波B款套餐于12月21日开售','nowre.com')]) {
  assert.deepEqual(dates(applyDateEvidence([{...combinedWave,dateReports:[{...extra,...fields}]}])[0]),two.slice(0,1))
}
console.log('✓ 日历日期核验覆盖官方、媒体转述、跨源、转载、分波、冲突和撤回')
