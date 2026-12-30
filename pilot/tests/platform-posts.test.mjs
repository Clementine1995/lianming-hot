// 第二阶段·公开微信图文与微博主帖接入。全程离线：原页结构按 2026-12-30 实测页面复刻。
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {execute} from '../daily.mjs'
import {discover} from '../discover.mjs'
import {parseWeibo,parseWeixin,platformLink,samePublisher} from '../platform-posts.mjs'

const {sources}=JSON.parse(readFileSync(new URL('../../sources.json',import.meta.url),'utf8'))
const source=id=>sources.find(s=>s.id===id)
const date='2026-12-20',media='socialbeta-index',posts='brand-posts'
const account='霸王茶姬CHAGEE',uid='5652018762',bid='RmCIGcdny'
const announcement='霸王茶姬携手逆水寒共同推出主题门店活动，本次合作自即日在全国门店开展。'
const noise='相关推荐：某艺人分手八卦，与本场无关的推荐内容。'
// 数字编号自带发布分钟：编号右移 22 位加固定偏移即发布秒。夹具按同一算法生成，
// 使编号与页面显示时间互相自证。
const midOf=(day,time)=>String(((BigInt(Math.floor(Date.parse(day+'T'+time+':00+08:00')/1000))-
  515483462n)<<22n)+123n)
const mid=midOf(date,'11:07')
// 原页地址用报道里实际出现的短码编号，页面内回显的数字编号才是帖子编号（与实测一致）。
const weiboUrl='https://weibo.com/2/detail/'+bid
const weixinUrl='https://mp.weixin.qq.com/s/BrandArticleFixture12345678'
const industryUrl='https://mp.weixin.qq.com/s/CleRoundupFixture1234567890ab'
const miniUrl='https://mp.weixin.qq.com/s/MiniSoArticleFixture123456789a'
const info=(url,extra='')=>'<a href="'+url+'">原文链接</a>'+extra
function weibo(pages,{url=weiboUrl,text=announcement,ogtitle='霸王茶姬逆水寒主题门店今日开展',route=true,
  badge=true,stamp=date+' 11:07:40',shown='12-20 11:07',recommend=noise,repost=false,author=account,
  postId=mid,accountName=account,accountUid=uid,ldUid=accountUid}={}) {
  const blue=badge?'<span class="s__verified s__verifiedBlue" title="vblue">V</span>':''
  const routeData=(route?'["","","2","detail","'+url.split('/').pop()+'"],':'')+
    'data:{"id":"'+postId+'","uid":"'+accountUid+'"},"createAt":"'+shown+'"'
  pages.set(url,'<title>微博正文</title>'+
    '<meta name="author" content="'+author+'"><meta property="og:title" content="'+ogtitle+'">'+
    '<meta property="og:url" content="'+url+'"><meta property="article:published_time" content="'+stamp+'">'+
    '<script type="application/ld+json">'+JSON.stringify({'@type':'Article',url,datePublished:stamp,
      author:{'@type':'Person',name:accountName,url:'https://weibo.com/u/'+ldUid}})+'</script>'+
    '<div class="s__cardSingle"><div class="s__header"><div class="s__nameLine">'+
      '<span class="s__name">'+accountName+'</span></div>'+
      '<div class="s__meta"><span>'+shown+'</span><span>来自 微博网页版</span></div>'+blue+'</div>'+
      '<div class="s__content"><div class="s__contentStack"><div class="s__htmlText">'+text+'</div>'+
      (repost?'<div class="s__repost"><div class="s__htmlText">被转发原博内容</div></div>':'')+
      '</div></div></div>'+
    '<div class="s__recommend"><div class="s__recommendItem">'+recommend+'</div></div>'+
    '<script>self.__next_f.push([1,'+JSON.stringify(routeData)+'])</script>')
  return url
}
function weixin(pages,{url=weixinUrl,accountName=account,title='霸王茶姬与逆水寒的冬天',varTitle=title,
  ct=Math.floor(Date.parse(date+'T09:00:00+08:00')/1000),time=ct,biz='MzIwMjIxNjM4NA==',
  sn='46ac424c91429185f7597bafa1c815fb',body='<section><p>'+announcement+'</p></section>',notice=false,
  extra='<div class="rich_media_area_extra">往期推荐：与本场无关的旧文。</div>'}={}) {
  pages.set(url,'<meta property="og:title" content="'+title+'"><meta property="og:url" content="'+url+'">'+
    '<div id="profileBt"><a id="js_name">'+accountName+'</a></div>'+
    '<script>var ct="'+ct+'",create_time="'+time+'"*1,biz="'+biz+'",sn="'+sn+'";'+
    'nickname = htmlDecode("'+accountName+'"); var msg_title=\''+varTitle+'\';</script>'+
    (notice?'<div class="weui-msg"><div class="weui-msg__title">该内容已被发布者删除</div></div>':
      '<div id="js_content">'+body+'</div>'+extra))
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
// 只有逐字引用主帖原句的稿件才算已官宣；报道的传闻措辞按未确认处理，不签发也不否决。
const uncertain=d=>({docId:d.docId,type:'uncertain',announcement:'unconfirmed',participants:[],
  market:'unknown',missing:['participants']})
const announced=d=>d.sentences?.[0]?.[1]===announcement
const titleResult=d=>({docId:d.docId,type:'uncertain',announcement:'unknown',participants:[],
  market:'unknown',needsBody:true})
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

test('公开原帖网址形态：只认单篇编号，长链、话题页和带令牌参数都不采信',()=>{
  assert.deepEqual(platformLink('https://weibo.com/5652018767/'+bid),
    {sourceId:'linked-weibo',url:weiboUrl,alias:'https://weibo.com/5652018767/'+bid})
  assert.deepEqual(platformLink('http://weibo.com/5652018767/'+bid).url,weiboUrl)
  assert.equal(platformLink('https://m.weibo.cn/status/'+mid+'?jumpfrom=weibocom').url,
    'https://weibo.com/2/detail/'+mid)
  assert.equal(platformLink('https://m.weibo.cn/detail/'+mid).sourceId,'linked-weibo')
  assert.equal(platformLink('https://mp.weixin.qq.com/s/BrandArticleFixture12345678?scene=1').alias,
    'https://mp.weixin.qq.com/s/BrandArticleFixture12345678?scene=1')
  assert.match(platformLink('https://weibo.com/2/detail/'+mid+'?token=abc').reason,/未知参数/)
  // 实测 SocialBeta 原链带的只是来源与页面样式参数，不改变帖子编号。
  assert.equal(platformLink('https://weibo.com/2209528855/Rx7Qy1HX5?refer_flag=1001030103_').url,
    'https://weibo.com/2/detail/Rx7Qy1HX5')
  assert.equal(platformLink('https://weibo.com/7558088098/RwQrWAvna?pagetype=profilefeed').alias,
    'https://weibo.com/7558088098/RwQrWAvna?pagetype=profilefeed')
  assert.match(platformLink('http://mp.weixin.qq.com/s?__biz=MzkxODQzNjIwOQ==&mid=2247486821&idx=1&sn=b945b63').reason,
    /公众号长链接含参数/)
  assert.equal(platformLink('https://weibo.com/u/5652018767'),undefined)
  assert.equal(platformLink('https://weibo.com/p/1002061960631174/home'),undefined)
  assert.match(platformLink("https://mp.weixin.qq.com/s/short").reason,/编号形态不符/)
  assert.equal(platformLink('https://example.com/s/BrandArticleFixture12345678'),undefined)
})
test('账号同名只剥平台附加成分：粉丝号和行业号不算本场宣布方',()=>{
  assert.ok(samePublisher('霸王茶姬CHAGEE',['霸王茶姬','逆水寒']))
  assert.ok(samePublisher('luckincoffee瑞幸咖啡',['瑞幸','海绵宝宝']))
  assert.ok(samePublisher('POPMART泡泡玛特',['泡泡玛特']))
  assert.ok(!samePublisher('CLE中国授权展',['瑞幸','面包超人']))
  assert.ok(!samePublisher('泡泡玛特粉丝团',['泡泡玛特']))
  assert.ok(!samePublisher('霸王茶姬CHAGEE',['逆水寒']))
})
test('公众号图文提取发布账号、发布日期和分段正文；页面提示与缺失项只留原因',()=>{
  const pages=new Map(),html=pages.get(weixin(pages))
  const p=parseWeixin(html,weixinUrl)
  assert.deepEqual([p.account,p.date,p.title],[account,date,'霸王茶姬与逆水寒的冬天'])
  assert.deepEqual([p.accountId,p.postId],['MzIwMjIxNjM4NA==','46ac424c91429185f7597bafa1c815fb'])
  assert.equal(p.body.split('\n').length,1)
  assert.doesNotMatch(p.body,/往期推荐/)
  const err=build=>{try {parseWeixin(build(),weixinUrl);return ''} catch(e) {return e.message}}
  assert.match(err(()=>pages.get(weixin(pages,{url:weixinUrl,notice:true}))||''),/该内容已被发布者删除/)
  assert.match(err(()=>pages.get(weixin(pages,{url:weixinUrl,accountName:'  '}))||''),/发布账号未两处对上/)
  assert.match(err(()=>pages.get(weixin(pages,{url:weixinUrl,varTitle:'页面改写标题'}))||''),/标题不一致/)
  assert.match(err(()=>pages.get(weixin(pages,{url:weixinUrl,time:ct()+60}))||''),/发布时间未两处对上/)
  assert.match(err(()=>pages.get(weixin(pages,{url:weixinUrl,sn:''}))||''),/图文编号未在原页回显/)
  assert.equal(err(()=>pages.get(weixin(pages,{url:weixinUrl}))||''),'')
  assert.match(err(()=>''),/主链接不符/)
  function ct() {return Math.floor(Date.parse(date+'T09:00:00+08:00')/1000)}
})
test('微博主帖核对编号、账号、认证与时间；推荐区、转发和访客墙不进正文',()=>{
  const pages=new Map()
  const p=parseWeibo(pages.get(weibo(pages)),weiboUrl)
  assert.deepEqual([p.account,p.accountId,p.postId,p.date],[account,uid,mid,date])
  assert.equal(p.title,'霸王茶姬逆水寒主题门店今日开展')
  assert.equal(p.body,announcement)
  const err=build=>{try {parseWeibo(build(),weiboUrl);return ''} catch(e) {return e.message}}
  assert.doesNotMatch(p.body+err(()=>pages.get(weibo(pages,{url:weiboUrl}))||''),/分手八卦/)
  assert.match(err(()=>pages.get(weibo(pages,{url:weiboUrl,repost:true}))||''),/转发、嵌套卡片/)
  assert.match(err(()=>pages.get(weibo(pages,{url:weiboUrl,route:false}))||''),/编号未在原页回显/)
  assert.match(err(()=>pages.get(weibo(pages,{url:weiboUrl,badge:false}))||''),/认证标识或时间未核实/)
  assert.match(err(()=>pages.get(weibo(pages,{url:weiboUrl,shown:'12-19 08:00'}))||''),/编号与发布时间对不上/)
  assert.match(err(()=>pages.get(weibo(pages,{url:weiboUrl,ldUid:'9999999999'}))||''),/结构化信息与原帖不符/)
  assert.match(err(()=>pages.get(weibo(pages,{url:weiboUrl,author:'另一个人'}))||''),/账号、编号或时间标注不一致/)
  assert.match(err(()=>'<title>Sina Visitor System</title><div>请完成验证</div>'),/访客验证页/)
})

test('转载稿未通过准入时，其引用的公开微博主帖仍被读取、独立识别并建档',async()=>{
  const pages=new Map(),report=source(media).url+'/50001'
  news(pages,[['霸王茶姬与逆水寒主题门店','据网络消息，霸王茶姬与逆水寒或将合作，具体安排尚未公布。',
    info('https://weibo.com/5652018767/'+bid)]])
  weibo(pages)
  const m=native([media],pages,{scope:[media,'linked-weibo'],answer:d=>announced(d)?[scene(d)]:[uncertain(d)]})
  await m.scan('weibo')
  assert.ok(m.get('titles').some(t=>t.sourceId==='linked-weibo'&&t.url===weiboUrl&&
    t.alias==='https://weibo.com/5652018767/'+bid&&t.via===report),'未发现微博原帖线索')
  const {summary}=await m.run('recognize')
  assert.equal(m.reads.filter(u=>u===weiboUrl).length,1)
  assert.deepEqual([summary.title.fresh,summary.body.fresh,summary.body.failed],[2,1,1])
  const bodies=m.docs('body').map(d=>d.sentences.map(x=>x[1]).join(''))
  assert.ok(bodies.includes(announcement),'微博主帖原句未进入正文识别')
  assert.ok(bodies.every(b=>!/分手八卦|相关推荐/.test(b)),'推荐区内容混进了正文')
  assert.equal(await m.plan(),1)
  const {items,skipped}=m.get('admission')
  assert.equal(items.length,1)
  assert.deepEqual([items[0].base.url,items[0].base.brand,items[0].base.ip_name,items[0].base.pub_date,
    items[0].base.region,items[0].base.source],[weiboUrl,'霸王茶姬','逆水寒',date,'cn',account+'·微博原帖'])
  assert.equal(items[0].report,undefined)
  // 报道正文按未确认处理留在待核，只有同名发布者的一手原帖被采信；平台名称本身不算证据。
  assert.ok(skipped.some(x=>x.url===report),JSON.stringify(skipped))
  const origin=m.get('evidence').candidates.find(c=>c.url===weiboUrl)
  assert.equal(origin.origin.via,report)
  assert.equal(origin.origin.sourceId,'linked-weibo')
})
test('公众号图文按原页署名建档；行业号盘点稿只作线索保留原因，不签发一手依据',async()=>{
  const pages=new Map()
  news(pages,[['霸王茶姬与逆水寒主题门店','据网络消息，霸王茶姬与逆水寒或将合作，具体安排尚未公布。',
      info(weixinUrl)],
    ['一周授权市场速览','本周多个品牌推出节日限定合作。',info(industryUrl)]])
  weixin(pages)
  weixin(pages,{url:industryUrl,accountName:'CLE中国授权展',title:'一周授权市场速览',
    body:'<section><p>瑞幸即享咖啡联动面包超人推出圣诞限定浓缩咖啡液。</p></section>'+
      '<section><p>库迪咖啡联合蓝精灵推出太妃燕麦椰拿铁等圣诞主题特调。</p></section>'})
  const m=native([media],pages,{scope:[media,'linked-weixin'],
    answer:d=>d.title==='一周授权市场速览'?industryScenes(d):announced(d)?[scene(d)]:[uncertain(d)]})
  await m.scan('weixin')
  await m.run('recognize')
  assert.equal(await m.plan(),1)
  const {items,skipped}=m.get('admission')
  assert.deepEqual(items.map(x=>x.base.url),[weixinUrl])
  assert.equal(items[0].base.source,account+'·公众号原帖')
  const held=skipped.filter(x=>x.url===industryUrl)
  assert.equal(held.length,2)
  assert.ok(held.every(x=>/一手依据/.test(x.reason)),JSON.stringify(held.map(x=>x.reason)))
  // 行业号盘点稿按段落拆成两场，逐场保留原因，不影响同批其它稿件。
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
test('原帖受限、仅有图片或编号不一致时只留失败原因，主稿与其他来源不受影响',async()=>{
  const pages=new Map(),report=source(media).url+'/50001'
  const wall='https://weibo.com/2/detail/5381000000000001',gone='https://mp.weixin.qq.com/s/DeletedArticleFixture12345a'
  news(pages,[['霸王茶姬与逆水寒主题门店','霸王茶姬宣布与逆水寒合作，主题门店于12月20日在杭州门店开展。',
    info(wall)+'<a href="'+gone+'">查看原文</a><a href="'+weixinUrl+'">公众号</a>']])
  pages.set(wall,'<title>Sina Visitor System</title><div>请完成验证后继续访问</div>')
  weixin(pages,{url:gone,notice:true})
  weixin(pages)
  const m=native([media],pages,{scope:[media,'linked-weixin','linked-weibo']})
  await m.scan('blocked')
  await m.run('recognize')
  await m.plan()
  const reasons=m.get('titles').filter(t=>t.reason).map(t=>t.reason)
  assert.ok(reasons.includes('微博访客验证页，未取主帖'),JSON.stringify(reasons))
  assert.ok(reasons.includes('公众号页面提示：该内容已被发布者删除'),JSON.stringify(reasons))
  const planned=m.get('admission').items.map(x=>x.base.url)
  assert.ok(planned.includes(weixinUrl),'可读原帖未准入：'+JSON.stringify(m.get('admission').skipped))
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
  assert.equal(m.reads.filter(u=>u===weixinUrl).length,1,JSON.stringify(m.reads))
  const body=m.docs('body').filter(d=>d.sentences?.some(([,line])=>line===announcement))
  assert.equal(body.length,1,'同一篇图文只应产生一次正文识别请求')
  assert.equal(body[0].sentences.length,1,'推荐区文字不应进入正文编号')
  assert.equal(summary.body.fresh,1)
  assert.equal(summary.duplicates,1)
  const linked=m.get('titles').filter(t=>t.url===weixinUrl)
  assert.equal(linked.length,2)
  assert.deepEqual([...new Set(linked.map(t=>t.via))].length,2,'入口归属未保留')
  const weixinSource=summary.bySource.find(s=>s.sourceId==='linked-weixin')
  assert.equal(weixinSource.listed,2)
  await m.plan()
  assert.equal(m.get('admission').items.filter(x=>x.base.url===weixinUrl).length,1)
})
test('品牌公开动态正文里的公众号链接同样跟读并识别',async()=>{
  const pages=new Map(),a=source(posts).accounts.find(x=>x.brand==='名创优品')
  const time=date+' 19:00',post='https://www.sina.cn/news/detail/5100000000000007.html'
  const body='名创优品携手《星屿邮局》主题店今日开业，详情见公众号 '+miniUrl
  pages.set(post,'<link rel="canonical" href="'+post+'">'+
    '<script type="application/ld+json">'+JSON.stringify({'@type':'NewsArticle',url:post,datePublished:time,
      mainEntityOfPage:{'@id':post},author:{url:'https://weibo.com/u/'+a.id,name:a.name}})+'</script>'+
    '<div class="main-content"><div class="user-info"><i class="verified-badge blue-v"></i>'+
    '<div class="username"><span>'+a.name+'</span></div><div class="user-meta">'+
    '<span class="pub-time">'+time.slice(2)+'</span>微博认证：'+a.cert+'</div></div>'+
    '<div class="article-content"><p>'+body+'</p></div></div>')
  pages.set('https://www.sina.cn/media/'+a.id,'<div class="shell"><div class="profile"><i class="verify blue-v"></i>'+
    '<div class="name-row"><span class="name">'+a.name+'</span></div><div class="tags"><span>'+a.cert+'</span></div>'+
    '</div><div class="feed"><a class="post-link" href="/news/detail/5100000000000007.html">'+
    '<article class="post"><div class="post-head"><i class="ava-verify blue-v"></i><div class="meta">'+
    '<div class="uname">'+a.name+'</div><div class="time">'+time+'</div></div></div>'+
    '<div class="post-text">'+body+'</div></article></a></div></div>')
  weixin(pages,{url:miniUrl,accountName:'名创优品',title:'名创优品与星屿邮局主题店',
    body:'<section><p>名创优品携手《星屿邮局》共同推出主题店活动，本次合作自即日在全国门店开展。</p></section>'})
  const m=native([posts],pages,{scope:[posts,'linked-weixin'],
    answer:d=>String(d.sentences?.[0]?.[1]).startsWith('名创优品携手《星屿邮局》共同推出')?
      [scene(d,'名创优品','星屿邮局')]:[uncertain(d)]})
  await m.scan('brand')
  await m.run('recognize')
  assert.ok(m.reads.includes(miniUrl),'品牌动态里的公众号链接未被跟读')
  const linked=m.get('titles').filter(t=>t.url===miniUrl)
  assert.equal(linked[0].via,post)
  assert.equal(linked[0].sourceId,'linked-weixin')
})
