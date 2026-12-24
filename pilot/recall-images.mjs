// 与离线验收分开执行。只重读已回读活动的公开页面和图片，不运行模型、不改历史快照。
import assert from 'node:assert/strict'
import {setTimeout as sleep} from 'node:timers/promises'
import {read,save,hash,shanghai} from './store.mjs'
import {articleBody,leadPhoto} from './discover.mjs'
import {publicHtml} from '../src/imgcheck.js'
import {prepareCovers} from './covers.mjs'
import {codeDigest,readBack,importSample,replay,history} from './real-recall.mjs'

const [, ,id,tag]=process.argv
assert([id,tag].every(x=>/^[a-z0-9_-]+$/i.test(x??'')),'recall-images <隔离批次> <新核查编号>')
const dir='recall-78/'+id+'/',out=dir+'images-'+tag+'.json'
assert(!read(out),'核查编号已存在')
const {output,digest}=read(dir+'frozen.json')
assert.equal(hash(output),digest)
assert.equal(output.code,codeDigest(),'回放程序已变化，请另建离线批次')
const imported=importSample(read('recall-1221/sample.json'),read('recall-1221/paid.json'))
const {input,inputHash}=imported
assert.equal(inputHash,output.inputHash)
const target='recall-78/'+id+'-'+tag+'/'
assert(!read(target+'frozen.json'))
const round=output.rounds[0],ops=readBack(round,output.rows).filter(x=>x.kind!=='append')
const urls=new Set(ops.flatMap(o=>o.sources.map(s=>s[0])))
const items=[],proposed=[],failures=[],pages=new Map()
const start=Date.now()
for (const url of urls) {
  const doc=input.raw.items.find(d=>d.url===url)
  const rec=round.recognition.items.find(d=>d.url===url)
  if (!doc || !rec || rec.body.results?.length!==1 || !/^https:\/\//.test(url)) {
    failures.push({url,reason:'需逐场或独立渠道核对'})
    continue
  }
  await sleep(600)
  try {
    const html=await publicHtml(url,{timeout:9000})
    const fresh=articleBody(html,{url})
    if (fresh.title!==doc.title || fresh.date!==doc.date || fresh.body!==doc.body) {
      failures.push({url,reason:'原稿已变'})
      continue
    }
    const lead=leadPhoto(html,doc)
    const row=round.admission.items.find(a=>a.base.url===url && a.report)?.base
    if (!row) {failures.push({url,reason:'缺本篇独立报道依据'});continue}
    items.push({...doc,checkedAt:new Date().toISOString(),nativeReport:true,lead,
      recognition:{...rec.body,docId:rec.docId,version:rec.version}})
    proposed.push({...row,cover:null})
    pages.set(url,html)
  } catch {failures.push({url,reason:'公开原稿读取或解析失败'})}
}
const now=Date.now()
assert.equal(shanghai(now),shanghai(start))
const {results}=await prepareCovers({items,proposed},{items:[],local:true},now,
  {fetchHtml:async url=>pages.get(url),retries:0,delayMs:200})
const activities=ops.map(op=>{
  const reports=results.filter(r=>op.sources.some(([url])=>url===r.url))
  const selected=reports.filter(r=>r.cover).map(r=>r.cover.url)
  return {id:op.id,ids:op.ids,reports,selected:new Set(selected).size===1?selected[0]:null,
    failed:failures.filter(r=>op.sources.some(([url])=>url===r.url))}
})
const summary={mode:'public-image-probe',readAt:new Date(now).toISOString(),total:ops.length,
  pages:pages.size,failures:failures.length,tested:results.reduce((n,r)=>n+(r.tested??0),0),
  selected:activities.filter(a=>a.selected).length,writes:0}
const photos=new Map(results.flatMap(r=>r.candidates.map(c=>[c.url,c.sha256])))
const {cache,cost,matched}=history(input,read('ledger.json',{}),output.versions)
const rounds=await replay(imported,cache,{pages,photos,now})
const updated={...output,command:'node.exe pilot/recall-images.mjs '+id+' '+tag,mode:'historical-mock-public-images-pglite',images:'public',cost,matched,rounds,probe:summary}
save(target+'frozen.json',{digest:hash(updated),output:updated})
save(out,{summary,digest,activities})
console.log(summary)
