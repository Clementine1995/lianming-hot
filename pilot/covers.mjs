// 只对同批公开来源找图。绝不改变输入、模型账本、主表或已有管理员封面。
import { readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { fileURLToPath } from 'node:url'
import { articleGallery, coverMaterials } from '../src/cover.js'
import { publicImage,publicHtml,imageDigest } from '../src/imgcheck.js'
import { noticeCover } from './posters.mjs'
import { articleBody, leadPhoto } from './discover.mjs'
import { reportedRelease } from './admission.mjs'
import { hash, locked, read, save, shanghai } from './store.mjs'

const held=x=>x && (x.public===false || x.pending || x.ended || x.conflict || x.withdrawn ||
  x.dateConflict || x.dateWithdrawn || x.omit || x.state==='withheld')
const recent=(date,now)=>Date.parse(date)<=now && shanghai(date)===shanghai(now)

export async function prepareCovers(input,snapshot,now=Date.now(),options={}) {
  now=+new Date(now)
  if (!Array.isArray(input?.proposed) || !Array.isArray(input.items) || !Array.isArray(snapshot?.items) ||
      (!snapshot.local && (!snapshot.items.length || !Array.isArray(snapshot.details) || snapshot.detailsAvailable!==true)))
    throw Error('封面复核需要本批正文、拟新增队列及含撤回状态的快照')
  if (options.materials?.batch!=null && options.materials.batch!==input.batch) throw Error('封面材料与本批不符')
  if (options.materials?.checkedAt!=null && !recent(options.materials.checkedAt,now)) throw Error('封面材料已过期')
  const materials=coverMaterials(options.materials)
  const pool=structuredClone(input)
  const docs=Map.groupBy(pool.items,x=>x.url)
  const proposals=Map.groupBy(pool.proposed,x=>x.url)
  const known=new Map(snapshot.items.map(x=>[x.url,x]))
  const details=new Map((snapshot.details||[]).map(x=>[x.collab_id,x]))
  const results=[]
  const targets=new Set(proposals.keys())
  for (const [url,row] of known) {
    const papers=docs.get(url)
    const recheck=row.recheckCover || materials.get(url)?.recheckCover || papers?.some(x=>x.recheckCover)
    if (recheck || (!row.image_url && (papers || materials.has(url) || options.includeMissing===true))) targets.add(url)
  }
  // 公开网络模式始终实测。JSON 材料中的历史摘要没有实测权。
  const opts={now,offline:options.offline===true,fetchHtml:options.fetchHtml,imageDigest:options.imageDigest,
    retries:options.retries,delayMs:options.delayMs,digests:options.digests??options.materials?.digests}
  for (const url of targets) {
    const original=known.get(url),proposed=proposals.get(url)??[]
    const article=docs.get(url)??[]
    const row=original||proposed[0]
    const oldCover=proposed[0]?.cover
    for (const entry of proposed) entry.cover=null
    const item={url:publicImage(url)?url:null,id:original?.id??null,stage:original?'gap':'new',
      offline:opts.offline,cover:null,candidates:[],failures:[]}
    results.push(item)
    if (options.skipImages) { item.reason='本批跳过取图';continue }
    const doc=article[0],material=materials.get(url)
    if (!item.url) { item.reason='非公开主链接或含凭据'; continue }
    if (proposed.length>1 || article.some(x=>x.body!==doc.body || x.title!==doc.title || x.date!==doc.date) ||
        (doc && ((doc.title && row.title && doc.title!==row.title) ||
         (doc.date && row.pub_date && doc.date!==row.pub_date)))) {
      item.reason='同批主稿有冲突或重复'
      continue
    }
    if (held(row) || proposed.some(held) || article.some(held) ||
        original && held(details.get(original.id)) || row.end_date && row.end_date<shanghai(now)) {
      item.reason='待核、非公开、撤回或已结束'
      continue
    }
    const prior=oldCover?.article===url && oldCover.sameEvent===true?
      {...oldCover,images:[oldCover.url]}:undefined
    const source={url,existing:original?.image_url,official:row.official,
      html:doc?.html,reader:doc?.reader,officialCover:doc?.officialCover,
      coverReview:doc?.coverReview??prior,...material}
    const proof=!original && !material && !opts.offline && doc?.nativeReport && reportedRelease(row,article,now)
    let eligibleLead=false
    if (proof) {
      // 重新打开原文。仅同版官宣导语紧邻的同一张首图有资格参与推荐。
      try {
        source.html=await (opts.fetchHtml??publicHtml)(url)
        const fresh=articleBody(source.html,{url})
        if (fresh.title!==doc.title || fresh.date!==doc.date || fresh.body!==doc.body) {
          item.reason='官宣原文或日期已变，暂停新增'
          item.articleChanged=true
          row.conflict=true
          continue
        }
        eligibleLead=!!doc.lead && doc.body.startsWith(proof.quote) && leadPhoto(source.html,doc)===doc.lead
      } catch { item.reason='未能复核官宣导语和首图'; continue }
    }
    if (row.official?.kind==='publisher-card') {
      // 二次核对原公告、首张海报及列表配图。离线输入或人工材料不能替代自采凭据。
      if (original || material || !doc?.notice || opts.offline) { item.reason='公告图须在线复测'; continue }
      try {
        source.html=await (opts.fetchHtml??publicHtml)(url)
        source.officialCover=noticeCover(doc,row,source.html)
        if (!source.officialCover || await (opts.imageDigest??imageDigest)(doc.notice.images[0])!==doc.notice.first) {
          item.reason='公告正文或海报已变'; continue
        }
      } catch { item.reason='公告图复查失败'; continue }
    }
    const report=await articleGallery(source,opts)
    if (eligibleLead && !report.cover && !snapshot.items.some(x=>x.image_url===doc.lead)) {
      const lead=report.candidates.find(x=>x.kind==='article' && x.url===doc.lead)
      if (lead) {
        lead.sameEvent=true
        report.cover={url:lead.url,article:url,sameEvent:true,checkedAt:lead.checkedAt,sha256:lead.sha256,
          basis:'reported-lead'}
        report.reason=null
      }
    }
    // 官网页面正文和分享元数据必须指向同一张图，且媒体实测图字节完全相同。
    if (!original && !material && !opts.offline && !report.cover && doc?.pressImage &&
        row.official?.pressImage===doc.pressImage && report.candidates.length) {
      let digest
      try { digest=await (opts.imageDigest??imageDigest)(doc.pressImage) } catch { /* 保留媒体图待核 */ }
      if (!digest) report.failures.push('品牌官网配图复查失败')
      const match=digest && report.candidates.find(x=>x.kind==='article' && x.sha256===digest)
      if (match) {
        match.sameEvent=true
        report.cover={url:match.url,article:url,sameEvent:true,checkedAt:match.checkedAt,sha256:digest}
        report.reason=null
      }
    }
    const {candidates,cover,reason,failures}=report
    if (cover && opts.offline) cover.offline=true
    Object.assign(item,{candidates,cover,reason,failures})
    if (!original && cover) proposed[0].cover={...cover}
    if (original && cover) item.unchanged=original.image_url===cover.url
  }
  // 同图跨不同主稿不自动授予推荐，尤其避免门户共用默认图。
  const uses=Map.groupBy(results.filter(r=>r.cover),r=>r.cover.sha256)
  const shared=new Map()
  for (const item of results) for (const {sha256} of item.candidates)
    shared.set(sha256,(shared.get(sha256)??0)+1)
  for (const [digest,group] of uses) for (const item of group) {
    if (group.length===1 && !(item.cover.basis==='reported-lead' && shared.get(digest)>1)) continue
    item.cover=null
    item.reason='多篇候选封面内容相同，需核实归属'
    for (const row of proposals.get(item.url)??[]) row.cover=null
  }
  return {pool,results}
}

async function run() {
  const {values:{batch,materials:path,offline}}=parseArgs({options:{
    batch:{type:'string'},materials:{type:'string'},offline:{type:'boolean'}
  }})
  const now=Date.now()
  if (!/^\d{4}-\d\d-\d\d-[A-Za-z0-9_-]{1,40}$/.test(batch) || !batch.startsWith(shanghai(now)+'-'))
    throw Error('请指定当天 --batch')
  const folder='workbuddy/'+batch+'/'
  const input=read(folder+'pool.json'),snapshot=read(folder+'before.json')
  if (input?.batch!==batch || !recent(snapshot?.readAt,now)) throw Error('需要当日同批原稿和基线')
  const materials=path?JSON.parse(readFileSync(path,'utf8').replace(/^\uFEFF/,'')):undefined
  const {results}=await prepareCovers(input,snapshot,now,{materials,offline})
  if (shanghai(Date.now())!==shanghai(now)) throw Error('跨日，请重新核实')
  const report={batch,offline:!!offline,inputHash:hash(input),baseline:hash(snapshot),results}
  const file=folder+'covers-'+hash(report).slice(0,16)+'.json'
  save(file,report)
  console.log({batch,file:'pilot/local/'+file,offline:!!offline,targets:results.length,
    confirmed:results.filter(r=>r.cover).length,pending:results.filter(r=>!r.cover).length,cloudWrites:0})
}

if (fileURLToPath(import.meta.url)===process.argv[1]) {
  locked(run).catch(error=>{
    console.error(error instanceof SyntaxError?'输入 JSON 解析失败':error.code || error.message)
    process.exitCode=1
  })
}
