// B0 · 生成 baseline.json 与缺失证据表（只读，不写任何运行路径）。
// 固定时钟 2026-12-21，从报告 payload 复算，保存可复现输入摘要与缺件清单到
// 已忽略的 pilot/local/baseline/ 目录。不访问网络、不开原文、不读云库、不付费。
// 正式任务诊断走 pilot/baseline-diagnose.mjs（A01），实际读取批次材料，
// 不固定返回 unknown。真实历史材料缺件时才保留 unknown 结论。
// 用法：node pilot/make-baseline.mjs
import {readFileSync, existsSync, readdirSync, mkdirSync, writeFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {dirname, join} from 'node:path'
import {diagnoseFormalTask, loadBatches} from './baseline-diagnose.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')
const REPORT = join(root, 'pilot', 'reports', '2026-12-21-candidates.html')
const FIXED_DAY = '2026-12-21'
const FIXED_MS = Date.parse(FIXED_DAY + 'T00:00:00+08:00')

const html = readFileSync(REPORT, 'utf8')
const {time, description, data} = JSON.parse(html.match(/<script id="payload"[^>]*>([\s\S]*?)<\/script>/)[1])
const age = x => Math.round((FIXED_MS - Date.parse(x.date)) / 86400000)
const cnt = (key, val) => data.filter(x => x[key] === val).length
const body = data.filter(x => x.status === '完整正文')
const bins = [0, 4, 8, 15, 31, 46, 61, 91, Infinity]
const bands = bins.slice(1).map((end, i) => body.filter(x => age(x) >= bins[i] && age(x) < end).length)

const sample = (key, val) => data.find(x => x[key] === val)
function pick(x) {
  if (!x) return null
  return {i: x.i, url: x.url, title: x.title, brand: x.brand, ip: x.ip, date: x.date,
    market: x.market, origin: x.origin, status: x.status, reason: x.reason}
}
const samples = {
  gA: pick(sample('g', 'A')), gB: pick(sample('g', 'B')),
  fullBody: pick(sample('status', '完整正文')), poster: pick(sample('status', '图文公告')),
  readFail: pick(sample('status', '读取失败')),
  overrun: pick(sample('origin', '超限续读')), retry: pick(sample('origin', '失败重试')),
  reread: pick(sample('origin', '再次核读')),
}

// 正式任务诊断（A01）：实际读取 pilot/local/daily/ 下 12-21 批次材料。
const localRoot = join(root, 'pilot', 'local')
const daily = join(localRoot, 'daily')
const fsImpl = {existsSync, readdirSync, readFileSync}
const batches = loadBatches(fsImpl, daily, REPORT)
const formal = diagnoseFormalTask(batches)
// 调度文档指向另一台机器的目录，退出码/回读回执在本仓库不可得 → 列作缺件。
const missing = []
if (formal.batches.length === 0) missing.push('未找到 2026-12-21-daily* / trial* 批次目录')
for (const r of formal.batches) missing.push(...r.missing.map(m => `${r.batch}: ${m}`))
missing.push('正式任务退出码与回读回执（调度文档 WORKBUDDY-ACTIVE.md 指向 D:\\Documents\\WorkBuddy\\2026-12-01-19-39-16\\lianming-hot，与本仓库不同目录）')

const baseline = {
  schemaVersion: 1, batch: 'B0', fixedDay: FIXED_DAY, generatedAt: new Date().toISOString(),
  report: {time: time ?? null, description: description ?? null, candidates: data.length},
  summary: {
    uniqueUrls: new Set(data.map(x => x.url)).size,
    stage: {base: cnt('g', 'A'), announcement: cnt('g', 'B')},
    status: {fullBody: cnt('status', '完整正文'), poster: cnt('status', '图文公告'), readFail: cnt('status', '读取失败')},
    origin: {overrun: cnt('origin', '超限续读'), retry: cnt('origin', '失败重试'), reread: cnt('origin', '再次核读')},
    market: {unknown: cnt('market', 'unknown'), cn: cnt('market', 'cn'), overseas: cnt('market', 'overseas')},
    fullBodyAgeBands: bands,
  },
  samples,
  formalTask: {
    overall: formal.overall,
    batches: formal.batches,
    missing,
  },
}
const outDir = join(localRoot, 'baseline')
mkdirSync(outDir, {recursive: true})
writeFileSync(join(outDir, 'baseline.json'), JSON.stringify(baseline, null, 2) + '\n')
writeFileSync(join(outDir, 'missing-evidence.md'),
  '# B0 缺失证据表（12-21 正式任务）\n\n' +
  (formal.batches.length === 0
    ? '结论：**未知**（未找到任何 12-21 批次目录，缺件，无法判定当晚任务状态）。\n\n'
    : '结论：' + formal.overall + '（逐批见 baseline.json 的 formalTask.batches）。\n\n') +
  missing.map(m => '- ' + m).join('\n') + '\n')
console.log(JSON.stringify({out: outDir, candidates: data.length,
  formalOverall: formal.overall, batchCount: formal.batches.length, missingCount: missing.length}, null, 2))
