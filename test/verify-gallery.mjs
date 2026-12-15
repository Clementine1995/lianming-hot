import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { supplement } from '../src/gallery.js'

const { items } = JSON.parse(readFileSync(new URL('../data/lianming.json', import.meta.url)))
const refs = new Map()
for (const item of items) {
  const { images, image_url, image_source, title } = item
  assert.ok(Array.isArray(images) && images.length <= 6, title)
  assert.equal(images.length, new Set(images).size, title)
  assert.equal(image_url, images[0] || '', title)
  if (image_source || (item.sourceId === 'canbaodian-weekly' && images.length)) {
    assert.ok(image_source && image_source === supplement(item), title)
    const article = items.find(x => x.url === image_source)
    assert.deepEqual(images, article ? article.images : [image_source], title)
  }
  for (const url of images) {
    assert.match(url, /^https:\/\//, title)
    if (!refs.has(url)) refs.set(url, new Set())
    refs.get(url).add(image_source || item.url)
  }
}
const missing = items.filter(x => !x.images.length)
console.log('总条数', items.length, '多图', items.filter(x => x.images.length > 1).length,
  '独立图片链接', refs.size, '缺图', missing.length)
for (const x of missing) console.log(x.sourceId, x.title)
for (const [url, sources] of refs) {
  if (sources.size > 1) console.warn('多篇原文共用图片，需核查', url, [...sources])
}
