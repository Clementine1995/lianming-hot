// 只读生成待核对清单。历史包存在并不代表已部署，仍须在发布端逐一对照实际摘要。
import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve } from 'node:path'

const previous = ['6a330913cbd1fb09', 'a524441ec968305f']
const common = /^(?:[\w-]+\.(?:js|css)|fonts\/xiaolai-preview\/(?:style\.css|OFL\.txt|4306-sub\d+\.woff2))$/
const versioned = /^(?:assets\/(?:app\.(?:js|css)|og-cover(?:-v4)?\.jpg)|(?:mascot-poses\/)?courier(?:-[a-z-]+)?\.png|covers\/[\w-]+(?:\.[\w-]+)*\.jpg)$/
const modern = /^(?:(?:mascot-poses\/)?courier(?:-[a-z-]+)?|covers\/[\w-]+(?:\.[\w-]+)*)\.webp$/
const stat = path => lstatSync(path, {throwIfNoEntry:false})
function directory(path) {
  const parent = dirname(path)
  return (parent === path || directory(parent)) && stat(path)?.isDirectory()
}
function ordinary(path) {
  const file = stat(path)
  return file?.isFile() && file.nlink === 1
}

export function retiredFiles(root, manifest) {
  if (!isAbsolute(root) || /^[/\\]{2}/.test(root) || !directory(resolve(root)))
    throw Error('请指定无链接的本地发布目录')
  const {revision,files:current} = manifest
  const files = {}
  function add(name,sha) {
    if (Object.hasOwn(current,'live/'+name) || typeof sha !== 'string' || !/^[a-f0-9]{64}$/.test(sha)) return
    const hashes = files[name] ??= []
    if (!hashes.includes(sha)) hashes.push(sha)
  }
  for (const id of previous) {
    const live = join(root,id,'live')
    function collect(name) {
      const file = join(live,name)
      if (ordinary(file)) add(name,createHash('sha256').update(readFileSync(file)).digest('hex'))
    }
    if (directory(join(live,'legacy'))) collect('legacy/index.html')
    for (const prefix of ['', 'guide/', 'legacy/']) {
      const base = prefix+'v-'+id+'/'
      for (const sub of ['', 'assets/', 'covers/', 'mascot-poses/', 'fonts/xiaolai-preview/']) {
        const path = join(live,base,sub)
        if (!directory(path)) continue
        for (const file of readdirSync(path)) {
          if (common.test(sub+file) || versioned.test(sub+file)) collect(base+sub+file)
        }
      }
    }
  }
  const history = join(root,'manifests')
  if (directory(history)) for (const name of readdirSync(history).sort()) {
    const path = join(history,name)
    if (!/^[a-f0-9]{16}\.json$/.test(name) || name === revision+'.json' || !ordinary(path)) continue
    const old = JSON.parse(readFileSync(path,'utf8'))
    if (old?.revision !== name.slice(0,16)) continue
    for (const [key,sha] of Object.entries(old.files ?? {})) {
      if (!key.startsWith('live/static/')) continue
      const file = key.slice('live/static/'.length)
      if (common.test(file) || modern.test(file)) add('static/'+file,sha)
    }
  }
  return {revision,files}
}
