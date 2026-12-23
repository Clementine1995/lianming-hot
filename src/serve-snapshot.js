// 独立预览。浏览器仅可读取启动时的公开字段副本和已校验的正式包，不访问云库。
import { createServer } from 'node:http'
import { lstat, readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { normalizeImgUrl, publicImage } from './imgcheck.js'
import { releaseFiles, previewHandler } from './serve-release.js'
import { checkCollection } from '../pilot/collection-snapshot.mjs'

const host='127.0.0.1', port=8323
const identity='id title url brand ip_name pub_date region start_date end_date product'
const proof='source url quote date checkedAt observed'
const hidden=/\b(?:sk-|wbpk_)[\w-]{10,}|Bearer\s+\S+|(?:token|password|cookie|sharecode|api[_-]?key|密钥|密码)\s*[:=]|-----BEGIN .{0,20}PRIVATE KEY/i

function scalar(value) {
  if (value===null || typeof value==='boolean' || Number.isFinite(value)) return value
  if (typeof value!=='string' || hidden.test(value.normalize('NFKC'))) throw Error('公开字段包含非标量或敏感标记')
  return value
}
function link(url,article=false) {
  if (url===null || url==='') return url
  const anchor=article===true?/#(?:[A-Za-z][\w-]{0,63})$/:/#(?:d\d+|pair-[\w-]+)$/
  if (typeof url!=='string' || hidden.test(url) || !/^https?:\/\//i.test(url) ||
      !publicImage(normalizeImgUrl(url.replace(anchor,''))))
    throw Error('链接不符合公开来源要求')
  return url
}
function pick(record,fields) {
  const out={}
  for (const field of fields.split(' ')) {
    if (!Object.hasOwn(record,field)) continue
    out[field]=['url','image_url','image_source'].includes(field)?link(record[field],field==='url'):scalar(record[field])
  }
  return out
}
function guide(item) {
  const out=pick(item,proof+' linked text label scope gap eventDate eventLabel')
  out.fields=item.fields.map(scalar)
  if (item.bind) out.bind=pick(item.bind,identity+' revision')
  if (item.also) out.also=item.also.map(p=>pick(p,proof))
  return out
}
function event(item) {
  const out=pick(item,'date label scope kind url quote checkedAt')
  if (item.sources) out.sources=item.sources.map(p=>pick(p,'name url quote'))
  return out
}
function article(item) {
  if (item.state!=null && item.state!=='published') throw Error('快照主表包含未发布材料')
  const out=pick(item,identity+' source category image_url collab_type tier date_source')
  if (!Number.isSafeInteger(out.id) || out.id<1 || !out.url || !out.title) throw Error('公开主记录缺少 ID、链接或标题')
  let also=item.also_urls
  if (typeof also==='string' && also) also=URL.canParse(also)?[also]:JSON.parse(also)
  if (also) out.also_urls=also.map(link)
  return out
}

// B8 整改 · 已核活动信息的公开投影。主题/波次/市场来自 collection_activities（仅已建档活动），
// 来源署名来自 collab_sources（仅公开署名 url/publisher/date，不含 evidence/doc_id/片段）。
// 管理关系表、原稿、审核记录、待核候选与商品价格一律不暴露（商品仍走既有策展路径）。
function enrichPublic(rows, relations) {
  const acts=new Map(relations.collection_activities.map(a=>[a.collab_id,a]))
  const srcs=Map.groupBy(relations.collab_sources, x=>x.collab_id)
  for (const row of rows) {
    const a=acts.get(row.id)
    if (a) row.activity={theme:scalar(a.theme),wave:scalar(a.wave),market:scalar(a.market)}
    const ss=srcs.get(row.id)
    if (ss?.length) row.sources=ss.map(s=>({url:link(s.original_url,true),publisher:scalar(s.publisher),date:scalar(s.published_on)}))
  }
  return rows
}

export function snapshotForPreview(snapshot) {
  const {items,details,readAt,detailsAvailable}=snapshot
  if (typeof readAt!=='string' || !Number.isFinite(Date.parse(readAt)) || !Array.isArray(items) ||
      !Array.isArray(details) || detailsAvailable!==true) throw Error('缺少完整快照')
  if (snapshot.schemaVersion===2 || snapshot.relations) checkCollection(snapshot)
  const rows=items.map(article)
  const ids=new Set(rows.map(r=>r.id))
  if (ids.size!==rows.length || new Set(rows.map(r=>r.url)).size!==rows.length ||
      new Set(details.map(d=>d.collab_id)).size!==details.length ||
      details.some(d=>!ids.has(d.collab_id) || !['withheld','published'].includes(d.state)))
    throw Error('主记录或扩展归属不一致')
  if (snapshot.schemaVersion===2 && snapshot.relations) enrichPublic(rows, snapshot.relations)
  const published=details.filter(d=>d.state==='published').map(d=>({
    ...pick(d,'collab_id image_source checked_at state revision updated_at'),
    guide:d.guide.map(guide),events:d.events.map(event),images:d.images.map(link)
  }))
  return {readAt:new Date(readAt).toISOString(),detailsAvailable:true,items:rows,details:published}
}

export function snapshotHandler({assets},snapshot) {
  const safe=snapshotForPreview(snapshot)
  // 不提供仍连接线上服务的旧版管理页。仅内存替换页脚来源，正式文件和清单摘要始终不变。
  const local=new Map()
  for (const [path,asset] of assets) {
    if (path.startsWith('/legacy/')) continue
    if (path.endsWith('/app.js')) {
      const body=Buffer.from(asset.body.toString().replace("'云端读取 '","'本地快照 '"))
      local.set(path,{...asset,body})
    } else local.set(path,asset)
  }
  const serve=previewHandler({assets:local,cloudSnapshot:()=>safe})
  return (req,res)=>{
    // 正式读取模块按此 origin 识别本机接口。不能让其它 Host 回退到云端。
    if (req.headers.host!==host+':'+port) return res.writeHead(403).end()
    res.setHeader('Content-Security-Policy',"connect-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'")
    res.setHeader('Referrer-Policy','no-referrer')
    return serve(req,res)
  }
}

if (fileURLToPath(import.meta.url)===process.argv[1]) {
  let loadingPackage=false
  try {
    const {values:{snapshot=new URL('../pilot/local/site.json',import.meta.url)}}=
      parseArgs({options:{snapshot:{type:'string'}}})
    const stat=await lstat(snapshot)
    if (!stat.isFile()) throw Error('请输入普通快照文件')
    const source=JSON.parse((await readFile(snapshot,'utf8')).replace(/^\uFEFF/,''))
    loadingPackage=true
    const release=await releaseFiles()
    const server=createServer(snapshotHandler(release,source))
    server.on('error',e=>{
      console.error(e.code==='EADDRINUSE'?'8323 端口已被使用，请先关闭原来的预览。':'本地预览启动失败。')
      process.exitCode=1
    })
    server.listen(port,host,()=>console.log('本地快照',release.revision,source.items.length+' 条','http://'+host+':'+port+'/'))
  } catch(e) {
    // 严禁把可能包含私有数据的原始解析错误返回终端。
    if (e.code==='ENOENT') console.error(loadingPackage?
      '缺少正式包。首次使用请先运行 node src/release.js 生成静态文件，无需云库快照。':
      '未找到本地快照。请先生成 pilot/local/site.json 或通过 --snapshot 指定文件。')
    else console.error('请检查本地快照格式、公开字段或正式包校验结果。')
    process.exitCode=1
  }
}
