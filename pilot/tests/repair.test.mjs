import test from 'node:test'
import assert from 'node:assert/strict'
import { repairPlan, repairPreflight, checkRepair } from '../repair.mjs'
import { projectFingerprint } from '../admission.mjs'

const date='2026-12-19',readAt=date+'T02:00:00Z'
const row={id:701,url:'https://news.example.org/winter',title:'灯塔咖啡 × 星屿城',
  brand:'灯塔咖啡',ip_name:'星屿城',pub_date:date,region:'cn',product:null,
  start_date:null,end_date:null,date_source:null,phase:null,category:'food',brand_track:'food',
  collab_type:'collab',source:'报道',created_at:readAt,last_verified_at:null,fingerprint:'旧值',
  also_urls:null,also_sources:null,cities:null,channels:null,region_scope:null,
  image_url:null,completeness:5,tier:'archive'}
const snap={readAt,items:[row],detailsAvailable:true,details:[]}
const article={fields:['商品'],url:row.url,date,source:'正文',text:'今日冬季联名杯正式上市'}
const link={linked:true,label:'单品价',fields:['价格'],text:'冬季联名杯每个 29 元',scope:'首店',
  source:'品牌公告',url:'https://shop.example.org/sale',quote:'联名杯售价29元',
  date,checkedAt:date,gap:'库存以门店为准',bind:{...row,revision:1}}
const edit={id:row.id,url:row.url,patch:{tier:'featured',image_url:'https://cdn.example.org/cup.jpg'},
  reason:'官方已确认，已复核同场图',detail:{guide:[article,link],events:[]}}
const build=(e=edit,s=snap)=>repairPlan(s,[e],readAt)

test('受保护回填只改指定字段，拒绝错误记录、隐藏扩展、私有图片及重算碰撞',()=>{
  const plan=build(), [{base,apply,rollback}]=plan
  assert.equal(base.fingerprint,projectFingerprint(row))
  assert.match(repairPreflight(plan),/unchanged.*|no_detail/)
  assert.match(apply,/to_jsonb\(c\)/)
  assert.match(rollback,/withheld/)
  assert.ok(checkRepair(plan,snap,'before'))
  assert.ok(checkRepair(plan,{...snap,items:[base]},'base'))
  for(const patch of [{id:9},{url:'https://news.example.org/other'},{patch:{brand:'更名'}},
      {patch:{image_url:'https://127.0.0.1/a.jpg'}},{patch:{start_date:'2026-12-30',end_date:date}}])
    assert.throws(()=>build({...edit,...patch}))
  const hidden={collab_id:row.id,state:'withheld'}
  for(const patch of [{detailsAvailable:false},{details:[hidden]}, {details:[hidden,hidden]},
      {items:[row,{...row,id:702,url:'https://news.example.org/other',fingerprint:'旧值2'}]}])
    assert.throws(()=>build(edit,{...snap,...patch}))
  assert.throws(()=>checkRepair(plan,{...snap,items:[{...base,product:'人工变更'}]},'base'))
})

test('受保护回填核对正式补证，原文条数相等不能替代绑定版本或有效核验时间',()=>{
  const plan=build(),[{base,detail}]=plan
  const actual={...detail.next,import_batch:detail.tag,revision:1,updated_at:readAt}
  const check=patch=>checkRepair(plan,{...snap,items:[base],details:[{...actual,...patch}]},'apply')
  assert.ok(check({}))
  assert.throws(()=>check({updated_at:'2026-12-17T01:00:00Z'}),/绑定/)
  assert.throws(()=>build({...edit,detail:{events:[],guide:[article,{...link,bind:{...link.bind,revision:2}}]}}),/绑定/)
  const withdrawn={collab_id:row.id,state:'withheld',revision:2,guide:[],events:[],images:[],
    image_source:null,import_batch:null,checked_at:null,updated_at:readAt}
  assert.ok(checkRepair(plan,{...snap,details:[withdrawn]},'rollback'))
  assert.throws(()=>checkRepair(plan,{...snap,details:[{...withdrawn,revision:3}]},'rollback'))
})
