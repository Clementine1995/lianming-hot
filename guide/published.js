import { articles } from './articles.js'

const byId = new Map(articles.map(a=>[a.id,a]))
const identity = ['url','title','brand','ip_name','pub_date','region']

// 对已发布的原句标明适用范围。匹配不上原句的新版报道不套用旧标签。
const store = 'https://www.scla.com.cn/Cn/Index/pageView/catid/18/id/'
export function scopedGuide(x,guide,events) {
  if (x.url===store+'4931/ip/18.html' &&
    events.some(e=>e?.kind==='end'&&e.date==='2026-12-13'&&e.label==='先行预约截止')) {
    return guide.filter(f=>f.text!=='相关周边商品已在圆谷官方线上商店「圆谷商店ONLINE」开启先行预约！')
  }
  if (x.url!==store+'4930/ip/18.html') return guide
  return guide.map(f=>{
    if (/^▪(?:欧布奥特曼 小玩偶挂件|红凯 小玩偶挂件|欧布奥特曼 生写照片)｜/.test(f.text)) return {...f,label:'线上店'}
    if (/^▪(?:T 恤（欧布奥特曼 An unforgettable memory～难忘的记忆～）|欧布奥特曼 擦手巾|欧布奥特曼 红凯 “辛苦了！” 挂件|欧布奥特曼 剪影贴纸收藏套装)｜/.test(f.text))
      return {...f,label:'门店限定'}
    return f
  })
}

export function sourcedEvent(x,e) {
  if (x.url==='https://www.gamersky.com/news/202611/2256024.shtml' && e?.date==='2026-12-13' &&
    e.kind==='end' && e.quote==='12月13日（周日）22:5=（北京时间）') {
    return {...e,url:x.url,quote:'为庆祝本次联动，游戏首次推出限时75折优惠，活动将持续至12月13日22:59（北京时间）'}
  }
  if (e?.sources===undefined && e?.url!==x.url && typeof e?.url==='string' &&
    /^https:\/\//i.test(e.url) && URL.canParse(e.url) && !new URL(e.url).username && !new URL(e.url).password)
    return {...e,sources:[{name:'日期来源',url:e.url}]}
  return e
}

// 只修饰仍存在的同一条云记录。扩展一旦撤回、新增或改版，完全以云端为准。
export function withPublished(x,detail,available) {
  const cloud = detail?.state==='published' ? detail : undefined
  const article = byId.get(x.id)
  if (!article || identity.some(k=>article[k]!==x[k])) return cloud
  // 已排除的旧闻在扩展服务异常时也不能重新推荐。
  if (article.omit && !available) return {...cloud,omit:true}
  if (!available || detail && !cloud || x.tier!=='featured' ||
    (detail ? detail.revision!==article.revision || detail.updated_at!==article.updated_at : article.revision!==null)) {
    return cloud
  }
  const out={...cloud}
  if (article.omit) out.omit=true
  if (!out.images?.length && article.images?.length) {
    out.images=article.images
    out.image_source=x.url
  }
  if (!out.guide?.length && article.guide?.length) out.guide=article.guide
  if (!out.events?.length && article.events?.length) {
    out.events=article.events
    out.checked_at=article.checked_at
  }
  return out
}
