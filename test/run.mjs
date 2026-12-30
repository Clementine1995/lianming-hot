// 过滤规则回归测试：改 isRumor / isNoise / isNewsStory / isCollab / verify.js 之后跑一遍，
// 立刻能看到误杀（真联名被拦）和漏放（噪声通过）——不用等线上肉眼发现再回来补词。
// 用法：npm test
import { readFileSync } from 'node:fs'
import './nowre.mjs'
import './qq-weekly.mjs'
import './supplements.mjs'
import './recall.mjs'
import './guide.mjs'
import './guide-quality.mjs'
import './published.mjs'
import './campaigns.mjs'
import './calendar-evidence.mjs'
import './guide-evidence.mjs'
import './gallery.mjs'
import './status.mjs'
import './date-evidence.mjs'
import './discovery.mjs'
import './interest.mjs'
import './follow-up.mjs'
import {verifyDisplay} from './display-filter.mjs'
import './review-status.mjs'
import './audit.mjs'
import './automation.mjs'
import './ingest.mjs'
import './migrate-details.mjs'
import './cloud.mjs'
import './preview.mjs'
import './release-layout.mjs'
import {verifyLinkedGuide} from './linked-guide.mjs'
import { reliablePair, splitBrandIp } from '../src/split.js'
import { isCollab, isRumor, isNoise, isNewsStory, resolveSclaPair, detectRegion } from '../src/collect.js'
import { verifyCollab } from '../src/verify.js'
import { parseDigestIndex, parseDigestSection } from '../src/digest.js'
import { extractPeriod, extractPeriodFromBody, inferPhase } from '../src/period.js'

await verifyLinkedGuide(new URL('../guide/',import.meta.url))
await verifyDisplay(new URL('../guide/',import.meta.url))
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

// ---- digest（盘点文）解析回归 ----
// 盘点文的采集单元是「一篇文章 = N 条联名」，解析错一处就会整批漏采或把财报/新品当联名。
// fixture 是真实抓下来的 .article-body（保留 <strong> 把名字切碎的原始结构）与账号页 JSON。
const dbad = []
const dcheck = (name, cond, detail) => { if (!cond) dbad.push({ name, detail }) }
{
  const idxHtml = readFileSync(new URL('./fixtures-digest-index.html', import.meta.url), 'utf8')
  const artHtml = readFileSync(new URL('./fixtures-digest.html', import.meta.url), 'utf8')

  const arts = parseDigestIndex(idxHtml, { titleRe: /一周茶咖大事件/ })
  dcheck('账号页自动发现期次', arts.length === 3, `期望 3 期，实际 ${arts.length}`)
  dcheck('期次按日期降序', arts[0] && arts[0].date === '2026-12-07', `首期 ${arts[0] && arts[0].date}`)
  dcheck('期次 URL 走 m 站', arts.every((a) => a.url.startsWith('https://m.163.com/dy/article/')), arts.map((a) => a.url).join(', '))

  const secs = parseDigestSection(artHtml)
  dcheck('联名小节条数', secs.length === 11, `期望 11 条，实际 ${secs.length}`)
  dcheck('序号连续到 11', secs.length === 11 && secs[10].n === 11, `末条 n=${secs[10] && secs[10].n}`)
  // 只取联名小节：财报/融资/招聘（一周大事件）与纯新品（一周典型新品）都不能混进来
  const pairs = secs.map((s) => s.pair).join(' ')
  dcheck('不含大事件噪声', !/NOWWA|融资|招聘|辟谣|DeepSeek/.test(pairs), pairs.slice(0, 120))
  dcheck('不含纯新品条目', !/^\s*(古茗|奈雪的茶|书亦烧仙草)\s*｜/.test(pairs) && !pairs.includes('肯悦咖啡'), pairs.slice(0, 120))
  dcheck('不越界到栏目尾注', !pairs.includes('白皮书'), pairs.slice(-80))
  // <strong> 把名字切碎：必须取整个 <p> 的 text
  dcheck('碎 strong 拼接完整', secs[8] && secs[8].pair === 'CoCo都可 × 《战双帕弥什》', `第9条 "${secs[8] && secs[8].pair}"`)
  // 描述里也含 ×，只能按第一个 ｜ 切
  dcheck('按首个竖线切分', secs[7] && secs[7].pair === '沪上阿姨 × 初音未来' && secs[7].desc.startsWith('12月4日'), `第8条 "${secs[7] && secs[7].pair}"`)
  dcheck('库迪×蓝精灵在内', secs.some((s) => s.pair === '库迪咖啡 × 蓝精灵'), '缺第4条')
  // 实体质量闸：描述前缀 + 拉丁专名 / 品牌括号限定语
  const p11 = reliablePair(secs[10] ? secs[10].pair : '')
  dcheck('拉丁专名兜底', p11.ok && p11.ip_name === 'Woo Youngmi', `第11条 ok=${p11.ok} ip="${p11.ip_name}"`)
  const p6 = reliablePair(secs[5] ? secs[5].pair : '')
  dcheck('品牌括号限定语剥离', p6.brand === '霸王茶姬', `第6条 brand="${p6.brand}"`)
  // 活动期来自描述（snippet 路径），不是标题
  const pb1 = extractPeriodFromBody(secs[0].desc, '2026-12-07', { title: secs[0].pair })
  dcheck('描述抽开始日', pb1.start_date === '2026-12-14', `第1条 start=${pb1.start_date}`)
  const pb4 = extractPeriodFromBody(secs[3].desc, '2026-12-07', { title: secs[3].pair })
  dcheck('未官宣不编造日期', !pb4.start_date && !pb4.end_date, `第4条 start=${pb4.start_date} end=${pb4.end_date}`)

  // 形态 B（11-30 期）：序号跨小节全局连续（联名小节是 8、9），描述独立成段（「事件：…」）
  const bHtml = readFileSync(new URL('./fixtures-digest-b.html', import.meta.url), 'utf8')
  const bs = parseDigestSection(bHtml)
  dcheck('形态B 条数', bs.length === 2, `期望 2 条，实际 ${bs.length}`)
  dcheck('形态B 序号不从1起', bs[0] && bs[0].n === 8 && bs[1] && bs[1].n === 9, bs.map((s) => s.n).join(','))
  dcheck('形态B 描述取下一段', bs[0] && bs[0].desc.startsWith('11月26日全国上线'), `desc="${bs[0] && bs[0].desc.slice(0, 30)}"`)
  dcheck('形态B 不越界', !bs.some((s) => /Tims|加盟/.test(s.pair)), bs.map((s) => s.pair).join(' / '))
  const pbB = extractPeriodFromBody(bs[0].desc, '2026-11-30', { title: bs[0].pair })
  dcheck('形态B 抽开始日', pbB.start_date === '2026-11-26', `start=${pbB.start_date}`)

  // 形态 C（11-23 期）：行业分析体，小节里混着趋势标题/自有新品，只有个别是真联名
  const cHtml = readFileSync(new URL('./fixtures-digest-c.html', import.meta.url), 'utf8')
  const cs = parseDigestSection(cHtml)
  dcheck('形态C 取到真联名', cs.some((s) => s.pair === '肯悦×听潮阁'), cs.map((s) => s.pair).join(' / '))
  dcheck('形态C 排除自有新品', !cs.some((s) => /Manner星空银吸管杯|霸王茶姬九周年/.test(s.pair)), cs.map((s) => s.pair).join(' / '))
  dcheck('形态C 趋势标题被实体闸拦', !reliablePair('联名的“包材化”').ok, '趋势标题不该判为可信实体')
  const cReal = cs.find((s) => s.pair === '肯悦×听潮阁')
  dcheck('形态C 正文并入描述', cReal && cReal.desc.includes('11月16日'), `desc="${cReal && cReal.desc.slice(0, 60)}"`)
  dcheck('形态C 不越界', !cs.some((s) => /库迪：总部大楼|幸运咖/.test(s.pair)), cs.map((s) => s.pair).join(' / '))

  // 形态 D（12-28 代表结构）：竖线前只有品牌，合作对象与商品分布在同一段或后续段落，
  // 同期混排普通新品、促销和常规营销。必须按编号还原整个条目后判断联名，不误收噪声。
  const dHtml = readFileSync(new URL('./fixtures-digest-d.html', import.meta.url), 'utf8')
  const ds = parseDigestSection(dHtml)
  dcheck('形态D 只拆出两条真联名', ds.length === 2 && ds.every((s) => s.n === 3 || s.n === 7), ds.map((s) => `${s.n}:${s.pair}`).join(' / '))
  dcheck('形态D 竖线前只有品牌也能拆出合作方', ds[0] && ds[0].pair === '奈雪的茶 × 堆堆' && ds[0].brand === '奈雪的茶' && ds[0].partner === '堆堆', ds[0] && ds[0].pair)
  dcheck('形态D 合作方在后续段落', ds[1] && ds[1].pair === '柠季 × Ddung 冬己娃娃' && ds[1].brand === '柠季' && ds[1].partner === 'Ddung 冬己娃娃', ds[1] && ds[1].pair)
  dcheck('形态D 保留原句与条目编号', ds[0]?.quote.includes('携手潮玩品牌堆堆推出联名') && ds[1]?.quote.includes('12月1日起在全国门店上线'), JSON.stringify(ds.map((s) => s.quote)))
  dcheck('形态D 商品与时间进入描述', ds[0]?.desc.includes('主题店') && ds[0]?.desc.includes('11月28日') && ds[1]?.desc.includes('杯套') && ds[1]?.desc.includes('12月1日'), JSON.stringify(ds.map((s) => s.desc)))
  dcheck('形态D 普通新品促销营销不误收', !ds.some((s) => /古茗|霸王茶姬|瑞幸|沪上阿姨|茶百道|书亦|某品牌/.test(s.pair)), ds.map((s) => s.pair).join(' / '))
  // 同一段里竖线后直接给合作方，也必须识别，不依赖固定格式。
  const inline = parseDigestSection('<div class="article-body"><p>一周典型联名</p>' +
    '<p>3、奈雪的茶｜携手堆堆推出联名主题系列。</p>' +
    '<p>4、某咖啡｜推出自有新品，第二杯半价。</p>' +
    '<p>5、柠季｜与Ddung 冬己娃娃联名推出限定杯套。</p></div>')
  dcheck('形态D 同段竖线后识别合作方', inline.length === 2 && inline[0].n === 3 && inline[0].partner === '堆堆' && inline[1].n === 5 && inline[1].partner === 'Ddung 冬己娃娃', JSON.stringify(inline))

  const weekly = (...lines) => '<div class="article-body"><p>一周典型新品与联名</p><p>' + lines.join('</p><p>') + '</p></div>'
  const mixed = parseDigestSection(weekly(
    '1、茶社｜茶社×星岛推出联名饮品。', '12.28正式发售。',
    '2、冰室｜新店开幕。', '与 Ddung 冬己娃娃联名推出限定杯套。',
    '3、茶社｜冰饮回归。', '携手 TOP TOY 旗下的潮玩IP堆堆推出联名主题店。',
    '4、冰室｜冰室 × Moon Land 联名活动开启。',
    '5、茶社｜联动《光与夜之恋》推出限定周边。', '12月30日全国上线。',
    '一周大事件', '6、冰室｜与星岛联名推出礼盒。'))
  dcheck('跨段省略品牌、乘号和复合名称', mixed.map(s => s.pair).join('/') ===
    '茶社 × 星岛/冰室 × Ddung 冬己娃娃/茶社 × 堆堆/冰室 × Moon Land/茶社 × 光与夜之恋', JSON.stringify(mixed))
  dcheck('日期留在所属条目且不跨栏目', mixed[0]?.desc.endsWith('12.28正式发售。') &&
    mixed[4]?.quote.endsWith('12月30日全国上线。') && !mixed[1]?.quote.includes('12.28'), JSON.stringify(mixed))
  const fragments = parseDigestSection(weekly(
    '1、茶社｜活动详情公布。', '与', 'Ddung 冬己娃娃推出联名杯套。',
    '2、冰室｜携手韩国设计师品牌Woo Youngmi推出联名套餐。',
    '3、茶社｜与《崩坏：星穹铁道》合作推出联名周边。',
    '一周典型营销', '本周还有以下活动。', '4、冰室｜携手星岛推出限定联名饮品。'))
  dcheck('关系词独立成段、名称带修饰或标点、下节带导语', fragments.map(s => s.partner).join('/') ===
    'Ddung 冬己娃娃/Woo Youngmi/崩坏：星穹铁道', JSON.stringify(fragments))
  const actions = parseDigestSection(weekly(
    '1、茶社×星岛推出联名新品。', '2、茶社｜推出与星岛联名的杯套。',
    '3、冰室 × 《崩坏：星穹铁道》12月28日发售联名礼盒。',
    '4、茶社｜携手韩国设计师品牌Woo Youngmi定制联名周边。'))
  dcheck('合作对象与发布动作分离，保留商品和日期', actions.map(s => s.partner).join('/') ===
    '星岛/星岛/崩坏：星穹铁道/Woo Youngmi' && actions[0]?.pair === '茶社×星岛' &&
    actions[0]?.desc.includes('联名新品') && actions[2]?.desc.includes('12月28日'), JSON.stringify(actions))
  const ordinary = parseDigestSection(weekly(
    '1、茶社｜联合推出新品草莓奶茶。', '2、茶社｜推出新品草莓和茶社招牌奶茶。',
    '3、冰室｜本次联名对象尚未公布。', '4、茶社｜官宣首款联名新品上市。',
    '5、冰室｜XL大杯新品上线。', '6、茶社｜联合研发新品，门店开售。',
    '7、茶社｜联名杯套上新。', '8、冰室｜联名商品重新上架。'))
  dcheck('普通新品及未指明对象的联名不生成补查词', !ordinary.length, JSON.stringify(ordinary))
  const short = parseDigestSection(weekly('1、茶社｜与星岛联名开售。') +
    '<aside><p>2、冰室｜携手星岛推出联名新品。</p></aside>')
  dcheck('短周刊不取正文外的同序号推荐', short.length === 1 && short[0].brand === '茶社', JSON.stringify(short))

  // 地区：产地修饰语里的地名不代表活动市场（「全球总部旗舰店」「韩国设计师品牌」都在国内卖）
  const regionOf = (n) => { const s = secs[n - 1]; return detectRegion(`${s.pair} ${s.desc}`) }
  dcheck('地区·全球总部不算海外', regionOf(1) === 'cn', `蜜雪冰城×盗墓笔记 → ${regionOf(1)}`)
  dcheck('地区·设计师国籍不算海外', regionOf(11) === 'cn', `Manner×Woo Youngmi → ${regionOf(11)}`)
  dcheck('地区·新加坡门店算海外', regionOf(6) === 'overseas', `霸王茶姬（新加坡） → ${regionOf(6)}`)
  dcheck('地区·多国市场算海外', regionOf(7) === 'overseas', `茶百道×罗渽民 → ${regionOf(7)}`)
  dcheck('地区·中国内地开卖算国内', regionOf(2) === 'cn', `星巴克×宝可梦 → ${regionOf(2)}`)
}

// ---- 活动期抽取回归（period-labels.json 30 条人工标注）----
// period.js 的分句扫描有 200+ 行、以前零回归覆盖：词表一调就可能悄悄把 20/21 打回 8/21。
// 这里跑的是**入库层**口径（与 collect.js 同一条链），不是只看抽取层——
// 标题抽取 → 标题称已在售则用发文日推断 → 正文明写日期可覆盖该推断 → 补结束日。
// 正文取自 fixtures.json（按 url 关联），**纯离线**，不打网络。
const pbad = []
let periodTally = null
const { labels: periodLabels } = JSON.parse(readFileSync(new URL('./period-labels.json', import.meta.url), 'utf8'))
const fxByUrl = new Map(items.map((e) => [e.url, e]))

// 已知边界：当前规则确实做不到、且已确认「该空/该有」的两条。
// 修好其中任何一条就把它从这里删掉；**变多说明有人改坏了**（下面的长度断言会拦）。
const KNOWN_BOUNDARY = [
  // 标题「火热来袭」被判成 live → 走「发文日推断」，给了 2024-03-01，标注该空。
  // 根因：正文里没有任何日期（时间信息在海报图里，文字未写）。
  { url: 'https://shouyou.gamersky.com/news/202403/1714203.shtml', field: 'start', verdict: 'over' },
  // 单场线下赛事，只有举行日 —— period.js 的分句否决（赛事/赛程/锦标赛…）整句不算活动期。
  // AGENTS 约定 19 已记为已知边界：赛事类活动期不抽。
  { url: 'https://shouyou.gamersky.com/news/202311/1666818.shtml', field: 'start', verdict: 'miss' },
]
{
  const empty = (v) => v === null || v === undefined || v === ''
  // ok=正确（含该空就空）｜alt=标注里记为可接受的替代答案｜wrong=给了但不对｜miss=该有却空｜over=该空却给了
  const verdict = (got, want, alt) => {
    if (empty(want)) return empty(got) ? 'ok' : alt && got === alt ? 'alt' : 'over'
    if (empty(got)) return 'miss'
    if (got === want) return 'ok'
    return alt && got === alt ? 'alt' : 'wrong'
  }
  const isKnown = (url, field, v) => KNOWN_BOUNDARY.some((k) => k.url === url && k.field === field && k.verdict === v)
  const tally = { wrong: 0, miss: 0, over: 0, known: 0, cases: 0 }
  const missingBody = []

  for (const lb of periodLabels) {
    const item = fxByUrl.get(lb.url)
    if (!item || !item.body) { missingBody.push(lb.url); continue }
    tally.cases++
    const pubDate = lb.pubDate
    const t = extractPeriod(item.title, pubDate)
    let start = t.start_date
    let end = t.end_date
    let inferred = false
    if (!start && inferPhase(item.title) === 'live' && pubDate) {
      start = pubDate
      inferred = true
    }
    const b = extractPeriodFromBody(item.body || '', pubDate, { title: item.title })
    const bodyInferred = /在售措辞/.test(b.date_source || '')
    if (b.start_date && (!start || (inferred && !bodyInferred))) start = b.start_date
    if (!end && b.end_date) end = b.end_date

    for (const [field, got, want, alt] of [
      ['start', start, lb.start, lb.alt && lb.alt.start],
      ['end', end, lb.end, lb.alt && lb.alt.end],
    ]) {
      const v = verdict(got, want, alt)
      // 错值（给了但不对）是最严重的——等于写进了错日期，永远算失败，不进已知边界。
      if (v === 'wrong') {
        tally.wrong++
        pbad.push({ kind: '错值', title: lb.title, field, got, want, url: lb.url })
        continue
      }
      if (v !== 'miss' && v !== 'over') continue
      if (isKnown(lb.url, field, v)) { tally.known++; continue }
      tally[v]++
      pbad.push({ kind: v === 'miss' ? '漏抽' : '误抽', title: lb.title, field, got, want, url: lb.url, note: lb.note })
    }
  }

  if (missingBody.length) pbad.push({ kind: '缺正文', title: `${missingBody.length} 条标注在 fixtures.json 里找不到正文`, field: '-', got: '-', want: '-', url: missingBody[0] })
  if (tally.cases !== periodLabels.length) pbad.push({ kind: '覆盖不足', title: `只跑 ${tally.cases}/${periodLabels.length} 条标注`, field: '-', got: tally.cases, want: periodLabels.length, url: '-' })
  // 已知边界只能变少不能变多：新增一条不合预期就是回归
  if (tally.known !== KNOWN_BOUNDARY.length) pbad.push({ kind: '已知边界失效', title: `KNOWN_BOUNDARY 列了 ${KNOWN_BOUNDARY.length} 条，实际命中 ${tally.known} 条（规则变了就同步这份清单）`, field: '-', got: tally.known, want: KNOWN_BOUNDARY.length, url: '-' })
  periodTally = tally
}

console.log(`用例 ${items.length} 条：通过 ${pass}，问题 ${bad.length}`)
console.log(`digest 解析断言：${dbad.length ? '问题 ' + dbad.length : '全部通过'}`)
if (periodTally) {
  const t = periodTally
  console.log(`活动期回归 ${t.cases} 条标注：错值 ${t.wrong}｜漏抽 ${t.miss}｜误抽 ${t.over}｜已知边界 ${t.known}`)
}
console.log('')
for (const b of bad) {
  console.log(`✗ ${b.type}｜${b.e.title}`)
  console.log(`    ${b.e.source} | ${b.e.url}`)
  console.log(`    判定：${b.r.stage}${b.r.reasons ? ' — ' + b.r.reasons.join('；') : ''}\n`)
}
for (const d of dbad) console.log(`✗ digest｜${d.name}：${d.detail}\n`)
for (const p of pbad) {
  console.log(`✗ 活动期·${p.kind}｜${p.title}`)
  console.log(`    ${p.field}：实际 ${p.got ?? '空'}，标注 ${p.want ?? '空'}`)
  console.log(`    ${p.url}${p.note ? '\n    ' + p.note : ''}\n`)
}
if (!bad.length && !dbad.length && !pbad.length) console.log('全部符合预期。')
process.exit(bad.length || dbad.length || pbad.length ? 1 : 0)
