import { BODY_LIMIT } from './collection-schema.mjs'
import { grouped, offers } from '../test/deepseek-guide/group.mjs'
import { verifyCollab } from '../src/verify.js'
import { extractGuide } from '../src/guide.js'
import { isRumor } from '../src/collect.js'
import { hash } from './store.mjs'
import { byline, supplement } from './literal.mjs'
import { resultToFacts } from './collection-schema.mjs'
import { bodyInput, citedLines, sentences, singleScene } from './recognition-protocol.mjs'

const changes = /撤回|撤销|作废|更正|取消发售|延期|改期|暂停发售|推迟|辟谣|中止|販売停止|お詫び|訂正/
const commercial = /联名|联动|合作|联手|携手|跨界|联合|コラボ|タイアップ|共同企画|共同開発|×/
const material = /推出|上新|限定|系列|新品|礼盒|联名款|周边|首发|上架|发售|开售|预售|售卖|上市|开卖|店铺|套餐|门店|登场|上线|开启|販売|発売|予約|グッズ|商品|アイテム|店舗/
const noSale = /暂未|尚未|不在|没有|不会|不予|未曾|不再|并非|不含|不送|不赠|无赠品|不参与|不适用|不发售|未上线|未开售|已结束|售罄|售完了|完売|対象外|販売終了|予定なし/
const compact = s => s.replace(/\s+/g,'')
const instruction = '\n先判断正文有无明确、已公开的本次实体商品合作。若有，facts 首条必须为 ["合作",["合作方原名","另一方原名"],[原句编号]]，多方可列至4方，优先准确品牌及IP/作品名，不把代言人、推荐人、引语、广告、合作意向、往届合作当本次合作。每个名字逐字出自所引正文，最多4句，其中包含本次合作和推出实物的依据。只有游戏内活动、纯广告宣传、普通新品或不确定则只返回 {"facts":[]}。' +
  '\n之后按上面格式提取本次购买资料。特别保留未上线的市场、限量范围、指定套餐随机获得、首发与后续开售所在门店及日期，用“限制”注明排除地区。媒体报道日、主题氛围店和往届数量不得当成本次开售、购买渠道或限量。日文保留日文原文和円，类别为中文。含分地区、分批发售的句子要引用完整。'

export function plan(doc) {
  if (doc.unavailable) return {skip:'本次未读到原文'}
  if (doc.body.length > BODY_LIMIT) return {skip:'长文超出单次范围'}
  // 已识别正文只复用本版有出处的候选。缺证、失败或延期均不生成第二份付费请求。
  if (doc.recognition) {
    const {docId,inputHash,requestId,reason}=doc.recognition
    const scene=singleScene(doc.recognition)
    if (!scene || scene.docId!==docId || inputHash!==hash(bodyInput(doc)) || scene.type!=='collab' ||
        !['claimed','reported'].includes(scene.announcement) || !scene.products?.length)
      return {skip:reason||'缺同版合作商品依据，待核'}
    return {lines:sentences(doc.body),requestId,scene}
  }
  const all = doc.title + '\n' + doc.body
  if (changes.test(all)) return {skip:'变更或撤回信号'}
  if (isRumor(doc.title) || /网传|尚未官宣|暂未确认|联名信|请愿|正在洽谈|有意合作|仅为猜测|噂|未確定/.test(doc.body)) return {skip:'传闻或非合作信号'}
  if (!commercial.test(all) || !material.test(doc.body)) return {skip:'未找到实体合作线索'}
  const {lines,payload} = grouped(doc)
  const args = JSON.parse(payload)
  args.messages[0].content += instruction
  const input = JSON.stringify(args)
  return { lines, payload:input, id:hash([doc.url,doc.date,input]) }
}

function parties(lines, row) {
  if (!Array.isArray(row) || row.length !== 3 || row[0] !== '合作') return
  const [,names,refs] = row
  if (!Array.isArray(names) || names.length<2 || names.length>4 || !Array.isArray(refs) ||
      !refs.length || refs.length>4 || refs.some(i=>!Number.isSafeInteger(i) || i<1 || i>lines.length)) return
  const evidence = refs.map(i=>lines[i-1])
  if (names.some(n=>typeof n !== 'string' || n.trim().length<2 || n.length>50 ||
      !evidence.some(line=>line.includes(n)))) return
  const labels = names.map(n=>n.toLowerCase().replace(/[^\p{L}\p{N}]/gu,''))
  if (labels.some(s=>!s) || new Set(labels).size!==labels.length) return
  // 多方署名可能同时有母品牌和支线，仍需至少两个互不包含的实体。
  if (!labels.some(a=>labels.some(b=>!a.includes(b) && !b.includes(a)))) return
  const text = evidence.join('')
  if (!commercial.test(text) || !(material.test(text) || /联名.{0,8}(?:单品|款)/.test(text))) return
  return { names, refs, evidence }
}

function caution(f) {
  const text = compact(f.evidence.join(''))
  if (f.type === '限制' && /^(?:仅|部分|个别)[^，。；]{1,18}店[^，。；]{0,8}售罄。?$/.test(text)) return ''
  if (f.type !== '限制' && noSale.test(text)) return '否定、库存或范围限制'
  if (/此前|去年|上次|初次合作|前回|昨年|首次合作.{0,30}(?:限量|仅)/.test(text) &&
      !(f.type==='商品' && /此番.{1,40}以此前.{1,80}为蓝本打造/.test(text) &&
        text.split('为蓝本打造').at(-1).includes(compact(f.subject)))) return '可能涉及往届'
  if (f.type === '渠道') {
    const clause = text.split(/[，。；]/).find(s=>s.includes(compact(f.subject))) || text
    if (/主题氛围|氛围店|仅供展示|抽签|抽奖|抽选|応募|抽選/.test(clause)) return '仅活动或抽选入口'
    if (/活动现场/.test(clause) && !/现场(?:发售|开卖|售卖)/.test(clause)) return '仅活动现场'
    if (/抽签/.test(text) && !/抽签/.test(clause) && /官网.{0,20}发售/.test(clause)) return ''
  }
  if (f.type === '时间' && !/(?:\d{1,2}月\d{1,2}日|\d+[./-]\d+|即日|即刻|本日|今天|今日|现已|现正)/.test(text.normalize('NFKC'))) return '时间不明确'
  if (f.type.endsWith('价') && /送料|以上|抽選|プレゼント|割引|相当|購入特典|お買い上げ|[~〜～]|から/.test(text)) return '非明确售价'
  if (f.type === '商品' && /赠品|免费赠|满赠|抽奖|抽选|プレゼント|非売品|購入特典/.test(text)) return '赠物或奖品待区分'
  if (f.type === '赠品' && !/抽奖|抽取|有机会|加购|换购|不确定|未确定|抽选/.test(text)) {
    const offer = text.match(/(?:购买|下单|消费(?!者))[^，。；]{0,18}?(?:即可(?:随机)?(?:获得|拥有)|凭小票领取)[^，。；]*/)?.[0]
    if (offer && (offer.includes(compact(f.subject)) || compact(f.subject).includes(offer))) return ''
    if (offer && /周边/.test(f.subject) && text.includes(compact(f.subject)+'，消费者'+offer)) return ''
  }
  if (f.type === '渠道' && f.warning === '没有直购或预订依据' &&
      /上架|首发|开卖|発売|販売|予約受付/.test(text) && !/抽|赠|兑换|応募/.test(text)) return ''
  if (f.type === '渠道' && /门店供应/.test(compact(f.subject)) && /指定.{1,35}门店供应/.test(text)) return ''
  if (f.type === '商品' && /展示车|仅供展示|概念样品/.test(text)) return '展示物，未确认销售'
  return f.warning
}

// 模型可能沿用“合作方数组”格式。仅解包原文短语，所有短语仍逐项校验编号、金额和同篇引文。
function unpack(row) {
  if (!Array.isArray(row) || !Array.isArray(row[1])) return [row]
  const [type,phrases,refs,amount] = row
  if (row.length===3 && phrases.length===2 && typeof phrases[0]==='string' &&
      Array.isArray(phrases[1]) && typeof refs==='string' && /价$/.test(type)) return [[type,...phrases,refs]]
  if (phrases.length===2 && typeof phrases[0]==='string' && Array.isArray(phrases[1]) && row.length===2)
    return [[type,...phrases]]
  if (row.length===3 && Array.isArray(refs) && typeof refs[0]==='string' &&
      Array.isArray(refs[1]) && JSON.stringify(refs[1])===JSON.stringify(phrases[1]))
    return [[type,...phrases]]
  if (phrases.every(p=>typeof p==='string') && phrases.length<=10 && (row.length===3 ||
      (row.length===4 && phrases.length===1 && typeof amount==='string')))
    return phrases.map(p=>[type,p,...row.slice(2)])
  return [row]
}

export function analyze(doc, job, result) {
  if (job.scene) {
    const {scene,lines}=job
    const {refs,lines:evidence}=citedLines(scene,doc.body)
    const facts=resultToFacts(scene).map(([type,subject,amount,refs])=>({
      type,subject,amount,refs,evidence:refs.map(n=>lines[n-1])
    }))
    const restrictions=scene.products.flatMap(p=>p.limits??[])
    return {names:scene.participants.map(p=>p.name),refs,evidence,facts,restrictions,
      rules:[],rejected:[],warnings:(scene.conflicts??[]).map(c=>c.text),
      method:'模型与原文核对',status:doc.previous?'正文已改待比':'候选'}
  }
  const rules = job.skip ? [] : extractGuide(doc,doc.body)
  const empty = { rules, facts:[], rejected:[], names:[], warnings:[] }
  if (job.skip) return {...empty, status:job.skip}
  const rows = job.rows ?? result?.rows ?? []
  const inferred = parties(job.lines,rows[0])
  const pair = inferred || parties(job.lines,byline(doc.title,job.lines))
  if (!pair) return {...empty, status:!result ? '等待模型' : result.error || (rows.length ? '合作方证据待核' : '未识别实体合作')}
  const verified = verifyCollab({...doc, brand:pair.names[0],ip_name:pair.names[1]},true)
  const jp = doc.feed === 'jp'
  // 合作句与明确发售句相距较远时，只有同一商品名在两句都出现才补足动作依据。
  const sale = verified.reasons.length===1 && verified.reasons[0].includes('官方措辞') &&
    job.lines.some(s=>/现已.{0,60}发售/.test(s) && pair.evidence.some(q=>
      s.match(/^[^，。]{4,45}(?=定价|售价)/)?.[0] && q.includes(s.split(/定价|售价/)[0])))
  const established = jp ? !!doc.issuer && /コラボ|タイアップ|共同企画|共同開発/.test(pair.evidence.join('')) &&
    /販売|発売|予約受付|取扱店舗/.test(doc.body) : verified.pass || sale
  const { facts, rejected } = offers(job.lines,inferred ? rows.slice(1).flatMap(unpack) : [])
  const warnings = []
  if (!established) warnings.push(...(jp ? ['缺合作或发售措辞'] : verified.reasons))
  const restrictions = job.lines.filter(s=>compact(s).split(/[，。；]/).some(part=>
    noSale.test(part) && /上线|售|参与|门店|适用|领取|赠|下单|购买|対象外|完売/.test(part)))
  for (const f of facts) f.warning = caution(f)
  if (established) supplement(job.lines,facts)
  if (!inferred) {
    warnings.push((!result ? '未调用模型' : result.error || '模型未给出可核对的合作方')+'，按原文署名补出')
    for (const ref of pair.refs) {
      const line = job.lines[ref-1]
      const product = line.match(/官方周边|联名周边|联名限定系列|联名商品/)?.[0]
      if (product) facts.push({type:'商品',subject:product,amount:'',refs:[ref],evidence:[line],warning:'',literal:true})
    }
  }
  for (const line of job.lines) {
    const m = line.match(/已于\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/)
    if (m && +m[1]===+doc.date.slice(5,7) && +m[2]>+doc.date.slice(-2)) {
      warnings.push('原文“已于”的日期晚于报道日，首轮时间待核')
      for (const f of facts) if (f.evidence.includes(line) && f.subject.includes(m[0])) f.warning='发生时间与报道日冲突'
    }
  }
  return { ...pair, rules, facts, rejected, warnings, restrictions, method:inferred?'模型与原文核对':'原文署名',
    status:!established ? '合作语境待核' : doc.previous ? '正文已改待比' : '候选' }
}
