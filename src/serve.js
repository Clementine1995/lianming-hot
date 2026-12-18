// serve.js —— 本地静态预览服务（npm run preview）
// 只服务本项目文件，绑定 127.0.0.1；线上展示走 WorkBuddy 发布，不依赖本脚本。
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { join, extname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { extractGuide } from './guide.js'
import { pickDateContext, dateWithdrawn } from '../guide/date-evidence.js'

const root = fileURLToPath(new URL('..', import.meta.url))
const replay = process.argv.includes('--replay-guide')
const port = Number(process.env.PORT || (replay ? 8322 : 8321))
// 旧快照也可回放日期规则。只发摘录，正文缓存不对浏览器开放。
async function previewData() {
  const read = async path => JSON.parse(await readFile(join(root, path), 'utf8'))
  const data = await read('data/lianming.json')
  const cache = await read('data/guide-cache.json').catch(e=>{if(e.code==='ENOENT')return {};throw e})
  const types = replay && new Map((await read('sources.json')).sources.map(s => [s.id, s.type]))
  for (const x of data.items) {
    const body=cache[x.url]
    if(replay) x.guide=extractGuide(x,body?.text,types.get(x.sourceId))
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
  '.ico': 'image/x-icon',
}

createServer(async (req, res) => {
  let p
  try { p = decodeURIComponent(req.url.split('?')[0]) }
  catch { res.writeHead(400).end(); return }
  if (p === '/') p = '/index.html'
  else if (p.endsWith('/')) p += 'index.html'
  const file = join(root, p)
  if (!file.startsWith(root) || !/^\/(?:index\.html|(?:assets|guide|design-preview)\/[\w./-]+|data\/(?:lianming|status-review)\.json)$/.test(p) || p.includes('..')) {
    res.writeHead(403)
    res.end('forbidden')
    return
  }
  try {
    const body = p === '/data/lianming.json' ? await previewData() : await readFile(file)
    res.writeHead(200, { 'Content-Type': (MIME[extname(file)] || 'application/octet-stream') + '; charset=utf-8' })
    res.end(body)
  } catch {
    res.writeHead(404)
    res.end('not found')
  }
}).listen(port, '127.0.0.1', () => {
  console.log(`preview: http://127.0.0.1:${port}/index.html?preview=1`)
})
