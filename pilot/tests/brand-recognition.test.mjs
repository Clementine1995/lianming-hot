// 品牌公开动态（brand-posts）已有正文进入两阶段识别的回归。
// 三日审核里 68 篇新浪账号帖逐篇记为「标题来源未启用」，其中 17 篇应收、11 篇备注正文信息量不足。
// 这里用离线账号页与合成帖子复现：标题读不出双方时靠正文认定，发帖账号不被当成合作方，
// 额度不足时已取得原文的帖子不被仅列表标题的行挤出。不发送任何真实模型请求。
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {execute} from '../daily.mjs'
import {discover} from '../discover.mjs'
import {shanghai} from '../store.mjs'

const {sources}=JSON.parse(readFileSync(new URL('../../sources.json',import.meta.url)))
const posts='brand-posts',media='socialbeta-index'
const configured=sources.find(s=>s.id===posts).accounts
const account=brand=>configured.find(a=>a.brand===brand)
const pop=account('泡泡玛特'),watsons=account('屈臣氏'),gu=account('谷知谷知')
const date='2026-12-20',time=date+' 19:00'
// 夹具编号按微博 MID 编码生成，与列表/详情显示的发布时间自洽。
const midFor=salt=>String(((BigInt(Math.floor(Date.parse(date+'T19:00:00+08:00')/1000))-515483462n)<<22n)+
  BigInt(123+salt))
const postUrl=i=>'https://www.sina.cn/news/detail/'+midFor(i)+'.html'
const profileUrl=a=>'https://www.sina.cn/media/'+a.id

// blind：双方只写在正文里，列表首行读不出来（意见 91、232 形态）。
// series：同系列「第三弹」预告与发售，且实际合作方另有其人（意见 65、88 形态）。
// own：自有 IP 上新。promo：普通促销。channel：渠道号正文写明本品牌与外部品牌联动（意见 99 形态）。
// silent：列表卡片截断在合作字样之前，弱信号行（mediaPriority 未定义）。统一 7 日窗口后
// 弱信号行同样进入发现；用 limit 控制单批核读量，让 silent 留在轮转队列等下一批。
const blind={id:1,account:pop,headline:'和SKULLPANDA一起，缝补灵感',
  line:'泡泡玛特宣布与星屿美术馆联名推出毛绒挂件，12月22日在杭州门店开售。',pair:['泡泡玛特','星屿美术馆']}
const series={id:2,account:pop,headline:'共鸣GONG｜深海列车搞怪毛绒',
  line:'共鸣GONG正式官宣与深海列车联名，第三弹毛绒12月26日在杭州门店开售。',
  pair:['共鸣GONG','深海列车'],theme:'第三弹毛绒',wave:'第三弹'}
const own={id:3,account:pop,headline:'CRYBABY｜飞行鹰，准备起飞！',
  line:'CRYBABY飞行鹰毛绒周边上新，12月24日在泡泡玛特天猫旗舰店开售。'}
const promo={id:4,account:gu,headline:'暖冬新装上架，满300减50',
  line:'谷知谷知暖冬服饰新装上架，12月25日起全场满300减50。'}
const channel={id:5,account:watsons,headline:'寒潮来袭，肩颈先扛不住？',
  line:'屈臣氏 × BKT 暖心联动上线，联名热敷贴12月21日在杭州门店发售。',pair:['屈臣氏','BKT']}
const silent={id:6,account:gu,headline:'冬日里的浪漫约定',line:'本熊只想安静地过个冬天。'}
const all=[blind,series,own,promo,channel,silent]

function pagesFor() {
  const pages=new Map()
  const cards=a=>all.filter(p=>p.account===a).map(p=>{
    const url=postUrl(p.id),card=p.headline+'<br><br>'+p.line
    const meta={'@type':'NewsArticle',url,datePublished:time,mainEntityOfPage:{'@id':url},
      author:{url:'https://weibo.com/u/'+a.id,name:a.name}}
    pages.set(url,`<head><link rel="canonical" href="${url}">`+
      `<script type="application/ld+json">${JSON.stringify(meta)}</script></head>`+
      `<div class="main-content"><div class="user-info"><i class="verified-badge blue-v"></i>`+
      `<div class="username"><span>${a.name}</span></div><div class="user-meta">`+
      `<span class="pub-time">${time.slice(2)}</span>微博认证：${a.cert}</div></div>`+
      `<div class="article-content"><p>${card}</p></div></div></div>`)
    return `<a class="post-link" href="${new URL(url).pathname}"><article class="post"><div class="post-head">`+
      `<i class="ava-verify blue-v"></i><div class="meta"><div class="uname">${a.name}</div>`+
      `<div class="time">${time}</div></div></div><div class="post-text">${card}</div></article></a>`
  })
  for (const a of configured) pages.set(profileUrl(a),`<div class="shell"><div class="profile">`+
    `<i class="verify blue-v"></i><div class="name-row"><span class="name">${a.name}</span></div>`+
    `<div class="tags"><span>${a.cert}</span></div></div><div class="feed">${cards(a).join('')}</div></div></div>`)
  return pages
}
const fixture=d=>{
  const p=all.find(x=>x.headline===d.title||d.sentences?.some(([,l])=>l.startsWith(x.headline)))
  if (!p) throw Error('离线样本外的稿件 '+(d.title??JSON.stringify(d.sentences)))
  return p
}
// 标题阶段只看标题原句：读不出双方就判无关，不凭账号名补一个合作方。
const titleResult=d=>{
  const p=fixture(d),both=p.pair?.every(n=>d.title.includes(n))
  return both?{type:'collab',participants:p.pair.map(name=>({name,role:'brand',refs:[0]})),
    announcement:'unknown',market:'unknown',needsBody:true}:
    {type:'non_collab',participants:[],announcement:'unknown',market:'unknown',needsBody:false}
}
// 正文阶段逐字引用双方同句的原句；没有第二方的自有新品与普通宣传仍是无关。
const bodyResult=d=>{
  const p=fixture(d)
  if (!p.pair) return {type:'non_collab',participants:[],announcement:'unknown',market:'unknown',missing:[]}
  const n=d.sentences.reduce((hit,[,l],i)=>l.includes(p.pair[0])&&l.includes(p.pair[1])?hit??i+1:hit,null)
  const line=d.sentences[n-1]?.[1]
  if (!line) throw Error('正文里找不到双方同句 '+p.headline)
  const scene={fragmentId:'s'+n,type:'collab',announcement:'claimed',market:'cn',
    participants:p.pair.map((name,i)=>({name,role:i?'ip':'brand',refs:[n]})),contextParties:[],issuer:null,
    theme:p.theme?{text:p.theme,refs:[n]}:null,wave:p.wave??null,marketEvidence:[],products:[],
    events:[],conflicts:[],missing:['end_date']}
  const scope=line.match(/[\p{Script=Han}]+门店/u)?.[0]
  if (scope) scene.marketEvidence=[{scope,refs:[n]}]
  const goods=line.match(/(联名|第三弹|毛绒)[\p{Script=Han}]{0,4}/u)?.[0]
  if (goods) scene.products=[{name:goods,refs:[n]}]
  return scene
}
function harness(scope,{maxCalls=10}={}) {
  const pages=pagesFor(),sent=[]
  const disk={'ledger.json':{_meta:{historicalReserved:488440}},
    'deepseek.json':{collect:true,perRunLimit:20,dailyCapMicros:1000000,
      ...(scope?{recognition:scope}:{})}}
  const storage={read:(k,v)=>structuredClone(disk[k]??v),save:(k,v)=>{disk[k]=JSON.parse(JSON.stringify(v))}}
  const read=async url=>{if(!pages.has(url))throw Error('缺离线页面 '+url);return pages.get(url)}
  const model={send:async(_,payload)=>{
    if (!payload) return 2000000
    const {stage,documents}=JSON.parse(JSON.parse(payload).messages[1].content)
    sent.push({stage,ids:documents.map(d=>d.docId),titles:documents.map(d=>d.title)})
    return {usage:{input:100,hit:0,output:50},rows:[{schemaVersion:1,stage,
      results:documents.toReversed().map(d=>({docId:d.docId,...(stage==='title'?titleResult:bodyResult)(d)}))}]}
  }}
  let now=Date.parse(date+'T13:00:00Z'),batch
  const options={clock:()=>now,storage,model,readArticle:read,delayMs:0,
    collect:o=>discover({...o,read,delayMs:0,sourceIds:[posts]})}
  const run=(mode,...args)=>execute(['--'+mode,'--batch',batch,...args],options)
  return {sent,run,scan:async(name,limit)=>{batch=shanghai(now)+'-'+name
    return run('scan','--sources',posts,...(limit?['--limit',String(limit)]:[]))},
    file:k=>disk['daily/'+batch+'/'+k+'.json'],tomorrow:()=>{now+=86400000},maxCalls}
}
const off={titles:[media],bodies:[media]}
const on={titles:[posts],bodies:[posts]}
const report=h=>h.file('recognition')
const item=(h,url)=>report(h).items.find(i=>i.url===url)
const admitted=h=>h.file('admission').items.map(x=>x.base.url)
async function collected(scope) {
  const h=harness(scope)
  await h.scan('run')
  return {h,summary:(await h.run('recognize','--max-calls',String(h.maxCalls))).summary}
}

test('品牌帖未列入识别范围时逐篇留原因，整批单列已读到正文的入口缺口',async()=>{
  const {h,summary}=await collected(off)
  assert.equal(summary.title.fresh,0,'未启用的入口不该声称已识别')
  const disabled=report(h).excluded.filter(x=>x.sourceId===posts)
  assert.equal(disabled.length,all.length)
  assert.ok(disabled.every(x=>x.reason==='标题来源未启用'))
  const gap=summary.unwired.find(x=>x.sourceId===posts)
  assert.ok(gap,'未单列品牌动态入口缺口')
  assert.deepEqual(gap.stages,['titles','bodies'])
  assert.equal(gap.config,'recognition.titles, recognition.bodies')
  assert.equal(gap.listed,all.length)
  assert.equal(gap.withBody,all.length,'已读到正文的篇数应单独说明（弱信号行同样核读）')
})

test('列入识别范围后已读到的账号帖进入标题与正文两阶段',async()=>{
  const {h,summary}=await collected(on)
  assert.equal(summary.unwired.find(x=>x.sourceId===posts),undefined,'接通后仍报入口缺口')
  for (const p of [blind,series,own,channel]) {
    const i=item(h,postUrl(p.id))
    assert.ok(i,`${p.headline} 未登记为识别条目`)
    assert.equal(i.title.status,'recognized',`${p.headline} 标题未识别`)
    assert.ok(['recognized','cached'].includes(i.body.status),
      `${p.headline} 正文没进入识别：${i.body.reason??''}`)
  }
  // 通栏促销既没有合作字样也没有相反线索，标题阶段即可结清，不占正文额度。
  assert.equal(item(h,postUrl(promo.id)).body.status,'skipped')
  assert.equal(summary.body.fresh,4)
})

test('标题读不出双方时从正文识别实际合作双方并准入',async()=>{
  const {h}=await collected(on)
  const i=item(h,postUrl(blind.id))
  assert.equal(i.title.results[0].type,'non_collab','用例要求标题读不出双方')
  assert.equal(i.body.status,'recognized','仅凭标题否决了已取得正文的联名：'+(i.body.reason??''))
  assert.deepEqual(i.body.results[0].participants.map(p=>[p.name,p.role]),
    [['泡泡玛特','brand'],['星屿美术馆','ip']])
  await h.run('plan','--no-images')
  const row=h.file('pool').proposed.find(r=>r.url===postUrl(blind.id))
  assert.deepEqual([row.brand,row.ip_name],['泡泡玛特','星屿美术馆'])
  assert.ok(row.official,'正文官宣未签发一手依据')
  assert.ok(admitted(h).includes(postUrl(blind.id)),'正文写明的联名未准入')
})

test('渠道账号按本帖正文认定双方，不凭账号名称签发',async()=>{
  const {h}=await collected(on)
  const i=item(h,postUrl(channel.id))
  assert.equal(i.title.results[0].type,'non_collab','渠道号标题不该直接认定合作')
  assert.deepEqual(i.body.results[0].participants.map(p=>p.name),['屈臣氏','BKT'])
  assert.equal(i.origin.accountId,watsons.id,'原帖账号身份丢失')
  await h.run('plan','--no-images')
  assert.ok(admitted(h).includes(postUrl(channel.id)),'屈臣氏 × BKT 未准入')
  const row=h.file('pool').proposed.find(r=>r.url===postUrl(channel.id))
  assert.equal(row.official.name,watsons.name,'一手依据未绑定实际发布账号')
})

test('发帖账号不是合作方时不签发，但保留正文双方与同系列材料',async()=>{
  const {h}=await collected(on)
  const i=item(h,postUrl(series.id))
  assert.deepEqual(i.body.results[0].participants.map(p=>[p.name,p.role]),
    [['共鸣GONG','brand'],['深海列车','ip']],'正文双方应取自原句而非账号名')
  assert.equal(i.body.results[0].wave,'第三弹','同系列波次材料丢失')
  await h.run('plan','--no-images')
  assert.ok(!h.file('pool').proposed.find(r=>r.url===postUrl(series.id))?.official)
  assert.ok(!admitted(h).includes(postUrl(series.id)),'仅因发帖品牌就签发了合作')
  assert.match(h.file('recognition-queue').find(q=>q.url===postUrl(series.id)).reason,
    /主体|参与方|所属/,'待核原因未保留')
  assert.equal(h.file('evidence').candidates.find(c=>c.url===postUrl(series.id)).results[0].wave,
    '第三弹','合并材料未随场次留存')
})

test('普通品牌宣传与无合作事实的新品不误收',async()=>{
  const {h}=await collected(on)
  assert.equal(item(h,postUrl(own.id)).body.results[0].type,'non_collab','自有新品被当成合作')
  assert.equal(item(h,postUrl(promo.id)).body.status,'skipped','普通宣传应标题阶段结清')
  await h.run('plan','--no-images')
  for (const p of [own,promo,silent]) {
    assert.ok(!admitted(h).includes(postUrl(p.id)),p.headline+' 不应准入')
    assert.ok(!h.file('pool').proposed.some(r=>r.url===postUrl(p.id)&&r.official),p.headline+' 不应签发官宣')
  }
})

test('额度不足时先付费核读已取得原文的账号帖，仅列表标题的行不留跨日待办',async()=>{
  const h=harness(on,{maxCalls:1})
  // limit=5：弱信号行（silent）留在轮转队列，本轮没有当日原文。
  await h.scan('budget',5)
  const {summary}=await h.run('recognize','--max-calls','1')
  assert.ok(summary.modelDeferred,'本轮没有产生排队样本，用例失效')
  const first=h.sent.filter(s=>s.stage==='title')[0]
  assert.ok(first?.titles.length,'标题阶段一次都没发')
  assert.ok(!first.titles.includes(silent.headline),'仅列表标题的账号帖挤占了已取得原文的帖子')
  assert.ok(!h.sent.filter(s=>s.stage==='title').slice(1).some(s=>s.titles.includes(silent.headline)),
    '未取得原文的账号帖重复占用付费额度')
  assert.ok(!report(h).waiting.some(w=>w.sourceId===posts&&w.stage==='title'&&w.url===postUrl(silent.id)),
    '仅列表标题的账号帖留下跨日待办，次日列表会重复堆积')
  const silentItem=report(h).items.find(i=>i.url===postUrl(silent.id))
  assert.ok(silentItem?.title?.status==='skipped' && /待原帖核读/.test(silentItem.title.reason??'') &&
    silentItem.body?.status==='skipped',
    '未核读的列表行应标记待原帖核读，标题与正文都不占付费额度')
  assert.ok(report(h).waiting.some(w=>w.sourceId===posts&&w.stage!=='title'),
    '已取得原文但未及识别的帖子应保留待办')
})

test('同一份账号帖正文再次进入批次时复用识别缓存，不重复付费',async()=>{
  const h=harness(on)
  await h.scan('day1')
  const first=await h.run('recognize','--max-calls','10')
  const paid=new Set(h.sent.filter(s=>s.stage==='body').flatMap(s=>s.titles))
  assert.ok(paid.size,'首日没有正文请求样本，用例失效')
  const settled=report(h).items.filter(i=>i.body.status==='recognized').map(i=>i.url)
  assert.ok(settled.length,'首日没有识别成功的账号帖，用例失效')
  // 账号帖在列表里连续可见，轮转到期后同一条原帖会被再次读取。材料没变就按缓存复用。
  for (let i=0;i<3;i++) h.tomorrow()
  await h.scan('day4')
  const before=h.sent.length
  const again=await h.run('recognize','--max-calls','10')
  assert.deepEqual(h.sent.slice(before).filter(s=>s.stage==='body').flatMap(s=>s.titles)
    .filter(t=>paid.has(t)),[],'同一份正文重复发送付费请求')
  for (const url of settled) if (item(h,url)?.body.status!=='skipped')
    assert.equal(item(h,url).body.status,'cached',url+' 换批后未复用识别缓存：'+item(h,url).body.reason)
})
