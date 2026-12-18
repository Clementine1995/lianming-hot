import {readFileSync,writeFileSync,renameSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {isDeepStrictEqual} from 'node:util'
import {statusFor} from '../guide/status.js'

export function importReport(queue,snapshot,report,now=Date.now()){
  if(!Array.isArray(report?.items))throw new Error('周报需要 items 数组')
  const result=structuredClone(queue)
  const seen=new Set()
  const allowed=(x,keys)=>x&&Object.keys(x).every(k=>keys.includes(k))
  for(const item of report.items){
    const {id,url,verification:v}=item
    const row=result.items.find(r=>r.url===url)
    if(!Number.isSafeInteger(id)||seen.has(id)||!row||row.cloud?.id!==id||
       !snapshot.items.some(x=>x.id===id&&x.url===url))throw new Error('重复或无法匹配 ID 和 URL '+id)
    seen.add(id)
    const at=Date.parse(v?.checkedAt)
    if(!allowed(item,['id','url','verification'])||!allowed(v,['checkedAt','events'])||
      !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,3})?Z$/.test(v.checkedAt)||
      !Number.isFinite(at)||at>now||!Array.isArray(v.events)||!v.events.length||
      !v.events.every(e=>allowed(e,['label','scope','date','quote','kind','sources'])&&['start','end','final'].includes(e.kind)&&
        (e.sources===undefined||Array.isArray(e.sources)&&e.sources.length<=2&&
          e.sources.every(s=>allowed(s,['name','url','quote']))&&e.sources[0]?.quote===e.quote&&
          new Set(e.sources.map(s=>s.url)).size===e.sources.length))||
      statusFor({url,cloudId:id,verification:v},'').events.length!==v.events.length)throw new Error('节点证据不完整 '+id)
    if(row.changedAt&&at<=Date.parse(row.changedAt))throw new Error('原文已有更新 '+id)
    if(isDeepStrictEqual(row.verification,v))continue
    if(row.verification&&at<=Date.parse(row.verification.checkedAt))throw new Error('复核时间已过期 '+id)
    row.verification=v
  }
  return result
}

if(fileURLToPath(import.meta.url)===process.argv[1]){
  const file=name=>new URL('../data/'+name+'.json',import.meta.url)
  const read=f=>JSON.parse(readFileSync(f,'utf8'))
  const path=process.argv[2]
  if(!path)throw new Error('请传入已审核的 WorkBuddy 周报 JSON 路径')
  const queue=read(file('status-review'))
  const result=importReport(queue,read(file('cloud-snapshot')),read(path))
  const changed=result.items.filter((r,i)=>!isDeepStrictEqual(r.verification,queue.items[i].verification))
  if(process.argv.includes('--apply')&&changed.length){
    writeFileSync(file('status-review-backup-'+Date.now()),JSON.stringify(queue),{flag:'wx'})
    writeFileSync(file('status-review-import'),JSON.stringify(result,null,2))
    renameSync(file('status-review-import'),file('status-review'))
  }
  console.log(process.argv.includes('--apply')?'已更新本地复核记录':'仅校验，未修改',changed.map(x=>x.cloud.id))
}
