import { isDeepStrictEqual } from 'node:util'
import { recognitionUsage, yuan, totals } from './ledger.mjs'
import { seal } from './activity-plan.mjs'
import { validateResult } from './collection-schema.mjs'
import { markets, marketOrder } from './market.mjs'
import { diagnoseBatch } from './baseline-diagnose.mjs'
import { reconcileEvidence, reconcileRun } from './reconcile.mjs'

// B8 整改 · 分层采集日报。输入是「文件名 → 已解析对象」的批次材料映射。
// 纯函数：不读磁盘、不访问网络。存储层一律用真实批次材料独立复核（reconcileEvidence/reconcileRun），
// 绝不直接信任 change-check/base-check 的汇总数字；缺件、矛盾或异批时实际数标未知。
const n = x => Number.isFinite(x) ? x : null
const countBy = (list, key) => (list ?? []).reduce((m, x) => { const k = x?.[key] ?? '未知'; m[k] = (m[k] ?? 0) + 1; return m }, {})

// 云端回执只能确认本批已独立复算的结果。回执内自报的两个相等数字不能代替写后快照。
function cloudProblem(f, r, now) {
  const cloud = f('cloud-receipts.json'), check = f('change-check.json')
  if (['scan.json', 'raw.json', 'recognition.json'].some(name => f(name) && f(name).batch !== r.batch))
    return '采集或识别材料异批'
  if (!r.complete || !['complete', 'zero'].includes(r.status) || r.actual !== r.confirmed ||
      r.planned !== r.actual || !isDeepStrictEqual(r.countPlan, r.countActual))
    return '写后独立回读未完整通过'
  if (!cloud || cloud.batch !== r.batch || cloud.status !== 'success')
    return '缺同批成功云回执'
  if (cloud.planDigest !== r.planDigest || cloud.receiptDigest !== r.receiptDigest)
    return '云回执与计划或写入回执摘要不符'
  if (cloud.confirmed !== r.actual || cloud.readback?.confirmed !== r.actual)
    return '云回执与独立回读数量不符'
  // checkedAt 随重算时刻变化，比较时还原已保存的核对时间，连同逐项结果及封签一起校验。
  const checkedAt = Date.parse(check?.checkedAt)
  const { digest, ...result } = r
  if (!(checkedAt >= Date.parse(f('change-after.json').readAt) && checkedAt <= now) ||
      !isDeepStrictEqual(check, seal({ ...result, checkedAt: check.checkedAt })))
    return '缺同批完整对账，或与独立重算不符'
  return null
}

// 存储层独立复核：v2 用 reconcileEvidence（重算计划/回执/写后），v1 用 reconcileRun。
function independentStorage(f, batchId, now, cloud) {
  const before = f('before.json'), plan = f('change-plan.json')
  const admission = f('admission.json')
  if (plan && (plan.schemaVersion === 2 || Array.isArray(plan.operations))) {
    const r = reconcileEvidence({ before, plan, receipts: f('change-receipts.json'), after: f('change-after.json'), now })
    // 异批防护：材料内部自洽但批次与日报批次不符时，实际数仍标未知，不把他批完整材料当本批完成。
    if (r.batch !== batchId)
      return { 口径: 'v2', independent: true, complete: null, status: 'unknown', countPlan: null, countActual: null,
        confirmed: null, planned: n(r.planned), actual: null,
        reasons: ['异批材料：计划批次 ' + r.batch + ' 与日报批次 ' + batchId + ' 不符，实际数未知'] }
    const problem = cloud && cloudProblem(f, r, now)
    if (problem) return { 口径: 'v2', independent: true, complete: false, status: 'unknown',
      countPlan: r.countPlan, countActual: null, planned: n(r.planned), actual: null, confirmed: null,
      reasons: [...r.reasons, problem + '，云写入数未知'] }
    return { 口径: 'v2', independent: true, complete: r.complete, status: r.status,
      countPlan: r.countPlan, countActual: r.countActual, confirmed: n(r.confirmed),
      planned: n(r.planned), actual: n(r.actual), reasons: r.reasons ?? [] }
  }
  if (admission && before) {
    try {
      const r = reconcileRun({ before, admission, receipts: f('receipts.json') ?? [], after: f('after.json'),
        delivery: f('delivery.json') ?? null, now })
      return { 口径: 'v1', independent: true, complete: r.complete, displayMatches: r.displayMatches,
        status: r.complete ? 'complete' : 'partial', planned: r.planned, actual: r.actual, reasons: [] }
    } catch (e) {
      return { 口径: 'v1', independent: true, complete: null, status: 'unknown', planned: null, actual: null,
        reasons: ['独立复核异常：' + (e.message ?? e)] }
    }
  }
  return { 口径: plan ? 'v2' : 'v1', independent: false, complete: null, status: 'unknown',
    countPlan: null, countActual: null, reasons: ['缺计划或回读材料，实际值未知'] }
}

// 执行层结论：区分未启动/未知/全源失败/正常无稿/全拒/只有更新/部分/完整/展示不符/试跑/异常。
function classifyExecution(batchId, f, storage, diag, trial, modelOn, error) {
  const scan = f('scan.json'), raw = f('raw.json'), plan = f('change-plan.json'), admission = f('admission.json')
  const stages = ['scan.json', 'recognition.json', 'admission.json', 'change-plan.json', 'change-receipts.json',
    'change-after.json', 'change-check.json', 'receipts.json', 'after.json', 'base-check.json']
  const lastStage = stages.filter(k => f(k)).at(-1)?.replace('.json', '') ?? null
  let conclusion, reason
  if (error) { conclusion = 'error'; reason = String(error?.message ?? error) }
  else if (!raw && !scan) {
    // A33：缺证据时正式状态未知；仅有明确调度依据（schedule.json 记录本批已调度）才报未启动。
    const schedule = f('schedule.json')
    if (schedule && schedule.batch === batchId) { conclusion = 'not_started'; reason = '有调度记录但无取证材料，任务未启动' }
    else { conclusion = 'unknown'; reason = '缺运行材料且无调度依据，无法判定是否启动（不臆断未启动）' }
  }
  else if (trial) { conclusion = 'read_only'; reason = '试跑批次，只读不写' }
  else if (diag.conclusion === 'read_failed') { conclusion = 'read_failed'; reason = diag.reason }
  else if (diag.conclusion === 'no_candidates') { conclusion = 'no_candidates'; reason = diag.reason }
  else if (diag.conclusion === 'all_rejected') { conclusion = 'all_rejected'; reason = diag.reason }
  else if ((plan || admission) && storage.status === 'unknown') { conclusion = 'unknown'; reason = (storage.reasons ?? []).join('；') || '材料不足、矛盾或异批，实际数未知' }
  else if (storage.status === 'zero') { conclusion = 'zero_write'; reason = '已核实零写入（计划与回读均为 0）' }
  else if (storage.status === 'complete' || storage.complete === true) {
    const cp = storage.countPlan
    if (cp && cp.inserted === 0 && cp.filled > 0) { conclusion = 'only_update'; reason = '仅补充已有活动，无新建' }
    else if (storage.displayMatches === false) { conclusion = 'display_mismatch'; reason = '写入回读一致但页面展示不符，单列展示问题' }
    else { conclusion = 'complete'; reason = '独立回读一致，写入成功' }
  }
  else if (storage.status === 'partial') { conclusion = 'partial'; reason = (storage.reasons ?? []).join('；') || '部分写入成功' }
  else { conclusion = diag.conclusion ?? 'unknown'; reason = diag.reason ?? '状态未知' }
  return { batch: batchId, kind: trial ? 'trial' : 'formal', mode: modelOn ? 'model' : 'free',
    date: batchId.slice(0, 10), lastStage, conclusion, reason,
    missing: diag.missing ?? [], stopped: scan?.stopped ?? null, error: error ? String(error?.message ?? error) : null }
}

// 识别意外中断时只有逐笔账本。仅恢复本批用量统计，不据此补造识别结果、队列或封签。
function unfinishedRecognition(batch, scan, mode, ledger, progress) {
  const production = /^\d{4}-\d\d-\d\d-daily\d{6}$/.test(batch) &&
    scan?.batch === batch && scan.native === true && scan.local === false
  if (mode !== 'model' && mode !== 'mock' && !(mode == null && production)) return null
  const {calls, title, body, recheck, pending} = recognitionUsage(ledger ?? {}, batch)
  if (!calls && !pending && mode == null) return null
  const count = value => calls ? value : null
  const last = progress?.batch === batch && Array.isArray(progress.rounds) && progress.rounds.at(-1)
  return {
    applicable: true, frozen: false, reason: '识别结果未冻结，无法据此规划入库',
    mode: mode === 'mock' ? 'mock' : 'deepseek',
    calls: count(calls), pending: ledger ? pending : null,
    title: { calls: count(title) }, body: { calls: count(body), firstCalls: count(body - recheck) },
    recheck: { calls: count(recheck) },
    ...(last ? { lastRound: { number: progress.rounds.length, completedAt: progress.completedAt,
      archived: progress.archived, waiting: last.waiting, waitingUrls: last.waitingUrls, waitingByStage: last.waitingByStage,
      modelDeferred: last.modelDeferred } } : {}),
  }
}

// 成本层：真实发送/模拟调用/估算/预留/实扣分列；无账本依据标未知，不硬编码零冒充已核实。
function computeCost(recognition, modelOn, storage, daily, cloud, unfinished) {
  const simulated = (recognition ?? unfinished)?.mode === 'mock'
  // 预留落盘在发送之前。有未结算请求时，只有用量已核实的下界，不能断言总发送次数。
  const calls = unfinished ? (unfinished.pending === 0 ? unfinished.calls : null) : (n(recognition?.summary?.calls) ?? 0)
  const realCloudWrites = !cloud ? 0 : storage.口径 === 'v2' && storage.complete ? storage.actual : null
  const cloudWriteBasis = !cloud ? '离线或只读流程，无真实云写入'
    : realCloudWrites == null ? '缺有效云回执或完整独立回读，未知' : '同批云回执与独立回读一致'
  return {
    basis: modelOn ? (simulated ? 'simulated-model' : 'real-model') : 'free',
    simulatedCalls: modelOn && simulated ? calls : 0,
    realSendCalls: modelOn && !simulated ? calls : 0,
    estimateYuan: daily ? yuan(daily.estimate) : null,
    reservedYuan: daily ? yuan(daily.reserved) : null,
    remainingYuan: daily ? yuan(daily.remaining) : null,
    // totals().daily.paid 是已结算请求数，不是金额。没有官方账单时不能把请求数伪装成已付金额。
    paidYuan: simulated ? 0 : null,
    actualYuan: simulated ? null : (daily && daily.actual != null ? yuan(daily.actual) : null),
    memoryWrites: cloud ? 0 : n(storage?.actual),
    realCloudWrites, cloudWriteBasis,
    stopReason: recognition?.summary?.stopped || null,
    note: modelOn && simulated ? '模拟模型，无真实付费；实扣以账本结算为准'
      : (daily ? '费用按账本统计，实扣以官方账单为准' : '无账本费用依据，实际费用未知'),
  }
}

export function collectionSummary(batchId, files, { mode, now = Date.now(), error = null } = {}) {
  const f = k => Object.hasOwn(files, k) ? files[k] : null
  const raw = f('raw.json'), discovery = f('discovery.json'), queue = f('queue.json')
  const admission = f('admission.json'), recognition = f('recognition.json')
  const matches = f('matches.json'), changes = f('changes.json')
  const trial = /-trial/i.test(batchId)
  const scan = f('scan.json'), ledger = f('ledger.json')
  let daily = null
  if (ledger) {
    try { daily = totals(ledger, now, f('deepseek.json') ?? {}).daily } catch { /* 账本异常，费用未知 */ }
  }
  const rs = recognition?.summary
  const unfinished = recognition ? null : unfinishedRecognition(batchId, scan, mode, daily && ledger, f('recognition-progress.json'))
  const modelOn = !!unfinished || mode === 'model' || mode === 'mock' || (mode == null && !!recognition)
  const items = raw?.items ?? []
  const urls = [...new Set(items.map(x => x.url))]

  const cloud = !trial && scan?.local !== true && (recognition ?? unfinished)?.mode !== 'mock' &&
    (modelOn || !!f('cloud-receipts.json') || (scan?.local === false && /^\d{4}-\d\d-\d\d-daily/.test(batchId)))
  const storage = independentStorage(f, batchId, now, cloud)
  const diag = diagnoseBatch(batchId, files)
  const execution = classifyExecution(batchId, f, storage, diag, trial, modelOn, error)
  if (unfinished) execution.missing.push(unfinished.reason)

  const urlLayer = {
    raw: items.length, unique: urls.length, bySource: countBy(items, 'sourceId'),
    queueStages: countBy(queue, 'stage'),
    deferred: n(discovery?.deferred) ?? (queue ?? []).filter(x => x.stage === 'deferred').length,
  }
  // 生产图文公告在 discover 中以 notice 保存。imageOnly 仅是旧回归夹具字段，
  // 两种字段统一计入，且不把读取失败的公告重复算入待补图。
  const noticeOnly = items.filter(x => x?.notice && !x?.unavailable && !x?.readError).length
  const imageOnly = items.filter(x => (x?.imageOnly || x?.notice) && !x?.unavailable && !x?.readError).length
  const readLayer = {
    complete: n(discovery?.complete), posters: Math.max(n(discovery?.posters) ?? 0, noticeOnly),
    withBody: items.filter(x => x.body && !x.unavailable).length,
    failed: n(discovery?.failed) ?? items.filter(x => x.unavailable || x.readError).length,
    truncated: items.filter(x => x.truncated).length, conflict: items.filter(x => x.conflict).length,
    imageOnly,
  }
  const recognitionLayer = modelOn && recognition ? {
    applicable: true, calls: n(rs?.calls), mode: recognition.mode ?? null,
    ...(rs?.cacheOnly ? { cacheOnly: true } : {}),
    archived: rs?.archived, waitingByStage: rs?.waitingByStage, waitingUrls: rs?.waitingUrls, modelDeferred: rs?.modelDeferred,
    title: rs?.title ?? null, body: rs?.body ?? null, recheck: rs?.recheck ?? null, waiting: rs?.waiting ?? null,
    bySource: rs?.bySource ?? [], items: (recognition.items ?? []).length,
    unwired: rs?.unwired ?? [],
  } : unfinished ?? { applicable: false, reason: '模型关闭，免费路径' }
  const cost = computeCost(recognition, modelOn, storage, daily, cloud, unfinished)
  const validStageResults = stage => {
    if (!stage || !['recognized', 'cached'].includes(stage.status) || !Array.isArray(stage.results)) return []
    return stage.results
  }
  // 只有协议校验通过的结果才计非合作。正文结果优先于标题结果，避免正文失败或补读结果
  // 把同一网址重复计入，也避免把失败误报为 non_collab。
  const nonCollab = new Set()
  for (const item of recognition?.items ?? []) {
    // 仅明确无需读正文时才用标题判定。正文失败、延期、拒发均不得回退到标题。
    const titleOnly = item.body?.status === 'skipped'
    const results = validStageResults(titleOnly ? item.title : item.body)
    if (results.length && results.every(r => r?.type === 'non_collab' && (!titleOnly || r.needsBody === false) &&
        r.docId === item.docId && validateResult(r, { stage: titleOnly ? 'title' : 'body' }).ok))
      nonCollab.add(item.url || item.docId)
  }
  const skipped = admission?.skipped ?? []
  const reviewKeys = new Set()
  skipped.forEach((x, i) => {
    if (!nonCollab.has(x?.url)) reviewKeys.add(x?.url || x?.operation_id || `skip:${i}`)
  })
  for (const [i, x] of (changes ?? []).entries()) {
    if (!['hold', 'review_change'].includes(x?.kind)) continue
    const keys = (x.basis ?? []).map(b => b.url).filter(Boolean)
    if (!keys.length) keys.push(x.url || x.operation_id || x.id || x.key || `hold:${i}`)
    for (const key of keys) {
      // 已有活动的更正和撤回仍须复核，未关联旧活动的普通非合作只做分类。
      if (x.kind === 'review_change' || !nonCollab.has(key)) reviewKeys.add(key)
    }
  }
  const covers = f('covers.json') ?? []
  const ops = f('change-plan.json')?.operations ?? []
  const photos = {
    targets: covers.length, verified: covers.filter(x=>x.cover?.sameEvent && !x.offline && !x.cover.offline).length,
    candidates: covers.reduce((n,x)=>n+(x.candidates?.length??0),0),
    withCandidates: covers.filter(x=>x.candidates?.length).length,
    selected: countBy(covers.filter(x=>x.selection && x.cover).map(x=>x.cover),'basis'),
    rechecked: covers.reduce((n,x)=>n+(x.selection?.tested??0),0),
    readable: covers.reduce((n,x)=>n+(x.selection?.readable??0),0),
    pending: countBy(covers.filter(x=>!x.cover),'reason'),
    added: storage.complete===true && storage.口径==='v2' ? ops.filter(o=>o.kind!=='append' && o.after.main.image_url).length : null,
    filled: storage.complete===true && storage.口径==='v2' ? ops.filter(o=>o.kind==='append' && o.after.main.image_url).length : null,
  }
  const experience = {
    photos,
    pageVerified: false, note: '页面展示需独立实测，未测标未验',
    pendingReview: reviewKeys.size,
    noticeOnly,
  }
  const decisions = {
    matches: countBy(matches, 'decision'), changes: countBy(changes, 'kind'),
    skipped: countBy(skipped, 'reason'), nonCollab: nonCollab.size,
  }
  // 微博指定账号层（P0）：列表读取成功不等于收录成功。核读与新浪补充分别统计，
  // 漏采能定位到具体入口；逐账号保留窗口内列表行数与最早可见日期（首屏≠覆盖完整 7 天）。
  const brandStat = discovery?.stats?.find(s => s.id === 'brand-posts') ?? null
  const weibo = brandStat ? {
    freshnessDays: brandStat.freshnessDays ?? null,
    accounts: (brandStat.accounts ?? []).map(a => ({ id: a.id, listed: a.listed ?? null,
      earliest: a.earliest ?? null, candidates: a.candidates ?? null, failed: !!a.failed })),
    listed: (brandStat.accounts ?? []).reduce((n, a) => n + (a.listed ?? 0), 0),
    inWindow: brandStat.raw ?? null, queued: brandStat.queued ?? null, read: brandStat.read ?? null,
    complete: brandStat.complete ?? null, deferred: brandStat.deferred ?? null,
    unchanged: brandStat.unchanged ?? null, listFailures: (brandStat.failures ?? []).length,
    posts: brandStat.weibo ?? null,
  } : null
  return { batch: batchId, generatedAt: new Date(now).toISOString(),
    execution, urls: urlLayer, read: readLayer, recognition: recognitionLayer,
    decisions, storage, experience, cost, weibo }
}

// 日采接入：从存储读取本批真实材料，独立复核后写同源 collection-summary.json / .md。
// 尽力而为，绝不抛错（成功或异常均保留可确认的最后阶段、数量与原因）。
const SUMMARY_FILES = ['scan.json', 'schedule.json', 'before.json', 'raw.json', 'queue.json', 'discovery.json', 'titles.json',
  'recognition.json', 'recognition-queue.json', 'recognition-pin.json', 'recognition-progress.json', 'pool.json', 'admission.json',
  'input.json', 'covers.json', 'evidence.json', 'matches.json', 'changes.json', 'change-plan.json',
  'change-start.json', 'change-receipts.json', 'change-after.json', 'change-check.json', 'cloud-receipts.json',
  'receipts.json', 'after.json', 'base-check.json', 'delivery.json', 'final.json', 'final-check.json']

export function batchFiles(storage, batch) {
  const path = 'daily/' + batch + '/'
  const files = {}
  for (const name of SUMMARY_FILES) {
    const v = storage.read(path + name)
    if (v !== undefined && v !== null) files[name] = v
  }
  for (const name of ['ledger.json', 'deepseek.json']) {
    const v = storage.read(name)
    if (v !== undefined && v !== null) files[name] = v
  }
  return files
}

export function writeCollectionSummary(storage, batch, { now = Date.now(), mode, error = null } = {}) {
  try {
    if (!batch || typeof batch !== 'string') return null
    const files = batchFiles(storage, batch)
    const summary = collectionSummary(batch, files, { now, mode, error })
    const path = 'daily/' + batch + '/'
    storage.save(path + 'collection-summary.json', summary)
    storage.save(path + 'collection-summary.md', renderSummaryMd(summary))
    return summary
  } catch { return null }
}

const mdCount = obj => obj && Object.keys(obj).length ? Object.entries(obj).map(([k, v]) => `${k} ${v}`).join('，') : '无'
function unwiredNote(u) {
  const detail=[u.listed+' 篇',u.recognizedElsewhere?`${u.recognizedElsewhere} 篇已由其他入口识别`:'',
    u.withBody?`${u.withBody} 篇正文已在手`:'',u.bodyDisabled?`${u.bodyDisabled} 篇正文来源未授权`:'']
    .filter(Boolean).join('，')
  return `${u.sourceId} 缺 ${u.stages.join('/')||'无'}（${detail}）${u.config?`须在 ${u.config} 列入`:'改列正文来源'}`
}
export function renderSummaryMd(s) {
  const L = []
  L.push(`# 采集日报 · ${s.batch}`, '', `生成时间 ${s.generatedAt}　·　存储数字经独立复核（不直接采信 change-check）`, '')
  // 用户速读：直接回答今日采多少、新增/补充多少场、来源商品、待核、失败、花费、是否真写入。
  // 实际数仅取独立回读通过的 countActual；未知不得用计划数兜底。计划另列并标明≠实际。
  const cp = s.storage.countPlan
  const ca = s.storage.countActual
  const act = k => ca ? (ca[k] ?? 0) : '未知'
  const plan = k => cp ? (cp[k] ?? 0) : '未知'
  const wroteMap = { complete: '是（回读一致）', only_update: '是（仅更新，回读一致）',
    display_mismatch: '是（写入一致，展示不符）', zero_write: '否（零写入）', partial: '部分成功' }
  const wrote = wroteMap[s.execution.conclusion] ?? '未知/未写入（材料不足或未进入写入）'
  L.push('## 用户速读',
    `- 今日读到稿件 ${s.urls.raw} 篇（唯一网址 ${s.urls.unique}）`,
    `- 实际新增活动 ${act('inserted')} 场　实际补充已有活动 ${act('filled')} 场`,
    `- 实际新增来源 ${act('sources')} 个　实际新增商品 ${act('products')} 个`,
    `- 计划新增 ${plan('inserted')} 场　计划补充 ${plan('filled')} 场（计划≠实际，未回读通过不计实际）`,
    `- 待核 ${s.experience.pendingReview} 项　读取失败 ${s.read.failed} 篇`,
    `- 实际花费 ${s.cost.actualYuan == null ? '未知/未结算' : '¥' + s.cost.actualYuan}（模拟调用 ${s.cost.simulatedCalls ?? '未知'} 次）`,
    `- 是否真正写入：${wrote}`, '')
  L.push('## 执行', `- 类型：${s.execution.kind}（${s.execution.kind === 'trial' ? '试跑' : '正式'}）　模式：${s.execution.mode}`,
    `- 日期：${s.execution.date}　最后完成阶段：${s.execution.lastStage ?? '未知'}`,
    `- 结论：${s.execution.conclusion}${s.execution.reason ? '　原因：' + s.execution.reason : ''}`,
    `- 停止：${s.execution.stopped ?? '无'}`, `- 缺件/警示：${s.execution.missing.length ? s.execution.missing.join('；') : '无'}`, '')
  L.push('## 网址', `- 原始 ${s.urls.raw}　唯一 ${s.urls.unique}　延期 ${s.urls.deferred}`,
    `- 按来源：${mdCount(s.urls.bySource)}`, `- 队列阶段：${mdCount(s.urls.queueStages)}`, '')
  if (s.weibo) {
    const w = s.weibo.posts ?? {}
    L.push('## 微博指定账号', `- 窗口 ${s.weibo.freshnessDays ?? '未知'} 天　配置账号 ${s.weibo.accounts.length}　列表读取失败账号 ${s.weibo.listFailures}`,
      `- 窗口内列表行 ${s.weibo.inWindow ?? '未知'}　已去重入队 ${s.weibo.queued ?? '未知'}　核读 ${s.weibo.read ?? '未知'}　完整 ${s.weibo.complete ?? '未知'}　延期 ${s.weibo.deferred ?? '未知'}　未变跳过 ${s.weibo.unchanged ?? '未知'}`,
      `- 微博主帖核读成功 ${w.verified ?? '未知'}　失败 ${w.failed ?? '未知'}（受限 ${w.restricted ?? '未知'}）　新浪详情补充 ${w.sinaDetail ?? '未知'}　新浪失败 ${w.sinaFailed ?? '未知'}　发布者不在指定账号 ${w.unconfigured ?? '未知'}`,
      `- 逐账号：${s.weibo.accounts.map(a => `${a.id} 列${a.listed ?? '—'}/早${a.earliest ?? '—'}${a.failed ? '(失败)' : ''}`).join('；')}`,
      `- 注：首屏有内容不等于覆盖完整 7 天，账号最早可见日期晚于窗口起点时为覆盖缺口。`, '')
  }
  L.push('## 已读', `- 完整正文 ${s.read.complete ?? '未知'}　图文公告 ${s.read.posters ?? '未知'}`,
    `- 有正文 ${s.read.withBody}　失败 ${s.read.failed}　截断 ${s.read.truncated}　冲突 ${s.read.conflict}　仅未核图 ${s.read.imageOnly}`, '')
  const progress=s.recognition.lastRound??s.recognition
  L.push('## 识别', s.recognition.frozen === false
    ? `- ${s.recognition.reason}。本批有用量记录的请求 ${s.recognition.calls ?? '未知'} 次，未结算预留 ${s.recognition.pending ?? '未知'} 笔`
      + (s.recognition.pending ? '（发送状态未知）' : '')
      + `\n- 标题请求 ${s.recognition.title.calls ?? '未知'} 次，首次正文请求 ${s.recognition.body.firstCalls ?? '未知'} 次，二次解析 ${s.recognition.recheck.calls ?? '未知'} 次`
    : s.recognition.applicable
    ? `- 本批请求次数 ${s.recognition.calls ?? '未知'}　记录 ${s.recognition.items}`
      + (s.recognition.cacheOnly ? '（本次仅核对缓存，新增请求 0 次）' : '')
      + `\n- 标题：应识别 ${s.recognition.title?.eligible ?? '未知'}　已发 ${s.recognition.title?.sent ?? '未知'}　缓存 ${s.recognition.title?.cached ?? '未知'}　失败 ${s.recognition.title?.failed ?? '未知'}　延期 ${s.recognition.title?.deferred ?? '未知'}`
      + `\n- 正文：应识别 ${s.recognition.body?.eligible ?? '未知'}　已发 ${s.recognition.body?.sent ?? '未知'}　缓存 ${s.recognition.body?.cached ?? '未知'}　失败 ${s.recognition.body?.failed ?? '未知'}　延期 ${s.recognition.body?.deferred ?? '未知'}`
      + (s.recognition.recheck ? `\n- 二次解析（计入正文请求）：请求 ${s.recognition.recheck.calls}　通过 ${s.recognition.recheck.fresh}　缓存 ${s.recognition.recheck.cached}　失败 ${s.recognition.recheck.failed}　延期 ${s.recognition.recheck.deferred}　各阶段待续处理 ${s.recognition.waiting}` : '')
      + `\n- 按来源：${(s.recognition.bySource ?? []).map(b => `${b.sourceId} 列 ${b.listed}/标题发 ${b.title?.sent ?? 0}/正文发 ${b.body?.sent ?? 0}`).join('；') || '无'}`
      + (s.recognition.unwired?.length ? '\n- 应启用未接通：'+s.recognition.unwired.map(unwiredNote).join('；') : '')
    : `- 不适用：${s.recognition.reason}`, '')
  if (progress.waitingByStage) L.push(
    `- ${progress.number ? '第 '+progress.number+' 轮结束时' : '识别冻结时'}，归档旧稿 ${progress.archived} 条，待续 ${progress.waiting} 项，涉及 ${progress.waitingUrls} 个网址`,
    `- 待续阶段　${mdCount(progress.waitingByStage)}。其中 ${progress.modelDeferred ?? '未知'} 项等待模型识别，实际请求数取决于分组和原文版本。`, '')
  L.push('## 决策', `- 匹配结论：${mdCount(s.decisions.matches)}`, `- 变更类型：${mdCount(s.decisions.changes)}`,
    `- 明确非合作（仅协议通过结果）：${s.decisions.nonCollab ?? '未知'}`,
    `- 跳过原因：${mdCount(s.decisions.skipped)}`, '')
  L.push('## 存储（独立复核）', `- 口径 ${s.storage.口径}　独立重算 ${s.storage.independent ? '是' : '否'}　complete ${s.storage.complete ?? '未知'}　状态 ${s.storage.status ?? '—'}`,
    `- 计划：${s.storage.countPlan ? JSON.stringify(s.storage.countPlan) : (s.storage.planned != null ? JSON.stringify(s.storage.planned) : '未知')}`,
    `- 实际（仅回读通过）：${s.storage.countActual ? JSON.stringify(s.storage.countActual) : (s.storage.actual != null ? JSON.stringify(s.storage.actual) : '未知')}`,
    `- 原因：${s.storage.reasons?.length ? s.storage.reasons.join('；') : '无'}`, '')
  L.push('## 体验与成本', `- 页面实测：${s.experience.pageVerified ? '已验' : '未验'}　${s.experience.note}`,
    `- 找到候选图 ${s.experience.photos.withCandidates} 篇，共 ${s.experience.photos.candidates} 张。未采用原因按篇统计为 ${mdCount(s.experience.photos.pending)}`,
    `- 自动补选复测 ${s.experience.photos.rechecked} 张，其中本机读到文字 ${s.experience.photos.readable} 张。选用依据 ${mdCount(s.experience.photos.selected)}`,
    `- 封面核验 ${s.experience.photos.verified}/${s.experience.photos.targets}，回读新增带图 ${s.experience.photos.added??'未知'}，存量补图 ${s.experience.photos.filled??'未知'}`,
    `- 待核队列 ${s.experience.pendingReview}`,
    `- 口径 ${s.cost.basis}　真实发送 ${s.cost.realSendCalls ?? '未知'} 次　模拟调用 ${s.cost.simulatedCalls ?? '未知'} 次`,
    `- 当日估算 ¥${s.cost.estimateYuan ?? '未知'}　逐次预留合计 ¥${s.cost.reservedYuan ?? '未知'}　剩余额度 ¥${s.cost.remainingYuan ?? '未知'}　实扣 ${s.cost.actualYuan == null ? '未知/未结算' : '¥' + s.cost.actualYuan}`,
    `- 内存库写入 ${s.cost.memoryWrites ?? '未知'}　真实云写入 ${s.cost.realCloudWrites ?? '未知'}（${s.cost.cloudWriteBasis}）`,
    `- 停付 ${s.cost.stopReason ?? '无'}　${s.cost.note}`, '')
  return L.join('\n')
}

const label = {cn:'国内联名',unknown:'地区待核',overseas:'海外联名'}

const usable = r => r.status==='候选' ? r.facts.filter(f=>!f.warning) : []
const has = (r,type) => usable(r).some(f=>type.test(f.type))
export function stats(rows) {
  const ok = rows.filter(r=>r.status==='候选')
  return { reports:rows.length, candidates:ok.length, unmatched:ok.filter(r=>r.kind==='未匹配').length,
    markets:Object.fromEntries(markets.map(k=>[k,ok.filter(r=>(r.market||'unknown')===k).length])),
    rules:ok.filter(r=>r.rules.length).length, model:ok.filter(r=>r.method!=='外部摘录与原文核对' && usable(r).some(f=>!f.literal)).length,
    excerpts:ok.filter(r=>r.method==='外部摘录与原文核对').length,
    byline:ok.filter(r=>r.method==='原文署名').length,
    pricedPath:ok.filter(r=>has(r,/^商品$/) && has(r,/^渠道$/) && has(r,/价$/)).length,
    product:ok.filter(r=>has(r,/^商品$/)).length, channel:ok.filter(r=>has(r,/^渠道$/)).length,
    price:ok.filter(r=>has(r,/价$/)).length, triplet:ok.filter(r=>has(r,/^商品$/) && has(r,/^渠道$/) && has(r,/^时间$/)).length }
}

const esc = s => String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const link = (url,text) => /^https:\/\//.test(url) ? '<a rel="noreferrer" href="'+esc(url)+'">'+esc(text)+' ↗</a>' : esc(text)
const details = (title,content) => content ? '<details><summary>'+esc(title)+'</summary>'+content+'</details>' : ''

function card(r) {
  const groups = new Map()
  for (const f of usable(r)) {
    const key = f.evidence.join(' ')
    if (!groups.has(key)) groups.set(key,new Set())
    const label = f.type==='赠品'?'购赠或套餐权益':f.type
    groups.get(key).add(label+(f.literal?' · 原文规则':''))
  }
  const blocked = r.facts.filter(f=>f.warning || r.status!=='候选')
  const gaps = ['商品','时间','渠道','售价','赠品'].filter(t=>!has(r,t==='售价'?/价$/:new RegExp(t)))
  return `<article><div class="line"><small>${esc(r.source)}　·　${r.date} 报道</small>
    <b>${esc(r.status)}${r.status==='候选'?'　/　'+r.kind:''}</b></div>
    <h3>${esc(r.names.join(' × ') || r.title)}</h3>
    ${r.dateNote ? '<small>'+esc(r.dateNote)+'</small><br>' : ''}
    ${link(r.url,r.title)} ${r.other?link(r.other,'对照另文'):''}
    <br><small>${esc(r.method)}　${r.feed==='jp'?'企业发布平台 · 身份待核':'媒体报道 · 待核一手出处'}</small>
    ${r.issuer?'<p>稿件发布者　'+esc(r.issuer)+'</p>':''}
    ${details('活动地区依据 · '+label[r.market],(r.marketEvidence||[]).map(t=>'<p>'+esc(t)+'</p>').join(''))}
    ${r.marketNote?'<p class="warn">'+esc(r.marketNote)+'</p>':''}
    ${r.warnings.map(w=>'<p class="warn">'+esc(w)+'</p>').join('')}
    ${(r.restrictions||[]).map(t=>'<p class="warn">范围提示　'+esc(t)+'</p>').join('')}
    ${[...groups].map(([t,labels])=>'<p><strong>'+esc([...labels].join(' · '))+'</strong>'+esc(t)+'</p>').join('')}
    ${r.status==='候选' && gaps.length ? '<small>尚无通过初筛的'+gaps.join('、')+'证据</small>':''}
    ${details('合作方依据及核读记录','<p>'+esc(r.evidence?.join(' '))+'</p><small>初见 '+r.firstSeen+'<br>核读 '+r.checked+'<br>版本 '+r.id+'</small>')}
    ${details('对照规则摘录 · 未纳入模型统计',r.rules.map(f=>'<p>'+esc(f.fields.join(' · '))+'　'+esc(f.text)+'</p>').join(''))}
    ${details('隔离和拒绝的提取结果',blocked.map(f=>'<p>'+esc(f.warning || r.status)+'　'+esc(f.type+' / '+f.subject)+'　'+esc(f.evidence.join(' '))+'</p>').join('')+r.rejected.map(e=>'<p>'+esc(e)+'</p>').join(''))}
    ${details('原文所列出处 · 未核对身份',(r.links||[]).map(u=>'<p>'+link(u,new URL(u).hostname)+'　'+esc(r.extra?.original?.url===u?r.extra.original.status:'未读取')+'</p>').join(''))}
    ${details('配图识别 · 需对照原图，不计入正文', (r.extra?.photos||[]).map(p=>'<p>'+link(p.url,'查看原图')+' '+esc(p.error||'')+'</p>'+p.quotes.map(([n,t])=>'<p>图段 '+n+'　'+esc(t)+'</p>').join('')).join(''))}
    </article>`
}

export function render({summary:s,batch,history,rows}) {
  const parts = [['窗口内新报道',s.reports],['合作候选',s.candidates],['有商品',s.product],['有渠道',s.channel],['有售价',s.price]]
  const ok = rows.filter(r=>r.status==='候选').sort((a,b)=>marketOrder(a,b) || b.date.localeCompare(a.date))
  const sections = markets.map(k=>{
    const items=ok.filter(r=>(r.market||'unknown')===k)
    return items.length ? '<h2 id="'+k+'">'+label[k]+'　'+items.length+'</h2>'+items.map(card).join('') : ''
  })
  const others = rows.filter(r=>r.status!=='候选')
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>联名速递 · 增量核对</title><style>
*{box-sizing:border-box}body{margin:0 auto;padding:40px 20px 70px;max-width:940px;background:#f6f5ef;color:#173c36;font:16px/1.75 system-ui,"Microsoft YaHei",sans-serif;overflow-wrap:anywhere}
h1,h2,h3,p{margin:.45em 0}h1{font-size:clamp(27px,5vw,40px);letter-spacing:-.04em}h2{margin:32px 0 12px;font-size:21px}h3{font-size:20px}a,summary{color:#126562;cursor:pointer;font-size:14px;text-underline-offset:4px}summary{padding:6px 0}details{margin-top:9px;border-top:1px solid #e0e5df}
article{background:#fff;padding:20px 25px;margin:0 0 16px;border-radius:16px;border:1px solid #dce4de}small{color:#556a67;font-size:13px}b,strong{font-size:13px;color:#0c6861}strong{display:inline-block;padding:1px 9px;background:#e5f4ee;border-radius:6px;margin-right:8px}
.line,header{display:flex;flex-wrap:wrap;justify-content:space-between;gap:4px}header{background:#123f39;color:#fff;padding:20px 28px;border-radius:18px;margin:22px 0 16px}header div{font-size:13px;color:#d0e4d9}em{display:block;color:#ffdb8f;font:600 32px/1.3 system-ui}.warn{color:#8c4106;background:#fff4df;padding:8px 12px;border-radius:8px}
@media(max-width:550px){body{padding:22px 14px}article,header{padding:16px}header div{width:30%;font-size:12px;margin:4px 0}em{font-size:26px}}
</style><main><b>联名速递　/　独立试运行　·　仅本地</b><h1>新增报道核对单</h1>
<small>${s.since} 至 ${s.today}　·　对照 ${s.baseline} 条记录及 ${s.urls} 个网址</small>
<header>${parts.map(([t,n])=>'<div><em>'+n+'</em>'+t+'</div>').join('')}</header>
<p>候选中有 ${s.unmatched} 篇未匹配到同题或同组合，${s.triplet} 篇同时提到商品、时间和渠道，${s.pricedPath} 篇同时提到商品、渠道和售价。按报道计数，同文出现三项仍需核对是否对应同一款。</p>
<small>商品包括套餐内容和周边。渠道按原文提及的获取入口计，不能据此判断现货。官方身份及适用范围待核。核读时间采用 UTC。累计模型 ${s.totals.paid} 次有用量，其中 ${s.totals.failed} 次输出无效，高峰估算 ¥${yuan(s.totals.estimate)}，预留 ¥${yuan(s.totals.reserved)}。</small>
${s.totals.daily?`<p>北京时间 ${esc(s.totals.daily.date)} · 高峰估算 ¥${yuan(s.totals.daily.estimate)}，逐次请求前预留合计 ¥${yuan(s.totals.daily.reserved)}，剩余预算 ¥${yuan(s.totals.daily.remaining)}。实扣以官方账单为准。</p>`:''}
${s.stopped?'<p class="warn">'+esc(s.stopped)+'</p>':''}
${batch?'<p>最近一轮　'+esc(Object.entries(batch.feeds).map(([name,n])=>name+' '+n).join(' · '))+'　未排入 '+batch.deferred+'　失败 '+batch.errors.length+'</p><small>本轮读到 '+batch.entries.length+' 篇，其余沿用窗口内历史记录。列表读取失败不能证明没有新增。单篇复读失败将暂停采用旧摘录。</small>'+batch.errors.map(e=>'<p class="warn">'+link(e.url,e.feed)+' '+esc(e.reason)+'</p>').join(''):''}
${details('历次扫描与模型用量',history.map(h=>'<p>'+esc(h.at+' '+h.mode+'　'+(h.first==null?'':'初见 '+h.first+' / 改文 '+h.changed+' / 未变 '+h.same+' / 失败 '+h.errors+'　')+'请求 '+h.calls+' / 缓存 '+h.cached)+'</p>').join(''))}
<p>按活动地区排序　${markets.filter(k=>s.markets[k]).map(k=>'<a href="#'+k+'">'+label[k]+' '+s.markets[k]+'</a>').join('　')}</p>
${sections.join('')}
<h2>其余报道　${others.length}</h2>${others.map(card).join('')}</main></html>`
}
