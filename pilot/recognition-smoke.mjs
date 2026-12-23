// 仅供单独授权的合成联调。固定一篇，不接收外部文件、候选队列或待补稿件。
import {locked,read,shanghai} from './store.mjs'
import {loadLedger,totals} from './ledger.mjs'
import {recognize} from './recognition.mjs'
import {bindResult,sentences} from './recognition-protocol.mjs'

const replay=process.argv[2]==='--replay'
if (process.argv.length!==3 || !replay && process.argv[2]!=='--confirm-paid-synthetic')
  throw Error('需单独授权合成联调，最多两次模型调用')
await locked(async()=>{
  const ledger=loadLedger(!replay)
  const checkedAt=new Date().toISOString()
  const batch=shanghai(checkedAt)+'-b3-synthetic'
  const sourceId='socialbeta-index'
  const title={sourceId,url:'https://socialbeta.com/campaign/90000000000000',date:'2026-12-22',
    title:'汀兰茶铺与《纸星邮局》的联名陶瓷杯调整发售时间'}
  const body='汀兰茶铺今日官宣携手《纸星邮局》推出联名陶瓷杯。该款陶瓷杯原定2026年12月23日开售，现改为2026年12月26日在上海门店开售，单价39元，每人限购1个。会员系统于2026年12月21日上线。'
  const raw={batch,items:[{...title,body,public:true,checkedAt}]}
  if (replay) {
    // 只回放当时两份合成响应，既不读密钥也不经发送器。修改后的提示词效果须另行验证。
    const records=Object.values(ledger).filter(r=>r.recognition?.batch==='2026-12-22-b3-synthetic')
    if (records.length!==2) throw Error('本机缺少原始联调回执')
    for (const r of records) {
      const {stage,documents:[{key,docId}]}=r.recognition
      const input={title:title.title,date:title.date}
      if (stage==='body') input.sentences=sentences(body).map((s,i)=>[i+1,s])
      console.log(JSON.stringify({stage,usage:r.usage,check:bindResult(r,{key,docId,stage,input})}))
    }
    return
  }
  const config={collect:true,...read('deepseek.json',{}),recognition:{titles:[sourceId],bodies:[sourceId]}}
  const {summary,items}=await recognize({raw,titles:[title],ledger,config,maxCalls:2,
    read:async()=>{throw Error('禁止读取网站')}})
  const {daily,pending}=totals(ledger,Date.now(),config)
  console.log(JSON.stringify({batch,summary,items,daily,pending},null,2))
  if (!items[0]?.body.results || summary.stopped) process.exitCode=2
})
