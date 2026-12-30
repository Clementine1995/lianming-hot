// 微信公众号独立发现的离线回归。目录与原文结构按 2026-12-30 实测入口复刻，全程不联网。
import test from 'node:test'
import assert from 'node:assert/strict'
import {discoverWeixin, dynamicTerms, inspectWeixin, asTitles, planPages, origins} from '../weixin-discovery.mjs'
import {platformOf} from '../platform-posts.mjs'

const today='2026-12-30', now=Date.parse(today+'T12:00:00Z')
const cle='https://www.chinalicensingexpo.com'
const article=id=>`https://mp.weixin.qq.com/s/${id}`
const ids={roundup:'K56pmpZVAF7q5y_NI7tIYw', newbrand:'Qz9wNewBrandFixture1234567a',
  interview:'8u2dZY8CsQNNKmmCY1U7A2', image:'Im0OnlyArticleFixture123456789',
  reprint:'Rp1intArticleFixture1234567890a', detail:'Dd2ndArticleFixture1234567890ab'}
function listing(page,rows,extra=true) {
  return `<div class="news_list">${rows.map(([id,title,detail])=>
      `<a href="${article(id)}">${title}</a>`+(detail?`<a href="/media_center/${detail}">详情</a>`:'')
    ).join('')}`+
    // 跨页重复列出的盘点文，各页都会挂同一篇原文
    (extra?`<a href="${article(ids.roundup)}">霸王茶姬X史努比、罗意威X圣诞夜惊魂圣诞联名新玩法</a>`:'')+`</div>`
}
// 按 2026-12-30 实测的详情页形态复刻：正文容器 + 推荐阅读 + 页脚平台链接（页脚不算发现）。
function detail(items,chrome=true) {
  return `<div class="content"><p>本周行业动态汇总。</p><a href="${article(ids.image)}">正文引用的原文</a></div>`+
    `<div class="recom"><ul class="list">${items.map(id=>
      `<a href="${article(id)}">${id} 的目录标题</a>`).join('')}</ul></div>`+
    (chrome?`<footer><a href="${article('cHr0meComplaintFixture12345678')}">侵权投诉</a></footer>`:'')
}
function weixin(id,{account='霸王茶姬CHAGEE',title='霸王茶姬与逆水寒主题店',body='<section><p>'+
  '霸王茶姬携手逆水寒共同推出主题门店活动，本次合作自即日在全国门店开展。</p></section>',
  notice=false,reprint=false,date=today}={}) {
  const ct=Math.floor(Date.parse(date+'T09:00:00+08:00')/1000), url=article(id)
  return '<meta property="og:title" content="'+title+'"><meta property="og:url" content="'+url+'">'+
    '<div id="profileBt"><a id="js_name">'+account+'</a></div>'+
    '<script>var ct="'+ct+'",create_time="'+ct+'"*1,biz="MzIwMjIxNjM4NA==",sn="46ac424c91429185f7597bafa1c815fb",'+
    'mid="2649878352",idx="1",msg_link="'+url+'",msg_source_url="'+(reprint?'https://mp.weixin.qq.com/s/OtherFixture1234567890abc':'')+
    '";nickname = htmlDecode("'+account+'"); var msg_title=\''+title+'\';</script>'+
    '<script>window.account={user_name: \'gh_006avigWly8\',\n nick_name: \''+account+"'}</script>"+
    (notice?'<div class="weui-msg"><div class="weui-msg__title">该内容已被发布者删除</div></div>':
      '<div id="js_content">'+body+'</div>')
}
// 只给目录地址，不给任何文章链接：模块要自己发现原文。
function harness(pages) {
  const reads=[]
  const read=async url=>{
    reads.push(url)
    if (!pages.has(url)) throw Object.assign(Error('缺离线页面'),{status:403})
    return pages.get(url)
  }
  return {reads,read}
}
const at=id=>article(id)

test('不给文章链接，也能从公开目录发现公众号原文并保留发现路径',async()=>{
  const pages=new Map()
  pages.set(`${cle}/cn/media_center/news?page=1`,listing(1,[[ids.newbrand,'鲜果品牌与冷门动画首次合作企划',null],
    [ids.interview,'对话翻翻动漫沈浩：从集英社合作到自研品牌',null]]))
  const {read}=harness(pages)
  const out=await discoverWeixin({read,clock:()=>now,delayMs:0,
    originsList:[{id:'cle',name:'测试目录',origin:cle,list:p=>`${cle}/cn/media_center/news?page=${p}`,pages:1,detail:0}]})
  assert.deepEqual(out.candidates.map(c=>c.url).sort(),[at(ids.interview),at(ids.newbrand),at(ids.roundup)].sort())
  const fresh=out.candidates.find(c=>c.url===at(ids.newbrand))
  assert.deepEqual([fresh.sourceId,fresh.paths[0].entry,fresh.paths[0].hop],['linked-weixin','cle',1])
  assert.equal(fresh.paths[0].via,`${cle}/cn/media_center/news?page=1`)
  // 标题一个联名关键词都没有，也照常入库待识别；有关键词只作标注，不参与淘汰
  assert.deepEqual(fresh.matched,[])
  assert.match(fresh.title,/鲜果品牌与冷门动画/)
  assert.ok(out.candidates.find(c=>c.url===at(ids.roundup)).matched.includes('联名'))
  assert.equal(fresh.foundAt,new Date(now).toISOString())
  assert.equal(out.declined.length,0)
})
test('同一篇原文被目录多页重复列出时只留一条候选，但保留每条发现路径',async()=>{
  const pages=new Map()
  pages.set(`${cle}/cn/media_center/news?page=1`,listing(1,[[ids.roundup,'圣诞联名盘点',null]],false))
  pages.set(`${cle}/cn/media_center/news?page=2`,listing(2,[[ids.roundup,'圣诞联名盘点（重列）',null],
    [ids.newbrand,'鲜果品牌与冷门动画首次合作上新',null]],false))
  const {reads,read}=harness(pages)
  const out=await discoverWeixin({read,clock:()=>now,delayMs:0,
    originsList:[{id:'cle',name:'测试目录',origin:cle,list:p=>`${cle}/cn/media_center/news?page=${p}`,pages:2,detail:0}]})
  const shared=out.candidates.find(c=>c.url===at(ids.roundup))
  assert.equal(out.candidates.filter(c=>c.url===at(ids.roundup)).length,1)
  assert.equal(shared.paths.length,2)
  assert.deepEqual([...new Set(shared.paths.map(p=>p.via))],[
    `${cle}/cn/media_center/news?page=1`,`${cle}/cn/media_center/news?page=2`])
  // 每条路径各自的锚文本都留着，事后能回到当时看到的那一行
  assert.deepEqual(shared.paths.map(p=>p.listedTitle),['圣诞联名盘点','圣诞联名盘点（重列）'])
  assert.equal(out.stats.repeat,1)
  assert.equal(reads.filter(u=>u===at(ids.roundup)).length,0,'发现阶段不应抓取原文')
})
test('详情页正文引用与推荐阅读分开标注；页脚的平台链接不算发现',async()=>{
  const pages=new Map()
  pages.set(`${cle}/cn/media_center/news?page=1`,
    `<a href="/media_center/17974">本周联名盘点</a><a href="${article(ids.roundup)}">圣诞联名盘点</a>`)
  pages.set(`${cle}/cn/media_center/17974`,detail([ids.reprint]))
  const {reads,read}=harness(pages)
  const out=await discoverWeixin({read,clock:()=>now,delayMs:0,
    originsList:[{id:'cle',name:'测试目录',origin:cle,list:p=>`${cle}/cn/media_center/news?page=${p}`,pages:1,detail:3}]})
  const urls=out.candidates.map(c=>c.url)
  assert.deepEqual(urls.filter(u=>u!==at(ids.roundup)).sort(),[at(ids.image),at(ids.reprint)].sort())
  assert.equal(out.candidates.find(c=>c.url===at(ids.image)).paths[0].hop,2)
  assert.deepEqual([out.candidates.find(c=>c.url===at(ids.image)).paths[0].slot,
    out.candidates.find(c=>c.url===at(ids.reprint)).paths[0].slot],['body','recom'])
  assert.ok(!urls.some(u=>u.includes('cHr0me')), '页脚的平台链接被当成发现')
  assert.equal(out.stats.details,1)
  assert.ok(reads.includes(`${cle}/cn/media_center/17974`))
})
test('目录不可读时记录原因并停止，不影响已发现的候选',async()=>{
  const pages=new Map()
  pages.set(`${cle}/cn/media_center/news?page=1`,listing(1,[[ids.roundup,'圣诞联名盘点',null]]))
  const {read}=harness(pages)
  const out=await discoverWeixin({read,clock:()=>now,delayMs:0,
    originsList:[{id:'cle',name:'测试目录',origin:cle,list:p=>`${cle}/cn/media_center/news?page=${p}`,pages:3,detail:0}]})
  assert.equal(out.candidates.length,1)
  assert.deepEqual(out.declined,[{url:`${cle}/cn/media_center/news?page=2`,entry:'cle',reason:'目录页 HTTP 403'}])
})
test('读取结果分开可读、纯图、转载与受限，并保留账号与正文版本',async()=>{
  const pages=new Map()
  pages.set(at(ids.roundup),weixin(ids.roundup))
  pages.set(at(ids.image),weixin(ids.image,{body:'<section><img src="https://mmbiz.qpic.cn/a.png"></section>'}))
  pages.set(at(ids.reprint),weixin(ids.reprint,{reprint:true}))
  pages.set(at(ids.newbrand),'<div class="weui-msg"><i>该内容已被发布者删除</i></div>')
  const {read}=harness(pages)
  const seen=await Promise.all([ids.roundup,ids.image,ids.reprint,ids.newbrand]
    .map(id=>inspectWeixin(at(id),{read,clock:()=>now,parties:['霸王茶姬','逆水寒']})))
  assert.deepEqual(seen.map(s=>s.state),['readable','image-only','reprint','limited'])
  assert.deepEqual([seen[0].account,seen[0].accountId,seen[0].date,seen[0].bodyDigest.length],
    ['霸王茶姬CHAGEE','gh_006avigWly8',today,64])
  assert.equal(seen[0].publisherClass,'party-named')
  assert.match(seen[1].reason,/仅有图片/)
  assert.match(seen[2].reason,/转载/)
  assert.match(seen[3].reason,/该内容已被发布者删除/)
  // 行业盘点特征：署名不在合作双方里且多组配对，只标注形态，不判定身份
  const roundup=weixin(ids.detail,{account:'CLE中国授权展',body:'<section><p>瑞幸联动面包超人、库迪联名蓝精灵、'+
    '喜茶×小马宝莉、奈雪×魔道祖师、MANNER×chiikawa 同期上新。</p></section>'})
  pages.set(at(ids.detail),roundup)
  const r=await inspectWeixin(at(ids.detail),{read,clock:()=>now,parties:['瑞幸','库迪']})
  assert.deepEqual([r.state,r.publisherClass],['readable','industry-roundup'])
})
test('动态定向词取自已有活动数据，脏字段与超窗旧稿不生成查询',()=>{
  const terms=dynamicTerms({now,limit:6,rows:[
    {brand:'瑞幸',ip_name:'原神',date:'2026-12-28'},
    {brand:'',ip_name:'刚刚上线的促销',pub_date:'2026-12-27'},
    {brand:'霸王茶姬',ip_name:'史努比',pub_date:'2026-01-05'},
    {brand:'喜茶',ip_name:'奈雪的朋友',start_date:'2027-01-01',date:'2026-12-20'}]})
  assert.ok(terms.includes('瑞幸')&&terms.includes('原神'))
  assert.ok(!terms.includes('刚刚上线的促销'),'描述词尾巴不能当查询词')
  assert.ok(!terms.includes('霸王茶姬'),'超过窗口不应再生成查询')
  assert.deepEqual(dynamicTerms({now,rows:[],recent:['新发现线索IP'],limit:3}),['新发现线索IP'])
})
test('关键词模式：登记搜索入口后逐词取原文，并记下当时用的是哪个查询词',async()=>{
  const pages=new Map(), sx='https://search.example.test'
  pages.set(`${sx}/q?w=%E8%81%94%E5%90%8D&page=1`,listing(1,[[ids.roundup,'圣诞联名盘点',null]],false))
  pages.set(`${sx}/q?w=%E6%B3%A1%E6%B3%A1%E7%8E%9B%E7%89%B9&page=1`,listing(1,[[ids.newbrand,'鲜果品牌与冷门动画首次合作企划',null]],false))
  const {reads,read}=harness(pages)
  const out=await discoverWeixin({read,clock:()=>now,delayMs:0,dynamic:['泡泡玛特'],
    originsList:[{id:'sx',name:'测试搜索',origin:sx,pages:0,detail:0,maxTerms:4,terms:['联名'],
      search:(t,p)=>`${sx}/q?w=${encodeURIComponent(t)}&page=${p}`}]})
  assert.deepEqual(out.candidates.map(c=>c.url).sort(),[at(ids.newbrand),at(ids.roundup)].sort())
  assert.deepEqual([out.candidates.find(c=>c.url===at(ids.newbrand)).paths[0].term,
    out.candidates.find(c=>c.url===at(ids.roundup)).paths[0].term],['泡泡玛特','联名'])
  assert.equal(out.stats.searches,2)
  assert.equal(reads.length,2,'每词一页，不顺手扩抓')
  // 动态定向词排在泛词前面，逐词一页；条目数上限就是翻页额度，不是评分
  assert.deepEqual(planPages({pages:0,terms:['联名','联动'],maxTerms:3,search:(t,p)=>`/q?w=${t}&page=${p}`},
    ['瑞幸','原神']),[
    {url:'/q?w=瑞幸&page=1',kind:'search',term:'瑞幸'},
    {url:'/q?w=原神&page=1',kind:'search',term:'原神'},
    {url:'/q?w=联名&page=1',kind:'search',term:'联名'}])
  assert.deepEqual(planPages({list:p=>`/news?page=${p}`,pages:2},[]),
    [{url:'/news?page=1',kind:'listing'},{url:'/news?page=2',kind:'listing'}])
})
test('候选可转成现有派生入口的线索行，接入不需要新流程',async()=>{
  const pages=new Map()
  pages.set(`${cle}/cn/media_center/news?page=1`,listing(1,[[ids.roundup,'圣诞联名盘点',null]]))
  const out=await discoverWeixin({read:harness(pages).read,clock:()=>now,delayMs:0,
    originsList:[{id:'cle',name:'测试目录',origin:cle,list:p=>`${cle}/cn/media_center/news?page=${p}`,pages:1,detail:0}]})
  const rows=out.candidates.flatMap(asTitles)
  assert.deepEqual(rows.map(r=>[r.sourceId,r.url===at(ids.roundup),r.via,r.titleOrigin]).slice(0,1),
    [['linked-weixin',true,`${cle}/cn/media_center/news?page=1`,'目录锚文本']])
  // 原文地址形态由现有解析判定，接入时不需要为发现模块另写一套识别
  assert.deepEqual(rows.map(r=>platformOf(r.url)),rows.map(()=>'linked-weixin'))
  assert.ok(origins.every(o=>o.list&&o.id&&o.origin),'每个发现入口都要有可回读的名称与地址模板')
})
