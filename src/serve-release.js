// npm run preview:release。启动时锁定一个发布版本，重新构建后需重启。
import { createServer } from 'node:http'
import { readFile, readdir, realpath } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { extname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const host = '127.0.0.1', port = 8323
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
  '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2',
}

// 只使用 live 清单。校验所有文件后再导入对应版本的云端读取模块。
export async function releaseFiles() {
  const root = new URL('../data/releases/',import.meta.url)
  const { revision, files } = JSON.parse(await readFile(new URL('latest.json',root),'utf8'))
  if (!/^[a-f0-9]{16}$/.test(revision)) throw Error('发布版本错误')
  const base = new URL(revision+'/live/',root)
  const directory = fileURLToPath(base)
  if (await realpath(base) !== resolve(directory)) throw Error('发布目录不能经链接跳转')
  const assets = new Map()
  const expected = Object.keys(files).filter(key=>key.startsWith('live/'))
  for (const file of await readdir(base,{recursive:true,withFileTypes:true})) {
    if (file.isDirectory()) continue
    const key = relative(directory,join(file.parentPath,file.name)).replaceAll('\\','/')
    const hash = files['live/'+key]
    const type = types[extname(key)]
    if (!file.isFile() || !type || !/^[\w.-]+(?:\/[\w.-]+)*$/.test(key) || !hash)
      throw Error('发现未批准的文件或链接 '+key)
    const body = await readFile(new URL(key,base))
    if (createHash('sha256').update(body).digest('hex') !== hash) throw Error('发布文件摘要不符 '+key)
    assets.set('/'+key,{type,body})
  }
  const modulePath = assets.has('/static/cloud.js') ? '/static/cloud.js' : '/v-'+revision+'/cloud.js'
  if (assets.size !== expected.length || !assets.has('/index.html') || !assets.has(modulePath))
    throw Error('发布包不完整')
  const { cloudSnapshot } = await import(new URL(modulePath.slice(1),base))
  if (typeof cloudSnapshot !== 'function') throw Error('发布包缺少公开读取接口')
  return {revision,assets,cloudSnapshot}
}

export function previewHandler({assets,cloudSnapshot}) {
  return async (req,res)=>{
    res.setHeader('Cache-Control','no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    if (![host+':'+port,'localhost:'+port].includes(req.headers.host)) return res.writeHead(403).end()
    if (!['GET','HEAD'].includes(req.method)) return res.writeHead(405,{Allow:'GET, HEAD'}).end()
    if (req.url === '/__public.json' && req.method === 'GET') {
      res.setHeader('Content-Type','application/json; charset=utf-8')
      try {
        // 参数、目标和请求头均由发行包固定。浏览器只拿公开快照，在前端合并同版静态内容。
        const snapshot = await cloudSnapshot(false)
        res.end(JSON.stringify(snapshot))
      } catch {
        res.writeHead(502).end(JSON.stringify({error:'公开数据读取失败，请稍后重试。'}))
      }
      return
    }
    const path = req.url.split('?',1)[0]
    const asset = assets.get(path.endsWith('/') ? path+'index.html' : path)
    if (!asset) return res.writeHead(404).end()
    res.writeHead(200,{'Content-Type':asset.type,'Content-Length':asset.body.length})
    res.end(req.method === 'HEAD' ? undefined : asset.body)
  }
}

if (fileURLToPath(import.meta.url) === process.argv[1]) {
  const release = await releaseFiles()
  createServer(previewHandler(release)).listen(port,host,()=>{
    console.log('发布预览',release.revision,release.assets.size+' 个文件','http://'+host+':'+port+'/')
  })
}
