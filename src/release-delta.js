// 平台支持增量覆盖时，以已逐文件核对过的线上版本为基准。只输出建议上传的相对路径。
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { revisionOf } from './release-layout.js'

export function uploadPaths(previous, next) {
  for (const manifest of [previous,next]) {
    if (revisionOf(manifest.files)!==manifest.revision) throw Error('静态清单与版本不符')
  }
  const changed = []
  for (const [name,sha] of Object.entries(next.files)) {
    if (!/^live\/(?:(?:guide\/)?index\.html|static\/[\w.-]+(?:\/[\w.-]+)*)$/.test(name) ||
        name.split('/').some(s=>s==='.' || s==='..')) throw Error('清单路径异常')
    if (previous.files[name]!==sha) changed.push(name.slice(5))
  }
  // 先资源、后入口，首页最后切换。删除项只由待核对清单处理。
  const rank = name => name==='index.html' ? 2 : name==='guide/index.html' ? 1 : 0
  return changed.sort((a,b)=>rank(a)-rank(b))
}

if (process.argv[1]===fileURLToPath(import.meta.url)) {
  const load = revision=>{
    if (!/^[a-f0-9]{16}$/.test(revision)) throw Error('需要已验证的线上版本号和本次版本号')
    const manifest = JSON.parse(readFileSync(new URL('../data/releases/manifests/'+revision+'.json',import.meta.url)))
    if (manifest.revision!==revision) throw Error('清单版本不符')
    return manifest
  }
  const paths = uploadPaths(load(process.argv[2]),load(process.argv[3]))
  console.log(JSON.stringify(paths,null,2))
}
