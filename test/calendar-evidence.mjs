import assert from 'node:assert/strict'
import { applyCalendarEvidence } from '../guide/calendar-evidence.js'
import { publicData } from '../guide/cloud.js'
import { statusFor } from '../guide/status.js'

// 公开记录的最小复现集，测试不读取本机快照，也不访问云端。
const records = [
  {id:70, url:'https://www.gamersky.com/news/202611/2255344.shtml',
    title:'必胜客联动国产二游大作《鸣潮》！限量周边活动公布', brand:'必胜客', ip_name:'鸣潮',
    product:'', source:'游民星空·联动', category:'game', region:'overseas', collab_type:'collab', tier:'featured',
    pub_date:'2026-11-27', start_date:'2026-11-27', end_date:null, date_source:null},
  {id:552, url:'https://dy.163.com/article/LE55EE910518DO84.html',
    title:'KITH × Marvel「Doctor Doom」联名系列', brand:'KITH', ip_name:'漫威',
    product:null, source:'WebSearch·搜索兜底', category:'toy', region:'overseas', collab_type:'collab', tier:'archive',
    pub_date:'2026-12-15', start_date:'2026-12-14', end_date:null, date_source:'标题日期区间'},
  {id:256, url:'https://shouyou.gamersky.com/news/202612/2260234.shtml',
    title:'《太空杀》×《十日终焉》联动现已上线', brand:'太空杀', ip_name:'十日终焉',
    product:null, source:'游民星空·联动', category:'game', region:'cn', collab_type:'collab', tier:'featured',
    pub_date:'2026-12-04', start_date:'2026-12-04', end_date:null, date_source:'发文日推断（标题称已在售）'},
  {id:455, url:'https://dy.163.com/article/LDLU59QN05188NJM.html',
    title:'PALACE × Carhartt WIP 第三回合作 Holiday 26 联名系列', brand:'PALACE', ip_name:'Carhartt WIP',
    product:null, source:'搜索兜底', category:'fashion', region:'overseas', collab_type:'collab', tier:'archive',
    pub_date:'2026-12-09', start_date:'2026-12-11', end_date:null, date_source:'标题定档'},
  {id:475, url:'https://www.scla.com.cn/Cn/Index/pageView/catid/18/id/4912/ip/13.html',
    title:'一番赏 新世纪福音战士新剧场版:破 2026年12月5日发售', brand:null, ip_name:'新世纪福音战士',
    product:null, source:'新创华·海外授权', category:'anime', region:'overseas', collab_type:'licensing', tier:'archive',
    pub_date:'2026-11-12', start_date:'2026-12-05', end_date:null, date_source:'标题定档'},
  {id:469, url:'https://m.163.com/dy/article/LDI49KGO0519EGA0.html#d9',
    title:'CoCo都可 × 《战双帕弥什》', brand:'CoCo 都可', ip_name:'战双帕弥什',
    product:null, source:'餐宝典·一周茶咖·2026-12-07', category:'food', region:'cn', collab_type:'collab', tier:'archive',
    pub_date:'2026-12-07', start_date:'2026-12-05', end_date:'2026-12-18', date_source:'正文日期区间 12月5—18日'}
]
const jp = {
  date:'2026-12-12', label:'日本网店开售', kind:'start', scope:'Carhartt WIP Japan 官网 · 当地 11:00',
  quote:'12月12日(土)にCarhartt WIP Japan オンラインにてリリース。',
  sources:[{name:'Carhartt WIP 日本官网',url:'https://carhartt-wip.jp/blogs/journal/palace-carhartt-wip-holiday-26-collection'}]
}
const details = [
  {collab_id:455, state:'published', revision:1, updated_at:'2026-12-19T10:41:51.028507+08:00',
    checked_at:'2026-12-18T11:46:00+08:00', events:[jp]},
  {collab_id:475, state:'published', revision:1, updated_at:'2026-12-19T10:40:55.434355+08:00',
    checked_at:null,events:[]},
  {collab_id:469, state:'published', revision:2, updated_at:'2026-12-19T11:30:28.19084+08:00',
    checked_at:null,events:[]}
]
const read=(items=records,ext=details,detailsAvailable=true)=>publicData({items,details:ext,detailsAvailable}).items
const apply=items=>applyCalendarEvidence(items,{detailsAvailable:true})
const dates=x=>statusFor(x,'2026-12-19').events.map(e=>e.date)
const base=read(), after=apply(base)
const find=id=>after.find(x=>x.cloudId===id)
assert.deepEqual(dates(find(70)),['2026-12-01','2027-01-11'])
assert(statusFor(find(70),'2027-01-12').ended)
assert.deepEqual(dates(find(552)),['2026-12-14'])
assert.deepEqual(dates(find(455)),['2026-12-11','2026-12-12'])
assert.deepEqual(find(455).verification.events[1],jp)
assert.deepEqual(dates(find(256)),['2026-12-11','2026-12-31','2027-02-04'])
assert.deepEqual(dates(find(475)),['2026-12-05'])
assert.deepEqual(dates(find(469)),['2026-12-05','2026-12-18'])
assert.deepEqual(find(469).guide,[])
assert(find(469).verification.events.every(e=>e.scope.includes('饮品') && !/赠品|周边/.test(e.scope)))
assert.deepEqual(apply(after),after)
assert.deepEqual(base,read())

// 每个主表字段，以及云端身份、变更和冲突，均须拒绝误挂。
for(const row of base) {
  for(const k of [...Object.keys(records[0]),'cloudId','date','changedAt','dateConflict','historyDateConflict',
    'dateWithdrawn','relatedEvent','pending','omit','guideProblem','error']) {
    const changed={...row,[k]:'changed'}
    assert.equal(apply([changed])[0],changed,row.id+' '+k)
  }
  assert(!('calendarEvents' in find(row.id)))
  assert.equal(dates(find(row.id)).length,find(row.id).verification.events.length)
  const invalid={...find(row.id),verification:{checkedAt:'invalid',events:[jp]}}
  assert.deepEqual(dates(invalid),[])
  const invalidSource={...jp,sources:[{name:'来源',url:'javascript:void(0)'}]}
  assert.deepEqual(dates({...find(row.id),verification:{checkedAt:'2026-12-19',events:[invalidSource]}}),[])
}
for(const x of records) {
  const d=details.find(y=>y.collab_id===x.id)
  const changed=d?[null,{...d,state:'withheld'},{...d,revision:d.revision+1},{...d,updated_at:'changed'},
    {...d,events:null},{...d,events:[{...jp,date:'2026-12-10'}]},{...d,checked_at:'2026-12-20'}]:
    [{collab_id:x.id,state:'withheld'},{collab_id:x.id,state:'published',revision:1,events:[],checked_at:null}]
  for(const detail of changed) {
    const raw=read([x],detail?[detail]:[])
    assert.equal(apply(raw)[0],raw[0],x.id+' changed')
  }
}
assert.equal(applyCalendarEvidence(base),base)
assert.equal(applyCalendarEvidence(base,{preview:true,pilot:true}),base)
for(const preview of [true,false])assert.equal(applyCalendarEvidence(base,{preview,detailsAvailable:false}),base)
const unavailable=read(records,[],false)
assert.equal(apply(unavailable),unavailable)
assert.equal(applyCalendarEvidence(unavailable,{preview:true}),unavailable)

const standalone=after.filter(x=>x.calendarOnly)
assert.equal(standalone.length,5)
for(const x of standalone) {
  assert(!('id' in x || 'cloudId' in x || 'tier' in x))
  assert.equal(x.image_source,x.url)
  assert.equal(dates(x).length,x.verification.events.length)
  for(const value of [x.url,[x.url],JSON.stringify([x.url])]) {
    assert.equal(apply([{...base[0],also_urls:value}]).some(a=>a.calendarOnly&&a.url===x.url),false)
  }
  assert.equal(apply([{...x,url:'https://example.org/other'}]).some(a=>a.url===x.url),false)
}
assert.deepEqual(dates(standalone.find(x=>x.brand==='Oakley')),['2026-12-18','2026-12-19'])
assert.equal(standalone.some(x=>x.brand==='太空杀'),false)

// 普通预览只给 KITH 的原条补时间，不改草稿、撤回记录和已存在的本地时间线。
const kith={...records[1],date:records[1].pub_date}
delete kith.tier
const preview=items=>applyCalendarEvidence(items,{preview:true})
assert.deepEqual(dates(preview([kith])[0]),['2026-12-14'])
for(const events of [[],[jp]]) {
  const local={...kith,verification:{events,checkedAt:'2026-12-19'}}
  assert.equal(preview([local])[0],local)
}
const related={url:'https://nowre.com/fashion/1086179/kith-xieshou-marvel-tuichu-doctor-doom-lianmingxilie/'}
assert.equal(preview([kith,related])[0],kith)
console.log('日历身份、版本、撤回、去重及预览隔离通过')
