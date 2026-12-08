// 重新抓 test/fixtures.json 里 discovery 用例的正文（正文会随时间变化，规则也会跟着变）。
// 新增用例：往 fixtures.json 里加一条 { kind, tier, title, url, source, body: '' }，再跑本脚本。
// 用法：node test/refresh-fixtures.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import { load } from 'cheerio'
import { fetchHtml } from '../src/collect.js'

const path = new URL('./fixtures.json', import.meta.url)
const data = JSON.parse(readFileSync(path, 'utf8'))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const pick = (source, html) => {
  const $ = load(html)
  $('script,style,noscript').remove()
  let body = String(source || '').startsWith('游民星空') ? $('.Mid2L_con').first().text() : ''
  if (!body.trim()) body = $('body').text()
  return body.replace(/\s+/g, ' ').trim().slice(0, 3000)
}

let ok = 0
let fail = 0
for (const e of data.items) {
  if (e.tier !== 'discovery') continue
  try {
    e.body = pick(e.source, await fetchHtml(e.url))
    delete e.fetchError
    ok++
  } catch (err) {
    e.body = ''
    e.fetchError = String(err && err.message ? err.message : err)
    fail++
  }
  await sleep(400)
}
writeFileSync(path, JSON.stringify(data, null, 2), 'utf8')
console.log(`正文已刷新：成功 ${ok}，失败 ${fail}`)
