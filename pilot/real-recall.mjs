// 冻结原稿 → 历史响应兼容性回放 → 隔离库回读 → 独立评分。无在线模型或云端入口。
import {photoLayout} from './select-photo.mjs'
import {isDeepStrictEqual} from 'node:util'
import assert from 'node:assert/strict'
import {readFileSync,existsSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {hash,read,save,root,shanghai,urlKey} from './store.mjs'
import {database,rights} from './activity-fixture.mjs'
import {collectionSnapshot} from './collection-migration.mjs'
import {execute} from './daily.mjs'
import {articleBody,articleKey,leadPhoto} from './discover.mjs'
import {reserve} from '../test/deepseek-guide/model.mjs'
import {bodyInput,protocol,recognitionKey,makeRequest} from './recognition-protocol.mjs'
import {totals} from './ledger.mjs'

export function groups(lines,ids) {
  const labels=lines.map(line=>{
    const [numbers,name,...note]=line.split(' ')
    const members=numbers.split(',').map(Number)
    assert(name && note.length && members.every(i=>ids.includes(i)),line)
    return {members,name,note:note.join(' '),positive:name!=='-' && name!=='?'}
  })
  for (const id of ids) {
    const list=labels.filter(g=>g.members.includes(id))
    assert(list.length===1 || list.length>1 && list.every(g=>g.positive),'真值缺失或冲突 '+id)
  }
  return labels
}


const dir='recall-1221/'
const copy=x=>JSON.parse(JSON.stringify(x))
const file=name=>new URL(dir+name,root)
const unique=a=>[...new Set(a)]
export function importSample(sample,paid) {
  assert(paid?.pin && hash(sample)===paid.pin,'旧样本与支付前冻结摘要不符')
  const {rows,raw,titles,issues}=sample
  const ids=rows.map(r=>r.i)
  assert.equal(unique(ids).length,ids.length,'候选编号重复')
  assert.equal(unique(rows.map(r=>urlKey(r.url))).length,rows.length,'来源重复')
  const urls=new Set(rows.map(r=>r.url))
  for (const list of [raw.items,titles]) {
    assert(list.every(d=>urls.has(d.url)) && unique(list.map(d=>d.url)).length===list.length,'未知或重复来源')
  }
  const input={raw,titles}
  return {input:structuredClone(input),inputHash:hash(input),rows,issues}
}

// 仅以当时的输入和协议命中原请求。重放副本只进入 mock 命名空间，不能成为新协议的付费凭据。
export function history(input,ledger,versions) {
  const entries=Object.fromEntries(Object.entries(ledger).filter(([,r])=>
    [input.raw.batch,input.raw.batch.slice(0,10)+'-recall-2'].includes(r.recognition?.batch)))
  const cost=Object.keys(entries).length?totals(entries,Date.parse(input.raw.items[0].checkedAt)):null
  const cache={}
  const index=new Map()
  for (const [id,r] of Object.entries(entries)) for (const d of r.recognition.documents) index.set(d.key,{id,r,d})
  const docs=new Map(input.raw.items.map(d=>[d.url,d]))
  const used=new Set()
  for (const row of input.titles) {
    const doc=docs.get(row.url)
    for (const stage of ['title','body']) {
      if (stage==='body' && !doc) continue
      const data=stage==='title'?{title:row.title,date:row.date??null}:bodyInput(doc)
      const key=(mode,v)=>hash([mode,articleKey(row.url),stage,hash(data),v.model,v.schema,v[stage]])
      let old=key('deepseek',versions),current=recognitionKey('mock',articleKey(row.url),stage,hash(data),protocol(),stage==='body'?doc:row)
      for (let i=0;i<(stage==='title'?1:2);i++) {
        const match=index.get(old)
        if (match) {
          const {id,r,d}=match
          assert(r.recognition.stage===stage && (!r.responseHash || hash(r.object??null)===r.responseHash))
          const item=cache[id]??=copy({...r,recognition:{...r.recognition,documents:[]}})
          item.recognition.documents.push({...d,key:current})
          used.add(id)
        }
        old=hash([old,versions.recheck])
        current=hash([current,protocol().recheck])
      }
    }
  }
  return {cache,cost,matched:used.size}
}

function pagesFor({raw},rows) {
  const pages=new Map()
  for (const doc of raw.items) {
    const path=file(rows.find(r=>r.url===doc.url).i+'.html')
    if (!existsSync(path)) continue
    const html=readFileSync(path,'utf8')
    const parsed=articleBody(html,{url:doc.url})
    if (parsed.title!==doc.title || parsed.date!==doc.date || parsed.body!==doc.body) continue
    pages.set(doc.url,html)
    doc.originalMetadata=true
    doc.lead=leadPhoto(html,doc)
    const layout=photoLayout(html,doc.url)
    if (layout) doc.photoDigest=layout.digest
  }
  return pages
}

export async function replay({input,rows},cache,probe,{settled=false,images,now=probe?.now}={}) {
  const {raw,titles}=input
  now??=Math.max(...raw.items.map(d=>Date.parse(d.checkedAt)))
  assert(raw.items.every(d=>shanghai(d.checkedAt)===shanghai(now)))
  const pages=pagesFor(input,rows)
  const lookup=url=>{
    if (!probe?.pages.has(url)) throw Error('缺少本轮实抓原文')
    return probe.pages.get(url)
  }
  const scope=unique(titles.map(t=>t.sourceId))
  const data={'ledger.json':cache,'deepseek.json':{collect:true,dailyCapMicros:0,recognition:{titles:scope,bodies:scope}}}
  const storage={read:(k,f)=>structuredClone(data[k]??f),save:(k,v)=>{
    assert.notEqual(k,'ledger.json')
    data[k]=copy(v)
  }}
  const offline=async url=>{
    if (!pages.has(url)) throw Error('未冻结网页')
    return pages.get(url)
  }
  let close
  const db=await database({after:f=>close=f})
  try {
    const rounds=[]
    for (const n of [1,2]) {
      const batch=shanghai(now)+'-isolated-'+n
      const before=await collectionSnapshot(db,now)
      const get=k=>data['daily/'+batch+'/'+k+'.json']
      const run=(mode,...args)=>execute(['--'+mode,'--batch',batch,...args],{
        clock:()=>now,storage,load:()=>before,delayMs:0,readArticle:offline,
        collect:async()=>({raw:{...raw,batch},titles,coverage:{complete:raw.items.length}}),
        images:images??(probe?{fetchHtml:lookup,imageDigest:url=>probe.photos.get(url),retries:0,delayMs:0}:{fetchHtml:offline,imageDigest:async()=>{throw Error('离线无图片字节')},retries:0,delayMs:0}),
        model:settled?{key:()=>{throw Error('只读已结算请求')}}:{send:async()=>{throw Error('禁止请求')}},activityWrite:{permissions:rights,db,atomic:true}})
      await run('scan','--managed','fixture')
      const report=await run('recognize')
      assert.equal(report.calls,0)
      await run('plan')
      const plan=get('change-plan')
      const applied=plan.executable?await run('apply-changes'):null
      const after=await collectionSnapshot(db,now)
      rounds.push({batch,plan,applied,after,recognition:get('recognition'),queue:get('recognition-queue'),
        admission:get('admission'),matches:get('matches'),covers:get('covers'),changes:get('changes')})
      if (!plan.executable) break
    }
    return rounds
  } finally {await close()}
}

export function readBack(round,rows) {
  if (!round?.applied) return []
  const {relations:r,items}=round.after
  return round.plan.operations.flatMap(op=>{
    const activity=r.collection_activities.find(a=>a.activity_key===op.target.activity_key)
    if (!activity) return []
    const id=activity.collab_id,main=items.find(x=>x.id===id)
    const links=r.collab_sources.filter(s=>s.collab_id===id)
    const sources=(op.sources.length?op.sources:[op.source]).map(s=>links.find(l=>l.source_id===s.source_id && l.fragment_id===s.fragment_id && l.original_url===s.original_url && isDeepStrictEqual(l.evidence,s.evidence)))
    if (!main || Object.entries(op.after.main).some(([k,v])=>!isDeepStrictEqual(main[k],v)) ||
        main.image_url!==(op.after.main.image_url??op.expected.main?.image_url??null) || !sources.length || !sources.every(Boolean)) return []
    const parties=r.collab_participants.filter(p=>p.collab_id===id).map(p=>p.original_name)
    if (op.after.participants?.length && !isDeepStrictEqual([...parties].sort(),op.after.participants.map(p=>p.name).sort())) return []
    return [{id,kind:op.kind,ids:unique(sources.map(s=>rows.find(x=>x.url===s.original_url)?.i)),parties,
      title:main.title,market:main.region,wave:activity.wave,theme:activity.theme,image:main.image_url,
      marketScopes:unique(sources.flatMap(s=>s.evidence.marketEvidence?.map(m=>m.scope)??[])),
      evidence:hash(sources.map(s=>[s.source_id,s.fragment_id,s.evidence])),
      sources:sources.map(s=>[s.original_url,s.fragment_id])}]
  })
}

export function reservation(items) {
  const amounts=items.map((doc,i)=>reserve(makeRequest('estimate','body',[{input:bodyInput(doc),docId:'d'+(i+1)}]).payload))
  return {documents:amounts.length,firstBodyMicros:amounts.reduce((a,b)=>a+b,0),peakMicros:Math.max(0,...amounts)}
}

const norm=s=>s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
export function score(labels,ops,verified={}) {
  const events=labels.filter(g=>g.positive)
  const hits=new Map(),wrong=[],merged=[],unclear=[]
  for (const op of ops) {
    const common=events.filter(g=>op.ids.length && op.ids.every(i=>g.members.includes(i)))
    const candidates=common.filter(g=>hash(g.name.split('×').map(norm).sort())===hash(op.parties.map(norm).sort()))
    const verdict=verified[hash(op)]
    const match=common.find(g=>hash(g)===verdict?.event && ['content','market','wave','parties'].every(k=>verdict[k]===true))
    const negative=op.ids.filter(i=>labels.some(g=>g.name==='-' && g.members.includes(i)))
    const known=op.ids.filter(i=>events.some(g=>g.members.includes(i)))
    if (negative.length && op.ids.length>1 || known.length>1 && !events.some(g=>known.every(i=>g.members.includes(i)))) merged.push(op.ids)
    if (!match) {
      if (negative.length) wrong.push(negative)
      else unclear.push({id:op.id,ids:op.ids,candidates:candidates.map(g=>g.name)})
      continue
    }
    if (!hits.has(match)) hits.set(match,[])
    hits.get(match).push(op.id)
  }
  return {total:events.length,hit:hits.size,recall:events.length?hits.size/events.length:null,
    events:events.map(g=>({...g,readback:hits.get(g)??[]})),missed:events.filter(g=>!hits.has(g)).map(g=>g.members),
    wrong,merged,unclear,duplicates:[...hits.values()].filter(a=>a.length>1)}
}

export function audit(output,labels,verified={}) {
  const {rows,issues,rounds}=output
  const round=rounds[0]
  const ops=readBack(round,rows)
  const result=score(labels,ops,verified)
  const follow=rounds[1]
  const added=ops.filter(o=>o.kind!=='append')
  const real=output.images==='public'
  const data=rows.map(({i,url,title})=>{
    const gs=labels.filter(g=>g.members.includes(i))
    const group=gs[0].positive?'应收':gs[0].name==='-'?'反例':'待核'
    const x=round?.recognition.items.find(t=>t.url===url)
    const q=round?.queue.filter(t=>t.url===url)??[]
    const body=x?.body
    const admission=round?.admission.items.filter(a=>(a.sourceUrl??a.base.url)===url)??[]
    const match=round?.matches.filter(m=>m.doc.url===url)??[]
    const plan=round?.plan.operations.filter(o=>o.sources.some(s=>s.original_url===url))??[]
    const covers=round?.covers.filter(c=>c.url===url)??[]
    const cover=real?covers[0]:null
    const readback=ops.filter(o=>o.ids.includes(i)).map(o=>o.id)
    const failure=issues[i] || (!x?'缺识别材料':body?.reason || (!readback.length &&
      (q.find(t=>t.reason)?.reason || round.admission.skipped.find(t=>t.url===url)?.reason ||
      match.flatMap(m=>m.needsReview).join('、') || round.plan.reason || '核对计划与回读')))
    return {i,url,title,group,original:issues[i]||x?.version||'缺材料',expected:gs.map(g=>g.name),
      titleStatus:x?.title.status,body:(x?.firstBody??body)?.status,recheck:x?.firstBody?(x.recheckAttempt??body).status:null,
      completed:['cached','recognized'].includes(body?.status) && !Object.keys(body.issues??{}).length,scenes:body?.results?.map(s=>[s.fragmentId,s.type,s.announcement,s.participants.map(p=>p.name)]),
      admission:admission.length,match:match.map(m=>[m.decision,m.target]),plan:plan.map(o=>o.kind),readback,
      isolated:body?.isolated,details:match.map(m=>({fragment:m.doc.fragmentId,reason:m.reason,review:m.needsReview})),
      images:covers.map(c=>({fragment:c.fragmentId,offered:real?c.offered:null,tested:real?c.tested:0,
        status:!real?'未实取':!c.attempted?'未尝试':c.cover?'已核归属':c.candidates.length?'归属待核':c.tested?'实取失败':'未发现候选',
        reason:real?c.reason:undefined,readback:ops.filter(o=>o.ids.includes(i)&&o.image===c.cover?.url).map(o=>o.id)})),
      cover:cover && {candidates:cover.candidates.length,failures:cover.failures,reason:cover.reason,selected:cover.cover?.url},
      disposition:readback.length?'已回读':!x||issues[i]?'原文缺口':body?.reason==='明确无关，无相反线索'?'标题排除':
        body?.results?.every(s=>s.type==='non_collab'||s.type==='rumor'||s.announcement==='withdrawn')?'正文排除':
        body?.status==='deferred'?'延期':body?.status==='failed'?'识别失败':'待核',
      firstIssue:x?.firstBody?.reason??failure??null,failure:failure||null,next:issues[i]?'重新核读':body?.resume||(!x?'恢复材料':failure?'复核证据与处理阶段':'核对场次及图像')}
  })
  const positive=data.filter(d=>d.group==='应收'),negative=data.filter(d=>d.group==='反例'),pending=data.filter(d=>d.group==='待核')
  const imageAudit=added.map(o=>{
    const reports=real?round.covers.filter(c=>o.sources.some(([url,f])=>url===c.url && (!c.fragmentId||f===c.fragmentId))):[]
    const tested=reports.reduce((n,c)=>n+(c.tested??0),0)
    const status=o.image?'带图':!real || !reports.some(c=>c.attempted)?'未尝试':reports.some(c=>c.candidates?.length)?'归属待核':
      reports.some(c=>c.failures?.length) || tested?'失败':'无候选'
    return {id:o.id,ids:o.ids,status,tested,reason:reports.map(c=>c.reason)}
  })
  const counts=(list,key)=>Object.fromEntries([...Map.groupBy(list,x=>x[key]??'缺记录')].map(([k,v])=>[k,v.length]))
  const summary={mode:output.mode,code:output.code,command:output.command,stages:Object.fromEntries(
    ['titleStatus','body','recheck','disposition'].map(k=>[k,counts(data,k)])),input:output.inputHash,labels:hash(labels),versions:output.versions,
    verified:hash(verified),cost:output.cost??null,matched:output.matched,rows:data.length,positive:positive.length,body:positive.filter(d=>d.completed).length,
    negative:negative.length,negativeStatus:counts(negative,'disposition'),positiveStatus:counts(positive,'disposition'),negativeExcluded:negative.filter(d=>d.disposition.endsWith('排除')).length,negativeCompleted:negative.filter(d=>d.completed).length,falsePositive:negative.filter(d=>d.readback.length).map(d=>d.i),
    pending:pending.length,plan:round?.plan.status,reason:round?.plan.reason,readback:ops.length,hit:result.hit,total:result.total,
    protocol:output.currentProtocol,reservation:output.reservation,created:added.length,appended:ops.length-added.length,
    actual:round?.applied?.writes,planned:round?.plan.operations.length,
    rerun:follow && {status:follow.plan.status,operations:follow.plan.operations.length,writes:follow.applied?.writes??null,
      unchanged:follow.after.digest===round.after.digest,skipped:follow.plan.skipped.length},
    images:real?'公开原稿与图片实测':'离线无实取',withImage:added.filter(o=>o.image).length,
    withoutImage:added.filter(o=>!o.image).length,
    imageAttempted:imageAudit.filter(i=>i.status!=='未尝试').length,imageStatus:counts(imageAudit,'status'),
    evidenceGaps:round?.plan.operations.length-ops.length||0,
    imageFailed:imageAudit.filter(i=>i.status==='失败').length,imageUnattempted:imageAudit.filter(i=>i.status==='未尝试').length,
    gapFilled:ops.filter(o=>o.kind==='append' && o.image && !round.plan.operations.find(p=>p.target.collab_id===o.id)?.expected.main?.image_url).length,
    pendingPublished:pending.filter(d=>d.readback.length).map(d=>d.i)}
  for (const event of result.events) event.candidates=event.members.map(i=>{
    const d=data.find(x=>x.i===i)
    return d
  })
  return {summary,data,negative,pending,ops,imageAudit,...result}
}

export function codeDigest() {
  return hash(['real-recall','recall-settled','recall-images','admission','discover','recognition','recognition-protocol',
    'entities','market','scheduling','store','activity-fixture','collection-migration','collection-snapshot','pipeline','activity-plan','collection-schema','ledger','intake','evidence','match-activity','daily','covers','select-photo','local-ocr','local-ocr.ps1','brand-proof','publishers','../src/cover.js','../src/gallery.js','../src/imgcheck.js','../src/account-platforms.js','../src/dicts.js','../src/collect.js','../sources.json','../test/deepseek-guide/model.mjs']
    .map(name=>hash(readFileSync(new URL(name.includes('.')?name:name+'.mjs',import.meta.url),'utf8'))))
}

async function main() {
  const [mode,id,previous]=process.argv.slice(2)
  assert(['replay','score'].includes(mode) && /^[a-z0-9_-]+$/i.test(id??'') && (!previous || /^[a-z0-9_-]+$/i.test(previous)),'replay|score <独立目录名> [上轮目录名]')
  const out='recall-78/'+id+'/'
  if (mode==='replay') {
    assert(!read(out+'frozen.json'),'请使用新目录或 score')
    const sample=read(dir+'sample.json'),paid=read(dir+'paid.json')
    const ledger=read('ledger.json',{}),versions=read(dir+'result/recognition.json')?.versions
    let output
    const imported=sample && paid && importSample(sample,paid)
    if (sample && paid && versions && Object.values(ledger).some(x=>x.recognition?.batch===sample.raw.batch || x.recognition?.batch===sample.raw.batch.slice(0,10)+'-recall-2')) {
      const {cache,cost,matched}=history(imported.input,ledger,versions)
      const rounds=await replay(imported,cache)
      output={mode:'historical-mock-pglite',inputHash:imported.inputHash,rows:imported.rows,issues:imported.issues,
        versions,currentProtocol:protocol(),reservation:reservation(imported.input.raw.items),images:'offline',cost,matched,rounds}
    } else output={mode:'missing',inputHash:imported?.inputHash,versions,rows:imported?.rows??Array.from({length:216},(_,i)=>({i:i+1})),issues:imported?.issues??{},rounds:[]}
    output.code=codeDigest()
    output.command='node.exe pilot/real-recall.mjs replay '+id
    save(out+'frozen.json',{digest:hash(output),output})
  }
  const {digest,output}=read(out+'frozen.json')
  assert.equal(hash(output),digest)
  const labels=groups(readFileSync(new URL('./recall-truth.txt',import.meta.url),'utf8').trim().split(/\r?\n/),output.rows.map(d=>d.i))
  const report=audit(output,labels,read(out+'verified.json',{}))
  report.summary.frozen=digest
  report.summary.scoreCode=codeDigest()
  report.summary.scoreCommand='node.exe pilot/real-recall.mjs score '+id+(previous?' '+previous:'')
  if (previous) {
    const prior=read('recall-78/'+previous+'/report.json')
    assert.equal(prior.summary.input,report.summary.input,'不能比较不同原稿')
    report.delta={previous,sameLabels:prior.summary.labels===report.summary.labels,
      improved:[],regressed:[]}
    for (const event of report.events) {
      const old=prior.events.find(e=>e.name===event.name && e.note===event.note && hash(e.members)===hash(event.members))
      if (old && !!old.readback.length!==!!event.readback.length)
        report.delta[event.readback.length?'improved':'regressed'].push(event.members)
    }
    report.delta.changes=Object.fromEntries(['body','negativeCompleted','readback','hit','withImage'].map(k=>[k,report.summary[k]-prior.summary[k]]))
    report.diff=report.data.flatMap(d=>{
      const was=prior.data.find(p=>p.i===d.i)
      const stage=v=>[v.body,v.recheck,v.failure,v.readback.length,v.images?.map(i=>i.status)]
      return was && hash(stage(was))!==hash(stage(d))?[{i:d.i,was:stage(was),now:stage(d),delta:d.readback.length-was.readback.length}]:[]
    })
  }
  for (const k of ['data','events','negative','pending','imageAudit']) {
    const rows=report[k]
    const header=unique(rows.flatMap(r=>Object.keys(r)))
    const cell=v=>'"'+(typeof v==='string'?v:JSON.stringify(v??'')).replace(/^[=+@-]/,m=>"'"+m).replaceAll('"','""')+'"'
    save(out+k+'.csv','\uFEFF'+[header,...rows.map(x=>header.map(k=>x[k]??''))].map(row=>row.map(cell).join(',')).join('\r\n'))
  }
  save(out+'report.json',report)
  console.log(JSON.stringify(report.summary))
}
if (process.argv[1]===fileURLToPath(import.meta.url)) await main()
