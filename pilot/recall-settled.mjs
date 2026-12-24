// 仅复用新版已结算请求。未命中保持延期，绝不调用模型、修改账本或连接生产库。
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {read,save,hash,root,shanghai} from './store.mjs'
import {totals} from './ledger.mjs'
import {codeDigest,importSample,replay,reservation} from './real-recall.mjs'
import {protocol} from './recognition-protocol.mjs'
import {platformFor} from '../src/account-platforms.js'
import {cleanBody} from '../src/article-text.js'
import {publicHtml} from '../src/imgcheck.js'
import {articleBody} from './discover.mjs'

const config=JSON.parse(readFileSync(new URL('../sources.json',import.meta.url)))
const sourceDir='recall-1221/'
export function sampleWithAccounts(accountRun) {
  const imported=importSample(read(sourceDir+'sample.json'),read(sourceDir+'paid.json'))
  if (!accountRun) return imported
  assert(/^[a-z0-9_-]+$/i.test(accountRun))
  const dir='recall-78/'+accountRun+'/'
  const accounts=read(dir+'results.json'),posts=read(sourceDir+'posts.json')
  const evidence=[]
  for (const doc of imported.input.raw.items) {
    const i=imported.rows.find(r=>r.url===doc.url).i
    const receipt=accounts[i]
    if (!receipt?.identity) continue
    const source=config.sources.find(s=>s.id===doc.sourceId)
    const platform=platformFor(source)
    const account=source.accounts.find(a=>a.id===doc.accountId)
    const list=read(dir+account.id+'.json')
    assert.equal(list.url,platform.profileUrl(account.id))
    const card=list.rows.find(t=>t.url===doc.url)
    assert(card && card.mediaDigest===doc.mediaDigest && card.accountId===account.id)
    const html=readFileSync(new URL(dir+i+'-post.html',root),'utf8').slice(0,-1)
    assert.equal(hash(html),receipt.digest)
    const post=platform.parsePost(html,{...posts[i].row,profile:card.profile},account)
    assert.equal(receipt.url,doc.url)
    assert.equal(cleanBody(post.body),doc.body)
    assert.equal(post.title,doc.title)
    assert.equal(post.date,doc.date)
    assert.deepEqual(post.identity,receipt.identity)
    assert([list.checkedAt,receipt.checkedAt].every(t=>shanghai(t)===shanghai(doc.checkedAt) && Date.parse(t)<=Date.now()))
    doc.identity=post.identity
    evidence.push({i,profile:list.digest,post:receipt.digest,checkedAt:receipt.checkedAt})
  }
  return {...imported,evidence}
}

async function main() {
  const [, ,id,accounts,flag]=process.argv
  assert(/^[a-z0-9_-]+$/i.test(id) && (!flag||flag==='--images'))
  const dir='recall-78/'+id+'/'
  assert(!read(dir+'frozen.json'))
  const sample=sampleWithAccounts(accounts==='-'?undefined:accounts)
  const {input,inputHash,rows,issues,evidence}=sample
  const ledger=read('ledger.json'),versions=protocol()
  const pages=new Map()
  const images=flag?{delayMs:300,retries:0,fetchHtml:async url=>{
    if(!pages.has(url)) pages.set(url,publicHtml(url).then(html=>{
      const d=input.raw.items.find(t=>t.url===url)
      assert(d)
      if(d.accountId) {
        const source=config.sources.find(s=>s.id===d.sourceId)
        const account=source.accounts.find(a=>a.id===d.accountId)
        const i=rows.find(r=>r.url===url).i
        const list=read('recall-78/'+accounts+'/'+account.id+'.json')
        const card=list.rows.find(t=>t.url===url)
        const post=platformFor(source).parsePost(html,{...read(sourceDir+'posts.json')[i].row,profile:card.profile},account)
        assert.deepEqual(post.identity,d.identity)
        assert(cleanBody(post.body)===d.body && post.title===d.title && post.date===d.date)
      } else {
        const parsed=articleBody(html,{url})
        assert(parsed.body===d.body && parsed.title===d.title && parsed.date===d.date)
      }
      return html
    }))
    return pages.get(url)
  }}:undefined
  const now=Date.now()
  if(flag) assert(input.raw.items.every(d=>shanghai(d.checkedAt)===shanghai(now)))
  const sourceHash=hash(input),code=codeDigest()
  const rounds=await replay(sample,ledger,undefined,{settled:true,images,now:flag?now:undefined})
  assert.equal(code,codeDigest())
  const used=new Set(rounds[0].recognition.items.flatMap(d=>[d.title,d.firstBody,d.body,d.recheckAttempt].map(t=>t?.requestId).filter(Boolean)))
  const entries=Object.fromEntries([...used].map(k=>[k,ledger[k]]))
  for (const receipt of Object.values(entries)) {
    assert(receipt.usage && receipt.settledAt && !receipt.error)
    if (receipt.recognition.stage==='body') assert.equal(receipt.responseHash,hash(receipt.object))
  }
  const output={mode:'deepseek-settled-pglite',inputHash,sourceHash,rows,issues,versions,currentProtocol:versions,
    reservation:reservation(input.raw.items),images:flag?'public':'offline',evidence,matched:used.size,
    cost:totals(entries,now),rounds,code,command:'node.exe pilot/recall-settled.mjs '+process.argv.slice(2).join(' ')}
  save(dir+'frozen.json',{digest:hash(output),output})
  console.log({used:used.size,accounts:evidence?.length,operations:rounds[0].plan.operations.length})
}
if(process.argv[1]===fileURLToPath(import.meta.url)) await main()
