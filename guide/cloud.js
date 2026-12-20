// WorkBuddy 公开只读接口。管理写入只走受信工具。
import { linkedPurchase, validGuideFact, validPhoto } from './info.js'
import { withPublished, scopedGuide, sourcedEvent } from './published.js'
import { applyCampaigns } from './campaigns.js'
import { applyReviewedImages, applyProductNotes } from './quality.js'

const endpoint='https://lianming.app.workbuddy.host/.cloud/database/rest/'
const headers={'x-wb-webapp-access-key':'wbpk_xJcfplAzA3ksc3kOcjhCiz_skTBoN3RjKP4OxECxFEmspRn7G2wpQSF',Prefer:'count=exact'}

export async function readTable(table,select,request=fetch){
  const key=table==='collabs'?'id':'collab_id'
  async function page(options){
    const query=new URLSearchParams({select,...options})
    const res=await request(endpoint+table+'?'+query,{headers,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)})
    if(!res.ok)throw Object.assign(new Error(table+' HTTP '+res.status),{status:res.status})
    const rows=await res.json()
    const match=res.headers.get('content-range')?.match(/\/(\d+)$/)
    // WorkBuddy 跨域未开放 Content-Range，浏览器靠游标追到已知最大 ID。
    if(!Array.isArray(rows)||(!match&&typeof window==='undefined'))throw new Error(table+' 响应缺少行数')
    return {rows,count:match?Number(match[1]):null}
  }
  const top=await page({select:key,order:key+'.desc',limit:1})
  if(!top.rows.length&&!top.count)return []
  const max=top.rows[0]?.[key]
  if(!Number.isSafeInteger(max)||max<=0)throw new Error(table+' 主键异常')
  const out=[]
  let cursor=0
  while(cursor<max){
    const {rows,count}=await page({order:key+'.asc',limit:200,and:'('+key+'.gt.'+cursor+','+key+'.lte.'+max+')'})
    if(!rows.length||(top.count!==null&&count!==top.count-out.length))throw new Error(table+' 分页期间数据变化，请重试')
    for(const row of rows){
      const id=row[key]
      if(!Number.isSafeInteger(id)||id<=cursor||id>max)throw new Error(table+' 分页顺序异常')
      cursor=id
      out.push(row)
    }
  }
  if(cursor!==max||(top.count!==null&&out.length!==top.count))throw new Error(table+' 数据不完整')
  return out
}

export async function cloudSnapshot(full=false,request=fetch){
  const fields='id,url,title,brand,ip_name,product,source,pub_date,category,region,image_url,collab_type,start_date,end_date'
  const [items,details]=await Promise.all([
    readTable('collabs',full?'*':fields+',tier,date_source,also_urls',request).catch(error=>{
      // 旧库缺少新列时保留详情、历史搜索和收藏，未分级的行不自动进入推荐。
      if(full||error.status!==400)throw error
      return readTable('collabs',fields,request)
    }),
    readTable('collab_details',full?'*':'collab_id,guide,images,image_source,events,checked_at,state,revision,updated_at',request)
      .catch(error=>{console.warn('扩展表不可用',error.message);return null})
  ])
  if(!items.length||new Set(items.map(x=>x.url)).size!==items.length)throw new Error('主表为空或链接重复')
  return {readAt:new Date().toISOString(),items,details:details||[],detailsAvailable:details!==null}
}

const web=url=>typeof url==='string'&&/^https?:\/\//i.test(url)&&URL.canParse(url)
export function publicData({items,details,detailsAvailable,readAt}){
  const byId=new Map(details.map(x=>[x.collab_id,x]))
  const rows=items.map(x=>{
    if(!web(x.url)||!x.title)throw new Error('无效来源 '+x.id)
    const raw=byId.get(x.id)
    // 静态图文可能补出一条虚拟扩展，校验日历版本必须看原始云记录。
    const calendarDetail=detailsAvailable!==true?undefined:raw?{
      state:raw.state,revision:raw.revision,updated_at:raw.updated_at,
      eventCount:Array.isArray(raw.events)?raw.events.length:null
    }:null
    const d=withPublished(x,raw,detailsAvailable===true)
    const events=Array.isArray(d?.events)?d.events.map(e=>sourcedEvent(x,e)):[]
    const guide=Array.isArray(d?.guide)?scopedGuide(x,d.guide.filter(f=>validGuideFact(x,f)),events):[]
    const images=Array.isArray(d?.images)?d.images.filter(validPhoto).slice(0,6):[]
    const cover=validPhoto(x.image_url)?x.image_url:''
    return {...x,cloudId:x.id,date:x.pub_date,calendarDetail,guide,image_url:cover,omit:d?.omit===true,
      purchase:detailsAvailable===true && !d?.omit ? linkedPurchase(x,raw) : undefined,campaignLaunch:undefined,
      images:[...new Set([cover,...images].filter(Boolean))].slice(0,6),
      image_source:web(d?.image_source)?d.image_source:null,
      verification:d?{checkedAt:d.checked_at,events}:undefined}
  })
  const context={byId,detailsAvailable}
  const campaigns=applyCampaigns(applyReviewedImages(rows,context),context)
  return {readAt,detailsAvailable,items:applyProductNotes(campaigns,context)}
}

// 正常浏览与正式站共用公开数据。只有明确的本机调试入口才能读取采集文件。
export function useLocalPreview(localHost,params){
  return localHost && !params.has('id') && params.get('cloud')!=='1' &&
    (params.get('local')==='1' || params.has('pilot') || params.get('admin')==='1')
}

export async function readCloud(){
  if (typeof location!=='undefined' && location.origin==='http://127.0.0.1:8323') {
    const res=await fetch('/__public.json',{cache:'no-store',redirect:'error'})
    if(!res.ok)throw new Error('公开快照读取失败')
    return publicData(await res.json())
  }
  return publicData(await cloudSnapshot())
}
