import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import { discover } from '../pilot/discover.mjs'
import { execute } from '../pilot/daily.mjs'

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8').replace(/\r/g, '').trim()
const prompt = name => read(name).split('===== 以下为任务正文 =====')[1].trim()
const daily = prompt('cloud-automation-prompt-short.md')
const full = prompt('cloud-automation-prompt.md')
const weekly = prompt('cloud-status-review-prompt.md')
const trial = read('pilot/WORKBUDDY-TRIAL.md')
const active = read('pilot/WORKBUDDY-ACTIVE.md')
const patch = read('pilot/WORKBUDDY-PATCH.md')
const workflow = read('pilot/WORKBUDDY-DAILY.md')
const has = (text, terms) => {
  for (const term of terms) assert.ok(text.includes(term), term)
}

const tasks = [daily, full, active, workflow, patch, trial]
const taskId = '5095a1e4-e5e8-44d7-a440-0f991cb59eb4'
const b9 = read('pilot/WORKBUDDY-B9-DAILY.txt')
has(b9,[taskId,'北京时间每日 21:00','--recognize','独立','cloud-receipts','pilot/cloud-daily.mjs collect B',
  'pilot/cloud-daily.mjs plan B','pilot/cloud-daily.mjs commit B D','probe B'])
assert.doesNotMatch(b9,/--max-calls|cloud-daily\.mjs install/)
assert.ok(b9.indexOf(' collect B') < b9.indexOf(' plan B') && b9.indexOf(' plan B') < b9.indexOf(' commit B D'))
const readme = read('README.md').split('## WorkBuddy 日采接入 DeepSeek')[1].split('\n## ')[0]
const release = read('guide/RELEASE.md').split('## A7 ')[1].split('\n## ')[0]
for (const text of [...tasks, readme, release]) {
  assert.deepEqual(text.match(/\b[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}\b/gi), [taskId])
  has(text, ['北京时间每日 21:00'])
  assert.doesNotMatch(text, /09:00/)
}
for (const text of tasks) has(text, ['workbuddy-daily.cmd', 'pilot/daily.mjs'])
for (const text of [...tasks, read('README.md')])
  assert.doesNotMatch(text, /\/campaigns\b|3a3f1c28|累计预留上限|--live --max-calls 4|每个上海自然日最多一轮/)
for (const name of ['cloud-automation-prompt.md','cloud-automation-prompt-short.md'])
  has(read(name).split('===== 以下为任务正文 =====')[0], ['pilot/WORKBUDDY-DAILY.md', 'pilot/WORKBUDDY-PATCH.md', 'pilot/WORKBUDDY-ACTIVE.md'])
assert.equal(full.split('\n\n## 交接与独立验收')[0], daily, '长短版须复用同一任务正文')
assert.match(daily, /^执行模式 = 只读试跑\n模型授权 = 关闭\n/)
assert.equal(active, daily.replace(/^执行模式 = 只读试跑/, '执行模式 = 基础新增'), '正式正文只允许更换执行模式')
assert.deepEqual(active.match(/^(?:执行模式|模型授权) = .+$/gm), ['执行模式 = 基础新增', '模型授权 = 关闭'])
has(active, ['用户明确授权和已有新增权限', '可恢复备份、唯一约束、单一写入窗口及真实回读能力', '禁止退回只读',
  '禁止手拼准入、补签审批', '计划为零条时不写库', '按 admission.json 的 items 顺序', 'A6 扩展另审'])
for (const text of [active, workflow, trial])
  has(text, ['正文完整数 complete', '图文公告数 posters', '超限待续读 deferred', '总待核 pending', 'OCR 或封面候选数不计作已确认数量'])
for (const text of [patch, readme]) has(text, ['WORKBUDDY-ACTIVE.md', '备份', '回读', '明确要求立即执行时才跑新批次'])
has(patch, ['仍为只读试跑', '不能报告切换成功', '模型授权 = 关闭'])
has(patch, ['执行模式 = 基础新增', '模型授权 = 开启', '原私有备份', '恢复', 'cloud-automation-prompt-short.md', 'A6'])
for (const text of [full, patch])
  has(text, ['https://socialbeta.com/campaign ', 'NOWRE', '腾讯周刊', 'sources.json'])
has(full, ['pairKey', 'fingerprint', '腾讯周刊仅作线索', '模糊日期不可进确定日历', '保留人工维护', 'decisions.json', 'inputHash'])

// 日采只转交经过验证的计划。任务模板不再包含独立采集、手写 SQL 或另一个付费入口。
for (const text of tasks)
  assert.doesNotMatch(text, /WebFetch|WebSearch|\b(?:INSERT|UPDATE|DELETE|ALTER|DROP)\b|pilot:(?:daily|review)|--prepare\b|--local-run|--apply-local|--from\b/i)
const scan = '--scan --managed "<完整快照路径>" --batch <批次号>'
const commands = text => [...text.matchAll(/\\workbuddy-daily\.cmd ([^`\r\n]+)/gu)].map(m => m[1])
const action = name => '--' + name + ' --batch <批次号>'
const dry = ['--check', scan, action('plan')]
const main = [...dry, action('live'), action('reconcile')]
assert.deepEqual(commands(trial), dry)
assert.deepEqual(commands(daily), main)
for (const text of [full, workflow])
  assert.deepEqual(commands(text), [...main, action('details'), action('verify-details')])
assert.doesNotMatch(trial, /--live|mode=(write|migrate)/)
assert.equal(daily.match(/--live/g)?.length, 1)
for (const text of [trial, daily]) {
  has(text, ['mode=read', 'wbapp_xJcfplAzA3ksc3kOcjhCiz', 'withheld', '{readAt,items,detailsAvailable:true,details}',
    'pilot/local/daily/<批次号>/', 'before.json', 'raw.json', 'queue.json', 'discovery.json', 'manifest.json',
    'admission.json', 'review.json', 'evidence.json'])
}
has(trial, ['连续两次', '模型调用与云写入均为零', '摘要一致'])
for (const text of [daily, workflow]) {
  has(text, ['北京时间每个自然日总费用上限 1 元', '账本、缓存、锁和未知用量保护', '预留', '估算', '已对账实扣',
    'checks.json', 'materials.json', 'admission.json 的 items', '连续成功前缀', '禁止盲重试', 'receipts.json',
    'after.json', 'base-check.json', '日采不写 collab_details'])
}
has(daily, ['不切换为手工采集', 'sources.json', '国内优先', '传闻、待核、重复或明确已结束不新增',
  '实际新增和模型调用均为零', '单独授权付费', '历史结转不计今日', '未结算立即停付', '原样生成的 sql',
  'RETURNING', '不能用计划数代替回读', '未对账写未知', '不得把日采授权当作扩展授权'])
assert.ok(daily.indexOf('实际新增和模型调用均为零') < daily.indexOf('--live') && daily.indexOf('--live') < daily.indexOf('mode=write'))
for (const text of [full, workflow]) has(text, ['delivery.json', 'a6.json', 'a6-skipped.json', 'final.json', 'final-check.json'])

const scripts = JSON.parse(read('package.json')).scripts
assert.equal(scripts.daily, 'node pilot/daily.mjs')
assert.equal(scripts['daily:scan'], 'node pilot/daily.mjs --scan')
assert.equal(scripts['daily:local'], 'node pilot/daily.mjs --local-run')
assert.equal(scripts['preview:snapshot'], 'node src/serve-snapshot.js')
assert.equal(scripts['pilot:daily'], 'node pilot/run.mjs --review')
assert.equal(scripts['pilot:daily:live'], 'node pilot/daily.mjs --live')
assert.match(scripts.postcollect, /node pilot\/collected\.mjs --offline$/)
assert.equal(scripts['collect:review'], 'node pilot/collected.mjs --offline')
const wrapper = read('workbuddy-daily.cmd')
assert.match(wrapper, /"pilot\\daily\.mjs" %\*/)
assert.doesNotMatch(wrapper, /--live|pilot\\(?:run|workbuddy)\.mjs/)
const status = await execute(['--check'], {storage:{read:()=>undefined, save:assert.fail}})
assert.equal(status.calls, 0)
assert.equal(status.cloudWrites, 0)
await assert.rejects(execute(['--live'], {storage:{read:assert.fail, save:assert.fail}}), /批次/)

// 由程序直接读取配置。通过注入失败请求检查曾经漏掉的入口，避免只验证提示词包含关键词。
const { sources, fetch } = JSON.parse(read('sources.json'))
const config = new Map(sources.map(s => [s.id,s]))
assert.equal(config.size, sources.length)
assert.ok(fetch.maxPages > 0)
for (const id of ['yystv-new','canbaodian-weekly','scla-news','so-news','socialbeta-cross','socialbeta-product',
  'socialbeta-ip','socialbeta-game','socialbeta-anime','socialbeta-merch','socialbeta-crossmarketing'])
  assert.ok(config.has(id), id)
const gamersky = config.get('gamersky')
assert.deepEqual(gamersky.channels, ['all','shouyou'])
has(gamersky.keywords, ['联名','联动','跨界'])
has(config.get('socialbeta-scenes').tags, ['卡通IP','潮玩','美妆','限定产品','快闪','餐饮','新品营销','线下营销'])
const scla = config.get('scla')
assert.deepEqual(scla.tabs, [1,2])
assert.equal(new Set(scla.ips.map(x=>x.id)).size, scla.ips.length)
assert.ok(scla.ips.length >= 15)
assert.equal(config.get('socialbeta-index').url, 'https://socialbeta.com/campaign')
assert.equal(config.get('nowre').url, 'https://nowre.com/feed/')
const qq = config.get('qq-weekly')
assert.equal(qq.tier, 'review')
assert.match(qq.issues[0], /^https:\/\/news\.qq\.com\/rain\/a\//)
const requested = []
const sourceIds = ['socialbeta-index','nowre','qq-weekly']
const result = await discover({batch:'2026-12-19-offline', now:Date.parse('2026-12-19T01:00:00Z'),
  before:{items:[],details:[],detailsAvailable:true,local:true}, sourceIds, delayMs:0, read:async url => { requested.push(url); throw Error('offline') }})
has(requested, [config.get('socialbeta-index').url,config.get('nowre').url,qq.issues[0]])
assert.equal(result.coverage.stats.filter(x=>x.error).length, sourceIds.length)
assert.equal(result.raw.items.length, 0)

// 周复核仍是独立只读任务。
assert.match(weekly,/本批禁止再付费调用/)
assert.equal(scripts['pilot:review'],'node pilot/handoff.mjs')
assert.doesNotMatch(weekly, /pilot:daily|--scan/)
assert.match(weekly, /不混入本地审核包或新增白名单/)
{
  const pilot = weekly.split('## WorkBuddy ')[0]
  for (const term of ['独立会话只读试跑', '不覆盖原任务', '不假设能访问本机', '不并行双写', '国内联名优先',
    '媒体报道不自动视为官方确认', '保留历史，同场补证另列', '不接着执行云端步骤', 'npm run pilot:review',
    '已有状态和审核记录离线重建交接', '模型账本', 'pilot/local/review.json',
    'pilot/local/ready.json', '通过校验的新增白名单', '不得整包上传网页、当作 SQL 或直接写库']) assert.ok(pilot.includes(term), term)
  assert.ok(pilot.includes('`--live` 默认关闭'))
}
const guideRules = text => text.split('\n').filter(line => /^- (先核对同源|同场补证|按款式区分)/.test(line)).join('\n')
for (const term of ['同源正文或盘点 #dN', '不得凭名称相似复制', '各来源名、HTTPS 原文 URL、短引文、报道日、核验日',
  '无报道日的目录只作核对链接', '变更、撤回或冲突先停用', '单品价、套餐价和起售价', '满赠、加价购、换购只记获取条件',
  '赠品不计付费商品', '领取或兑换门槛', '抽选、预约不等于开售', '单店或单款售罄不代表整场结束']) {
  assert.ok(guideRules(weekly).includes(term), term)
}
assert.match(weekly, /禁止写入 collab_details，不向周报 JSON 添加攻略字段/)
assert.match(weekly, /mode=read/)
for(const term of ['两家独立可信来源','同一活动同一节点','转载','sources','跨句','异题互证','撤回',
    '未收录组合','仅作线索','每轮补搜最多 8 个词','最多复核 8 篇新发现或既有关联正文','站外宽搜',
    '活跃及新 IP','第二波周边','需人工核对','动态热点','近 14 天','不依赖固定名单']) assert.ok(weekly.includes(term),term)
assert.doesNotMatch(weekly, /mode=(write|migrate)|\b(?:INSERT|UPDATE|DELETE|ALTER|DROP)\b/i)
const sample = JSON.parse(weekly.split('\n').pop())
assert.deepEqual(Object.keys(sample), ['items'])
const [item] = sample.items
assert.deepEqual(Object.keys(item), ['id', 'url', 'verification'])
assert.deepEqual(Object.keys(item.verification), ['checkedAt', 'events'])
assert.deepEqual(Object.keys(item.verification.events[0]), ['date', 'label', 'scope', 'kind', 'quote'])
console.log('WorkBuddy 21:00 日采、只读试跑、基础新增和周复核格式检查通过')
