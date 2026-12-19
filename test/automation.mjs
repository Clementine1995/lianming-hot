import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8').replace(/\r/g, '').trim()
const prompt = name => read(name).split('===== 以下为任务正文 =====')[1].trim()
const daily = prompt('cloud-automation-prompt-short.md')
const full = prompt('cloud-automation-prompt.md')
const weekly = prompt('cloud-status-review-prompt.md')
assert.equal(full.split('\n\n## 原文定位与过滤细则')[0], daily, '长短版共用规则应同步')
assert.match(daily, /^执行模式 = 只读试跑\n/)
for (const term of ['pending.json','pilot/local/excerpts.json','decisions.json','实际打开','url 和 version','实际新增始终为零'])
  assert.ok(daily.includes(term),term)
const scripts=JSON.parse(read('package.json')).scripts
assert.equal(scripts['pilot:daily'],'node pilot/run.mjs --review')
assert.equal(scripts['pilot:daily:live'],'node pilot/run.mjs --review --scan --live')
assert.match(scripts.postcollect,/node pilot\/collected\.mjs/)
assert.match(daily,/`npm run pilot:daily:live`.*累计预留上限 1 元.*未结算/)
assert.doesNotMatch(daily,/本批禁止再付费调用/)
assert.match(weekly,/本批禁止再付费调用/)
assert.equal(scripts['pilot:review'],'node pilot/handoff.mjs')
assert.match(daily, /`npm run pilot:daily` 默认离线.*获准公开扫描.*`npm run pilot:daily -- --scan`/)
assert.doesNotMatch(weekly, /pilot:daily|--scan/)
assert.match(weekly, /不混入本地审核包或新增白名单/)
for (const text of [daily, weekly]) {
  const pilot = text.split('## WorkBuddy ')[0]
  for (const term of ['独立会话只读试跑', '不覆盖原任务', '不假设能访问本机', '不并行双写', '国内联名优先',
    '媒体报道不自动视为官方确认', '保留历史，同场补证另列', '不接着执行云端步骤', 'npm run pilot:review',
    '已有状态和审核记录离线重建交接', '模型账本', 'pilot/local/review.json',
    'pilot/local/ready.json', '通过校验的新增白名单', '不得整包上传网页、当作 SQL 或直接写库']) assert.ok(pilot.includes(term), term)
  assert.ok(pilot.includes('`--live` 默认关闭'))
}
assert.doesNotMatch(full, /\/campaigns|发文日推断|\b(?:UPDATE|DELETE|ALTER|DROP)\b/i)
assert.equal(full.match(/INSERT INTO/g)?.length, 1)
assert.match(daily, /ON CONFLICT \(url\) DO NOTHING RETURNING id,url/)
assert.match(daily, /INSERT INTO collabs \([^)]*,tier\) VALUES/)
for(const term of ['传闻、待核、重复记录和已明确整场结束的活动不入库','默认写 `archive`','才写 `featured`'])
  assert.ok(daily.includes(term),term)
for (const term of ['also_urls','also_sources','#dN','14 天','fingerprint','无 Referer','3072～12582912','guide','images','events','腾讯周刊仅作线索']) {
  assert.ok(daily.includes(term), term)
}

// 直接对照本地配置，避免两份云端提示词一起落后。
const { sources, fetch } = JSON.parse(read('sources.json'))
assert.ok(daily.split('\n').find(line=>line.startsWith('- 游民星空 ')).includes('各至多 ' + fetch.maxPages + ' 页'))
const guideRules = text => text.split('\n').filter(line => /^- (先核对同源|同场补证|按款式区分)/.test(line)).join('\n')
assert.equal(guideRules(weekly), guideRules(daily), '日采与周复核的攻略规则应同步')
for (const term of ['同源正文或盘点 #dN', '不得凭名称相似复制', '各来源名、HTTPS 原文 URL、短引文、报道日、核验日',
  '无报道日的目录只作核对链接', '变更、撤回或冲突先停用', '单品价、套餐价和起售价', '满赠、加价购、换购只记获取条件',
  '赠品不计付费商品', '领取或兑换门槛', '抽选、预约不等于开售', '单店或单款售罄不代表整场结束']) {
  assert.ok(guideRules(daily).includes(term), term)
}
assert.match(daily, /不写 collab_details/)
assert.match(weekly, /禁止写入 collab_details，不向周报 JSON 添加攻略字段/)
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
for(const text of [daily,weekly]) {
  for(const term of ['两家独立可信来源','同一活动同一节点','转载','sources','跨句','异题互证','撤回',
    '未收录组合','仅作线索','每轮补搜最多 8 个词','最多复核 8 篇新发现或既有关联正文','站外宽搜',
    '活跃及新 IP','第二波周边','需人工核对','动态热点','近 14 天','不依赖固定名单']) assert.ok(text.includes(term),term)
}
assert.doesNotMatch(full, /每个都搜不跳过|头部 IP\/品牌必搜/)
assert.doesNotMatch(weekly, /mode=(write|migrate)|\b(?:INSERT|UPDATE|DELETE|ALTER|DROP)\b/i)
const sample = JSON.parse(weekly.split('\n').pop())
assert.deepEqual(Object.keys(sample), ['items'])
const [item] = sample.items
assert.deepEqual(Object.keys(item), ['id', 'url', 'verification'])
assert.deepEqual(Object.keys(item.verification), ['checkedAt', 'events'])
assert.deepEqual(Object.keys(item.verification.events[0]), ['date', 'label', 'scope', 'kind', 'quote'])
console.log('WorkBuddy 日采信源、只读默认与周复核格式检查通过')
