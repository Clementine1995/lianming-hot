// P0-1.1 微博独立发现专项测试。全程离线：搜索卡按 360 网页搜索实测结构（data-mdurl + res-desc 日期）合成，
// 微博原页按 platform-posts.test.mjs 的 flight 记录算法合成，使编号与显示时间互相自证。
import test from 'node:test'
import assert from 'node:assert/strict'
import {parseSearchCards,normalizeWeiboUrl,queryPlan,cleanName,leadNames,discoverWeibo,WEIBO_DISCOVERY} from '../weibo-discovery.mjs'

const tidy=s=>String(s).replace(/\s+/g,' ').trim()
// 数字编号右移 22 位加固定偏移即发布秒（与 platform-posts 同算法）。
const midOf=(d,t)=>String(((BigInt(Math.floor(Date.parse(d+'T'+t+':00+08:00')/1000))-515483462n)<<22n)+123n)
const D='2026-12-20'
function searchPage(cards){
  return '<ul class="result">'+cards.map(c=>{
    const desc=c.summaryDate?c.summaryDate.replace(/-(\d{2})-(\d{2})/,(m,a,b)=>'年'+ +a+'月'+ +b+'日')+' - '+(c.snippet||'摘要'):(c.snippet||'摘要')
    return '<li class="res-list" data-result-type="normal"><h3 class="res-title">'+
      '<a href="https://www.so.com/link?m=wrapped" data-mdurl="'+c.mdurl+'">'+c.title+'</a></h3>'+
      '<p class="res-desc"><span class="gray g-c-gray">'+desc+'</span></p></li>'
  }).join('')+'</ul>'
}
function weiboPage(url,{postId,uid,name,shown=D.slice(5).replace('-','-')+' 11:07',stamp=D+' 11:07:40',
  body='品牌甲携手作品乙推出联名限定礼盒，今日在全国门店上线。',badge=true,route=true,cardName,repost=false,mismatch=false}={}){
  const id=url.split('/').pop()
  const cardBody=repost?'转发微博\n'+body:body
  const recName=mismatch?'另一个账号':name
  const record='1:{"data":{"id":"'+postId+'","uid":"'+uid+'","header":{"avatar":"https://x/a.jpg",'+
    (badge?'"verified":"vblue",':'')+'"name":"'+recName+'","source":"来自 微博网页版","createAt":"'+shown+'","vip":{"level":7}},'+
    '"content":{"id":"'+postId+'","uid":"'+uid+'","card":{"name":"CardVideo"},"cardName":"video","text":'+JSON.stringify(body)+'}}}'
  const push=t=>'<script>self.__next_f.push([1,'+JSON.stringify(t)+'])</script>'
  const recommend='2:{"items":'+JSON.stringify(Array.from({length:20},(_,k)=>({id:'538100000000000'+k,text:'无关推荐'+k})))+'}'
  const head='<title>微博正文</title><meta name="author" content="'+name+'">'+
    '<meta property="og:title" content="'+body.slice(0,40)+'"><meta property="og:url" content="'+url+'">'+
    '<meta property="article:published_time" content="'+stamp+'">'+
    '<script type="application/ld+json">'+JSON.stringify({'@type':'Article',url,datePublished:stamp,
      author:{'@type':'Person',name,url:'https://weibo.com/u/'+uid}})+'</script>'
  const card='<div class="s__cardSingle"><div class="s__header"><div class="s__nameLine">'+
    '<span class="s__name">'+(cardName??name)+'</span></div>'+
    '<div class="s__meta"><span>'+shown+'</span><span>来自 微博网页版</span></div>'+
    (badge?'<span class="s__verified s__verifiedBlue" title="vblue">V</span>':'')+'</div>'+
    '<div class="s__content"><div class="s__contentStack"><div class="s__htmlText">'+cardBody+'</div></div></div></div>'+
    '<div class="s__recommend">'+Array.from({length:20},(_,i)=>'<div class="s__recommendItem">无关推荐'+i+'</div>').join('')+'</div>'
  const routeBlock=push('0:{"P":null,"c":["","2","detail","'+(route?id:'9999999999999999')+'"],"q":""}')
  return head+card+routeBlock+push(record+recommend)
}
const visitorPage='<title>Sina Visitor System</title><div>访客验证</div>'

test('parseSearchCards 取 data-mdurl 直链与摘要日期',()=>{
  const html=searchPage([
    {mdurl:'https://weibo.com/1821548657/Rvk78sWow',title:'联名企划 Salomon x SOULGOODS',summaryDate:'2026-12-10',snippet:'全新联名鞋款'},
    {mdurl:'https://weibo.com/u/2929129902',title:'动漫周边控的微博',snippet:'主页'},
  ])
  const cards=parseSearchCards(html)
  assert.equal(cards.length,2)
  assert.equal(cards[0].mdurl,'https://weibo.com/1821548657/Rvk78sWow')
  assert.equal(cards[0].summaryDate,'2026-12-10')
  assert.equal(cards[1].summaryDate,null)
})

test('normalizeWeiboUrl 剥展示参数与 www 主机，拒收主页/话题',()=>{
  assert.equal(normalizeWeiboUrl('https://weibo.com/1821548657/Rvk78sWow').url,'https://weibo.com/2/detail/Rvk78sWow')
  assert.equal(normalizeWeiboUrl('https://www.weibo.com/5652018762/RhUhLzPcY?mod=weibotime&type=comment').url,'https://weibo.com/2/detail/RhUhLzPcY')
  assert.equal(normalizeWeiboUrl('https://weibo.com/2/detail/5370959214677450').url,'https://weibo.com/2/detail/5370959214677450')
  assert.equal(normalizeWeiboUrl('http://www.weibo.com/1704709632/5370892424053027?type=repost').url,'https://weibo.com/2/detail/5370892424053027')
  assert.equal(normalizeWeiboUrl('https://weibo.com/u/2929129902'),null)
  assert.equal(normalizeWeiboUrl('https://weibo.com/p/1002061255795640'),null)
  assert.equal(normalizeWeiboUrl('https://weibo.com/bawangchaji'),null)
  assert.equal(normalizeWeiboUrl(''),null)
})

test('cleanName 与 leadNames 只取像实体的近期名字',()=>{
  assert.equal(cleanName('《喜羊羊与灰太狼》'),'喜羊羊与灰太狼')
  assert.equal(cleanName('礼盒'),'')
  assert.equal(cleanName('A'),'')
  const names=leadNames([
    {brand:'瑞幸咖啡',ip_name:'原神',date:'2026-12-14'},
    {brand:'瑞幸咖啡',ip_name:'原神',date:'2026-12-15'},
    {brand:'蜜雪冰城',ip_name:'盗墓笔记',date:'2026-11-30'},
    {brand:'旧品牌',ip_name:'旧IP',date:'2026-01-01'},
  ],{since:'2026-11-01',limit:3})
  assert.equal(names.length,3)
  assert.ok(names.includes('瑞幸咖啡')&&names.includes('原神'))
  assert.ok(!names.includes('旧品牌')&&!names.includes('旧IP'))
})

test('queryPlan 含日期词/泛词/品类/动态，去重封顶，不写死品牌',()=>{
  const plan=queryPlan({names:['原神','原神','霸王茶姬'],now:Date.parse('2026-12-20T12:00:00+08:00'),maxQueries:8})
  assert.ok(plan.length<=8)
  assert.ok(plan.some(p=>p.kind==='dated'&&p.words.includes('12月')))
  assert.ok(plan.some(p=>p.kind==='generic'))
  assert.ok(plan.some(p=>p.kind==='category'))
  assert.ok(plan.some(p=>p.kind==='dynamic'&&p.words==='原神 联名'))
  assert.equal(new Set(plan.map(p=>p.query)).size,plan.length)
  assert.ok(plan.every(p=>p.query.startsWith('site:weibo.com ')))
})

test('discoverWeibo 独立发现并核读：区分可读/受限/核验失败/未读，无蓝V照常读，无需 via',async()=>{
  const midA=midOf(D,'11:07'),midB=midOf(D,'09:30'),midC=midOf(D,'10:00'),midE=midOf('2026-09-01','10:00')
  const urlA='https://weibo.com/2/detail/'+midA, urlB='https://weibo.com/2/detail/RshortB01'
  const urlC='https://weibo.com/2/detail/'+midC, urlE='https://weibo.com/2/detail/'+midE
  const pages=new Map()
  pages.set('https://www.so.com/s?q='+encodeURIComponent('site:weibo.com 联名 12月'),searchPage([
    {mdurl:'https://weibo.com/1111111111/'+midA,title:'品牌甲×作品乙联名礼盒',summaryDate:'2026-12-20'},
    {mdurl:'https://www.weibo.com/2222222222/RshortB01?mod=weibotime',title:'品牌丙联名上新',summaryDate:'2026-12-19'},
    {mdurl:'https://weibo.com/3333333333/'+midC,title:'受限帖',summaryDate:'2026-12-18'},
    {mdurl:'https://weibo.com/u/9999999999',title:'某主页',snippet:'主页'},
    {mdurl:'https://weibo.com/5555555555/'+midE,title:'过旧帖',summaryDate:'2026-09-01'},
  ]))
  pages.set(urlA,weiboPage(urlA,{postId:midA,uid:'1111111111',name:'品牌甲官方',badge:true}))
  pages.set(urlB,weiboPage(urlB,{postId:midB,uid:'2222222222',name:'品牌丙',badge:false,shown:'12-20 09:30',stamp:D+' 09:30:40',body:'品牌丙推出联名新品，现已开售。'}))
  pages.set(urlC,visitorPage)
  pages.set(urlE,weiboPage(urlE,{postId:midE,uid:'5555555555',name:'旧账号',shown:'09-01 10:00',stamp:'2026-09-01 10:00:40'}))
  const read=async u=>{ if(!pages.has(u)) throw Object.assign(Error('HTTP 404'),{status:404}); return pages.get(u) }
  const res=await discoverWeibo({names:[],now:Date.parse(D+'T12:00:00+08:00'),read,maxQueries:1,maxReads:3,delayMs:0,readDelayMs:0})
  assert.equal(res.sourceId,WEIBO_DISCOVERY)
  assert.equal(res.discovered,4) // 主页被拒，4 条原帖
  const by=Object.fromEntries(res.items.map(x=>[x.url,x]))
  assert.equal(by[urlA].status,'read')
  assert.equal(by[urlA].account,'品牌甲官方')
  assert.equal(by[urlA].accountId,'1111111111')
  assert.equal(by[urlA].postId,midA)
  assert.equal(by[urlA].date,D)
  assert.equal(by[urlA].certified,true)
  assert.ok(by[urlA].body.includes('联名限定礼盒'))
  assert.ok(by[urlA].entries.some(e=>e.query.includes('12月')))
  assert.equal(by[urlA].via,undefined) // 独立发现无报道 via
  assert.equal(by[urlB].status,'read') // 无蓝V照常读
  assert.equal(by[urlB].certified,false)
  assert.equal(by[urlB].alias,'https://www.weibo.com/2222222222/RshortB01?mod=weibotime')
  assert.equal(by[urlC].status,'read-failed')
  assert.equal(by[urlC].access,'restricted')
  assert.equal(by[urlE].status,'stale') // 过旧不占核读额度
})

test('discoverWeibo 核验失败与核读额度',async()=>{
  const midA=midOf(D,'11:07'),midB=midOf(D,'09:30'),midC=midOf(D,'10:00')
  const urlA='https://weibo.com/2/detail/'+midA,urlB='https://weibo.com/2/detail/'+midB,urlC='https://weibo.com/2/detail/'+midC
  const pages=new Map()
  pages.set('https://www.so.com/s?q='+encodeURIComponent('site:weibo.com 联名 12月'),searchPage([
    {mdurl:'https://weibo.com/1111111111/'+midA,title:'甲',summaryDate:'2026-12-20'},
    {mdurl:'https://weibo.com/2222222222/'+midB,title:'乙错配',summaryDate:'2026-12-19'},
    {mdurl:'https://weibo.com/3333333333/'+midC,title:'丙',summaryDate:'2026-12-18'},
  ]))
  pages.set(urlA,weiboPage(urlA,{postId:midA,uid:'1111111111',name:'账号甲'}))
  pages.set(urlB,weiboPage(urlB,{postId:midB,uid:'2222222222',name:'账号乙',shown:'12-20 09:30',stamp:D+' 09:30:40',mismatch:true}))
  pages.set(urlC,weiboPage(urlC,{postId:midC,uid:'3333333333',name:'账号丙'}))
  const read=async u=>pages.get(u)
  const res=await discoverWeibo({now:Date.parse(D+'T12:00:00+08:00'),read,maxQueries:1,maxReads:2,delayMs:0,readDelayMs:0})
  const by=Object.fromEntries(res.items.map(x=>[x.url,x]))
  assert.equal(by[urlA].status,'read')
  assert.equal(by[urlB].status,'read-failed')
  assert.equal(by[urlB].access,'verify-failed')
  assert.equal(by[urlC].status,'not-read') // 额度用尽
})

test('discoverWeibo 搜索限流即停并保留已发现',async()=>{
  let calls=0
  const read=async u=>{calls++; if(u.includes('/s?')) return '<title>安全验证</title><div>请完成验证</div>'; throw Error('x')}
  const res=await discoverWeibo({now:Date.parse(D+'T12:00:00+08:00'),read,maxQueries:5,delayMs:0})
  assert.equal(res.queries.length,1)
  assert.equal(res.queries[0].blocked,true)
  assert.equal(res.discovered,0)
})