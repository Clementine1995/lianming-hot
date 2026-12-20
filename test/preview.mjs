import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { previewHandler } from '../src/serve.js'

// 直接走开发预览的 HTTP 路由，避免只检查源码文件而漏掉默认入口。
const server = createServer(previewHandler).listen(0,'127.0.0.1')
try {
  await once(server,'listening')
  const base = 'http://127.0.0.1:'+server.address().port
  const guide = await readFile(new URL('../guide/index.html',import.meta.url),'utf8')
  assert.doesNotMatch(guide,/<footer\b/)
  const app = await (await fetch(base+'/guide/app.js')).text()
  assert.doesNotMatch(app,/暂时没有推荐分级|收藏与关注仅保存在此浏览器|云库快照|本地采集 |云端读取 /)
  assert.doesNotMatch(app,/data-region=|record-badge|class="total"|feed-modes|归档|全部联名/)
  for (const path of ['/', '/index.html?preview=1', '/?id=592', '/guide?calendar=2026-12-18', '/?cloud=1']) {
    const res = await fetch(base+path)
    assert.equal(res.status,200)
    assert.equal(res.url,base+'/guide/'+new URL(path,base).search)
    assert.equal(await res.text(),guide)
  }
  const legacy = await fetch(base+'/legacy/index.html?preview=1')
  assert.match(await legacy.text(),/src="assets\/app\.js/)
  for (const file of ['guide/app.js','guide/feed.js','guide/style.css','legacy/assets/app.js','legacy/assets/app.css']) {
    const res = await fetch(base+'/'+file)
    assert.equal(res.status,200,file)
    await res.arrayBuffer()
  }
  const blocked = await fetch(base+'/legacy/data/lianming.json')
  await blocked.text()
  assert.equal(blocked.status,403)
  console.log('预览入口通过 · Guide 2.0 默认页、旧书签、分享、日历和旧版管理页')
} finally {
  await new Promise(resolve=>server.close(resolve))
}
