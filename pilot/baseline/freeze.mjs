import fs from 'node:fs'
import path from 'node:path'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {root,out,batches,read,save,sha,result} from './files.mjs'
import {protocol,recognitionKey} from '../recognition-protocol.mjs'
import {articleKey} from '../discover.mjs'
import {hash} from '../store.mjs'
const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8'}).trim()
const abs=p=>path.join(root,p)
const files=[]
if(fs.existsSync(result('baseline-manifest'))){
  for(const f of read(result('baseline-manifest')).files)
    assert.equal(sha(fs.readFileSync(path.join(out,'frozen',f.path))),f.sha256,f.path)
  console.log('已验证冻结材料，无需重新导入')
  process.exit(0)
}
function record(src,dest=src,project){
  const bytes=fs.readFileSync(abs(src)),sourceSha256=sha(bytes)
  let data,count
  if(src.endsWith('.json')){data=JSON.parse(bytes);count=Array.isArray(data)?data.length:data.items?.length}
  const content=project?Buffer.from(JSON.stringify(project(data))+'\n'):bytes
  const to=path.join(out,'frozen',dest)
  fs.mkdirSync(path.dirname(to),{recursive:true})
  if(fs.existsSync(to)) assert.equal(sha(fs.readFileSync(to)),sha(content),dest+' 原料已变')
  else fs.writeFileSync(to,content,{flag:'wx'})
  files.push({path:dest,source:src,sourceSha256,sha256:sha(content),bytes:content.length,sourceCount:count,
    batch:dest.match(/2026-12-2[5-8]-daily\d+/)?.[0],mtime:fs.statSync(abs(src)).mtime.toISOString()})
}
function walk(src,dest){
  for(const f of fs.readdirSync(abs(src),{withFileTypes:true})){
    if(f.isDirectory())walk(src+'/'+f.name,dest+'/'+f.name)
    else record(src+'/'+f.name,dest+'/'+f.name)
  }
}
const last='2026-12-25-daily204825'
const prefix=b=>'pilot/local/daily/'+b
record(prefix(last)+'/recognition.json','input/initial-waiting.json',x=>x.waiting)
record('pilot/local/deepseek.json','input/config.json',({collect,dailyCapMicros,maxCalls,perRunLimit,recognition})=>({collect,dailyCapMicros,maxCalls,perRunLimit,recognition}))
record('pilot/local/excerpts.json','input/excerpts.json')
const ledger='pilot/local/ledger.json'
const entries=Object.entries(read(abs(ledger)))
const firstTime=Date.parse(read(abs(prefix(batches[0])+'/before.json')).readAt)
record(ledger,'input/initial-ledger.json',()=>Object.fromEntries(entries.filter(([k,v])=>k==='_meta'||Date.parse(v.settledAt??v.at)<firstTime)))
// Original inputs for the other documents in old grouped title requests.
const witnesses={}
for(const batch of fs.readdirSync(abs('pilot/local/daily')).filter(b=>b<=last)){
  const p=prefix(batch)+'/recognition.json'
  if(!fs.existsSync(abs(p)))continue
  const r=read(abs(p))
  for(const x of r.items??[]){
    if(!x.listTitle||!x.url)continue
    const input={title:x.listTitle,date:x.date??null}
    const key=recognitionKey('deepseek',articleKey(x.url),'title',hash(input),protocol(),x)
    witnesses[key]=input
  }
}
const witnessFile='input/title-inputs.json'
save(path.join(out,'frozen',witnessFile),witnesses,true)
files.push({path:witnessFile,source:'pilot/local/daily/*/recognition.json 至 '+last+'，仅投影原始标题/日期/来源',sha256:sha(fs.readFileSync(path.join(out,'frozen',witnessFile))),count:Object.keys(witnesses).length})
for(const batch of batches){
  const p=prefix(batch),d='history/'+batch,i='input/'+batch
  walk(p,d)
  walk('pilot/local/workbuddy/b9/'+batch,'workbuddy/'+batch)
  for(const k of ['raw','titles','discovery'])record(p+'/'+k+'.json',i+'/'+k+'.json')
  record(p+'/recognition.json',i+'/supplement.json',x=>x.supplement)
  const cutoff=read(abs(p+'/recognition-progress.json')).completedAt
  record(ledger,i+'/settlements.json',()=>Object.fromEntries(entries.filter(([,x])=>x.recognition?.batch?.startsWith(batch)&&x.usage&&Date.parse(x.settledAt)<=Date.parse(cutoff))))
  record(p+'/recognition-progress.json',i+'/time.json',()=>({cutoff}))
  record('.workbuddy/memory/'+batch.slice(0,10)+'.md','history/'+batch+'/work-log.md')
}
record(prefix(batches[0])+'/before.json','input/initial.json')
for(const f of ['human-review-2026-12-26_28.json','2026-12-26_28-daily-combined.html'])record('pilot/reports/'+f,'score/'+f)
for(const f of fs.readdirSync(abs('pilot')).filter(f=>/2026-12-2[678]\.out$/.test(f)))record('pilot/'+f,'logs/'+f)
for(const f of ['sources.json','package-lock.json','pilot/AUTO-INTAKE-PRD.md','pilot/COLLECTION-PRD.md'])record(f,'reference/'+f)
const code=git('ls-files','pilot/*.mjs','src/*.js','db/*.sql','test/deepseek-guide/*.mjs').split('\n').filter(f=>fs.existsSync(abs(f))).map(f=>({path:f,sha256:sha(fs.readFileSync(abs(f)))}))
save(result('baseline-manifest'),{revision:git('rev-parse','HEAD'),branch:git('branch','--show-current'),node:process.version,
  reviewCommit:git('show','-s','--format=%H %ai %s','1a2bb8a'),configEvidence:'本机配置 mtime 早于三批；三批识别协议与逐源排除另核。各批未保存运行代码树及完整配置摘要。',
  missing:['逐请求网络余额历史','各入口完整列表 HTML、补读网页 HTML、图片原字节','各批启动时 Git/工作区及配置散列','12-27 零操作无写后快照，次日 before 可交叉核对'],
  files,code},true)
console.log('冻结文件',files.length,'代码摘要',code.length)
