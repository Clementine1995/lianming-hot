import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { linkSync, mkdirSync, mkdtempDisposableSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { retiredFiles } from '../src/release-retired.js'

using temp = mkdtempDisposableSync(join(tmpdir(),'guide-retired-'))
const root = join(temp.path,'releases')
const a = '6a330913cbd1fb09', b = 'a524441ec968305f'
const revision = 'dddddddddddddddd'
const sha = value => createHash('sha256').update(value).digest('hex')
const current = {revision,files:{'live/index.html':sha('home'),'live/static/app.js':sha('new')}}
function write(name,content) {
  const path = join(root,name)
  mkdirSync(dirname(path),{recursive:true})
  writeFileSync(path,content)
  return path
}
mkdirSync(root)
assert.throws(()=>retiredFiles('releases',current))
assert.deepEqual(retiredFiles(root,current),{revision,files:{}})
write(a+'/live/legacy/index.html','old')
write(a+'/live/v-'+a+'/app.js','entry')
write(a+'/live/guide/v-'+a+'/covers/16.html.jpg','cover')
write(a+'/live/legacy/v-'+a+'/assets/app.css','old css')
write(a+'/live/index.html','skip')
write(a+'/live/v-'+b+'/app.js','skip')
write(a+'/live/v-'+a+'/private.json','skip')
write(a+'/live/guide/index.html','skip')
write(revision+'/live/v-'+revision+'/app.js','skip')
const expected = {
  'legacy/index.html':[sha('old')],
  ['v-'+a+'/app.js']:[sha('entry')],
  ['guide/v-'+a+'/covers/16.html.jpg']:[sha('cover')],
  ['legacy/v-'+a+'/assets/app.css']:[sha('old css')]
}
assert.deepEqual(retiredFiles(root,current),{revision,files:expected})
write(b+'/live/legacy/index.html','other')
expected['legacy/index.html'].push(sha('other'))

const key = 'static/covers/18.html.webp'
for (const id of ['1111111111111111','2222222222222222','3333333333333333',revision]) {
  write('manifests/'+id+'.json',JSON.stringify({revision:id,files:{
    ['live/'+key]:sha(id[0]==='3'?'first':id[0]),
    'live/static/app.js':sha('old'),
    'live/static/fonts/xiaolai-preview/OFL.txt':sha('license'),
    'live/static/invalid.js':'invalid',
    'live/static/../index.html':sha('skip'),
    'live/static/covers/../../secret.webp':sha('skip'),
    'live/static/evil\\app.js':sha('skip'),
    'live/legacy/index.html':sha('skip'),
    'fallback/static/app.js':sha('skip')
  }}))
}
expected[key]=[sha('1'),sha('2'),sha('first')]
expected['static/fonts/xiaolai-preview/OFL.txt']=[sha('license')]
write('manifests/4444444444444444.json',JSON.stringify({revision,files:{'live/static/other.js':sha('skip')}}))

// 链接仅指向测试临时目录中模拟的外部文件。
const outside = join(temp.path,'external')
mkdirSync(outside)
writeFileSync(join(outside,'app.js'),'skip')
symlinkSync(outside,join(root,b,'live','v-'+b),'junction')
linkSync(join(outside,'app.js'),join(root,a,'live','v-'+a,'other.js'))
symlinkSync(root,join(temp.path,'alias'),'junction')
assert.throws(()=>retiredFiles(join(temp.path,'alias'),current))
assert.deepEqual(retiredFiles(root,current),{revision,files:expected})
console.log('历史文件候选清单校验通过')
