import {info} from './info.js'
import {calendar} from './calendar.js'

const $ = s => document.querySelector(s)
const main = $('main'), dialog = $('dialog'), search = $('input')
const esc = s => String(s ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;')
const paths = {
  发现:'M3 11 12 3l9 8v10h-6v-7H9v7H3z',
  关注:'m12 2 3 7 7 1-5 5 1 7-6-4-6 4 1-7-5-5 7-1z',
  上新日历:'M3 5h18v16H3zM7 3v4m10-4v4M3 10h18m-13 5h2m4 0h2',
  心愿单:'M12 21C-9 7 8-2 12 7c5-9 21 0 0 14Z',
  left:'M15 5l-7 7 7 7',right:'M9 5l7 7-7 7',close:'M5 5l14 14M19 5 5 19'
}
const icon = name => `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${paths[name]}"/></svg>`
const data = await fetch('../data/lianming.json').then(r=>r.json())
const items = data.items.map((x,id)=>({...x,id,...info(x)}))
const state = JSON.parse(localStorage.getItem('guide.v1') || '{"want":[],"got":[],"follow":[]}')
let page='发现', cat='全部', shelf='want', slide=0, latest=false, limit=24
const has = (key,x) => state[key].includes(key==='follow'?x.ip_name:x.url)
const file = x=> x.url.split('/').pop()
const picks = ['29117','29096','29131','29152','29081','29143','16.html','1796385872129289.html','29151','29100','28961','18.html','29055','28996','29178','29190','29194']
const curated = picks.map(f=>items.find(x=>file(x)===f && (f!=='18.html'||x.url.includes('/4927/')) && (f!=='16.html'||x.url.includes('/4893/')))).filter(Boolean)
const name = x=>x.brand && x.ip_name ? x.brand+' × '+x.ip_name : x.title
const photo = x=>curated.includes(x)?'covers/'+file(x)+'.jpg':x.image_url
const pic = x=>`<span class="photo"><i aria-hidden="true">${esc(x.ip_name||x.brand)}</i>${photo(x)?`<img loading="lazy" referrerpolicy="no-referrer" src="${esc(photo(x))}" alt="${esc(name(x))}">`:''}</span>`
document.addEventListener('error',e=>{if(e.target.tagName==='IMG')e.target.remove()},true)
$('footer').textContent = '联名速递　 /　 本地预览 · 数据截至 '+data.collectedAt.slice(0,10)+'　 /　 收藏与关注仅保存在此浏览器'
$('nav').innerHTML = ['发现','关注','上新日历','心愿单'].map(p=>`<button data-page="${p}">${icon(p)}${p}</button>`).join('')
const editions = [
  ['29194','和小狗<wbr>一起过冬','冬日穿搭，和毛孩子也能配一套。'],
  ['29117','今晚，<wbr>轻轻入梦','跟着彩虹熊，看看星空下的联名杯。'],
  ['29096','把童年<wbr>装进口袋','宝可梦 30 周年，经典精灵球变身手机壳。']
].map(([f,title,desc])=>({x:curated.find(x=>file(x)===f),title,desc})).filter(e=>e.x)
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
      <span class="art">${pic(x)}</span>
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
  if(q)list=list.filter(x=>[x.title,x.brand,x.ip_name,x.highlight,...x.categories,
    ...x.facts.flatMap(f=>[...f.fields,f.text])].some(s=>s?.toLowerCase().replace(/\s+/g,'').includes(q)))
  if(cat!=='全部')list=list.filter(x=>x.categories.includes(cat))
  const hero=home&&!q&&cat==='全部'&&editions.length
  if(latest)list.sort((a,b)=>(b.date||'').localeCompare(a.date||''))
  else if(home&&!q){
    const rank=x=>has('follow',x)?-1:curated.includes(x)?curated.indexOf(x):curated.length
    list.sort((a,b)=>rank(a)-rank(b))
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
  return `<article><button data-open="${x.id}">${pic(x)}
    <strong>${esc(name(x))}</strong><small>${esc(x.highlight||x.categories[0])} · ${x.date?x.date.slice(5).replace('-','.')+' 报道':esc(x.source)}</small></button>
    <button class="heart" data-key="want" data-id="${x.id}" aria-pressed="${saved}" aria-label="${saved?'移出':'加入'}心愿单">${icon('心愿单')}</button></article>`
}
function guideDetails(x){
  return x.facts.map(f=>`<div class="fact"><div><b>${esc(f.fields.join(' · '))}</b><small>取自${esc(f.source)}</small></div>${esc(f.text)}</div>`).join('')
}
function openDetail(x){
  const toggle=(key,a,b)=>`<button data-key="${key}" data-id="${x.id}" aria-pressed="${has(key,x)}">${has(key,x)?b:a}</button>`
  dialog.innerHTML=`<button id="close" aria-label="关闭">${icon('close')}</button>
    ${pic(x)}<section><small>${esc(x.categories.join(' / '))}　·　${x.region==='overseas'?'海外':'国内'}</small>
    <h2>${esc(name(x))}</h2>
    ${x.ip_name?toggle('follow','＋ 关注 '+esc(x.ip_name),'✓ 已关注 '+esc(x.ip_name)):''}
    ${guideDetails(x)}
    ${x.start_date&&!/推断|下界/.test(x.date_source)?'<p>开始　'+esc(x.start_date)+'</p>':''}
    ${x.end_date?'<p>结束　'+esc(x.end_date)+'</p>':''}
    <a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">${esc(x.date)} 报道 · ${esc(x.source)} ↗</a></section>
    <div class="actions">${toggle('want','♡ 加入心愿单','♥ 已加入心愿单')}${toggle('got','标记入手','✓ 已入手')}</div>`
  if(!dialog.open){dialog.showModal();dialog.scrollTop=0}
}
dialog.onclick=e=>{if(e.target===dialog) dialog.close()}
search.oninput=()=>{page='发现';cat='全部';limit=24;render();scrollTo(0,0)}
document.addEventListener('click',e=>{
  const b=e.target.closest('button')
  if(!b)return
  const d=b.dataset
  if(b.id==='close')return dialog.close()
  if(d.open)return openDetail(items[d.open])
  if(d.key){
    const x=items[d.id],k=d.key,val=k==='follow'?x.ip_name:x.url
    state[k]=has(k,x)?state[k].filter(v=>v!==val):[val,...state[k]]
    if(k==='got'&&has(k,x)) state.want=state.want.filter(v=>v!==x.url)
    if(k==='want'&&has(k,x)) state.got=state.got.filter(v=>v!==x.url)
    localStorage.setItem('guide.v1',JSON.stringify(state))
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
render()



