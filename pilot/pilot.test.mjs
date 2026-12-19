import test from 'node:test'
import assert from 'node:assert/strict'
import { index, record, revision, shanghai } from './store.mjs'
import { analyze, plan } from './analyze.mjs'
import { complete, totals, cap, loadLedger } from './ledger.mjs'
import { stats, render } from './report.mjs'
import { articleURL, scan } from './scan.mjs'
import { rssDates } from './nowre.mjs'
import { article as release } from './prtimes.mjs'
import { supplement } from './literal.mjs'
import { imageURL, originalURL } from './follow.mjs'
import { marketOf, marketOrder } from './market.mjs'

const doc = { url:'https://socialbeta.com/campaign/123',title:'城里来了新朋友？',date:'2026-12-18',
  body:'新夜咖啡携手微光正式推出联名杯。联名杯售价29元。12月23日在官方商城发售。' }
const pair = ['合作',['新夜咖啡','微光'],[1]]
const check = (input, ...rows) => analyze(input,plan(input),{rows})
const job = plan(doc)

test('国内联名按活动市场优先，与品牌国籍、价格、库存和能否下单无关',()=>{
  for (const body of ['日本品牌在成都开设限定主题店，现场仅展示。','国内联名尚未开售。',
    '上海快闪店仅限抽签，名额已满。','纽约首发。中国大陆同步举办联动。','中国大陆联名活动暂未公布售价。']) {
    assert.equal(marketOf({body}).market,'cn',body)
  }
  for (const body of ['东京限定联名支持直邮中国大陆。','全球联动，中国内地暂未上线。',
    '国内品牌在伦敦开设联名主题店。','日本限定，国内代购有现货。']) {
    assert.equal(marketOf({body}).market,'overseas',body)
  }
  for (const body of ['日本设计师推出联名款。','美国拍摄联名广告。','联名售价2000日元。',
    '联名系列全球发售。','亚洲市场同步发售。','上次在北京举行联名快闪。','纽约街头品牌推出联名鞋。']) {
    assert.equal(marketOf({body}).market,'unknown',body)
  }
  assert.equal(marketOf({body:'国内联名活动开启。中国内地不参与。'}).market,'unknown')
  const tasks = ['东京特卖会联名现货','联名发布','上海限定联名抽选'].map(title=>marketOf({title})).sort(marketOrder)
  assert.deepEqual(tasks.map(t=>t.market),['cn','unknown','overseas'])
})

test('限额只够一篇时，国内活动先读，单独复读不跳过海外变更',async()=>{
  const state = {}
  const list = ['海外限定联名现货','全新未知联动','武汉主题店联动仅供展示'].map((title,i)=>
    '<div class="list"><ul><li><div class="tit"><a href="'+doc.url+i+'">'+title+'</a></div></li></ul></div>').join('')
  const fetchPage = async url=>url.includes('/tag/') ? list :
    '<title>品牌活动</title><div class="info_cam">2026-12-18</div><div class="cont_cam"><div class="content">海外联名已撤回。</div></div>'
  const args = {feeds:['social'],since:doc.date,today:doc.date,limit:1,state,base:index([]),fetchPage}
  const first=await scan(args)
  assert.equal(first.entries[0].url,doc.url+'2')
  assert.equal(first.deferred,2)
  const retry=await scan({...args,recheck:true})
  assert.equal(retry.entries[0].url,doc.url+'2')
})

test('正文判合作，名字、金额、行号必须回到同一篇',()=>{
  const item = check(doc,pair,['商品','联名杯',[1]],['单品价','联名杯',[2],'29元'],['单品价','联名杯',[2],'9元'],
    ['渠道','官方商城',[3]],['时间','12月23日',[3]],['赠品','立牌',[9]])
  assert.equal(item.status,'候选')
  assert.equal(item.rejected.length,2)
  assert.equal(stats([item]).triplet,1)
  assert.equal(stats([item]).price,1)
  for (const bad of [['合作',['微光','未提及'],[1]],['合作',['微光','微光'],[1]],['合作',pair[1],[2]],null]) {
    assert.equal(check(doc,bad,['商品','联名杯',[1]]).facts.length,0)
  }
  assert.equal(check(doc).status,'未识别实体合作')
})

test('二次公告、虚拟权益、传闻、单店售罄、抽奖与排除地区',()=>{
  for (const extra of ['宣布延期','已撤回','网传','尚未官宣']) assert.ok(plan({...doc,body:doc.body+extra}).skip)
  const text = {...doc,body:doc.body+'仅西街店售罄。中国内地暂未上线。通过官网抽奖领取贴纸。消费满39元赠明信片。'}
  const item = check(text,pair,['渠道','中国内地',[5]],['限制','西街店',[4]],['渠道','官网',[6]],
    ['单品价','明信片',[7],'39元'],['赠品','贴纸',[6]])
  assert.equal(item.status,'候选')
  assert.equal(stats([item]).channel,0)
  assert.equal(stats([item]).price,0)
  assert.deepEqual(item.facts.filter(f=>!f.warning).map(f=>f.type),['限制'])
  assert.equal(item.restrictions.length,2)
  const game = {...doc,body:'新夜咖啡携手微光正式推出游戏内商店联动道具。'}
  assert.equal(stats([check(game,pair,['商品','道具',[1]])]).product,0)
})

test('同一 URL 的变化独立记录，删文不回退、恢复不重复付费',()=>{
  const state = {}
  assert.equal(record(state,doc,'A'),'初见')
  assert.equal(record(state,doc,'B'),'未变')
  const next = {...doc,body:doc.body.replace('29元','59元')}
  assert.equal(record(state,next,'C'),'改文')
  assert.equal(state[doc.url].firstSeen,'A')
  assert.equal(state[doc.url].previous,revision(doc))
  assert.equal(check(state[doc.url],pair).status,'正文已改待比')
  assert.notEqual(plan(next).id,job.id)
  assert.notEqual(plan({...doc,date:'2026-12-17'}).id,job.id)
  assert.ok(plan({...doc,unavailable:true}).skip)
  assert.equal(shanghai('2026-12-17T16:00:00Z'),'2026-12-18')
})

test('原始与关联网址、同题、反向同组合只提示，不能抹掉新波次',()=>{
  const db = index([{...doc,brand:'新夜咖啡',ip_name:'微光',also_urls:'["https://example.org/a#d2"]'}])
  assert.ok(db.known(doc.url+'?utm_source=1'))
  assert.ok(!db.known(doc.url+'?edition=2'))
  assert.ok(db.known('https://example.org/a#d2'))
  assert.ok(!db.known('https://example.org/a#d3'))
  const other = {...doc,url:'https://example.org/new',names:['微光','新夜咖啡']}
  assert.equal(db.link(other).kind,'同题待比')
  assert.equal(db.link({...other,title:'第二弹'}).kind,'同组合待比')
  assert.ok(!db.known(other.url))
  assert.equal(db.link({...other,title:'另一活动',names:['微光','风雪']}).kind,'未匹配')
  const legacy=index([{url:doc.url,title:'新夜咖啡 × 合作社 微光「第一季」'}])
  assert.equal(legacy.link({...other,title:'微光与新夜咖啡第二次合作'}).kind,'旧标题含双方待比')
  assert.ok(!articleURL('https://nowre.com.test/fashion/123/title/'))
  assert.ok(!articleURL(doc.url+'?token=abc'))
})

test('预算跨次累计，缓存命中不读密钥，超时不得重试',async()=>{
  const ledger = {}
  let paid = 0
  const options = {key:()=>1,persist:()=>{},send:async(_,payload)=>{
    if (!payload) return 5e6
    paid++
    return {usage:{input:100,hit:0,output:20},rows:[pair]}
  }}
  assert.equal((await complete([job],false,{})).calls,0)
  assert.equal((await complete([job,job],true,ledger,options)).calls,1)
  assert.equal((await complete([job],true,ledger,{key:()=>assert.fail()})).cached,1)
  assert.equal(totals(ledger).estimate,360)
  const full = {a:{usage:{input:1,hit:0,output:1},reserved:cap}}
  assert.equal((await complete([job],true,full,{key:()=>assert.fail()})).calls,0)
  const pending = {}
  await complete([job],true,pending,{...options,send:async(_,p)=>{if (p) throw Error('超时'); return 5e6}})
  assert.equal(totals(pending).pending,1)
  assert.equal((await complete([job],true,pending,options)).calls,0)
  assert.equal(paid,1)
})

test('恢复的历史预留计入上限但不伪造未结算请求',async()=>{
  const ledger = {_meta:{historicalReserved:488440}}
  let calls = 0
  const result = await complete([job],true,ledger,{
    key:()=>1,
    persist:()=>{},
    send:async(_,payload)=>{
      calls++
      return payload ? {usage:{input:100,hit:0,output:20},rows:[pair]} : 1000000
    }
  })
  assert.equal(result.calls,1)
  assert.equal(calls,3)
  assert.equal(totals(ledger).historical,488440)
  assert.equal(totals(ledger).pending,0)
  assert.ok(totals(ledger).reserved>488440)
  assert.equal(loadLedger(true,ledger),ledger)
  for (const invalid of [null,{},[],{_meta:{historicalReserved:-1}},{...ledger,bad:{}},
    {...ledger,bad:{reserved:-3}}, {...ledger,bad:null}]) assert.throws(()=>loadLedger(true,invalid))
  const full={_meta:{historicalReserved:488440},prev:{reserved:cap-488440,usage:{input:3,hit:0,output:1}}}
  const blocked=await complete([job],true,full,{key:()=>assert.fail('不得重新读密钥')})
  assert.equal(blocked.calls,0)
  assert.equal(blocked.stopped,'累计预留不足')
})

test('本地报告转义外部文字',()=>{
  const row = {...doc,...check(doc,pair),title:'<script>alert("x")</script>'}
  const html = render({summary:{...stats([row]),totals:totals({})},history:[],rows:[row]})
  assert.ok(!html.includes('<script>'))
  assert.ok(html.includes('&lt;script&gt;'))
})

test('真实扫描路径中的重复、失败、恢复、日期变化和撤回',async()=>{
  const state = {}
  const list = '<div class="list"><ul><li><div class="tit"><a href="'+doc.url+'">'+doc.title+'</a></div></li></ul></div>'
  let body = doc.body
  const fetchPage = async url=>{
    if(url!==doc.url) return list+list
    if(!body) throw Error('无法读取')
    return '<title>城里来了新朋友？</title><div class="info_cam">2026-12-18</div><div class="cont_cam"><div class="content">'+body+'</div></div><p>推荐其他商品售价99元</p>'
  }
  const run = () =>scan({feeds:['social'],since:doc.date,today:doc.date,limit:4,state,base:index([]),fetchPage})
  const first = await run()
  assert.equal(first.duplicates,1)
  assert.equal(first.entries[0].change,'初见')
  assert.equal(state[doc.url].body,doc.body)
  body=''
  assert.equal((await run()).errors.length,1)
  assert.ok(plan(state[doc.url]).skip)
  body=doc.body
  assert.equal((await run()).entries[0].change,'未变')
  assert.equal(plan(state[doc.url]).id,job.id)
  body+='此活动已撤回。'
  assert.equal((await run()).entries[0].change,'改文')
  assert.equal(plan(state[doc.url]).skip,'变更或撤回信号')
})

test('RSS 的绝对时间必须同时匹配链接和文章编号，出处与图床限定',()=>{
  const url='https://nowre.com/fashion/123/abc/'
  const xml='<rss><channel><item><guid>https://nowre.com/?p=123</guid><link>'+url+'</link><pubDate>Thu, 17 Dec 2026 17:00:00 +0000</pubDate></item></channel></rss>'
  assert.equal(rssDates(xml).get(url),'2026-12-18')
  assert.equal(rssDates(xml.replace('p=123','p=999')).size,0)
  assert.ok(!imageURL('https://socialbeta.oss-cn-hangzhou.aliyuncs.com/../../bad.jpg'))
  assert.ok(!originalURL('https://mp.weixin.qq.com/s/abcdefghijklm?token=bad'))
  const press=release('<article><h1 id="press-release-title">例</h1><time datetime="2026-12-16 17:02:00"></time><div id="press-release-body"><p>商品名：コート</p><p>価格：¥2,300（税込）</p><p>TEL:000-2222-3333</p></div></article>')
  assert.equal(press.body,'商品名：コート\n価格：¥2,300（税込）')
  assert.equal(press.date,'2026-12-16')
})

test('明确价表取原币种，拒绝错币种、奖品、门槛、预约、加价与无主体',()=>{
  const facts=[]
  supplement(['商品名：コート','価格：¥2,300（税込）','商品名：特典','価格：¥1,000（税込）',
    '商品名：シャツ','価格：\\53,000（税込）','赠品售价$30。','定金售价$20。','满赠门槛售价$100。',
    '预约后到官网抽签发售。','西装系列定价 £65，现已发售。','手袋仅在海外发售，不在官网销售。'],facts)
  assert.deepEqual(facts.map(f=>f.amount),['¥2,300','£65'])
  assert.deepEqual(facts[0].refs,[1,2])
})

test('模型名单格式与多方、同句抽签和直购、主题店限制',()=>{
  const body='新夜咖啡携手微光和微光工坊正式推出联名杯。12月20日在平台抽签，12月24日在官网进行第二轮发售。另有8家主题氛围店。'
  const item=check({...doc,body},['合作',['新夜咖啡','微光','微光工坊'],[1]],['商品',['联名杯'],[1]],
    ['渠道',['平台抽签',[2]]],['渠道',['在官网进行第二轮发售',[2]]],['渠道',['主题氛围店'],[3]])
  assert.deepEqual(item.facts.filter(f=>!f.warning).map(f=>f.subject),['联名杯','在官网进行第二轮发售'])
  const fallback=check({...doc,title:'松林工房 × 星光',body:'松林工房 | 星光 联名限定系列将于1月19日在官网发售。'})
  assert.equal(fallback.method,'原文署名')
  assert.equal(stats([fallback]).triplet,1)
})

test('已计量的无效结果只记一次，继续下一篇',async()=>{
  let n=0
  const ledger={}
  const jobs=[job,plan({...doc,url:doc.url+'9'})]
  const fake={key:()=>1,persist:()=>{},send:async(_,p)=>{
    if(!p) return 1000000
    if(!n++) throw Error('响应结构无效或被截断，已用输入 50、输出 30、命中 0')
    return {usage:{input:60,output:50,hit:0},rows:[]}
  }}
  assert.equal((await complete(jobs,true,ledger,fake)).calls,2)
  assert.equal((await complete(jobs,true,ledger,fake)).calls,0)
  assert.equal(totals(ledger).failed,1)
  assert.equal(totals(ledger).input,110)
})
