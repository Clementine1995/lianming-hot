// 第二阶段·公开微信图文与微博主帖接入。全程离线：载荷结构按 2026-12-30 实测公开原页逐段复刻。
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {execute} from '../daily.mjs'
import {discover} from '../discover.mjs'
import {parseWeibo,parseWeixin,platformLink,publisherIdentity} from '../platform-posts.mjs'

const {sources}=JSON.parse(readFileSync(new URL('../../sources.json',import.meta.url),'utf8'))
const source=id=>sources.find(s=>s.id===id)
const date='2026-12-20',media='socialbeta-index',posts='brand-posts'
const popmart=source(posts).accounts.find(a=>a.brand==='泡泡玛特'), miniso=source(posts).accounts.find(a=>a.brand==='名创优品')
const announcement='霸王茶姬携手逆水寒共同推出主题门店活动，本次合作自即日在全国门店开展。'
const recommend='相关推荐：某艺人分手八卦，与本场无关的营销号内容。'
const blocked='与本场无关的推荐条目正文。'
// 数字编号右移 22 位加固定偏移即发布秒。夹具按同一算法生成，使编号与显示时间互相自证。
const midOf=(day,time)=>String(((BigInt(Math.floor(Date.parse(day+'T'+time+':00+08:00')/1000))-
  515483462n)<<22n)+123n)
const mid=midOf(date,'11:07'), other=midOf('2026-12-19','09:30')
const bid='RmCIGcdny', weiboUrl='https://weibo.com/2/detail/'+bid
const weixinUrl='https://mp.weixin.qq.com/s/BrandArticleFixture12345678'
const industryUrl='https://mp.weixin.qq.com/s/CleRoundupFixture1234567890ab'
const miniUrl='https://mp.weixin.qq.com/s/MiniSoArticleFixture123456789a'
const info=url=>'<a href="'+url+'">原文链接</a>'

// 实测原页把主帖写成一条 {"id","uid","header":{...},"content":{...,"text"}}，推荐区条目只带自己的 text。
function weiboRecord({postId=mid,accountUid,accountName,shown,body,badge}) {
  return '1:{"data":{"id":"'+postId+'","uid":"'+accountUid+'","header":{"avatar":"https://x/a.jpg",'+
    (badge?'"verified":"vblue",':'')+'"name":"'+accountName+'","source":"来自 微博网页版","createAt":"'+shown+'",'+
    '"vip":{"level":7}},"content":{"id":"'+postId+'","uid":"'+accountUid+'","card":{"name":"CardVideo"},'+
    '"cardName":"video","text":'+JSON.stringify(body)+'}}}'
}
function weibo(pages,{url=weiboUrl,text=announcement,recordText,ogtitle='霸王茶姬逆水寒主题门店今日开展',route=true,
  badge=true,stamp=date+' 11:07:40',shown='12-20 11:07',postId=mid,accountName='霸王茶姬CHAGEE',
  accountUid='5652018762',records=1,recommendText=recommend,cardName,repost=false,ld=true}={}) {
  const cardBody=repost?'转发微博\n'+text:text, payloadText=recordText??text
  const push=text=>'<script>self.__next_f.push([1,'+JSON.stringify(text)+'])</script>'
  const items=Array.from({length:20},(_,k)=>({id:'538100000000000'+(k%10),text:recommendText+k}))
  const recommendBlock='2:{"items":'+JSON.stringify(items)+'}'
  const head='<title>微博正文</title>'+
    '<meta name="author" content="'+accountName+'"><meta property="og:title" content="'+ogtitle+'">'+
    '<meta property="og:url" content="'+url+'"><meta property="article:published_time" content="'+stamp+'">'+
    (ld?'<script type="application/ld+json">'+JSON.stringify({'@type':'Article',url,datePublished:stamp,
      author:{'@type':'Person',name:accountName,url:'https://weibo.com/u/'+accountUid}})+'</script>':'')
  const card='<div class="s__cardSingle"><div class="s__header"><div class="s__nameLine">'+
      '<span class="s__name">'+(cardName??accountName)+'</span></div>'+
      '<div class="s__meta"><span>'+shown+'</span><span>来自 微博网页版</span></div>'+
      (badge?'<span class="s__verified s__verifiedBlue" title="vblue">V</span>':'')+'</div>'+
      '<div class="s__content"><div class="s__contentStack"><div class="s__htmlText">'+cardBody+'</div>'+
      (repost?'<div class="s__repost"><div class="s__htmlText">被转发的原博内容</div></div>':'')+
      '</div></div></div>'+
    '<div class="s__recommend">'+Array.from({length:20},(_,i)=>'<div class="s__recommendItem">'+
      recommendText+i+'</div>').join('')+'</div>'
  const routeBlock=push('0:{"P":null,"c":["","2","detail","'+
    (route?url.split('/').pop():'9999999999999999')+'"],"q":""}')
  const record=weiboRecord({postId,accountUid,accountName,shown,body:payloadText,badge})
  pages.set(url,head+card+routeBlock+
    Array.from({length:records},()=>push(record+recommendBlock)).join(''))
  return url
}
function weixin(pages,{url=weixinUrl,accountName='霸王茶姬CHAGEE',gh='gh_006avigWly8h',ghName=accountName,
  title='霸王茶姬与逆水寒的冬天',
  varTitle=title,ct=Math.floor(Date.parse(date+'T09:00:00+08:00')/1000),time=ct,biz='MzIwMjIxNjM4NA==',
  sn='46ac424c91429185f7597bafa1c815fb',msgId='2649878352',idx='1',link=url,body='<section><p>'+announcement+
  '</p></section>',notice=false,reprint=false}={}) {
  pages.set(url,'<meta property="og:title" content="'+title+'"><meta property="og:url" content="'+url+'">'+
    '<div id="profileBt"><a id="js_name">'+accountName+'</a></div>'+
    '<script>var ct="'+ct+'",create_time="'+time+'"*1,biz="'+biz+'",sn="'+sn+'",mid="'+msgId+'",idx="'+idx+
    '",msg_link="'+link+'",msg_source_url="'+(reprint?'https://mp.weixin.qq.com/s/OtherAccountFixture1234567a':'')+
    '";nickname = htmlDecode("'+accountName+'"); var msg_title=\''+varTitle+'\';</script>'+
    '<script>window.account={user_name: \''+gh+'\',\n nick_name: \''+ghName+"'"+
    ', round_head_img: \'https://x/a.png\'};</script>'+
    (notice?'<div class="weui-msg"><div class="weui-msg__title">该内容已被发布者删除</div></div>':
      '<div id="js_content">'+body+'</div><div class="rich_media_area_extra">往期推荐：与本场无关的旧文。</div>'))
  return url
}
function news(pages,rows) {
  pages.set(source(media).url,rows.map(([title,body,link=''],i)=>{
    const url=source(media).url+'/'+(50001+i)
    pages.set(url,'<title>'+title+'｜SocialBeta</title><div class="info_cam">'+date+link+'</div>'+
      '<div class="cont_cam"><div class="content"><p>'+body+'</p></div></div>')
    return '<li><div class="tit"><a href="'+url+'">'+title+'</a></div><div class="date">'+date+'</div></li>'
  }).join(''))
}
const scene=(d,brand='霸王茶姬',ip='逆水寒')=>({docId:d.docId,type:'collab',announcement:'claimed',
  participants:[{name:brand,role:'brand',refs:[1]},{name:ip,role:'ip',refs:[1]}],
  issuer:{name:brand,refs:[1]},market:'cn',marketEvidence:[{scope:'全国门店',refs:[1]}]})
const uncertain=d=>({docId:d.docId,type:'uncertain',announcement:'unconfirmed',participants:[],
  market:'unknown',missing:['participants']})
const announced=d=>d.sentences?.[0]?.[1]===announcement
function native(ids,pages,{answer=d=>announced(d)?[scene(d)]:[uncertain(d)],scope=ids,entries=ids.map(source)}={}) {
  const disk={'ledger.json':{_meta:{historicalReserved:488440}},
    'deepseek.json':{collect:true,recognition:{titles:scope,bodies:scope}}}
  const storage={read:(k,v)=>structuredClone(disk[k]??v),save:(k,v)=>{disk[k]=JSON.parse(JSON.stringify(v))}}
  const sent=[],reads=[]
  const read=async url=>{
    reads.push(url)
    if (!pages.has(url)) throw Object.assign(Error('缺离线页面'),{status:403})
    return pages.get(url)
  }
  let now=Date.parse(date+'T12:00:00Z'),batch
  const model={send:async (_,payload,objectMode)=>{
    if (!payload) return 2000000
    assert.equal(objectMode,true)
    const {stage,documents}=JSON.parse(JSON.parse(payload).messages[1].content)
    const response={schemaVersion:1,stage,results:documents.toReversed().flatMap(stage==='title'?titleResult:answer)}
    sent.push({stage,documents,response})
    return {usage:{input:100,hit:0,output:50},rows:[response]}
  }}
  const run=(mode,...args)=>execute(['--'+mode,'--batch',batch,...args],{clock:()=>now,storage,model,
    readArticle:read,delayMs:0,collect:opts=>discover({...opts,read,delayMs:0,sources:entries})})
  return {run,reads,sent,disk,
    scan:name=>{batch=new Date(now).toISOString().slice(0,10)+'-'+name;return run('scan','--sources',ids.join(','))},
    get:k=>disk['daily/'+batch+'/'+k+'.json'],
    plan:async()=>(await run('plan','--no-images')).planned,
    docs:stage=>sent.filter(s=>s.stage===stage).flatMap(s=>s.documents)}
}
const titleResult=d=>({docId:d.docId,type:'uncertain',announcement:'unknown',participants:[],
  market:'unknown',needsBody:true})

test('公开原帖网址形态：只认单篇编号，长链、话题页和带令牌参数都不采信',()=>{
  assert.deepEqual(platformLink('https://weibo.com/1726303567/'+bid),
    {sourceId:'linked-weibo',url:weiboUrl,alias:'https://weibo.com/1726303567/'+bid})
  assert.equal(platformLink('https://m.weibo.cn/status/'+mid+'?jumpfrom=weibocom').url,
    'https://weibo.com/2/detail/'+mid)
  assert.equal(platformLink('https://mp.weixin.qq.com/s/BrandArticleFixture12345678?scene=1').alias,
    'https://mp.weixin.qq.com/s/BrandArticleFixture12345678?scene=1')
  assert.match(platformLink('https://weibo.com/2/detail/'+mid+'?token=abc').reason,/未知参数/)
  assert.equal(platformLink('https://weibo.com/2209528855/Rx7Qy1HX5?refer_flag=1001030103_').url,
    'https://weibo.com/2/detail/Rx7Qy1HX5')
  assert.match(platformLink('http://mp.weixin.qq.com/s?__biz=Mzkx&mid=2247&idx=1&sn=b945b633').reason,
    /公众号长链接含参数/)
  assert.equal(platformLink('https://weibo.com/u/1726303567'),undefined)
  assert.match(platformLink('https://mp.weixin.qq.com/s/short').reason,/编号形态不符/)
})

test('微博主帖必须自证同一条记录：编号、账号、时间、正文任一错配都不取',()=>{
  const pages=new Map(),base=pages.get(weibo(pages))
  const p=parseWeibo(base,weiboUrl)
  assert.deepEqual([p.account,p.accountId,p.postId,p.date],[ '霸王茶姬CHAGEE','5652018762',mid,date])
  assert.equal(p.body,announcement)
  assert.equal(p.bodyDigest.length,64)
  assert.doesNotMatch(p.body,/分手八卦|推荐条目/)
  const err=build=>{try {parseWeibo(build(),weiboUrl);return ''} catch(e) {return e.message}}
  // 请求编号没在路由里回显：可能是跳到另一条帖子
  assert.match(err(()=>pages.get(weibo(pages,{url:weiboUrl,route:false}))),/未按请求编号渲染/)
  // 卡片署名与主帖记录账号不同：页面混排或账号改名
  assert.match(err(()=>pages.get(weibo(pages,{url:weiboUrl,cardName:'另一个账号'}))),/卡片署名与主帖记录账号不一致/)
  // 卡片显示时间与记录 createAt 不同
  assert.match(err(()=>pages.get(weibo(pages,{url:weiboUrl,shown:'12-20 10:00',
    stamp:date+' 10:00:00'}))),/卡片显示时间与主帖记录不一致|发布时间/)
  // 正文与主帖记录的 text 不同（拿推荐区文字顶替）
  assert.match(err(()=>pages.get(weibo(pages,{url:weiboUrl,recordText:blocked}))),
    /卡片正文与主帖记录不一致/)
  // 页面同时给出两条主帖记录（转发或嵌套）
  assert.match(err(()=>pages.get(weibo(pages,{url:weiboUrl,records:2}))),/主帖记录不唯一/)
  assert.match(err(()=>pages.get(weibo(pages,{url:weiboUrl,repost:true}))),/转发/)
  // 没有蓝 V 仍读完整正文，但不凭同名认定为官方账号。
  assert.equal(p.certified,true)
  const plain=parseWeibo(pages.get(weibo(pages,{badge:false})),weiboUrl)
  assert.deepEqual(plain,{...p,certified:false})
  assert.ok(!publisherIdentity({...plain,sourceId:'linked-weibo'},[plain.account]).verified)
  // 结构化信息指向另一条帖子
  assert.match(err(()=>pages.get(weibo(pages,{url:weiboUrl,postId:other}))),/帖子编号与发布时间对不上/)
  assert.match(err(()=>'<title>Sina Visitor System</title><div>请完成验证</div>'),/访客验证页/)
})
test('无蓝 V 的公开主帖进入正文识别，仅凭同名不签发官宣',async()=>{
  const pages=new Map()
  news(pages,[['霸王茶姬与逆水寒主题门店','门店活动消息见原帖。',info(weiboUrl)]])
  weibo(pages,{accountName:'霸王茶姬',badge:false})
  const m=native([media],pages,{scope:[media,'linked-weibo']})
  await m.scan('unverified')
  await m.run('recognize')
  assert.ok(m.docs('body').some(announced))
  await m.plan()
  const row=m.get('pool').proposed.find(r=>r.url===weiboUrl)
  assert.equal(row.official,undefined)
})
test('微博相对时间也要与编号自洽，编号对不上时不猜年份',()=>{
  const pages=new Map(),hour=new Date(Date.now()-3600*1000)
  const local=new Date(hour.getTime()+8*3600000).toISOString()
  const day=local.slice(0,10),hhmm=local.slice(11,16),fresh=midOf(day,hhmm)
  const build=over=>pages.get(weibo(pages,{url:weiboUrl,shown:'1小时前',
    stamp:day+' '+hhmm+':30',postId:fresh,...over}))
  const p=parseWeibo(build(),weiboUrl)
  assert.deepEqual([p.date,p.postId],[day,fresh])
  const stale=midOf('2025-01-05','08:00')
  assert.match(err(()=>build({postId:stale,stamp:'2025-01-05 08:00:00'})),/帖子编号与发布时间对不上/)
  assert.match(err(()=>build({shown:'昨天 08:00'})),/帖子编号与发布时间对不上/)
  function err(build2) {try {parseWeibo(build2(),weiboUrl);return ''} catch(e) {return e.message}}
})
test('公众号图文按 gh_ 数字标识、链接自指和两处时间建档；转载与页面提示只留原因',()=>{
  const pages=new Map()
  const p=parseWeixin(pages.get(weixin(pages)),weixinUrl)
  assert.deepEqual([p.account,p.accountId,p.accountBiz,p.postId,p.msgId,p.date],
    ['霸王茶姬CHAGEE','gh_006avigWly8h','MzIwMjIxNjM4NA==','46ac424c91429185f7597bafa1c815fb','2649878352-1',date])
  assert.equal(p.bodyDigest.length,64)
  assert.doesNotMatch(p.body,/往期推荐/)
  const err=build=>{try {const r=parseWeixin(build(),weixinUrl);return r.reprint?'reprint':''} catch(e) {return e.message}}
  assert.equal(err(()=>pages.get(weixin(pages,{url:weixinUrl,reprint:true}))),'reprint')
  assert.match(err(()=>pages.get(weixin(pages,{url:weixinUrl,ghName:'另一个公众号'}))),/账号数字标识同条记录/)
  assert.match(err(()=>pages.get(weixin(pages,{url:weixinUrl,link:weixinUrl.replace(/\/s\/./,'/x')}))),
    /编号与原页规范链接不符/)
  assert.match(err(()=>pages.get(weixin(pages,{url:weixinUrl,varTitle:'页面改写标题'}))),/标题不一致/)
  assert.match(err(()=>pages.get(weixin(pages,{url:weixinUrl,time:ct()+60}))),/发布时间未两处对上/)
  assert.match(err(()=>pages.get(weixin(pages,{url:weixinUrl,idx:''}))),/图文编号未在原页回显/)
  assert.match(err(()=>pages.get(weixin(pages,{url:weixinUrl,notice:true}))),/该内容已被发布者删除/)
  assert.match(err(()=>pages.get(weixin(pages,{url:weixinUrl,body:'<section><p>来源：另一公众号原文</p></section>'}))),
    /reprint/)
  function ct() {return Math.floor(Date.parse(date+'T09:00:00+08:00')/1000)}
})
test('官方身份只认数字账号 ID 命中已核配置或逐字署名，昵称近似一律不签发',()=>{
  const post={sourceId:'linked-weibo',account:popmart.name,accountId:popmart.id,certified:true}
  assert.deepEqual(publisherIdentity(post,['泡泡玛特','星屿邮局']).verified,true)
  assert.match(publisherIdentity(post,['泡泡玛特']).basis,/已核账号数字ID/)
  // 同名但认证主体不是该品牌、或账号 ID 不属于配置账号：都不算
  assert.match(publisherIdentity({...post,accountId:'9999999999'},['泡泡玛特']).reason,/昵称无法核实/)
  assert.match(publisherIdentity(post,['星屿邮局']).reason,/不是本场宣布方/)
  // 霸王茶姬CHAGEE 已于 2026-12-31 接入配置账号；未收录的同类账号仍不能凭昵称近似签发。
  assert.match(publisherIdentity({sourceId:'linked-weibo',account:'茶姬规划局',accountId:'5652018999',
    certified:true},['霸王茶姬']).reason,/昵称无法核实/)
  assert.match(publisherIdentity({sourceId:'linked-weibo',account:'泡泡玛特粉丝团',accountId:'9999999999',
    certified:true},['泡泡玛特']).reason,/昵称无法核实/)
  // 线索号与渠道号即使 ID 命中，认证核验不通过也不能自证官宣
  assert.match(publisherIdentity({sourceId:'linked-weibo',account:source(posts).accounts.find(a=>a.role==='lead').name,
    accountId:source(posts).accounts.find(a=>a.role==='lead').id,certified:true},['肯德基']).reason,/认证主体/)
  // 逐字署名 + 平台认证标识可以自证；无认证标识则不行
  assert.match(publisherIdentity({sourceId:'linked-weibo',account:'星屿邮局',accountId:'7777777777',
    certified:true},['星屿邮局']).basis,/逐字一致/)
  assert.match(publisherIdentity({sourceId:'linked-weibo',account:'星屿邮局',accountId:'7777777777',
    certified:false},['星屿邮局']).reason,/昵称无法核实/)
})

test('已核品牌账号的公开微博主帖：读取、识别、建档，并完整保留编号账号版本与入口',async()=>{
  const pages=new Map(),report=source(media).url+'/50001'
  const post='泡泡玛特｜共鸣GONG《海绵宝宝》比奇堡的居民们搞怪毛绒第三弹今日开售，本次在全国门店发售。'
  news(pages,[['泡泡玛特与星屿邮局主题店','据网络消息，泡泡玛特或将与星屿邮局合作，具体安排尚未公布。',
    info('https://weibo.com/'+popmart.id+'/'+bid)]])
  weibo(pages,{url:weiboUrl,postId:midOf(date,'11:07'),accountName:popmart.name,accountUid:popmart.id,
    text:post,ogtitle:'比奇堡的居民们搞怪毛绒第三弹'})
  const m=native([media],pages,{scope:[media,'linked-weibo'],
    answer:d=>announced(d)?[scene(d)]:d.sentences?.[0]?.[1]===post?
      [scene(d,'泡泡玛特','海绵宝宝')]:[uncertain(d)]})
  await m.scan('weibo')
  assert.ok(m.get('titles').some(t=>t.sourceId==='linked-weibo'&&t.url===weiboUrl&&
    t.alias==='https://weibo.com/'+popmart.id+'/'+bid&&t.via===report&&t.postId===midOf(date,'11:07')&&
    t.accountId===popmart.id&&t.account===popmart.name&&t.bodyDigest?.length===64),'原帖线索缺追溯字段')
  const {summary}=await m.run('recognize')
  assert.equal(m.reads.filter(u=>u===weiboUrl).length,1)
  const bodies=m.docs('body').map(d=>d.sentences.map(x=>x[1]).join(''))
  assert.ok(bodies.includes(post),'微博主帖原句未进入正文识别')
  assert.ok(bodies.every(b=>!/分手八卦|相关推荐/.test(b)),'推荐区内容混进了正文')
  assert.equal(await m.plan(),1)
  const row=m.get('pool').proposed.find(r=>r.url===weiboUrl)
  assert.deepEqual([row.brand,row.ip_name,row.pub_date,row.region],[popmart.brand,'海绵宝宝',date,'cn'])
  assert.deepEqual([row.official.action,row.official.postId,row.official.accountId,row.official.account,
    row.official.version,row.official.url],[ '已核官宣',midOf(date,'11:07'),popmart.id,popmart.name,
    row.official.version,weiboUrl])
  assert.match(row.official.basis,/已核账号数字ID/)
  assert.equal(row.official.version.length,64)
  const origin=m.get('evidence').candidates.find(c=>c.url===weiboUrl).origin
  assert.deepEqual([origin.via,origin.sourceId,origin.account,origin.postId,origin.accountId,
    origin.bodyDigest.length],[report,'linked-weibo',popmart.name,midOf(date,'11:07'),popmart.id,64])
})
test('未配置品牌号只凭昵称相似不算官宣：原帖仍识别，但保留待核原因',async()=>{
  const pages=new Map(),report=source(media).url+'/50001'
  news(pages,[['霸王茶姬与逆水寒主题门店','据网络消息，霸王茶姬与逆水寒或将合作，具体安排尚未公布。',
    info(weixinUrl)]])
  weixin(pages)
  const m=native([media],pages,{scope:[media,'linked-weixin']})
  await m.scan('nickname')
  await m.run('recognize')
  assert.equal(m.reads.filter(u=>u===weixinUrl).length,1)
  assert.equal(await m.plan(),0)
  const row=m.get('pool').proposed.find(r=>r.url===weixinUrl)
  assert.equal(row.official,undefined,'昵称近似不能签发一手依据')
  const skipped=m.get('admission').skipped.find(x=>x.url===weixinUrl)
  assert.match(skipped.reason,/一手依据|待核/)
  assert.equal(m.get('evidence').candidates.find(c=>c.url===weixinUrl).origin.account,'霸王茶姬CHAGEE')
})
test('公众号图文按原页署名建档；行业号盘点稿只作线索保留原因，不签发一手依据',async()=>{
  const pages=new Map()
  news(pages,[['名创优品与星屿邮局主题店','据网络消息，名创优品或与星屿邮局合作，安排尚未公布。',info(miniUrl)],
    ['一周授权市场速览','本周多个品牌推出节日限定合作。',info(industryUrl)]])
  const mini='名创优品携手《星屿邮局》共同推出主题店活动，本次合作自即日在全国门店开展。'
  weixin(pages,{url:miniUrl,accountName:miniso.name,gh:'gh_2205447082',
    title:'名创优品与星屿邮局主题店',body:'<section><p>'+mini+'</p></section>'})
  weixin(pages,{url:industryUrl,accountName:'CLE中国授权展',gh:'gh_343ef7fa4376',title:'一周授权市场速览',
    body:'<section><p>瑞幸即享咖啡联动面包超人推出圣诞限定浓缩咖啡液。</p></section>'+
      '<section><p>库迪咖啡联合蓝精灵推出太妃燕麦椰拿铁等圣诞主题特调。</p></section>'})
  const m=native([media],pages,{scope:[media,'linked-weixin'],
    answer:d=>d.title==='一周授权市场速览'?industryScenes(d):d.sentences?.[0]?.[1]===mini?
      [scene(d,'名创优品','星屿邮局')]:[uncertain(d)]})
  await m.scan('weixin')
  await m.run('recognize')
  assert.equal(await m.plan(),1,JSON.stringify(m.get('admission').skipped))
  const {items,skipped}=m.get('admission')
  assert.deepEqual(items.map(x=>x.base.url),[miniUrl])
  assert.equal(items[0].base.source,miniso.name+'·公众号原帖')
  const held=skipped.filter(x=>x.url===industryUrl)
  assert.equal(held.length,2)
  // 行业号盘点稿按段落拆成两场，逐场保留原因，不影响同批其它稿件。
  assert.ok(held.every(x=>/一手依据/.test(x.reason)),JSON.stringify(held.map(x=>x.reason)))
  assert.deepEqual(held.map(x=>x.fragmentId),['s1','s2'])
  assert.equal(m.reads.filter(u=>u===industryUrl).length,1)
  function industryScenes(d) {
    return [{docId:d.docId,fragmentId:'s1',type:'collab',announcement:'claimed',
        participants:[{name:'瑞幸',role:'brand',refs:[1]},{name:'面包超人',role:'ip',refs:[1]}],
        issuer:{name:'瑞幸',refs:[1]},market:'cn'},
      {docId:d.docId,fragmentId:'s2',type:'collab',announcement:'claimed',
        participants:[{name:'库迪咖啡',role:'brand',refs:[2]},{name:'蓝精灵',role:'ip',refs:[2]}],
        issuer:{name:'库迪咖啡',refs:[2]},market:'cn'}]
  }
})
test('已核账号但不是本场宣布方、以及转载原帖都不签发一手依据',async()=>{
  const pages=new Map(),report=source(media).url+'/50001'
  const post='共鸣GONG携手《海绵宝宝》推出系列毛绒，本条由泡泡玛特账号发布，本次在全国门店发售。'
  news(pages,[['两条原帖动态','本周多个品牌公布合作安排。',info('https://weibo.com/'+popmart.id+'/'+bid)+
    '<a href="'+industryUrl+'">查看原文</a>']])
  weibo(pages,{url:weiboUrl,postId:midOf(date,'11:07'),accountName:popmart.name,accountUid:popmart.id,text:post})
  weixin(pages,{url:industryUrl,accountName:'CLE中国授权展',reprint:true})
  const m=native([media],pages,{scope:[media,'linked-weibo','linked-weixin'],
    answer:d=>d.sentences?.[0]?.[1]===post?[scene(d,'共鸣GONG','海绵宝宝')]:[uncertain(d)]})
  await m.scan('identity')
  await m.run('recognize')
  assert.equal(await m.plan(),0)
  const skipped=m.get('admission').skipped.map(x=>x.reason)
  assert.ok(skipped.some(r=>/一手依据/.test(r)),JSON.stringify(skipped))
  assert.ok(m.get('titles').some(t=>t.url===industryUrl&&/转载/.test(t.reason??'')),'转载未留原因')
})
test('原帖受限、仅有图片或编号不一致时只留失败原因，其他来源不受影响',async()=>{
  const pages=new Map()
  const wall='https://weibo.com/2/detail/5381000000000001',gone='https://mp.weixin.qq.com/s/DeletedArticleFixture12345a'
  const mini='名创优品携手《星屿邮局》共同推出主题店活动，本次合作自即日在全国门店开展。'
  news(pages,[['名创优品与星屿邮局主题店','名创优品宣布与星屿邮局合作，主题店于12月20日在杭州门店开展。',
    info(wall)+'<a href="'+gone+'">查看原文</a><a href="'+miniUrl+'">公众号</a>']])
  pages.set(wall,'<title>Sina Visitor System</title><div>请完成验证后继续访问</div>')
  weixin(pages,{url:gone,notice:true})
  weixin(pages,{url:miniUrl,accountName:miniso.name,gh:'gh_2205447082',title:'名创优品与星屿邮局主题店',
    body:'<section><p>'+mini+'</p></section>'})
  const m=native([media],pages,{scope:[media,'linked-weixin','linked-weibo'],
    answer:d=>d.sentences?.[0]?.[1]===mini?[scene(d,'名创优品','星屿邮局')]:[uncertain(d)]})
  await m.scan('blocked')
  await m.run('recognize')
  await m.plan()
  const reasons=m.get('titles').filter(t=>t.reason).map(t=>t.reason)
  assert.ok(reasons.includes('微博访客验证页，未取主帖'),JSON.stringify(reasons))
  assert.ok(reasons.includes('公众号页面提示：该内容已被发布者删除'),JSON.stringify(reasons))
  const planned=m.get('admission').items.map(x=>x.base.url)
  assert.ok(planned.includes(miniUrl),'可读原帖未准入：'+JSON.stringify(m.get('admission').skipped))
  assert.ok(!planned.includes(wall)&&!planned.includes(gone),'受限原稿不应生成新增')
  const excluded=m.get('recognition').excluded.filter(x=>x.sourceId!=='socialbeta-index')
  assert.deepEqual(excluded.map(x=>x.reason).sort(),
    ['公众号页面提示：该内容已被发布者删除','微博访客验证页，未取主帖'])
})
test('同一篇公众号图文从两个入口发现时只取一次、只识别一次，两条入口都留归属',async()=>{
  const pages=new Map()
  news(pages,[['茶咖一周动态','本周多个品牌上新。',info(weixinUrl)],
    ['节日限定观察','多个品牌公布节日合作安排。',info(weixinUrl)]])
  weixin(pages)
  const m=native([media],pages,{scope:[media,'linked-weixin']})
  await m.scan('twice')
  const {summary}=await m.run('recognize')
  assert.equal(m.reads.filter(u=>u===weixinUrl).length,1)
  const body=m.docs('body').filter(d=>d.sentences?.some(([,line])=>line===announcement))
  assert.equal(body.length,1,'同一篇图文只应产生一次正文识别请求')
  assert.equal(body[0].sentences.length,1,'推荐区文字不应进入正文编号')
  assert.equal(summary.duplicates,1)
  const linked=m.get('titles').filter(t=>t.url===weixinUrl)
  assert.equal(linked.length,2)
  assert.equal(new Set(linked.map(t=>t.via)).size,2,'入口归属未保留')
  assert.equal(new Set(linked.map(t=>t.postId)).size,1)
  assert.equal(summary.bySource.find(s=>s.sourceId==='linked-weixin').listed,2)
  await m.plan()
  assert.equal(m.get('admission').items.filter(x=>x.base.url===weixinUrl).length,0)
})
test('品牌公开动态正文里的公众号链接同样跟读并保留追溯字段',async()=>{
  const pages=new Map(),a=miniso
  const time=date+' 19:00',post='https://www.sina.cn/news/detail/'+midOf(date,'19:00')+'.html'
  const list='名创优品携手《星屿邮局》主题店今日开业，详情见公众号 '+miniUrl
  pages.set(post,'<link rel="canonical" href="'+post+'">'+
    '<script type="application/ld+json">'+JSON.stringify({'@type':'NewsArticle',url:post,datePublished:time,
      mainEntityOfPage:{'@id':post},author:{url:'https://weibo.com/u/'+a.id,name:a.name}})+'</script>'+
    '<div class="main-content"><div class="user-info"><i class="verified-badge blue-v"></i>'+
    '<div class="username"><span>'+a.name+'</span></div><div class="user-meta">'+
    '<span class="pub-time">'+time.slice(2)+'</span>微博认证：'+a.cert+'</div></div>'+
    '<div class="article-content"><p>'+list+'</p></div></div>')
  pages.set('https://www.sina.cn/media/'+a.id,'<div class="shell"><div class="profile"><i class="verify blue-v"></i>'+
    '<div class="name-row"><span class="name">'+a.name+'</span></div><div class="tags"><span>'+a.cert+
    '</span></div></div><div class="feed"><a class="post-link" href="/news/detail/'+midOf(date,'19:00')+'.html">'+
    '<article class="post"><div class="post-head"><i class="ava-verify blue-v"></i><div class="meta">'+
    '<div class="uname">'+a.name+'</div><div class="time">'+time+'</div></div></div>'+
    '<div class="post-text">'+list+'</div></article></a></div></div>')
  const mini='名创优品携手《星屿邮局》共同推出主题店活动，本次合作自即日在全国门店开展。'
  weixin(pages,{url:miniUrl,accountName:a.name,gh:'gh_2205447082',title:'名创优品与星屿邮局主题店',
    body:'<section><p>'+mini+'</p></section>'})
  const m=native([posts],pages,{scope:[posts,'linked-weixin'],
    answer:d=>d.sentences?.[0]?.[1]===mini?[scene(d,'名创优品','星屿邮局')]:[uncertain(d)]})
  await m.scan('brand')
  await m.run('recognize')
  assert.ok(m.reads.includes(miniUrl),'品牌动态里的公众号链接未被跟读')
  const linked=m.get('titles').filter(t=>t.url===miniUrl)
  assert.deepEqual([linked[0].via,linked[0].sourceId,linked[0].account,linked[0].accountId],
    [post,'linked-weixin',a.name,'gh_2205447082'])
})

test('请求编号为数字 MID 时必须等于实际主帖记录编号；“昨天”按北京自然日解析且当天未来时间被拒',()=>{
  const pages=new Map()
  // 1) 数字 MID：页面路由回显请求编号，但主帖记录是另一条 → 拒绝（存在错误归属风险）
  const numericA=midOf('2026-12-20','11:07'),numericB=midOf('2026-12-19','09:30')
  const urlA='https://weibo.com/2/detail/'+numericA
  weibo(pages,{url:urlA,postId:numericA,shown:'12-20 11:07',stamp:'2026-12-20 11:07:40'})
  assert.equal(parseWeibo(pages.get(urlA),urlA).postId,numericA)
  weibo(pages,{url:urlA,postId:numericB,shown:'12-19 09:30',stamp:'2026-12-19 09:30:40'})
  assert.throws(()=>parseWeibo(pages.get(urlA),urlA),/主帖编号与请求编号不一致/)
  // 短码请求无数字可对，沿用路由回显 + 记录唯一性核验（既有用例覆盖），不误伤
  assert.equal(parseWeibo(pages.get(weibo(pages)),weiboUrl).accountId,'5652018762')

  // 2) “昨天 HH:MM”按北京自然日解析：跨年（2027-01-01 00:30 看 2026-12-31 23:50）
  const now=Date.parse('2027-01-01T00:30:00+08:00')
  const yest=midOf('2026-12-31','23:50'),yestUrl='https://weibo.com/2/detail/'+yest
  weibo(pages,{url:yestUrl,postId:yest,shown:'昨天 23:50',stamp:'2026-12-31 23:50:40'})
  assert.equal(parseWeibo(pages.get(yestUrl),yestUrl,now).date,'2026-12-31')
  // 同一条帖子若实际是今天发布，写“昨天”就不自洽
  const todayMid=midOf('2027-01-01','00:10'),todayUrl='https://weibo.com/2/detail/'+todayMid
  weibo(pages,{url:todayUrl,postId:todayMid,shown:'昨天 00:10',stamp:'2027-01-01 00:10:40'})
  assert.throws(()=>parseWeibo(pages.get(todayUrl),todayUrl,now),/对不上/)
  // 3) 当天未来时间：编号还原时刻晚于核读时刻，即使北京日期相同也不能通过
  const futureSameDay=midOf('2027-01-01','02:00'),futureUrl='https://weibo.com/2/detail/'+futureSameDay
  weibo(pages,{url:futureUrl,postId:futureSameDay,shown:'01-01 02:00',stamp:'2027-01-01 02:00:40'})
  assert.throws(()=>parseWeibo(pages.get(futureUrl),futureUrl,now),/对不上/)
})

test('复核④：21:00 核读不接受 21:01 发布的帖子（不设未来 60 秒容差）',()=>{
  const pages=new Map(),now=Date.parse('2027-01-02T21:00:30+08:00')
  const next=midOf('2027-01-02','21:01'),nextUrl='https://weibo.com/2/detail/'+next
  weibo(pages,{url:nextUrl,postId:next,shown:'01-02 21:01',stamp:'2027-01-02 21:01:10'})
  assert.throws(()=>parseWeibo(pages.get(nextUrl),nextUrl,now),/对不上/,
    '核读时刻 21:00:30 不应接受 21:01 发布的帖子')
})
