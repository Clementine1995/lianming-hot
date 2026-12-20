import assert from 'node:assert/strict'
import { candidates, gallery, readerCandidates, supplement } from '../src/gallery.js'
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
const section='<div class="J_article"><img src="/author.jpg"><div class="img_desc"><img src="/first.jpg"></div><div class="img_desc"><img src="/second.jpg"></div><aside><div class="img_desc"><img src="/ads.jpg"></div></aside></div>'
assert.deepEqual(candidates(section,'search','https://post.smzdm.com/p/123/'),[['https://post.smzdm.com/first.jpg'],['https://post.smzdm.com/second.jpg']])
assert.deepEqual(candidates('<div id="chan_newsDetail"><img src="/default/202612/09/20261209164424.jpeg"><img src="/default/202612/09/default.jpg"></div>', 'search', 'https://tech.china.com/articles/123'), [['https://tech.china.com/default/202612/09/20261209164424.jpeg']])
// 门户只取正文，移动版 canonical 可指向同篇桌面版，不能指向另一篇。
for (const [host,root] of [['tech.china.com','chan_newsDetail'],['ol.3dmgame.com','warp_center'],['crd.cn','conrighttop'],['news.qq.com','rich_media_content']]) {
  assert.deepEqual(candidates(`<img src="/banner.jpg"><div class="${root}"><img data-original="/product.jpg"><aside><img src="/related.jpg"></aside></div>`,'search',`https://${host}/news/123`),[[`https://${host}/product.jpg`]])
}
const mobile='<link rel="canonical" href="https://www.dongman.la/news/c/4522.html"><article><div class="content-body"><img src="https://img.dongman.la/product.jpg"></div></article>'
assert.deepEqual(candidates(mobile,'search','https://m.dongman.la/news/c/4522.html'),[['https://img.dongman.la/product.jpg']])
assert.deepEqual(candidates(mobile,'search','https://m.dongman.la/news/c/4523.html'),[])
const ali='<link rel="canonical" href="https://www.ali213.net/news/html/2026-12/1062405.html"><div class="Content"><img src="/product.jpg"></div>'
assert.deepEqual(candidates(ali,'search','https://3g.ali213.net/news/html/1062405.html'),[['https://3g.ali213.net/product.jpg']])
assert.deepEqual(candidates(ali,'search','https://3g.ali213.net/news/html/1062406.html'),[])
assert.deepEqual(candidates('<article><img src="/app.png"><div class="left_zw"><img src="/product.jpg"></div></article>', 'search', 'https://www.chinanews.com/sh/1'), [['https://www.chinanews.com/product.jpg']])
assert.deepEqual(candidates(`<div class="gallary-slick"><img src="${nowre}"><img src="https://files.nowre.com/ads/123.jpg"></div>`, 'nowre', url), [[nowre]])
assert.deepEqual(candidates('<div class="news-wrapper"><aside><img src="https://alioss.yystv.cn/news/123.jpg"></aside></div>', 'yystv', url), [])
assert.equal(supplement({url: 'https://m.163.com/dy/article/LE4P088S0519EGA0.html#d3', title: '另一联名'}), undefined)

const portal='https://www.bjnews.com.cn/detail/123456.html'
const lazy='https://media.bjnews.com.cn/image/fruit.jpg'
assert.deepEqual(candidates('<article><img src="/bad.jpg"><div class="article-text"><div class="content-name"><img data-lazy-src="'+lazy+'"><img src="https://127.0.0.1/file.jpg"></div></div></article>','search',portal),[[lazy]])
const story='https://www.juksy.com/article/123'
const art='https://assets.juksy.com/files/articles/123/cover.jpg'
const other=art.replace('123','1234')
const saved={article:story,sameEvent:true,images:[other,art,'https://192.168.1.1/a.jpg']}
assert.deepEqual(candidates('<img src="'+other+'"><meta property="og:image" content="'+art+'">','search',story),[[art]])
assert.deepEqual(readerCandidates(saved,story),[[art]])
assert.deepEqual(readerCandidates(saved,portal),[])
assert.deepEqual(readerCandidates({...saved,sameEvent:false},story),[])
assert.deepEqual(candidates('<meta property="og:type" content="article"><meta property="og:image" content="'+lazy+'">','search',portal),[[lazy]])

const original = globalThis.fetch
try {
  let requests=0
  globalThis.fetch=async (u,opt)=>{
    requests++
    assert.equal(opt.redirect,'manual')
    assert.equal(opt.referrerPolicy,'no-referrer')
    return new Response(null,{status:302,headers:{location:'https://localhost/private.png'}})
  }
  assert.equal(await imageDigest(hd),false)
  assert.equal(await imageDigest('https://10.0.0.1/private.jpg'),false)
  assert.equal(requests,1)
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
