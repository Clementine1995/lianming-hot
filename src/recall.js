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
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseDigestIndex, parseDigestSection } from './digest.js'
import { reliablePair, splitBrandIp } from './split.js'
import { canonicalBrand, canonicalIp } from './dicts.js'

const ROOT = new URL('../', import.meta.url)
const CONFIG = JSON.parse(readFileSync(new URL('sources.json', ROOT), 'utf8'))
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36'

const argv = process.argv.slice(2)
const arg = (k, d) => {
  const hit = argv.find((a) => a.startsWith(`--${k}=`))
  return hit ? hit.slice(k.length + 3) : d
}
const OFFLINE = argv.includes('--offline')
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
  const arr = Array.isArray(raw) ? raw : raw.items || []
  return arr.map((r) => ({
    brand: r.brand || '',
    ip: r.ip_name || r.ip || '',
    title: r.title || '',
    url: r.url || '',
    key: pairKey(r.brand || '', r.ip_name || r.ip || ''),
    // 标题兜底匹配：云库里的标题常是完整新闻标题，pair 字段可能为空或写法不同
    nt: norm(r.title || ''),
  }))
}

function hitOf(gt, rows) {
  if (gt.key && rows.some((r) => r.key === gt.key)) return 'pair'
  const b = norm(canonicalBrand(gt.brand))
  const i = norm(canonicalIp(gt.ip))
  if (b && i && rows.some((r) => r.nt.includes(b) && r.nt.includes(i))) return 'title'
  return ''
}

async function main() {
  const digestSrc = CONFIG.sources.filter((s) => s.type === 'digest')
  if (!digestSrc.length) {
    console.error('sources.json 里没有 digest 型信源，无法建立 ground truth')
    process.exit(1)
  }
  const cacheDir = new URL('data/digest-cache/', ROOT)
  mkdirSync(cacheDir, { recursive: true })

  const rows = loadRows(ROWS_PATH)
  const issues = []
  const misses = []

  for (const src of digestSrc) {
    // 账号页 → 期次清单（自动发现，不写死单篇 URL）
    const idxPath = new URL(`index-${src.id}.html`, cacheDir)
    let indexHtml
    if (OFFLINE && existsSync(idxPath)) indexHtml = readFileSync(idxPath, 'utf8')
    else {
      indexHtml = await fetchHtml(src.url)
      writeFileSync(idxPath, indexHtml, 'utf8')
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
      let html
      if (existsSync(artPath)) html = readFileSync(artPath, 'utf8')
      else if (OFFLINE) {
        console.error(`!! ${art.date} 无离线缓存，跳过（去掉 --offline 可抓取）`)
        continue
      } else {
        html = await fetchHtml(art.url)
        writeFileSync(artPath, html, 'utf8')
        await sleep(src.delayMs || 800)
      }
      const secs = parseDigestSection(html, { sectionRe: new RegExp(src.sectionPattern || '联名') })
      let hit = 0
      for (const s of secs) {
        const rp = reliablePair(s.pair)
        const sp = rp.ok ? rp : { ...splitBrandIp(s.pair), ok: false }
        const gt = { brand: sp.brand, ip: sp.ip_name, key: pairKey(sp.brand, sp.ip_name), pair: s.pair, desc: s.desc }
        const how = hitOf(gt, rows)
        if (how) hit++
        else
          misses.push({
            issue: art.date,
            source: src.name,
            n: s.n,
            brand: gt.brand,
            ip: gt.ip,
            pair: s.pair,
            desc: s.desc.slice(0, 120),
            url: `${art.url}#d${s.n}`,
            entityOk: sp.ok,
          })
      }
      issues.push({ source: src.name, date: art.date, docid: art.docid, url: art.url, total: secs.length, hit, miss: secs.length - hit })
      console.log(`\n${src.name} · ${art.date}（${art.docid}）`)
      console.log(`  联名小节 ${secs.length} 条，命中 ${hit}，漏 ${secs.length - hit}`)
    }
  }

  const total = issues.reduce((a, b) => a + b.total, 0)
  const hit = issues.reduce((a, b) => a + b.hit, 0)
  const recall = total ? hit / total : 0
  console.log(`\n=== 召回率 ${hit}/${total} = ${(recall * 100).toFixed(0)}% ===`)
  console.log(`目标库：${ROWS_PATH}（${rows.length} 条）`)
  if (misses.length) {
    console.log(`\n漏采 ${misses.length} 条：`)
    misses.forEach((m, i) => {
      console.log(`  ${i + 1}. ${m.pair}${m.entityOk ? '' : '  [实体拆分不可信]'}`)
      console.log(`     ${m.issue} · ${m.desc}`)
    })
  }

  const out = {
    checkedAt: new Date().toISOString(),
    target: ROWS_PATH,
    targetCount: rows.length,
    issues,
    total,
    hit,
    recall: Math.round(recall * 1000) / 1000,
    misses,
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

/**
 * 用一组 ground truth 条目量目标库的召回率。
 * collect.js 每轮也调它（ground truth = 本轮盘点文联名清单），这样召回率是采集自带指标，
 * 不用等单独跑脚本。rows 可以是本地采集输出，也可以是云库导出。
 * @param {Array} rows 目标库（需含 brand / ip_name|ip / title）
 * @param {Array} gtItems ground truth（需含 brand / ip_name / title / url）
 */
export function recallAgainst(rows, gtItems) {
  const prepared = rows.map((r) => ({
    key: pairKey(r.brand || '', r.ip_name || r.ip || ''),
    nt: norm(r.title || ''),
  }))
  let hit = 0
  const misses = []
  for (const g of gtItems) {
    const gt = { brand: g.brand, ip: g.ip_name, key: pairKey(g.brand, g.ip_name) }
    if (hitOf(gt, prepared)) hit++
    else misses.push({ brand: g.brand, ip: g.ip_name, title: g.title, url: g.url, source: g.source })
  }
  return { total: gtItems.length, hit, misses }
}