// P0 微博指定账号主动采集 · 统一近 7 日发现窗口 · 微博主帖核读。
// 验收案例（WEIBO-INTAKE-PRD 第七节）离线复现：仅给账号 UID 就能发现近 7 日主帖，
// 歌词首行/弱标题不丢，同帖多入口去重，转发与失败分别留痕。全程离线，不发真实请求。
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {execute} from '../daily.mjs'
import {discover} from '../discover.mjs'
import {WEIBO_ACCOUNT,parseWeibo} from '../platform-posts.mjs'
import {withinWindow,windowStart,WEIBO_WINDOW_DAYS} from '../../src/discovery-window.js'

const {sources}=JSON.parse(readFileSync(new URL('../../sources.json',import.meta.url),'utf8'))
const posts='brand-posts'
const account=id=>sources.find(s=>s.id===posts).accounts.find(a=>a.id===id)
const 王者=account('5698023579'),瑞幸=account('6349791448'),原神=account('6593199887'),
  肯德基=account('1687422352'),名创=account('2205447082')
const date='2026-12-31'
// 数字编号右移 22 位加固定偏移即发布秒；夹具按同一算法生成，使编号与显示时间互相自证。
const midOf=(day,time)=>String(((BigInt(Math.floor(Date.parse(day+'T'+time+':00+08:00')/1000))-
  515483462n)<<22n)+123n)

// ---- 新浪列表页与详情页夹具（与 sina-media 解析器结构一致）----
function feedList(pages,a,rows) {
  const cards=rows.map(({mid,time,text})=>
    `<a class="post-link" href="/news/detail/${mid}.html"><article class="post"><div class="post-head">`+
    `<i class="ava-verify blue-v"></i><div class="meta"><div class="uname">${a.name}</div>`+
    `<div class="time">${time}<span class="src">来自 微博网页版</span></div></div></div>`+
    `<div class="post-text">${text}</div></article></a>`)
  pages.set('https://www.sina.cn/media/'+a.id,'<div class="shell"><div class="profile">'+
    `<i class="verify blue-v"></i><div class="name-row"><span class="name">${a.name}</span></div>`+
    `<div class="tags"><span>${a.cert}</span></div></div><div class="feed">${cards.join('')}</div></div></div>`)
}
function sinaDetail(pages,a,mid,time,text) {
  const url='https://www.sina.cn/news/detail/'+mid+'.html'
  const meta={'@type':'NewsArticle',url,datePublished:time,mainEntityOfPage:{'@id':url},
    author:{url:'https://weibo.com/u/'+a.id,name:a.name}}
  pages.set(url,'<head><link rel="canonical" href="'+url+'">'+
    `<script type="application/ld+json">${JSON.stringify(meta)}</script></head>`+
    '<div class="main-content"><div class="user-info"><i class="verified-badge blue-v"></i>'+
    `<div class="username"><span>${a.name}</span></div><div class="user-meta">`+
    `<span class="pub-time">${time.slice(2)}</span>微博认证：${a.cert}</div></div>`+
    `<div class="article-content"><p>${text.replaceAll('\n','<br><br>')}</p></div></div></div>`)
  return url
}
// ---- 微博主帖页夹具（结构按 2026-12-30 实测公开原页逐段复刻，见 platform-posts.test.mjs）----
function weiboPage(pages,{url,text,badge=true,accountName,accountUid,postId,shown,stamp,ogtitle,repost=false}) {
  const push=t=>'<script>self.__next_f.push([1,'+JSON.stringify(t)+'])</script>'
  const record='1:{"data":{"id":"'+postId+'","uid":"'+accountUid+'","header":{"avatar":"https://x/a.jpg",'+
    (badge?'"verified":"vblue",':'')+'"name":"'+accountName+'","source":"来自 微博网页版","createAt":"'+shown+'",'+
    '"vip":{"level":7}},"content":{"id":"'+postId+'","uid":"'+accountUid+'","card":{"name":"CardVideo"},'+
    '"cardName":"video","text":'+JSON.stringify(text)+'}}}'
  const items=Array.from({length:20},(_,k)=>({id:'538100000000000'+(k%10),text:'推荐区内容'+k}))
  const head='<title>微博正文</title>'+
    `<meta name="author" content="${accountName}"><meta property="og:title" content="${ogtitle??text.split('\n')[0].slice(0,60)}">`+
    `<meta property="og:url" content="${url}"><meta property="article:published_time" content="${stamp}">`+
    `<script type="application/ld+json">${JSON.stringify({'@type':'Article',url,datePublished:stamp,
      author:{'@type':'Person',name:accountName,url:'https://weibo.com/u/'+accountUid}})}</script>`
  const card='<div class="s__cardSingle"><div class="s__header"><div class="s__nameLine">'+
      `<span class="s__name">${accountName}</span></div>`+
      `<div class="s__meta"><span>${shown}</span><span>来自 微博网页版</span></div>`+
      (badge?'<span class="s__verified s__verifiedBlue" title="vblue">V</span>':'')+'</div>'+
      '<div class="s__content"><div class="s__contentStack"><div class="s__htmlText">'+
      (repost?'转发微博\n'+text:text)+'</div>'+
      (repost?'<div class="s__repost"><div class="s__htmlText">被转发的原博内容</div></div>':'')+
      '</div></div></div>'+
    '<div class="s__recommend">'+Array.from({length:20},(_,i)=>'<div class="s__recommendItem">'+
      '推荐区内容'+i+'</div>').join('')+'</div>'
  const route=push('0:{"P":null,"c":["","2","detail","'+postId+'"],"q":""}')
  pages.set(url,head+card+route+push(record+'2:{"items":'+JSON.stringify(items)+'}'))
  return url
}

// ---- 识别答案与执行壳 ----
// 正文答案：取双方共同出现的原句作为引用编号，模拟真实识别的逐字引用。
const scene=(d,brand,ip,role2='ip')=>{
  const n=d.sentences.reduce((hit,[,line],i)=>line.includes(brand)&&line.includes(ip)?hit??i+1:hit,null)??1
  const [first]=d.sentences.slice(n-1,n+1).map(([,line])=>line)
  const scope=first.match(/[\p{Script=Han}]{2,10}(?:门店|商店|旗舰店)/u)?.[0]??'全国门店'
  return {docId:d.docId,fragmentId:'s'+n,type:'collab',announcement:'claimed',
    participants:[{name:brand,role:'brand',refs:[n]},{name:ip,role:role2,refs:[n]}],contextParties:[],
    issuer:{name:brand,refs:[n]},theme:null,wave:null,market:'cn',
    marketEvidence:[{scope,refs:[n]}],products:[],events:[],conflicts:[],missing:['end_date']}
}
function harness(scope,{answer=c=>scene(c,'测试品牌','测试作品'),maxCalls=10,maxPostReads,media=false}={}) {
  const pages=new Map(),reads=[],sent=[]
  // maxPostReads 传入时只用王者荣耀一个账号并覆盖单批核读上限，验证限额与授权配置无关。
  const bp=sources.find(s=>s.id===posts)
  const wired=maxPostReads===undefined?null:{...bp,maxPostReads,accounts:[王者]}
  const ids=media?['socialbeta-index',posts]:[posts]
  const disk={'ledger.json':{_meta:{historicalReserved:488440}},
    'deepseek.json':{collect:true,perRunLimit:20,dailyCapMicros:1000000,
      ...(scope?{recognition:{titles:scope,bodies:scope}}:{})}}
  const storage={read:(k,v)=>structuredClone(disk[k]??v),save:(k,v)=>{disk[k]=JSON.parse(JSON.stringify(v))}}
  const read=async url=>{
    reads.push(url)
    if (!pages.has(url)) throw Error('缺离线页面 '+url)
    return pages.get(url)
  }
  const model={send:async(_,payload)=>{
    if (!payload) return 2000000
    const {stage,documents}=JSON.parse(JSON.parse(payload).messages[1].content)
    sent.push({stage,ids:documents.map(d=>d.docId),titles:documents.map(d=>d.title)})
    return {usage:{input:100,hit:0,output:50},rows:[{schemaVersion:1,stage,
      results:documents.toReversed().map(d=>stage==='title'
        ?{docId:d.docId,type:'uncertain',announcement:'unknown',participants:[],market:'unknown',needsBody:true}
        :answer(d))}]}}
  }
  let now=Date.parse(date+'T13:00:00Z'),batch
  const run=(mode,...args)=>execute(['--'+mode,'--batch',batch,...args],
    {clock:()=>now,storage,model,readArticle:read,delayMs:0,
      collect:o=>discover({...o,read,delayMs:0,sourceIds:ids,...(wired?{sources:[wired]}:{})})})
  const shanghaiDay=ms=>new Date(ms+8*3600000).toISOString().slice(0,10)
  const h={pages,reads,sent,run,
    scan:async(name,limit)=>{
      // 未提供夹具的配置账号补空列表页：单账号失败不能拖垮整轮采集。
      for (const a of (wired?.accounts??bp.accounts))
        if (!pages.has('https://www.sina.cn/media/'+a.id)) feedList(pages,a,[])
      batch=shanghaiDay(now)+'-'+name
      return run('scan','--sources',ids.join(','),...(limit?['--limit',String(limit)]:[]))
    },
    file:k=>disk['daily/'+batch+'/'+k+'.json'],
    items:()=>h.file('recognition')?.items??[],
    tomorrow:()=>{now+=86400000}}
  return h
}

test('统一近 7 日窗口：含今天与前 6 天，跨月跨年边界正确，不覆盖第 8 天',()=>{
  assert.equal(withinWindow('2026-12-25','2026-12-31'),true,'窗口起点（前 6 天）')
  assert.equal(withinWindow('2026-12-24','2026-12-31'),false,'第 8 个自然日不算窗口内')
  assert.equal(withinWindow('2026-12-31','2026-12-31'),true,'今天含两端')
  assert.equal(withinWindow('2027-01-01','2026-12-31'),false,'未来发文不在窗口')
  assert.equal(windowStart('2027-01-01'),'2026-12-26','跨年：1 月 1 日窗口从 12-26 开始')
  assert.equal(windowStart('2026-12-01'),'2026-11-25','跨月')
  assert.equal(withinWindow('2026-12-26','2027-01-01'),true)
  assert.equal(withinWindow('','2026-12-31'),false,'日期缺失不在窗口（另行待核）')
  assert.equal(WEIBO_WINDOW_DAYS,7)
})

test('配置账号 50 个：UID 唯一、角色合法、保留王者荣耀且不回加京东服饰',()=>{
  const bp=sources.find(s=>s.id===posts)
  assert.equal(bp.accounts.length,50)
  assert.equal(new Set(bp.accounts.map(a=>a.id)).size,50,'UID 重复')
  assert.equal(bp.freshnessDays,7,'指定账号使用统一 7 日发现窗口')
  assert.ok(bp.accounts.some(a=>a.id==='5698023579'),'保留王者荣耀')
  assert.ok(!bp.accounts.some(a=>a.name==='京东服饰'),'已移除的京东服饰不回加')
  for (const a of bp.accounts) {
    assert.match(a.id,/^\d{6,12}$/)
    assert.ok(['brand','copyright','lead','channel'].includes(a.role),a.name+' 角色非法')
    assert.ok(a.cert.trim() && a.brand.trim(),a.name+' 缺认证或品牌')
  }
})

test('验收案例一：仅凭账号 UID 发现歌词首行原帖，微博主帖核读成功并直接进入正文识别',async()=>{
  const h=harness([posts,WEIBO_ACCOUNT],{answer:d=>scene(d,'王者荣耀','林俊杰','character')})
  const mid=midOf('2026-12-25','11:07'),weiboUrl='https://weibo.com/2/detail/'+mid
  const listUrl='https://www.sina.cn/news/detail/'+mid+'.html'
  const body='江南的旋律又响了起来，这次的编曲是全新的。\n'+
    '王者荣耀宣布与林俊杰合作，由他为王昭君「梦江南」特别创作并重新演绎《江南》，特别版MV今日已上线。'
  weiboPage(h.pages,{url:weiboUrl,postId:mid,accountName:王者.name,accountUid:王者.id,
    shown:'12-25 11:07',stamp:'2026-12-25 11:07:40',text:body})
  feedList(h.pages,王者,[{mid,time:'2026-12-25 11:07',text:body}])
  await h.scan('jj')
  const {summary}=await h.run('recognize')
  // 新浪详情页不需要读：微博主帖一次核读成功，正文与发布者取自主帖记录。
  assert.equal(h.reads.filter(u=>u===listUrl).length,0,'核读成功后不应再读新浪详情页')
  assert.equal(h.reads.filter(u=>u===weiboUrl).length,1)
  const item=h.items().find(i=>i.url===weiboUrl)
  assert.ok(item,'微博原帖未登记为识别条目')
  assert.equal(item.sourceId,WEIBO_ACCOUNT)
  assert.equal(item.title.status,'skipped','歌词首行不应再送标题模型')
  assert.match(item.title.reason,/微博原帖已核读/)
  assert.ok(['recognized','cached'].includes(item.body.status),'正文未识别：'+(item.body.reason??''))
  assert.deepEqual(item.body.results[0].participants.map(p=>p.name),['王者荣耀','林俊杰'])
  assert.equal(item.origin.postId,mid)
  assert.equal(item.origin.accountId,王者.id)
  assert.ok(item.origin.bodyDigest?.length===64,'原帖正文版本未留痕')
  assert.ok(item.discoveredVia?.some(v=>v.accountId===王者.id),'发现路径丢失')
  await h.run('plan','--no-images')
  const row=h.file('pool').proposed.find(r=>r.url===weiboUrl)
  assert.ok(row?.official,'已核配置账号的专属创作未签发一手依据')
  assert.equal(row.official.postId,mid)
  assert.match(row.official.basis,/已核账号数字ID/)
})

test('验收案例四：标题没有联名词的弱信号帖仍被免费核读并识别',async()=>{
  const h=harness([posts,WEIBO_ACCOUNT],{answer:d=>scene(d,'肯德基','葫芦兄弟')})
  const mid=midOf('2026-12-28','09:30'),weiboUrl='https://weibo.com/2/detail/'+mid
  const body='小时候不记得看过这一集呀。\n肯德基 × 葫芦兄弟联名玩具套餐今日在全国门店开售，买套餐随机送一支。'
  weiboPage(h.pages,{url:weiboUrl,postId:mid,accountName:肯德基.name,accountUid:肯德基.id,
    shown:'12-28 09:30',stamp:'2026-12-28 09:30:40',text:body})
  feedList(h.pages,肯德基,[{mid,time:'2026-12-28 09:30',text:body}])
  await h.scan('kfc')
  await h.run('recognize')
  assert.equal(h.sent.some(s=>s.stage==='title'&&s.titles.includes('小时候不记得看过这一集呀。')),false,
    '弱信号列表标题不应占用付费标题模型')
  const item=h.items().find(i=>i.url===weiboUrl)
  assert.ok(item,'弱信号帖未进入发现')
  assert.ok(['recognized','cached'].includes(item.body.status),'弱信号帖正文未识别：'+(item.body.reason??''))
})

test('验收案例三：同一 MID 出现在两个账号列表时保留两个发现入口，只识别一次且以主帖作者为准',async()=>{
  const h=harness([posts,WEIBO_ACCOUNT],{answer:d=>scene(d,'原神','瑞幸咖啡','brand')})
  const mid=midOf('2026-12-29','12:00'),weiboUrl='https://weibo.com/2/detail/'+mid
  const body='「桑多涅冬日茶会」活动今日开启。\n原神 × 瑞幸咖啡第二次联动正式开启，主题饮品与联名周边全国门店有售。'
  weiboPage(h.pages,{url:weiboUrl,postId:mid,accountName:原神.name,accountUid:原神.id,
    shown:'12-29 12:00',stamp:'2026-12-29 12:00:40',text:body})
  // 两个账号页都列出同一条原帖；卡片署名跟随所在页面（与 12-30 日实测一致）。
  feedList(h.pages,原神,[{mid,time:'2026-12-29 12:00',text:body}])
  feedList(h.pages,瑞幸,[{mid,time:'2026-12-29 12:01',text:body}])
  await h.scan('cross')
  const {summary}=await h.run('recognize')
  assert.equal(h.reads.filter(u=>u===weiboUrl).length,1,'同一原帖只应核读一次')
  const item=h.items().find(i=>i.url===weiboUrl)
  assert.ok(item,'跨账号同帖未登记')
  assert.equal(item.accountId,原神.id,'发布者应取自主帖记录而非列表账号')
  assert.equal(item.discoveredVia?.length,2,'两个发现入口都应保留')
  assert.deepEqual([...item.discoveredVia].map(v=>v.accountId).sort(),[瑞幸.id,原神.id].sort())
  assert.equal(summary.duplicates,0,'同一条主帖不应重复识别')
  await h.run('plan','--no-images')
  assert.equal(h.file('pool').proposed.filter(r=>r.url===weiboUrl).length,1,'同一场只建一次')
})

test('转发原帖不冒充主帖：核读失败留原因，不回退新浪详情把转发当正文',async()=>{
  const h=harness([posts,WEIBO_ACCOUNT])
  const mid=midOf('2026-12-30','10:00')
  weiboPage(h.pages,{url:'https://weibo.com/2/detail/'+mid,postId:mid,accountName:王者.name,
    accountUid:王者.id,shown:'12-30 10:00',stamp:'2026-12-30 10:00:40',
    text:'转发抽奖送联名周边，12月11日已官宣。',repost:true})
  feedList(h.pages,王者,[{mid,time:'2026-12-30 10:00',text:'转发抽奖送联名周边，12月11日已官宣。'}])
  await h.scan('repost')
  await h.run('recognize')
  assert.equal(h.items().some(i=>i.url==='https://weibo.com/2/detail/'+mid && !i.unavailable),false,
    '转发内容不应成为识别正文')
  const doc=h.file('raw').items.find(d=>d.url==='https://www.sina.cn/news/detail/'+mid+'.html' ||
    d.url==='https://weibo.com/2/detail/'+mid)
  assert.ok(doc?.unavailable,'转发主帖应留失败原因')
})

test('微博核读失败回退新浪详情补充证据，两个入口分别统计',async()=>{
  const h=harness([posts,WEIBO_ACCOUNT],{answer:d=>scene(d,'名创优品','星屿邮局')})
  const mid=midOf('2026-12-27','15:00')
  const body='名创优品与星屿邮局主题店今日开业，本次合作在上海门店举办。'
  const listUrl=sinaDetail(h.pages,名创,mid,'2026-12-27 15:00',body)
  // 第二条：微博与新浪详情都取不到 → 失败归因仍记在微博入口，不冒充成功也不丢计数。
  const dead=midOf('2026-12-26','10:00')
  feedList(h.pages,名创,[{mid,time:'2026-12-27 15:00',text:body},{mid:dead,time:'2026-12-26 10:00',text:body}])
  await h.scan('fallback')
  await h.run('recognize')
  // 微博主帖页面缺失（夹具未提供）→ 回退新浪详情页读取成功。
  assert.equal(h.reads.filter(u=>u===listUrl).length,1,'新浪详情页作为补充证据被读取')
  const item=h.items().find(i=>i.url===listUrl)
  assert.ok(item?.body?.status==='recognized','回退后正文未识别')
  const deadDoc=h.file('raw').items.find(d=>d.url==='https://www.sina.cn/news/detail/'+dead+'.html')
  assert.ok(deadDoc?.unavailable&&deadDoc.weiboFailure,'双入口失败时仍应留微博失败原因')
  const stat=h.file('discovery').stats.find(s=>s.id===posts)
  assert.equal(stat.weibo.verified,0,'微博核读成功数应为 0')
  assert.equal(stat.weibo.failed,2,'微博核读失败应单独计数（含回退也失败的行）')
  assert.equal(stat.weibo.sinaDetail,1,'新浪详情成功应单独计数')
  assert.equal(stat.weibo.sinaFailed,1,'新浪详情也失败的行单独计数')
  assert.ok(Array.isArray(stat.accounts),'逐账号覆盖统计缺失')
})

test('发布者不在指定账号中的编号只留待核原因，不签发也不误归属',async()=>{
  const h=harness([posts,WEIBO_ACCOUNT],{answer:d=>scene(d,'路人账号','某作品')})
  const mid=midOf('2026-12-29','18:00')
  const body='路人账号：某作品 × 某品牌联名今天开售，本条转发自官方。'
  weiboPage(h.pages,{url:'https://weibo.com/2/detail/'+mid,postId:mid,accountName:'路人账号',
    accountUid:'1999999999',shown:'12-29 18:00',stamp:'2026-12-29 18:00:40',text:body})
  feedList(h.pages,王者,[{mid,time:'2026-12-29 18:00',text:body}])
  await h.scan('outsider')
  await h.run('recognize')
  const doc=h.file('raw').items.find(d=>d.unavailable)
  assert.ok(doc,'发布者不在指定账号时应留失败原因')
  assert.match(doc.failure,/发布者不在指定账号/)
  assert.equal(h.items().some(i=>i.sourceId===WEIBO_ACCOUNT && !i.unavailable),false,
    '未配置发布者不得进入正文识别')
})

test('7 日窗口边界与日期待核：窗外旧帖不核读，未来时间行免费核实后按主帖日期处理',async()=>{
  const h=harness([posts,WEIBO_ACCOUNT],{answer:d=>scene(d,'原神','星屿邮局')})
  const inWindow=midOf('2026-12-25','09:00')      // 窗口起点当天（前 6 天）
  const outWindow=midOf('2026-12-24','09:00')     // 第 8 个自然日（窗外）
  const futureShown=midOf('2026-12-31','12:30')   // 列表显示未来时刻，实际编号还原为当天
  const body='原神与星屿邮局主题店活动今日开启，联名周边全国门店有售。'
  weiboPage(h.pages,{url:'https://weibo.com/2/detail/'+inWindow,postId:inWindow,accountName:原神.name,
    accountUid:原神.id,shown:'12-25 09:00',stamp:'2026-12-25 09:00:40',text:body})
  weiboPage(h.pages,{url:'https://weibo.com/2/detail/'+futureShown,postId:futureShown,accountName:原神.name,
    accountUid:原神.id,shown:'12-31 12:30',stamp:'2026-12-31 12:30:40',text:body})
  feedList(h.pages,原神,[
    {mid:inWindow,time:'2026-12-25 09:00',text:body},
    {mid:outWindow,time:'2026-12-24 09:00',text:body},
    {mid:futureShown,time:'2026-12-31 23:30',text:body},   // 显示时刻晚于核读时刻 → 待核
  ])
  await h.scan('window')
  const reads=h.reads
  assert.equal(reads.filter(u=>u==='https://weibo.com/2/detail/'+outWindow).length,0,
    '窗外旧帖不应核读详情')
  assert.equal(reads.filter(u=>u==='https://weibo.com/2/detail/'+inWindow).length,1,
    '窗口起点当天帖子应核读')
  assert.equal(reads.filter(u=>u==='https://weibo.com/2/detail/'+futureShown).length,1,
    '日期待核行应经微博主帖免费核实')
  const futureDoc=h.file('raw').items.find(d=>d.url==='https://weibo.com/2/detail/'+futureShown)
  assert.ok(futureDoc && !futureDoc.unavailable && futureDoc.date==='2026-12-31',
    '待核行应以主帖编号还原的日期为准，不用采集日期代替')
  assert.equal(futureDoc.dateConflict,undefined,'免费核实成功后不再标记冲突，主帖时间为权威日期')
})

// ---- 验收修复回归（2026-12-31 验收指出 5 项问题）----

test('修复①：原帖标题为空（话题首行 + 空 og:title）时从正文取标题，正文不被丢弃',async()=>{
  const h=harness([posts,WEIBO_ACCOUNT],{answer:d=>scene(d,'王者荣耀','喜羊羊与灰太狼')})
  const mid=midOf('2026-12-28','10:00'),weiboUrl='https://weibo.com/2/detail/'+mid
  // 首行是纯话题标签、og:title 为空——实测喜羊羊原帖形态，旧逻辑会得到 title="" 并在读取环节被丢弃。
  const body='#王者荣耀[超话]#\n#喜羊羊与灰太狼#\n王者荣耀 × 喜羊羊与灰太狼 IP联动来袭！联动内容指南已上线。'
  weiboPage(h.pages,{url:weiboUrl,postId:mid,accountName:王者.name,accountUid:王者.id,
    shown:'12-28 10:00',stamp:'2026-12-28 10:00:40',text:body,ogtitle:''})
  feedList(h.pages,王者,[{mid,time:'2026-12-28 10:00',text:body}])
  await h.scan('emptytitle')
  await h.run('recognize')
  const doc=h.file('raw').items.find(d=>d.url===weiboUrl)
  assert.ok(doc && !doc.unavailable,'标题为空导致已取得的正文被丢弃：'+(doc?.failure??'缺文档'))
  assert.ok(doc.title.trim().length>0,'标题应退回正文可读句')
  assert.match(doc.title,/联动内容指南|联动来袭|喜羊羊/)
  const item=h.items().find(i=>i.url===weiboUrl)
  assert.ok(item && ['recognized','cached'].includes(item.body.status),
    '正文未进入识别：'+(item?.body?.reason??'缺条目'))
  const direct=parseWeibo(h.pages.get(weiboUrl),weiboUrl)
  assert.ok(direct.title.length>0 && direct.title.length<=300)
})

test('修复②：窗外旧帖不进标题线索、不在识别阶段重新读取；微博原帖超窗一律归档',async()=>{
  const h=harness([posts,WEIBO_ACCOUNT],{answer:d=>scene(d,'原神','星屿邮局')})
  const body='原神与星屿邮局主题店活动今日开启，联名周边全国门店有售。'
  const old=midOf('2026-12-20','09:00'),inWin=midOf('2026-12-27','09:00')
  const oldWeibo='https://weibo.com/2/detail/'+old,oldSina='https://www.sina.cn/news/detail/'+old+'.html'
  // 列表混入一条窗外旧帖（12-20，远超 7 日窗口）与窗口内帖子。
  weiboPage(h.pages,{url:'https://weibo.com/2/detail/'+inWin,postId:inWin,accountName:原神.name,
    accountUid:原神.id,shown:'12-27 09:00',stamp:'2026-12-27 09:00:40',text:body})
  feedList(h.pages,原神,[
    {mid:old,time:'2026-12-20 09:00',text:body},
    {mid:inWin,time:'2026-12-27 09:00',text:body},
  ])
  await h.scan('oldwin')
  await h.run('recognize')
  assert.equal(h.reads.filter(u=>u===oldWeibo||u===oldSina).length,0,'窗外旧帖不应被读取')
  const titles=h.file('titles')
  assert.ok(!titles.some(t=>t.url===oldSina||t.url===oldWeibo),'窗外旧帖不应登记为标题线索')
  assert.ok(!h.items().some(i=>i.url===oldSina||i.url===oldWeibo),'窗外旧帖不应进入识别条目')
  // 日期待核行核实出旧日期（窗外）→ 微博原帖按 7 日窗口归档，不送付费识别。
  const h2=harness([posts,WEIBO_ACCOUNT],{answer:d=>scene(d,'原神','星屿邮局')})
  const stale=midOf('2026-12-20','09:00')
  const staleWeibo='https://weibo.com/2/detail/'+stale
  weiboPage(h2.pages,{url:staleWeibo,postId:stale,accountName:原神.name,accountUid:原神.id,
    shown:'12-20 09:00',stamp:'2026-12-20 09:00:40',text:body})
  // 列表显示晚于核读时刻（待核），实际主帖编号还原为 12-20（窗外）。
  feedList(h2.pages,原神,[{mid:stale,time:'2026-12-31 23:30',text:body}])
  await h2.scan('stalearchive')
  await h2.run('recognize')
  const item=h2.items().find(i=>i.url===staleWeibo)
  assert.ok(item?.archived===true,'窗外微博原帖应归档')
  assert.equal(item.title.status,'skipped')
  assert.match(item.title.reason,/归档/)
  assert.equal(h2.sent.some(s=>s.ids.includes(item.docId)),false,'已归档的窗外原帖不应再送模型')
})

test('修复⑤：识别阶段不替平台源补读原文，单批核读量不突破 maxPostReads 上限',async()=>{
  const h=harness([posts,WEIBO_ACCOUNT],{maxPostReads:1,
    answer:d=>scene(d,'王者荣耀','喜羊羊与灰太狼')})
  const body='王者荣耀宣布与喜羊羊与灰太狼联动，本次联动内容今日上线。'
  const mids=[midOf('2026-12-28','10:00'),midOf('2026-12-29','10:00'),midOf('2026-12-30','10:00')]
  const rows=mids.map((mid,i)=>({mid,time:`2026-12-${28+i} 10:00`,text:body}))
  for (const [i,mid] of mids.entries()) {
    weiboPage(h.pages,{url:'https://weibo.com/2/detail/'+mid,postId:mid,accountName:王者.name,
      accountUid:王者.id,shown:`12-${28+i} 10:00`,stamp:`2026-12-${28+i} 10:00:40`,text:body})
  }
  feedList(h.pages,王者,rows)
  await h.scan('cap')
  const weiboReads=h.reads.filter(u=>u.startsWith('https://weibo.com/2/detail/'))
  assert.equal(weiboReads.length,1,'单批免费核读量应受 maxPostReads=1 限制')
  await h.run('recognize')
  assert.equal(h.reads.filter(u=>u.startsWith('https://weibo.com/2/detail/')).length,1,
    '识别阶段不得补读平台源原文，突破核读上限')
  const docless=h.items().filter(i=>i.sourceId===posts)
  assert.ok(docless.length>=2,'未核读到原文的列表行应登记以对账')
  for (const i of docless) {
    assert.equal(i.body.status,'excluded','未取得原文的列表行正文应排除')
    assert.match(i.body.reason,/待原帖核读|本轮限读/)
  }
  const bodySent=h.sent.filter(s=>s.stage==='body')
  assert.ok(bodySent.length<=1,'识别阶段只应对已核读到原文的条目发正文请求')
})

test('修复③：请求编号为数字 MID 时必须等于实际主帖记录编号',async()=>{
  // parseWeibo 层（platform-posts.test 另有端口级断言）；这里验证全流程不会把错配主帖当正文。
  const h=harness([posts,WEIBO_ACCOUNT],{answer:d=>scene(d,'王者荣耀','喜羊羊与灰太狼')})
  const requested=midOf('2026-12-28','10:00'),actual=midOf('2026-12-29','10:00')
  const body='王者荣耀 × 喜羊羊与灰太狼联动来袭，联动内容今日上线。'
  weiboPage(h.pages,{url:'https://weibo.com/2/detail/'+requested,postId:actual,accountName:王者.name,
    accountUid:王者.id,shown:'12-29 10:00',stamp:'2026-12-29 10:00:40',text:body})
  feedList(h.pages,王者,[{mid:requested,time:'2026-12-28 10:00',text:body}])
  await h.scan('mismatch')
  await h.run('recognize')
  const doc=h.file('raw').items.find(d=>d.url==='https://www.sina.cn/news/detail/'+requested+'.html' ||
    d.url==='https://weibo.com/2/detail/'+requested)
  assert.ok(doc?.unavailable,'编号错配的主帖不应成为可用原文')
  assert.equal(h.items().some(i=>i.sourceId===WEIBO_ACCOUNT && !i.unavailable),false)
})

// ---- 复核遗留 4 项（2026-12-31 复核）----

test('复核①：微博核验失败回退新浪详情时仍按 MID 日期守窗口；日期待核且读取失败不送标题模型',async()=>{
  const h=harness([posts,WEIBO_ACCOUNT],{answer:d=>scene(d,'王者荣耀','喜羊羊与灰太狼')})
  const mid=midOf('2026-12-24','10:00')   // MID 真实发布日 12-24（窗外）
  const body='王者荣耀 × 喜羊羊与灰太狼联动来袭，联动内容今日上线。'
  // 列表与新浪详情都显示 12-26；微博页显示时间与 MID 不符 → 核验失败并回退新浪详情。
  weiboPage(h.pages,{url:'https://weibo.com/2/detail/'+mid,postId:mid,accountName:王者.name,
    accountUid:王者.id,shown:'12-26 10:00',stamp:'2026-12-26 10:00:40',text:body})
  const listUrl=sinaDetail(h.pages,王者,mid,'2026-12-26 10:00',body)
  feedList(h.pages,王者,[{mid,time:'2026-12-26 10:00',text:body}])
  await h.scan('mismatchdate')
  await h.run('recognize')
  const doc=h.file('raw').items.find(d=>d.url===listUrl)
  assert.equal(doc?.dateConflict,true,'回退详情日期与 MID 发布日不符时应标日期待核')
  const item=h.items().find(i=>i.url===listUrl)
  assert.ok(!item || ['skipped','excluded'].includes(item.body.status),
    '日期待核行不应进入正文识别：'+JSON.stringify(item?.body))
  assert.equal(h.sent.filter(s=>s.stage==='title').length,0,'日期待核行不应送付费标题模型')
  const first=await h.run('plan','--no-images')
  assert.equal(first.planned,0,'日期不符的旧帖不应拟新增')

  // 日期待核且读取失败（未来显示时间 + 两个入口都读不到）同样不送标题模型。
  const h2=harness([posts,WEIBO_ACCOUNT],{answer:d=>scene(d,'王者荣耀','喜羊羊与灰太狼')})
  const pendingMid=midOf('2026-12-31','23:30')   // 晚于 21:00 核读时刻 → 待核
  feedList(h2.pages,王者,[{mid:pendingMid,time:'2026-12-31 23:30',text:body}])
  await h2.scan('pendingfail')
  await h2.run('recognize')
  assert.equal(h2.sent.filter(s=>s.stage==='title').length,0,'日期待核且读取失败不应送标题模型')
  const second=await h2.run('plan','--no-images')
  assert.equal(second.planned,0)
})

test('复核②：同帖同时由账号列表与报道外链发现时，合并保留授权入口与 via，不误判正文未授权',async()=>{
  const h=harness([posts,'socialbeta-index',WEIBO_ACCOUNT,'linked-weibo'],{media:true,
    answer:d=>scene(d,'王者荣耀','喜羊羊与灰太狼')})
  const mid=midOf('2026-12-30','10:00'),weiboUrl='https://weibo.com/2/detail/'+mid
  const body='王者荣耀 × 喜羊羊与灰太狼联动来袭，联动内容今日上线。'
  weiboPage(h.pages,{url:weiboUrl,postId:mid,accountName:王者.name,accountUid:王者.id,
    shown:'12-30 10:00',stamp:'2026-12-30 10:00:40',text:body})
  feedList(h.pages,王者,[{mid,time:'2026-12-30 10:00',text:body}])
  const media=sources.find(s=>s.id==='socialbeta-index'),report=media.url+'/59999'
  const articleBody='王者荣耀 × 喜羊羊与灰太狼联动来袭，更多详情见品牌官方微博。'
  h.pages.set(media.url,'<li><div class="tit"><a href="'+report+'">品牌冬日联动上新</a></div>'+
    '<div class="date">2026-12-31</div></li>')
  h.pages.set(report,'<title>品牌冬日联动上新｜SocialBeta</title><div class="info_cam">2026-12-31'+
    '<a href="'+weiboUrl+'">原文</a></div><div class="cont_cam"><div class="content"><p>'+
    articleBody+' '+weiboUrl+'</p></div></div>')
  await h.scan('merge')
  await h.run('recognize')
  const titles=h.file('titles')
  assert.ok(titles.some(t=>t.sourceId===WEIBO_ACCOUNT&&t.url===weiboUrl),'直接发现入口未登记')
  assert.ok(titles.some(t=>t.sourceId==='linked-weibo'&&t.url===weiboUrl&&t.via===report),'外链入口未登记')
  const item=h.items().find(i=>i.url===weiboUrl)
  assert.ok(item,'合并后的原帖条目缺失')
  assert.equal(item.body.status,'recognized','合并后正文被误判未授权：'+item.body.reason)
  assert.equal(item.sourceId,WEIBO_ACCOUNT,'直接发现入口被外链合并覆盖')
  await h.run('plan','--no-images')
  assert.ok(h.file('pool').proposed.some(r=>r.url===weiboUrl),'合并后应正常进入拟新增')
})

test('复核③：平台账号新浪回退不跟读正文里的其他微博链接，核读量不突破 maxPostReads',async()=>{
  const h=harness([posts,WEIBO_ACCOUNT],{maxPostReads:1,
    answer:d=>scene(d,'王者荣耀','喜羊羊与灰太狼')})
  const mid=midOf('2026-12-28','10:00'),other=midOf('2026-12-28','11:00')
  const otherUrl='https://weibo.com/2/detail/'+other
  const body='王者荣耀 × 喜羊羊与灰太狼联动来袭，详见 '+otherUrl
  // 列表行引用 mid；微博页缺失 → 回退新浪详情（正文带另一条微博链接）。
  sinaDetail(h.pages,王者,mid,'2026-12-28 10:00',body)
  feedList(h.pages,王者,[{mid,time:'2026-12-28 10:00',text:body}])
  weiboPage(h.pages,{url:otherUrl,postId:other,accountName:王者.name,accountUid:王者.id,
    shown:'12-28 11:00',stamp:'2026-12-28 11:00:40',text:'另一条帖子'})
  await h.scan('nofollow')
  assert.equal(h.reads.filter(u=>u.includes(other)).length,0,'平台账号回退正文不应跟读其他微博 MID')
  const readMids=new Set(h.reads.flatMap(u=>[mid,other].filter(m=>u.includes(m))))
  assert.deepEqual([...readMids],[mid],'单批核读的不同 MID 数不应超出 maxPostReads')
})
