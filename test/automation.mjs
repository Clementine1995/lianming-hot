import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8').replace(/\r/g, '').trim()
const prompt = name => read(name).split('===== 以下为任务正文 =====')[1].trim()
const daily = prompt('cloud-automation-prompt-short.md')
const full = prompt('cloud-automation-prompt.md')
const weekly = prompt('cloud-status-review-prompt.md')
assert.equal(full.split('\n\n## 原文定位与过滤细则')[0], daily, '长短版共用规则应同步')
assert.match(daily, /^执行模式 = 只读试跑\n/)
assert.doesNotMatch(full, /\/campaigns|发文日推断|\b(?:UPDATE|DELETE|ALTER|DROP)\b/i)
assert.equal(full.match(/INSERT INTO/g)?.length, 1)
assert.match(daily, /ON CONFLICT \(url\) DO NOTHING RETURNING id,url/)
for (const term of ['also_urls','also_sources','#dN','14 天','fingerprint','无 Referer','3072～12582912','guide','images','events','腾讯周刊仅作线索']) {
  assert.ok(daily.includes(term), term)
}

// 直接对照本地配置，避免两份云端提示词一起落后。
const { sources } = JSON.parse(read('sources.json'))
for (const src of sources) {
  const tags = src.url?.startsWith('https://socialbeta.com/tag/')
  const urls = src.issues || [src.urlTemplate || src.url]
  for (const url of urls) {
    const term = tags ? decodeURIComponent(url.split('/').pop()) : url
    assert.ok(daily.includes(term), src.id + ' 缺少 ' + term)
  }
  for (const terms of [src.tags, src.keywords, src.channels, src.ips?.map(ip => ip.id)]) {
    if (terms) assert.ok(daily.includes(terms.join('、')), src.id + ' 参数不一致')
  }
}
assert.match(weekly, /mode=read/)
assert.doesNotMatch(weekly, /mode=(write|migrate)|\b(?:INSERT|UPDATE|DELETE|ALTER|DROP)\b/i)
const sample = JSON.parse(weekly.split('\n').pop())
assert.deepEqual(Object.keys(sample), ['items'])
const [item] = sample.items
assert.deepEqual(Object.keys(item), ['id', 'url', 'verification'])
assert.deepEqual(Object.keys(item.verification), ['checkedAt', 'events'])
assert.deepEqual(Object.keys(item.verification.events[0]), ['date', 'label', 'scope', 'kind', 'quote'])
console.log('WorkBuddy 日采信源、只读默认与周复核格式检查通过')
