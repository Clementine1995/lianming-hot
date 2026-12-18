// 召回率闭环 —— 把「漏采」从不可观测变成每期一个数字。
//
// 为什么需要它：coverage.json 只统计「自己抓到多少」，没有「外面有多少」。
// 所以漏采不可观测，只能等用户肉眼发现（2026-12-09 用户报「库迪×蓝精灵没有」才查出
// 一周 11 条茶咖联名漏了 7 条，含瑞幸×原神）。信源永远枚举不完，但召回率可以每周量一次。
//
// ground truth = 盘点文的「联名」小节（编辑已筛过的清单，与采集管线独立）。
// 目标库默认是本地采集输出 data/lianming.json；要看云库就 --rows=<云库导出的json>。
//
// 用法：
//   node src/recall.js                 最近 1 期 vs 本地采集输出
//   node src/recall.js --issues=3      最近 3 期
//   node src/recall.js --rows=data/cloud-rows.json
//   node src/recall.js --offline       只用 data/digest-cache/ 里已抓的期次，不打网络
//   node src/recall.js --offline --no-write --issues=3  只读复算，不覆盖报告或缓存
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseDigestIndex, parseDigestSection } from './digest.js'
import { reliablePair } from './split.js'
import { canonicalBrand, canonicalIp } from './dicts.js'

const ROOT = new URL('../', import.meta.url)
const CONFIG = JSON.parse(readFileSync(new URL('sources.json', ROOT), 'utf8'))
const digestSrc = CONFIG.sources.filter(s => s.type === 'digest')
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36'

const argv = process.argv.slice(2)
const arg = (k, d) => {
  const hit = argv.find((a) => a.startsWith(`--${k}=`))
  return hit ? hit.slice(k.length + 3) : d
}
const OFFLINE = argv.includes('--offline')
const NO_WRITE = argv.includes('--no-write')
const ISSUES = Math.max(1, parseInt(arg('issues', '1'), 10) || 1)
const ROWS_PATH = arg('rows', 'data/lianming.json')

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
// m.163.com 是移动站，桌面 UA 实测会连接超时；带重试 + 超时（与 collect.js 同口径）
async function fetchHtml(url) {
  const ua = /m\.163\.com/.test(url)
    ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'
    : UA
  let lastErr
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 20000)
      const res = await fetch(url, { headers: { 'User-Agent': ua, Accept: 'text/html' }, signal: controller.signal })
      clearTimeout(timer)
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`)
      return await res.text()
    } catch (e) {
      lastErr = e
      if (attempt < 2) await sleep(1000 * (attempt + 1))
    }
  }
  throw lastErr
}

// 归一化：去空格/标点/书名号 + 别名归一（与 collect.js 的指纹口径一致）
const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/[\s《》「」『』【】\[\]（）()·・.,，。!！?？:：;；|｜\-—~～"'’”“]/g, '')
const pairKey = (brand, ip) => [norm(canonicalBrand(brand)), norm(canonicalIp(ip))].sort().join('|')

function loadRows(p) {
  const raw = JSON.parse(readFileSync(new URL(p, ROOT), 'utf8'))
  return Array.isArray(raw) ? raw : raw.items || []
}

function hitOf(gt, rows) {
  const b = norm(canonicalBrand(gt.brand))
  const i = norm(canonicalIp(gt.ip))
  if (!b || !i || b === i) return ''
  if (gt.key && rows.some((r) => r.key === gt.key)) return 'pair'
  if (rows.some((r) => r.nt.includes(b) && r.nt.includes(i))) return 'title'
  return ''
}

// 云端旧行可能是 JSON 数组字符串或单值。本地数组按字段分别去重，不能按下标配对。
function values(raw) {
  if (!raw) return []
  if (typeof raw === 'string' && raw.trim().startsWith('[')) {
    try { raw = JSON.parse(raw) } catch { return [] }
  }
  return [raw].flat().filter(x => typeof x === 'string' && x.trim())
}

const digestName = name => digestSrc.some(s => name === s.name || name?.startsWith(s.name + '·'))
const digestUrl = url => /#d\d+$/.test(url)
function independent(row) {
  if (!digestSrc.some(s => row.sourceId === s.id) && !digestName(row.source) && !digestUrl(row.url)) return true
  // 同一活动合并时，主记录可能是盘点文。同一篇裸链接和另一篇盘点仍不算独立来源。
  const urls = values(row.also_urls)
  if (urls.length) return urls.some(u => /^https?:\/\//.test(u) && !digestUrl(u) && u !== row.url?.split('#')[0])
  return values(row.also_sources).some(s => !digestName(s))
}

const rate = (n, total) => total ? Math.round(n / total * 1000) / 1000 : null

// 按小节链接计样本，跨期同双方仍各计一次。只量双方覆盖，不证明商品与波次相同。
export function recallSummary(rows, gtItems) {
  const seen = new Set()
  const groups = new Map()
  const coveredOnlyByDigest = [], misses = []
  const all = prepareRows(rows)
  const other = all.filter((_, i) => independent(rows[i]))
  let hitAll = 0, hitWithoutDigest = 0
  for (const g of gtItems) {
    const url = g.url.replace(/#d\d+$/, '')
    if (!groups.has(url)) groups.set(url, {
      source: digestSrc.find(s => s.id === g.sourceId)?.name || g.source,
      date: g.date, docid: url.split('/').pop().replace(/\.html$/, ''), url,
      total: 0, hit: 0, miss: 0, hitWithoutDigest: 0,
    })
    if (g.pairOk === false || seen.has(g.url)) continue
    const key = pairKey(g.brand, g.ip_name)
    const [left, right] = key.split('|')
    if (!left || !right || left === right) continue
    seen.add(g.url)
    const issue = groups.get(url)
    issue.total++
    const entry = { brand: g.brand, ip: g.ip_name, title: g.title, url: g.url }
    const gt = { ...entry, key }
    if (!hitOf(gt, all)) {
      issue.miss++
      misses.push({ ...entry, issue: g.date, source: issue.source, n: Number(g.url.split('#d')[1]),
        pair: g.title, desc: (g.snippet || '').slice(0, 120), entityOk: true })
      continue
    }
    issue.hit++
    hitAll++
    if (hitOf(gt, other)) {
      issue.hitWithoutDigest++
      hitWithoutDigest++
    } else coveredOnlyByDigest.push(entry)
  }
  const groundTruth = seen.size
  const issues = [...groups.values()].map(x => ({ ...x, recallWithoutDigest: rate(x.hitWithoutDigest, x.total) }))
  return { groundTruth, hitAll, hitWithoutDigest, recallAll: rate(hitAll, groundTruth),
    recallWithoutDigest: rate(hitWithoutDigest, groundTruth), coveredOnlyByDigest, misses, issues }
}

export async function digestPage(path, url, offline, refresh = false) {
  if ((offline || !refresh) && existsSync(path)) return readFileSync(path, 'utf8')
  if (offline) return null
  const html = await fetchHtml(url)
  if (!NO_WRITE) writeFileSync(path, html, 'utf8')
  return html
}

async function main() {
  if (!digestSrc.length) {
    console.error('sources.json 里没有 digest 型信源，无法建立 ground truth')
    process.exit(1)
  }
  const cacheDir = new URL('data/digest-cache/', ROOT)
  if (!OFFLINE && !NO_WRITE) mkdirSync(cacheDir, { recursive: true })

  const rows = loadRows(ROWS_PATH)
  const samples = []

  for (const src of digestSrc) {
    // 账号页 → 期次清单（自动发现，不写死单篇 URL）
    const idxPath = new URL(`index-${src.id}.html`, cacheDir)
    const indexHtml = await digestPage(idxPath, src.url, OFFLINE, true)
    if (indexHtml === null) {
      console.error(`!! ${src.name} 账号页无离线缓存，跳过`)
      continue
    }
    const arts = parseDigestIndex(indexHtml, {
      titleRe: new RegExp(src.titlePattern || '联名|大事件'),
      limit: ISSUES,
    })
    if (!arts.length) {
      console.error(`!! ${src.name}：账号页没发现匹配期次`)
      continue
    }
    for (const art of arts) {
      const artPath = new URL(`${art.docid}.html`, cacheDir)
      const cached = existsSync(artPath)
      const html = await digestPage(artPath, art.url, OFFLINE)
      if (html === null) {
        console.error(`!! ${art.date} 无离线缓存，跳过（去掉 --offline 可抓取）`)
        continue
      }
      if (!cached) await sleep(src.delayMs || 800)
      const secs = parseDigestSection(html, { sectionRe: new RegExp(src.sectionPattern || '联名') })
      if (!secs.length) console.error(`!! ${art.date} 未解析到联名小节`)
      for (const s of secs) {
        const { brand, ip_name, ok } = reliablePair(s.pair)
        samples.push({ sourceId: src.id, date: art.date, url: `${art.url}#d${s.n}`,
          brand, ip_name, pairOk: ok, title: s.pair, snippet: s.desc })
      }
    }
  }

  const report = recallSummary(rows, samples)
  const { groundTruth: total, hitAll: hit, recallAll: recall, hitWithoutDigest, issues, misses } = report
  for (const x of issues) {
    console.log(`\n${x.source} · ${x.date}（${x.docid}）`)
    console.log(`  有效小节 ${x.total} 条，命中 ${x.hit}，排除盘点命中 ${x.hitWithoutDigest}，仅靠盘点 ${x.hit - x.hitWithoutDigest}，漏 ${x.miss}`)
  }
  console.log(total ? `\n=== 全库 ${hit}/${total}，排除盘点 ${hitWithoutDigest}/${total}，仅靠盘点 ${report.coveredOnlyByDigest.length} 条 ===` : '\n无有效盘点样本，召回率不可用')
  console.log(`目标库：${ROWS_PATH}（${rows.length} 条）`)
  if (misses.length) {
    console.log(`\n漏采 ${misses.length} 条：`)
    misses.forEach((m, i) => {
      console.log(`  ${i + 1}. ${m.pair}${m.entityOk ? '' : '  [实体拆分不可信]'}`)
      console.log(`     ${m.issue} · ${m.desc}`)
    })
  }

  if (NO_WRITE) return
  const out = {
    checkedAt: new Date().toISOString(),
    target: ROWS_PATH,
    targetCount: rows.length,
    ...report,
    total,
    hit,
    recall,
  }
  writeFileSync(new URL('data/recall.json', ROOT), JSON.stringify(out, null, 2), 'utf8')
  console.log('\n-> data/recall.json')
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => {
    console.error('召回率核验失败：', e)
    process.exit(1)
  })
}

export { pairKey, hitOf }

function prepareRows(rows) {
  return rows.map(r => ({ key: pairKey(r.brand || '', r.ip_name || r.ip || ''), nt: norm(r.title) }))
}

/**
 * 用一组 ground truth 条目量目标库的召回率。
 * rows 可以是本地采集输出，也可以是云库导出。
 * @param {Array} rows 目标库（需含 brand / ip_name|ip / title）
 * @param {Array} gtItems ground truth（需含 brand / ip_name / title / url）
 */
export function recallAgainst(rows, gtItems) {
  const prepared = prepareRows(rows)
  let hit = 0
  const misses = []
  for (const g of gtItems) {
    const gt = { brand: g.brand, ip: g.ip_name, key: pairKey(g.brand, g.ip_name) }
    if (hitOf(gt, prepared)) hit++
    else misses.push({ brand: g.brand, ip: g.ip_name, title: g.title, url: g.url, source: g.source })
  }
  return { total: gtItems.length, hit, misses }
}
