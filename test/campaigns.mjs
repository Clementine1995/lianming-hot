import assert from 'node:assert/strict'
import {applyCampaigns,winterTea} from '../guide/campaigns.js'
import {publicData} from '../guide/cloud.js'
import {statusFor} from '../guide/status.js'
import {buyingGuide,cardCaption,info,validPurchase,guideCoverage} from '../guide/info.js'

const sample=winterTea.reports.map(([url,title,date])=>({
  url,title,date,brand:'瑞幸咖啡',ip_name:'原神',region:'cn',start_date:'2026-12-14'
}))
const [wechat,news,digest,weekly]=sample
const {date,...base}=wechat
const row={...base,id:381,tier:'featured',pub_date:date,image_url:'https://example.org/cover.jpg'}
const show=(changes={},details=[],detailsAvailable=true)=>publicData({
  items:[{...row,...changes}],details,detailsAvailable
}).items[0]
const today='2026-12-19'
function verify(x) {
  const status=statusFor(x,today)
  assert.equal(status.text,'12.14 已上线')
  assert.equal(cardCaption({...x,status}),'12.21 第二弹上新')
  assert.equal(status.next.label,'广州快闪结束')
  assert.equal(status.events.length,5)
  assert.ok(status.events.every(e=>e.sources[0].url.includes('sina.cn/news/detail/')))
  assert.equal(statusFor(x,'2026-12-13').text,'12.14 联动上线')
  assert.equal(statusFor(x,'2026-12-14').text,'今日上线')
  assert.equal(statusFor(x,'2026-12-21').waveCaption,'今日 第二弹上新')
  assert.equal(statusFor(x,'2026-12-22').ended,false)
  assert.ok(validPurchase(x.purchase))
  const facts=info(x).facts
  assert.ok(guideCoverage(facts,status.events[0]).path)
  assert.ok(guideCoverage(facts,status.events.at(-1)).path)
  assert.ok(!guideCoverage(facts,status.next).path)
  const guide=new Map(buyingGuide({...x,status,facts}))
  assert.match(guide.get('售罄提醒'),/保温杯售罄/)
  assert.match(guide.get('四杯预存'),/全套 4 个挂件/)
}
const actual=show()
verify(actual)
assert.equal(actual.date,'2026-12-06')
assert.equal(actual.cloudId,381)
assert.equal(actual.images.length,6)
assert.equal(actual.image_source,news.url)
assert.deepEqual(actual.guide,[])
for(const batch of [[digest],[weekly],[news],[wechat,weekly,news],[digest,news,weekly,wechat]]){
  const rows=applyCampaigns(batch)
  assert.equal(rows.filter(x=>!x.campaignDuplicate).length,1)
  for(const x of rows)verify(x)
}
for(const x of [show({},[],false),show({tier:'archive'}),show({id:383}),show({url:news.url}),
  show({pub_date:news.date}),show({title:news.title}),show({start_date:'2026-12-15'}),
  show({end_date:'2026-12-18'}),show({region:'overseas'}),show({product:'其他商品'}),
  ...['withheld','published'].map(state=>show({},[{collab_id:381,state,events:[]}]))]){
  assert.equal(statusFor(x,today).events.length,0)
  assert.equal(x.purchase,undefined)
  assert.equal(x.images.length,1)
}
for(const change of [{changedAt:today},{dateConflict:true},{dateWithdrawn:true},{guideProblem:'正文已变'},
  {verification:{events:[]}},{title:'瑞幸咖啡 × 原神 另一场联动'},{start_date:'2026-12-01'}]){
  assert.equal(applyCampaigns([{...news,...change}])[0].purchase,undefined)
}
console.log('瑞幸 × 原神的报道切换、上线、城市快闪、第二弹和撤回检查通过')
