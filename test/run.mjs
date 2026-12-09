// 过滤规则回归测试：改 isRumor / isNoise / isNewsStory / isCollab / verify.js 之后跑一遍，
// 立刻能看到误杀（真联名被拦）和漏放（噪声通过）——不用等线上肉眼发现再回来补词。
// 用法：npm test
import { readFileSync } from 'node:fs'
import { reliablePair, splitBrandIp } from '../src/split.js'
import { isCollab, isRumor, isNoise, isNewsStory, resolveSclaPair } from '../src/collect.js'
import { verifyCollab } from '../src/verify.js'

const { items } = JSON.parse(readFileSync(new URL('./fixtures.json', import.meta.url), 'utf8'))

function judge(e) {
  const t = e.title
  const scla = (e.source || '').includes('新创华')
  if (isRumor(t)) return { blocked: true, stage: '传闻词' }
  if (isNoise(t)) return { blocked: true, stage: '评论噪声' }
  if (isNewsStory(t)) return { blocked: true, stage: '新闻叙事' }
  if (!(isCollab(t) || scla)) return { blocked: true, stage: '非联名' }
  if (e.tier !== 'discovery') return { blocked: false, stage: '通过（trusted 源不做正文确证）' }
  const pair = reliablePair(t)
  if (!pair.ok) return { blocked: true, stage: '实体质量闸', reasons: ['标题拆不出可信的品牌/IP 名'] }
  const v = verifyCollab({ title: t, brand: pair.brand, ip_name: pair.ip_name, body: e.body })
  return v.pass
    ? { blocked: false, stage: '通过（正文确证）', score: v.score }
    : { blocked: true, stage: '正文确证', reasons: v.reasons, score: v.score }
}

// 可选断言：fixtures 里给了 pair: { brand, ip } 就核对拆分结果（方向查表 / 别名归一）。
// 走与采集完全相同的入口：discovery → reliablePair；新创华 → resolveSclaPair（频道 IP 取 source 第二段）；
// 其余 trusted → splitBrandIp。改 split.js / dicts.js 的方向规则后，这里会直接报出行为变化。
function pairOf(e) {
  const src = e.source || ''
  if (src.includes('新创华')) return resolveSclaPair(e.title, (src.split('·')[1] || '').trim())
  return e.tier === 'discovery' ? reliablePair(e.title) : splitBrandIp(e.title)
}

const bad = []
let pass = 0
let pairChecked = 0
for (const e of items) {
  const r = judge(e)
  const wantBlocked = e.kind === 'noise'
  let ok = r.blocked === wantBlocked
  let pairErr = ''
  if (e.pair) {
    pairChecked++
    const got = pairOf(e)
    if (got.brand !== e.pair.brand || got.ip_name !== e.pair.ip) {
      ok = false
      pairErr = `拆分不符：期望 ${e.pair.brand}|${e.pair.ip}，实际 ${got.brand}|${got.ip_name}`
    }
  }
  if (ok) { pass++; continue }
  bad.push({
    e,
    r,
    type: pairErr ? '拆分结果不符（方向/别名）' : wantBlocked ? '漏放（噪声通过了）' : '误杀（真联名被拦）',
    pairErr,
  })
}

console.log(`用例 ${items.length} 条：通过 ${pass}，问题 ${bad.length}\n`)
for (const b of bad) {
  console.log(`✗ ${b.type}｜${b.e.title}`)
  console.log(`    ${b.e.source} | ${b.e.url}`)
  console.log(`    判定：${b.r.stage}${b.r.reasons ? ' — ' + b.r.reasons.join('；') : ''}\n`)
}
if (!bad.length) console.log('全部符合预期。')
process.exit(bad.length ? 1 : 0)
