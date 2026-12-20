// 只追溯自采报道直接列出的、由已核实品牌运营的新闻栏目。社交平台账号和任意外链不能自证身份。
import {load} from 'cheerio'
import {isRumor} from '../src/collect.js'
import {canonicalBrand} from '../src/dicts.js'
import {publicImage} from '../src/imgcheck.js'
import {day} from './store.mjs'
import {marketOf} from './market.mjs'
import {inactive,proposalIssue} from './admission.mjs'

function owner(url,publishers) {
  if (!publicImage(url) || !/^https:\/\/[\w.-]+\/[\w./-]+$/.test(url)) return
  const u=new URL(url)
  return publishers.find(p=>p.origin===u.origin && u.pathname.startsWith(p.path) &&
    u.pathname.length>p.path.length && p.path.endsWith('/'))
}
const same=(a,b)=>a.replace(/\/$/,'')===b.replace(/\/$/,'')
const risk=s=>isRumor(s) || inactive(s) || /售罄|往期|暂未|预计|计划|洽谈|未确认|未官宣|预告|限时|截止|截至|未发售|不参与|回顾|可能|疑似/.test(s)

export async function readPublisher(doc,publishers,read) {
  if (!doc.body || !doc.links?.length || doc.existing || doc.conflict || doc.dateConflict) return
  const matches=doc.links.filter(url=>owner(url,publishers))
  if (matches.length!==1) return
  const url=matches[0], p=owner(url,publishers)
  try {
    const $=load(await read(url))
    const refs=[$('link[rel=canonical]').attr('href'),$('meta[property="og:url"]').attr('content')]
    if (refs.some(ref=>ref && !same(new URL(ref,url).href,url))) return
    if ($(p.body).length!==1 || $(p.published).length!==1) return
    const time=$(p.published)
    const date=(time.attr('datetime')||time.text().trim()).match(/^(\d{4})[-年./](\d{1,2})[-月./](\d{1,2})(?:日|T|$)/)
    if (!date) return
    const published=[date[1],date[2].padStart(2,'0'),date[3].padStart(2,'0')].join('-')
    if (!day(published) || !day(doc.date) || published>doc.date ||
      Date.parse(doc.date)-Date.parse(published)>7*86400000) return
    const root=$(p.body)
    root.find('script,style,iframe,noscript,nav,footer,aside,.related,.share,.comment,.recommend').remove()
    root.find('p,br,li').after('\n')
    const body=root.text().trim()
    if (body.length>20000 || risk(body)) return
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
  } catch { /* 官网无法核实仍保留原报道待核 */ }
}

export function publisherProof(doc,row,now,publishers) {
  const release=doc.publisher
  if (!release || !doc.links?.includes(release.url) || !doc.body?.includes(release.quote)) return
  const p=owner(release.url,publishers)
  if (!p || !row.brand || canonicalBrand(p.brand)!==row.brand || row.region!==p.region ||
      risk(doc.body) || risk(release.quote)) return
  const official={url:release.url,quote:release.quote,date:release.date,
    name:p.brand+'官网',region:p.region,action:'已核官宣',checkedAt:doc.checkedAt}
  if (publicImage(release.image) && new URL(release.image).hostname===p.imageHost)
    official.pressImage=release.image
  if (!proposalIssue({...row,official},[doc],now)) return official
}
