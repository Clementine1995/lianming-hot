// 仅供原生采集器在列表和单篇认证信息都匹配后调用。account 来自受信配置，不能取自帖子。
import {accountPost} from '../src/account-platforms.js'
import {isRumor} from '../src/collect.js'
import {brandVariants,canonicalBrand,canonicalIp,ipVariants,isBrandName} from '../src/dicts.js'
import {isEntityLike} from '../src/split.js'
import {inactive,onHold,proposalIssue,reportWindow,virtualOnly} from './admission.mjs'
import {marketOf} from './market.mjs'
import {classifyPublisher} from './evidence.mjs'
import {day,shanghai} from './store.mjs'
import {singleScene,citedLines,verifiedBody,sceneText,ownsParty,sentences,denied} from './recognition-protocol.mjs'

const text=s=>typeof s==='string' && !!s.trim()
const goods=/手办|盲盒|公仔|毛绒|玩偶|挂件|摆件|积木|玩具|徽章|钥匙扣|卡牌|礼盒|周边|套餐|饮品|咖啡豆|保温杯|陶瓷杯|马克杯|背包|服饰|运动鞋|短袖|手表|暖手宝|立牌|口红|彩妆|香水|卫衣|手机壳/
const launch=/推出|开售|发售|上市|开卖|上架|预售|上线|上新/
// 官宣语义：合作已由一方公开宣布。要求「官宣/宣布/官方公布」等明确动作，或「正式+发布动词」。
const announced=/官宣|宣布|官方(?:正式)?(?:公布|发布|确认)|正式(?:官宣|宣布|发布|公布|上线|发售|开售|推出|上市)/
const uncertain=/未官宣|尚未|暂未|不再|不含|不在|不参与|不发售|不推出|未推出|未发售|未开售|不会|无关|否认|辟谣|并非|取消|预告|计划|预计|有望|可能|如果|希望|传言|猜测|猜想|疑似|愿望|期待|[?？]/
const stale=/下架|售罄|售完|结束|截止|截至|限时|过期|售后|回顾|复盘|曾经|此前|上次|往期|往年|去年|上一[弹波期]|返场|再贩|复刻|\d[日号]?\s*[至到~～—-]\s*\d/
const otherActivity=/粉丝|同人|自制|网友|投稿|转发|转载|抽奖|抽选|抽取|抽送|抽签|开奖|中奖|赠送|非卖品|虚拟|数字藏品|游戏内|皮肤|另有|另行|另款|另一款|其他产品|另一个/
const generic=/品牌|伙伴|合作方|神秘|热门|人气|知名|授权|正版|角色|全新|潮玩|限量|联动|动漫|新品|游戏|明星|系列|官方|全国|门店|中国大陆|^IP$|^\d+$/i
// 波次「第 N 弹/波」是同一企划的独立场次，不是过期信号（A13）。
const waveRe=/第[一二三四五六七八九十百\d]+[弹波期]/
// 不指向本场合作活动的句子（另有活动/其他产品等），不得作为市场依据。
const scopeNoise=/另有|其他活动|其他产品|另一个|另一场|另一款|往期|上一[波弹期]/

function pairOf(quote,brand) {
  // 只从发布品牌与紧邻的另一方取名。账号签名或「角色 × 角色」不形成合作关系。
  // 允许品牌在后（反向标题「EXO × 泡泡玛特」），也允许品牌在前。
  const names=brandVariants(brand).map(RegExp.escape).join('|')
  const entity='(?:《([^《》]{2,32})》|([\\p{L}\\p{N}· -]{2,24}?))'
  const licensed=new RegExp('^'+entity+'(?:官方)?正版授权的?\\s*(?:'+names+')(?=联名|系列|限定|正式|推出)','iu').exec(quote)
  const forward=new RegExp('^(?:今日|今天|官宣[：:]?)?\\s*(?:'+names+')\\s*(×|[xX]|携手|联手|与|和|获得|获|推出)\\s*'+
    entity+'\\s*(?=正版授权|联名|联动|合作|正式|推出|系列|限定|将于|，|,|在|于|手办|盲盒|公仔|毛绒)','iu').exec(quote)
  const reverse=new RegExp('^(?:今日|今天|官宣[：:]?)?\\s*'+entity+'\\s*(×|[xX]|携手|联手|与|和)\\s*'+
    '(?:'+names+')\\s*(?=联名|联动|合作|正式|推出|系列|限定|将于|，|,|在|于|手办|盲盒|公仔|毛绒)','iu').exec(quote)
  const which=licensed?0:forward?1:reverse?2:-1
  const m=licensed||forward||reverse
  if (!m) return
  // licensed/reverse 时另一方在 × 之前，forward 时另一方在 × 之后。
  const other=(which===1?(m[2]||m[3]):(m[1]||m[2])).trim()
  const rest=quote.slice(m[0].length)
  if (!isEntityLike(other) || canonicalBrand(other)===brand || isBrandName(other) ||
      !/^[\p{L}\p{N}· -]+$/u.test(other) || /\s[xX]\s/.test(other) ||
      generic.test(other) || goods.test(other) || /[×《》]|\s[xX]\s/.test(rest)) return
  const joiner=which===1?m[1]:which===2?m[3]:undefined
  if (which===1 && /^(?:获|获得|推出)$/.test(joiner) && !rest.startsWith('正版授权')) return
  if (which!==0 && /^(?:与|和)$/.test(joiner) && !/^(?:正式)?(?:联名|联动|合作)/.test(rest)) return
  return {ip_name:canonicalIp(other),rest}
}

function brandProofInternal(doc,account,now=Date.now()) {
  if (!doc || !account || ![account.id,account.name,account.cert,account.brand].every(text) ||
      doc.accountId!==account.id || doc.accountName!==account.name ||
      doc.cert!==account.cert || (account.platform ? doc.sourceId!==account.sourceId || doc.identity?.platform!==account.platform :
        doc.sourceId!=='brand-posts' || !accountPost(doc.url)))
    return {reason:'发布账号、认证或品牌身份未核实'}
  const supportOnly=account.role==='lead' || account.role==='channel'
  if (account.role!=='brand' && !(doc.recognition && account.role==='copyright') && !supportOnly)
    return {reason:'账号仅供发现，须另核发布主体'}
  // B4 A14：账号角色之外，还要按认证主体、数字 ID 与运营主体核验发布主体真实性。
  // 同名个人号、冒用、转载不升级；认证不是公司全名或官方主体与品牌不对应时不签发。
  const publisher=classifyPublisher(account,{post:account.platform?doc:undefined})
  if (!supportOnly && !publisher.verified) return {reason:publisher.reason||'发布主体未核实'}
  const brand=canonicalBrand(account.brand),{title,body,date,url,checkedAt}=doc,today=shanghai(now)
  if (doc.public!==true || doc.snippet || doc.truncated || onHold(doc) || !text(title) || !text(body) ||
      !day(date) || date>today)
    return {brand,reason:'非完整公开正文或日期异常'}
  // 同一发文窗口内仍须核认证主体、原文和发布动作。
  // 已有独立核实的同场活动期/未来节点由结构化 start_date/end_date 走 gap 补缺路径，不在此判断。
  const age=(Date.parse(today)-Date.parse(date))/86400000
  if (age>reportWindow) return {brand,reason:'超过 90 天，无已核活动节点，归档'}
  if (doc.recognition) {
    const scene=singleScene(doc.recognition)
    const party=scene?.participants.find(p=>p.role==='brand')
    const ip=scene?.participants.find(p=>p.role==='ip')
    const text=sceneText(body,doc.recognition)
    if (!['claimed','reported'].includes(scene?.announcement) || denied(text) || /转发微博|转载自|转自@/.test(text))
      return {reason:'本场宣布主体或原帖证据待核'}
    const owned=ownsParty(scene,sentences(body)) && canonicalBrand(scene.publisherRelation.owner)===brand
    const self=scene.participants.find(p=>canonicalBrand(p.name)===brand)
    const {refs,lines}=citedLines({participants:scene.participants,issuer:scene.issuer,publisherRelation:scene.publisherRelation},body)
    const core=lines.join('')
    // 报道式措辞只接受独立认证的品牌自发、明确展示外部作品商品的原帖。
    const merchandise=publisher.verified && account.role==='brand' && self && !scene.issuer &&
      scene.participants.length===2 && scene.participants.some(p=>p!==self && ['character','ip'].includes(p.role) &&
        core.includes(p.name) && (core.replaceAll('#'+p.name+'#','').includes(p.name) ||
          lines.some(l=>l.includes('#'+p.name+'#') && [...l.matchAll(/#([^#]{4,18})#/g)].some(m=>
            lines.some(t=>t.includes(self.name) && t.replaceAll('的','').includes(m[1]) && /第.{1,3}弹/.test(t))))) &&
        (scene.products?.some(t=>t.name.includes(p.name)) || /系列|毛绒|公仔|手办|挂件/.test(core))) &&
      /即将上线|发售中|闪亮登场|正式.{0,10}上演|开售|上市/.test(core) &&
      !/即将官宣|抽奖|代言|猜测|疑似|预告片|自有IP|未授权|尚未确认/.test(text)
    if (scene.announcement==='reported' && !merchandise) return {reason:'本场宣布主体或原帖证据待核'}
    const direct=merchandise || (scene.issuer?canonicalBrand(scene.issuer.name)===brand && (account.role==='copyright' || !!self):
      self && scene.participants.every(p=>core.includes(p.name)) && /联动|联名|携手|×/.test(core) &&
        /官宣|推出|发布|开启|上线|登场|开售|揭晓/.test(core))
    if (!owned && !direct) return {reason:'本场宣布主体、参与方或所属关系待核'}
    if (account.role==='channel') {
      const subject=owned?scene.publisherRelation.subject:scene.issuer?.name??self.name
      const joint=new RegExp(RegExp.escape(subject)+'(?:中国|官方)?\\s*(?:正式|宣布|官宣)?\\s*(?:联合|携手|联手|×|[xX]\\s|(?:与|和)[^。！？；]{1,48}?(?:联名|合作|联动|共同推出))')
      const reverse=new RegExp('(?:×|\\s[xX]\\s|携手|联合|联手)\\s*@?'+RegExp.escape(subject))
      if (!lines.some(line=>joint.test(line) || reverse.test(line))) return {reason:'渠道缺本场直接合作依据'}
    }
    const region=scene.market
    const official={action:'已核官宣',name:account.name,url,quote:lines.join(''),refs,date,region,checkedAt}
    const proof={brand:party?canonicalBrand(party.name):null,ip_name:ip?canonicalIp(ip.name):null,region,official}
    const reason=proposalIssue({...proof,url,title,pub_date:date},[doc],now)
    return reason?{reason}:proof
  }
  const full=title+'\n'+body
  if (isRumor(full) || /未上线|未上新|未授权|未经|未上市|未上架|无授权|不会发售|不予销售|暂不|将取消|不再销售|没有发售|未确认|待定|不属实|不实消息/.test(full) ||
      otherActivity.test(full) || inactive(full))
    return {brand,reason:'存在非定论、转发、抽奖或其他活动信号，待核'}
  if (stale.test(full) ||
      [...full.matchAll(/(20\d\d)年/g)].some(m=>m[1]<today.slice(0,4)))
    return {brand,reason:'活动时效或波次须复核'}
  // 免费回退路径：品牌帖不送模型。先找「品牌 × IP」合作双方（正/反向，双方同句是合作真实性锚），
  // 再从全文取官宣动作、市场、商品与发售依据（可跨句，不强制同句）。
  // 无商品、无日期时仍可建基础预告（价格、商品、日期留空）。
  const lines=body.split(/[。！？；\n]/).map(s=>s.trim()).filter(s=>s && s.length<=200 && !/https?:|@|[<>]/i.test(s))
  // 1. 唯一合作双方：至少一句含「品牌 × IP」（正/反向）。多个不同对象 → 待核。
  const ipNames=[...new Set(lines.map(line=>pairOf(line,brand)).filter(Boolean).map(p=>p.ip_name))]
  if (ipNames.length!==1) return {brand,reason:'未找到唯一同句的品牌与合作对象'}
  const ip_name=ipNames[0]
  // 2. 官宣语义：官宣动作或发售动作（看正文，标题只是发现线索，其措辞不得替正文）。
  //    合作本身已由 pairOf 提取「品牌 × IP / 授权」结构保证。
  if (!(announced.test(body) || launch.test(body)))
    return {brand,ip_name,reason:'未找到明确官宣或发售动作'}
  // 3. 先报告缺失的合作证据，避免把库存提醒等含有「可能」的附注误报为传闻。
  if (uncertain.test(full)) return {brand,ip_name,reason:'正文含不确定或否定表述，须复核适用范围'}
  // 4. 仅游戏内/虚拟联动、无实体商品：不属于实体周边联名。
  if (virtualOnly(title,body)) return {brand,ip_name,reason:'仅游戏内联动，未证实实体活动或商品'}
  if (/×|《/.test(title) && !ipVariants(ip_name).some(n=>title.toLowerCase().includes(n.toLowerCase())))
    return {brand,ip_name,reason:'标题与合作对象不一致'}
  // 5. 市场：从本活动相关句子取（排除配送地、拍摄地、作品名及「另有活动」等噪声句）。
  const scopeLines=lines.filter(l=>!scopeNoise.test(l))
  const whole=marketOf({body:scopeLines.join('。')})
  if (whole.marketNote)
    return {brand,ip_name,reason:'本场活动市场不明'}
  const region=whole.market
  const conflict=scopeLines.some(s=>{
    const m=marketOf({body:s}).market
    return m!=='unknown' && m!==region
  })
  if (conflict) return {brand,ip_name,reason:'本场活动市场不明或有冲突'}
  // 6. 波次与企划（供 A13 同场/分场依据）。「第二弹」等是独立波次，不是过期。
  const wave=full.match(waveRe)?.[0]??null
  const themeMatch=full.match(/属于([^。！？；，,\n]+?)(?=第[一二三四五六七八九十百\d]+[弹波期]|[。！？；，,\n]|$)/)
  const theme=themeMatch?.[1]?.trim()||null
  // 7. 一手官宣：引文取含双方的那一句（官宣句），跨句细节由正文与市场共同承载。
  const quote=lines.find(line=>pairOf(line,brand))??lines[0]
  const official={action:'已核官宣',name:account.name,url,quote,date,region,checkedAt}
  const proof={brand,ip_name,region,official,...(wave?{wave}:{}),...(theme?{theme}:{})}
  const reason=proposalIssue({...proof,url,title,pub_date:date},[doc],now)
  return reason?{brand,ip_name,reason}:proof
}

// 线索与渠道账号只有通过本帖身份和正文双重核验才可签发。
export function brandProof(doc,account,now=Date.now()) {
  const result=brandProofInternal(doc,account,now)
  if (!['lead','channel'].includes(account?.role)) return result
  if (result.official && verifiedBody(doc.recognition) && classifyPublisher(account,{post:doc}).verified && !/已撤回/.test(sceneText(doc.body,doc.recognition))) return result
  const support=!result?.reason && result.brand && result.ip_name ? {
    kind:'brand-post-support', brand:result.brand, ip_name:result.ip_name,
    region:result.region, url:doc.url, date:doc.date, quote:result.official?.quote,
  } : undefined
  const {official,...rest}=result??{}
  return {...rest, ...(support?{support}:{}), reason:result?.reason||'账号仅作辅助证据，不能单独证明发布主体'}
}
