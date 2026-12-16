// serve.js —— 本地静态预览服务（npm run preview）
// 只服务本项目文件，绑定 127.0.0.1；线上展示走 WorkBuddy 发布，不依赖本脚本。
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { join, extname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const port = Number(process.env.PORT || 8321)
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
    const body = await readFile(file)
    res.writeHead(200, { 'Content-Type': (MIME[extname(file)] || 'application/octet-stream') + '; charset=utf-8' })
    res.end(body)
  } catch {
    res.writeHead(404)
    res.end('not found')
  }
}).listen(port, '127.0.0.1', () => {
  console.log(`preview: http://127.0.0.1:${port}/index.html?preview=1`)
})
