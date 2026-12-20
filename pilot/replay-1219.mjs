// 仅在保有原始抓取文件的本机使用。历史回放时间取快照与原文件写入时间，不能用作当天审签。
import {readFileSync, statSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {load} from 'cheerio'
import {index} from './store.mjs'
import {makeInput} from './intake.mjs'
import {processBatch} from './workbuddy.mjs'

const file=name=>new URL('../data/run-1219/'+name,import.meta.url)
const json=name=>JSON.parse(readFileSync(file(name),'utf8'))
export function replayInput(snapshot=json('../repair-1219/before.json')) {
  const batch='2026-12-19-replay'
  const rows=snapshot.items.filter(x=>x.id>=583 && x.id<=592)
  if (rows.length!==10) throw Error('缺少原批 10 条主记录')
  const raw=new Map()
  const add=(doc,name)=>raw.set(doc.url,{...doc,checkedAt:statSync(file(name)).mtime.toISOString()})
  for (const doc of Object.values(json('bodies.json'))) {
    let body=doc.body?.replace(/^0 分享至 用微信扫码二维码 分享至好友和朋友圈 /,'')
      .split(/ 特别声明：以上内容| \d+ \+1 微博 微信|相关商品漫画| 相关资讯 • /)[0]
    add({...doc,body,truncated:doc.body?.length===3000},'bodies.json')
  }
  for (const doc of json('sb-extract.json')) add(doc,'sb-'+doc.id+'.html')
  for (const row of rows) {
    const id=row.url.match(/\.gamersky\.com\/\w+\/\d{6}\/(\d+)\.shtml$/)?.[1]
    if (!id) continue
    const name='gs-'+id+'.html'
    const $=load(readFileSync(file(name),'utf8'))
    $('script,style,noscript').remove()
    const body=$('.Mid2L_con p').map((_,p)=>$(p).text().trim()).get().filter(Boolean).join('\n')
    add({url:row.url,title:row.title,body},name)
  }
  const items=Array.from(raw.values(),doc=>({...doc,date:rows.find(r=>r.url===doc.url)?.pub_date,
    unavailable:!!doc.error,public:!!doc.body}))
  const now=Date.parse(snapshot.readAt)
  const input=makeInput({batch,items,proposed:rows},snapshot,now)
  return {input,now,base:index(snapshot.items)}
}
if (process.argv[1]===fileURLToPath(import.meta.url)) {
  const {input,now,base}=replayInput()
  const {coverage,budget,counts}=await processBatch(input,{batch:input.batch,now,base,ledger:{}})
  console.table(coverage.results.map(({id,status,reason})=>({id,result:reason||status})))
  console.log({targets:coverage.targets,selected:coverage.selected,rate:coverage.rate,calls:budget.calls,counts})
}
