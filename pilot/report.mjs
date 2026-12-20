import { yuan } from './ledger.mjs'
import { markets, marketOrder } from './market.mjs'

const label = {cn:'国内联名',unknown:'地区待核',overseas:'海外联名'}

const usable = r => r.status==='候选' ? r.facts.filter(f=>!f.warning) : []
const has = (r,type) => usable(r).some(f=>type.test(f.type))
export function stats(rows) {
  const ok = rows.filter(r=>r.status==='候选')
  return { reports:rows.length, candidates:ok.length, unmatched:ok.filter(r=>r.kind==='未匹配').length,
    markets:Object.fromEntries(markets.map(k=>[k,ok.filter(r=>(r.market||'unknown')===k).length])),
    rules:ok.filter(r=>r.rules.length).length, model:ok.filter(r=>r.method!=='外部摘录与原文核对' && usable(r).some(f=>!f.literal)).length,
    excerpts:ok.filter(r=>r.method==='外部摘录与原文核对').length,
    byline:ok.filter(r=>r.method==='原文署名').length,
    pricedPath:ok.filter(r=>has(r,/^商品$/) && has(r,/^渠道$/) && has(r,/价$/)).length,
    product:ok.filter(r=>has(r,/^商品$/)).length, channel:ok.filter(r=>has(r,/^渠道$/)).length,
    price:ok.filter(r=>has(r,/价$/)).length, triplet:ok.filter(r=>has(r,/^商品$/) && has(r,/^渠道$/) && has(r,/^时间$/)).length }
}

const esc = s => String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const link = (url,text) => /^https:\/\//.test(url) ? '<a rel="noreferrer" href="'+esc(url)+'">'+esc(text)+' ↗</a>' : esc(text)
const details = (title,content) => content ? '<details><summary>'+esc(title)+'</summary>'+content+'</details>' : ''

function card(r) {
  const groups = new Map()
  for (const f of usable(r)) {
    const key = f.evidence.join(' ')
    if (!groups.has(key)) groups.set(key,new Set())
    const label = f.type==='赠品'?'购赠或套餐权益':f.type
    groups.get(key).add(label+(f.literal?' · 原文规则':''))
  }
  const blocked = r.facts.filter(f=>f.warning || r.status!=='候选')
  const gaps = ['商品','时间','渠道','售价','赠品'].filter(t=>!has(r,t==='售价'?/价$/:new RegExp(t)))
  return `<article><div class="line"><small>${esc(r.source)}　·　${r.date} 报道</small>
    <b>${esc(r.status)}${r.status==='候选'?'　/　'+r.kind:''}</b></div>
    <h3>${esc(r.names.join(' × ') || r.title)}</h3>
    ${r.dateNote ? '<small>'+esc(r.dateNote)+'</small><br>' : ''}
    ${link(r.url,r.title)} ${r.other?link(r.other,'对照另文'):''}
    <br><small>${esc(r.method)}　${r.feed==='jp'?'企业发布平台 · 身份待核':'媒体报道 · 待核一手出处'}</small>
    ${r.issuer?'<p>稿件发布者　'+esc(r.issuer)+'</p>':''}
    ${details('活动地区依据 · '+label[r.market],(r.marketEvidence||[]).map(t=>'<p>'+esc(t)+'</p>').join(''))}
    ${r.marketNote?'<p class="warn">'+esc(r.marketNote)+'</p>':''}
    ${r.warnings.map(w=>'<p class="warn">'+esc(w)+'</p>').join('')}
    ${(r.restrictions||[]).map(t=>'<p class="warn">范围提示　'+esc(t)+'</p>').join('')}
    ${[...groups].map(([t,labels])=>'<p><strong>'+esc([...labels].join(' · '))+'</strong>'+esc(t)+'</p>').join('')}
    ${r.status==='候选' && gaps.length ? '<small>尚无通过初筛的'+gaps.join('、')+'证据</small>':''}
    ${details('合作方依据及核读记录','<p>'+esc(r.evidence?.join(' '))+'</p><small>初见 '+r.firstSeen+'<br>核读 '+r.checked+'<br>版本 '+r.id+'</small>')}
    ${details('对照规则摘录 · 未纳入模型统计',r.rules.map(f=>'<p>'+esc(f.fields.join(' · '))+'　'+esc(f.text)+'</p>').join(''))}
    ${details('隔离和拒绝的提取结果',blocked.map(f=>'<p>'+esc(f.warning || r.status)+'　'+esc(f.type+' / '+f.subject)+'　'+esc(f.evidence.join(' '))+'</p>').join('')+r.rejected.map(e=>'<p>'+esc(e)+'</p>').join(''))}
    ${details('原文所列出处 · 未核对身份',(r.links||[]).map(u=>'<p>'+link(u,new URL(u).hostname)+'　'+esc(r.extra?.original?.url===u?r.extra.original.status:'未读取')+'</p>').join(''))}
    ${details('配图识别 · 需对照原图，不计入正文', (r.extra?.photos||[]).map(p=>'<p>'+link(p.url,'查看原图')+' '+esc(p.error||'')+'</p>'+p.quotes.map(([n,t])=>'<p>图段 '+n+'　'+esc(t)+'</p>').join('')).join(''))}
    </article>`
}

export function render({summary:s,batch,history,rows}) {
  const parts = [['窗口内新报道',s.reports],['合作候选',s.candidates],['有商品',s.product],['有渠道',s.channel],['有售价',s.price]]
  const ok = rows.filter(r=>r.status==='候选').sort((a,b)=>marketOrder(a,b) || b.date.localeCompare(a.date))
  const sections = markets.map(k=>{
    const items=ok.filter(r=>(r.market||'unknown')===k)
    return items.length ? '<h2 id="'+k+'">'+label[k]+'　'+items.length+'</h2>'+items.map(card).join('') : ''
  })
  const others = rows.filter(r=>r.status!=='候选')
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>联名速递 · 增量核对</title><style>
*{box-sizing:border-box}body{margin:0 auto;padding:40px 20px 70px;max-width:940px;background:#f6f5ef;color:#173c36;font:16px/1.75 system-ui,"Microsoft YaHei",sans-serif;overflow-wrap:anywhere}
h1,h2,h3,p{margin:.45em 0}h1{font-size:clamp(27px,5vw,40px);letter-spacing:-.04em}h2{margin:32px 0 12px;font-size:21px}h3{font-size:20px}a,summary{color:#126562;cursor:pointer;font-size:14px;text-underline-offset:4px}summary{padding:6px 0}details{margin-top:9px;border-top:1px solid #e0e5df}
article{background:#fff;padding:20px 25px;margin:0 0 16px;border-radius:16px;border:1px solid #dce4de}small{color:#556a67;font-size:13px}b,strong{font-size:13px;color:#0c6861}strong{display:inline-block;padding:1px 9px;background:#e5f4ee;border-radius:6px;margin-right:8px}
.line,header{display:flex;flex-wrap:wrap;justify-content:space-between;gap:4px}header{background:#123f39;color:#fff;padding:20px 28px;border-radius:18px;margin:22px 0 16px}header div{font-size:13px;color:#d0e4d9}em{display:block;color:#ffdb8f;font:600 32px/1.3 system-ui}.warn{color:#8c4106;background:#fff4df;padding:8px 12px;border-radius:8px}
@media(max-width:550px){body{padding:22px 14px}article,header{padding:16px}header div{width:30%;font-size:12px;margin:4px 0}em{font-size:26px}}
</style><main><b>联名速递　/　独立试运行　·　仅本地</b><h1>新增报道核对单</h1>
<small>${s.since} 至 ${s.today}　·　对照 ${s.baseline} 条记录及 ${s.urls} 个网址</small>
<header>${parts.map(([t,n])=>'<div><em>'+n+'</em>'+t+'</div>').join('')}</header>
<p>候选中有 ${s.unmatched} 篇未匹配到同题或同组合，${s.triplet} 篇同时提到商品、时间和渠道，${s.pricedPath} 篇同时提到商品、渠道和售价。按报道计数，同文出现三项仍需核对是否对应同一款。</p>
<small>商品包括套餐内容和周边。渠道按原文提及的获取入口计，不能据此判断现货。官方身份及适用范围待核。核读时间采用 UTC。累计模型 ${s.totals.paid} 次有用量，其中 ${s.totals.failed} 次输出无效，高峰估算 ¥${yuan(s.totals.estimate)}，预留 ¥${yuan(s.totals.reserved)}。</small>
${s.totals.daily?`<p>北京时间 ${esc(s.totals.daily.date)} · 高峰估算 ¥${yuan(s.totals.daily.estimate)}，逐次请求前预留合计 ¥${yuan(s.totals.daily.reserved)}，剩余预算 ¥${yuan(s.totals.daily.remaining)}。实扣以官方账单为准。</p>`:''}
${s.stopped?'<p class="warn">'+esc(s.stopped)+'</p>':''}
${batch?'<p>最近一轮　'+esc(Object.entries(batch.feeds).map(([name,n])=>name+' '+n).join(' · '))+'　未排入 '+batch.deferred+'　失败 '+batch.errors.length+'</p><small>本轮读到 '+batch.entries.length+' 篇，其余沿用窗口内历史记录。列表读取失败不能证明没有新增。单篇复读失败将暂停采用旧摘录。</small>'+batch.errors.map(e=>'<p class="warn">'+link(e.url,e.feed)+' '+esc(e.reason)+'</p>').join(''):''}
${details('历次扫描与模型用量',history.map(h=>'<p>'+esc(h.at+' '+h.mode+'　'+(h.first==null?'':'初见 '+h.first+' / 改文 '+h.changed+' / 未变 '+h.same+' / 失败 '+h.errors+'　')+'请求 '+h.calls+' / 缓存 '+h.cached)+'</p>').join(''))}
<p>按活动地区排序　${markets.filter(k=>s.markets[k]).map(k=>'<a href="#'+k+'">'+label[k]+' '+s.markets[k]+'</a>').join('　')}</p>
${sections.join('')}
<h2>其余报道　${others.length}</h2>${others.map(card).join('')}</main></html>`
}
