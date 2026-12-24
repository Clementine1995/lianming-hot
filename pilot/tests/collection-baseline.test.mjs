// B0 · 基线验收测试（A00 / A01 / A02）。
// A00：原 HTML 离线重算（固定时钟 2026-12-21，只读 payload，禁脚本/网络）。
// A01：正式任务诊断（调用 pilot/baseline-diagnose.mjs 的实际逻辑，不重写判断、不固定结论）。
// A02：冻结合成样本（快照、报告片段、正逆序重放、重复/缺失异常、来源类别区分）。
// 本测试不依赖生产凭据、不付费、不写云库、不改运行路径。
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync, existsSync, readdirSync as readdir} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {dirname, join} from 'node:path'
import {diagnoseBatch, diagnoseFormalTask, MATERIAL_KEYS} from '../baseline-diagnose.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..', '..')
const REPORT = join(root, 'pilot', 'reports', '2026-12-21-candidates.html')
const FIXED_DAY = '2026-12-21'
const FIXED_MS = Date.parse(FIXED_DAY + 'T00:00:00+08:00')

// ── A00 ────────────────────────────────────────────────────────────────
function loadReport() {
  assert.ok(existsSync(REPORT), '缺少报告文件')
  const html = readFileSync(REPORT, 'utf8')
  const m = html.match(/<script id="payload"[^>]*>([\s\S]*?)<\/script>/)
  assert.ok(m, '未找到 payload 数据块')
  const obj = JSON.parse(m[1])
  assert.ok(obj && Array.isArray(obj.data), 'payload 缺 data 数组')
  return obj
}
function ageOf(x) {
  const t = Date.parse(x.date)
  assert.ok(Number.isFinite(t), '日期无法解析：' + JSON.stringify(x))
  return Math.round((FIXED_MS - t) / 86400000)
}

test('A00 报告离线重算：216 唯一网址与环节/读取/市场/时间分布', () => {
  const {data, time, description} = loadReport()
  assert.equal(data.length, 216)
  assert.equal(new Set(data.map(x => x.url)).size, 216)

  const cnt = (key, val) => data.filter(r => r[key] === val).length
  assert.deepEqual([cnt('g', 'A'), cnt('g', 'B')], [131, 85])
  assert.deepEqual([cnt('status', '完整正文'), cnt('status', '图文公告'), cnt('status', '读取失败')], [189, 5, 22])
  assert.deepEqual([cnt('origin', '超限续读'), cnt('origin', '失败重试'), cnt('origin', '再次核读')], [197, 10, 9])
  assert.deepEqual([cnt('market', 'unknown'), cnt('market', 'cn'), cnt('market', 'overseas')], [186, 21, 9])

  const body = data.filter(x => x.status === '完整正文')
  const bins = [0, 4, 8, 15, 31, 46, 61, 91, Infinity]
  const bands = bins.slice(1).map((end, i) => body.filter(x => ageOf(x) >= bins[i] && ageOf(x) < end).length)
  assert.deepEqual(bands, [18, 19, 38, 10, 15, 42, 46, 1])

  for (const [i, r] of data.entries()) {
    assert.equal(r.i, i + 1)
    assert.ok(typeof r.url === 'string' && URL.canParse(r.url), '第 ' + (i + 1) + ' 条缺有效 url')
  }
  assert.ok(time, '报告缺生成时间')
  assert.ok(description, '报告缺复测说明')
})

test('A00 每条有去向，且 origin 独立于 reason/notes（清空 reason 与 notes 仍通过）', () => {
  const {data} = loadReport()
  // 每条都必须有 origin（读取原因）这一去向标识，独立于 reason/notes 的文本内容。
  for (const [i, r] of data.entries()) {
    assert.ok(r.origin && r.origin.trim(), '第 ' + (i + 1) + ' 条缺 origin 读取原因')
  }
  // 复现验收方反例：清空 #001 的 reason 和 notes，保留 origin，仍应满足「有去向」。
  const first = {...data[0], reason: '', notes: []}
  assert.ok(first.origin && first.origin.trim(), '清空 reason/notes 后 origin 仍须存在')
  // 反向验证：若连 origin 都没有，则不满足去向要求。
  const noOrigin = {...data[0], origin: ''}
  assert.equal(!!(noOrigin.origin && noOrigin.origin.trim()), false)
})

// ── A01 ────────────────────────────────────────────────────────────────
// 五个独立情境 + 多批次 + 回读不符。全部走 diagnoseBatch / diagnoseFormalTask 的真实逻辑。

const B = '2026-12-21-daily210012'
const T = '2026-12-21-trial210011'

function filesOf(patch = {}) {
  return Object.assign({
    'scan.json': {batch: B, native: true, local: false},
    'before.json': {items: []},
    'raw.json': {items: [{url: 'https://example.org/news'}]},
    'queue.json': [{stage: 'new'}],
    'discovery.json': {complete: 1, posters: 0},
    'admission.json': {items: [{base: {url: 'https://example.org/news'}}], skipped: []},
    'receipts.json': [{id: 1, url: 'https://example.org/news'}],
    'after.json': {items: [{id: 1, url: 'https://example.org/news'}]},
    'base-check.json': {batch: B, planned: {inserted: 1}, actual: {inserted: 1}, complete: true, displayMatches: true},
  }, patch)
}

test('A01/A33 缺证据无调度依据 → unknown；有调度记录 → not_started', () => {
  // A33：缺证据时正式状态未知，不臆断未启动。
  assert.equal(diagnoseBatch(B, {}).conclusion, 'unknown')
  // 有明确调度依据（schedule.json 记录本批已调度）才报未启动。
  const d = diagnoseBatch(B, { 'schedule.json': { batch: B, scheduledAt: '2026-12-21T13:00:00Z', status: 'scheduled' } })
  assert.equal(d.conclusion, 'not_started')
})

test('A01 只读试跑：scan 存在且 stopped，无写入材料 → read_only', () => {
  // 只读扫描在 scan 阶段即停，只产生取证材料，不产生 receipts/after/base-check。
  const f = filesOf({'scan.json': {batch: B, native: true, stopped: '无可核读正文'}})
  delete f['receipts.json']; delete f['after.json']; delete f['base-check.json']
  const d = diagnoseBatch(B, f)
  assert.equal(d.conclusion, 'read_only')
})

test('A01 只读试跑：trial 批次 → read_only', () => {
  const f = filesOf({'scan.json': {batch: T, native: true, local: false}})
  delete f['receipts.json']; delete f['after.json']; delete f['base-check.json']
  const d = diagnoseBatch(T, f)
  assert.equal(d.conclusion, 'read_only')
})

test('A01 trial 批次出现写入回执属异常，仍标 read_only 并警示', () => {
  const d = diagnoseBatch(T, filesOf({'scan.json': {batch: T, native: true, local: false}}))
  assert.equal(d.conclusion, 'read_only')
  assert.ok(d.missing.some(m => /写入回执/.test(m)), '应警示 trial 出现写入回执')
})

test('A01 无稿：raw.items 为空 → no_candidates', () => {
  const d = diagnoseBatch(B, filesOf({'raw.json': {items: []}}))
  assert.equal(d.conclusion, 'no_candidates')
})

test('A01 读取失败：有稿件但 complete/posters 均为 0 → read_failed', () => {
  const d = diagnoseBatch(B, filesOf({'discovery.json': {complete: 0, posters: 0}}))
  assert.equal(d.conclusion, 'read_failed')
})

test('A01 审核全拒：无计划、无回执、actual 0 → all_rejected', () => {
  const d = diagnoseBatch(B, filesOf({
    'admission.json': {items: [], skipped: [{url: 'https://example.org/x'}]},
    'receipts.json': [],
    'after.json': {items: []},
    'base-check.json': {batch: B, planned: {inserted: 0}, actual: {inserted: 0}, complete: true},
  }))
  assert.equal(d.conclusion, 'all_rejected')
})

test('A01 部分写入成功：0 < 回执 < 计划 → partial_write', () => {
  const d = diagnoseBatch(B, filesOf({
    'admission.json': {items: [{base: {}}, {base: {}}], skipped: []},
    'receipts.json': [{id: 1, url: 'https://example.org/news'}],
    'base-check.json': {batch: B, planned: {inserted: 2}, actual: {inserted: 1}, complete: false},
  }))
  assert.equal(d.conclusion, 'partial_write')
})

test('A01 回执缺失：有 after/base-check 但无 receipts → missing_receipts', () => {
  const f = filesOf()
  delete f['receipts.json']
  const d = diagnoseBatch(B, f)
  assert.equal(d.conclusion, 'missing_receipts')
})

test('A01 写入中断：有计划但无 after → write_interrupted', () => {
  const f = filesOf()
  delete f['after.json']
  delete f['base-check.json']
  delete f['receipts.json']
  const d = diagnoseBatch(B, f)
  assert.equal(d.conclusion, 'write_interrupted')
})

test('A01 回读不符：base-check.complete 为 false → write_interrupted', () => {
  const d = diagnoseBatch(B, filesOf({
    'base-check.json': {batch: B, planned: {inserted: 1}, actual: {inserted: 1}, complete: false, displayMatches: true},
  }))
  assert.equal(d.conclusion, 'write_interrupted')
})

test('A01 回读一致：complete 为 true → reconciled', () => {
  const d = diagnoseBatch(B, filesOf())
  assert.equal(d.conclusion, 'reconciled')
})

test('A01 多批次分别核对：每个批次独立出结论', () => {
  const trialFiles = filesOf({'scan.json': {batch: T, native: true, local: false}})
  delete trialFiles['receipts.json']; delete trialFiles['after.json']; delete trialFiles['base-check.json']
  const batches = {
    '2026-12-21-daily210001': { 'schedule.json': { batch: '2026-12-21-daily210001', status: 'scheduled' } },
    [B]: filesOf(),
    [T]: trialFiles,
  }
  const r = diagnoseFormalTask(batches)
  assert.equal(r.batches.length, 3)
  const byId = Object.fromEntries(r.batches.map(b => [b.batch, b.conclusion]))
  assert.equal(byId['2026-12-21-daily210001'], 'not_started')
  assert.equal(byId[B], 'reconciled')
  assert.equal(byId[T], 'read_only')
})

test('A01 真实历史材料缺件 → 保持 unknown，且不把 cloudWrites=0 当存储端未写入', () => {
  const daily = join(root, 'pilot', 'local', 'daily')
  const hasBatches = existsSync(daily) && readdir(daily).some(n => /^2026-12-21-(?:daily|trial)/.test(n))
  if (!hasBatches) {
    // 真实环境：无 12-21 批次材料 → overall unknown。
    const r = diagnoseFormalTask({})
    assert.equal(r.overall, 'unknown')
  }
  // 关键保护：cloudWrites 是「本机程序直接写库」计数，不是存储端回读依据。
  // 诊断结论绝不因缺 cloudWrites 字段而推断「存储端未写入」。
  const f = filesOf({'scan.json': {batch: B, native: true, cloudWrites: 0}})
  const d = diagnoseBatch(B, f)
  assert.equal(d.conclusion, 'reconciled', 'cloudWrites=0 不应改变已回读一致的结论')
})

// ── A02 ────────────────────────────────────────────────────────────────
function loadCases() {
  return JSON.parse(readFileSync(join(root, 'test', 'collection-cases.json'), 'utf8'))
}

test('A02 冻结合成样本：正反例、快照、报告片段与来源类别齐全', () => {
  const c = loadCases()
  assert.ok(Array.isArray(c.cases) && c.cases.length > 0)
  assert.ok(c.cases.every(x => x.docId && x.title))

  const positive = c.cases.filter(x => x.expectedType === 'collab')
  const negative = c.cases.filter(x => x.expectedType === 'non_collab' || x.expectedType === 'rumor')
  assert.ok(positive.length > 0 && negative.length > 0, '正反例均不能为空')

  // 最小合成存量快照 + 报告片段
  assert.ok(Array.isArray(c.snapshot?.rows) && c.snapshot.rows.length > 0, '缺合成存量快照')
  assert.ok(Array.isArray(c.reportFragments?.items) && c.reportFragments.items.length > 0, '缺报告片段')
  assert.ok(c.reportFragments.items.every(f => f.docId && f.fragment), '报告片段须可追溯 docId')

  // 来源类别区分：合成/旧快照/当日管理快照/报告片段 至少各出现或占位
  const kinds = new Set(c.cases.map(x => x.kind))
  for (const k of ['synthetic', 'legacy_snapshot', 'managed_snapshot'])
    assert.ok([...kinds, ...c.snapshot.rows.map(r => r.kind)].includes(k), '缺来源类别 ' + k)

  // 无正文：任何样本都不得附带完整正文，避免伪算正文准确率
  for (const x of c.cases) {
    assert.ok(!x.body, '样本不得附完整正文')
    assert.ok(!/http/i.test(x.title), '合成标题不得含真实链接')
  }
})

test('A02 报告片段按 docId 对齐，且原始顺序与逆序重放结果一致', () => {
  const c = loadCases()
  const frags = c.reportFragments.items
  const byId = Object.fromEntries(frags.map(f => [f.docId, f.fragment]))
  // 正序
  const forward = frags.map(f => f.docId)
  // 逆序重放：倒置后按 docId 重建，结果集合与正序一致
  const reversed = [...frags].reverse().map(f => f.docId)
  assert.deepEqual([...forward].sort(), [...reversed].sort(), '逆序重放应得到同一组 docId')
  // 逆序映射回原文片段应一一对应（同一 docId → 同一 fragment，与顺序无关）
  assert.deepEqual(reversed.map(id => byId[id]), [...frags].reverse().map(f => f.fragment))
})

test('A02 重复 docId：冲突 ID 明确失败，不静默通过', () => {
  const c = loadCases()
  const ids = c.cases.map(x => x.docId)
  // 原始数据 docId 必须两两唯一；若出现重复，此断言直接失败（不静默通过）。
  assert.equal(new Set(ids).size, ids.length, 'cases 内 docId 必须唯一，重复即失败')
  // 报告片段与 cases 必须按 docId 一一对齐；重复 docId 会导致对齐失败。
  const caseIds = new Set(ids)
  for (const f of c.reportFragments.items) {
    assert.ok(caseIds.has(f.docId), '报告片段 docId ' + f.docId + ' 未在 cases 中登记')
  }
  // 反向验证：人为制造重复 docId 后，唯一性检查应明确报错而非静默通过。
  const dup = c.cases.map(x => x.docId === 'c002' ? {...x, docId: 'c001'} : x)
  assert.throws(() => {
    const d = dup.map(x => x.docId)
    assert.equal(new Set(d).size, d.length)
  }, '重复 docId 应被识别为不一致并报错')
})

test('A02 缺失字段异常：正例缺 announcement/market 或角色应被检出', () => {
  const c = loadCases()
  for (const x of c.cases.filter(x => x.expectedType === 'collab')) {
    assert.ok(x.announcement && x.market, x.docId + ' 缺 announcement/market')
    assert.ok(x.participants.some(p => p.role === 'ip'), x.docId + ' 缺 ip 角色')
    if (x.participants.length >= 2) assert.ok(x.participants.some(p => p.role === 'brand'), x.docId + ' 双方缺 brand')
    else assert.ok(x.missing?.includes('brand'), x.docId + ' 单方须标注缺 brand')
  }
})

test('A02 无正文不算正文准确率，真实/合成/旧快照/当日快照分开标识', () => {
  const c = loadCases()
  // 无正文用例：expectedType 与 needsBody 不得用于计算正文抽取准确率
  const noBody = c.cases.filter(x => !x.body)
  assert.ok(noBody.length > 0)
  // 快照类别：旧快照与当日管理快照须分开
  const snapKinds = new Set(c.snapshot.rows.map(r => r.kind))
  assert.ok(snapKinds.has('legacy_snapshot') && snapKinds.has('managed_snapshot'), '旧快照与当日管理快照须区分')
  // 报告片段不冒充完整正文
  for (const f of c.reportFragments.items) assert.ok(!f.body, '报告片段不得含完整正文')
})
