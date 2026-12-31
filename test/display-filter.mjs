// 用相同的合成主表验证开发版与正式静态包，不依赖在线数据。
import assert from 'node:assert/strict'

export async function verifyDisplay(dir, resolveModule = name => new URL(name,dir)) {
  const load = name => import(resolveModule(name+'.js'))
  const {feedItems,pageSize,mainPages,feedTabs,categories,publicationIssue,coverEditions,featureArt,features,greetingFor} = await load('feed')
  // 北京时间零点切换，海外设备看到同一张贺卡。
  for(const [start,end,file,stickers] of [
    ['2026-12-30','2027-01-07','courier-new-year-2027',[]],
    ['2027-02-04','2027-02-20','courier-year-of-the-sheep-2027',['firecrackers','lamb']]
  ]){
    const at=utc=>greetingFor(new Date(utc+'Z'))
    assert.equal(at(start+'T15:59:59'),undefined)
    const first=at(start+'T16:00:00')
    assert.equal(first.card,'greetings/'+file+'.webp')
    assert.equal(first.wide,'greetings/'+file+'-wide.webp')
    assert.deepEqual(first.stickers.map(s=>s.image),stickers.map(s=>'greetings/courier-'+s+'-2027.webp'))
    assert.equal(at(end+'T15:59:59'),first)
    assert.equal(at(end+'T16:00:00'),undefined)
  }
  assert.deepEqual(mainPages,['发现','关注','上新日历','心愿单'])
  assert.deepEqual(feedTabs,['推荐','最新','茶饮甜点','穿搭配件','生活好物','谷子周边','潮玩毛绒','游戏联动','美食零食','数码装备','美妆个护','快闪主题店','其他'])
  const {publicData,useLocalPreview} = await load('cloud')
  for (const query of ['', 'preview=1','cloud=1','calendar=2026-12-18','local=1&id=592','local=1&cloud=1']) {
    assert.equal(useLocalPreview(true,new URLSearchParams(query)),false,query)
  }
  for (const query of ['local=1','admin=1','pilot=all']) {
    assert.equal(useLocalPreview(true,new URLSearchParams(query)),true,query)
    assert.equal(useLocalPreview(false,new URLSearchParams(query)),false,query)
  }
  const {info,availablePhotos,importFavorites,detailLink,buyingGuide} = await load('info')
  const {collapseReports,applyReviewedImages,reviewedLocalCover} = await load('quality')
  const {reviews,reportGroups} = await load('quality-data')
  // 商品场景不能被 IP 分类或不完整标题吞掉，也不能因为哈利波特就默认服装。
  for (const [title,brand,ip_name,want] of [
    ['优衣库 × 哈利·波特 联名','优衣库','哈利·波特','穿搭配件'],
    ['优衣库UT集英社创业100周年系列','优衣库','集英社','穿搭配件'],
    ['品牌 × 作品 全新T恤系列','品牌','作品','穿搭配件'],
    ['肯德基 × 作品 联名','肯德基','作品','美食零食'],
    ['书亦烧仙草 × 保卫萝卜4 联名','书亦烧仙草','保卫萝卜4','茶饮甜点'],
    ['奈雪的茶联名雪花足金系列','克徕帝','奈雪的茶','穿搭配件'],
    ['bilibiliGoods × 新世纪福音战士 新品数据线','bilibiliGoods','新世纪福音战士','数码装备'],
    ['Xbox 联动《作品》限定主机','Xbox','作品','数码装备'],
    ['BAPE 联名高达立像','BAPE','高达','潮玩毛绒'],
    ['联名智能戒指','品牌','作品','数码装备'],
    ['联名红包袋','品牌','作品','生活好物'],
    ['ROG×影之刃零联名主板开售','ROG','影之刃零','数码装备']
  ]) assert.equal(info({title,brand,ip_name}).categories[0],want,title)
  assert(!info({title:'周边手机挂件、手机支架、手机腕带和鼠标垫'}).categories.includes('数码装备'))
  assert.deepEqual(info({title:'品牌 × 哈利·波特 联名',brand:'品牌',ip_name:'哈利·波特'}).categories,['其他'])
  const reviewed=reviews[0], base={...reviewed.bind,cloudId:reviewed.bind.id,images:[],image_url:null}
  const options={detailsAvailable:true,byId:new Map()}
  const patched=applyReviewedImages([base],options)[0]
  assert.equal(patched.image_url,reviewed.image)
  assert.equal(reviewedLocalCover({...patched,id:999}),`covers/quality-${base.cloudId}.jpg`)
  for (const fields of [{title:'已更新标题'},{region:'different'},{tier:'different'},{pending:true},
    {images:['https://example.org/new.jpg']},{image_url:'https://example.org/new.jpg'}]) {
    const changed={...base,...fields}
    assert.equal(applyReviewedImages([changed],options)[0],changed)
  }
  assert.equal(applyReviewedImages([base],{...options,detailsAvailable:false})[0],base)
  assert.equal(applyReviewedImages([base],{...options,byId:new Map([[base.cloudId,{state:'withheld'}]])})[0],base)
  const optionsFor=(r,d)=>({...options,byId:new Map([[r.bind.id,{state:'published',...d}]])})
  assert.equal(applyReviewedImages([base],optionsFor(reviewed,{revision:1}))[0],base)
  const versioned=reviews.find(r=>r.detail && !r.replaces)
  const row={...versioned.bind,cloudId:versioned.bind.id,images:[]}
  assert.equal(applyReviewedImages([row],optionsFor(versioned,versioned.detail))[0].image_url,versioned.image)
  assert.equal(applyReviewedImages([row],options)[0],row)
  for(const delta of [{revision:versioned.detail.revision+1},{updated_at:'changed'},{state:'withheld'}])
    assert.equal(applyReviewedImages([row],optionsFor(versioned,{...versioned.detail,...delta}))[0],row)
  const dead=reviews.find(r=>r.replaces && !r.detail)
  const old={...dead.bind,image_url:dead.replaces,images:[dead.replaces]}
  assert.equal(applyReviewedImages([old],options)[0].image_url,dead.image)
  for(const changes of [{image_url:null,images:[]},{image_url:'https://example.org/new.jpg'},{images:['https://example.org/new.jpg']}]) {
    const updated={...old,...changes}
    assert.equal(applyReviewedImages([updated],options)[0],updated)
  }
  const ut=reviews.find(r=>r.bind.id===397)
  const [shirt]=publicData({items:[ut.bind],details:[],detailsAvailable:true}).items
  assert.equal(shirt.image_source,ut.source)
  assert.match(shirt.caption,/四学院/)
  assert.equal(info(shirt).categories[0],'穿搭配件')
  assert.equal(feedItems([{...shirt,...info(shirt)}],{tab:'穿搭配件',query:'哈利波特'}).length,1)
  const group=reportGroups[0].map(bind=>({...bind,cloudId:bind.id}))
  assert.deepEqual(collapseReports(group),[group[0]])
  assert.deepEqual(collapseReports([group[1]]),[group[1]])
  assert.equal(collapseReports([group[0],{...group[1],region:'different'}]).length,2)
  assert.equal(collapseReports([group[0],{...group[1],title:'不同波次'}]).length,2)
  const next={...group[1],status:{events:[{date:'2027-01-04',label:'第二波'}]}}
  assert.deepEqual(collapseReports([group[0],next],{calendar:true}),[group[0],next])
  const news=group.map((x,i)=>({...x,categories:[i?'其他':'数码装备'],facts:[],caption:i?'副稿别名':''}))
  assert.deepEqual(feedItems(news,{tab:'其他'}),[])
  assert.deepEqual(feedItems(news,{tab:'数码装备',query:'副稿别名'}),[news[0]])
  const repeat={title:'品牌 × 作品 同款上新',brand:'品牌',ip_name:'作品',region:'cn',pub_date:'2026-12-19',url:'https://example.org/one'}
  assert.equal(collapseReports([repeat,{...repeat,url:'https://example.org/two'}]).length,1)
  for(const fields of [{region:'overseas'},{title:'品牌 × 作品 第二弹上新'},
    {pub_date:'2026-10-01'},{start_date:'2027-01-01'},{end_date:'2027-01-31'},{ip_name:'另一个作品'},{product:'另一款商品'}])
    assert.equal(collapseReports([repeat,{...repeat,...fields}]).length,2)
  const {statusFor} = await load('status')
  const {calendarEntries} = await load('calendar')
  const today = '2026-12-19'
  const {applyCalendarEvidence}=await load('calendar-evidence')
  const {shoppingNotes}=await load('shopping-data')
  assert.equal(new Set(shoppingNotes.map(r=>r.bind.id)).size,shoppingNotes.length)
  for (const r of shoppingNotes) {
    assert(r.rows.length>=2 && r.rows.every(([key,text])=>key && text && !/[<>]/.test(key+text)))
    assert(r.categories?.every(label=>categories.includes(label)) ?? true)
    assert(r.sources.length && r.sources.every(([name,url])=>{
      const link=new URL(url)
      return name && !link.username && !link.password && (link.protocol==='https:' || link.protocol==='http:' && url===r.bind.url)
    }))
  }
  const record=(row,detail,detailsAvailable=true)=>{
    const details=detail?[{collab_id:row.id,state:'published',events:[],guide:[],...detail}]:[]
    const data=publicData({items:[row],details,detailsAvailable})
    const [x]=applyCalendarEvidence(data.items,{detailsAvailable})
    return {...x,...info(x),status:statusFor(x,today)}
  }
  const harry={...ut.bind,category:'culture',source:'角研社周刊第72期',date_source:'角研社周刊（上线日）'}
  const hp=record(harry)
  assert.equal(hp.reportedOn,'2026-11-17')
  assert.deepEqual(calendarEntries(hp,true).map(e=>[e.kind,e.date]),[['start','2027-01-04'],['report','2026-11-17']])
  assert.deepEqual(calendarEntries(record(harry,{revision:1}),true),[])
  assert.equal(record(harry,null,false).reportedOn,undefined)
  const oldNews=record({...hp.shopping.bind,id:12,url:'https://example.org/old',pub_date:'2026-11-18'})
  assert.deepEqual(feedItems([hp,oldNews],{tab:'最新',today}),[oldNews,hp])
  assert.deepEqual(feedItems([hp,oldNews],{tab:'最新',today,query:'预告未列售价'}),[hp])
  const groupOnePlus=reportGroups.find(group=>group[0].id===521).map(bind=>record(bind))
  const optionsForFeed={today,hasPhoto:()=>true}
  assert.deepEqual(feedItems(groupOnePlus,{...optionsForFeed,tab:'最新'}),[groupOnePlus[0]])
  assert.deepEqual(feedItems(groupOnePlus,optionsForFeed),[])
  assert.deepEqual(feedItems(groupOnePlus,{...optionsForFeed,query:'4299元'}),[groupOnePlus[0]])
  assert.deepEqual(feedItems(groupOnePlus.slice(1),optionsForFeed),groupOnePlus.slice(1))
  const coffee=shoppingNotes.find(r=>r.bind.id===555)
  const featuredPhoto=features.find(f=>f.id===555).image
  const latte=record({...coffee.bind,image_url:featuredPhoto},coffee.detail)
  assert.equal(buyingGuide(latte),coffee.rows)
  assert.deepEqual(buyingGuide({...latte,guideProblem:true}),[])
  assert.equal(record(coffee.bind,null,false).shopping,undefined)
  assert.equal(record({...coffee.bind,region:'overseas'},coffee.detail).shopping,undefined)
  for(const change of [{revision:77},{updated_at:'new'},{state:'withheld'}])
    assert.equal(record(coffee.bind,{...coffee.detail,...change}).shopping,undefined)
  assert.equal(featureArt(latte).image,featuredPhoto)
  assert.equal(featureArt({...latte,images:[]}),undefined)
  assert.equal(coverEditions([latte],today,()=>true)[0].x,latte)
  assert.equal(coverEditions([latte],today,()=>false).length,0)
  assert.equal(coverEditions([latte],'2027-01-01',()=>true).length,0)
  const fresh={...latte,cloudId:999,images:['https://example.org/new.jpg'],url:'https://example.org/new'}
  assert.deepEqual(coverEditions([latte,fresh],today,x=>x!==latte).map(e=>e.x),[fresh])
  for(const flag of ['recap','previewOnly'])
    assert.deepEqual(coverEditions([{...latte,shopping:{...latte.shopping,[flag]:true}}],today,()=>true),[])
  for(const change of [{tier:'archive'},{omit:true},{pending:true},{status:{...latte.status,ended:true}}])
    assert.deepEqual(coverEditions([{...latte,...change}],today,()=>true),[])
  const winter=shoppingNotes.find(r=>r.bind.id===544)
  const lastYear=record(winter.bind,winter.detail)
  assert(lastYear.status.old && !lastYear.status.ended)
  assert.equal(lastYear.reportedOn,'2025-12-08')
  for (const [id,category] of [[586,'快闪主题店'],[506,'茶饮甜点'],[511,'数码装备'],[510,'美食零食']]) {
    const r=shoppingNotes.find(note=>note.bind.id===id)
    assert.equal(record(r.bind,r.detail).categories[0],category)
  }
  const rows = Array.from({length:483}, (_,i) => ({
    id:i+1, url:'https://example.org/news/'+(i+1), title:'测试联名 '+(i+1),
    brand:'测试品牌', ip_name:'作品'+(i+1), product:i===482?'限定奶茶':'',
    tier:i<138?'featured':'archive', region:i%2?'cn':'overseas',
    image_url:i===16||i===482?null:'https://example.org/img/'+i+'.jpg',
    pub_date:i===17||i===480?'2026-11-03':i===479?'2026-11-04':i===482?today:'2026-12-18',
    start_date:today, date_source:'标题模糊日期推断'
  }))
  const items = publicData({items:rows,details:[],detailsAvailable:true}).items.map((x,id)=>{
    const records = id===18||id===481 ? [['2026-12-18','活动结束','','final']] :
      id===19 ? [['2026-12-20','开售']] : undefined
    return {...x,id,...info(x),omit:id<16,status:statusFor(x,today,records)}
  })
  const failed = new Set([rows[20].image_url])
  const blocked = [
    {calendarOnly:true}, {campaignDuplicate:true}, {pending:true}, {state:'withdrawn'}, {valid:false},
    {officialConfirmed:false}, {verify:{pass:false}}, {title:'网传联动即将开启'}, {title:'粉丝联名要求恢复运营'},
    {title:'错失某游戏联名'}, {title:'某品牌疑似联动'}
  ].map(fields=>({...items[25],...fields}))
  const input = [...items,...blocked]
  const hasPhoto = x=>availablePhotos(x,failed).length>0
  const feed = (tab,opts={}) => feedItems(input,{tab,hasPhoto,...opts})
  const featured = feed('推荐'), latest = feed('最新')
  // 召回优先：无封面/坏图的 featured 也进推荐（id17 无图、id21 图失败），118 → 120。
  assert.equal(featured.length,120)
  assert(featured.every(x=>x.tier==='featured' && !x.omit &&
    !x.status.ended && !x.status.old))
  assert.equal(pageSize,24)
  for(const list of [latest,feed('推荐',{query:'测试品牌'})]){
    const pages = Array.from({length:Math.ceil(list.length/pageSize)},(_,i)=>list.slice(i*pageSize,(i+1)*pageSize))
    assert.equal(pages.length,21)
    assert.equal(pages.at(-1).length,3)
    assert.deepEqual(pages.flat().map(x=>x.cloudId).sort((a,b)=>a-b),rows.map(x=>x.id))
    assert.equal(list.filter(x=>x.tier==='archive').length,345)
    assert(list.every(x=>items[x.id]===x && x.url===rows[x.id].url))
  }
  assert.deepEqual(latest.slice(0,4).map(x=>x.cloudId),[20,478,476,474])
  assert.equal(latest.find(x=>x.region==='overseas').cloudId,483)
  assert.deepEqual(latest.slice(-4).map(x=>x.cloudId),[482,18,19,481])
  assert(items[481].status.ended && items[480].status.old && !items[479].status.old)
  assert(latest.includes(items[481]) && latest.includes(items[480]))
  assert(latest.includes(items[0]) && !featured.includes(items[0]))
  const archive = items[482]
  assert(!archive.image_url && !archive.facts.length)
  assert.match(archive.status.text,/报道/)
  assert.deepEqual(feed('推荐',{query:'限定奶茶'}),[archive])
  assert.deepEqual(feed('最新',{query:'作品483'}),[archive])
  for (const tab of categories) {
    const category={'茶饮甜点':'茶饮咖啡','穿搭配件':'穿搭配饰'}[tab]||tab
    const sameCategory=input.map(x=>({...x,categories:[category]}))
    const subset=feedItems([...sameCategory,{...archive,categories:['无关类别']}],{tab})
    assert.deepEqual(subset.map(x=>x.cloudId),latest.map(x=>x.cloudId),tab)
  }
  assert.equal(publicationIssue({...archive,title:'《未定事件簿》联名信用卡上线？'}),null)
  assert.equal(publicationIssue({...archive,calendarDetail:{state:'withheld'},dateWithdrawn:true}),null)
  const held={...archive,cloudId:77,url:'https://shouyou.gamersky.com/news/202609/2218050.shtml'}
  assert.equal(publicationIssue(held),'pending')
  assert.equal(publicationIssue({...held,cloudId:78}),null)
  assert.equal(publicationIssue({...held,url:archive.url}),null)
  assert.deepEqual(calendarEntries(archive),[])
  assert.deepEqual(calendarEntries(archive,true),[{kind:'report',date:today,label:'报道'}])
  assert.deepEqual(calendarEntries(items[19]).map(e=>e.date),['2026-12-20'])
  const state = {want:[],got:[]}
  assert(importFavorites(state,{favs:['483']},latest))
  assert.deepEqual(state.want,[archive.url])
  assert.equal(importFavorites(state,{favs:[483]},latest),false)
  assert.equal(detailLink('https://example.org/guide/',archive.cloudId),'https://example.org/guide/?id=483')
  console.log('Guide 展示通过 · 483 条主表 / 345 条归档 / 24 条分页 / 搜索、收藏、分享、日历')
}
