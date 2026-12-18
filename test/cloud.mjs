import assert from 'node:assert/strict'
import {readTable,publicData} from '../guide/cloud.js'
import {importReport} from '../src/import-review.js'
import {statusFor} from '../guide/status.js'
import {info} from '../guide/info.js'

function serve(...pages){
  return async()=>{const [rows,count]=pages.shift();return Response.json(rows,{headers:{'content-range':'0-0/'+count}})}
}
const top=[[{id:3}],2]
assert.deepEqual(await readTable('collabs','id',serve(top,[[{id:1}],2],[[{id:3}],1])),[{id:1},{id:3}])
await assert.rejects(readTable('collabs','id',serve(top,[[{id:3}],1])))
await assert.rejects(readTable('collabs','id',serve(top,[[{id:1},{id:1}],2])))
const url='https://example.org/news#d1'
const row={id:3,title:'联名',url,pub_date:'2026-12-01'}
const snapshot={items:[row],details:[{collab_id:3,state:'withheld',images:['https://example.org/photo']}]}
const x=publicData(snapshot).items[0]
const fact={url,date:row.pub_date,source:'摘要',fields:['商品'],text:'推出联名贴纸'}
const guide=[fact,{...fact,url:url+'2'},{...fact,source:'正文'},{...fact,date:'2026-12-02'},
  {...fact,fields:['折扣']},{...fact,text:'  '},null]
assert.deepEqual(info({...row,guide}).facts,[fact])
assert.deepEqual(publicData({items:[row],details:[{collab_id:3,state:'published',guide}]}).items[0].guide,[fact])
assert.equal(info({...row,url:'https://example.org/news',guide:[{...fact,url:'https://example.org/news'}]}).facts.length,0)
assert.equal(x.cloudId,3)
assert.equal(x.images.length,0)
assert.equal(statusFor(x,'2026-12-15').events.length,0)
const queue={items:[{url,cloud:row}]}
const event={date:'2026-12-20',label:'预约',scope:'门店',kind:'start',quote:'12月20日预约'}
const v={checkedAt:'2026-12-01T02:00:00Z',events:[event]}
const item={url,id:3,verification:v}
const report={items:[item]}
const first=importReport(queue,snapshot,report)
assert.deepEqual(importReport(first,snapshot,report),first)
const proof={name:'品牌公告',url:'https://example.org/official',quote:event.quote}
const fromSources=sources=>importReport(queue,snapshot,{items:[{...item,verification:{...v,events:[{...event,sources}]}}]})
assert.deepEqual(fromSources([proof]).items[0].verification.events[0].sources,[proof])
for (const bad of [[],[proof,proof],[{...proof,quote:'不同引文'}],[{...proof,url:'javascript:1'}],[{...proof,unexpected:true}]])
  assert.throws(()=>fromSources(bad))
assert.equal(queue.items[0].verification,undefined)
for(const invalid of [{...item,id:4},{...item,url:url+'1'},{...item,verification:{...v,events:[{...event,quote:''}]}}])
  assert.throws(()=>importReport(queue,snapshot,{items:[invalid]}))
assert.throws(()=>importReport(queue,snapshot,{items:[item,item]}))
console.log('云端分页、撤回降级、复核报告匹配与幂等通过')
