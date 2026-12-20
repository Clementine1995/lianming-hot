import { createHash } from 'node:crypto'
import { posix as path } from 'node:path'

export const hash = body => createHash('sha256').update(body).digest('hex')
export const revisionOf = files => hash(JSON.stringify(Object.entries(files).sort(([a],[b])=>a<b?-1:a>b?1:0))).slice(0,16)

// 资源名固定。先算依赖的摘要，把版本写进 URL，改文案不会刷新图片或字体。
export function buildLayout(source, images) {
  const content = {}, files = {}, pending = new Set()
  const put = (name, body) => {
    if (Object.hasOwn(files,name)) throw Error('发布路径重复 '+name)
    content[name] = body
    files[name] = hash(body)
  }
  const webp = name => name.replace(/\.(?:jpg|png)$/,'.webp')
  const media = {}
  for (const [name,body] of Object.entries(images)) {
    const target = 'live/static/'+webp(name)
    put(target,body)
    media[name] = './'+webp(name)+'?v='+files[target].slice(0,16)
  }

  function ref(from, name) {
    const target = 'live/static/'+webp(name)
    if (!files[target]) compile(name)
    const rel = path.relative(path.dirname(from), target)
    return (rel.startsWith('../')?'':'./')+rel+'?v='+files[target].slice(0,16)
  }
  function compile(name) {
    const file = 'live/static/'+name
    if (files[file]) return
    if (pending.has(name)) throw Error('静态资源循环引用 '+name)
    if (!Object.hasOwn(source,name)) throw Error('缺少静态资源 '+name)
    pending.add(name)
    let body = source[name]
    if (name==='media.js') {
      if (!body.includes('const paths = {}')) throw Error('缺少图片映射入口')
      body = body.replace('const paths = {}',()=> 'const paths = '+JSON.stringify(media))
    }
    if (name.endsWith('.js')) {
      body = body.replace(/^((?:import|export)\b[^\n]*?['"])\.\/([\w.-]+\.js)(['"])/gm,
        (_,start,child,end)=>start+ref(file,child)+end)
    } else if (name.endsWith('.css')) {
      body = body.replace(/url\(\s*(['"]?)([\w./-]+)\1\s*\)/g,
        (_,quote,child)=>"url('"+ref(file,path.join(path.dirname(name),child))+"')")
    }
    put(file,body)
    pending.delete(name)
  }
  for (const name of Object.keys(source)) if (name!=='index.html') compile(name)
  for (const file of ['live/index.html','live/guide/index.html']) {
    const html = source['index.html'].replace('type="image/png"','type="image/webp"')
      .replace(/((?:href=|src=|import\()['"])(?:\.\/)?([\w.-]+)(['"])/g,
        (_,start,child,end)=>start+ref(file,child)+end)
    put(file,html)
  }
  return {content,manifest:{revision:revisionOf(files),files}}
}
