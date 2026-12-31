import {info,cardCaption,detailLink,importFavorites,buyingGuide,placeholderIp,drawStamp,guideLabel,availablePhotos} from './info.js'
import {feedItems,inCategory,pageSize,mainPages,feedTabs,publicationIssue,coverEditions,featureArt,greetingFor} from './feed.js'
import {readCloud,useLocalPreview} from './cloud.js'
import {calendar} from './calendar.js'
import {mergeHistory,needsRecheck,statusFor,verifiedAdditions} from './status.js'
import {applyDateEvidence,applyGuideEvidence} from './date-evidence.js'
import {buildInterest,recommendations} from './interest.js'
import {applyCampaigns} from './campaigns.js'
import {applyCalendarEvidence} from './calendar-evidence.js'
import {collapseReports,reviewedLocalCover} from './quality.js'
import {mediaUrl,picks} from './media.js'

const $ = s => document.querySelector(s)
const main = $('main'), dialog = $('dialog'), search = $('input')
const esc = s => String(s ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;')
const paths = {
  bag:'M5 7h14l1 14H4L5 7z M9 9V6a3 3 0 0 1 6 0v3 M9 14l2 2 4-4',
  pin:'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0 M15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  发现:'M3 11 12 3l9 8v10h-6v-7H9v7H3z',
  关注:'m12 2 3 7 7 1-5 5 1 7-6-4-6 4 1-7-5-5 7-1z',
  上新日历:'M3 5h18v16H3zM7 3v4m10-4v4M3 10h18m-13 5h2m4 0h2',
  心愿单:'M12 21C10.7 21 2 14.8 2 9.1C2 3.1 9 1.9 12 6.7C15 1.9 22 3.1 22 9.1C22 14.8 13.3 21 12 21Z',
  mail:'M2 5h20v15H2z M3 7l9 7 9-7',
  arrow:'M2 12h20m-7-7 7 7-7 7',
  left:'M15 5l-7 7 7 7',right:'M9 5l7 7-7 7',close:'M5 5l14 14M19 5 5 19'
}
const icon = name => `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${paths[name]}"/></svg>`
const envelope = `<svg class="envelope" aria-hidden="true" viewBox="0 0 56 45">
  <rect x="4" y="9" width="48" height="31" fill="#fffefa" rx="4"/>
  <path d="M5 12L27 28L51 12M6 38L21 24M35 24L50 38"/>
  <path fill="#ffcc47" d="M28 31C13 22 24 15 28 21C33 15 43 22 28 31Z"/></svg>`
const params = new URLSearchParams(location.search)
const localHost = ['localhost','127.0.0.1','[::1]'].includes(location.hostname)
const preview = useLocalPreview(localHost,params)
async function readPreview(){
  const get = path=>fetch(path,{cache:'no-store',signal:AbortSignal.timeout(15000)}).then(r=>r.ok?r.json():null)
  if(params.has('pilot'))return get('../data/pilot.json?view='+encodeURIComponent(params.get('pilot')||'all'))
  const data = await get('../data/lianming.json')
  const snapshot = await get('../data/status-review.json').catch(()=>null)
  const rows=mergeHistory(data.items,snapshot?.items||[])
  const dated=applyDateEvidence([...rows,...verifiedAdditions(rows)])
  const reviewed=applyGuideEvidence(dated,{reviewed:!!data.replayGuide})
  return {...data,items:applyCampaigns(reviewed)}
}
const rawData = preview?await readPreview():await readCloud()
// 日历白名单只补公开核验节点。它不进入首页推荐，也不覆盖云端撤回状态。
const pilot=preview&&rawData.pilot
const data = {...rawData,items:applyCalendarEvidence(rawData.items,{preview,pilot,detailsAvailable:rawData.detailsAvailable})}
const day = ()=>new Intl.DateTimeFormat('sv-SE').format(new Date())
let today=day(), greeting=greetingFor()
const records = data.items.map((x,id)=>{
  if(placeholderIp(x.ip_name))x={...x,ip_name:''}
  const pending=x.pending===true||needsRecheck(x)
  return {...x,id,...info({...x,pending}),pending,status:statusFor(x,today)}
})
// 保留原数组下标用于图片、收藏和抽屉，公开入口共用同一份有效记录。
const items=pilot?records:records.filter(x=>!publicationIssue(x))

function notice(text){
  const p=document.createElement('p')
  p.textContent=text
  $('#notice').append(p)
}
if(!preview&&!data.detailsAvailable)notice('暂时只显示基础资料，部分攻略和核实日期不可用。')
const unrated=!pilot&&items.every(x=>x.tier==null)
if(pilot){
  document.title='联名速递 · 本地增量核对'
  document.body.classList.add('pilot')
  const {candidates,unmatched,compare,ready,paused}=pilot.counts
  notice('本地核对 · 尚未发布　另有 '+paused+' 篇暂停展示')
  const links=[['all','全部',candidates],['new','未匹配',unmatched],['compare','关联待比',compare],['ready','已审',ready]]
  $('#notice').insertAdjacentHTML('beforeend','<div class="tabs">'+links.map(([key,label,n])=>
    `<a href="?pilot=${key}" ${pilot.view===key?'aria-current="page"':''}>${label} ${n}</a>`).join('')+
    '<a href="./">原站预览 ↗</a></div>')
}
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
const requestedDay=params.get('calendar')
const calendarDay=!pilot && !params.has('id') && /^20\d\d-\d\d-\d\d$/.test(requestedDay) &&
  Number.isFinite(Date.parse(requestedDay)) && new Date(requestedDay).toISOString().startsWith(requestedDay) ? requestedDay : null
const defaultTab=unrated?'最新':'推荐'
let page=calendarDay?'上新日历':'发现', tab=defaultTab, shelf='want', slide=0, limit=pageSize
const has = (key,x) => state[key].includes(key==='follow'?x.ip_name:x.url)
const file = x=> x.url.split('/').pop()
const curated = picks.map(f=>items.find(x=>!x.calendarOnly&&file(x)===f && (f!=='18.html'||x.url.includes('/4927/')) && (f!=='16.html'||x.url.includes('/4893/')))).filter(Boolean)
// 仅对同一篇报道使用选编标题与短句，不改变采集、核验或收藏键。
const selections = [
  ['https://socialbeta.com/campaign/29117','茶饮甜点','霸王茶姬 × Care Bears','爱心小熊的甜梦',{
    有什么:'滴胶贴纸、金属冰箱贴盲袋等',怎么领:'点指定轻因套餐，赠对应周边',加价购:'零钱包、毛绒小本',去哪找:'部分主题店有冰箱贴专属套餐',时间:'11 月 27 日公布联名企划'
  }],
  ['https://socialbeta.com/campaign/29201','数码装备','Hello Kitty × CASETiFY','粉色蝴蝶结手机配件',{
    有什么:'硅胶、仿水钻和镜面手机壳',配件:'水钻挂饰、金属斜挎链'
  }],
  ['https://socialbeta.com/campaign/29123','茶饮甜点','星巴克 × 宝可梦','皮卡丘的咖啡时间'],
  ['https://socialbeta.com/campaign/29012','美妆个护','润培 × Pingu','企鹅家族雪礼季',{
    有什么:'护手霜、身体油霜、香氛护衣喷雾',套盒:'四款香氛套盒'
  }],
  ['https://www.scla.com.cn/Cn/Index/pageView/catid/18/id/4893/ip/16.html','茶饮甜点','沪上阿姨 × 初音未来','初音未来茶饮联动'],
  ['https://socialbeta.com/campaign/29152','穿搭配件','DW × 小羊肖恩','「咩都顺利」腕表与饰品',{
    有什么:'三款腕表、吊坠项链和手链',周边:'手机链、贴纸和小羊雪莉公仔'
  }],
  ['https://socialbeta.com/campaign/29096','数码装备','CASETiFY × 宝可梦','30 周年手机壳',{
    有什么:'冒险摇摇乐手机壳，晃动时宝可梦和精灵球会跟着跑',开售日:'12 月 1 日起陆续发售',去哪买:'CASETiFY 各官方渠道',优先登记:'品牌官网、微信小程序官方商城'
  }],
  ['https://www.scla.com.cn/Cn/Index/pageView/catid/18/id/4910/ip/13.html','潮玩毛绒','哔哩哔哩 × EVA','2.5D 毛绒玩偶'],
  ['https://socialbeta.com/campaign/29131','茶饮甜点','喜茶 × 智力有限设计工作室','杯子上的日常小表情',{
    有什么:'贴纸、冰箱贴、斜挎包等',怎么买:'喜茶 GO 上线，部分周边随指定饮品套餐提供',去哪找:'陶瓷杯和充棉包袋在指定门店发售',时间:'11 月 28 日起全国门店换限定包装'
  }],
  ['https://socialbeta.com/campaign/29217','茶饮甜点','爷爷不泡茶 × 以闪亮之名','「莓」遇新章',{
    有什么:'三款草莓限定饮品',周边:'撕拉徽章盲袋、立体造景贴纸、托特包、捕梦网挂件',去哪找:'全国 276 家主题门店',时间:'12 月 4 日开启限时联名'
  }],
  ['https://www.chinanews.com/sh/2026/12-12/10747477.shtml','茶饮甜点','哈尔滨冰雪大世界 × 迪士尼','冰雪奇缘主题雪糕'],
  ['https://www.scla.com.cn/Cn/Index/pageView/catid/18/id/4890/ip/16.html','生活好物','vinlaa × 初音未来','和 Miku 赴一场次元之约'],
  ['https://socialbeta.com/campaign/29230','穿搭配件','BAPE × LISA','粉色迷彩联名系列',{有什么:'BABY LISA 及联名图案印花服饰'}],
  ['https://socialbeta.com/campaign/29055','茶饮甜点','爷爷不泡茶 × 葫芦兄弟','葫芦兄弟喊你来救爷爷',{
    有什么:'能滑动的金属冰箱贴、紫葫芦毛绒挂件和迷你吧唧盲袋',怎么领:'购买指定联名套餐',款式:'迷你吧唧共七款，随机出款'
  }],
  ['https://socialbeta.com/campaign/29114','茶饮甜点','好利来 × 史努比','冬雪圣诞篇',{
    有什么:'限定甜品、专属手提袋、圣诞贴纸',怎么领:'任意联名产品每买一件送一张贴纸'
  }],
  ['https://socialbeta.com/campaign/29135','美妆个护','毕生之研 × 海绵宝宝','联名润唇系列',{
    派大星:'海盐草莓味变色唇膏',海绵宝宝:'海盐菠萝味淡纹唇膏',礼盒:'路人鱼盲盒头套、手持镜、贴纸和菠萝屋造型手提袋'
  }],
  ['https://socialbeta.com/campaign/29052','茶饮甜点','喜茶 × 人美社','把「童画」出成书',{
    有什么:'公益绘本《去秋游》和「未来的童画」主题周边',去哪找:'全国门店',时间:'11 月 20 日上线'
  }],
]
const recommended = []
for (const [url,category,title,caption,note] of selections) {
  const x=items.find(item=>item.url===url)
  if(!x||x.pending)continue
  x.caption=caption
  if(x.facts.length)x.note=note
  x.displayName=title
  x.categories=[category,...x.categories.filter(c=>c!==category && c!=='其他')]
  recommended.push(x)
}
const name = x=>x.displayName || (x.brand && x.ip_name ? x.brand+' × '+x.ip_name : x.title)
const admin = preview&&params.get('admin')==='1'
const localCover = x=>{
  const reviewed=reviewedLocalCover(x)
  return reviewed?mediaUrl(reviewed):curated.includes(x)?mediaUrl('covers/'+file(x)+'.jpg'):''
}
const failed = new Set()
const photos = x=>{
  const local=localCover(x)
  if (x.reviewedCover && local && !failed.has(local)) return [local]
  const list=availablePhotos(x,failed,local)
  const art=featureArt(x)
  if (!art) return list
  const cover=mediaUrl('covers/feature-'+art.id+'.jpg')
  // 本地封面替换同一张外链，不重复计图。加载失败则退回源图集。
  return failed.has(cover) ? list : [cover,...list.filter(url=>url!==art.image)]
}
const hasPhoto = x=>photos(x).length>0
const first = (x,list)=>list.includes(state.covers?.[x.url])?state.covers[x.url]:list[0]
function pic(x,hero=false){
  const list=photos(x)
  const local=localCover(x)
  const src=local&&!failed.has(local)&&(reviewedLocalCover(x)||hero||(!state.covers?.[x.url]&&(!x.images?.length||x.caption)))?local:first(x,list)
  return `<span class="photo" data-photo="${x.id}"><i aria-hidden="true">${esc(x.stamp||x.ip_name||x.brand)}</i>
    ${src?`<img loading="${hero?'eager':'lazy'}" referrerpolicy="no-referrer" src="${esc(src)}" alt="${esc(name(x))}">`:''}
    ${!hero&&list.length>1?`<span class="count">${list.length} 张</span>`:''}</span>`
}
document.addEventListener('error',e=>{
  const img=e.target
  if(img.matches?.('.postage img')) {
    const fallback=mediaUrl('courier.png')
    if(img.src!==fallback)img.src=fallback
    return
  }
  if(!img.matches?.('[data-photo] img'))return
  failed.add(img.getAttribute('src'))
  const x=records[img.closest('[data-photo]').dataset.photo]
  // 所有候选图都失效时，重新填充发现页。搜索、日历和收藏仍可打开原记录。
  if(page==='发现'&&tab==='推荐'&&!search.value.trim()&&!pilot&&!hasPhoto(x))render(true)
  else main.querySelectorAll(`[data-photo="${x.id}"]`).forEach(el=>el.outerHTML=pic(x,!!el.closest('.feature')))
  if(dialog.open&&active===x)showPhoto()
},true)
const mobileIcons = {
  发现:'<circle cx="12" cy="12" r="9.25"/><path d="m16.3 7.7-2.6 6-6 2.6 2.6-6Z" fill="currentColor" stroke-width="1.35"/>',
  上新日历:'<rect x="3" y="4.5" width="18" height="16.5" rx="3.5"/><path d="M7.8 2.5v4M16.2 2.5v4M3.5 9.5h17M8 14h.3M12 14h.3M16 14h.3M8 17.5h.3M12 17.5h.3"/>'
}
$('nav').innerHTML = mainPages.map(p=>`<button data-page="${p}">
  ${mobileIcons[p]?`<svg class="mobile-icon" aria-hidden="true" viewBox="0 0 24 24">${mobileIcons[p]}</svg>`:''}
  ${icon(p)}${p}</button>`).join('')
let editions = []
const postcard=$('#postcard')
postcard.onclick=e=>{if(e.target===postcard)postcard.close()}
function showGreeting(){
  const {card,stickers,title}=editions[slide]
  postcard.innerHTML=`<img src="${mediaUrl(card)}" alt="${esc(title)}">
    <form method="dialog"><a download href="${mediaUrl(card)}">保存贺卡</a>
    ${stickers.length?`<span>${stickers.map(({image,label})=>
      `<a download href="${mediaUrl(image)}"><img src="${mediaUrl(image)}" alt="">${esc(label)} ↓</a>`).join('')}</span>`:''}
    <button autofocus>收好</button></form>`
  postcard.showModal()
}
function feature(){
  const {x,title,card,wide,stickers}=editions[slide]
  if(card)return `<button class="feature greeting" aria-haspopup="dialog" aria-controls="postcard">
    <picture><source media="(min-width:721px)" srcset="${mediaUrl(wide)}">
      <img src="${mediaUrl(card)}" fetchpriority="high" alt="${esc(title)}"></picture>
    <span class="gift">${envelope}收下贺卡${stickers.length?'和贴纸':''} ${icon('arrow')}</span></button>`
  return `<button data-open="${x.id}" class="feature" aria-haspopup="dialog">
      ${pic(x,true)}
      <span class="copy"><small>${envelope}小邮差的精选来信</small>
      <strong>${esc(title)}</strong>${esc(name(x))}　›</span>
    </button>`
}
function cover(){
  const arriving=main.querySelector('.feature')?.dataset.open!==String(editions[slide].x?.id)
  return `<div class="hero${editions[0].card?' festive':''}${arriving?' arrived':''}">${feature()}
    ${editions.length>1?`<div class="turn"><button data-move="-1" aria-label="上一张">${icon('left')}</button><span aria-live="polite">${slide+1} / ${editions.length}</span><button data-move="1" aria-label="下一张">${icon('right')}</button></div>`:''}
  </div>`
}
function turnCover(step){
  slide=(slide+step+editions.length)%editions.length
  $('.hero').classList.add('arrived')
  $('.feature').outerHTML=feature()
  $('.turn span').textContent=`${slide+1} / ${editions.length}`
}
function topic(list){
  const drinks=list.filter(x=>inCategory(x,'茶饮甜点')&&hasPhoto(x)).slice(0,3)
  if(drinks.length<3)return ''
  return `<button class="topic" data-cat="茶饮甜点"><span><small>主题特辑　01</small><strong>今天喝哪杯？</strong>逛逛茶饮甜点 →</span>
    <span class="prints">${drinks.map(x=>pic(x)).join('')}</span></button>`
}
function updateArrows(){
  const tabs=$('.categories .tabs')
  if(!tabs)return
  tabs.previousElementSibling.hidden=tabs.scrollLeft<1
  tabs.nextElementSibling.hidden=tabs.scrollLeft+tabs.clientWidth>=tabs.scrollWidth-1
}
window.addEventListener('resize',updateArrows)
document.fonts.addEventListener('loadingdone',updateArrows)
function bindCategories(left,previous){
  const tabs=$('.categories .tabs'), selected=tabs.querySelector('.on')
  tabs.scrollLeft=left
  if(selected && selected.textContent!==previous){
    const x=selected.offsetLeft, end=x+selected.offsetWidth
    if(x<left+36)tabs.scrollLeft=x-36
    else if(end>left+tabs.clientWidth-36)tabs.scrollLeft=end-tabs.clientWidth+36
  }
  tabs.onscroll=updateArrows
  updateArrows()
  // 触屏和触控板保留原生惯性。用鼠标也能拖动，拖过按钮不触发筛选。
  let drag
  tabs.onpointerdown=e=>{
    if(e.pointerType==='mouse'&&e.button===0&&tabs.scrollWidth>tabs.clientWidth)
      drag={x:e.clientX,left:tabs.scrollLeft}
  }
  tabs.onpointermove=e=>{
    if(!drag||!(e.buttons&1))return
    const dx=e.clientX-drag.x
    if(!tabs.hasPointerCapture(e.pointerId)){
      if(Math.abs(dx)<5)return
      tabs.setPointerCapture(e.pointerId)
    }
    tabs.scrollLeft=drag.left-dx
  }
  tabs.onpointerup=tabs.onpointercancel=()=>{drag=null}
  tabs.onwheel=e=>{
    if(e.deltaX||e.ctrlKey||e.shiftKey||e.metaKey)return
    const before=tabs.scrollLeft
    tabs.scrollLeft+=e.deltaY*(e.deltaMode===1?24:1)
    if(tabs.scrollLeft!==before)e.preventDefault()
  }
}
function emptyPost(query){
  const mine=page==='心愿单'
  const noResults=page==='发现'&&query
  let title='等一封喜欢的来信',hint='在详情页关注 IP，就能在这里看新联名'
  if(page==='发现'){
    title='没找到这封来信'
    hint=noResults?'换个关键词试试':'换个关键词或分类试试'
  }else if(mine&&shelf==='got'){
    title='等你的第一件藏品'
    hint='在详情页点「标记入手」就能收进这里'
  }else if(mine){
    title='在等你的第一颗心'
    hint=`点一下商品右下角的 <span role="img" aria-label="爱心">${icon('心愿单')}</span> 就能收藏`
  }
  return `<div class="empty mailbox">
    <div class="courier${mine?' reach':noResults?' stare':''}" aria-hidden="true">
      ${envelope}
      <svg class="spark" viewBox="0 0 36 38"><path d="M14 3Q14 15 23 18Q14 19 12 31Q11 20 2 17Q12 15 14 3ZM29 22Q28 28 34 30Q28 30 27 36Q27 30 21 29Q27 29 29 22Z"/></svg>
      <svg class="rays" viewBox="0 0 40 30"><path d="M5 20L5 11M16 20L23 6M26 25L35 20"/></svg>
    </div>
    <div class="post"><h2>${title}</h2><p>${hint}</p><button data-page="发现">去逛逛 ${icon('arrow')}</button></div>
  </div>`
}
let interests
let loadObserver, loadingMore
// 列表滚到底自动加载更多：观察「继续逛逛」按钮，进入视口下方附近就追加一批。
// 不支持 IntersectionObserver 的浏览器退回手动点击按钮。
function watchMore(){
  loadObserver?.disconnect()
  const more = $('#more')
  if(!more || !('IntersectionObserver' in window)) return
  loadObserver = new IntersectionObserver(entries=>{
    if(loadingMore || !more.isConnected || !entries.some(e=>e.isIntersecting)) return
    loadingMore = true
    limit += pageSize
    render(true)
    loadingMore = false
  }, {rootMargin:'0px 0px 600px 0px'})
  loadObserver.observe(more)
}
function render(keepOrder=false){
  $('#wish').setAttribute('aria-pressed',page==='心愿单')
  const q=search.value.trim()
  document.querySelectorAll('nav button').forEach(b=>b.setAttribute('aria-current',b.dataset.page===page?'page':'false'))
  if(page==='上新日历'){
    loadObserver?.disconnect()
    main.replaceChildren(calendar(collapseReports(items.filter(x=>!x.campaignDuplicate),{calendar:true}),new Set(state.want),{
      open:openDetail,name,pic,icon,envelope,initialDay:calendarDay,following:x=>has('follow',x),interest:buildInterest(items,today,state)
    }))
    return
  }
  const home=page==='发现', mine=page==='心愿单'
  let list=home ? feedItems(records,{tab,query:q,pilot,hasPhoto,today})
    : items.filter(x=>has(mine?shelf:'follow',x))
  if(page==='关注'&&!pilot)list=collapseReports(list.filter(x=>!x.campaignDuplicate))
  const browse=home&&tab==='推荐'&&!q&&!pilot
  // 贺卡只占轮播首位，不参与商品推荐。未分级时首页默认显示「最新」。
  const covers=browse?coverEditions(list,today,hasPhoto):[]
  editions=greeting&&home&&tab===defaultTab&&!q&&!pilot?[greeting,...covers]:covers
  if(slide>=editions.length)slide=0
  if(browse || (page==='关注'&&!q&&!pilot)){
    // 收藏、继续加载时固定现有次序，下次进入再更新偏好。封面顺序不随当前幻灯片变化。
    if(!keepOrder||!interests){
      const picks=covers.length?[...recommended.filter(x=>!covers.some(e=>e.x===x)),...covers.map(e=>e.x)]:recommended
      interests=buildInterest(items,today,state,home?picks:[])
    }
    list=recommendations(list,interests,home)
  }
  const heading=q?'搜索结果':home?'':mine?'我的收藏':'我的关注'
  const showFarewell=home&&!pilot&&!q&&list.length>0&&list.length<=limit
  const feed=list.slice(0,limit).map(card)
  if(browse&&feed.length>8)feed.splice(8,0,topic(list))
  const oldTabs=$('.categories .tabs')
  const oldLeft=oldTabs?.scrollLeft||0, oldCategory=oldTabs?.querySelector('.on')?.textContent
  main.innerHTML=`${editions.length?cover():''}
    ${heading?`<h1>${heading}${page==='关注'&&list.length?`<span class="incoming" aria-hidden="true">${envelope}</span>`:''}</h1>`:''}
    ${mine?`<div class="tabs"><button data-shelf="want" class="${shelf==='want'?'on':''}">心愿单 · ${state.want.length}</button><button data-shelf="got" class="${shelf==='got'?'on':''}">已入手 · ${state.got.length}</button></div>`:''}
    ${home&&!pilot?`<div class="categories">
      <button data-shift="-1" aria-label="向左滚动分类" hidden>${icon('left')}</button>
      <div class="tabs" role="group" aria-label="分类">
      ${feedTabs.filter(c=>!unrated||c!=='推荐').map(c=>`<button data-cat="${c}"${c==='最新'?' id="sort"':''} aria-pressed="${tab===c}" class="${tab===c?'on':''}">${c}</button>`).join('')}</div>
      <button data-shift="1" aria-label="向右滚动分类" hidden>${icon('right')}</button>
    </div>`:''}
    <div class="grid">${feed.join('')}</div>
    ${!list.length?pilot?'<div class="empty">暂无符合条件的候选</div>':emptyPost(q):''}
    ${list.length>limit?'<button id="more">继续逛逛 ↓</button>':''}
    ${showFarewell?`<p class="farewell"><img loading="lazy" src="${mediaUrl('mascot-poses/courier-wave.png')}" alt="">今天先逛到这里啦</p>`:''}`
  if(home&&!pilot)bindCategories(oldLeft,oldCategory)
  watchMore()
}
function card(x){
  const saved=has('want',x)
  const label=x.categories[0]
  const caption=cardCaption(x)
  const status=x.status.ended?x.status.text.replace(/ .+$/,' 已结束'):x.status.text||''
  const compact=x.status.next?status.replace(/^\d{4}\./,'').replace(/^0/,''):status
  return `<article data-cat="${esc(label)}"><button data-open="${x.id}" aria-haspopup="dialog">${pic(x)}
    <strong>${esc(name(x))}</strong>${caption?`<span class="caption">${esc(caption)}</span>`:''}
    <span class="meta"><span class="kind" title="${esc(label)}"><span>${esc(label.slice(0,2))}<span>${esc(label.slice(2))}</span></span></span>
    <span title="${esc(status)}" class="${x.status.next?'soon':''}">${esc(compact)}</span></span></button>
    <button class="heart" data-key="want" data-id="${x.id}" aria-pressed="${saved}" aria-label="${saved?'移出':'加入'}心愿单">${icon('心愿单')}</button></article>`
}
function dateProof(e){
  if(!e.quote)return ''
  const sources=Array.isArray(e.sources)?e.sources.filter(s=>s?.name&&/^https:\/\//.test(s.url)&&URL.canParse(s.url)):[]
  return `<details><summary>${esc(e.basis||'查看原文依据')}</summary>${sources.length?sources.map(s=>
    `<small>${esc(s.quote||e.quote)}<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.name)} ↗</a></small>`
  ).join(''):`<small>${esc(e.quote)}</small>`}</details>`
}
function timeline(x,heading='联名时间'){
  const {timeline,events,next}=x.status
  if(!timeline.length)return ''
  const [a,b]=timeline
  const range=timeline.length===2&&events.length===2&&b.final&&a.kind==='start'&&a.scope===b.scope&&a.date<b.date
  const stamp=e=>`<div><small>${esc(e.label)}</small><time datetime="${e.date}">${e.date.slice(5).replace('-','.')}</time></div>`
  return `<div class="timeline">
    ${range?`<div class="pass">
      <div class="pass-title">${icon('上新日历')} ${heading} <span>${a.date.slice(0,4)}${a.date.slice(0,4)!==b.date.slice(0,4)?' – '+b.date.slice(0,4):''}</span></div>
      <div class="pass-dates">${stamp(a)}<i></i>${stamp(b)}</div>
      <div class="pass-place">${icon('pin')}${esc(a.scope)}</div>
      ${[...new Set(events.map(dateProof))].join('')}
    </div>`:`<div class="pass-title">${icon('上新日历')} ${heading}</div>
    ${timeline.map(e=>`<div class="moment ${e===next?'soon':''}">
      <time>${esc(e.date)}</time><div>${esc(e.label)}${e.kind==='pending'?' · 报道待核':''}
      <small>${esc(e.scope)}</small>
      ${dateProof(e)}</div></div>`).join('')}`}
  </div>`
}
function guideProof(x){
  if (x.shopping && buyingGuide(x).length) {
    const sources=x.shopping.sources.filter(([,url])=>url!==x.url)
    if (!sources.length) return ''
    return `<details class="clippings proof"><summary>补充来源 · ${sources.length} 条${icon('right')}</summary>
      ${sources.map(([label,url])=>`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)} ↗</a>`).join('')}
    </details>`
  }
  const facts=x.facts.filter(f=>f.linked)
  if(!facts.length)return ''
  const sources=x.purchase?.sources || facts
  return `<details class="clippings proof"><summary>购买依据 · ${sources.length} 条${icon('right')}</summary>
    ${sources.map((s,i)=>`<p><a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${i+1}. ${esc(s.source)} ↗</a>
      <small>${s.observed?'页面标示 · ':esc(s.date)+' 发布 · '}${esc(s.checkedAt.slice(0,10))} ${x.purchase?'人工核对':'正文匹配'}</small>
      ${esc(s.quote)}</p>`).join('')}
    </details>`
}
function guideDetails(x){
  const related=x.relatedEvent&&items.find(y=>y.url===x.relatedEvent.url)
  const {events,old}=(related||x).status
  const notes=[]
  if(x.pending)notes.push('原文有更新，时间与攻略待重新核实')
  else if(x.guideProblem||x.dateWithdrawn||preview&&x.verification?.events?.length===0)notes.push('购买依据待复核')
  else if(!x.shopping&&!events.some(e=>e.final))notes.push('结束时间待确认')
  if(old)notes.push('较早的消息，请留意后续公告')
  if(!x.shopping&&!x.purchase&&x.facts.some(f=>f.fields.includes('商品'))&&!x.facts.some(f=>f.fields.includes('价格')))notes.push('暂未核到售价')
  if(!old && !x.shopping?.recap && (x.category!=='game'||/商品|赠品|周边|套餐/.test(x.title)||x.facts.some(f=>f.fields.includes('商品'))))notes.push('库存以实际渠道为准')

  const rows=buyingGuide(x)
  const more=x.shopping && x.reportedOn ? [] : x.facts.filter(f=>!rows.some(([,text])=>text===f.text))
  const excerpts=x.purchase&&x.facts.length?x.guide||[]:[]
  const original=!rows.length&&!x.facts.length&&x.title!==name(x)?x.title:''
  return `${pilot?`<p class="fineprint">${esc(x.reviewNote)}</p>`:''}
    ${rows.length?`<dl class="shopping" aria-label="购买小笺">
    ${rows.map(([label,text])=>{
      const f=x.facts.find(f=>f.text===text)
      return `<dt>${esc(label)}</dt><dd>${esc(text)}${f?.linked?` <sup>[${esc(f.refs?.join(',')||'补充')}]</sup>`:''}</dd>`
    }).join('')}
    </dl>`:''}
    ${guideProof(x)}
    ${related?timeline(related,'同场联名时间'):timeline(x)}
    ${original?`<p class="letter">${esc(original)}</p>`:''}
    ${notes.length?`<p class="fineprint">${notes.join(' · ')}</p>`:''}
    <div class="references">
      ${x.facts.length?(x.purchase?.links||[]).map(([name,url])=>`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(name)} ↗</a>`).join(''):''}
      ${excerpts.length?`<details class="clippings"><summary>原报道摘录${icon('right')}</summary>
        <p>以下为原报道的表述，适用地区、波次和更新后的价格请看上方购买小笺。</p>
        ${excerpts.map(f=>`<p>${esc(f.text)}</p>`).join('')}</details>`:''}
      ${more.length?`<details class="clippings"><summary>${more.some(f=>f.fields.includes('价格'))?'更多款式与价格':'原文摘录'}${icon('right')}</summary>
        ${more.map(f=>`<p>${esc(guideLabel(f))} · ${esc(f.text)}${f.linked?'（补充来源）':''}</p>`).join('')}</details>`:''}
      <a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">${esc(x.source)}${x.campaignLaunch?' · '+esc(x.date)+' 报道':''} · 查看原文 ↗</a>
      ${pilot&&x.compareURL?`<a href="${esc(x.compareURL)}" target="_blank" rel="noopener noreferrer">对照另文 ↗</a>`:''}
      ${x.image_source&&photos(x).length?`<a href="${esc(x.image_source)}" target="_blank" rel="noopener noreferrer">图片出处 ↗</a>`:''}
      ${!preview&&x.cloudId?'<button id="share">复制链接</button>':''}
    </div>`
}
let active, current, startTouch, stampUrl
function showPhoto(step=0){
  const list=photos(active), gallery=dialog.querySelector('.gallery')
  const thumbs=dialog.querySelector('.thumbs')
  thumbs.replaceChildren()
  if(!list.length){
    if(dialog.classList.contains('viewer'))goBack()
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
    <span class="print"><img class="poster" draggable="false" referrerpolicy="no-referrer" src="${esc(current)}" alt="${esc(name(active))} 第 ${index+1} 张"></span>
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
function zoom(big){
  dialog.classList.toggle('viewer',big)
  $('#close').setAttribute('aria-label',big?'返回详情':'关闭')
  $('.frame')?.setAttribute('aria-label',big?'返回详情':'放大查看完整图片')
  if($('.frame'))$('.frame').scrollTop=0
  if(!big)positionGalleryButtons()
}
// 手机详情的关闭键固定，图集随内容滚动。剩余高度不足时让出点击区域。
function positionGalleryButtons(){
  if(!dialog.open||dialog.classList.contains('viewer'))return
  const reader=dialog.querySelector('.reader'), gallery=reader.querySelector('.gallery')
  const top=reader.scrollTop+81
  gallery.style.setProperty('--turn-min',top+'px')
  gallery.classList.toggle('turns-hidden',top+19>gallery.clientHeight)
}
window.addEventListener('resize',positionGalleryButtons)
function goBack(){
  if(history.state?.guidePhoto||history.state?.guideItem)history.back()
  else dialog.close()
}
function foldStamp(){
  const stamp=dialog.querySelector('.postage[aria-expanded=true]')
  stamp?.setAttribute('aria-expanded','false')
  return stamp
}
dialog.addEventListener('scroll',foldStamp,true)
window.addEventListener('resize',foldStamp)
dialog.oncancel=e=>{e.preventDefault();if(!foldStamp())goBack()}
function restoreDetail(){
  const {guideItem,guidePhoto}=history.state||{}
  if(guidePhoto||guideItem){
    if(!dialog.open){
      const x=items.find(x=>x.url===(guidePhoto||guideItem))
      if(x)openDetail(x,false)
    }
    if(dialog.open)zoom(!!guidePhoto)
  }else if(dialog.classList.contains('viewer')&&params.has('id'))zoom(false)
  else if(dialog.open)dialog.close()
}
window.addEventListener('popstate',restoreDetail)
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
  if(Math.abs(dx)>Math.max(42,Math.abs(dy)*1.4)){
    if(e.cancelable)e.preventDefault()
    showPhoto(dx<0?1:-1)
  }else if(e.cancelable&&Math.hypot(dx,dy)<8){
    e.preventDefault()
    $('.frame')?.click()
  }
  startTouch=null
}
function openDetail(x,push=true){
  const offset=dialog.open?$('.reader').scrollTop:0
  const textOffset=dialog.open?$('.detail-content').scrollTop:0
  if(!dialog.open){
    if(push)history.pushState({guideItem:x.url},'')
    active=x
    stampUrl=mediaUrl(drawStamp())
    current=first(x,photos(x))
    toast.classList.remove('show')
  }
  const toggle=(key,a,b)=>{
    const on=has(key,x)
    const mark=key==='want'&&on?'<svg class="paw" aria-hidden="true" viewBox="0 0 40 40"><use href="#paw-stamp"/></svg>':icon(key==='follow'?'关注':key==='want'?'心愿单':'bag')
    return `<button data-key="${key}" data-id="${x.id}" aria-pressed="${on}">${mark}${on?b:a}</button>`
  }
  const expanded=dialog.open?[...dialog.querySelectorAll('details')].map(el=>el.open):[]
  dialog.innerHTML=`<button id="close" aria-label="关闭">${icon('close')}</button>
    <div class="reader"><div class="album" data-photo="${x.id}"><div class="gallery"></div><div class="thumbs"></div></div>
    <section class="detail-content">
    <div class="letterhead${dialog.open?'':' arrived'}">
    <button class="postage" aria-label="查看咪咪邮票" aria-expanded="false"><img src="${esc(stampUrl)}" alt=""></button>
    <svg class="postmark" aria-hidden="true" viewBox="0 0 42 20">
      <path d="M2 6Q12 0 21 5T40 4M2 11Q12 5 21 10T40 9M2 16Q12 10 21 15T40 14"/></svg>
    <div class="byline">${icon('mail')}${esc(x.categories[0])}${(x.displayRegion||x.region)==='overseas'?' · 海外':''}
      ${x.campaignLaunch || !x.reportedOn && /周刊.*上线日/.test(x.date_source) && x.status.events.length?`<span>${esc(x.status.text)}</span>`:
        x.reportedOn?`<span>${esc(x.reportedOn.replaceAll('-','.'))} 官宣</span>`:
        x.date?`<span>${esc(x.date.replaceAll('-','.'))} ${/周刊.*上线日/.test(x.date_source)?'周刊标注上线':'报道'}</span>`:''}</div>
    <h2 id="detail-title">${esc(name(x))}</h2>
    <div class="postscript">${x.caption?`<strong>${esc(x.caption)}</strong>`:''}
      ${x.ip_name?toggle('follow','关注 '+esc(x.ip_name),'已关注 '+esc(x.ip_name)):''}</div>
    </div>
    ${guideDetails(x)}
    </section></div>
    <div class="actions">${pilot?'<button id="return-to-list">返回核对列表</button>':toggle('want','加入心愿单','已加入心愿单')+toggle('got','标记入手','已入手')}</div>`
  showPhoto()
  dialog.querySelectorAll('details').forEach((el,i)=>{if(expanded[i])el.open=true})
  if(!dialog.open){dialog.showModal();dialog.scrollTop=0}
  const reader=$('.reader')
  reader.onscroll=positionGalleryButtons
  reader.scrollTop=offset
  $('.detail-content').scrollTop=textOffset
  positionGalleryButtons()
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
const toast=$('#toast')
let toastTimer
function confirmSave(saved){
  toast.querySelector('span').textContent=saved?'已收进心愿单':'已移出心愿单'
  toast.classList.toggle('saved',saved)
  toast.classList.add('show')
  if(saved)for(const mark of $('#paw-stamp').getAnimations())mark.currentTime=0
  clearTimeout(toastTimer)
  toastTimer=setTimeout(()=>toast.classList.remove('show'),1500)
}
dialog.onclose=()=>{
  dialog.classList.remove('viewer')
  const url=new URL(location.href)
  if(!url.searchParams.has('id'))return
  url.searchParams.delete('id')
  params.delete('id')
  if(localHost)url.searchParams.set('cloud','1')
  history.replaceState(null,'',url)
}
dialog.onclick=e=>{
  if(foldStamp())return
  if(e.target===dialog)return $('#close').click()
  const stamp=e.target.closest('.postage')
  if(!stamp)return
  // 在邮票原位展开，给固定的关闭键和底部操作栏留出空间。
  stamp.parentElement.classList.remove('arrived')
  const top=stamp.parentElement.getBoundingClientRect().top+stamp.offsetTop
  const min=$('#close').getBoundingClientRect().bottom+6
  const max=dialog.querySelector('.actions').getBoundingClientRect().top-6
  const height=Math.min(210,max-min)
  stamp.style.setProperty('--stamp-scale',Math.max(1,height/stamp.offsetHeight))
  stamp.style.setProperty('--stamp-y',Math.max(min-top,Math.min(0,max-height-top))+'px')
  stamp.setAttribute('aria-expanded','true')
}
search.oninput=()=>{
  page='发现'
  tab=defaultTab
  limit=pageSize
  render()
  scrollTo(0,0)
}
document.addEventListener('click',e=>{
  const b=e.target.closest('button')
  if(!b)return
  const d=b.dataset
  if(b.classList.contains('greeting'))return showGreeting()
  if(b.id==='share')return copyLink(b)
  if(b.id==='close'||b.id==='return-to-list')return goBack()
  if(b.classList.contains('frame')){
    if(dialog.classList.contains('viewer'))return goBack()
    history.pushState({...history.state,guidePhoto:active.url},'')
    return zoom(true)
  }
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
  if(d.open)return openDetail(records[d.open])
  if(d.key){
    if(pilot)return
    const x=records[d.id],k=d.key,val=k==='follow'?x.ip_name:x.url
    state[k]=has(k,x)?state[k].filter(v=>v!==val):[val,...state[k]]
    if(k==='got'&&has(k,x)) state.want=state.want.filter(v=>v!==x.url)
    if(k==='want'&&has(k,x)) state.got=state.got.filter(v=>v!==x.url)
    save()
    if(dialog.open)openDetail(x)
    else if(k==='want')confirmSave(has('want',x))
  }else if(d.page){
    page=b.id==='wish'&&page==='心愿单'?'发现':d.page
    search.value='';tab=defaultTab;shelf='want';limit=pageSize;scrollTo(0,0)
  }else if(d.cat){tab=d.cat;limit=pageSize;if(b.classList.contains('topic'))scrollTo(0,0)}
  else if(d.shelf){shelf=d.shelf;limit=pageSize}
  else if(d.move)return turnCover(Number(d.move))
  else if(d.shift){
    const tabs=$('.categories .tabs')
    tabs.scrollBy({left:Number(d.shift)*tabs.clientWidth*.72,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})
    return
  }
  else if(b.id==='more')limit+=pageSize
  else return
  render(!!d.key||b.id==='more')
  if(d.key){
    const target=(dialog.open?dialog:main).querySelector('[data-key="'+d.key+'"][data-id="'+d.id+'"]')
    target?.focus({preventScroll:true})
    if(d.key==='want' && target?.getAttribute('aria-pressed')==='true')target.classList.add('just-saved')
  }
})
function refreshDay(){
  const nextGreeting=greetingFor()
  if(today===day()&&greeting===nextGreeting)return
  greeting=nextGreeting
  today=day()
  for(const x of items)x.status=statusFor(x,today)
  slide=0
  render()
  if(dialog.open)openDetail(active)
}
setInterval(refreshDay,60000)
document.addEventListener('visibilitychange',refreshDay)
render()
if(params.has('id')){
  const match=items.find(x=>x.cloudId!=null&&String(x.cloudId)===params.get('id'))
  if(match)openDetail(match,false)
  else notice('未找到分享的联名，请核对链接或搜索名称。')
}
if(history.state?.guideItem||history.state?.guidePhoto)restoreDetail()



