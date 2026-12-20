// 「一条原文 → 结构化字段」抽取评测。
//
// 用法：
//   node test/extract-eval.mjs --baseline            只跑现有规则基线（不联网，随时可跑）
//   node test/extract-eval.mjs --dry [--case=3]      打印一条 prompt，不发请求
//   node test/extract-eval.mjs [--limit=N] [--out=data/extract-eval.json]
//
// 模型通道走 OpenAI 兼容接口，从环境变量读（不要把 key 贴到对话里）：
//   LLM_BASE_URL  例如 https://api.openai.com/v1
//   LLM_API_KEY
//   LLM_MODEL     例如 gpt-4o-mini / deepseek-flash / qwen-plus。DeepSeek 固定走项目共用额度和官方接口。
//
// 评分口径（两层，避免「在售措辞兜底」冒充抽取）：
//   抽取层：模型原样输出。explicit/rel 要日期对；onsale 要 start=null 且 basis=onsale；none 要全空。
//   入库层：模拟 collect.js 的兜底——start=null 且 basis=onsale 时用发文日作下界——再和标注比。
// 基线（现有 extractPeriod + extractPeriodFromBody + collect.js 的组合规则）只按入库层算。
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { extractPeriod, extractPeriodFromBody, inferPhase } from '../src/period.js'
import { splitBrandIp, reliablePair } from '../src/split.js'
import { resolveSclaPair } from '../src/collect.js'
import { complete, loadLedger } from '../pilot/ledger.mjs'
import { hash, locked, shanghai } from '../pilot/store.mjs'
import { officialKey, request } from './deepseek-guide/model.mjs'

const arg = (k) => {
  const a = process.argv.find((x) => x.startsWith(`--${k}`))
  if (!a) return null
  const eq = a.indexOf('=')
  return eq === -1 ? true : a.slice(eq + 1)
}
const BASELINE = !!arg('baseline')
const DRY = !!arg('dry')
const LIMIT = arg('limit') ? Number(arg('limit')) : Infinity
const OUT = arg('out') || fileURLToPath(new URL('../data/extract-eval.json', import.meta.url))

const fx = JSON.parse(readFileSync(new URL('./fixtures.json', import.meta.url), 'utf8'))
const { labels } = JSON.parse(readFileSync(new URL('./period-labels.json', import.meta.url), 'utf8'))
const byUrl = new Map(fx.items.map((e) => [e.url, e]))
const cases = labels
  .map((l) => ({ label: l, item: byUrl.get(l.url) }))
  .filter((c) => c.item)
  .slice(0, LIMIT)

// ───────────────────────── prompt ─────────────────────────
const SYSTEM = '你是「品牌×IP 联名信息站」的结构化抽取引擎。只输出一个 JSON 对象，不要任何多余文字。'

const RULES = `字段：
- is_collab：布尔。这篇原文讲的是不是「已官宣的品牌×IP 联名 / 联动 / 授权周边合作」？传闻、请愿、联名信、评论盘点、纯游戏发售新闻一律 false。
- brand：品牌方，没有就空串。ip：IP 方，没有就空串。
- start_date / end_date：联名活动期，YYYY-MM-DD；原文没写就填 null。
- start_evidence / end_evidence：支撑该日期的原文片段，必须能在原文里逐字找到；对应日期为 null 时填空串。
- start_basis：explicit（原文明写日期）/ relative（今日·今晚·明天·即日起 等相对表述）/ onsale（只说已发售·已上新·近日发售，没有日期）/ none（原文没有活动期）。
- reason：一句话依据。

活动期硬规则：
1. 只认「联名/联动活动本身」的开始与结束：开售、上线、发售、活动起止、套餐销售期。
2. 以下日期一律不算活动期，必须填 null：游戏/作品自身的发售日或公测日、赛事/比赛期、兑换码或礼券有效期、预计发货时间、官宣日、宣传片/海报发布日、玩家发帖日、媒体发文日。
3. 相对表述（今日/今晚/明天/即日起）用「发文日」换算成绝对日期，start_basis 记 relative。
4. 原文只说「近日发售 / 已上新 / 现已发售」而没有任何日期 → start_date 填 null，start_basis 记 onsale。不要用发文日去填。
5. 结束日只有原文明确写了才填；「限量 / 先到先得 / 售完即止」不是结束日。
6. 年份缺失时按发文日推断；跨年的结束日（结束月小于开始月）年份 +1。
7. 不要推断、不要编造，拿不准就填 null。`

function buildPrompt({ item, label }) {
  return `${RULES}

发文日：${label.pubDate}
来源：${item.source || ''}
标题：${item.title}
正文：${(item.body || '').replace(/\s+/g, ' ').trim()}

只输出 JSON。`
}

// ───────────────────────── 模型调用 ─────────────────────────
// 两种协议都支持：OpenAI 兼容（/chat/completions）与 Anthropic 兼容（/v1/messages）。
// 默认按 base url 判断（带 /anthropic 走 Anthropic），也可用 LLM_PROTOCOL=openai|anthropic 强制。
const BASE = (process.env.LLM_BASE_URL || '').trim()
const KEY = (process.env.LLM_API_KEY || '').trim()
const MODEL = (process.env.LLM_MODEL || '').trim()
const DEEPSEEK = /deepseek/i.test(MODEL) || (URL.canParse(BASE) && /deepseek/i.test(new URL(BASE).hostname))
const PROTOCOL = DEEPSEEK ? 'openai' : (process.env.LLM_PROTOCOL || '').trim().toLowerCase() || (/\/anthropic(\/|$)/.test(BASE) ? 'anthropic' : 'openai')
const budgetDay=shanghai(Date.now())

function endpoint() {
  if (DEEPSEEK) return 'https://api.deepseek.com/chat/completions'
  const b = BASE.replace(/\/+$/, '')
  if (PROTOCOL === 'anthropic') {
    if (/\/messages$/.test(b)) return b
    return /\/v\d+$/.test(b) ? `${b}/messages` : `${b}/v1/messages`
  }
  return /\/chat\/completions$/.test(b) ? b : `${b}/chat/completions`
}

async function callModel(prompt) {
  if (DEEPSEEK) return locked(async()=>{
    const key=()=>officialKey({LLM_MODEL:MODEL,LLM_BASE_URL:BASE,LLM_API_KEY:KEY})
    const payload=JSON.stringify({model:MODEL,thinking:{type:'disabled'},max_tokens:1100,temperature:0,
      response_format:{type:'json_object'},messages:[{role:'system',content:SYSTEM},{role:'user',content:prompt}]})
    const id=hash(['extract-eval',payload])
    const ledger=loadLedger(true)
    const budget=await complete([{id,payload}],true,ledger,{key,day:budgetDay,
      send:(token,body)=>request(token,body,true)})
    if (budget.stopped) throw Error(budget.stopped)
    const parsed=ledger[id]?.rows?.[0]
    if (!parsed) throw Error('已计量但输出无效，不重复调用')
    return {raw:JSON.stringify(parsed),parsed,usage:ledger[id].usage,cached:!!budget.cached}
  })
  let lastErr
  for (let attempt = 0; attempt < 3; attempt++) {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), 90_000)
    try {
      const isAnth = PROTOCOL === 'anthropic'
      const res = await fetch(endpoint(), {
        method: 'POST',
        redirect: 'error',
        signal: ctrl.signal,
        headers: isAnth
          ? { 'content-type': 'application/json', 'x-api-key': KEY, 'anthropic-version': '2023-06-01' }
          : { 'content-type': 'application/json', authorization: `Bearer ${KEY}` },
        body: JSON.stringify(
          isAnth
            ? {
                model: MODEL,
                max_tokens: 1200,
                temperature: 0,
                system: SYSTEM,
                messages: [{ role: 'user', content: prompt }],
              }
            : {
                model: MODEL,
                temperature: 0,
                response_format: { type: 'json_object' },
                messages: [
                  { role: 'system', content: SYSTEM },
                  { role: 'user', content: prompt },
                ],
              },
        ),
      })
      if (!res.ok) {
        const body = (await res.text()).slice(0, 200)
        // 429/5xx 重试，其余（401/404/400）直接抛
        if (res.status === 429 || res.status >= 500) throw Object.assign(new Error(`HTTP ${res.status} ${body}`), { retry: true })
        throw new Error(`HTTP ${res.status} ${body}`)
      }
      const data = await res.json()
      const text = isAnth
        ? (data.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('')
        : data?.choices?.[0]?.message?.content || ''
      return { raw: text, parsed: parseJson(text), usage: data?.usage || null }
    } catch (err) {
      lastErr = err
      if (!err.retry && !/aborted|AbortError|fetch failed/i.test(String(err.message))) break
      await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)))
    } finally {
      clearTimeout(timer)
    }
  }
  throw lastErr
}

function parseJson(text) {
  const t = String(text || '').trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim()
  try {
    return JSON.parse(t)
  } catch {
    const m = t.match(/\{[\s\S]*\}/)
    if (!m) return null
    try {
      return JSON.parse(m[0])
    } catch {
      return null
    }
  }
}

// ───────────────────────── 校验 ─────────────────────────
const ISO_RE = /^\d{4}-\d{2}-\d{2}$/
const norm = (s) => String(s || '').replace(/\s+/g, '')
const isRealDate = (s) => {
  if (!ISO_RE.test(String(s || ''))) return false
  const [y, m, d] = String(s).split('-').map(Number)
  const dt = new Date(y, m - 1, d) // 用本地分量比对，别用 toISOString（时区会差一天）
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d
}

/** 字段级校验：格式 + 证据必须能在原文里找到（防止编日期）。 */
function validate(out, item) {
  const issues = []
  if (!out || typeof out !== 'object') return { ok: false, issues: ['输出不是 JSON 对象'] }
  const hay = norm(`${item.title} ${item.body || ''}`)
  for (const [dateKey, evKey] of [
    ['start_date', 'start_evidence'],
    ['end_date', 'end_evidence'],
  ]) {
    const v = out[dateKey]
    if (v === null || v === undefined || v === '') continue
    if (!isRealDate(v)) {
      issues.push(`${dateKey} 格式非法：${v}`)
      continue
    }
    const ev = norm(out[evKey])
    if (ev.length >= 4 && !hay.includes(ev)) issues.push(`${dateKey} 的证据在原文里找不到（疑似编造）：${out[evKey]}`)
    if (ev.length < 4) issues.push(`${dateKey} 缺证据片段`)
  }
  if (out.start_date && out.end_date && out.end_date < out.start_date) issues.push('end_date 早于 start_date')
  return { ok: issues.length === 0, issues }
}

// ───────────────────────── 基线（现有规则） ─────────────────────────
const INFERRED_SRC = /(即日起|推断|在售措辞|模糊日期)/

function baseline({ item, label }) {
  const pubDate = label.pubDate
  const t = extractPeriod(item.title, pubDate)
  let start = t.start_date
  let end = t.end_date
  let src = t.date_source
  // 与 collect.js 同口径：标题称已在售 → 发文日推断；正文明写的日期可以覆盖这条推断
  let inferred = false
  if (!start && inferPhase(item.title) === 'live' && pubDate) {
    start = pubDate
    src = '发文日推断（标题称已在售）'
    inferred = true
  }
  const b = extractPeriodFromBody(item.body || '', pubDate, { title: item.title })
  const bodyInferred = /在售措辞/.test(b.date_source || '')
  if (b.start_date && (!start || (inferred && !bodyInferred))) {
    start = b.start_date
    src = b.date_source
  }
  if (!end && b.end_date) {
    end = b.end_date
    if (!src) src = b.date_source
  }
  const pair = (item.source || '').includes('新创华')
    ? resolveSclaPair(item.title, (item.source.split('·')[1] || '').trim())
    : item.tier === 'discovery'
      ? reliablePair(item.title)
      : splitBrandIp(item.title)
  return { start, end, src, inferred: INFERRED_SRC.test(src || ''), brand: pair.brand, ip: pair.ip_name }
}

// ───────────────────────── 评分 ─────────────────────────
function judgeField(got, want, alt) {
  // ok=正确（含该空就空）｜alt=可接受替代答案｜wrong=给了但不对｜miss=该有却空｜over=该空却给了
  const empty = (v) => v === null || v === undefined || v === ''
  if (empty(want)) {
    if (empty(got)) return 'ok'
    return alt && got === alt ? 'alt' : 'over'
  }
  if (empty(got)) return 'miss'
  if (got === want) return 'ok'
  if (alt && got === alt) return 'alt'
  return 'wrong'
}

const pct = (n, d) => (d ? `${((n / d) * 100).toFixed(0)}%` : '—')

function countField(rows, key) {
  const c = { want: 0, hit: 0, alt: 0, wrong: 0, miss: 0, nullWant: 0, nullOk: 0, nullAlt: 0, over: 0 }
  for (const r of rows) {
    const v = r[`${key}Verdict`]
    const want = r[key === 'start' ? 'wantStart' : 'wantEnd']
    if (want) {
      c.want++
      if (v === 'ok') c.hit++
      else if (v === 'alt') c.alt++
      else if (v === 'wrong') c.wrong++
      else if (v === 'miss') c.miss++
    } else {
      c.nullWant++
      if (v === 'ok') c.nullOk++
      else if (v === 'alt') c.nullAlt++
      else if (v === 'over') c.over++
    }
  }
  return c
}

function report(name, rows) {
  const line = (c) =>
    `命中 ${c.hit + c.alt}/${c.want}（${pct(c.hit + c.alt, c.want)}${c.alt ? `，其中替代答案 ${c.alt}` : ''}）｜该空就空 ${c.nullOk}/${c.nullWant}（${pct(c.nullOk, c.nullWant)}${c.nullAlt ? `，另有 ${c.nullAlt} 条给了标注里记为可接受的替代答案` : ''}）｜错值 ${c.wrong}｜漏抽 ${c.miss}｜误抽 ${c.over}`
  console.log(`${name}\n  start：${line(countField(rows, 'start'))}\n  end  ：${line(countField(rows, 'end'))}`)
}

function scoreRow({ label, start, end, basis }) {
  const wantStart = label.start
  const wantEnd = label.end
  return {
    wantStart,
    wantEnd,
    startVerdict: judgeField(start, wantStart, label.alt?.start),
    endVerdict: judgeField(end, wantEnd, label.alt?.end),
    basis,
  }
}

function printMisses(name, rows, detail) {
  const bad = rows.filter((r) => !['ok'].includes(r.startVerdict) || !['ok'].includes(r.endVerdict))
  if (!bad.length) return
  console.log(`\n${name} 未命中明细（${bad.length} 条）：`)
  for (const r of bad) {
    console.log(
      `  · [${r.basis}] ${r.title.slice(0, 30)}\n      标注 start=${r.wantStart || 'null'} end=${r.wantEnd || 'null'}｜实际 start=${r.gotStart || 'null'} end=${r.gotEnd || 'null'}（${r.startVerdict}/${r.endVerdict}）${detail ? `\n      ${detail(r)}` : ''}`,
    )
  }
}

// ───────────────────────── 主流程 ─────────────────────────
if (DRY) {
  const idx = arg('case') ? Number(arg('case')) : 0
  const c = cases[idx]
  if (!c) throw new Error(`没有第 ${idx} 条标注用例`)
  console.log(buildPrompt(c))
  console.log(`\n—— 标注：start=${c.label.start} end=${c.label.end} basis=${c.label.basis}`)
  console.log(`—— 基线：${JSON.stringify(baseline(c))}`)
  process.exit(0)
}

// --probe：只发一条最小请求，确认协议/模型/密钥能用（不打印密钥）
if (arg('probe')) {
  console.log(`协议 ${PROTOCOL}｜端点 ${endpoint()}｜模型 ${MODEL || '（未设置）'}｜密钥 ${KEY ? '已设置' : '未设置'}`)
  try {
    const r = await callModel('只输出 JSON：{"ok": true, "start_basis": "none", "start_date": null}')
    console.log(r.cached?'命中缓存，未验证连通性。':'连通正常。',String(r.raw).slice(0, 200).replace(/\s+/g, ' '))
  } catch (err) {
    console.log('调用失败：', String(err.message || err).slice(0, 300))
    process.exit(1)
  }
  process.exit(0)
}

const rows = []

for (const c of cases) {
  const { item, label } = c
  const base = baseline(c)
  let out = null
  let raw = ''
  let issues = []
  let err = ''
  if (!BASELINE) {
    try {
      const r = await callModel(buildPrompt(c))
      raw = String(r.raw || '')
      out = r.parsed
      issues = validate(out, item).issues
      if (!out) issues.push(`输出不是 JSON：${raw.slice(0, 120).replace(/\s+/g, ' ')}`)
    } catch (e) {
      err = String(e.message || e)
    }
  }
  rows.push({ item, label, base, out, raw, issues, err })
}

// 基线评分（入库层）
const baseRows = rows.map(({ item, label, base }) => ({
  ...scoreRow({ label, start: base.start, end: base.end, basis: label.basis }),
  title: item.title,
  gotStart: base.start,
  gotEnd: base.end,
  src: base.src,
}))
console.log(`用例 ${rows.length} 条（标注：explicit ${rows.filter((r) => r.label.basis === 'explicit').length} / rel ${rows.filter((r) => r.label.basis === 'rel').length} / onsale ${rows.filter((r) => r.label.basis === 'onsale').length} / none ${rows.filter((r) => r.label.basis === 'none').length}）\n`)
report('基线（现有规则，入库层）', baseRows)
printMisses('基线', baseRows, (r) => `date_source=${r.src || '—'}`)

const out = {
  at: new Date().toISOString().slice(0, 19),
  cases: rows.length,
  baseline: baseRows.map((r, i) => ({
    url: rows[i].item.url,
    title: r.title,
    basis: r.basis,
    want: { start: r.wantStart, end: r.wantEnd },
    got: { start: r.gotStart, end: r.gotEnd },
    src: r.src,
    verdict: { start: r.startVerdict, end: r.endVerdict },
  })),
}

if (!BASELINE) {
  // 模型：抽取层（原样输出）
  const strictRows = rows.map(({ item, label, out, issues, err }) => {
    const m = out || {}
    const start = m.start_date || null
    const basis = m.start_basis || ''
    const r = scoreRow({ label, start, end: m.end_date || null, basis: label.basis })
    // 抽取层：onsale 用例必须 start=null 且 basis=onsale；给日期算误抽
    if (label.basis === 'onsale' && start === null && basis !== 'onsale') r.startVerdict = 'miss'
    if (label.basis === 'onsale' && start !== null) r.startVerdict = 'over'
    return {
      ...r,
      title: item.title,
      gotStart: start,
      gotEnd: m.end_date || null,
      issues,
      err,
      modelBasis: basis,
      reason: String(m.reason || '').slice(0, 160),
    }
  })
  report('模型（抽取层，原样输出）', strictRows)

  // 模型：入库层（模拟 collect.js 兜底）
  const pipeRows = rows.map(({ item, label, out, issues, err }) => {
    const m = out || {}
    let start = m.start_date || null
    if (!start && m.start_basis === 'onsale' && label.pubDate) start = label.pubDate
    return {
      ...scoreRow({ label, start, end: m.end_date || null, basis: label.basis }),
      title: item.title,
      gotStart: start,
      gotEnd: m.end_date || null,
      issues,
      err,
      modelBasis: m.start_basis || '',
      reason: String(m.reason || '').slice(0, 160),
    }
  })
  report('模型（入库层，onsale 用发文日兜底）', pipeRows)
  printMisses(
    '模型',
    pipeRows,
    (r) =>
      `${r.err ? `调用失败：${r.err}` : `basis=${r.modelBasis || '—'}${r.reason ? `｜理由：${r.reason}` : ''}${
        r.issues.length ? `｜校验：${r.issues.join('；')}` : ''
      }`}`,
  )

  const errs = rows.filter((r) => r.err)
  if (errs.length) console.log(`\n调用失败 ${errs.length} 条：${errs.slice(0, 3).map((r) => r.err).join(' | ')}`)
  const bad = rows.filter((r) => r.issues.length)
  if (bad.length) {
    console.log(`\n字段校验有问题的 ${bad.length} 条：`)
    for (const r of bad) console.log(`  · ${r.item.title.slice(0, 26)}｜${r.issues.join('；')}`)
  }

  // is_collab：与 fixtures 的 kind 比。注意有选择偏差——fixtures 是按现有规则筛出来的，
  // 这里的分数只能看「有没有误杀/漏放」，不能当泛化能力。
  const kindRows = rows.filter((r) => r.out)
  const collab = kindRows.filter((r) => r.item.kind === 'collab')
  const noise = kindRows.filter((r) => r.item.kind === 'noise')
  const fn = collab.filter((r) => r.out.is_collab === false).length // 误杀
  const fp = noise.filter((r) => r.out.is_collab === true).length // 漏放
  console.log(
    `\nis_collab（${kindRows.length} 条，有选择偏差，只看误杀/漏放）：误杀 ${fn}/${collab.length}，漏放 ${fp}/${noise.length}`,
  )

  // brand/ip：与 fixtures 的 pair 断言比（只有部分用例有）
  const withPair = rows.filter((r) => r.item.pair && r.out)
  if (withPair.length) {
    const b = withPair.filter((r) => r.base.brand === r.item.pair.brand && r.base.ip === r.item.pair.ip).length
    const m = withPair.filter((r) => (r.out.brand || '') === r.item.pair.brand && (r.out.ip || '') === r.item.pair.ip).length
    console.log(`brand/ip（有 pair 断言的 ${withPair.length} 条）：基线 ${b}/${withPair.length}，模型 ${m}/${withPair.length}`)
    for (const r of withPair.filter((x) => (x.out.brand || '') !== x.item.pair.brand || (x.out.ip || '') !== x.item.pair.ip)) {
      console.log(`  · ${r.item.title.slice(0, 24)}｜期望 ${r.item.pair.brand}|${r.item.pair.ip}｜模型 ${r.out.brand || '—'}|${r.out.ip || '—'}｜基线 ${r.base.brand || '—'}|${r.base.ip || '—'}`)
    }
  }

  out.model = {
    model: MODEL,
    protocol: PROTOCOL,
    strict: strictRows,
    pipeline: pipeRows,
    raw: rows.map((r) => ({ url: r.item.url, title: r.item.title, out: r.out, raw: r.raw.slice(0, 2000), issues: r.issues, err: r.err })),
  }
}

mkdirSync(fileURLToPath(new URL('../data/', import.meta.url)), { recursive: true })
writeFileSync(OUT, JSON.stringify(out, null, 2) + '\n', 'utf8')
console.log(`\n报告写入 ${OUT}`)
