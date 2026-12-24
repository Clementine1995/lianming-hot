// 只追溯自采报道直接列出的、由已核实品牌运营的新闻栏目。社交平台账号和任意外链不能自证身份。
import { BODY_LIMIT } from './collection-schema.mjs'
import {load} from 'cheerio'
import {isRumor} from '../src/collect.js'
import {canonicalBrand} from '../src/dicts.js'
import {publicImage} from '../src/imgcheck.js'
import {day} from './store.mjs'
import {marketOf} from './market.mjs'
import {inactive,proposalIssue} from './admission.mjs'
import {citedLines,singleScene,ownsParty,sentences} from './recognition-protocol.mjs'

export function owner(url,publishers) {
  if (!publicImage(url) || !/^https:\/\/[\w.-]+\/[\w./-]+$/.test(url)) return
  const u=new URL(url)
  return publishers.find(p=>p.origin===u.origin && u.pathname.startsWith(p.path) &&
    u.pathname.length>p.path.length && p.path.endsWith('/'))
}
const same=(a,b)=>a.replace(/\/$/,'')===b.replace(/\/$/,'')
const risk=s=>isRumor(s) || inactive(s) || /售罄|往期|暂未|预计|计划|洽谈|未确认|未官宣|预告|限时|截止|截至|未发售|不参与|回顾|可能|疑似/.test(s)

export async function readPublisher(doc,publishers,read,onPage) {
  if (!doc.body || !doc.links?.length || doc.existing || doc.conflict || doc.dateConflict) return
  const matches=[...new Set(doc.links.filter(url=>owner(url,publishers)))]
  if (matches.length!==1 && !onPage) return
  for (const url of matches) {
    const p=owner(url,publishers)
    const page={url,source:p.brand+'官网',sourceId:'linked-publisher',via:doc.url}
    const proof=await readPage(doc,p,read,page)
    onPage?.(page)
    if (matches.length===1) return proof
  }
}

async function readPage(doc,p,read,page) {
  const {url}=page
  try {
    const $=load(await read(url))
    const refs=[$('link[rel=canonical]').attr('href'),$('meta[property="og:url"]').attr('content')]
    if (refs.some(ref=>ref && !same(new URL(ref,url).href,url))) return
    if ($(p.body).length!==1 || $(p.published).length!==1) return
    const time=$(p.published)
    const date=(time.attr('datetime')||time.text().trim()).match(/^(\d{4})[-年./](\d{1,2})[-月./](\d{1,2})(?:日|T|$)/)
    if (!date) return
    const published=[date[1],date[2].padStart(2,'0'),date[3].padStart(2,'0')].join('-')
    if (!day(published)) return
    const root=$(p.body)
    root.find('script,style,iframe,noscript,nav,footer,aside,.related,.share,.comment,.recommend').remove()
    root.find('p,br,li').after('\n')
    const body=root.text().trim()
    const heading=$('h1').first().text().trim() || $('title').first().text().trim()
    Object.assign(page,{title:heading||body.split('\n')[0],titleOrigin:heading?'官网标题':'官网正文首行',
      body,date:published,public:true})
    if (!day(doc.date) || published>doc.date || Date.parse(doc.date)-Date.parse(published)>7*86400000) return
    if (body.length>BODY_LIMIT || risk(body)) return
    const {market,marketNote}=marketOf({body})
    if (marketNote || market!==p.region) return
    // 同一完整发布句必须在官网和报道里逐字出现，避免把另一个波次的报道套上官宣。
    const quotes=body.split(/[。！？；\n]/).map(s=>s.trim()).filter(s=>s.length>=12 && s.length<=180 &&
      !/https?:|@|[<>]/i.test(s) && doc.body.includes(s) && /推出|开售|上市|上架|发售|开卖|上线/.test(s) &&
      /联名|联动|携手|×|合作/.test(s) && /礼盒|联名款|周边|系列|套餐|限定款|主题店|快闪店|商品|饮品/.test(s))
    if (quotes.length!==1) return
    const result={url,date:published,quote:quotes[0]}
    const image=$('meta[property="og:image"]').attr('content')
    if (publicImage(image) && new URL(image).hostname===p.imageHost &&
        root.find('img').toArray().some(el=>$(el).attr('src')===image)) result.image=image
    return result
  } catch(e) { page.failure=Number.isInteger(e.status)?'HTTP '+e.status:'官网读取失败' }
}

export function publisherProof(doc,row,now,publishers) {
  if (doc.sourceId==='linked-publisher') {
    const p=owner(doc.url,publishers),scene=singleScene(doc.recognition)
    if (!p || !doc.via || scene?.announcement!=='claimed' ||
        !(canonicalBrand(p.brand)===row.brand && (scene.issuer?canonicalBrand(scene.issuer.name)===row.brand:scene.participants.some(p=>canonicalBrand(p.name)===row.brand)) ||
          ownsParty(scene,sentences(doc.body)) && canonicalBrand(scene.publisherRelation.owner)===canonicalBrand(p.brand)) ||
        row.region!=='unknown' && (row.region!==p.region || !scene.marketEvidence?.length)) return
    const {refs,lines}=citedLines({participants:scene.participants,issuer:scene.issuer,publisherRelation:scene.publisherRelation},doc.body)
    if (!scene.issuer && (!/联名|联动|携手|×/.test(lines.join('')) || !/官宣|宣布|推出|上线|发布|开售|开启/.test(lines.join('')))) return
    const official={url:doc.url,date:doc.date,quote:lines.join(''),refs,
      name:doc.source,region:row.region,action:'已核官宣',checkedAt:doc.checkedAt}
    if (!proposalIssue({...row,official},[doc],now)) return official
    return
  }
  const release=doc.publisher
  if (!release || !doc.links?.includes(release.url) || !doc.body?.includes(release.quote)) return
  const p=owner(release.url,publishers)
  if (!p || !row.brand || canonicalBrand(p.brand)!==row.brand || row.region!==p.region ||
      !doc.recognition && risk(doc.body) || risk(release.quote)) return
  const official={url:release.url,quote:release.quote,date:release.date,
    name:p.brand+'官网',region:p.region,action:'已核官宣',checkedAt:doc.checkedAt}
  if (publicImage(release.image) && new URL(release.image).hostname===p.imageHost)
    official.pressImage=release.image
  if (!proposalIssue({...row,official},[doc],now)) return official
}
