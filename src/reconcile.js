// 在 WorkBuddy 执行经审核的 SQL 后，只读对账。计划 ID 固定，避免误用新一轮清单。
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {isDeepStrictEqual} from 'node:util'
import {cloudSnapshot} from '../guide/cloud.js'

const [dir,mode='apply',limit]=process.argv.slice(2)
if(!/^[a-f0-9]{16}$/.test(dir)||!['apply','rollback'].includes(mode))throw Error('需要迁移目录 ID 和 apply 或 rollback')
const read=name=>readFileSync(new URL('../data/migration/'+dir+'/'+name+'.json',import.meta.url),'utf8')
const manifest=JSON.parse(read('manifest'))
const raw=read('plan')
if(manifest.dir!==dir||createHash('sha256').update(raw).digest('hex')!==manifest.plan)throw Error('计划校验失败')
const batches=manifest.batches
const n=Number(limit??batches.length)
if(!Number.isInteger(n)||n<1||n>batches.length)throw Error('无效批次数')
const target=new Set(batches.slice(0,n).flatMap(b=>b.ids))
const current=await cloudSnapshot(true)
if(!current.detailsAvailable)throw Error('无法读取扩展表，不能确认迁移结果')
const main=new Map(current.items.map(r=>[r.id,r]))
const details=new Map(current.details.map(r=>[r.collab_id,r]))
const changed=[],mismatch=[]
for(const {id,base,old,next} of JSON.parse(raw)){
  if(!id)continue
  if(!isDeepStrictEqual(main.get(id),base))changed.push(id)
  const expected=mode==='apply'&&target.has(id)?next:old
  const actual=details.get(id)
  if(!expected&&!actual)continue
  if(!expected||!actual||['guide','images','image_source','events','state'].some(k=>!isDeepStrictEqual(expected[k],actual[k]))||
    !Object.is(Date.parse(actual.checked_at),Date.parse(expected.checked_at)))mismatch.push(id)
}
console.log('检查至第',n,'批，基线主记录变化或不可见',changed,'扩展差异',mismatch)
if(changed.length||mismatch.length)process.exitCode=1
