import './isolation.mjs'
import fs from 'node:fs'
import {registerHooks} from 'node:module'
import assert from 'node:assert/strict'
import {isDeepStrictEqual} from 'node:util'
import {batches,reader,result,runFile,save,read,sha,article,root,dependencyMatches,widenRecognition,recognitionSummary} from './files.mjs'
import path from 'node:path'
const candidate=process.argv.includes('--candidate')
// Replace only external article/ledger I/O and add the request-proof check at the recognition boundary.
registerHooks({resolve(spec,ctx,next){
  if(ctx.parentURL?.endsWith('/pilot/recognition.mjs') && ['./discover.mjs','./ledger.mjs','./recognition-protocol.mjs'].includes(spec))
    return {url:new URL('./offline-io.mjs',import.meta.url).href,shortCircuit:true}
  return next(spec,ctx)
},load(url,ctx,next){
  const loaded=next(url,ctx)
  if(!candidate||!url.endsWith('/pilot/recognition.mjs'))return loaded
  // In production an absent receipt stops the queue. In the offline adapter a
  // deliberately omitted job is a document-level gap, never a budget signal.
  // Limit this change to candidate processes and fail closed on source drift.
  const source=String(loaded.source)
  const anchor="if (!requestId) {"
  assert.equal(source.split(anchor).length,2,'识别缺回执分支已变，须复核回放适配器')
  const branch=`if (!requestId && !stopped && left>0 && complete.missing.has(part.key)) {
        modelDeferred++
        const reason='离线缺匹配的历史识别响应'
        Object.assign(target,{status:'deferred',reason,resume:'缺历史材料，未发出请求'})
        if (!(phase==='title' && listOnly(part.item))) remaining.push(todo(part.item,phase,reason))
        continue
      }`
  return {...loaded,source:source.replace(anchor,branch+'\n      '+anchor)}
}})
const {execute}=await import('../daily.mjs')
const {database}=await import('../activity-fixture.mjs')
const {collectionSnapshot}=await import('../collection-migration.mjs')
const {checkCollection}=await import('../collection-snapshot.mjs')
const {protocol,recognitionKey,legacyRecognitionKey}=await import('../recognition-protocol.mjs')
const {hash,index}=await import('../store.mjs')
const {articleKey}=await import('../discover.mjs')
const {totals}=await import('../ledger.mjs')
const {io}=await import('./offline-io.mjs')
const mode=process.argv[2]??'baseline'
assert(['baseline','repeat','remove'].includes(mode))
const get=reader(),initial=get('input/initial.json'),config=get('input/config.json')
// 冻结的执行机配置没有列入的入口，改造后的对照运行要能对已收稿的正文补做识别。
// 只允许 --candidate 使用；封存基线仍按当时的配置复现，否则两次结果不可比。
const at=process.argv.indexOf('--recognize'),widen=at<0?[]:String(process.argv[at+1]??'').split(',')
assert(!widen.length||process.argv[at+1]&&widen.every(Boolean),'--recognize 需要逗号分隔的入口编号')
assert(!widen.length||process.argv.includes('--candidate'),'补做识别只用于 --candidate 对照运行')
const runConfig=widenRecognition(config,widen)
const material=Object.fromEntries(widen.map(id=>[id,{listed:0,withBody:0}]))
checkCollection(initial)
const manifest=read(result('baseline-manifest'))
const changes=[]
for(const f of [...manifest.code,manifest.files.find(f=>f.source==='sources.json')]){
  const p=f.source==='sources.json'?f.source:f.path
  const bytes=fs.existsSync(path.join(root,p))?fs.readFileSync(path.join(root,p)):null
  if(!bytes||!dependencyMatches(bytes,f.sha256))changes.push({path:p,current:bytes?sha(bytes):null,baseline:f.sha256})
}
if(!process.argv.includes('--candidate'))assert.deepEqual(changes,[],'基线的生产依赖已变')
const tables=['entities','entity_aliases','sources','collection_activities','collab_participants','collab_sources','collab_products','collection_candidates','collection_operations']
let close
const db=await database({after:f=>close=f})
const tableData=s=>({items:s.items,details:s.details,relations:s.relations})
const deniedReads=[]
const deny=kind=>async url=>{
  deniedReads.push({batch:io.batch,kind,url})
  throw Error('离线缺网页或图片字节')
}
let data
function initState(){
  data={'deepseek.json':runConfig,'ledger.json':get('input/initial-ledger.json'),'excerpts.json':get('input/excerpts.json'),
    'recognition-pending-managed-active.json':get('input/initial-waiting.json')}
}
try{
  await db.exec('TRUNCATE collabs,'+tables.join(',')+',collab_details RESTART IDENTITY CASCADE')
  await db.exec('ALTER TABLE collab_details DISABLE TRIGGER USER')
  for(const [name,rows] of [['collabs',initial.items],['collab_details',initial.details],...tables.map(t=>[t,initial.relations[t]])]){
    await db.query('INSERT INTO '+name+(name==='collabs'?' OVERRIDING SYSTEM VALUE':'')+' SELECT * FROM jsonb_populate_recordset(NULL::'+name+',$1::jsonb)',[JSON.stringify(rows)])
  }
  await db.exec("ALTER TABLE collab_details ENABLE TRIGGER USER; SELECT setval(pg_get_serial_sequence('collabs','id'),(SELECT max(id) FROM collabs))")
  const seeded=await collectionSnapshot(db,Date.parse(initial.readAt))
  assert.deepEqual(tableData(seeded),tableData(initial),'起点表数据不同')
  const removed=[]
  if(mode==='remove'){
    const urls=new Set(get('input/'+batches[0]+'/raw.json').items.map(d=>article(d.url)))
    for(const s of initial.relations.collab_sources)if(urls.has(article(s.original_url)))removed.push(s.collab_id)
    const ids=[...new Set(removed)]
    for(const name of ['collection_operations','collection_candidates','collab_products','collab_sources','collab_participants','collection_activities','collab_details'])
      await db.query('DELETE FROM '+name+' WHERE collab_id=ANY($1::bigint[])',[ids])
    await db.query('DELETE FROM collabs WHERE id=ANY($1::bigint[])',[ids])
  }
  initState()
  const rounds=[]
  const storage={read:(k,f)=>structuredClone(data[k]??f),save:(k,v)=>{data[k]=JSON.parse(JSON.stringify(v))}}
  for(const batch of batches){
    const source=k=>get('input/'+batch+'/'+k+'.json')
    const raw=source('raw'),coverage=source('discovery'),titles=source('titles')
    // 只用本日已读原件，不能预读后续批次，也不能把 repeat 的复算计入收稿数。
    for(const [id,counts] of Object.entries(material)){
      counts.listed+=titles.filter(t=>t.sourceId===id).length
      counts.withBody+=raw.items.filter(d=>d.sourceId===id&&d.body&&!d.unavailable).length
    }
    const {cutoff}=source('time')
    const now=Date.parse(cutoff),before=await collectionSnapshot(db,now)
    await db.exec("ALTER TABLE collabs ALTER COLUMN created_at SET DEFAULT '"+new Date(now).toISOString()+"'::timestamptz")
    checkCollection(before)
    const history=index(before.items),byUrl=new Map(before.items.map(x=>[articleKey(x.url),x]))
    for(const t of titles)if(t.url && Object.hasOwn(t,'existing')){
      const known=history.known(t.url)
      if(!known && t.existing){delete t.start_date;delete t.end_date;delete t.region}
      if(known && !t.existing)t.region=byUrl.get(articleKey(t.url))?.region??t.region
      t.existing=known
    }
    const titleInputs=get('input/title-inputs.json')
    for(const t of titles.filter(t=>t.title&&t.url)){
      const input={title:t.title,date:t.date??null}
      titleInputs[recognitionKey('deepseek',articleKey(t.url),'title',hash(input),protocol(),t)]=input
      // A pre-upgrade grouped request uses source-specific keys for its peers.
      // Witnesses only: the full original request ID must still match.
      if(candidate)titleInputs[legacyRecognitionKey('deepseek',articleKey(t.url),'title',hash(input),protocol(),t)]=input
    }
    Object.assign(io,{batch,titleInputs,cutoff,supplements:new Map(source('supplement').map(d=>[articleKey(d.url),d])),
      settlements:source('settlements'),ids:new WeakMap(),idByKey:new Map(),gaps:[],opened:new Set(),verified:new Set()})
    for(const [id,row] of Object.entries(data['ledger.json']))for(const d of row.recognition?.documents??[])io.idByKey.set(d.key,id)
    const budgetBefore=totals(data['ledger.json'],now,runConfig).daily
    const prefix='daily/'+batch+'/'
    const output=k=>data[prefix+k+'.json']
    const perms={baseInsert:true,baseUpdate:true,relations:true,products:false,extensions:false,a6:false}
    async function cycle(snapshot,repeat){
      if(repeat){
        for(const k of Object.keys(data))if(k.startsWith(prefix))delete data[k]
        const h=index(snapshot.items)
        for(const t of titles)if(t.url && Object.hasOwn(t,'existing'))t.existing=h.known(t.url)
      }
      const run=(mode,...args)=>execute(['--'+mode,'--batch',batch,...args],{storage,clock:()=>now,load:()=>snapshot,delayMs:0,
        collect:async()=>({raw:structuredClone(raw),titles,coverage}),model:{key:()=>{throw Error('禁止模型联网')}},
        readArticle:deny('source-html'),images:{fetchHtml:deny('cover-html'),imageDigest:deny('image-bytes'),retries:0,delayMs:0},activityWrite:{permissions:perms,db,atomic:true}})
      await run('scan','--managed','snapshot',...(coverage.gaps?.enabled?['--include-gaps']:[]))
      await run('recognize')
      await run('plan')
      const plan=output('change-plan')
      const applied=plan.executable?await run('apply-changes'):null
      const after=await collectionSnapshot(db,now)
      checkCollection(after)
      if(applied)assert.equal(applied.check?.complete,true,'独立回读未通过')
      else assert.deepEqual(tableData(after),tableData(snapshot))
      return {after,plan,writes:applied?.writes??0,check:applied?.check??null}
    }
    const {after,plan,writes,check}=await cycle(before,false)
    const recognition=output('recognition')
    const round={batch,cutoff,budgetBefore,budgetAfter:totals(data['ledger.json'],now,runConfig).daily,
      beforeCounts:before.counts,afterCounts:after.counts,beforeDigest:hash(tableData(before)),afterDigest:hash(tableData(after)),
      opened:[...io.opened],verified:[...io.verified],gaps:io.gaps,listed:titles.length,
      recognition:{versions:recognition.versions,summary:recognition.summary,items:recognition.items,excluded:recognition.excluded,waiting:recognition.waiting},
      queue:output('recognition-queue'),admission:output('admission'),matches:output('matches'),review:output('review-plan'),
      changes:output('changes'),plan,receipts:output('change-receipts'),readback:check,writes}
    rounds.push(round)
    if(mode==='repeat'){
      const second=await cycle(after,true)
      round.repeat={writes:second.writes,operations:second.plan.operations.length,sameTables:isDeepStrictEqual(tableData(after),tableData(second.after)),counts:second.after.counts}
    }
    console.log(batch,mode,round.opened.length,'条当批结算回放',io.gaps.length,'项材料缺口',round.review.summary,writes)
  }
  const recognitionOverride=recognitionSummary(widen,material)
  const final=await collectionSnapshot(db,Date.parse(rounds.at(-1).cutoff))
  const output={mode,revision:manifest.revision,
    ...(process.argv.includes('--candidate')?{baseRevision:manifest.revision,changedFiles:changes}:{}),
    ...(recognitionOverride?{recognitionOverride}:{}),
    config,seed:initial.counts,seedVerified:true,removed:[...new Set(removed)],rounds,final:tableData(final)}
  const name=mode==='baseline'?'baseline-results':'test-'+mode
  const digest=save(runFile(name),output,true)
  save(runFile(name+'-seal'),{sha256:digest},true)
  save(runFile(name+'-io'),deniedReads,true)
}finally{await close()}
