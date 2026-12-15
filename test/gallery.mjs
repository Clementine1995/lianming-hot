import assert from 'node:assert/strict'
import { candidates, gallery, supplement } from '../src/gallery.js'
import { imageDigest } from '../src/imgcheck.js'

const url = 'https://www.gamersky.com/news/123.html'
const cdn = 'https://img1.gamersky.com/upimg/'
const html = `<img src="${cdn}banner.png"><div class="Mid2L_con">
  <img src="blank.jpg" data-src="${cdn}small_234.jpg">
  <img src="${cdn}icon.jpg"><img alt="二维码" src="${cdn}code.png">
  <aside><img src="${cdn}aside.jpg"></aside>
  <img src="${cdn}new_preview/2026/10/29/origin_202610291955554982.jpg">
  <img src="${cdn}other.jpg"><img src="${cdn}copy.jpg">
</div>`
const rows = candidates(html, 'gamersky', url)
const hd = cdn + 'origin_234.jpg'
assert.deepEqual(rows, [[hd, cdn + 'small_234.jpg'], [cdn + 'other.jpg'], [cdn + 'copy.jpg']])
assert.deepEqual(await gallery(rows, async u => u === hd ? 'a' : 'b'), [hd, cdn + 'other.jpg'])
assert.deepEqual(await gallery(rows, async u => u === hd ? false : 'b'), [cdn + 'small_234.jpg'])
assert.equal((await gallery(Array.from({length:10}, (_, i) => [String(i)]), async u=>u)).length, 6)
assert.deepEqual(candidates(html, 'digest', url), [])
const nowre = 'https://files.nowre.com/articles/123.jpg'
assert.deepEqual(candidates('<article><img src="/app.png"><div class="left_zw"><img src="/product.jpg"></div></article>', 'search', 'https://www.chinanews.com/sh/1'), [['https://www.chinanews.com/product.jpg']])
assert.deepEqual(candidates(`<div class="gallary-slick"><img src="${nowre}"><img src="https://files.nowre.com/ads/123.jpg"></div>`, 'nowre', url), [[nowre]])
assert.deepEqual(candidates('<div class="news-wrapper"><aside><img src="https://alioss.yystv.cn/news/123.jpg"></aside></div>', 'yystv', url), [])
assert.equal(supplement({url: 'https://m.163.com/dy/article/LE4P088S0519EGA0.html#d3', title: '另一联名'}), undefined)

const original = globalThis.fetch
try {
  const check = async (size, type, status=200) => {
    globalThis.fetch = async () => new Response(new Uint8Array(size), { status, headers: { 'content-type':type } })
    return imageDigest(hd)
  }
  assert.ok(await check(3072, 'image/jpeg'))
  assert.equal(await check(3071,'image/png'),false)
  assert.equal(await check(5000,'text/html'),false)
  assert.equal(await check(5000,'image/png',206),false)
  assert.equal(await check(12*1024*1024+1,'image/png'),false)
} finally {
  globalThis.fetch = original
}
console.log('图集：正文范围、归属、缩略图回退、去重及直链闸通过')
