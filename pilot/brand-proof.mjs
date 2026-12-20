// 仅供原生采集器在列表和单篇认证信息都匹配后调用。account 来自受信配置，不能取自帖子。
import {isRumor} from '../src/collect.js'
import {brandVariants,canonicalBrand,canonicalIp,ipVariants,isBrandName} from '../src/dicts.js'
import {isEntityLike} from '../src/split.js'
import {inactive,onHold,proposalIssue,reportDays} from './admission.mjs'
import {marketOf} from './market.mjs'
import {day,shanghai} from './store.mjs'

const text=s=>typeof s==='string' && !!s.trim()
const goods=/手办|盲盒|公仔|毛绒|玩偶|挂件|摆件|积木|玩具|徽章|钥匙扣|卡牌|礼盒|周边|套餐|饮品|咖啡豆|保温杯|陶瓷杯|马克杯|背包|服饰|运动鞋|短袖|手表|暖手宝|立牌|口红|彩妆|香水|卫衣|手机壳/
const launch=/推出|开售|发售|上市|开卖|上架|预售|上线|上新/
const uncertain=/未官宣|尚未|暂未|不再|不含|不在|不参与|不发售|不推出|未推出|未发售|未开售|不会|无关|否认|辟谣|并非|取消|预告|计划|预计|有望|可能|如果|希望|传言|猜测|猜想|疑似|愿望|期待|[?？]/
const stale=/下架|售罄|售完|结束|截止|截至|限时|过期|售后|回顾|复盘|曾经|此前|上次|往期|往年|去年|上一[弹波期]|第[二三四五六七八九十2-9][弹波期]|返场|再贩|复刻|\d[日号]?\s*[至到~～—-]\s*\d/
const otherActivity=/粉丝|同人|自制|网友|投稿|转发|转载|抽奖|抽选|抽取|抽送|抽签|开奖|中奖|赠送|非卖品|虚拟|数字藏品|游戏内|皮肤|另有|另行|另款|另一款|其他产品|另一个/
const generic=/品牌|伙伴|合作方|神秘|热门|人气|知名|授权|正版|角色|全新|潮玩|限量|联动|动漫|新品|游戏|明星|系列|官方|全国|门店|中国大陆|^IP$|^\d+$/i

function pairOf(quote,brand) {
  // 只从发布品牌与紧邻的另一方取名。账号签名或「角色 × 角色」不形成合作关系。
  const names=brandVariants(brand).map(RegExp.escape).join('|')
  const licensed=new RegExp('^(?:《([^《》]{2,32})》|([\\p{L}\\p{N}· -]{2,24}?))(?:官方)?正版授权的?\\s*(?:'+names+')(?=联名|系列|限定|正式|推出)','iu').exec(quote)
  const m=licensed || new RegExp('^(?:今日|今天|官宣[：:]?)?\\s*(?:'+names+')\\s*(×|[xX]|携手|联手|与|和|获得|获|推出)\\s*'+
    '(?:《([^《》]{2,32})》|([\\p{L}\\p{N}· -]{2,24}?))\\s*(?=正版授权|联名|联动|合作|正式|推出|系列|限定|将于|，|,|在|于|手办|盲盒|公仔|毛绒)','iu').exec(quote)
  if (!m) return
  const other=(licensed?m[1]||m[2]:m[2]||m[3]).trim(), rest=quote.slice(m[0].length)
  if (!isEntityLike(other) || canonicalBrand(other)===brand || isBrandName(other) ||
      !/^[\p{L}\p{N}· -]+$/u.test(other) || /\s[xX]\s/.test(other) ||
      generic.test(other) || goods.test(other) || /[×《》]|\s[xX]\s/.test(rest)) return
  if (!licensed && /^(?:获|获得|推出)$/.test(m[1]) && !rest.startsWith('正版授权')) return
  if (!licensed && /^(?:与|和)$/.test(m[1]) && !/^(?:正式)?(?:联名|联动|合作)/.test(rest)) return
  return {ip_name:canonicalIp(other),rest}
}

export function brandProof(doc,account,now=Date.now()) {
  if (!doc || !account || ![account.id,account.name,account.cert,account.brand].every(text) ||
      doc.sourceId!=='brand-posts' || doc.accountId!==account.id || doc.accountName!==account.name ||
      doc.cert!==account.cert || !/^https:\/\/www\.sina\.cn\/news\/detail\/\d{16}\.html$/.test(doc.url))
    return {reason:'发布账号、认证或品牌身份未核实'}
  if (account.role!=='brand') return {reason:account.role==='channel'?'渠道上新，须补品牌或版权方依据':'账号仅供发现，须另核发布主体'}
  const brand=canonicalBrand(account.brand),{title,body,date,url,checkedAt}=doc,today=shanghai(now)
  if (doc.public!==true || doc.snippet || doc.truncated || onHold(doc) || !text(title) || !text(body) ||
      !day(date) || date>today || Date.parse(today)-Date.parse(date)>reportDays*86400000)
    return {brand,reason:'非近期完整公开正文或有冲突'}
  const full=title+'\n'+body
  if (isRumor(full) || /未上线|未上新|未授权|未经|未上市|未上架|无授权|不会发售|不予销售|暂不|将取消|不再销售|没有发售|未确认|待定|不属实|不实消息/.test(full) ||
      otherActivity.test(full) || inactive(full))
    return {brand,reason:'存在非定论、转发、抽奖或其他活动信号，待核'}
  if (stale.test(full) ||
      [...full.matchAll(/(20\d\d)年/g)].some(m=>m[1]<today.slice(0,4)))
    return {brand,reason:'活动时效或波次须复核'}
  const matches=[]
  for (const line of body.split(/[。！？；\n]/)) {
    const quote=line.trim()
    if (quote.length>200 || /https?:|@|[<>]/i.test(quote)) continue
    const pair=pairOf(quote,brand)
    if (!pair || !goods.test(pair.rest) || !launch.test(quote)) continue
    matches.push({...pair,quote})
  }
  if (matches.length!==1) return {brand,reason:'未找到唯一同句的品牌、合作对象、实物及发布动作'}
  // 先报告缺失的合作证据，避免把库存提醒等含有「可能」的附注误报为传闻。
  if (uncertain.test(full)) return {brand,reason:'正文含不确定或否定表述，须复核适用范围'}
  const {ip_name,quote,rest}=matches[0]
  if (/×|《/.test(title) && !ipVariants(ip_name).some(n=>title.toLowerCase().includes(n.toLowerCase())))
    return {brand,reason:'标题与实物发布句中的合作对象不一致'}
  // 排除账号、品牌和作品名里的地名。单独的定位、配送地和另一条活动不能确定市场。
  const {market:region,marketNote}=marketOf({body:rest})
  const whole=marketOf({body})
  const conflict=body.split(/[。！？；，,\n]/).some(s=>{
    const m=marketOf({body:s}).market
    return m!=='unknown' && m!==region
  })
  if (marketNote || region==='unknown' || whole.marketNote || whole.market!==region || conflict)
    return {brand,ip_name,reason:'本场活动市场不明或有冲突'}
  const official={action:'已核官宣',name:account.name,url,quote,date,region,checkedAt}
  const proof={brand,ip_name,region,official}
  const reason=proposalIssue({...proof,url,title,pub_date:date},[doc],now)
  return reason?{brand,ip_name,reason}:proof
}
