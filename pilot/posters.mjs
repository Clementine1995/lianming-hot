// 仅处理版权代理方「品牌动态」的纯图片公告。标题和配图分别来自正文页及同条公告的列表卡。
import {load} from 'cheerio'
import {candidates} from '../src/gallery.js'
import {posterImage} from '../src/imgcheck.js'
import {readPoster} from './local-ocr.mjs'
import {day,hash,shanghai} from './store.mjs'

const article=/^https:\/\/www\.scla\.com\.cn\/Cn\/Index\/pageView\/catid\/16\/id\/\d+\/ip\/\d+\.html$/
const card=/^https:\/\/www\.scla\.com\.cn\/Public\/Uploads\/uploadfile\/images\/\d{8}\/[\w-]+\.(?:png|jpe?g)$/i
const poster=/^https:\/\/www\.scla\.com\.cn\/Public\/Uploads\/ueditor\/upload\/image\/\d{8}\/[\w-]+\.(?:png|jpe?g)$/i
const risk=/预告|即将|暂定|计划|可能|有望|拟于|待定|疑似|据说|未.{0,4}(?:上线|上市|发售|官宣)|不.{0,3}(?:上线|上市|开售)|取消|延期|下架|截止|截至|售罄|结束|回顾|倒计时|抽奖|限时|抢先看|[?？]/
const clearAction=/上线|上市|开售|发售|上架|开卖|正式推出/
const sha=value=>typeof value==='string' && /^[a-f0-9]{64}$/.test(value)

// 不使用列表标题补详情标题，不接受导入原稿、异站图片、复用卡图或存量补缺。
export function noticePage($,html,row,date) {
  if (row.sourceId!=='scla-news' || row.existing || !article.test(row.url) || !day(date) ||
      date!==row.date || !card.test(row.image_url) || !row.brand || !row.ip_name ||
      $('.l_dtzw .l_dong').length!==1 || $('.l_dtzw .l_dong').text().trim()!==row.title ||
      $('.l_bianjqbox').length!==1 || $('.l_bianjqbox').text().trim()) return
  const images=candidates(html,'scla',row.url).flat()
  if (!images.length || !images.every(u=>poster.test(u))) return
  return {url:row.url,title:row.title,date,region:row.region,card:row.image_url,images}
}

export async function inspectNotice(notice,fetchImage=posterImage,recognize=readPoster) {
  // OCR 只排查疑点，不用于签发官宣、价格或日期。只保存核对结果，不把识别文本交给模型。
  const [cover,first]=await Promise.all([fetchImage(notice.card),fetchImage(notice.images[0])])
  if (!sha(cover?.sha256) || !sha(first?.sha256)) return
  const text=await recognize(first.bytes)
  return {...notice,sha256:cover.sha256,first:first.sha256,ocr:text?
    (risk.test(text.replace(/\s/g,''))?'待核':'已读'):'未识别'}
}

export function noticeValid(x,r,now) {
  const n=x.notice
  if (!n || !article.test(x.url) || n.url!==x.url || n.title!==x.title || n.date!==x.date ||
      n.region!==r.region || !day(n.date) || Date.parse(shanghai(now))-Date.parse(n.date)>30*86400000 ||
      !card.test(n.card) || !Array.isArray(n.images) || !n.images.length || !n.images.every(u=>poster.test(u)) ||
      !sha(n.sha256) || !sha(n.first) || n.ocr!=='已读') return false
  const title=n.title
  return !x.body && !risk.test(title) && clearAction.test(title) && /×|携手|联名|联动/.test(title) &&
    [r.brand,r.ip_name].every(s=>typeof s==='string' && s.length>=2 && title.includes(s)) &&
    !/海外|日本限定|港澳台|仅限|外服/.test(title) && n.region==='cn'
}

export function noticeCover(doc,row,html) {
  const n=doc.notice
  if (!n || row.official?.kind!=='publisher-card' || row.official.url!==doc.url ||
      row.official.quote!==doc.title || typeof html!=='string') return
  const $=load(html)
  const date=$('.l_dtzw .l_donga').text().trim().match(/(\d{4})年(\d{1,2})月(\d{1,2})日/)
  if ($('.l_dtzw .l_dong').length!==1 || $('.l_bianjqbox').length!==1 || !date || [date[1],date[2].padStart(2,'0'),date[3].padStart(2,'0')].join('-')!==n.date ||
      $('.l_dtzw .l_dong').text().trim()!==doc.title || $('.l_bianjqbox').text().trim()) return
  if (hash(candidates(html,'scla',doc.url).flat())!==hash(n.images)) return
  return {source:doc.url,article:doc.url,images:[n.card],checkedAt:doc.checkedAt,sameEvent:true,sha256:n.sha256}
}
