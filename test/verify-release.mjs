import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,readdirSync} from 'node:fs'
import {revisionOf} from '../src/release-layout.js'
import {picks} from '../guide/media.js'
import {stampImages} from '../guide/info.js'
import {reviews} from '../guide/quality-data.js'
import {features,greetings} from '../guide/feed.js'
import {verifyLinkedGuide} from './linked-guide.mjs'
import {verifyDisplay} from './display-filter.mjs'
const data=new URL('../data/',import.meta.url)
const read=name=>JSON.parse(readFileSync(new URL(name+'.json',data)))
const {revision,files}=read('releases/latest')
const dir=new URL('releases/'+revision+'/',data)
assert.equal(revisionOf(files),revision)
const names=readdirSync(dir,{recursive:true,withFileTypes:true}).filter(f=>!f.isDirectory())
assert.equal(names.length,Object.keys(files).length)
assert.ok(names.every(f=>f.isFile()))
const prefix='live/static/'
const release=new URL(prefix,dir)
const bodyOf=name=>readFileSync(new URL(name,dir),'utf8')
const resolveModule=name=>new URL(name+'?v='+files[prefix+name].slice(0,16),release)
const referenced=new Set()
function checkRef(file,ref) {
  const url=new URL(ref,new URL(file,dir))
  assert(url.href.startsWith(release.href),file+' 引用了资源目录之外的文件 '+ref)
  const target=url.pathname.slice(dir.pathname.length)
  assert.ok(files[target],file+' 缺少 '+target)
  assert.equal(url.search,'?v='+files[target].slice(0,16),file+' 引用的版本不符 '+ref)
  referenced.add(target)
}
for(const [file,sha] of Object.entries(files)){
  assert.match(file,/^live\/(?:(?:guide\/)?index\.html|static\/(?:[\w.-]+\.(?:css|js)|covers\/[\w.-]+\.webp|courier(?:-full|-reach)?\.webp|mascot-poses\/courier-[a-z-]+\.webp|greetings\/courier-[a-z0-9-]+\.webp|fonts\/xiaolai-preview\/(?:style\.css|OFL\.txt|4306-sub\d+\.woff2)))$/)
  assert(!file.includes('preview-data'))
  const body=readFileSync(new URL(file,dir))
  assert.equal(createHash('sha256').update(body).digest('hex'),sha)
  if (file.endsWith('.webp')) {
    assert.equal(body.toString('ascii',0,4),'RIFF',file)
    assert.equal(body.readUInt32LE(4)+8,body.length,file)
    assert.equal(body.toString('ascii',8,12),'WEBP',file)
    if (!file.includes('/covers/') && !greetings.some(({card,wide})=>file===prefix+card||file===prefix+wide)) {
      assert.equal(body.toString('ascii',12,16),'VP8X',file)
      assert(body[20]&16,file+' 透明度丢失')
    }
    continue
  }
  if (file.endsWith('.woff2')) continue
  const text=body.toString()
  assert.ok(!/sharecode\s*(?:=|%3d)|\bsk-[a-z0-9_-]{20,}|LLM_API_KEY|historicalReserved|pilot\/local|BEGIN PRIVATE KEY/i.test(text),file)
  if (file.endsWith('.html')) {
    const refs=[...text.matchAll(/(?:href=|src=|import\()['"]([^'"]+)['"]/g)]
    assert.equal(refs.length,6)
    assert.equal(refs.filter(([,s])=>s.includes('/courier.webp?')).length,3)
    for(const [,ref] of refs)checkRef(file,ref)
  } else if (file.endsWith('.css')) {
    for(const [,ref] of text.matchAll(/url\(['"]?([^'")]+)['"]?\)/g))checkRef(file,ref)
  } else if (file.endsWith('.js')) {
    for(const [,ref] of text.matchAll(/^(?:import|export[^\n]*?\bfrom)\s+[^\n]*?['"]([^'"]+)['"]/gm))checkRef(file,ref)
  }
}
assert.equal(bodyOf('live/index.html'),bodyOf('live/guide/index.html').replaceAll('../static/','./static/'))
assert.equal(bodyOf(prefix+'verified.js'),'export const verified = {}')
assert.match(bodyOf(prefix+'app.js'),/^const localHost = false\s*$/m)
assert.match(bodyOf(prefix+'calendar.css'),/mascot-poses\/courier-play\.webp\?v=/)
for (const name of ['courier-full','courier-reach']) assert(bodyOf(prefix+'style.css').includes(name+'.webp?v='))
const license=prefix+'fonts/xiaolai-preview/OFL.txt'
assert(files[license])
const {mediaUrl}=await import(resolveModule('media.js'))
const covers=[...picks,...reviews.map(r=>'quality-'+r.bind.id),...features.map(f=>'feature-'+f.id)]
const images=['courier.png','courier-full.png','courier-reach.png',...stampImages,...covers.map(id=>'covers/'+id+'.jpg')]
for(const {card,wide,stickers} of greetings) {
  for(const name of [card,wide,...stickers.map(s=>s.image)]) {
    images.push(name)
    const original=readFileSync(new URL('../guide/'+name,import.meta.url))
    assert(readFileSync(new URL(name,release)).equals(original),name+' 应保留原始 WebP')
  }
}
for(const name of images) {
  const url=mediaUrl(name)
  assert.equal(new URL(url).pathname,new URL(name.replace(/\.(png|jpg)$/,'.webp'),release).pathname)
  checkRef(prefix+'media.js',url)
}
assert.equal(Object.keys(files).filter(f=>f.endsWith('.webp')).length,images.length)
for(const name of Object.keys(files)) if(name.startsWith(prefix)&&name!==license)assert(referenced.has(name),'未引用资源 '+name)

const snap=read('cloud-snapshot')
// 以正式入口的空核验表重放，模块实例与浏览器引用的版本一致。
await verifyLinkedGuide(release,resolveModule)
await verifyDisplay(release,resolveModule)
const site=await import(resolveModule('cloud.js'))
const state=await import(resolveModule('status.js'))
const {winterTea}=await import(resolveModule('campaigns.js'))
const [url,title,pub_date]=winterTea.reports[0]
const tea=site.publicData({items:[{id:381,url,title,pub_date,tier:'featured',region:'cn',
  brand:'瑞幸咖啡',ip_name:'原神',start_date:'2026-12-14'}],details:[],detailsAvailable:true}).items[0]
assert.equal(state.statusFor(tea,'2026-12-19').text,'12.14 已上线')
assert.ok(tea.purchase.facts.some(f=>f.eventDate==='2026-12-21'))
const {applyCalendarEvidence}=await import(resolveModule('calendar-evidence.js'))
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
const result=site.publicData({...snap,details:[...details.values()]})
assert.equal(result.items.length,snap.items.length)
assert.equal(new Set(result.items.map(x=>x.cloudId)).size,snap.items.length)
console.log('静态包校验通过',revision,'模拟公开数据',result.items.length,'攻略',result.items.filter(x=>x.guide.length).length,
  '多图',result.items.filter(x=>x.images.length>1).length,'可信节点',result.items.flatMap(x=>state.statusFor(x,snap.readAt.slice(0,10)).events).length)
