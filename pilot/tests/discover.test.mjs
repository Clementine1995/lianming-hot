import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {articleBody,assemble,discover} from '../discover.mjs'
import {parseSearch} from '../../src/collect.js'
import {planAdmissions} from '../admission.mjs'
import {makeInput,select} from '../intake.mjs'

// 全部页面由内存提供。刻意用未登记的品牌和 IP，不依赖历史名单、私有快照或账本。
const date='2026-12-19',batch=date+'-discovery',checkedAt=date+'T01:00:00.000Z',now=Date.parse(checkedAt)
const before={local:true,readAt:checkedAt,items:[],details:[],detailsAvailable:true}
const options={batch,before,now,clock:()=>now,delayMs:0}
const url='https://socialbeta.com/campaign/701'
const title='新雨茶馆 × 《风灯邮局》 冬季联名'
const body='新雨茶馆携手《风灯邮局》正式推出联名陶瓷杯。上海门店开售。'
const raw={batch,items:[{url,title,date,public:true,checkedAt,body}]}
const official={action:'已核官宣',date,checkedAt,name:'新雨茶馆官方',region:'cn',
  quote:body,url:'https://brand.example.org/news/123'}
const list=(href=url,t=title,d=date)=>'<li><div class="tit"><a href="'+href+'">'+t+'</a></div><span class="date">'+d+'</span></li>'
const article='<title>'+title+'｜SocialBeta</title><div class="info_cam">'+date+'</div>'+
  '<div class="cont_cam"><div class="content"><p>'+body+'</p></div></div>'
const read=async u=>u===url?article:list()
const getChecks=(source=raw,edit={})=>({batch,items:[{url:source.items[0].url,official,
  version:assemble(source,before,null,now).queue[0].version,...edit}]})
const extract=(pool)=>select(makeInput(pool,before,now),date,now).docs

test('自采未收录的新 IP，媒体报道只待核，版本匹配的一手依据才能进入主表和商品审核',async()=>{
  const result=await discover({...options,read,sourceIds:['socialbeta-index']})
  assert.equal(result.coverage.complete,1)
  const {pool,queue}=assemble(result.raw,before,null,now,{native:true})
  assert.deepEqual([queue[0].brand,queue[0].ip_name],['新雨茶馆','风灯邮局'])
  assert.match(queue[0].reason,/一手依据/)
  assert.equal(planAdmissions(before,pool,now).items.length,0)
  assert.equal(extract(pool).length,0)
  const ready=assemble(result.raw,before,getChecks(result.raw),now).pool
  assert.equal(planAdmissions(before,ready,now).items.length,1)
  assert.deepEqual(extract(ready).map(d=>d.url),[url])
  await assert.rejects(discover({...options,read,clock:()=>now+86400000,sourceIds:['socialbeta-index']}),/跨日/)
  await assert.rejects(discover({...options,read,sourceIds:'socialbeta-index'}),/信源/)
})

test('新创华自采只认当前栏目、当前正文、同句双方和明确发布动作',async()=>{
  const source={id:'scla',type:'scla',name:'新创华授权',ips:[{name:'风灯邮局',id:910}],tabs:[1],
    urlTemplate:'https://www.scla.com.cn/Cn/Index/listView/catid/18/ip/{ip}/t/{tab}/p/{page}.html'}
  const link='https://www.scla.com.cn/Cn/Index/pageView/catid/18/id/110/ip/910.html'
  const tile='<a href="'+link+'"><div class="l_hdlbz">'+title+'</div><div class="l_sjzh">2026年12月19日</div></a>'
  const page='<div class="l_dtzw"><span class="l_donga">2026年12月19日</span></div><div class="l_bianjqbox">'+body+'</div>'
  const found=await discover({...options,sources:[source],read:async u=>u===link?page:tile})
  const doc=found.raw.items[0]
  const submit=(patch={},native=true)=>assemble({batch,items:[{...doc,...patch}]},before,null,now,{native}).pool
  assert.equal(planAdmissions(before,submit(),now).items.length,1)
  assert.equal(submit({official},false).proposed[0].official,undefined)
  for (const patch of [{sourceId:'so-news'},{url:link.replace('18/id','16/id')},{pending:true},{withdrawn:true},
    {truncated:true},{dateConflict:true},{date:'2026-12-20'},{body:'新雨茶馆携手风灯邮局联动开场。'},
    {body:'新雨茶馆携手风灯邮局计划正式推出联名茶杯。'},{body:'新雨茶馆正式发售茶杯。风灯邮局也推出联名。'}])
    assert.equal(submit(patch).proposed[0].official,undefined,JSON.stringify(patch))
})

test('游研社只取指定单篇的 JSON 主文和创作时间，不能读回复、已删除文章或执行脚本',async()=>{
  const target='https://www.yystv.cn/n/135'
  const row='<div class="news-item"><a class="news-item-text" href="/n/135">'+title+'</a><p class="latest-info">'+date+'</p></div>'
  const data={id:'135',text:body,title,delflag:'0',createtime:'2026-12-09 03:11:30'}
  const page=(edit={})=>'<div class="news-wrapper"><div class="main-left">评论</div></div><script>\n'+
    'const data = '+JSON.stringify({...data,...edit})+';\nthrow Error("禁止执行")\n</script>'
  const scan=async html=>discover({...options,sourceIds:['yystv-new'],read:async u=>u===target?html:row})
  const doc=(await scan(page())).raw.items[0]
  assert.deepEqual([doc.url,doc.date,doc.body,doc.dateConflict],[target,'2026-12-09',body,undefined])
  for (const html of [page({id:'136'}),page({delflag:1}),page({createtime:'2026-02-30'}),
    '<div class="news-wrapper"><time datetime="'+date+'"></time>只剩评论</div>'])
    assert.equal((await scan(html)).coverage.complete,0)
})

test('各站正文与发文日限定在正文区，拒绝推荐、关联文章或错页',()=>{
  const ad='<time datetime="2026-01-01"></time><nav>导航</nav>'
  const game='https://www.gamersky.com/hardware/202612/999.shtml'
  const doc=articleBody(ad+'<div class="Mid2L_tit"><div class="detail">'+date+' 16:32:11 来源：本站</div></div>'+
    '<div class="Mid2L_con"><p>'+body+'</p><div class="pagecss">分页</div></div>',{url:game,title})
  assert.deepEqual([doc.date,doc.body],[date,body])
  const nowre=articleBody(ad+'<div class="info-common-cont">'+body+
    '<div class="info-common-source"><a href="https://host.lan/x">来源</a></div></div>',
  {url:'https://nowre.com/fashion/202612/test/',title,date})
  assert.deepEqual([nowre.body,nowre.date,nowre.links],[body,date,[]])
  assert.throws(()=>articleBody('<link rel="canonical" href="'+url+'">'+ad,{url:game}),/主链接不符/)
  assert.equal(articleBody(article.replace('</p>','</p><div class="related">别篇内容</div>'),{url}).body,body)
  const search=d=>parseSearch('<div class="res-list"><a href="'+url+'" title="'+title+'"></a><span class="time">'+
    d+'</span></div>','搜索',new Date('2026-12-18T16:01:00Z'))[0].date
  assert.deepEqual([search('今天'),search('2分钟前'),search('昨天 21:19'),search('2026-02-30')],
    [date,'2026-12-18','2026-12-18',null])
})

test('同址撤回、改时间或改来源必须重新核验，导入自称官方和冲突市场无效',()=>{
  const checks=getChecks()
  for (const patch of [{withdrawn:true},{dateWithdrawn:true},{source:'另一来源'},{region:'overseas'},{brand:'另一个品牌'},
    {conflict:true},{checkedAt:'2026-12-19T00:00:00Z'},{pending:true},{public:false},{snippet:true}]) {
    const modified={...raw.items[0],...patch}
    assert.throws(()=>assemble({batch,items:[modified]},before,checks,now),/版本/)
    const duplicate=assemble({batch,items:[raw.items[0],modified]},before,null,now)
    assert.equal(duplicate.pool.items[0].conflict,true)
  }
  const fake={batch,items:[{...raw.items[0],official}]}
  assert.equal(assemble(fake,before,null,now).pool.proposed[0].official,undefined)
  const mismatch=assemble(raw,before,getChecks(raw,{region:'overseas',official:{...official,region:'overseas'}}),now)
  assert.equal(planAdmissions(before,mismatch.pool,now).items.length,0)
  const unknown={batch,items:[{...raw.items[0],url:'https://news.example.org/entry/10'}]}
  const reviewed=assemble(unknown,before,getChecks(unknown),now).pool
  assert.equal(planAdmissions(before,reviewed,now).items.length,1)
  assert.equal(extract(reviewed).length,0)
})

test('私有、带参、含敏感文字和路径穿越的稿件不复述、不外送、不作新条目',async()=>{
  const links=['https://host.lan/a','https://host.home/a','https://127.0.0.1/x',url+'?sharecode=x',
    url+'/../702',url+'/%2e%2e/702',url+'/%74oken%3dx','https://name@example.org/x']
  const calls=[]
  const result=await discover({...options,sourceIds:['socialbeta-index'],read:async u=>{
    calls.push(u)
    return links.map(link=>list(link)).join('')+list(url,'敏感资料 token=SHOULD_NOT_LEAK')
  }})
  assert.equal(calls.length,1)
  assert.equal(result.raw.items.length,0)
  assert.doesNotMatch(JSON.stringify(result),/SHOULD_NOT_LEAK/)
  for (const link of links) {
    assert.equal(assemble({batch,items:[{url:link}]},before,null,now).pool.items.length,0)
    assert.throws(()=>assemble(raw,before,getChecks(raw,{official:{...official,url:link}}),now),/私有/)
  }
  const secret=assemble({batch,items:[{...raw.items[0],body:body+' password=SHOULD_NOT_LEAK'}]},before,null,now)
  assert.doesNotMatch(JSON.stringify(secret),/SHOULD_NOT_LEAK/)
  assert.equal(planAdmissions(before,secret.pool,now).items.length,0)
  assert.equal(extract(secret.pool).length,0)
})

test('全量留额补掉出列表的缺口，已读降权，撤回、已结束、人工维护及指定来源均不补采',async()=>{
  const old=(id,patch={})=>({id,url:'https://socialbeta.com/campaign/'+id,title,pub_date:date,
    region:'cn',brand:'新雨茶馆',ip_name:'风灯邮局',...patch})
  const base={...before,items:[old(500),old(501),old(502),old(503,{pub_date:'2026-06-01'}),
    old(504,{end_date:'2026-12-12'}),old(505,{url:'https://host.home/a'}),old(506,{region:'overseas'}),
    old(507,{omit:true}),old(508,{guide:[{}]})],
    details:[{collab_id:501,state:'withheld'},{collab_id:502,state:'published'}]}
  const args={...options,before:base,includeGaps:true,sources:[{id:'socialbeta-index',type:'socialbeta',name:'SocialBeta',
    url:'https://socialbeta.com/campaign'}],read:async u=>u.endsWith('/campaign')?
      [701,702,703,704,705,706].map(i=>list('/campaign/'+i)).join(''):article}
  const ids=s=>s.raw.items.map(x=>Number(x.url.split('/').at(-1)))
  const first=await discover({...args,limit:5})
  // 存量补缺让位新稿：同档（当天）时先读新稿，500/506 顺延到下一批。
  assert.deepEqual(ids(first),[701,702,703,704,705])
  assert.equal(first.coverage.gaps.fromSnapshot,2)
  assert.equal(first.coverage.gaps.complete,0)
  const second=await discover({...args,limit:3,recent:first.raw.items.map(x=>x.url)})
  assert.deepEqual(ids(second),[706,500,506])
  assert.equal(second.coverage.repeated,0)
  assert.equal(second.coverage.gaps.complete,2)
  assert.deepEqual(ids(await discover({...args,sourceIds:['socialbeta-index']})),[701,702,703,704,705,706])
  assert.deepEqual(ids(await discover(args)),[701,702,703,704,705,706,500,506])
})

test('逐频道失败保留成功项并脱敏；全配置空响应、周刊线索隔离、零延时均可离线执行',async t=>{
  t.mock.method(globalThis,'fetch',async()=>assert.fail('不得发起真实请求'))
  const calls=[]
  const config=JSON.parse(readFileSync(new URL('../../sources.json',import.meta.url)))
  const fixtures=name=>readFileSync(new URL('../../test/'+name,import.meta.url),'utf8')
  const result=await discover({...options,read:async u=>{
    calls.push(u)
    if (u.includes('/shouyou/')) throw Error('secret=DO_NOT_PRINT')
    if (u.includes('so.gamersky.com/all/'))
      return '<li><div class="t2"><a href="https://www.gamersky.com/hardware/202612/123.shtml">'+title+'</a></div>'+
        '<span class="time">'+date+'</span></li>'
    if (u.includes('www.gamersky.com/hardware/')) return '<div class="Mid2L_con">'+body+'</div>'
    if (u.includes('m.163.com/news/sub/')) return fixtures('fixtures-digest-index.html')
    if (u.includes('m.163.com/')) return fixtures('fixtures-digest.html')
    return ''
  }})
  assert.deepEqual(result.coverage.stats.map(s=>s.id),config.sources.map(s=>s.id))
  // 腾讯新闻周刊（qq-weekly）与 360 定向扫描（so-news）已从每日信源下线，不再被扫描。
  assert.ok(!calls.some(u=>u.includes('news.qq.com/')),'已下线的周刊仍被扫描')
  assert.ok(!calls.some(u=>u.includes('news.so.com/')),'已下线的定向扫描仍被请求')
  assert.ok(calls.includes('https://nowre.com/feed/'))
  assert.ok(result.coverage.pending.some(q=>q.reason.includes('周刊')))
  assert.equal(result.coverage.stats.find(s=>s.id==='gamersky').failures.length,3)
  assert.equal(result.coverage.complete,1)
  assert.doesNotMatch(JSON.stringify(result),/DO_NOT_PRINT/)
})
test('已导入普通攻略但缺活动节点时仍复读，只补日历，不重送商品',async()=>{
  const main={id:22,title,url,brand:'新雨茶馆',ip_name:'风灯邮局',pub_date:date,region:'cn'}
  const detail={collab_id:22,state:'published',import_batch:'earlier',guide:[{text:body,fields:['商品'],url,source:'正文',date}],
    images:[],events:[],checked_at:null}
  const baseline={...before,items:[main],details:[detail]}
  const scan=opts=>discover({...options,before:baseline,includeGaps:true,read,sourceIds:['socialbeta-index'],...opts})
  const {raw}=await scan()
  assert.equal(raw.items.length,1)
  const {pool}=assemble(raw,baseline,null,now)
  assert.equal(select(makeInput(pool,baseline,now),date,now).docs.length,0)
  for(const patch of [{checked_at:checkedAt},{guide:[{linked:true}]},{events:[{}]}]){
    const current={...baseline,details:[{...detail,...patch}]}
    assert.equal((await scan({before:current})).raw.items.length,0)
  }
})
test('新稿名额先给明确实体联名，问句用同篇署名补双方，仍需独立官宣',async()=>{
  const question='新雨茶馆，把风灯邮局装进杯子了？'
  const pages=new Map([
    ['https://socialbeta.com/campaign',list('/campaign/1','年度关键词出炉')+
      list('/campaign/2',question)+list('/campaign/3','新雨茶馆 × 风灯邮局 联名礼盒')],
    ['https://socialbeta.com/campaign/2','<div class="content">新雨茶馆再次与《风灯邮局》合作，推出联名系列礼盒。</div>'],
  ])
  const result=await discover({...options,sourceIds:['socialbeta-index'],read:async u=>pages.get(u)??article,limit:2})
  assert.deepEqual(result.raw.items.map(d=>d.url.split('/').at(-1)),['3','2'])
  const {queue,pool}=assemble(result.raw,before,null,now,{native:true})
  assert.deepEqual([queue[1].brand,queue[1].ip_name],['新雨茶馆','风灯邮局'])
  assert.equal(planAdmissions(before,pool,now).items.length,0)
})

test('存量关联报道不占正文名额，补缺仍按原主链接，后续批次优先未读新稿',async()=>{
  const main='https://socialbeta.com/campaign/500'
  const source={id:'socialbeta-index',type:'socialbeta',name:'SocialBeta',url:'https://socialbeta.com/campaign'}
  const entries=[701,702,703,704,500].map(i=>list('/campaign/'+i)).join('')
  for (const also_urls of [url,[url],JSON.stringify([url+'/?utm_source=test'])]) {
    const base={...before,items:[{id:500,title,url:main,pub_date:date,brand:'新雨茶馆',
      ip_name:'风灯邮局',region:'cn',also_urls}]}
    const calls=[]
    const args={...options,before:base,includeGaps:true,sources:[source],limit:3,read:async u=>{
      if (u===source.url) return entries
      calls.push(u)
      return article
    }}
    const first=await discover(args)
    // 701 关联去重；702/703/704 新稿优先；存量 500 顺延到下一批。
    assert.deepEqual(calls,[source.url+'/702',source.url+'/703',source.url+'/704'])
    assert.equal(first.coverage.stats[0].duplicate,1)
    assert.equal(first.coverage.gaps.read,0)
    assert.deepEqual(first.coverage.pending.map(x=>x.url),[main])
    const next=await discover({...args,recent:first.raw.items.map(x=>x.url),limit:1})
    assert.deepEqual(next.raw.items.map(x=>x.url),[main])
    assert.ok(!calls.includes(url))
  }
})

test('B2 临近开售的存量提级排最前，新稿按时效随后',async()=>{
  const old=(id,patch={})=>({id,url:'https://socialbeta.com/campaign/'+id,title,pub_date:date,
    region:'cn',brand:'新雨茶馆',ip_name:'风灯邮局',...patch})
  // 500 明天开售（P0 临近），列表 701/702 是当天新稿（P1）。
  const base={...before,items:[old(500,{start_date:'2026-12-20'})]}
  const args={...options,before:base,includeGaps:true,sources:[{id:'socialbeta-index',type:'socialbeta',
    name:'SocialBeta',url:'https://socialbeta.com/campaign'}],
    read:async u=>u.endsWith('/campaign')?[701,702].map(i=>list('/campaign/'+i)).join(''):article}
  const ids=s=>s.raw.items.map(x=>Number(x.url.split('/').at(-1)))
  const first=await discover({...args,limit:2})
  assert.deepEqual(ids(first),[500,701],'P0 临近存量 500 先读，再 P1 新稿 701')
})

test('B8整改 · 同档同日同等证据补缺：正逆序均国内先读（附录C，A07/A30）',async()=>{
  const day='2026-12-20',at=day+'T13:00:00Z',clockNow=Date.parse(at)
  const mk=(id,region,brand,ip)=>({id,url:'https://socialbeta.com/campaign/'+id,
    title:brand+' × 《'+ip+'》 联名礼盒',brand,ip_name:ip,region,pub_date:day,source:'SocialBeta'})
  const cn=mk(500,'cn','新雨茶馆','风灯邮局'),jp=mk(701,'overseas','月光茶馆','夏日花园')
  const root='https://socialbeta.com/campaign'
  const run=items=>discover({now:clockNow,batch:day+'-offline',clock:()=>clockNow,delayMs:0,
    before:{readAt:at,local:true,items,details:[],detailsAvailable:true},limit:1,includeGaps:true,
    sources:[{id:'socialbeta-index',type:'socialbeta',name:'SocialBeta',url:root}],
    read:async u=>{
      if(u===root)return ''
      const x=items.find(i=>i.url===u)
      return '<title>'+x.title+'｜SocialBeta</title><div class="info_cam">'+day+'</div><div class="cont_cam"><div class="content">'+x.brand+'携手《'+x.ip_name+'》在'+(x.region==='cn'?'上海':'日本东京')+'门店正式推出联名礼盒。</div></div>'
    }})
  for(const items of [[jp,cn],[cn,jp]]){
    const r=await run(items)
    assert.deepEqual(r.raw.items.map(x=>x.region),['cn'],'输入 '+items.map(i=>i.region)+' 限读1篇应先读国内')
    assert.deepEqual(r.coverage.pending.map(x=>x.priority),['P1'],'海外同档延期，跨档优先级保留')
  }
})
