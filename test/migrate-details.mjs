import assert from 'node:assert/strict'
import { batchSQL, planMigration } from '../src/migrate-details.js'
import { fingerprint } from '../src/collect.js'

const url = 'https://example.org/article#d1'
const item = { url, title: '喜茶 × 原神', brand: '喜茶', ip_name: '原神', date: '2026-12-10', region: 'cn' }
const base = { ...item, id: 1, pub_date: item.date, also_urls: 'https://example.org/article#d2' }
const gallery = { [url]: { title:item.title, at:item.date, images:['https://img.test/1'] } }
const verify = { url, verification:{ checkedAt:'2026-12-14T11:20:00Z', events:[
  { kind:'end', date:'2026-12-16', label:'截止', scope:'赠品', quote:'赠品活动至12月16日' },
  { kind:'start', date:'2026-12-02', label:'活动开始', scope:'赠品', quote:'' }
] } }
const plan = (local, reviews=[verify], details=[], source=base) => planMigration({items:[source],details},local,reviews,gallery)
const local = { ...item, images:['https://img.test/1','javascript:x'], guide:[
  { url, text:'有赠品', source:'正文', fields:['赠品'], date:item.date },
  { url, text:'缺字段' }
] }
const [ready] = plan([local])
assert.equal(ready.next.guide.length,1)
assert.deepEqual(ready.next.images,['https://img.test/1'])
assert.equal(ready.next.events.length,1)
assert.equal(ready.next.events[0].url,url)
const proof = {name:'品牌原公告',url:'https://example.org/official',quote:'赠品活动至12月16日'}
const reviewed = {...verify.verification.events[0],sources:[proof]}
const [external] = plan([local],[{url,verification:{...verify.verification,events:[reviewed]}}])
assert.equal(external.url,url)
assert.equal(external.next.events[0].url,proof.url)
assert.deepEqual(external.next.events[0].sources,[proof])
assert.deepEqual(batchSQL([ready]),batchSQL([ready]))
assert.equal(plan([local],[])[0].next,null)
assert.equal(plan([local],[{...verify,changedAt:'2026-12-15'}])[0].next,null)
assert.equal(plan([local],[verify],[{collab_id:1,state:'withheld'}])[0].next,null)
assert.equal(plan([{...local,region:'overseas'}])[0].action,'冲突待核')
assert.equal(plan([{...local,start_date:item.date}],[verify],[],{...base,end_date:item.date})[0].next,null)
const old = {...ready.next,revision:1,import_batch:'prior'}
assert.equal(plan([local],[verify],[old])[0].next,null)
assert.deepEqual(plan([local],[verify],[{...old,guide:[]}])[0].next,ready.next)
const extras = plan([
  {url:base.also_urls,title:'不同标题'},
  {url:url+'a',title:'另一个',also_urls:JSON.stringify([url])},
  {...item,url:url+'b'}, {url:url+'c',title:'另一场'},
  {url:url+'d',title:'待核',also_urls:'[损坏'}
], [verify], [], {...base,fingerprint:fingerprint(item)})
assert.ok(extras.slice(1).every(x=>x.next===null))
assert.equal(extras[1].related[0].why[0],'关联链接')
assert.equal(extras[2].related[0].why[0],'关联链接')
assert.deepEqual(extras[3].related[0].why,['指纹','同双方近14日'])
assert.equal(extras[4].action,'候选新增')
assert.equal(extras[5].action,'关联待核')
assert.throws(()=>plan([item,item]))
console.log('A6 链接、双方、指纹、冲突、证据与增量复跑测试通过')
