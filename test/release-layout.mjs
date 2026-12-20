import assert from 'node:assert/strict'
import {uploadPaths} from '../src/release-delta.js'
import {buildLayout} from '../src/release-layout.js'

// 模拟直接覆盖发布。只换代码或同名图片时路径集合固定，变化沿引用传播。
const source = {
  'index.html': '<link href="style.css"><script>import("./app.js")</script>',
  'style.css': 'div {background:url(courier.png)}',
  'app.js': "import {text} from './copy.js'\nimport {mediaUrl} from './media.js'",
  'copy.js': 'export const text = 1',
  'media.js': 'const paths = {}'
}
const images = {'courier.png':Buffer.from('cat'), 'covers/18.html.jpg':Buffer.from('cover')}
const build = (js=source, pics=images) => buildLayout(js,pics).manifest
const v1 = build()
const v2 = build({...source, 'copy.js':'export const text = 2'})
const v3 = build(source,{...images,'covers/18.html.jpg':Buffer.from('another cover')})
const changed = next => Object.keys(next.files).filter(k=>v1.files[k]!==next.files[k]).sort()
const common = ['live/index.html','live/guide/index.html','live/static/app.js']
assert.deepEqual(changed(v2),[...common,'live/static/copy.js'].sort())
assert.deepEqual(changed(v3),[...common,'live/static/covers/18.html.webp','live/static/media.js'].sort())
assert.equal(new Set([v1.revision,v2.revision,v3.revision]).size,3)
const deployed = {}
for(const {files} of [v1,v2,v3,v1]) assert.deepEqual(Object.assign(deployed,files),files)
assert.deepEqual(build(),v1)
assert.deepEqual(uploadPaths(v1,v1),[])
assert.deepEqual(uploadPaths(v1,v2),['static/copy.js','static/app.js','guide/index.html','index.html'])
assert.deepEqual(uploadPaths(v1,v3).filter(name=>name.endsWith('.webp')),['static/covers/18.html.webp'])
assert.throws(()=>uploadPaths(v1,{...v2,files:{}}),/清单与版本不符/)
assert.throws(()=>build({...source,'copy.js':"import {x} from './app.js'"}),/循环引用/)
assert.throws(()=>build(source,{}),/缺少静态资源/)
