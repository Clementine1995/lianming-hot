import { load } from 'cheerio'

export function listing(html,url) {
  const $ = load(html)
  const items = new Map()
  for (const el of $('article.item')) {
    const a = $(el).find('h3 a[href*="/main/html/rd/p/"]').first()
    if (!a.length) continue
    const href = new URL(a.attr('href'),url).href
    items.set(href,{url:href,title:a.text().trim(),source:'PR TIMES',
      date:$(el).find('time').attr('datetime')?.slice(0,10)})
  }
  return [...items.values()]
}

export function article(html) {
  const $ = load(html)
  const region = $('article #press-release-body').first()
  const issuer = $('article a[href*="company_id"]').first().text().trim()
  const title = $('article #press-release-title').first().text().trim()
  const date = $('article time').first().attr('datetime')?.slice(0,10)
  region.find('script,style,iframe').remove()
  region.find('br').replaceWith('\n')
  region.find('p,li,h2,h3,h4,td,tr,div').append('\n')
  const body = region.text().replace(/https?:\/\/[^\s　）】。]+/g,'').split(/\n/)
    .map(s=>s.trim()).filter(s=>s && !/問[い合]|連絡先|担当者|@|メール|TEL[：: ]|電話番号|プレスリリースに関し|\d{2,4}-\d{2,4}-\d{4}/i.test(s)).join('\n')
  return { title,date,issuer,body,links:[],images:[] }
}
