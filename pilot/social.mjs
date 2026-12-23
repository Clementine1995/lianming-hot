import {load} from 'cheerio'
import {sourceLinks} from '../test/deepseek-guide/poster.mjs'
export function listing(html,url) {
  const $ = load(html)
  return $('.list li .tit a[href*="/campaign/"]').toArray().map(a=>({
    title:$(a).text().trim(),url:new URL($(a).attr('href'),url).href,source:'SocialBeta',
    date:$(a).closest('li').find('.date').text().match(/\d{4}-\d\d-\d\d/)?.[0]
  }))
}
export function article(html) {
  const $ = load(html)
  const body = $('.cont_cam .content').first()
  const images = body.find('img').toArray().map(el=>$(el).attr('src')?.split('?')[0]).filter(Boolean)
  body.find('script,iframe,style').remove()
  body.find('br').replaceWith('\n')
  body.find('p').each((_,p)=>{
    if (/^\s*(?:媒体|商务)?联系邮箱\s*[：:]/.test($(p).text())) $(p).before('\n')
  })
  return { title:$('title').text().split('｜SocialBeta')[0].trim(),date:$('.info_cam').text().match(/\d{4}-\d\d-\d\d/)?.[0],
    body:body.text().replace(/\[SocialBeta\]/g,'').replace(/\n+/g,'\n').trim(),
    links:sourceLinks('', $('.info_cam').html()??''),images }
}
