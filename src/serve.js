// serve.js —— 本地静态预览服务（npm run preview）
// 只服务本项目文件，绑定 127.0.0.1；线上展示走 WorkBuddy 发布，不依赖本脚本。
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { join, extname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { extractGuide } from './guide.js'
import { guideIssue } from '../guide/info.js'
import { pickDateContext, dateWithdrawn } from '../guide/date-evidence.js'

const root = fileURLToPath(new URL('..', import.meta.url))
const replay = process.argv.includes('--replay-guide')
const pilot = process.argv.includes('--pilot')
const port = Number(process.env.PORT || (pilot ? 8324 : replay ? 8322 : 8321))
// 旧快照也可回放日期规则。只发摘录，正文缓存不对浏览器开放。
async function previewData(path) {
  const read = async path => JSON.parse(await readFile(join(root, path), 'utf8'))
  const data = await read(path)
  const cache = await read('data/guide-cache.json').catch(e=>{if(e.code==='ENOENT')return {};throw e})
  if (path==='/data/status-review.json') {
    for (const row of data.items) {
      if (row.local?.guide?.length) row.local.guideProblem=guideIssue(row.local,cache)
    }
    return JSON.stringify(data)
  }
  data.replayGuide=replay
  const types = replay && new Map((await read('sources.json')).sources.map(s => [s.id, s.type]))
  for (const x of data.items) {
    const body=cache[x.url]
    if(replay) x.guide=extractGuide(x,body?.text,types.get(x.sourceId))
    x.guideProblem=guideIssue(x,cache)
    if(x.guideProblem)x.guide=[]
    if(body && !(Date.parse(x.dateContextAt)>=Date.parse(body.at))) Object.assign(x,{
      dateContext:pickDateContext(x,body),dateWithdrawn:dateWithdrawn(x,body),dateContextAt:body.at})
  }
  return JSON.stringify(data)
}
const MIME = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
}

export async function previewHandler(req, res) {
  let p
  const [path] = req.url.split('?')
  try { p = decodeURIComponent(path) }
  catch { res.writeHead(400).end(); return }
  // Guide 的脚本、样式和图片使用相对路径。切换目录时保留分享、日历和预览参数。
  if (['/', '/index.html', '/guide', '/legacy'].includes(p)) {
    const target = p === '/legacy' ? '/legacy/' : '/guide/'
    const query = req.url.slice(path.length) || (pilot && target === '/guide/' ? '?pilot=all' : '')
    return res.writeHead(302, { Location: target + query, 'Cache-Control': 'no-store' }).end()
  }
  if (p.endsWith('/')) p += 'index.html'
  if (replay && p === '/guide/index.html') {
    const params = new URLSearchParams(req.url.slice(path.length))
    if (!params.has('local') && !params.has('id') && params.get('cloud') !== '1') {
      params.set('local','1')
      return res.writeHead(302, { Location:'/guide/?'+params, 'Cache-Control':'no-store' }).end()
    }
  }
  if (p === '/legacy/index.html' || p.startsWith('/legacy/assets/')) p = p.slice('/legacy'.length)
  if (pilot && p==='/data/pilot.json') {
    const view=new URLSearchParams(req.url.split('?')[1]).get('view')
    if (!['all','new','compare','ready'].includes(view)) return res.writeHead(400).end()
    try {
      const {preview}=await import('../pilot/preview.mjs')
      const data=preview(view)
      res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'})
      res.end(JSON.stringify(data))
    } catch { res.writeHead(503).end('review unavailable') }
    return
  }
  const file = join(root, p)
  if (!file.startsWith(root) || !/^\/(?:index\.html|(?:assets|guide|design-preview)\/[\w./-]+|data\/(?:lianming|status-review)\.json)$/.test(p) || p.includes('..')) {
    res.writeHead(403)
    res.end('forbidden')
    return
  }
  try {
    const body = p.startsWith('/data/') ? await previewData(p) : await readFile(file)
    res.writeHead(200, { 'Content-Type': (MIME[extname(file)] || 'application/octet-stream') + '; charset=utf-8', 'Cache-Control':'no-store' })
    res.end(body)
  } catch {
    res.writeHead(404)
    res.end('not found')
  }
}

if (fileURLToPath(import.meta.url) === process.argv[1]) {
  createServer(previewHandler).listen(port, '127.0.0.1', () => {
    console.log(`Guide 2.0  http://127.0.0.1:${port}/guide/${pilot?'?pilot=all':replay?'?local=1':''}`)
  })
}
