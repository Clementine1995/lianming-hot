import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,readdirSync} from 'node:fs'
import {publicData} from '../guide/cloud.js'
import {statusFor} from '../guide/status.js'
import {stampImages} from '../guide/info.js'
const data=new URL('../data/',import.meta.url)
const read=name=>JSON.parse(readFileSync(new URL(name+'.json',data)))
const {revision,files}=read('releases/latest')
const dir=new URL('releases/'+revision+'/',data)
const names=readdirSync(dir,{recursive:true,withFileTypes:true}).filter(f=>!f.isDirectory())
assert.equal(names.length,Object.keys(files).length)
for(const [file,sha] of Object.entries(files)){
  assert.match(file,/^(candidate|live|fallback)\/(?:guide\/|legacy\/)?(?:index\.html|v-[a-f0-9]{16}\/(?:(?:assets\/|covers\/)?[\w.-]+\.(?:css|js|jpg)|courier(?:-full|-reach)?\.png|mascot-poses\/courier-[a-z-]+\.png|fonts\/xiaolai-preview\/(?:style\.css|OFL\.txt|4306-sub\d+\.woff2)))$/)
  assert(!file.includes('preview-data'))
  const body=readFileSync(new URL(file,dir))
  assert.equal(createHash('sha256').update(body).digest('hex'),sha)
  if(file.endsWith('index.html')){
    for(const [,ref] of body.toString().matchAll(/(?:href=|src=|import\()['"](\.\/v-[^'"]+)['"]/g)){
      const target=new URL(ref,new URL(file,dir)).pathname.slice(dir.pathname.length)
      assert.ok(files[target],target)
    }
  }
}
for(const path of ['candidate/index.html','candidate/guide/index.html','live/index.html','live/legacy/index.html','fallback/index.html'])assert(files[path])
assert.equal(files['candidate/index.html'],files['fallback/index.html'])
assert.equal(files['candidate/guide/index.html'],files['live/index.html'])
for(const entry of ['candidate/guide/','live/','live/guide/']){
  const prefix=entry+'v-'+revision+'/'
  const html=readFileSync(new URL(entry+'index.html',dir),'utf8')
  assert.equal(html.match(new RegExp('v-'+revision+'/courier\\.png','g'))?.length,3)
  assert(files[prefix+'courier.png'])
  const style=readFileSync(new URL(prefix+'style.css',dir),'utf8')
  assert(files[prefix+'courier-full.png'])
  assert(files[prefix+'courier-reach.png'])
  for(const file of stampImages)assert(files[prefix+file],file)
  const calendar=readFileSync(new URL(prefix+'calendar.css',dir),'utf8')
  assert(files[prefix+'calendar-art.js'])
  assert(files[prefix+'calendar-evidence.js'])
  assert(files[prefix+'date-evidence.js'])
  assert(files[prefix+'interest.js'])
  assert(files[prefix+'campaigns.js'])
  assert.equal(readFileSync(new URL(prefix+'verified.js',dir),'utf8'),'export const verified = {}')
  assert.match(calendar,/url\(['"]?(?:\.\/)?mascot-poses\/courier-play\.png['"]?\)/)
  assert(files[prefix+'mascot-poses/courier-play.png'])
  assert.match(style,/url\(['"]?(?:\.\/)?courier-full\.png['"]?\)/)
  assert.match(style,/url\(['"]?(?:\.\/)?courier-reach\.png['"]?\)/)
  const font=prefix+'fonts/xiaolai-preview/'
  assert(files[font+'OFL.txt'])
  const css=readFileSync(new URL(font+'style.css',dir),'utf8')
  for(const [,name] of css.matchAll(/url\('\.\/(.+?\.woff2)'\)/g))assert(files[font+name],name)
}
const snap=read('cloud-snapshot')
// 以正式入口的空核验表重放，防止只在开发模式下找到同场的活动时间。
const release=new URL('live/v-'+revision+'/',dir)
const site=await import(new URL('cloud.js',release))
const state=await import(new URL('status.js',release))
const {winterTea}=await import(new URL('campaigns.js',release))
const [url,title,pub_date]=winterTea.reports[0]
const tea=site.publicData({items:[{id:381,url,title,pub_date,tier:'featured',region:'cn',
  brand:'瑞幸咖啡',ip_name:'原神',start_date:'2026-12-14'}],details:[],detailsAvailable:true}).items[0]
assert.equal(state.statusFor(tea,'2026-12-19').text,'12.14 已上线')
assert.ok(tea.purchase.facts.some(f=>f.eventDate==='2026-12-21'))
const {applyCalendarEvidence}=await import(new URL('calendar-evidence.js',release))
const journal=applyCalendarEvidence([tea],{detailsAvailable:true})
assert.equal(journal.filter(x=>x.calendarOnly).length,5)
assert.deepEqual(state.statusFor(journal.find(x=>x.brand==='Oakley'),'2026-12-18').events
  .map(e=>e.date),['2026-12-18','2026-12-19'])
assert.equal(applyCalendarEvidence([tea],{detailsAvailable:false}).length,1)
const manifest=read('migration/latest')
assert.equal(createHash('sha256').update(JSON.stringify(snap)).digest('hex'),manifest.baseline)
const plan=read('migration/'+manifest.dir+'/plan')
const details=new Map(snap.details.map(d=>[d.collab_id,d]))
for(const row of plan)if(row.next)details.set(row.id,row.next)
const result=publicData({...snap,details:[...details.values()]})
assert.equal(result.items.length,snap.items.length)
assert.equal(new Set(result.items.map(x=>x.cloudId)).size,snap.items.length)
console.log('静态包校验通过',revision,'模拟公开数据',result.items.length,'攻略',result.items.filter(x=>x.guide.length).length,
  '多图',result.items.filter(x=>x.images.length>1).length,'可信节点',result.items.flatMap(x=>statusFor(x,snap.readAt.slice(0,10)).events).length)
