import { load } from 'cheerio'
import { poster } from '../test/deepseek-guide/poster.mjs'
import { hash } from './store.mjs'

// 案例原链只读公众号短地址。无法取得正文或发布身份时绝不升级来源等级。
export const originalURL = url => /^https:\/\/mp\.weixin\.qq\.com\/s\/[\w-]{12,50}$/.test(url)
export const imageURL = url => /^https:\/\/socialbeta\.oss-cn-hangzhou\.aliyuncs\.com\/upload\/[\w-]+\.jpe?g$/i.test(url)

async function download(url, image) {
  const res = await fetch(url,{redirect:'manual',signal:AbortSignal.timeout(12000)})
  if (!res.ok) throw Error('HTTP '+res.status)
  if (!res.headers.get('content-type')?.includes(image?'image/jpeg':'text/html')) throw Error('类型不符')
  const chunks = []
  let bytes = 0
  for await (const chunk of res.body) {
    if ((bytes += chunk.length)> (image?5000000:2500000)) throw Error('超大文件')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

export async function follow(rows, previous, photos) {
  const jobs = []
  const next = {...previous}
  let requested = 0
  for (const row of rows) {
    if (row.status!=='候选' || !row.url.startsWith('https://socialbeta.com/')) continue
    const from = row.links?.find(originalURL)
    const update = {...previous[row.id]}
    if (from && requested++<6) {
      const at = new Date().toISOString()
      try {
        const $ = load(await download(from,false))
        const publisher = $('#js_name').text().trim()
        const content = $('#js_content').text().trim()
        update.original = {url:from,at,status:publisher && content ? '读到正文，待比对发布者和日期' : '未读到有效正文',
          publisher, fingerprint:content?hash(content):null}
      } catch(e) {
        update.original = {url:from,at,status:/^HTTP \d+$/.test(e.message)?e.message:'读取失败'}
      }
    }
    if (photos && !row.facts.some(f=>!f.warning && f.type.endsWith('价')) && /套餐|周边|赠品|礼盒/.test(row.body)) {
      update.photos ||= []
      for (const url of (row.images||[]).filter(imageURL)) {
        if (photos<=0) break
        const found = update.photos.find(p=>p.url===url)
        if (found?.id) continue
        photos--
        const info = {url,at:new Date().toISOString()}
        try {
          const preview = url+'?x-oss-process=image/resize,w_1000'
          const {id,payload,ranges,sha256} = poster(preview,await download(preview,true))
          Object.assign(info,{id,ranges,sha256,preview})
          jobs.push({id,payload})
        } catch { info.error='图片无法读取或规格不符' }
        update.photos = update.photos.filter(p=>p.url!==url).concat(info)
      }
    }
    next[row.id] = update
  }
  return {next,jobs}
}

export function evidence(extra, ledger) {
  if (!extra) return
  return {...extra,photos:extra.photos?.map(photo=>{
    const record = ledger[photo.id]
    const quotes = (record?.rows || []).filter(r=>Array.isArray(r) && r.length===2 &&
      Number.isSafeInteger(r[0]) && r[0]>0 && r[0]<=photo.ranges.length &&
      typeof r[1]==='string' && r[1].length<=70 && !/https?:\/\//i.test(r[1]))
    return {...photo,quotes}
  })}
}
