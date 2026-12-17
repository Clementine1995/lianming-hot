import {info,detailLink,importFavorites} from './info.js'
import {calendar} from './calendar.js'
import {mergeHistory,needsRecheck,statusFor} from './status.js'

const $ = s => document.querySelector(s)
const main = $('main'), dialog = $('dialog'), search = $('input')
const esc = s => String(s ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;')
const paths = {
  bag:'M5 7h14l1 14H4L5 7z M9 9V6a3 3 0 0 1 6 0v3 M9 14l2 2 4-4',
  pin:'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0 M15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  发现:'M3 11 12 3l9 8v10h-6v-7H9v7H3z',
  关注:'m12 2 3 7 7 1-5 5 1 7-6-4-6 4 1-7-5-5 7-1z',
  上新日历:'M3 5h18v16H3zM7 3v4m10-4v4M3 10h18m-13 5h2m4 0h2',
  心愿单:'M12 21C-9 7 8-2 12 7c5-9 21 0 0 14Z',
  left:'M15 5l-7 7 7 7',right:'M9 5l7 7-7 7',close:'M5 5l14 14M19 5 5 19'
}
const icon = name => `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${paths[name]}"/></svg>`
const params = new URLSearchParams(location.search)
const localHost = ['localhost','127.0.0.1','[::1]'].includes(location.hostname)
const preview = localHost&&params.get('cloud')!=='1'&&!params.has('id')
async function readPreview(){
  const get = path=>fetch(path,{cache:'no-store',signal:AbortSignal.timeout(15000)}).then(r=>r.ok?r.json():null)
  const data = await get('../data/lianming.json')
  const snapshot = await get('../data/status-review.json').catch(()=>null)
  return {...data,items:mergeHistory(data.items,snapshot?.items||[]),cloudReadAt:snapshot?.cloudReadAt}
}
const data = preview?await readPreview():await (await import('./cloud.js')).readCloud()
const day = ()=>new Intl.DateTimeFormat('sv-SE').format(new Date())
let today=day()
const items = data.items.map((x,id)=>{
  const pending=needsRecheck(x)
  return {...x,id,...info(pending?{...x,guide:[]}:x),pending,status:statusFor(x,today)}
})
function notice(text){
  const p=document.createElement('p')
  p.textContent=text
  $('#notice').append(p)
}
if(!preview&&!data.detailsAvailable)notice('暂时只显示基础资料，部分攻略和核实日期不可用。')
const state={want:[],got:[],follow:[],importedFavs:[]}
let writable=true
function memoryOnly(){
  if(writable)notice('本次更改仅在当前页面有效，刷新后无法保留。')
  writable=false
}
function save(){
  if(!writable)return
  try{localStorage.setItem('guide.v1',JSON.stringify(state))}
  catch{memoryOnly()}
}
try{
  const stored=JSON.parse(localStorage.getItem('guide.v1')||'{}')
  for(const key of Object.keys(state)){
    if(stored[key]!==undefined&&!Array.isArray(stored[key]))throw new Error('收藏格式异常')
  }
  Object.assign(state,stored)
}catch{memoryOnly()}
if(!preview){
  try{
    const legacy=JSON.parse(localStorage.getItem('lianming.radar.v1'))
    if(importFavorites(state,legacy,items))save()
  }catch{if(writable)notice('旧版收藏暂未导入，原记录仍保留。')}
}
let page='发现', cat='全部', shelf='want', slide=0, latest=false, limit=24
const has = (key,x) => state[key].includes(key==='follow'?x.ip_name:x.url)
const file = x=> x.url.split('/').pop()
const picks = ['29117','29096','29131','29152','29081','29143','16.html','1796385872129289.html','29151','29100','28961','18.html','29055','28996','29178','29190','29194']
const curated = picks.map(f=>items.find(x=>file(x)===f && (f!=='18.html'||x.url.includes('/4927/')) && (f!=='16.html'||x.url.includes('/4893/')))).filter(Boolean)
const name = x=>x.brand && x.ip_name ? x.brand+' × '+x.ip_name : x.title
const admin = preview&&params.get('admin')==='1'
const localCover = x=>curated.includes(x)?'covers/'+file(x)+'.jpg':''
const failed = new Set()
const photos = x=>{
  const list=[...new Set([...(x.images||[]),x.image_url])].filter(url=>url&&!failed.has(url))
  if(!list.length && localCover(x) && !failed.has(localCover(x)))list.push(localCover(x))
  return list
}
const first = (x,list)=>list.includes(state.covers?.[x.url])?state.covers[x.url]:list[0]
function pic(x,hero=false){
  const list=photos(x)
  const local=localCover(x)
  const src=local&&!failed.has(local)&&(hero||(!x.images?.length&&!state.covers?.[x.url]))?local:first(x,list)
  return `<span class="photo" data-photo="${x.id}"><i aria-hidden="true">${esc(x.ip_name||x.brand)}</i>
    ${src?`<img loading="${hero?'eager':'lazy'}" referrerpolicy="no-referrer" src="${esc(src)}" alt="${esc(name(x))}">`:''}
    ${!hero&&list.length>1?`<span class="count">${list.length} 张</span>`:''}</span>`
}
document.addEventListener('load',e=>{
  const img=e.target
  if(img.matches?.('article img')){
    const ratio=img.naturalWidth/img.naturalHeight
    if(ratio<.72||ratio>1.55)img.classList.add('uncut')
  }
},true)
document.addEventListener('error',e=>{
  const img=e.target
  if(!img.matches?.('[data-photo] img,.gallery img'))return
  failed.add(img.getAttribute('src'))
  const x=items[img.closest('[data-photo]').dataset.photo]
  main.querySelectorAll(`[data-photo="${x.id}"]`).forEach(el=>el.outerHTML=pic(x,!!el.closest('.art')))
  if(dialog.open&&active===x)showPhoto()
},true)
const source = preview?'本地采集 '+data.collectedAt.slice(0,10)+(data.cloudReadAt?' · 云库快照 '+data.cloudReadAt.slice(0,10):' · 未加载云库快照'):'云端读取 '+new Date(data.readAt).toLocaleString('zh-CN')
$('footer').textContent = '联名速递　 /　 '+source+'　 /　 收藏与关注仅保存在此浏览器'
$('nav').innerHTML = ['发现','关注','上新日历','心愿单'].map(p=>`<button data-page="${p}">${icon(p)}${p}</button>`).join('')
const covers = [
  ['29194','和小狗<wbr>一起过冬','冬日穿搭，和毛孩子也能配一套。'],
  ['29117','今晚，<wbr>轻轻入梦','跟着彩虹熊，看看星空下的联名杯。'],
  ['29096','把童年<wbr>装进口袋','宝可梦 30 周年，经典精灵球变身手机壳。']
].map(([f,title,desc])=>({x:curated.find(x=>file(x)===f),title,desc})).filter(e=>e.x)
let editions = covers.filter(e=>!e.x.status.ended&&!e.x.status.old)
function cover(){
  const {x,title,desc}=editions[slide]
  return `<div class='spread'>
    <div class="deco" aria-hidden="true">
      <svg style="--s:40px;--c:var(--berry-hot);--r:-12deg;top:12%;left:0;animation-delay:-1s"><use href="#i-heart-fill"/></svg>
      <svg style="--s:34px;--c:var(--grape);--r:10deg;top:6%;right:0;animation-delay:-3s"><use href="#i-sparkle"/></svg>
      <svg style="--s:30px;--c:var(--amber);--r:8deg;bottom:11%;left:0;animation-delay:-5s"><use href="#i-star"/></svg>
      <svg style="--s:46px;--c:var(--matcha);--r:-8deg;bottom:6%;right:0;animation-delay:-2s"><use href="#i-flower"/></svg>
    </div>
    <section class="cover c${slide}">
    <button data-open="${x.id}" class="feature">
      <span class="art">${pic(x,true)}</span>
      <span class="copy"><b>✦　封面特辑　 /　 VOL. 0${slide+1}</b>
      <strong>${title}</strong><em>${esc(name(x))}</em>
      <span>${desc}</span><u>看联名详情　⟶</u></span>
    </button>
    <div class="turn"><button data-move="-1" aria-label="上一张">${icon('left')}</button>0${slide+1} / 0${editions.length}<button data-move="1" aria-label="下一张">${icon('right')}</button></div>
  </section></div>`
}
const categories=['全部','茶饮咖啡','谷子周边','潮玩毛绒','穿搭配饰','游戏联动','美食零食','数码装备','美妆个护','快闪主题店','生活好物','其他']
function render(change={}){
  main.classList.toggle('changing',Boolean(change.page||change.cat||change.move||change.shelf))
  const q=search.value.replace(/\s+/g,'').toLowerCase()
  document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('on',b.dataset.page===page))
  if(page==='上新日历'){
    main.replaceChildren(calendar(items,new Set(state.want),openDetail))
    return
  }
  const home=page==='发现', mine=page==='心愿单'
  let list=items.filter(x=>home || has(mine?shelf:'follow',x))
  if(home&&!q)list=list.filter(x=>!x.status.ended)
  if(q)list=list.filter(x=>[x.title,x.brand,x.ip_name,x.highlight,...x.categories,
    ...x.facts.flatMap(f=>[...f.fields,f.text])].some(s=>s?.toLowerCase().replace(/\s+/g,'').includes(q)))
  if(cat!=='全部')list=list.filter(x=>x.categories.includes(cat))
  const hero=home&&!q&&cat==='全部'&&editions.length
  if(latest)list.sort((a,b)=>(b.date||'').localeCompare(a.date||''))
  else if(home&&!q){
    const rank=x=>has('follow',x)?-1:curated.includes(x)?curated.indexOf(x):curated.length
    list.sort((a,b)=>Number(a.status.old)-Number(b.status.old) ||
      Number(has('follow',b))-Number(has('follow',a)) ||
      (a.status.next?.date||'9999').localeCompare(b.status.next?.date||'9999') ||
      rank(a)-rank(b) || (b.date||'').localeCompare(a.date||''))
    if(hero)list=list.filter(x=>x!==editions[slide].x)
  }
  const heading=q?'搜索结果':home?'联名发现':mine?'我的收藏':'我的关注'
  main.innerHTML=`${hero?cover():''}
    <div class="bar"><h1>${heading}</h1>
    ${home?`<button id="sort">⇅　${latest?'最新报道':'精选推荐'}</button>`:''}</div>
    ${mine?`<div class="tabs"><button data-shelf="want" class="${shelf==='want'?'on':''}">心愿单 · ${state.want.length}</button><button data-shelf="got" class="${shelf==='got'?'on':''}">已入手 · ${state.got.length}</button></div>`:''}
    ${home?`<div class="tabs">${categories.map(c=>`<button data-cat="${c}" class="${cat===c?'on':''}">${c}</button>`).join('')}</div>`:''}
    <div class="grid">${list.slice(0,limit).map(card).join('')}</div>
    ${!list.length?`<div class="empty">${home?'没有找到相关联名，换个关键词或分类试试':mine?'在联名详情里标记喜欢或已入手的好物':'在联名详情关注喜欢的 IP，就能在这里看到相关联名'}<button data-page="发现">去发现</button></div>`:''}
    ${list.length>limit?'<button id="more">继续逛逛 ↓</button>':''}`
  if(home) $('.tabs').scrollLeft=Math.max(0,$('.tabs .on').offsetLeft-60)
}
function card(x){
  const saved=has('want',x)
  const marker=x.status.ended?'已结束':x.status.next?.kind==='end'?(x.status.next.date===today?'今日结束':'即将结束'):x.status.next?'即将开始':x.status.old?'留意更新':'活动中'
  return `<article><button data-open="${x.id}">${pic(x)}
    <span class="card-rule" aria-hidden="true"></span><span class="card-stamp">${marker}</span>
    <strong>${esc(name(x))}</strong><small class="card-meta"><span class="${x.status.next?'soon':''}">${esc(x.status.text)}</span><i aria-hidden="true"></i><span>${esc(x.highlight||x.categories[0])}</span></small></button>
    <button class="heart" data-key="want" data-id="${x.id}" aria-pressed="${saved}" aria-label="${saved?'移出':'加入'}心愿单">${icon('心愿单')}</button></article>`
}
function timeline(x){
  const {timeline,events,old,next}=x.status
  const [a,b]=timeline
  const range=timeline.length===2&&events.length===2&&b.final&&a.kind==='start'&&a.scope===b.scope&&a.date<b.date
  const stamp=e=>`<div><small>${esc(e.label)}</small><time datetime="${e.date}">${e.date.slice(5).replace('-','.')}</time></div>`
  return `<div class="timeline">
    ${range?`<div class="pass">
      <div class="pass-title">${icon('上新日历')} 联名时间 <span>${a.date.slice(0,4)}${a.date.slice(0,4)!==b.date.slice(0,4)?' – '+b.date.slice(0,4):''}</span></div>
      <div class="pass-dates">${stamp(a)}<i></i>${stamp(b)}</div>
      <div class="pass-place">${icon('pin')}${esc(a.scope)}</div>
      ${[...new Set(events.map(e=>e.quote).filter(Boolean))].map(q=>`<details><summary>查看原文依据</summary><small>${esc(q)}</small></details>`).join('')}
    </div>`:`<b>联名时间</b>
    ${timeline.map((e,i)=>`<div class="moment ${e===next?'soon':''}" style="--i:${i}">
      <time>${esc(e.date)}</time><div>${esc(e.label)}${e.kind==='pending'?' · 报道待核':''}
      <small>${esc(e.scope)}</small>
      ${e.quote?`<details><summary>查看原文依据</summary><small>${esc(e.quote)}</small></details>`:''}</div></div>`).join('')}`}
    ${x.pending?'<small>原文有更新，时间与攻略待重新核实。</small>':''}
    ${!timeline.length&&x.date?`<div class="moment"><time>${esc(x.date)}</time>来源发布</div>`:''}
    ${!events.some(e=>e.kind==='end')?'<small>暂未查到结束时间</small>':''}
    ${old?'<small>信息发布较早，请留意后续公告。</small>':''}
    ${x.category!=='game'||/商品|赠品|周边|套餐/.test(x.title)||x.facts.some(f=>f.fields.includes('商品'))?'<small>商品和赠品库存请以实际渠道为准。</small>':''}
  </div>`
}
function guideDetails(x){
  return x.facts.map((f,i)=>`<div class="fact" style="--i:${i}"><div><b>${esc(f.fields.join(' · '))}</b><small>取自${esc(f.source)}</small></div>${esc(f.text)}</div>`).join('')
}
let active, current, startTouch
function showPhoto(step=0){
  const list=photos(active), gallery=dialog.querySelector('.gallery')
  const thumbs=dialog.querySelector('.thumbs')
  thumbs.replaceChildren()
  if(!list.length){
    dialog.classList.remove('viewer')
    $('#close').setAttribute('aria-label','关闭')
    gallery.innerHTML=pic(active)
    return
  }
  const index=(Math.max(0,list.indexOf(current))+step+list.length)%list.length
  current=list[index]
  if(list.length>1)thumbs.innerHTML=list.map((url,i)=>`<button data-thumb="${i}" aria-label="查看第 ${i+1} 张" aria-pressed="${i===index}"><img src="${esc(url)}" alt="" referrerpolicy="no-referrer"></button>`).join('')
  const focus=gallery.querySelector(':focus')
  gallery.innerHTML=`<button class="frame" aria-label="${dialog.classList.contains('viewer')?'返回详情':'放大查看完整图片'}">
    <img class="wash" draggable="false" referrerpolicy="no-referrer" src="${esc(current)}" alt="">
    <img class="poster" draggable="false" referrerpolicy="no-referrer" src="${esc(current)}" alt="${esc(name(active))} 第 ${index+1} 张">
  </button>
  ${list.length>1?`<button data-turn="-1" aria-label="上一张图片">${icon('left')}</button>
    <button data-turn="1" aria-label="下一张图片">${icon('right')}</button>
    <span class="count" aria-live="polite">${String(index+1).padStart(2,'0')} / ${String(list.length).padStart(2,'0')}</span>`:''}
  ${admin&&list.length>1?`<button id="pick" aria-pressed="${current===first(active,list)}">${current===first(active,list)?'当前本地封面':'设为本地封面'}</button>`:''}`
  if(focus){
    const selector=focus.dataset.turn?`[data-turn="${focus.dataset.turn}"]`:focus.id?'#pick':'.frame'
    ;(gallery.querySelector(selector)||$('.frame')).focus({preventScroll:true})
  }
}
function zoom(){
  const big=dialog.classList.toggle('viewer')
  $('#close').setAttribute('aria-label',big?'返回详情':'关闭')
  $('.frame').setAttribute('aria-label',big?'返回详情':'放大查看完整图片')
  dialog.scrollTop=0
}
function revealDetail(){
  const section=dialog.querySelector('.detail-content')
  if(!section)return
  const root=section.scrollHeight>section.clientHeight+4?section:dialog
  const blocks=[...section.children]
  blocks.forEach((el,i)=>{
    el.classList.add('reveal-block')
    el.style.setProperty('--reveal-i',i)
  })
  if(!('IntersectionObserver' in window)){
    blocks.forEach(el=>el.classList.add('revealed'))
    return
  }
  const observer=new IntersectionObserver(entries=>entries.forEach(entry=>{
    if(entry.isIntersecting){entry.target.classList.add('revealed');observer.unobserve(entry.target)}
  }),{root,threshold:.08})
  blocks.forEach(el=>observer.observe(el))
}
dialog.oncancel=e=>{
  if(dialog.classList.contains('viewer')){e.preventDefault();zoom()}
}
dialog.onkeydown=e=>{
  if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
    e.preventDefault()
    showPhoto(e.key==='ArrowRight'?1:-1)
  }
}
dialog.ontouchstart=e=>{
  startTouch=e.touches.length===1&&e.target.closest('.frame')?e.touches[0]:null
}
dialog.ontouchend=e=>{
  if(!startTouch)return
  const dx=e.changedTouches[0].clientX-startTouch.clientX
  const dy=e.changedTouches[0].clientY-startTouch.clientY
  if(Math.abs(dx)>Math.max(42,Math.abs(dy)*1.4))showPhoto(dx<0?1:-1)
  startTouch=null
}
function openDetail(x){
  if(!dialog.open){active=x;current=first(x,photos(x))}
  const toggle=(key,a,b)=>`<button data-key="${key}" data-id="${x.id}" aria-pressed="${has(key,x)}">${key==='follow'?'':icon(key==='want'?'心愿单':'bag')}${has(key,x)?b:a}</button>`
  dialog.innerHTML=`<button id="close" aria-label="关闭">${icon('close')}</button>
    <div class="gallery" data-photo="${x.id}"></div><section class="detail-content">
    <div class="detail-meta"><small>${esc(x.categories.join(' / '))}　·　${x.region==='overseas'?'海外':x.region==='cn'?'国内':'地区待核'}</small>
    ${x.ip_name?toggle('follow','＋ 关注 '+esc(x.ip_name),'✓ 已关注 '+esc(x.ip_name)):''}</div>
    <div class="detail-kicker"><span>${x.status.ended?'已结束':x.status.next?.kind==='end'?(x.status.next.date===today?'今日结束':'即将结束'):x.status.next?'下一波':'联名档案'}</span><small>${esc(x.categories[0]||'联名')}</small></div>
    <h2>${x.brand&&x.ip_name?esc(x.brand)+' <span>×</span> '+esc(x.ip_name):esc(x.title)}</h2>
    ${timeline(x)}
    ${guideDetails(x)}
    <div class="detail-source"><a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">${esc(x.source)} ↗</a>
    <small>${x.date?esc(x.date.replaceAll('-','.'))+' 报道':''}</small>
    ${!preview&&x.cloudId?'<button id="share">复制链接</button>':''}</div>
    ${x.image_source&&photos(x).length?`<a href="${esc(x.image_source)}" target="_blank" rel="noopener noreferrer">图片出处 ↗</a>`:''}<div class="thumbs"></div></section>
    <div class="actions">${toggle('want','加入心愿单','已加入心愿单')}${toggle('got','标记入手','已入手')}</div>`
  showPhoto()
  if(!dialog.open){dialog.showModal();dialog.scrollTop=0}
  revealDetail()
}
async function copyLink(button){
  const link=detailLink(location.href,active.cloudId)
  if(!link)return
  try{
    await navigator.clipboard.writeText(link)
    button.textContent='链接已复制'
  }catch{
    const field=document.createElement('input')
    field.readOnly=true
    field.value=link
    field.setAttribute('aria-label','长按或按 Ctrl+C 复制链接')
    button.replaceWith(field)
    field.select()
  }
}
dialog.onclose=()=>{
  const url=new URL(location.href)
  if(!url.searchParams.has('id'))return
  url.searchParams.delete('id')
  if(localHost)url.searchParams.set('cloud','1')
  history.replaceState(null,'',url)
}
dialog.onclick=e=>{if(e.target===dialog)$('#close').click()}
search.oninput=()=>{page='发现';cat='全部';limit=24;render();scrollTo(0,0)}
document.addEventListener('click',e=>{
  const b=e.target.closest('button')
  if(!b)return
  const d=b.dataset
  if(b.id==='share')return copyLink(b)
  if(b.id==='close')return dialog.classList.contains('viewer')?zoom():dialog.close()
  if(b.classList.contains('frame'))return zoom()
  if(d.turn)return showPhoto(Number(d.turn))
  if(d.thumb!==undefined){
    current=photos(active)[Number(d.thumb)]
    showPhoto()
    dialog.querySelector(`[data-thumb="${d.thumb}"]`)?.focus({preventScroll:true})
    return
  }
  if(b.id==='pick'&&admin){
    state.covers ||= {}
    state.covers[active.url]=current
    save()
    showPhoto()
    render()
    return
  }
  if(d.open)return openDetail(items[d.open])
  if(d.key){
    const x=items[d.id],k=d.key,val=k==='follow'?x.ip_name:x.url
    state[k]=has(k,x)?state[k].filter(v=>v!==val):[val,...state[k]]
    if(k==='got'&&has(k,x)) state.want=state.want.filter(v=>v!==x.url)
    if(k==='want'&&has(k,x)) state.got=state.got.filter(v=>v!==x.url)
    save()
    if(dialog.open)openDetail(x)
  }else if(d.page){
    page=d.page;search.value='';cat='全部';shelf='want';limit=24;scrollTo(0,0)
  }else if(d.cat){cat=d.cat;limit=24}
  else if(d.shelf)shelf=d.shelf
  else if(d.move)slide=(slide+Number(d.move)+editions.length)%editions.length
  else if(b.id==='more')limit+=24
  else if(b.id==='sort')latest=!latest
  else return
  render(d)
  if(d.key){
    const target=(dialog.open?dialog:main).querySelector('[data-key="'+d.key+'"][data-id="'+d.id+'"]')
    target?.focus({preventScroll:true})
    if(d.key==='want' && target?.getAttribute('aria-pressed')==='true')target.classList.add('just-saved')
  }
})
function refreshDay(){
  if(today===day())return
  today=day()
  for(const x of items)x.status=statusFor(x,today)
  editions=covers.filter(e=>!e.x.status.ended&&!e.x.status.old)
  slide=0
  render()
  if(dialog.open)openDetail(active)
}
setInterval(refreshDay,60000)
document.addEventListener('visibilitychange',refreshDay)
render()
if(params.has('id')){
  const match=items.find(x=>String(x.cloudId)===params.get('id'))
  if(match)openDetail(match)
  else notice('未找到分享的联名，请核对链接或搜索名称。')
}



