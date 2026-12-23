// B0 · 12-21 正式任务诊断逻辑（A01）。
// 纯函数模块：不读磁盘、不访问网络、不碰云库。输入是「批次号 → 材料对象」的映射，
// 输出每个批次的诊断结论与证据缺口。make-baseline.mjs 与 collection-baseline.test.mjs
// 共用同一份逻辑，测试针对本模块断言，不在测试里重写判断或固定结论。
//
// 结论语义：
//   unknown        材料不足以判定（含真实历史材料缺件）
//   not_started    批次未启动（无 raw/scan，或仅有部分取证文件）
//   read_only      只读试跑（scan.stopped 或 trial 批次），未进入写入
//   no_candidates  有源产出但 raw 为空（noNewCandidates）
//   read_failed    有稿件但完整正文与图文公告均为 0 且无失败源解释
//   all_rejected   审核零通过（admission.items 空、无回执、actual.inserted=0）
//   zero_write     计划非空，回执与快照均证明零写入
//   partial_write  部分写入成功（0 < 已核实 < 计划数）
//   write_interrupted 有计划/回执但缺 after 或回读不符（complete=false）
//   missing_receipts  有 base-check/after 但缺 receipts
//   display_mismatch  写入回读完整（complete=true）但页面展示不符（displayMatches=false），只报展示问题
//   reconciled     回读完整一致（complete 且 displayMatches）

import {join as pathJoin} from 'node:path'
import {isDeepStrictEqual as equal} from 'node:util'
import {writeStatus} from './activity-check.mjs'

// 一份批次目录内应出现的材料键（用于缺失判断）。
export const MATERIAL_KEYS = ['scan.json', 'schedule.json', 'before.json', 'raw.json', 'queue.json',
  'discovery.json', 'admission.json', 'receipts.json', 'after.json', 'base-check.json',
  'change-plan.json', 'change-receipts.json', 'change-after.json', 'change-check.json']

const isArr = x => Array.isArray(x)
const num = x => (Number.isFinite(x) ? x : null)

// 单一批次的诊断。files 为该批次目录下「文件名(含 .json) → 已解析对象」的映射。
// 调用方负责读取；本函数不接触文件系统。
export function diagnoseBatch(batchId, files) {
  const present = k => Object.hasOwn(files, k)
  const scan = present('scan.json') ? files['scan.json'] : null
  const raw = present('raw.json') ? files['raw.json'] : null
  const discovery = present('discovery.json') ? files['discovery.json'] : null
  const queue = present('queue.json') ? files['queue.json'] : null
  const admission = present('admission.json') ? files['admission.json'] : null
  const receipts = present('receipts.json') ? files['receipts.json'] : null
  const after = present('after.json') ? files['after.json'] : null
  const baseCheck = present('base-check.json') ? files['base-check.json'] : null

  const missing = []
  const received = num(raw?.items?.length)
  const complete = num(discovery?.complete)
  const posters = num(discovery?.posters)
  const plannedInserted = num(admission?.items?.length)
  const skippedCount = num(admission?.skipped?.length)
  const receiptCount = num(receipts?.length)
  let actualInserted = null

  const isTrial = /-trial/i.test(batchId)
  // 只读试跑：daily.mjs 在 --scan（非 --local-run）会返回 stopped；trial 批次也是试跑性质。
  // 这两种情况下 scan 阶段即停，不可能产生写入回执。
  const readOnly = Boolean(scan?.stopped) || isTrial

  // 1) 未启动 vs 未知（A33）：完全没有 raw 与 scan 时，缺证据默认未知；
  //    仅当有明确调度依据（schedule.json 记录本批已调度）才报未启动。
  if (!raw && !scan) {
    const schedule = present('schedule.json') ? files['schedule.json'] : null
    const scheduled = schedule && schedule.batch === batchId
    return conclude(batchId, scheduled ? 'not_started' : 'unknown', missing, {
      reason: scheduled ? '有调度记录但无 raw/scan，任务未进入取证'
        : '缺运行材料且无调度依据，无法判定是否启动（不臆断未启动）',
      received, complete, posters, plannedInserted, skippedCount, receiptCount, actualInserted,
      readOnly,
    })
  }

  // 2) 只读试跑：scan.stopped 或 trial 批次，未进入写入。
  //    trial 批次本就是试跑性质，无论材料如何都标 read_only；
  //    若出现写入回执，作为异常警示写入 missing，但不改变「试跑」判定。
  if (readOnly) {
    if (isTrial) {
      if (receipts || after || baseCheck) missing.push('trial 批次出现写入回执，属异常（试跑本不应写）')
      else missing.push('trial 批次本不产生写入回执')
      return conclude(batchId, 'read_only', missing, {
        reason: '试跑批次（trial），只读不写',
        received, complete, posters, plannedInserted, skippedCount, receiptCount, actualInserted,
        readOnly,
      })
    }
    // scan.stopped（非 trial）：scan 阶段即停，不应有写入回执；出现则矛盾。
    if (receipts || after || baseCheck) {
      missing.push('scan.stopped 批次不应产生写入回执，材料矛盾')
      return conclude(batchId, 'unknown', missing, {
        reason: '只读批次出现写入回执，材料矛盾',
        received, complete, posters, plannedInserted, skippedCount, receiptCount, actualInserted,
        readOnly,
      })
    }
    missing.push('scan.stopped：只读扫描即停')
    return conclude(batchId, 'read_only', missing, {
      reason: '扫描阶段停止（stopped），未进入规划/写入',
      received, complete, posters, plannedInserted, skippedCount, receiptCount, actualInserted,
      readOnly,
    })
  }

  // 3) 无稿 vs 全源失败：raw 为空时，若有信源失败证据则判 read_failed，否则才是正常无稿。
  if (received === 0) {
    const stats = discovery?.stats ?? []
    const chunks = discovery?.chunks ?? []
    const scans = scan?.scans ?? []
    const sourceFailed = stats.some(s => s?.error || (s?.failures?.length ?? 0) > 0 || (s?.failures ?? 0) > 0) ||
      chunks.some(c => (c?.failed ?? 0) > 0) || scans.some(s => (s?.failures ?? 0) > 0) ||
      (discovery?.failed ?? 0) > 0
    if (sourceFailed) {
      missing.push('raw 为空且存在信源请求失败，判全源失败而非正常无稿')
      return conclude(batchId, 'read_failed', missing, {
        reason: '所有信源请求失败，未发现可处理稿件',
        received, complete, posters, plannedInserted, skippedCount, receiptCount, actualInserted,
        readOnly,
      })
    }
    missing.push('raw.items 为空，未发现可处理稿件（noNewCandidates）')
    return conclude(batchId, 'no_candidates', missing, {
      reason: '有源产出但无可处理稿件',
      received, complete, posters, plannedInserted, skippedCount, receiptCount, actualInserted,
      readOnly,
    })
  }

  // 4) 读取失败：有稿件但完整正文与图文公告均为 0。
  if (received > 0 && complete === 0 && posters === 0) {
    missing.push('complete 与 posters 均为 0，稿件全部读取失败')
    return conclude(batchId, 'read_failed', missing, {
      reason: '有稿件但无完整正文/图文公告',
      received, complete, posters, plannedInserted, skippedCount, receiptCount, actualInserted,
      readOnly,
    })
  }

  // v2 关系层批次：写入材料是 change-plan/change-receipts/change-after/change-check，
  // 不存在旧版 receipts/after/base-check。此处按 v2 材料判阶段，绝不套用旧版缺件警示。
  const isV2 = present('change-plan.json') || present('change-after.json') || present('change-receipts.json')
  if (isV2) {
    const vplan = files['change-plan.json'], vrec = files['change-receipts.json'],
      vafter = files['change-after.json'], vcheck = files['change-check.json']
    const vops = num(vplan?.operations?.length)
    const vrecCount = num(vrec?.receipts?.length)
    const metrics = { received, complete, posters, plannedInserted, skippedCount,
      receiptCount: vrecCount, actualInserted: null, readOnly }
    if (vops > 0 && !vafter) {
      missing.push('v2 有计划但缺 change-after.json，写入中断')
      return conclude(batchId, 'write_interrupted', missing, { reason: 'v2 计划已冻结但未见写后快照', ...metrics })
    }
    if (vcheck && vcheck.complete === false) {
      missing.push('v2 回读不符（change-check.complete=false）')
      return conclude(batchId, 'write_interrupted', missing, { reason: 'v2 回读与计划不符', ...metrics })
    }
    if ((vafter || vcheck) && vrecCount === null && vops > 0) {
      missing.push('v2 缺 change-receipts.json')
      return conclude(batchId, 'missing_receipts', missing, { reason: 'v2 有写后快照但缺回执，无法判定写入', ...metrics })
    }
    if (vops === 0 && vafter) return conclude(batchId, 'zero_write', missing, { reason: 'v2 已核实零写入', ...metrics })
    if (vcheck && vcheck.complete === true) return conclude(batchId, 'reconciled', missing, { reason: 'v2 写入回读完整一致', ...metrics })
    if (vafter && vrec) return conclude(batchId, 'reconciled', missing, { reason: 'v2 写后材料齐全，计数由独立复核裁定', ...metrics })
    return conclude(batchId, 'unknown', missing, { reason: 'v2 材料不足以判定该批次所处阶段', ...metrics })
  }

  const before=files['before.json']
  if (after && receipts) {
    const old=before?.items, rows=after.items
    const ok=Array.isArray(old) && Array.isArray(rows) && Array.isArray(receipts) &&
      Array.isArray(admission?.items) && receiptCount<=plannedInserted &&
      baseCheck?.batch===batchId && baseCheck.planned?.inserted===plannedInserted &&
      baseCheck.actual?.inserted===receiptCount && (receiptCount===plannedInserted || !baseCheck.complete) &&
      [before,scan,raw,admission,after,...receipts].every(x=>!x?.batch || x.batch===batchId) &&
      equal(rows.slice(0,old.length),old) && equal(before.details,after.details) &&
      rows.length===old.length+receiptCount && new Set(rows.map(x=>x.url)).size===rows.length &&
      receipts.every(({id,url},i)=>{
        const row=rows[old.length+i],base=admission.items[i]?.base
        return Number.isSafeInteger(id) && id>(rows[old.length+i-1]?.id??0) &&
          row.id===id && row.url===url && !!url && base && Object.entries(base).every(([k,v])=>equal(row[k],v))
      })
    if (!ok) return conclude(batchId,'unknown',['计划、批次、回执或回读矛盾'],{
      received,complete,posters,plannedInserted,skippedCount,receiptCount,actualInserted,readOnly})
    actualInserted=receiptCount
  }
  // 5) 审核零通过（全拒）：有计划材料但 items 为空、无回执、actual 为 0。
  if (plannedInserted === 0 && receiptCount === 0 && (actualInserted === 0 || actualInserted === null)) {
    const reason = skippedCount && skippedCount > 0
      ? `审核零通过（跳过 ${skippedCount} 条），未产生新增计划`
      : '审核零通过，无合格新增'
    return conclude(batchId, 'all_rejected', missing, {
      reason,
      received, complete, posters, plannedInserted, skippedCount, receiptCount, actualInserted,
      readOnly,
    })
  }

  // 6) 回执缺失：有 after 或 base-check，但没有 receipts。
  if ((after || baseCheck) && receiptCount === null) {
    missing.push('receipts.json 缺失')
    return conclude(batchId, 'missing_receipts', missing, {
      reason: '有写后快照/对账结果但缺回执，无法判定写入情况',
      received, complete, posters, plannedInserted, skippedCount, receiptCount, actualInserted,
      readOnly,
    })
  }

  // 7) 写入中断：有计划但无 after（写入阶段中途停止）。
  if (plannedInserted > 0 && !after) {
    missing.push('有 admission 计划但缺 after.json，写入中断')
    return conclude(batchId, 'write_interrupted', missing, {
      reason: '计划已冻结但未见写后快照',
      received, complete, posters, plannedInserted, skippedCount, receiptCount, actualInserted,
      readOnly,
    })
  }

  const status=writeStatus(plannedInserted,actualInserted)
  if (status==='zero') return conclude(batchId,'zero_write',missing,{
    reason:'已核实未新增',received,complete,posters,plannedInserted,skippedCount,receiptCount,actualInserted,readOnly})
  if (status==='partial') {
    missing.push(`计划新增 ${plannedInserted}，实收 ${receiptCount ?? 0} 条回执，base-check 实际 ${actualInserted ?? '?'} 条`)
    return conclude(batchId, 'partial_write', missing, {
      reason: '写入部分成功，未达计划数',
      received, complete, posters, plannedInserted, skippedCount, receiptCount, actualInserted,
      readOnly,
    })
  }

  // 9) 回读不符：complete=false 才是写入问题；complete=true 而 displayMatches=false 仅展示不符。
  if (baseCheck && baseCheck.complete === false) {
    missing.push('base-check.complete 为 false，回读与计划不符')
    return conclude(batchId, 'write_interrupted', missing, {
      reason: '回读不符，写入结果未通过对账',
      received, complete, posters, plannedInserted, skippedCount, receiptCount, actualInserted,
      readOnly,
    })
  }
  if (baseCheck && baseCheck.complete === true && baseCheck.displayMatches === false) {
    missing.push('写入已回读一致，但页面展示不符（displayMatches=false），单列展示问题')
    return conclude(batchId, 'display_mismatch', missing, {
      reason: '写入完成但展示不符，不判写入中断、不触发补写',
      received, complete, posters, plannedInserted, skippedCount, receiptCount, actualInserted,
      readOnly,
    })
  }

  // 10) 回读一致：有 base-check 且 complete 为真、展示无不符。
  if (baseCheck && baseCheck.complete === true) {
    return conclude(batchId, 'reconciled', missing, {
      reason: '写入回读完整一致',
      received, complete, posters, plannedInserted, skippedCount, receiptCount, actualInserted,
      readOnly,
    })
  }

  // 兜底：材料不完整，无法判定。
  return conclude(batchId, 'unknown', missing, {
    reason: '材料不足以判定该批次所处阶段',
    received, complete, posters, plannedInserted, skippedCount, receiptCount, actualInserted,
    readOnly,
  })
}

function conclude(batchId, conclusion, missing, metrics) {
  return { batch: batchId, conclusion, missing, ...metrics }
}

// 多批次汇总：按批次分别诊断，并给出整体结论。
// batches: { <batchId>: { <fileKey>: <parsed> } }
export function diagnoseFormalTask(batches) {
  const ids = Object.keys(batches)
  const results = ids.map(id => diagnoseBatch(id, batches[id]))
  // 整体结论：若存在任一已对账成功，且没有阻断性异常，可视为部分可判定；
  // 否则以最具体的结论为准。这里保守处理：任何批次 unknown 都整体标 unknown。
  const anyUnknown = results.some(r => r.conclusion === 'unknown')
  const conclusions = new Set(results.map(r => r.conclusion))
  const overall = results.length === 0 ? 'unknown'
    : anyUnknown ? 'unknown'
    : conclusions.size === 1 ? [...conclusions][0]
    : 'mixed'
  return { overall, batches: results }
}

// 从真实本地目录读取批次材料（供 make-baseline.mjs 用）。只读。
export function loadBatches(fsImpl, dailyDir, reportDir) {
  const { existsSync, readdirSync, readFileSync } = fsImpl
  if (!existsSync(dailyDir)) return {}
  const names = readdirSync(dailyDir).filter(n => /^2026-12-21-(?:daily|trial)/.test(n))
  const batches = {}
  for (const name of names) {
    const dir = pathJoin(dailyDir, name)
    const files = {}
    for (const key of MATERIAL_KEYS) {
      const full = pathJoin(dir, key)
      if (existsSync(full)) files[key] = JSON.parse(readFileSync(full, 'utf8'))
    }
    // 目录可能为空，也登记批次本身，让诊断判定未启动/缺件。
    if (Object.keys(files).length === 0) files['(empty)'] = true
    batches[name] = files
  }
  return batches
}
