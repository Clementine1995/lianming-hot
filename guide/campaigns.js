import { validPurchase, validPhoto } from './info.js'

// 逐场核过的公开资料。主报道、周刊小节和后续报道各有独立地址，不能按品牌/IP 猜测同场。
const digest='https://m.163.com/dy/article/LE4P088S0519EGA0.html#d3'
const teaParty={name:'瑞幸咖啡活动指南',url:'https://www.sina.cn/news/detail/5374893778275732.html'}
const checkedAt='2026-12-19T04:28:00Z'
const verification={checkedAt,
    relatedUrl:'https://mp.weixin.qq.com/s?__biz=MzE5MTg1NjExMA==&mid=2247488838&idx=1&sn=1c1f6e15e2e4f622facf331eebfe69b1', events: [
    {date:'2026-12-14', label:'联动上线', scope:'冬日特别茶会 · 第一波', kind:'start',
      quote:'瑞幸咖啡×原神全新联动将于12月14日正式上线',
      sources:[{name:'原神官方微博',url:'https://sina.cn/news/detail/5374531390409695.html'}]},
    {date:'2026-12-14', label:'快闪报名', scope:'14:00 起 · 广州天河金融城广场店', kind:'start',
      quote:'12月14日14:00起', sources:[teaParty]},
    {date:'2026-12-18', label:'快闪开始', scope:'广州天河金融城广场店 · 每天 10:00', kind:'start',
      quote:'12月18日-12月20日', sources:[teaParty]},
    {date:'2026-12-20', label:'广州快闪结束', scope:'仅限广州天河金融城广场店快闪', kind:'end',
      quote:'12月18日-12月20日', sources:[teaParty]},
    {date:'2026-12-21', label:'第二弹上新', scope:'冬日特别茶会 · 贴纸与四款可动挂件', kind:'start',
      quote:'12月21日第二弹联名周边准时上线',
      sources:[{name:'瑞幸咖啡官方微博',url:'https://sina.cn/news/detail/5376388627435588.html'},
        {name:'餐宝典 · 周边款式',url:digest,quote:'第二波（12月21日）切换为贴纸和四款可动挂件'}]}
  ]}
const report='https://socialbeta.com/campaign/29229'
const purchase={
  title:'瑞幸咖啡×《原神》',relatedTitle:'瑞幸咖啡 × 原神 桑多涅冬日茶会联名',brand:'瑞幸咖啡',ip:'原神',region:'cn',
  date:'2026-12-21',label:'第二弹上新',
  sources:[
    ['瑞幸咖啡 · 售罄通知及第二弹公告','2026-12-15','https://sina.cn/news/detail/5376388627435588.html','目前联名保温杯已售罄，其余周边仍在售卖中\n12月21日第二弹联名周边准时上线'],
    ['江山不易改 · VGTip 攻略','2026-12-10','https://vgtip.3loumao.org/article/yuan-shen-rui-xing-ka-fei-lian-1.html','四杯套餐（可预存）可得贴纸+全套4款可动挂件'],
    ['慕颜喵 · 套餐攻略','2026-12-13','https://www.sina.cn/news/detail/5375763568395374.html','指定饮品*2＋贴纸*1＋可动挂件*1（四选一）'],
    ['速发稿 · 预付渠道','2026-12-11','https://sufagao.com/news/596','多杯预付套餐则放在瑞幸App与微信小程序里售卖'],
    ['原神 · 联动公告','2026-12-10',verification.events[0].sources[0].url,verification.events[0].quote],
    ['SocialBeta · 联名饮品及配图','2026-12-16',report,'此次上新共将推出两款新品「茶会 · 浓欧蕾」与「茶会 · 朗姆欧蕾」'],
    ['慕颜喵 · 首波套餐','2026-12-13','https://www.sina.cn/news/detail/5375763568395374.html','双杯套餐｜指定饮品*2＋邀请函*1＋徽章或亚克力宝石挂件（二选一）'],
  ].map(([source,date,url,quote])=>({source,date,url,quote,checkedAt:checkedAt.slice(0,10)})),
  gap:'套餐搭配据公开攻略整理。具体售价、参与门店、券期与库存请以瑞幸下单页为准。'
}
function wave(event,rows){
  return rows.map(([label,tags,text,...refs])=>({
    label,fields:tags.split(' '),text,refs,linked:true,eventDate:event.date,eventLabel:event.label
  }))
}
purchase.facts=[
  ...wave(verification.events[0],[
    ['首波','商品 活动时间','12 月 14 日上线，饮品有茶会系列浓欧蕾和朗姆欧蕾。',5,6],
    ['首波套餐','赠品 获取方式','指定单杯配亚克力邀请函。双杯另可选徽章或宝石挂件。',2,7],
    ['售罄提醒','限定','瑞幸 12 月 15 日公告联名保温杯售罄，其他周边另看门店库存。',1],
  ]),
  ...wave(verification.events.at(-1),[
    ['第二弹','商品 活动时间','12 月 21 日上新，以下为第二弹指定套餐。',1,2,3],
    ['单杯','赠品 获取方式','配 1 张联名贴纸。',2,3],
    ['双杯','赠品 获取方式 款式','贴纸 1 张和可动挂件 1 个，哥伦比娅、达达利亚、阿蕾奇诺、奥黛塔四选一。',2,3],
    ['四杯预存','赠品 获取方式 款式','贴纸 1 张和全套 4 个挂件，每款各 1 个。',2,3],
    ['去哪找','渠道','在瑞幸 App 或微信小程序查看预付套餐，核对波次后下单。',4],
  ])
]

export const winterTea={
  id:381,digest,verification,purchase,
  reports:[
    [verification.relatedUrl,purchase.relatedTitle,'2026-12-06'],
    [report,'瑞幸咖啡 × 原神来一场冬日茶话会','2026-12-16'],
    [digest,purchase.title,'2026-12-14'],
    ['https://m.163.com/dy/article/LDI49KGO0519EGA0.html#d10','瑞幸咖啡 × 原神','2026-12-07']
  ],
  imageSource:report,
  images:['y4stGEL3Qhu6bG9x','twmDtsjTG-VBhJV-','2dft50k0KV2gCvvG','zsNm_YwKgmFdS_hZ','MV7c16LIrg-MbxAm','j_FxFx_Lc4xh4Fq7']
    .map(name=>'https://socialbeta.oss-cn-hangzhou.aliyuncs.com/upload/198246-'+name+'.jpg')
}

function blocked(x) {
  return x.changedAt || x.dateWithdrawn || x.dateConflict || x.historyDateConflict ||
    x.guideProblem || x.error || x.pending || x.verification?.events?.length===0
}

// 只给核过的原记录补充独立署名的资料，不将跨来源内容写进原文 guide。
// 正式版必须读到扩展表且该行仍无扩展。即使云端新建的扩展为空，也不覆盖。
export function applyCampaigns(items,cloud) {
  const byUrl=new Map(items.map(x=>[x.url,x]))
  const updates=new Map()
  for (const c of [winterTea]) {
    const {purchase,verification}=c
    const launch=verification.events[0].date
    const matches=c.reports.filter(([url])=>byUrl.has(url)&&(!cloud||url===verification.relatedUrl))
    if(!matches.length || !validPurchase(purchase)) continue
    const group=matches.map(([url])=>byUrl.get(url))
    if(cloud && (!cloud.detailsAvailable || cloud.byId.has(c.id) ||
       group[0].cloudId!==c.id || group[0].tier!=='featured'))continue
    if(group.some((x,i)=>blocked(x) || x.title!==matches[i][1] || x.date!==matches[i][2] ||
       x.brand!==purchase.brand || x.ip_name!==purchase.ip || x.region!==purchase.region ||
       x.product || x.start_date!==launch || x.end_date ||
       (!cloud && (x.cloudId!=null || x.verification!=null || x.id!=null && x.id!==c.id))))continue
    const reports=[...items,...group.flatMap(x=>x.dateReports||[])]
    const refs=new Set([...purchase.sources,...verification.events.flatMap(e=>e.sources)].map(s=>s.url))
    if(reports.some(r=>refs.has(r.url)&&blocked(r)))continue
    const [owner,...others]=group
    const photos=[...new Set([...owner.images||[],...c.images].filter(validPhoto))].slice(0,6)
    updates.set(owner.url,{...owner,verification,purchase,campaignLaunch:launch,
      images:photos,image_source:c.imageSource,relatedEvent:undefined})
    // 本地可能同时有微信、周刊和新报道。保留旧收藏的入口，首页和日历只显示一次。
    for (const x of others) updates.set(x.url,{...x,campaignDuplicate:true,purchase,
      relatedEvent:{url:owner.url},verification,campaignLaunch:launch})
  }
  return items.map(x=>updates.get(x.url)||x)
}
