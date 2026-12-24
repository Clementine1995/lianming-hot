import assert from 'node:assert/strict'
import test from 'node:test'
import { prepareCovers } from '../covers.mjs'
import { articleGallery, coverMaterials } from '../../src/cover.js'
import { imageDigest, publicAddress, publicHtml, publicImage } from '../../src/imgcheck.js'

const checkedAt='2026-12-19T02:00:00.000Z',now=Date.parse(checkedAt)
const batch='2026-12-19-stub',empty={items:[],local:true}
const url='https://www.bjnews.com.cn/detail/12345.html'
const link='https://media.bjnews.com.cn/image/abc.jpg'
const html='<img src="/bad.jpg"><div class="article-text"><div class="content-name">'+
  '<img data-src="'+link+'"><aside><img src="/aside.jpg"></aside></div></div>'
const review={article:url,sameEvent:true,images:[link]}
const sha256='a'.repeat(64)
const digests={[link]:{sha256,checkedAt}}
const mock={fetchHtml:async()=>html,imageDigest:async u=>u===link?sha256:false,retries:0}
const input={batch,proposed:[{url}],items:[{url,public:true}]}

test('同批封面定位正文后仍需确认同场，外部材料不能改写原文、伪造实测或补入未抓到的图',async()=>{
  const before=structuredClone(input)
  const first=await prepareCovers(input,empty,now,mock)
  assert.equal(first.pool.proposed[0].cover,null)
  assert.deepEqual(first.results[0].candidates.map(c=>c.url),[link])
  assert.match(first.results[0].reason,/同场/)
  const material={url,body:'危险内容',html,coverReview:{...review,sha256}}
  const report=await prepareCovers(input,empty,now,{...mock,materials:{items:[material]}})
  assert.deepEqual(report.pool.proposed[0].cover,{url:link,article:url,sameEvent:true,sha256,checkedAt})
  assert.deepEqual(input,before)
  assert.deepEqual(report.pool.items,before.items)
  for (const patch of [{article:url+'0'},{images:[link+'0']},{sameEvent:false},{sha256:'c'.repeat(64)}]) {
    const options={...mock,materials:{items:[{...material,coverReview:{...review,...patch}}]}}
    assert.equal((await prepareCovers(input,empty,now,options)).pool.proposed[0].cover,null)
  }
  const bad=await prepareCovers(input,empty,now,{...mock,materials:{items:[material],digests},
    imageDigest:async()=>false})
  assert.equal(bad.results[0].cover,null)
  assert.match(bad.results[0].failures.join(''),/直链/)
  assert.throws(()=>coverMaterials({items:[material,material]}))
})

test('403 只接受同一篇公开阅读器材料，拒绝另一篇的 JUKSY 图，存量仅返回建议',async()=>{
  const story='https://www.juksy.com/article/123'
  const image='https://assets.juksy.com/files/articles/123/a.jpg'
  const reader={article:story,sameEvent:true,images:[image.replace('123','1234'),image]}
  const snapshot={items:[{id:7,url:story,image_url:null}],detailsAvailable:true,details:[]}
  const source={batch,proposed:[],items:[{url:story,reader,public:true}]}
  const requests=[]
  const result=await prepareCovers(source,snapshot,now,{delayMs:0,
    fetchHtml:async u=>{requests.push(u);throw Error('HTTP 403')},
    imageDigest:async u=>{requests.push(u);return sha256}})
  assert.deepEqual(requests,[story,image])
  assert.equal(result.results[0].cover.url,image)
  assert.equal(result.results[0].stage,'gap')
  assert.equal(result.results[0].id,7)
  assert.deepEqual(result.pool,source)
  assert.equal(snapshot.items[0].image_url,null)
  const hidden=await prepareCovers(source,{...snapshot,details:[{collab_id:7,state:'withheld'}]},now,mock)
  assert.match(hidden.results[0].reason,/撤回/)
})

test('需复查的存量可用实测官方同场备用，拒绝错误场次、未知来源、冒用外链和页面重定向',async()=>{
  const source='https://partner.example.org/posts/cup'
  const image='https://cdn.example.org/cup.jpg'
  const row={id:9,url,image_url:'https://old.example.org/cup.jpg'}
  const snapshot={items:[row],details:[],detailsAvailable:true}
  const pool={batch,proposed:[],items:[{url,public:true}]}
  const officialCover={article:url,sameEvent:true,images:[image],source,verified:true,checkedAt}
  const account=async patch=>prepareCovers(pool,snapshot,now,{...mock,
    materials:{items:[{url,recheckCover:true,officialCover:{...officialCover,...patch}}]},
    imageDigest:async u=>u===image?sha256:false})
  assert.equal((await prepareCovers(pool,snapshot,now,mock)).results.length,0)
  const [record]=(await account({})).results
  assert.equal(record.cover.url,image)
  assert.equal(record.candidates[0].source,source)
  assert.equal(row.image_url,'https://old.example.org/cup.jpg')
  for (const patch of [{verified:false},{article:url+'0'},{source:'https://localhost/a'},
    {checkedAt:'2026-12-18T01:00:00Z'},{sameEvent:false}])
    assert.equal((await account(patch)).results[0].cover,null)
  assert.equal((await articleGallery({url,html:'<link rel="canonical" href="/other">'+html,coverReview:review},mock))
    .cover,null)
})

test('离线回放只认原日、原摘要和核验时间，不联网、不把旧凭据刷新成新实测',async t=>{
  const guard=t.mock.method(globalThis,'fetch',async()=>{throw Error('禁止联网')})
  const materials={items:[{url,html,coverReview:review}],digests}
  const opts={offline:true,materials}
  const report=await prepareCovers(input,empty,now+500,opts)
  assert.equal(report.results[0].cover.checkedAt,checkedAt)
  assert.equal(report.results[0].cover.offline,true)
  for (const offset of [-1000,86400000]) {
    const result=await prepareCovers(input,empty,now+offset,opts)
    assert.equal(result.results[0].cover,null)
  }
  assert.equal(guard.mock.callCount(),0)
  const online=await prepareCovers(input,empty,now,{materials,retries:0})
  assert.equal(guard.mock.callCount(),1)
  assert.equal(online.results[0].cover,null)
})

test('同一图片多稿重用、错误凭据、私有 DNS 及重定向不放行，直链抖动仅补试一次',async t=>{
  const second=url.replace('12345','12346')
  const pool={batch,proposed:[{url},{url:second}],items:[url,second].map(u=>
    ({url:u,public:true,reader:{...review,article:u}}))}
  const results=await prepareCovers(pool,empty,now,mock)
  assert.ok(results.results.every(r=>!r.cover && r.reason.includes('相同')))
  let reads=0
  assert.equal((await articleGallery({url,html,coverReview:review},
    {imageDigest:async()=>++reads>1?sha256:false,delayMs:0})).cover.url,link)
  assert.equal(reads,2)
  for (const u of ['https://10.0.0.1/a','https://test.internal/a','https://user@partner.example.com/x',
       link+'?%74oken=bad',link+'?api_key=private',link+'?u=https%3A%2F%2F127.0.0.1%2Fa',link+'?X-Amz-Signature=bad'])
    assert.equal(publicImage(u),false)
  for (const ip of ['192.168.0.1','172.16.3.1','100.64.1.2','127.0.0.1','0.0.0.0','169.254.169.254','fd00::1',
    '::1','::ffff:127.0.0.1','fe80::1','2001:db8::1']) assert.equal(publicAddress(ip),false)
  assert.equal(publicAddress('1.1.1.1'),true)
  const requests=[]
  t.mock.method(globalThis,'fetch',async (u,opts)=>{
    requests.push([u,opts.redirect,opts.referrerPolicy,!!opts.dispatcher])
    return new Response(null,{status:302,headers:{location:'https://localhost/test'}})
  })
  await assert.rejects(publicHtml(url,{follow:true}),/非公开/)
  assert.equal(await imageDigest(link),false)
  assert.deepEqual(requests,[url,link].map(u=>[u,'manual','no-referrer',true]))
})
