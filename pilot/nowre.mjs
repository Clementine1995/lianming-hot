import { load } from 'cheerio'
import { day, shanghai } from './store.mjs'

export function rssDates(xml) {
  const $ = load(xml,{xml:true})
  const dates = new Map()
  for (const el of $('channel > item')) {
    const url = $(el).children('link').text().trim()
    const id = url.match(/^https:\/\/nowre\.com\/[\w-]+\/(\d+)\//)?.[1]
    const time = $(el).children('pubDate').text().trim()
    if (id && $(el).children('guid').text().trim()==='https://nowre.com/?p='+id &&
        Number.isFinite(Date.parse(time))) dates.set(url,shanghai(time))
  }
  return dates
}

// NOWRE 经常只展示月日。仅近期分类页允许补年份，保留推断标记。相对小时不反推日期。
function dateOf(raw,today) {
  if (day(raw)) return raw
  const m = raw.match(/^([A-Z][a-z]{2}) (\d{1,2})$/)
  if (!m) return ''
  const month = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ').indexOf(m[1])+1
  if (!month) return ''
  const year = Number(today.slice(0,4))
  for (const y of [year,year-1]) {
    const date = [y,String(month).padStart(2,'0'),m[2].padStart(2,'0')].join('-')
    if (day(date) && date<=today && Date.parse(today)-Date.parse(date)<32*86400000) return date
  }
  return ''
}
export function listing(html,url,today) {
  const $ = load(html)
  return $('.nowre-list-item').toArray().flatMap(el=>{
    const a = $(el).find('.nowre-list-item-title a[href]').first()
    if (!a.length) return []
    return [{url:new URL(a.attr('href'),url).href,title:a.text().trim(),source:'NOWRE',
      date:dateOf($(el).find('.item-time').first().text().trim(),today)}]
  })
}
export function article(html,url,today) {
  const $ = load(html)
  const wrap = $('#main-left')
  const content = wrap.find('.info-common-cont').first()
  const raw = wrap.find('.item-time').first().text().trim()
  const links = content.find('.info-common-source a[href]').toArray().flatMap(a=>{
    const href = $(a).attr('href')
    if (!URL.canParse(href)) return []
    const u = new URL(href)
    return u.protocol==='https:' && !u.username && !u.password ? [u.origin+u.pathname] : []
  })
  content.find('script,style,.info-common-source,.info-common-credits,iframe').remove()
  content.find('p,br').append('\n')
  return { title:wrap.find('h1').first().text().trim(), date:dateOf(raw,today),
    dateNote:day(raw)?'':'原页 '+raw+'，年份按近期列表推定',
    links,images:[],body:content.text().trim().replace(/\n+/g,'\n') }
}
