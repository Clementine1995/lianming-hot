import {mkdir,writeFile,rename} from 'node:fs/promises'
import {cloudSnapshot} from '../guide/cloud.js'

const data=await cloudSnapshot(true)
const dir=new URL('../data/',import.meta.url)
await mkdir(new URL('snapshots/',dir),{recursive:true})
const json=JSON.stringify(data,null,2)
const name=data.readAt.replaceAll(':','-')
await writeFile(new URL('snapshots/'+name+'.json',dir),json,{flag:'wx'})
const tmp=new URL('cloud-snapshot.json.tmp',dir)
await writeFile(tmp,json)
await rename(tmp,new URL('cloud-snapshot.json',dir))
console.log('云端公开快照',name,data.items.length,'条，扩展',data.detailsAvailable?data.details.length:'不可用')
