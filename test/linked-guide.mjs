import assert from 'node:assert/strict'

// 在源码和实际打包后的模块上运行相同的撤回、错版、关联和降级用例。
export async function verifyLinkedGuide(dir, resolveModule = name => new URL(name,dir)) {
  const {publicData}=await import(resolveModule('cloud.js'))
  const {buyingGuide,info,validGuideFact,validPurchase}=await import(resolveModule('info.js'))

  const row={id:800,title:'灯塔咖啡 × 星屿城冬日活动',brand:'灯塔咖啡',ip_name:'星屿城',
    region:'cn',product:null,url:'https://news.example.org/post',pub_date:'2026-12-18',
    start_date:'2026-12-19',end_date:'2026-12-26'}
  const original={fields:['商品'],url:row.url,date:row.pub_date,source:'正文',text:'活动现场有联名陶瓷杯'}
  const source={source:'活动方公告',url:'https://shop.example.org/event',date:'2026-12-12',
    checkedAt:'2026-12-19',quote:'仅限上海首店'}
  const linked={linked:true,label:'票价',fields:['价格'],text:'门票 25 元，不含餐费',scope:'上海首店',
    source:'官方票务',url:'https://ticket.example.org/show?id=42',quote:'门票25元，不含餐费',
    date:'2026-12-12',checkedAt:'2026-12-19',gap:'余票以官方票务为准',bind:{...row,revision:3},also:[source]}
  const condition={...linked,...source,label:'限定',fields:['限定'],text:'仅限上海首店',also:[],
    eventDate:row.start_date,eventLabel:'活动开始'}
  const detail={collab_id:row.id,revision:3,state:'published',updated_at:'2026-12-19T02:00:00Z',
    guide:[original,linked,condition],events:[{date:row.start_date,label:'活动开始',kind:'start',scope:'门店',quote:'活动开始'}]}
  const view=(d={},x={},detailsAvailable=true)=>publicData({items:[{...row,...x}],
    details:[{...detail,...d}],detailsAvailable}).items[0]
  const x=view()
  assert.ok(validPurchase(x.purchase))
  assert.equal(x.purchase.sources.length,2)
  assert.deepEqual(x.guide,[original])
  assert.deepEqual(info(x).facts.map(f=>f.refs),[[1,2],[2]])
  assert.equal(validGuideFact(row,linked),false)
  assert.deepEqual(buyingGuide({...x,...info(x)}),[
    ['票价','上海首店 · 门票 25 元，不含餐费'],['限定','仅限上海首店'],['待核','余票以官方票务为准']])
  assert.equal(view({state:'withheld'}).purchase,undefined)
  assert.equal(view({}, {},false).purchase,undefined)
  for (const update of [{revision:4},{events:[]},{updated_at:'2026-12-16T02:00:00Z'}]) {
    assert.equal(view(update).purchase,undefined)
    assert.deepEqual(info(view(update)).facts,[original])
}
  for (const key of Object.keys(row)) assert.equal(view({},{[key]:key==='url'?'https://new.example.org/story':'changed'}).purchase,undefined)
  for (const patch of [{bind:null},{bind:{...linked.bind,revision:2}},{source:'正文'},{scope:''},
    {fields:['未核']},{quote:''},{url:row.url},{url:'https://admin:secret@shop.example.org/'},
    {url:'https://shop.example.org/?sharecode=bad'},{url:'javascript:alert(1)'},{url:'https://127.0.0.1/'},
    {checkedAt:'2026-12-11'},{date:'2026-02-30'},{quote:'token=secret'},{also:[null]},{also:{}},
    {eventDate:'2026-12-26',eventLabel:'另一个波次'},{gap:'不一致'}]) {
    const held=view({guide:[original,{...linked,...patch},condition]})
    assert.equal(held.purchase,undefined)
    assert.deepEqual(info(held).facts,[original])
}
  assert.deepEqual(info({...x,cloudId:999}).facts,[original])
  assert.deepEqual(info({...x,purchase:{...x.purchase}}).facts,[original])
  assert.deepEqual(info({...x,dateWithdrawn:true}).facts,[])
  const observed={...linked,url:'https://show.bilibili.com/platform/detail.html?id=42',observed:true,date:linked.checkedAt}
  assert.equal(view({guide:[observed]}).purchase.sources[0].observed,true)
  assert.equal(view({guide:[{...observed,date:'2026-12-15'}]}).purchase,undefined)
  assert.equal(view({guide:[{...observed,url:linked.url}]}).purchase,undefined)
  assert.equal(view({updated_at:'bad'}).purchase,undefined)
  console.log('云端同场补证、票价范围、逐项来源、主文隔离与撤回降级通过')
}
