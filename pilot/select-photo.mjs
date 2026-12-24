// 只为已核实的单场报道选封面。图片文字不参与准入或商品提取。
import {load} from 'cheerio'
import {normalizeImgUrl,posterImage} from '../src/imgcheck.js'
import {readPoster} from './local-ocr.mjs'
import {singleScene,verifiedBody} from './recognition-protocol.mjs'
import {hash} from './store.mjs'

const compact=s=>s.normalize('NFKC').replace(/\s/g,'').toLowerCase()
const scope=/国行|港版|台版|日版|美版|欧版|大陆限定|日本限定|海外限定|国际服|国服|第[一二三四五六七八九十0-9]+[弹波期]/g
const wrongScope=(text,context)=>(text.match(scope)??[]).some(n=>!context.includes(n))
const risk=/广告|扫码|二维码|往期|上期|此前|去年|回顾|资料图|示意图|效果图|原型图|上一波|另一款|赞助|无关|其他品牌|其他活动|未官宣|传闻|取消|抽奖|优惠券|代言人|品牌大使|品牌挚友|短片|宣传片|转发|评论区|小时前|已售|立即购买|预购页面/
const joint=/联名|联动|携手|联合打造|联合推出|共同设计|×/
const order=['joint-paragraph','image-party','image-theme','image-product','image-parties','article-caption']
const blocked=/广告|扫码|二维码|资料图|示意图|赞助|往期|上一波|无关|其他|海报征集|原型图|占位|banner|advert/i

// 冻结图序、地址及图前文字，避免正文版本不变但图被调换。原始图注只留在内存。
export function photoLayout(html,url) {
  const selector=url.startsWith('https://socialbeta.com/campaign/')?'.cont_cam .content':
    /^https:\/\/(?:www|shouyou|ol)\.gamersky\.com\//.test(url)?'.Mid2L_con':null
  if (!selector || !html) return
  const $=load(html),root=$(selector).first()
  root.find('script,style,noscript,iframe,nav,aside,footer,.related,.recommend,.ad,.ads,.advert,.share,.comment').remove()
  const photos=[]
  const marker='\u0001'
  if (root.find('img').length>200 || root.text().includes(marker)) return
  root.find('img').each((index,el)=>{
    const img=$(el),a=el.attribs,figure=img.closest('figure')
    const caption=[a.alt,a.title,img.parent().attr('title'),figure.find('img').length===1?figure.find('figcaption').text():''].join(' ').trim()
    const raw=a['data-src']||a['data-original']||a['data-lazy-src']||a.src
    const link=raw && URL.canParse(raw,url)?normalizeImgUrl(new URL(raw,url).href.split('#')[0]):''
    photos.push({index,link,caption,blocked:blocked.test(caption+' '+a.class)})
  })
  if (!photos.length) return
  root.find('img').replaceWith(marker)
  const parts=root.text().split(marker)
  let block=''
  for (const p of photos) {
    const text=compact(parts[p.index].replace(/\[SocialBeta\]/g,''))
    p.first=!!text
    if (text) block=text
    p.before=block
  }
  return {photos,digest:hash(photos.map(({before,...p})=>p.first?{...p,before}:p))}
}

export function photoContext(html,doc) {
  const scene=singleScene(doc.recognition)
  if (!doc.photoDigest || doc.fragmentId || doc.recognition?.sections || !verifiedBody(doc.recognition) ||
      scene?.type!=='collab' || scene.participants.length<2 || scene.conflicts?.length) return
  const layout=photoLayout(html,doc.url)
  if (layout?.digest!==doc.photoDigest) return
  const names=scene.participants.map(p=>compact(p.name))
  const body=compact(doc.body)
  if (!names.every(n=>n.length>=2 && body.includes(n))) return
  const products=(scene.products??[]).map(p=>compact(p.name)).filter(n=>n.length>=3 && body.includes(n))
  const people=(scene.contextParties??[]).filter(p=>['creator','spokesperson'].includes(p.role)).map(p=>compact(p.name))
  const photos=new Map()
  for (const p of layout.photos) {
    const caption=compact(p.caption),text=p.before
    const all=s=>names.every(n=>s.includes(n))
    const hasProduct=products.some(n=>text.includes(n))
    const paired=text.split(/[。!?;]/).some(line=>all(line) && joint.test(line))
    const explicit=all(caption) && joint.test(caption)
    const unsafe=p.blocked || !!caption && !explicit && caption!=='游民星空' ||
      wrongScope(caption,text) || risk.test(caption) || risk.test(text.slice(-100)) || people.some(n=>text.includes(n) || caption.includes(n))
    const local=paired || hasProduct && names.some(n=>text.includes(n)) && joint.test(text)
    const entry={...p,unsafe,explicit,local,paired,hasProduct}
    for (const link of new Set([p.link,p.link.replace(/([/_])small_(\d+)/,'$1origin_$2')])) {
      if (link) photos.set(link,photos.has(link)?null:entry)
    }
  }
  const priority=link=>{
    const p=photos.get(link)
    return !p || p.unsafe?0:p.explicit?4:p.local?3:p.hasProduct?2:1
  }
  return {photos,priority,names,products,people,scene}
}

export async function choosePhoto(context,report,options={}) {
  const {photos,names,products,people,scene}=context
  let best
  const stats={tested:0,failed:0,readable:0}
  for (const c of report.candidates) {
    const p=photos.get(c.url)
    if (!p || p.unsafe || !p.explicit && !p.local && !p.hasProduct || c.kind!=='article' || report.repeated.includes(c.sha256)) continue
    let text=''
    try {
      stats.tested++
      const file=await (options.posterImage??posterImage)(c.url)
      if (file?.sha256!==c.sha256) { stats.failed++;continue }
      text=compact(await (options.readPoster??readPoster)(file.bytes))
    } catch { stats.failed++;continue }
    if (text) stats.readable++
    if (wrongScope(text,p.before) || risk.test(text) || people.some(n=>text.includes(n))) continue
    if (text.length>500) continue
    const hit=names.filter(n=>text.includes(n))
    // 双语原名允许图中只印中文，仍要求图前同句写全各方及明确的联名企划。
    const bilingual=scene.participants.some(p=>{
      const short=p.name.match(/^([\p{Script=Han}]{2,})\s+[a-zA-Z]{3,}$/u)?.[1]
      return short && text.includes(short)
    })
    const product=products.some(n=>p.before.includes(n) && text.includes(n))
    const dual=hit.length===names.length
    if (!dual && /×/.test(text)) continue
    const title=p.before.split(/[。!?:]/).slice(-2).join('')
    const namedProduct=products.some(n=>names.every(name=>n.includes(name)) && p.before.includes(n) && joint.test(n))
    const heading=title.match(/联名([\u4e00-\u9fff]{2,8}?)(?:上线|上市|首发)/)?.[1]
    const theme=compact(scene.theme?.text??'')
    let basis
    if (p.explicit && (!joint.test(text) || dual || product)) basis='article-caption'
    else if (dual && (p.local || joint.test(text))) basis='image-parties'
    else if (p.paired && bilingual && /联名单品|联名系列/.test(text) && /联名企划|联名系列/.test(p.before)) basis='image-party'
    else if (p.local && hit.some(n=>n.length>=3) && (product || p.paired && !joint.test(text))) basis='image-party'
    else if (/联名|联动|限定/.test(text) && joint.test(p.before) &&
        (product || namedProduct && heading && text.includes(heading))) basis='image-product'
    else if (theme.length>=5 && p.before.includes(theme) && text.includes(theme) && p.local) basis='image-theme'
    else if (!joint.test(text) && p.first && p.before.length<=300 && !risk.test(p.before) &&
        !/截图|微博|视频|发文|网友|回复|大促|转述|平台|旧款/.test(p.before) &&
        (p.paired && (p.hasProduct || /联名系列|联名企划|联名活动|联名快闪|主题快闪|联动体验/.test(p.before)) ||
         p.local && products.some(n=>p.before.includes(n) && joint.test(n) && names.some(name=>n.includes(name))))) basis='joint-paragraph'
    if (!basis) continue
    const rank=order.indexOf(basis)
    if (!best || rank>best.rank) best={candidate:c,rank,basis,position:p.index+1}
    if (p.explicit || dual) break
  }
  return {best,stats}
}
