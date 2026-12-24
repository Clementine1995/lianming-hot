import test from 'node:test'
import assert from 'node:assert/strict'
import { snapshotForPreview, snapshotHandler } from '../../src/serve-snapshot.js'
import { liveView } from '../delivery.mjs'

const readAt='2026-12-19T12:30:00Z'
const url='https://example.org/product'
const row={id:1,title:'陌生星球 × 北边便利店',url,brand:'北边便利店',ip_name:'陌生星球',region:'cn',
  pub_date:'2026-12-18',image_url:'https://img.example.org/product.jpg',tier:'featured',
  start_date:null,end_date:null,product:null,body:'PRIVATE',approval:'PRIVATE',fingerprint:'PRIVATE'}
const guide={text:'本周末在上海限定门店上市',date:row.pub_date,url,fields:['门店'],source:'正文',approval:'PRIVATE'}
const quote='12 月 20 日在上海限定门店上市'
const event={date:'2026-12-20',label:'上市',scope:'上海',kind:'start',url,quote,checkedAt:readAt,
  sources:[{name:'官方',url,quote,review:'PRIVATE'}]}
const detail={collab_id:1,state:'published',guide:[guide],events:[event],images:[row.image_url],
  checked_at:readAt,revision:1,import_batch:'PRIVATE',updated_at:readAt}
const snapshot={readAt,local:true,items:[row,{...row,id:2,url:url+'2'}],detailsAvailable:true,
  details:[detail,{...detail,state:'withheld',collab_id:2,guide:[{body:'PRIVATE'}]}],ledger:'PRIVATE'}

test('本地公开副本仅包含展示字段和已发布扩展，不携带审核、凭据、原文及隐藏数据',()=>{
  const out=snapshotForPreview(snapshot)
  assert.equal(out.details.length,1)
  assert.doesNotMatch(JSON.stringify(out),/PRIVATE|withheld/)
  const x=liveView(out,Date.parse(readAt)).get(1)
  assert.equal(x.events.length,1)
  assert.equal(x.guide.length,1)
  assert.equal(x.images.length,1)
  assert.ok(x.featured)
  for (const patch of [{url:'https://127.0.0.1/a'},{image_url:'https://example.org/123?sharecode=test'},
    {title:'cookie=mock'},{source:{text:'PRIVATE'}},{also_urls:'["https://example.org?token=test"]'}])
    assert.throws(()=>snapshotForPreview({...snapshot,items:[{...row,...patch},snapshot.items[1]]}))
  assert.throws(()=>snapshotForPreview({...snapshot,details:[detail,detail]}))
  assert.throws(()=>snapshotForPreview({...snapshot,detailsAvailable:false}))
})

test('本地同场公告保留版本绑定、独立出处和适用条件，嵌套私有字段不透出',()=>{
  const linked={linked:true,bind:{...row,revision:1},label:'票价',scope:'上海店',text:'单人票 25 元',
    fields:['价格'],gap:'余票以门店为准',date:row.pub_date,checkedAt:'2026-12-19',source:'活动主办方',
    quote:'单人票25元',url:'https://events.example.org/price',also:[{
      source:'门店公告',url:'https://market.example.org/item',date:row.pub_date,checkedAt:'2026-12-19',
      quote:'仅限上海店',review:'PRIVATE'}]}
  const out=snapshotForPreview({...snapshot,details:[{...detail,guide:[linked]}]})
  assert.doesNotMatch(JSON.stringify(out),/PRIVATE/)
  const x=liveView(out,Date.parse(readAt)).get(1)
  assert.equal(x.guide[0].label,'票价')
  assert.match(x.guide[0].text,/上海店/)
})

test('正式包本地快照预览不查询云端，不开放旧管理页、任意文件、非同源 Host 或非只读请求',async()=>{
  const asset={type:'text/javascript',body:Buffer.from("const source='云端读取 '")}
  const assets=new Map([['/v-local/app.js',asset],['/legacy/index.html',asset]])
  const source=structuredClone(snapshot)
  const handler=snapshotHandler({assets,cloudSnapshot:()=>assert.fail('本地预览不得查询云端')},source)
  source.items[0].title='PRIVATE'
  async function call(path,method='GET',host='127.0.0.1:8323') {
    const res={headers:{},status:200,setHeader(k,v){this.headers[k]=v},
      writeHead(n){this.status=n;return this},end(body){this.body=body?.toString()}}
    await handler({url:path,method,headers:{host}},res)
    return res
  }
  const data=await call('/__public.json')
  assert.equal(data.status,200)
  assert.equal(data.headers['Cache-Control'],'no-store')
  assert.match(data.headers['Content-Security-Policy'],/connect-src 'self'/)
  assert.doesNotMatch(data.body,/PRIVATE/)
  assert.equal(JSON.parse(data.body).items[0].title,row.title)
  assert.equal((await call('/__public.json','GET','localhost:8323')).status,403)
  assert.equal((await call('/__public.json','POST')).status,405)
  for (const path of ['/legacy/','/pilot/local/site.json','/../.env','/__public.json?path=other'])
    assert.equal((await call(path)).status,404)
  assert.match((await call('/v-local/app.js')).body,/本地快照/)
  assert.match(asset.body.toString(),/云端读取/)
})

test('B5 旧两表仍可只读预览，缺关系的 v2 和误放在主表的待核项不能向浏览器提供',()=>{
  assert.equal(snapshotForPreview(snapshot).details.length,1)
  assert.throws(()=>snapshotForPreview({...snapshot,schemaVersion:2,access:'management'}),/v2/)
  assert.throws(()=>snapshotForPreview({...snapshot,items:[{...row,state:'pending'},snapshot.items[1]]}),/未发布/)
})
