// 原文一致性校验（标题差异、原文版本、规范链接）的回归。
// 三日审核里 20 篇应收稿因「版本、日期或来源状态待核」暂停，12-24 实测批次有 74 个同网址
// 条目的列表标题与详情页标题不同（游民星空改写 37、账号帖 34、搜索 3）。
// test/fixtures-title.html 是 2026-12-30 实测抓取的页面片段，不发送任何模型请求。
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {articleBody} from '../discover.mjs'
import {execute} from '../daily.mjs'
import {discover} from '../discover.mjs'
import {titleDiff} from '../store.mjs'
import {shanghai} from '../store.mjs'

const fixture=Object.fromEntries(readFileSync(new URL('../../test/fixtures-title.html',import.meta.url),'utf8')
  .replace(/\r\n/g,'\n').split('\n<!-- page ').filter(s=>s.startsWith('http')).map(s=>{
    const [head,...rest]=s.split('\n');return [head.replace(/ -->$/,''),rest.join('\n')]
  }))
const netease='https://www.163.com/dy/article/LER7BBD60511BO5A.html'
const weekly='https://m.163.com/dy/article/LF8QQL6F0519EGA0.html'
const bjnews='https://www.bjnews.com.cn/detail/1797647203129823.html'

test('标题差异按类别归一：标点、全半角、空格、连接符、截断与站点后缀',()=>{
  // 意见 259：列表用英文感叹号，详情页用中文感叹号
  assert.equal(titleDiff('GT系列最美新年礼来了!华为WATCH GT 7与HELAS联名表带开启预售',
    'GT系列最美新年礼来了！华为WATCH GT 7与HELAS联名表带开启预售'),'same')
  // 意见 35：FRGMT x nonnative 与 × 写法
  assert.equal(titleDiff('FRGMT x nonnative 全新 ARTIST PROOF 联名系列即将发售',
    'FRGMT × nonnative 全新 ARTIST PROOF 联名系列即将发售'),'same')
  // 书名号与空白排版差异
  assert.equal(titleDiff('最高579块!  影之刃零\n联名手柄更新','最高579块！《影之刃零》联名手柄更新'),'same')
  // 游民星空实测：详情页多一段栏目前缀，列表短标题是完整标题的结尾
  assert.equal(titleDiff('致态TiPro9000固态硬盘X吹雪联名版正式开售!',
    '银翼霜甲 致在驰骋：致态TiPro9000固态硬盘X吹雪联名版正式开售!'),'variant')
  // 意见 262：搜索列表截断，详情页给出完整标题
  assert.equal(titleDiff('三星推出《暗喻幻想》联名礼盒，捆绑990固态硬盘、P9 MicroSD Express存',
    '三星推出《暗喻幻想》联名礼盒，捆绑990固态硬盘、P9 MicroSD Express存储卡'),'variant')
  // 站点名称后缀
  assert.equal(titleDiff('光明乳业携手上海博物馆全国首发八大山人联名产品',
    '光明乳业携手上海博物馆全国首发八大山人联名产品 — 新京报'),'variant')
  // 编辑改写的短标题：同一篇稿件，仍有共同内容词
  assert.equal(titleDiff('《影之刃零》联名手柄图赏！自带战损+红黑配色',
    '战损十字键＋红黑握柄！飞智八爪鱼6 Pro《影之刃零》联名款图赏'),'rewritten')
  // 换稿或错页：没有任何内容重叠
  assert.equal(titleDiff('本周天气晴，适合出行','光明乳业携手上海博物馆全国首发联名产品'),'unrelated')
  assert.equal(titleDiff('','某篇文章标题'),'unrelated')
})

test('实测页面：完整正文与详情页标题可解析',()=>{
  const d=articleBody(fixture[netease],{url:netease,sourceId:'so-news'})
  assert.equal(d.title,'GT系列最美新年礼来了！华为WATCH GT 7与HELAS联名表带开启预售')
  assert.equal(d.date,'2026-12-23')
  assert.match(d.body,/华为WATCH GT 7 × HELAS 联名系列表带/)
})

test('网易移动页与桌面页是同一篇：规范链接不再误判，原始网址仍可追溯',()=>{
  const d=articleBody(fixture[weekly],{url:weekly,sourceId:'digest'})
  assert.equal(d.canonical,'https://www.163.com/dy/article/LF8QQL6F0519EGA0.html')
  assert.match(d.title,/一周茶咖大事件/)
  assert.ok(d.body.length>200,'正文应取自移动页容器')
})

test('规范链接指向另一篇文章编号时仍然拦截',()=>{
  const other=fixture[weekly].replace('article/LF8QQL6F0519EGA0.html','article/LEORS2PH0511B8LM.html')
  assert.throws(()=>articleBody(other,{url:weekly,sourceId:'digest'}),/主链接不符/)
  const foreign=fixture[netease].replace('https://www.163.com/dy/article/LER7BBD60511BO5A.html',
    'https://example.org/other.html')
  assert.throws(()=>articleBody(foreign,{url:netease,sourceId:'so-news'}),/主链接不符/)
})

test('页面栏目文字不会被当成文章标题',()=>{
  const d=articleBody(fixture[bjnews],{url:bjnews,sourceId:'so-news'})
  assert.equal(d.title,'光明乳业携手上海博物馆全国首发八大山人联名产品')
  assert.ok(!/直播|热点|热议/.test(d.title),'栏目名被当成标题')
  assert.match(d.body,/上海博物馆/)
})

// —— 端到端：列表标题与详情页标题的差异不再让已取得正文的稿件停在待核 ——
const date='2026-12-20',site='https://socialbeta.com/campaign/',sourceId='socialbeta-index'
const body='新雨茶馆今日官宣携手《风灯邮局》推出冬季联名系列。该系列陶瓷杯将于2026年12月24日在上海门店开售。'
function run({list,detail}) {
  const url=site+'29001'
  const pages=new Map([[site.slice(0,-1),'<li><div class="tit"><a href="'+url+'">'+list+
    '</a></div><div class="date">'+date+'</div></li>'],
  [url,'<title>'+detail+'｜SocialBeta</title><div class="info_cam">'+date+'</div>'+
    '<div class="cont_cam"><div class="content">'+body+'</div></div>']])
  const disk={'ledger.json':{_meta:{historicalReserved:488440}},
    'deepseek.json':{collect:true,recognition:{titles:[sourceId],bodies:[sourceId]}}}
  const storage={read:(k,v)=>structuredClone(disk[k]??v),save:(k,v)=>{disk[k]=JSON.parse(JSON.stringify(v))}}
  const read=async u=>{if(!pages.has(u))throw Error('缺离线页面 '+u);return pages.get(u)}
  const model={send:async(_,payload)=>{
    if (!payload) return 2000000
    const {stage,documents}=JSON.parse(JSON.parse(payload).messages[1].content)
    const scene=d=>({docId:d.docId,fragmentId:'s1',type:'collab',announcement:'claimed',market:'cn',
      participants:[{name:'新雨茶馆',role:'brand',refs:[1]},{name:'风灯邮局',role:'ip',refs:[1]}],
      contextParties:[],issuer:{name:'新雨茶馆',refs:[1]},theme:null,wave:null,marketEvidence:[],products:[],
      events:[],conflicts:[],missing:[]})
    const title=d=>({docId:d.docId,type:'uncertain',participants:[],announcement:'unknown',market:'unknown',needsBody:true})
    return {usage:{input:100,hit:0,output:50},
      rows:[{schemaVersion:1,stage,results:documents.map(stage==='title'?title:scene)}]}
  }}
  let batch
  const options={clock:()=>Date.parse(date+'T12:00:00Z'),storage,model,readArticle:read,delayMs:0,
    collect:o=>discover({...o,read,delayMs:0})}
  batch=shanghai(Date.parse(date+'T12:00:00Z'))+'-drift'
  return execute(['--scan','--batch',batch,'--sources',sourceId],options).then(()=>
    execute(['--recognize','--batch',batch,'--max-calls','10'],options).then(()=>disk['daily/'+batch+'/recognition.json']))
}
const full='新雨茶馆 × 《风灯邮局》 冬季联名'

test('列表与详情仅标点不同时正文照常识别',async()=>{
  const r=await run({list:'新雨茶馆 × 《风灯邮局》 冬季联名!',detail:full})
  const i=r.items.find(x=>x.url.endsWith('29001'))
  assert.equal(i?.body?.status,'recognized','标点差异挡住了正文识别：'+(i?.body?.reason??'无条目'))
  assert.equal(i.titleDrift,'same','应记录可解释的标题差异')
})

test('列表标题被截断时结合网址与日期继续处理',async()=>{
  const r=await run({list:'新雨茶馆 × 《风灯',detail:full})
  const i=r.items.find(x=>x.url.endsWith('29001'))
  assert.equal(i?.body?.status,'recognized','截断标题挡住了正文识别：'+(i?.body?.reason??'无条目'))
  assert.equal(i.titleDrift,'variant')
})

test('详情页换成另一篇文章仍然待核',async()=>{
  const r=await run({list:full,detail:'本周天气预报：全省晴，适宜出行'})
  const i=r.items.find(x=>x.url.endsWith('29001'))
  assert.equal(i?.body?.status,'excluded','错页或换稿应停在待核')
  assert.match(i.body.reason,/版本、日期或来源状态待核/)
})

test('列表与详情日期对不上时仍然待核',async()=>{
  const pages=new Map()
  const url=site+'29002'
  pages.set(site.slice(0,-1),'<li><div class="tit"><a href="'+url+'">'+full+
    '</a></div><div class="date">'+date+'</div></li>')
  pages.set(url,'<title>'+full+'｜SocialBeta</title><div class="info_cam">2026-12-14</div>'+
    '<div class="cont_cam"><div class="content">'+body+'</div></div>')
  const disk={'ledger.json':{_meta:{historicalReserved:488440}},
    'deepseek.json':{collect:true,recognition:{titles:[sourceId],bodies:[sourceId]}}}
  const storage={read:(k,v)=>structuredClone(disk[k]??v),save:(k,v)=>{disk[k]=JSON.parse(JSON.stringify(v))}}
  const read=async u=>{if(!pages.has(u))throw Error('缺离线页面 '+u);return pages.get(u)}
  const options={clock:()=>Date.parse(date+'T12:00:00Z'),storage,readArticle:read,delayMs:0,
    collect:o=>discover({...o,read,delayMs:0}),
    model:{send:async(_,payload)=>payload?{usage:{input:100,hit:0,output:50},rows:[{schemaVersion:1,stage:'title',
      results:[{docId:'d1',type:'uncertain',participants:[],announcement:'unknown',market:'unknown',needsBody:true}]}]}:2000000}}
  const batch=shanghai(Date.parse(date+'T12:00:00Z'))+'-datedrift'
  await execute(['--scan','--batch',batch,'--sources',sourceId],options)
  await execute(['--recognize','--batch',batch,'--max-calls','10'],options)
  const i=disk['daily/'+batch+'/recognition.json'].items.find(x=>x.url.endsWith('29002'))
  assert.equal(i?.body?.status,'excluded','日期冲突应停在待核')
  assert.match(i.body.reason,/版本、日期或来源状态待核/)
})
