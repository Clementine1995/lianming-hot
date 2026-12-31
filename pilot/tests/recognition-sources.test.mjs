import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {execute} from '../daily.mjs'
import {discover} from '../discover.mjs'

const {sources}=JSON.parse(readFileSync(new URL('../../sources.json',import.meta.url)))
const source=id=>sources.find(s=>s.id===id)
const date='2026-12-20',media='socialbeta-index',posts='brand-posts'
const account=role=>source(posts).accounts.find(a=>a.role===role)
const announcement='泡泡玛特 × 《星屿邮局》正式官宣联名合作，本次联名活动在上海门店举办。'
// 夹具编号按微博 MID 编码生成，与列表/详情显示的发布时间自洽。
const midFor=salt=>String(((BigInt(Math.floor(Date.parse(date+'T19:00:00+08:00')/1000))-515483462n)<<22n)+
  BigInt(123+salt))
const postUrl=i=>'https://www.sina.cn/news/detail/'+midFor(i)+'.html'
function feed(pages,role,rows) {
  const a=typeof role==='string'?account(role):role,time=date+' 19:00'
  const cards=rows.map(([i,text,excerpt=text])=>{
    const url=postUrl(i),meta={'@type':'NewsArticle',url,datePublished:time,mainEntityOfPage:{'@id':url},
      author:{url:'https://weibo.com/u/'+a.id,name:a.name}}
    pages.set(url,`<link rel="canonical" href="${url}"><script type="application/ld+json">${JSON.stringify(meta)}</script>
      <div class="main-content"><div class="user-info"><i class="verified-badge blue-v"></i>
      <div class="username"><span>${a.name}</span></div><div class="user-meta"><span class="pub-time">${time.slice(2)}</span>微博认证：${a.cert}</div></div>
      <div class="article-content"><p>${text}</p></div></div>`)
    return `<a class="post-link" href="${new URL(url).pathname}"><article class="post">
      <div class="post-head"><i class="ava-verify blue-v"></i><div class="meta"><div class="uname">${a.name}</div><div class="time">${time}</div></div></div>
      <div class="post-text">${excerpt}</div></article></a>`
  })
  pages.set('https://www.sina.cn/media/'+a.id,`<div class="shell"><div class="profile"><i class="verify blue-v"></i>
    <div class="name-row"><span class="name">${a.name}</span></div><div class="tags"><span>${a.cert}</span></div></div>
    <div class="feed">${cards.join('')}</div></div>`)
}
function news(pages,rows) {
  pages.set(source(media).url,rows.map(([title,body,link=''],i)=>{
    const url=source(media).url+'/'+(50001+i)
    pages.set(url,`<title>${title}｜SocialBeta</title><div class="info_cam">${date}${link}</div><div class="cont_cam"><div class="content">${body}</div></div>`)
    return `<li><div class="tit"><a href="${url}">${title}</a></div><div class="date">${date}</div></li>`
  }).join(''))
}
const scene=(d,brand='泡泡玛特',ip='星屿邮局',line=1)=>({docId:d.docId,type:'collab',announcement:'claimed',
  participants:[{name:brand,role:'brand',refs:[line]},{name:ip,role:'ip',refs:[line]}],
  issuer:{name:brand,refs:[line]},market:'cn',marketEvidence:[{scope:'上海门店',refs:[line]}]})
const titleResult=d=>({docId:d.docId,type:d.title==='周末天气预报'?'non_collab':'uncertain',
  announcement:'unknown',participants:[],market:'unknown',needsBody:d.title!=='周末天气预报'})
function native(ids,pages,{answer=d=>scene(d),scope=ids,entries=ids.map(source)}={}) {
  if (ids.includes(posts)) for (const a of source(posts).accounts)
    if (!pages.has('https://www.sina.cn/media/'+a.id)) feed(pages,a,[])
  if (ids.includes('scla-news')) for (const ip of source('scla').ips) {
    const url=source('scla-news').urlTemplate.replace('{ip}',ip.id)
    if (!pages.has(url)) pages.set(url,'')
  }
  const disk={'ledger.json':{_meta:{historicalReserved:488440}},'deepseek.json':{collect:true,recognition:{titles:scope,bodies:scope}}}
  const storage={read:(k,v)=>structuredClone(disk[k]??v),save:(k,v)=>{disk[k]=JSON.parse(JSON.stringify(v))}}
  const sent=[],reads=[]
  const read=async url=>{
    reads.push(url)
    if (!pages.has(url)) throw Error('缺离线页面')
    return pages.get(url)
  }
  let now=Date.parse(date+'T12:00:00Z'),batch
  const model={send:async (_,payload,objectMode)=>{
    if (!payload) return 2000000
    assert.equal(objectMode,true)
    const {stage,documents}=JSON.parse(JSON.parse(payload).messages[1].content)
    const results=documents.toReversed().flatMap(stage==='title'?titleResult:answer)
    const response={schemaVersion:1,stage,results}
    sent.push({stage,documents,response})
    return {usage:{input:100,hit:0,output:50},rows:[response]}
  }}
  const run=(mode,...args)=>execute(['--'+mode,'--batch',batch,...args],{clock:()=>now,storage,model,readArticle:read,delayMs:0,
    catalog:entries.filter(Boolean),
    collect:opts=>discover({...opts,read,delayMs:0,sources:entries})})
  const get=k=>disk['daily/'+batch+'/'+k+'.json']
  const scan=(name,...args)=>{
    batch=new Date(now).toISOString().slice(0,10)+'-'+name
    return run('scan','--sources',ids.join(','),...args)
  }
  async function plan() {
    const first=await run('plan','--no-images'),count=sent.length
    assert.equal((await run('plan')).inputHash,first.inputHash)
    assert.equal(sent.length,count)
    return first.planned
  }
  return {run,scan,plan,get,reads,sent,disk,docs:stage=>sent.filter(s=>s.stage===stage).flatMap(s=>s.documents),
    tomorrow:()=>{now+=86400000}}
}

test('§5.1 冷缓存，天气稿与两条品牌公告按真实请求、返回、候选及重算对账',async()=>{
  const pages=new Map(),clarified='此前传闻已澄清，'+announcement
  feed(pages,'brand',[[1,announcement],[2,clarified]])
  news(pages,[['周末天气预报','晴。']])
  const m=native([media,posts],pages)
  await m.scan('mix')
  const {summary}=await m.run('recognize')
  assert.deepEqual(m.docs('title').map(x=>x.title).sort(),['周末天气预报',announcement,clarified].sort())
  assert.deepEqual(m.docs('body').map(x=>x.sentences[0][1]).sort(),[announcement,clarified].sort())
  assert.equal(summary.title.fresh,3)
  assert.equal(summary.body.fresh,2)
  assert.equal(summary.incomplete,false)
  assert.equal(await m.plan(),1)
  const evidence=m.get('evidence')
  assert.equal(evidence.candidates.length,2)
  for (const [i,text] of [[1,announcement],[2,clarified]]) {
    const row=m.get('pool').proposed.find(r=>r.url===postUrl(i))
    assert.equal(row.official.quote,text)
    assert.equal(row.ip_name,'星屿邮局')
    assert.equal(evidence.candidates.find(c=>c.url===row.url).sentences[0][1],text)
  }
  const negative=native([media,posts],pages,{answer:d=>({...scene(d),announcement:'withdrawn'})})
  await negative.scan('changed')
  await negative.run('recognize')
  assert.equal(await negative.plan(),0)
  assert.equal(negative.get('evidence').candidates[0].results[0].announcement,'withdrawn')
  if (process.env.B3_TRACE==='1') console.log('MIX '+JSON.stringify({titles:m.get('titles'),summary,sent:m.sent,
    items:m.get('recognition').items,queue:m.get('recognition-queue'),candidates:evidence.candidates,
    planned:m.get('admission').items.map(i=>i.base.url),skipped:m.get('admission').skipped,
    withdrawn:{sent:negative.sent,queue:negative.get('recognition-queue'),planned:negative.get('admission').items.length}}))
})

test('品牌分波、跨句和渠道、线索账号同样读文，身份和原帖完整性另核',async()=>{
  const pages=new Map(),second='第二弹',opening='冬天来信了。'
  const text=opening+'泡泡玛特正式宣布合作。又到冬季。相约《星屿邮局》。本次在上海门店举办。'
  feed(pages,'brand',[[1,text+'第一弹',opening],[2,text+second,opening],[5,announcement]])
  feed(pages,'lead',[[3,announcement]])
  feed(pages,'channel',[[4,announcement]])
  pages.set(postUrl(5),pages.get(postUrl(5)).replace('weibo.com/u/'+account('brand').id,'weibo.com/u/1234567890'))
  const m=native([posts],pages,{answer:d=>{
    if (d.title!==opening && !d.title.startsWith(opening)) return scene(d)
    const s=scene(d)
    s.participants[0].refs=[2]
    s.participants[1].refs=[4]
    s.issuer.refs=[2,4]
    s.marketEvidence[0].refs=[5]
    return {...s,wave:d.sentences[5][1]}
  }})
  await m.scan('waves')
  const {summary}=await m.run('recognize')
  assert.deepEqual([summary.title.fresh,summary.body.fresh,summary.body.excluded],[5,4,1])
  assert.match(m.get('recognition').items.find(r=>r.url===postUrl(5)).body.reason,/身份/)
  // 召回优先：第一弹/第二弹为不同波次，同双方跨期放行，两条均入库。
  assert.equal(await m.plan(),2)
  const {fields,candidates}=m.get('evidence')
  assert.deepEqual(m.get('pool').proposed.find(r=>r.url===postUrl(1)).official.refs,[2,4])
  assert.equal(fields.find(f=>[f.a,f.b].includes(postUrl(1)) && [f.a,f.b].includes(postUrl(2))).decision,'distinct')
  assert.equal(candidates.find(c=>c.url===postUrl(2)).results[0].wave,second)
  for (const i of [3,4]) {
    assert.ok(candidates.some(c=>c.url===postUrl(i)))
    assert.equal(m.get('pool').proposed.find(r=>r.url===postUrl(i)).official,undefined)
  }
  assert.equal((await m.run('live')).calls,0)
  m.tomorrow()
  await m.scan('repeat')
  const again=await m.run('recognize')
  // 次日轮转跳过未变账号帖：识别阶段不替平台源补读原文（不绕过 maxPostReads 上限、不重读窗外旧帖），
  // 只复用标题缓存；已核原文的正文结果留待下次原文核读（3 日复查）后按缓存复用，本日零付费。
  assert.deepEqual([again.calls,again.summary.title.cached,again.summary.body.cached],[0,5,0])
  assert.equal(m.reads.filter(u=>u===postUrl(1)).length,1)
})

test('两类周刊按文章核读，正文保留旧小节外的第二场，重复网址只提取一次',async()=>{
  const digest='canbaodian-weekly',qq='qq-weekly',docid='LDI49KGO0519EGA0'
  // qq-weekly 已从 sources.json 下线，解析与核读回归用最小夹具保留。
  const qqSource={id:qq,type:'qq-weekly',tier:'review',name:'腾讯新闻·旺旺碎山楂·一周联名事件',
    issues:['https://news.qq.com/rain/a/20261207A0743I00']}
  const url='https://m.163.com/dy/article/'+docid+'.html'
  const issue={title:'一周茶咖大事件 本周速递',ptime:date,docid}
  const other='新雨茶馆携手风灯邮局，活动在上海门店举办。'
  const body='<p>'+announcement+'</p><p>'+other+'</p>'
  const pages=new Map([[source(digest).url,'window.doc_list_data = '+JSON.stringify([issue,issue])],
    [url,'<div class="article-body">'+body+'</div>'],
    [qqSource.issues[0],'<title>【一周联名事件】冬日来信</title><meta name="author" content="旺旺碎山楂">'+
      '<div class="media-meta"><span>'+date+'</span></div><div class="rich_media_content">'+body+'</div>']])
  const m=native([digest,qq],pages,{entries:[source(digest),qqSource],answer:d=>[{...scene(d,'新雨茶馆','风灯邮局',2),fragmentId:'s2'},
    {...scene(d),fragmentId:'s1'}]})
  await m.scan('weekly')
  const {summary}=await m.run('recognize')
  assert.deepEqual([summary.title.fresh,summary.body.fresh],[2,2])
  assert.equal(m.reads.length,3)
  assert.equal(await m.plan(),0)
  const candidates=m.get('evidence').candidates
  assert.equal(candidates.length,4)
  for (const group of Map.groupBy(candidates,c=>c.url).values())
    assert.deepEqual(group.map(c=>c.results[0].fragmentId),['s1','s2'])
  for (const c of candidates) {
    assert.deepEqual(c.sentences,[[1,announcement],[2,other]])
    assert.deepEqual(c.sections,['s1','s2'])
    assert.equal(c.url.includes('#'),false)
  }
})

test('原稿、文末独立邮箱、超长稿、内嵌联系方式、缺正文分别对账',async()=>{
  const pages=new Map(),footer='媒体联系邮箱：press@example.org。'
  news(pages,[['原文',announcement],['尾注',announcement+footer],['长稿',announcement+'长'.repeat(20001)],
    ['内嵌','地址 press@example.org 在此。'+announcement],['缺文','']])
  const m=native([media],pages)
  await m.scan('privacy')
  const {summary}=await m.run('recognize')
  assert.deepEqual([summary.title.fresh,summary.body.fresh,summary.body.excluded],[5,2,3])
  assert.doesNotMatch(JSON.stringify([m.sent,m.get('raw'),m.get('recognition')]),/press@example/)
  assert.deepEqual(m.docs('body').map(x=>x.sentences),[[[1,announcement]],[[1,announcement]]])
  const items=m.get('recognition').items
  assert.equal(items[1].origin.redacted,true)
  assert.match(items[2].body.reason,/20000/)
  assert.match(items[3].body.reason,/敏感/)
  assert.match(items[4].body.reason,/正文/)
  assert.equal(await m.plan(),2)
  assert.equal(m.get('evidence').candidates[1].sentences[0][1],announcement)
  const feedPages=new Map()
  feed(feedPages,'brand',[[6,announcement+footer]])
  const post=native([posts],feedPages)
  await post.scan('tail')
  const checked=await post.run('recognize')
  assert.deepEqual([checked.summary.title.fresh,checked.summary.body.fresh],[1,1])
  assert.doesNotMatch(JSON.stringify([post.sent,post.get('raw'),post.get('recognition')]),/press@example/)
  assert.deepEqual(post.docs('body')[0].sentences,[[1,announcement]])
})

test('报道直接引用官网，官网与报道独立取证，预告无商品，未启用官网不外发',async()=>{
  const pages=new Map(),link='https://www.mcdonalds.com.cn/news/test/'
  const report='据麦当劳宣布，与风灯邮局合作，本次活动在上海门店举办。'
  const direct='麦当劳携手风灯邮局正式官宣联名合作。活动在上海门店举办。'
  news(pages,[['冬季报道',report,'<a href="'+link+'">原文链接</a>']])
  pages.set(link,'<section class="news-detail"><div class="title-box"><time>'+date+'</time></div>'+
    '<div class="cmsPage"><p>'+direct+'</p></div></section>')
  const answer=d=>({...scene(d,'麦当劳','风灯邮局'),announcement:d.title==='冬季报道'?'reported':'claimed',
    marketEvidence:[{scope:'上海门店',refs:[d.title==='冬季报道'?1:2]}]})
  const free=native([media],pages,{answer})
  await free.scan('free')
  assert.equal(await free.plan(),0)
  assert.equal(free.sent.length,0)
  await free.scan('media')
  const limited=await free.run('recognize')
  assert.equal(limited.summary.title.coverage,0.5)
  assert.match(free.get('recognition').excluded[0].reason,/未启用/)
  assert.equal(await free.plan(),1)
  const m=native([media],pages,{answer,scope:[media,'linked-publisher']})
  await m.scan('owner')
  const {summary}=await m.run('recognize')
  assert.deepEqual([summary.title.fresh,summary.body.fresh],[2,2])
  assert.equal(await m.plan(),2)
  const {base}=m.get('admission').items.find(x=>x.base.url===link)
  assert.deepEqual([base.url,base.product,base.start_date,base.end_date],[link,null,null,null])
  const candidates=m.get('evidence').candidates
  const official=candidates.find(c=>c.url===link)
  assert.equal(official.origin.via,candidates.find(c=>c.url!==link).url)
  assert.equal(official.sentences.map(x=>x[1]).join(''),direct)
  assert.doesNotMatch(JSON.stringify(m.sent),/https:|\/news\//)

  // 两篇均掉榜，补读媒体时重新发现官网。两项完成后均应退出待办。
  m.disk['recognition-pending-local.json']=[{url:link,sourceId:'linked-publisher'},
    {url:official.origin.via,sourceId:media}].map(w=>({...w,since:date,stage:'body'}))
  pages.set(source(media).url,'')
  m.tomorrow()
  await m.scan('resume')
  const resumed=await m.run('recognize')
  assert.equal(resumed.summary.body.cached,2)
  assert.equal(resumed.summary.waiting,0)
})

const scla='https://www.scla.com.cn',noticeId='scla-news'
const noticeTitle='泡泡玛特 × 星屿邮局 联名玩具正式上线'
function poster(pages,title=noticeTitle) {
  const url=scla+'/Cn/Index/pageView/catid/16/id/1/ip/12.html'
  const card=scla+'/Public/Uploads/uploadfile/images/20261220/1.png'
  const image=scla+'/Public/Uploads/ueditor/upload/image/20261220/2.jpg'
  pages.set(source(noticeId).urlTemplate.replace('{ip}',12),
    `<a href="${url}"><img src="${card}"><div class="l_wena">${title}</div><div class="l_wenb">${date}</div></a>`)
  pages.set(url,`<div class="l_dtzw"><div class="l_dong">${title}</div><div class="l_donga">2026年12月20日</div></div>
    <div class="l_bianjqbox"><img src="${image}"></div>`)
  return {url,card,image}
}
test('纯图片公告只识别标题，不取图片，不把标题作为正文；同址补上正文后再提取',async()=>{
  const pages=new Map(),{url,image,card}=poster(pages)
  const m=native([noticeId],pages)
  await m.scan('onlytitle')
  const {summary}=await m.run('recognize')
  assert.deepEqual([summary.title.fresh,summary.body.calls],[1,0])
  assert.match(m.get('recognition').items[0].body.reason,/无文字正文/)
  assert.equal(await m.plan(),0)
  assert.ok(!m.reads.includes(image) && !m.reads.includes(card))
  pages.set(url,pages.get(url).replace('<img',announcement+'<img'))
  await m.scan('withtext')
  const again=await m.run('recognize')
  assert.deepEqual([again.summary.title.cached,again.summary.body.fresh],[1,1])
  assert.deepEqual(m.docs('body')[0].sentences,[[1,announcement]])
  assert.doesNotMatch(JSON.stringify(m.sent),/https:|\.jpg/)
})

test('未配置来源、未适配单篇、受限地址、摘要和失败不冒充识别',async()=>{
  const pages=new Map(),id='so-news'
  const searchSource={id,type:'search',tier:'discovery',name:'360资讯·补搜',keywords:['测试'],
    urlTemplate:'https://news.so.com/ns?q={keyword}&rank=rank_time&src=srp&fr=none'}
  const entries=[searchSource,source(posts)]
  const root='https://www.bjnews.com.cn/detail/',good=root+'110.html',bad=root+'111.html'
  const titles=[good,bad,'https://unknown.example.org/doc','https://example.org/path?token=hidden']
  pages.set(searchSource.urlTemplate.replace('{keyword}',encodeURIComponent('测试')),titles.map((url,i)=>
    `<div class="res-list"><a href="${url}" title="新闻${i}"></a><span class="time">${date}</span><p class="summary">摘要不可替代</p></div>`).join(''))
  pages.set(good,'<div class="article-text"><div class="content-name">'+announcement+'</div></div>')
  feed(pages,'lead',[[3,announcement]])
  const m=native([id,posts],pages,{entries,scope:[id]})
  await m.scan('restricted')
  const {summary}=await m.run('recognize')
  assert.equal(summary.listed,5)
  assert.deepEqual([summary.title.fresh,summary.title.eligible,summary.title.coverage],[2,4,0.5])
  assert.equal(summary.bySource.find(s=>s.sourceId===posts).missed,1)
  assert.equal(summary.bySource.find(s=>s.sourceId===id).restricted,1)
  assert.equal(summary.body.fresh,1)
  assert.equal(summary.body.excluded,1)
  assert.equal(m.reads.includes(titles[2]),false)
  assert.doesNotMatch(JSON.stringify(m.sent),/摘要不可替代|hidden|unknown.example/)
  assert.match(m.get('recognition').items.find(i=>i.url===bad).body.reason,/读取失败/)
  assert.equal(await m.plan(),0)
})

test('全配置原生入口逐源对账，重复渠道不重复提取，搜索只读适配原稿',async()=>{
  const pages=new Map(),ids=sources.map(s=>s.id)
  const label='新的冬日来信'
  const story=(id,html)=>pages.set(id,html)
  const sclaUrl=scla+'/Cn/Index/pageView/catid/18/id/2/ip/12.html'
  const rss='https://nowre.com/fashion/1234567/ice/'
  const game='https://www.gamersky.com/hardware/202612/123.shtml'
  const bj='https://www.bjnews.com.cn/detail/110.html'
  const docid='LDI49KGO0519EGA0'
  let seq=0
  for (const s of sources) {
    switch (s.type) {
      case 'socialbeta':
      case 'socialbeta-scenes': {
        const url=source(media).url+'/'+(60001+seq++)
        const card=`<li><div class="tit"><a href="${url}">${label}</a></div><div class="date">${date}</div></li>`
        if (s.url) story(s.url,card)
        else for (const tag of s.tags) story(s.urlTemplate.replace('{tag}',encodeURIComponent(tag)),card)
        story(url,`<title>${label}｜SocialBeta</title><div class="info_cam">${date}</div><div class="cont_cam"><div class="content">${announcement}</div></div>`)
        break
      }
      case 'gamersky':
        for (const ch of s.channels) for (const kw of s.keywords)
          story(s.urlTemplate.replace('{channel}',ch).replace('{keyword}',encodeURIComponent(kw)).replace('{page}',1),
            `<li><div class="t2"><a href="${game}">${label}</a></div><span class="time">${date}</span></li>`)
        story(game,'<div class="Mid2L_con">'+announcement+'</div>')
        break
      case 'search':
        for (const kw of s.keywords) story(s.urlTemplate.replace('{keyword}',encodeURIComponent(kw)),
          `<div class="res-list"><a href="${bj}" title="${label}"></a><span class="time">${date}</span><p class="summary">禁止借用摘要</p></div>`)
        story(bj,'<div class="article-text"><div class="content-name">'+announcement+'</div></div>')
        break
      case 'yystv':
        story(s.url,'<a class="news-item-text" href="/n/10001">'+label+'</a>')
        story('https://www.yystv.cn/n/10001',`<div class="article-section"><div class="news-info-createtime">${date}</div><div class="news-content">${announcement}</div></div>`)
        break
      case 'scla':
        for (const ip of s.ips) for (const tab of s.tabs??[1,2])
          story(s.urlTemplate.replace('{ip}',ip.id).replace('{tab}',tab).replace('{page}',1),ip.id===12 && tab===1?
            `<a href="${sclaUrl}"><div class="l_hdlbz">${label}</div><div class="l_sjzh">${date}</div></a>`:'')
        story(sclaUrl,'<div class="l_dtzw"><span class="l_donga">'+date+'</span></div><div class="l_bianjqbox">'+announcement+'</div>')
        break
      case 'scla-news':
        poster(pages,'泡泡玛特 × 名侦探柯南 联名玩具正式上线')
        break
      case 'nowre':
        story(s.url,`<rss><channel><item><guid>https://nowre.com/?p=1234567</guid><link>${rss}</link><title>${label}</title><pubDate>${date}</pubDate></item></channel></rss>`)
        story(rss,'<div class="info-common-cont">'+announcement+'</div>')
        break
      case 'sina-media':
        feed(pages,'brand',[[1,announcement],[2,'此前传闻已澄清，'+announcement]])
        feed(pages,'lead',[[3,announcement]])
        feed(pages,'channel',[[4,announcement]])
        break
      case 'digest':
        story(s.url,'window.doc_list_data = '+JSON.stringify([{title:'一周茶咖大事件 冬日',ptime:date,docid}]))
        story('https://m.163.com/dy/article/'+docid+'.html','<div class="article-body"><p>'+announcement+'</p></div>')
        break
      case 'qq-weekly':
        story(s.issues[0],`<title>【一周联名事件】冬日</title><meta name="author" content="旺旺碎山楂">
          <div class="media-meta"><span>${date}</span></div><div class="rich_media_content"><p>${announcement}</p></div>`)
        break
      default: assert.fail('需补离线样本 '+s.id)
    }
  }
  const m=native(ids,pages)
  await m.scan('catalog')
  const {summary}=await m.run('recognize')
  await m.plan()
  if (process.env.B3_TRACE==='1') console.log('CATALOG '+JSON.stringify({summary,stats:m.get('discovery').stats,
    items:m.get('recognition').items,queue:m.get('recognition-queue'),sent:m.sent,
    skipped:m.get('admission').skipped,planned:m.get('admission').items.map(i=>i.base.url)}))
  const unique=ids.length+3
  assert.deepEqual([summary.title.fresh,summary.body.fresh],[unique,unique-1])
  assert.equal(summary.bySource.length,ids.length)
  assert.equal(summary.incomplete,false)
  for (const s of summary.bySource) {
    const count=s.sourceId===posts?4:1
    assert.equal(s.error,undefined,s.sourceId)
    assert.deepEqual([s.title.fresh,s.body.fresh,s.failures],[count,s.sourceId===noticeId?0:count,0],s.sourceId)
  }
  assert.equal(m.get('evidence').candidates.length,unique-1)
  assert.equal(m.docs('body').length,unique-1)
  assert.doesNotMatch(JSON.stringify(m.sent),/禁止借用摘要|https:|账号认证|mediaDigest/)
  assert.equal((await m.run('live')).calls,0)
})

test('本轮读文上限后跨日恢复，另一个来源失败不能声称全站覆盖',async()=>{
  const pages=new Map()
  feed(pages,'brand',[[1,announcement],[2,'此前传闻已澄清，'+announcement]])
  const m=native([media,posts],pages)
  await m.scan('limited','--limit','1')
  const {summary}=await m.run('recognize')
  assert.equal(summary.incomplete,true)
  assert.equal(summary.bySource.find(s=>s.sourceId===media).title.coverage,null)
  assert.deepEqual([summary.title.fresh,summary.body.fresh,summary.body.excluded],[2,1,1])
  assert.equal(m.get('recognition').waiting[0].stage,'body')
  m.tomorrow()
  await m.scan('resume')
  const again=await m.run('recognize')
  assert.deepEqual([again.summary.title.cached,again.summary.body.cached,again.summary.body.fresh],[2,1,1])
  assert.equal(m.get('recognition').waiting.length,0)
  assert.equal(await m.plan(),1)
})

test('原生 lead 主页、原帖、认证和宣布主体一致可签发，缺企业认证不通过',async()=>{
  const pages=new Map(),a=account('lead')
  const text=a.brand+' × 《星屿邮局》正式官宣联名合作，本次联名活动在上海门店举办。'
  feed(pages,a,[[1,text],[2,text]])
  pages.set(postUrl(2),pages.get(postUrl(2)).replace('verified-badge blue-v','verified-badge'))
  const m=native([posts],pages,{answer:d=>scene(d,a.brand)})
  await m.scan('native-lead')
  await m.run('recognize')
  assert.equal(await m.plan(),1)
  const proof=m.get('pool').proposed.find(r=>r.url===postUrl(1)).official
  assert.equal(proof.name,a.name)
  assert.equal(m.get('pool').proposed.find(r=>r.url===postUrl(2)).official,undefined)
  assert.equal(m.get('recognition').items.find(i=>i.url===postUrl(1)).origin.identity.author.id,a.id)
})

test('渠道本场联合推出可以官宣，只有上架销售或转发不能签发',async()=>{
  // 渠道号须账号名与品牌同名（可带「中国」）才按渠道签发；谷知谷知账号名带 GOOOODDS 后缀，这里用同名的屈臣氏渠道号。
  const pages=new Map(),a=source(posts).accounts.find(x=>x.role==='channel' && x.brand==='屈臣氏')
  feed(pages,a,[[81,a.brand+'联合星屿邮局推出联名周边，在上海门店首发。'],
    [82,a.brand+'上海门店上架星屿邮局联名周边。'],[83,'转发微博：'+a.brand+'联合星屿邮局推出周边，在上海门店首发。']])
  const m=native([posts],pages,{answer:d=>scene(d,a.brand)})
  await m.scan('channel')
  await m.run('recognize')
  assert.equal(await m.plan(),1)
  assert.equal(m.get('admission').items[0].base.url,postUrl(81))
  assert.equal(m.get('pool').proposed.filter(r=>r.official).length,1)
})

test('认证母品牌可为正文明确归属的 IP 或子品牌发布，单纯同文出现不算归属',async()=>{
  const pages=new Map()
  feed(pages,'brand',[[84,'泡泡玛特旗下IP星屿邮局携手月白茶坊推出联名礼盒，在上海门店首发。'],
    [85,'泡泡玛特转售星屿邮局携手月白茶坊推出的联名礼盒，在上海门店上架。'],
    [86,'泡泡玛特旗下子品牌蓝海茶馆官宣与云岛联名，上海门店首发。']])
  const m=native([posts],pages,{answer:d=>{
    const sub=d.sentences[0][1].includes('子品牌'),subject=sub?'蓝海茶馆':'星屿邮局'
    return {...(sub?scene(d,subject,'云岛'):scene(d,'月白茶坊')),issuer:{name:sub?'泡泡玛特':subject,refs:[1]},
      publisherRelation:{owner:'泡泡玛特',subject,kind:sub?'sub_brand':'owned_ip',refs:[1]}}
  }})
  await m.scan('owned')
  await m.run('recognize')
  assert.equal(await m.plan(),2)
  assert.deepEqual(m.get('admission').items.map(x=>x.base.brand).sort(),['月白茶坊','蓝海茶馆'])
  assert.equal(m.get('recognition').items.find(i=>i.url===postUrl(85)).body.status,'failed')
})
