// 三个独立静态站点，按文件清单生成。绝不发布项目根目录。
import { readFileSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { stampImages } from '../guide/info.js'

const root = new URL('../', import.meta.url)
const read = file => readFileSync(new URL(file, root))
const hash = body => createHash('sha256').update(body).digest('hex')
const old = {}, guide = {}
for (const file of ['assets/app.js','assets/app.css','assets/og-cover-v4.jpg','assets/og-cover.jpg']) old[file]=read(file)
old['index.html']=read('index.html').toString().replace(/<script defer src="assets\/preview-data.js"><\/script>/,'')
for (const file of ['index.html','style.css','calendar.css','app.js','cloud.js','published.js','articles.js','campaigns.js','calendar-evidence.js','status.js','date-evidence.js','interest.js','info.js','calendar.js','calendar-art.js']) guide[file]=read('guide/'+file).toString()
guide['verified.js']='export const verified = {}'
for (const file of ['courier.png','courier-full.png','courier-reach.png',...stampImages]) guide[file]=read('guide/'+file)
const fontDir='fonts/xiaolai-preview/'
for(const name of readdirSync(new URL('guide/'+fontDir,root))){
  if(/^(?:style\.css|OFL\.txt|4306-sub\d+\.woff2)$/.test(name))guide[fontDir+name]=read('guide/'+fontDir+name)
}
guide['app.js']=guide['app.js'].replace(/const localHost = [^\n]+/,'const localHost = false')
for (const name of readdirSync(new URL('guide/covers/',root))) {
  if (/^[\w.-]+\.jpg$/.test(name)) guide['covers/'+name]=read('guide/covers/'+name)
}
const revision=hash([...Object.values(guide),...Object.values(old)].map(hash).join('')).slice(0,16)
// 模块放在版本目录，旧缓存不会套用新接口。入口路径与详情地址保持不变。
const prefix=(files,path)=>Object.fromEntries(Object.entries(files).map(([k,v])=>[path+k,v]))
function site(files){
  const {'index.html':html,...assets}=files
  const paths=files===guide?['style.css','calendar.css','courier.png','./app.js']:['assets/app.css','assets/app.js']
  let entry=html
  for(const path of paths){
    if(!entry.includes(path))throw new Error('缺少发布入口 '+path)
    entry=entry.replaceAll(path,'./v-'+revision+'/'+path.replace(/^\.\//,''))
  }
  if(files===guide)assets['app.js']=assets['app.js'].replace("'covers/'","'./v-"+revision+"/covers/'")
  return {'index.html':entry,...prefix(assets,'v-'+revision+'/')}
}
const legacy=site(old), next=site(guide)
const bundles={
  candidate:{...legacy,...prefix(next,'guide/')},
  live:{...next,...prefix(next,'guide/'),...prefix(legacy,'legacy/')},
  fallback:legacy
}
const base=new URL('data/releases/',root)
const output=new URL(revision+'/',base)
const files={}
for(const [bundle,content] of Object.entries(bundles)){
  for(const [path,body] of Object.entries(content)){
    const name=bundle+'/'+path
    const target=new URL(name,output)
    mkdirSync(new URL('.',target),{recursive:true})
    writeFileSync(target,body)
    files[name]=hash(body)
  }
}
const names=readdirSync(output,{recursive:true,withFileTypes:true})
for(const f of names){
  if(f.isDirectory())continue
  const name=(f.parentPath+'/'+f.name).replaceAll('\\','/').split('/'+revision+'/').at(-1)
  if(f.isSymbolicLink()||!files[name])throw new Error('发现未列入清单的文件 '+name)
}
writeFileSync(new URL('latest.json',base),JSON.stringify({revision,files},null,2))
console.log('静态站点已生成 data/releases/'+revision+'/{candidate,live,fallback}，共 '+Object.keys(files).length+' 个文件')
