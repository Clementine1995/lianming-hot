// 只构建 Guide 2.0，开发资料和旧管理站均不进入发布包。
import { readFileSync, readdirSync, mkdirSync, writeFileSync, realpathSync, existsSync } from 'node:fs'
import { resolve, relative, join } from 'node:path'
import { stampImages } from '../guide/info.js'
import { reviews } from '../guide/quality-data.js'
import { features, greetings } from '../guide/feed.js'
import { picks } from '../guide/media.js'
import { optimizeReleaseImages } from './release-images.js'
import { buildLayout, hash } from './release-layout.js'

const root = resolve(import.meta.dirname,'..')
const read = name => readFileSync(join(root,'guide',name))
const source = {}
for (const name of ['index.html','style.css','calendar.css','app.js','media.js','feed.js','cloud.js',
  'published.js','articles.js','campaigns.js','quality.js','quality-data.js','shopping-data.js',
  'calendar-evidence.js','status.js','date-evidence.js','interest.js','info.js','calendar.js','calendar-art.js']) {
  source[name] = read(name).toString()
}
source['verified.js'] = 'export const verified = {}'
source['app.js'] = source['app.js'].replace(/^const localHost = [^\n]+/m,'const localHost = false')
const fontDir = 'fonts/xiaolai-preview/'
for (const name of readdirSync(join(root,'guide',fontDir)).sort()) {
  if (/^(?:style\.css|OFL\.txt|4306-sub\d+\.woff2)$/.test(name)) {
    const body = read(fontDir+name)
    source[fontDir+name] = name.endsWith('.css') ? body.toString() : body
  }
}

// 封面只收录仍有引用的精选、轮播和核对过的商品图。
const covers = [...picks,...features.map(f=>'feature-'+f.id),...reviews.map(r=>'quality-'+r.bind.id)]
const images = {}
for (const name of ['courier.png','courier-full.png','courier-reach.png',...stampImages,
  ...covers.map(id=>'covers/'+id+'.jpg').sort()]) {
  if (!/^(?:covers\/[\w.-]+\.jpg|(?:mascot-poses\/)?courier[\w-]*\.png)$/.test(name))
    throw Error('图片路径不合法 '+name)
  images[name] = read(name)
}
const optimized = await optimizeReleaseImages(images)
// 贺卡和限定贴纸已有网页版，按原分辨率进入同一份缓存清单。
for (const name of greetings.flatMap(({card,wide,stickers})=>[card,wide,...stickers.map(s=>s.image)])) {
  if (!/^greetings\/courier-[a-z0-9-]+\.webp$/.test(name)) throw Error('节日图片路径不合法 '+name)
  optimized[name] = read(name)
}
const { content, manifest } = buildLayout(source, optimized)
const { revision, files } = manifest
for (const [name,body] of Object.entries(content)) {
  if (/\.(?:html|js|css|txt)$/i.test(name) &&
      /sharecode\s*(?:=|%3d)|\bsk-[a-z0-9_-]{20,}|LLM_API_KEY|historicalReserved|pilot\/local|BEGIN PRIVATE KEY/i.test(body.toString()))
    throw Error('发布内容存在访问参数或私有资料，请检查 '+name)
}

// 本地仍按版本隔离。相同内容重复构建只校验已有包，不覆盖历史文件。
const base = join(root,'data/releases')
const output = join(base,revision)
mkdirSync(output,{recursive:true})
if (realpathSync(output)!==output) throw Error('发布路径不能经链接跳转')
for (const f of readdirSync(output,{recursive:true,withFileTypes:true})) {
  const name = relative(output,join(f.parentPath,f.name)).replaceAll('\\','/')
  if (f.isSymbolicLink() || (!f.isDirectory() && (!f.isFile() || !files[name])))
    throw Error('发现未列入清单的文件或链接 '+name)
}
for (const [name,body] of Object.entries(content)) {
  const target = join(output,name)
  if (existsSync(target)) {
    if (hash(readFileSync(target))!==files[name]) throw Error('已有版本的文件不符 '+name)
    continue
  }
  mkdirSync(resolve(target,'..'),{recursive:true})
  writeFileSync(target,body,{flag:'wx'})
}
writeFileSync(join(base,'latest.json'),JSON.stringify(manifest,null,2))
console.log('静态站点已生成 data/releases/'+revision+'/live，共 '+Object.keys(files).length+' 个文件')
