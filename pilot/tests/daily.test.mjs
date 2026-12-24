import test from 'node:test'
import assert from 'node:assert/strict'
import {execute} from '../daily.mjs'
import {discover} from '../discover.mjs'
import {snapshotForPreview} from '../../src/serve-snapshot.js'
import {liveView} from '../delivery.mjs'

const date='2026-12-19',batch=date+'-local',checkedAt=date+'T01:00:00.000Z'
const url='https://socialbeta.com/campaign/91350',brand='灯塔咖啡',ip_name='星屿城'
const title=brand+' × '+ip_name+' 冬季联名'
const doc={url,title,date,checkedAt,public:true,body:'灯塔咖啡携手星屿城正式推出联名陶瓷杯。联名陶瓷杯售价29元。12月23日在上海门店发售。'}
const official={name:'灯塔咖啡官方',region:'cn',action:'已核官宣',checkedAt,date,url:'https://brand.example.org/winter',
  product:'陶瓷杯',quote:'灯塔咖啡 × 星屿城联名陶瓷杯2026年12月23日在上海门店发售。',quotes:['联名陶瓷杯售价29元。','12月23日在上海门店发售。']}
const image='https://cdn.example.org/img/123456.jpg'
const html='<article><p>杯子</p><img src="'+image+'"></article>'
const facts=[['合作',[brand,ip_name],[1]],['商品','联名陶瓷杯',[1]],['单品价','联名陶瓷杯',[2],'29元'],['渠道','上海门店',[3]]]
const folder='daily/'+batch+'/'
const row=(version)=>({version,brand,ip_name,region:'cn',url,official})
function mock() {
  const data={},requests=[],access=[]
  let now=Date.parse(checkedAt)+3000
  const storage={save:(k,x)=>{data[k]=JSON.parse(JSON.stringify(x))},read:(k,d)=>structuredClone(data[k]??d)}
  const load=key=>key==='raw'?{batch,items:[doc]}:data[key]
  const images={fetchHtml:async u=>{access.push(u);return html},imageDigest:async u=>{access.push(u);return 'a'.repeat(64)},delayMs:0}
  const model={key:()=>'test',send:async (_,p)=>{
    if(!p) return 2000000
    requests.push(p)
    return {usage:{input:60,hit:0,output:40},rows:facts}
  }}
  const options={storage,load,clock:()=>now,images,model}
  const run=(mode,...extra)=>execute(['--'+mode,'--batch',batch,...extra],options)
  const get=k=>data[folder+k+'.json']
  const put=(k,x)=>storage.save(folder+k+'.json',x)
  const scan=async(...more)=>{
    await run('scan','--from','raw',...more)
    put('checks',{batch,items:[row(get('queue')[0].version)]})
    put('materials',{batch,items:[{url,officialCover:{source:official.url,verified:true,article:url,
      sameEvent:true,checkedAt,images:[image]}}]})
  }
  return {options,data,storage,access,requests,get,put,run,scan,advance:()=>{now+=86400000}}
}

test('从空站到本地展示、补节点与精确回退，重放不再取图，旧审批失效',async()=>{
  const {data,get,run,scan,put,access,advance}=mock()
  await scan()
  await assert.rejects(scan(),/批次已存在/)
  const plan=await run('plan')
  assert.equal(plan.calls,0)
  assert.equal(plan.selected,1)
  assert.equal(plan.planned,1)
  assert.equal(plan.provenCovers,1)
  assert.equal(get('change-plan').schemaVersion,2)
  assert.equal(get('change-plan').status,'blocked')
  assert.equal(get('change-plan').executable,false)
  assert.equal(get('admission').items[0].base.tier,'featured')
  const reads=access.length
  assert.ok(reads>=2)
  const [{id,requestId}]=get('evidence').pending
  put('excerpts',{[id]:{requestId,facts}})
  assert.equal((await run('plan')).reviewed,1)
  assert.equal(access.length,reads)
  assert.equal(data['site.json'],undefined)
  assert.equal((await run('apply-local')).actual.inserted,1)
  const site=structuredClone(data['site.json'])
  await run('apply-local')
  assert.deepEqual(data['site.json'],site)
  await run('reconcile')
  const item=get('evidence').items[0]
  const approval={batch,inputHash:plan.inputHash,items:[{...row(item.version),id:1,action:'批准补缺',checkedAt,
    guide:[1,2,3],events:[{date:'2026-12-23',kind:'start',label:'发售',scope:'上海门店',quote:official.quote}]}]}
  put('delivery',approval)
  const a6=await run('details')
  assert.equal(a6.details,1,JSON.stringify(get('a6-skipped')))
  assert.equal((await run('apply-local')).actual.details,1)
  assert.equal((await run('verify-details')).displayMatches,true)
  await run('apply-local')
  const view=liveView(snapshotForPreview(data['site.json']),Date.parse(checkedAt)).get(1)
  assert.deepEqual([view.featured,view.guide.length,view.events.length,view.images.length],[true,3,1,1])
  assert.equal(data['site.json'].details[0].revision,1)
  assert.equal(data['ledger.json'],undefined)
  get('delivery').items[0].version='wrong'
  await assert.rejects(run('verify-details'),/无可核实/)
  advance()
  await assert.rejects(run('apply-local'),/当天/)
  assert.equal((await run('restore-local')).restored,true)
  assert.deepEqual(data['site.json'].items,[])
  await assert.rejects(run('restore-local'))
})

test('失效或损坏账本不阻断主表，版本变更和其他程序已保存的数据不可被覆盖',async()=>{
  const {run,scan,data,get}=mock()
  data['ledger.json']={bad:{}}
  await scan()
  assert.match((await run('plan')).notice,/账本/)
  await assert.rejects(run('live'),/账本/)
  const q=get('checks').items[0]
  q.official.name+='改'
  await assert.rejects(run('apply-local'),/已变|变动/)
  q.official.name=official.name
  const e=get('admission').items[0],saved=e.sql
  e.sql='错误语句'
  await assert.rejects(run('apply-local'),/admission/)
  e.sql=saved
  data['site.json']={local:true,items:[{id:999}]}
  await assert.rejects(run('apply-local'),/站点已更新/)
  assert.equal(data['site.json'].items[0].id,999)
  await assert.rejects(run('restore-local'))
})

test('每日 CLI 仅接受冻结计划，已处理的缺口只读缓存，未知用量停付',async()=>{
  const {data,run,scan,requests,options}=mock()
  data['ledger.json']={_meta:{historicalReserved:488440}}
  await scan()
  await assert.rejects(run('live'),/先用/)
  await run('plan')
  await assert.rejects(run('live'),/开关/)
  data['deepseek.json']={collect:true}
  assert.equal((await run('live')).calls,1)
  assert.equal((await run('live')).calls,0)
  assert.equal(requests.length,1)
  assert.equal(requests[0].includes('陶瓷杯'),true)
  assert.equal(requests[0].includes('officialCover'),false)
  const failed=mock()
  failed.data['ledger.json']={_meta:{historicalReserved:488440}}
  failed.data['deepseek.json']={collect:true}
  failed.options.model.send=async (_,p)=>{if(p)throw Error('断线');return 2000000}
  await failed.scan()
  await failed.run('plan')
  assert.equal((await failed.run('live')).calls,1)
  assert.match((await failed.run('live')).stopped,/未结算/)
  assert.equal((await failed.run('apply-local')).actual.inserted,1)
  assert.equal(options.storage.read('site.json'),undefined)
})

test('管理模式只产出清单，拒空库、错回执、伪造本地产物和改动原稿',async()=>{
  const base=mock()
  await base.scan()
  await base.run('plan')
  await base.run('apply-local')
  const {run,scan,get,put,data}=mock()
  data.snapshot={...base.data['site.json']}
  await assert.rejects(scan('--managed','snapshot'),/本地标记/)
  delete data.snapshot.local
  const item=data.snapshot.items[0]
  data.snapshot.items=[]
  await assert.rejects(scan('--managed','snapshot'),/不完整/)
  data.snapshot.items=[item]
  await scan('--managed','snapshot')
  assert.equal((await run('plan')).planned,0)
  await assert.rejects(run('apply-local'),/禁止/)
  put('receipts',[{id:1,url}])
  put('after',data.snapshot)
  await assert.rejects(run('reconcile'),/回执/)
  put('receipts',[])
  assert.equal((await run('reconcile')).complete,true)
  get('raw').items[0].title+='伪'
  await assert.rejects(run('plan'),/已变/)
  assert.equal(data['site.json'],undefined)
})

test('同批拟新增跨源碰撞不得送审，未核图仅作归档',async()=>{
  const {run,scan,get,put,options}=mock()
  options.load=()=>({batch,items:[doc,{...doc,url:'https://www.bjnews.com.cn/detail/12345.html'}]})
  await scan()
  const other=get('queue')[1]
  get('checks').items.push({...row(other.version),url:other.url})
  put('materials',{batch,items:[]})
  const report=await run('plan')
  assert.deepEqual([report.planned,report.selected,report.targets],[1,1,2])
  // 召回优先：未核图不再降级 archive（同指纹跨源仍去重，只入一条）。
  assert.equal(get('admission').items[0].base.tier,'featured')
  assert.match(get('review').coverage.results[1].reason,/重复/)
})

test('本地调度从公开列表取新 IP，媒体未核实不写入，补跑传入已读链接',async()=>{
  const {run,options,data,get}=mock()
  let recent
  options.collect=opts=>{
    recent=opts.recent
    return discover({...opts,delayMs:0,read:async u=>u===url?
      '<div class="cont_cam"><div class="content"><p>'+doc.body+'</p></div></div>':
      '<li><div class="tit"><a href="'+url+'">'+title+'</a></div><span class="date">'+date+'</span></li>'})
  }
  const result=await run('local-run','--sources','socialbeta-index','--limit','1')
  assert.equal(result.calls,0)
  assert.equal(result.received,1)
  assert.equal(get('raw').items[0].url,url)
  assert.deepEqual(recent,[])
  assert.equal(result.planned,0)
  assert.equal(data['site.json'].items.length,0)
  await execute(['--scan','--batch',batch+'2','--sources','socialbeta-index'],options)
  assert.deepEqual(recent,[url])
})
test('只读试跑与正式任务分别轮转，旧的不明来源进度不挤掉今晚的新稿',async()=>{
  const base=mock()
  await base.scan()
  await base.run('plan')
  await base.run('apply-local')
  const {options,data}=mock()
  data.snapshot={...base.data['site.json']}
  delete data.snapshot.local
  data['rotation-managed.json']={day:date,urls:[url]}
  const calls=[]
  options.collect=async opts=>{
    calls.push(opts.recent)
    return {raw:{batch:opts.batch,items:[doc]},coverage:{complete:1}}
  }
  for (const suffix of ['trial183500','daily210000','daily211000','trial212000'])
    await execute(['--scan','--managed','snapshot','--batch',date+'-'+suffix],options)
  assert.deepEqual(calls,[[],[],[url],[url]])
})

test('可先查看候选再冻结，离线导入不访问站点和图片，禁止伪造封面',async()=>{
  const a=mock()
  await a.scan()
  assert.equal((await a.run('inspect')).withCandidates,1)
  assert.equal(a.get('manifest'),undefined)
  await a.run('plan')
  await assert.rejects(a.run('inspect'),/冻结/)
  const b=mock()
  await b.scan()
  const plan=await b.run('plan','--no-images')
  assert.equal(plan.provenCovers,0)
  // 召回优先：--no-images 缺封面仍入库且 featured。
  assert.equal(b.get('admission').items[0].base.tier,'featured')
  assert.equal((await b.run('apply-local')).actual.inserted,1)
  assert.deepEqual(b.access,[])
})
test('从完整快照迁移到独立本地站保留 ID，之后断开原存储，禁止覆盖与缺列',async()=>{
  const a=mock(),b=mock()
  await a.scan()
  await a.run('plan')
  await a.run('apply-local')
  const seed=()=>execute(['--init-local','--from','snapshot'],b.options)
  const snapshot=structuredClone(a.data['site.json'])
  delete snapshot.local
  b.data.snapshot={...snapshot,detailsAvailable:false}
  await assert.rejects(seed(),/完整主表/)
  b.data.snapshot=snapshot
  assert.equal((await seed()).localRows,1)
  delete b.data.snapshot
  assert.deepEqual(b.data['site.json'],a.data['site.json'])
  await assert.rejects(seed(),/不能覆盖/)
  await b.scan()
  assert.equal(b.get('queue')[0].stage,'gap')
  assert.equal((await b.run('plan')).planned,0)
})

test('B3 · 独立开关、免费回退和识别后冻结，商品审核不再重发',async()=>{
  const m=mock(),{options,data,run,get,put,requests}=m
  const sourceId='socialbeta-index'
  const list='<li><div class="tit"><a href="'+url+'">'+title+'</a></div><span class="date">'+date+'</span></li>'
  const article='<div class="cont_cam"><div class="content">'+doc.body+'</div></div>'
  options.collect=opts=>discover({...opts,delayMs:0,read:async u=>u===url?article:list})
  data['ledger.json']={_meta:{historicalReserved:488440}}
  data['deepseek.json']={collect:true}
  await run('scan','--sources',sourceId)
  await assert.rejects(run('recognize'),/单独启用/)
  assert.equal(requests.length,0)
  data['deepseek.json'].recognition={titles:[sourceId],bodies:[sourceId]}
  options.model.send=async (_,p)=>{
    if (!p) return 1000000
    requests.push(p)
    const {stage,recheck,documents:[{docId}]}=JSON.parse(JSON.parse(p).messages[1].content)
    const refs=stage==='title'?[0]:[1]
    const r={docId,type:'collab',participants:[{name:brand,role:'brand',refs},{name:ip_name,role:'ip',refs}],
      announcement:'reported',market:'unknown',...(stage==='title'?{needsBody:false}:
        {issuer:recheck?{name:brand,refs:[1]}:null,products:[{name:'联名陶瓷杯',priceText:'29元',refs:[2]}]})}
    return {usage:{input:100,hit:0,output:60},rows:[{schemaVersion:1,stage,results:[r]}]}
  }
  assert.equal((await run('recognize')).calls,2)
  assert.equal(get('recognition').summary.recheck.fresh,0)
  put('checks',{batch,items:[row(get('recognition-queue')[0].version)]})
  const planned=await run('plan','--no-images')
  assert.deepEqual([planned.planned,planned.selected,planned.reviewed],[1,1,1])
  assert.equal(get('evidence').candidates[0].sentences[1][1],'联名陶瓷杯售价29元。')
  assert.equal(get('evidence').pending.length,0)
  assert.ok(get('review').items[0].guide.some(x=>x.text.includes('29元')))
  assert.equal((await run('live')).calls,0)
  assert.equal(requests.length,2)
  assert.equal((await run('plan')).inputHash,planned.inputHash)
  get('checks').items[0].official.name+='改'
  await assert.rejects(run('plan'),/变|不符/)
  get('checks').items[0].official.name=official.name
  get('recognition-queue')[0].brand='伪造'
  await assert.rejects(run('plan'),/队列/)
  delete data['deepseek.json']
  const another=batch+'-free'
  await execute(['--scan','--batch',another,'--sources',sourceId],options)
  const free=await execute(['--plan','--batch',another,'--no-images'],options)
  assert.equal(free.calls,0)
  assert.equal(requests.length,2)
  assert.ok(!JSON.stringify(data['daily/'+another+'/pool.json']).includes('recognition'))
})
