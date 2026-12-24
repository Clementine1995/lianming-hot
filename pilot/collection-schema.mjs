// B1 · 标题与正文共用的结构化协议、离线校验、新旧 facts 适配与标注核对。
// 纯函数模块：不读磁盘、不访问网络、不碰云库、不付费。所有函数可离线重放。
// 协议对应 PRD v1.1 第 4.2 节。程序负责分配 docId、URL、版本和行号，
// 模型只能原样引用已提供的 ID；模型不产生数据库 ID、SQL 或审批标记。
//
// 三个对象（OBJECT_KINDS）的用途与严格度：
//   model    模型建议：原始候选，最宽松，允许留空/待核。B3 识别阶段产出的原始响应。
//   program  程序核验：模型输出经本地规则核对后的结果，仍不是最终事实。
//   decision 审核决定：进入写入计划前的最终值，最严格（缺证据、缺引用即拒）。
// 三者不可混用——不能把通过「model」格式校验当作审核通过；kind 目前只记录用途，
// 校验严格度在各函数的 kind 参数中收紧（decision 下更严），B3 接入时按此接线。
//
// 动作名、输入输出与版本（B1 只约定接口，实际识别与变更后重放交 B3）：
//   输入  payload = { schemaVersion:1, stage:'title'|'body', results:[...] }
//   动作  validateResult（单条）/ validateBatch（整批，可带 expected）/ compareToExpected（标注核对）
//   版本  schemaVersion 固定 1；输入版本变化须开新批次，不沿用旧结果。
//   免费路径  模型关闭时不读密钥、不查余额、不发请求；本模块纯离线，与模型开关无关。

// ── 1. 协议常量 ──────────────────────────────────────────────────────
export const SCHEMA_VERSION = 1
export const STAGES = ['title', 'body']
export const RESULT_TYPES = ['collab', 'licensing', 'rumor', 'non_collab', 'uncertain']
export const ROLES = ['brand', 'ip', 'character', 'organization', 'unknown']
export const ANNOUNCEMENTS = ['claimed', 'reported', 'unconfirmed', 'withdrawn', 'unknown']
export const BODY_LIMIT = 20000
export const MARKETS = ['cn', 'overseas', 'unknown', 'mixed']
export const EVENT_KINDS = ['announce', 'reservation', 'presale', 'sale', 'end', 'shipment']
export const OBJECT_KINDS = ['model', 'program', 'decision']

// 各阶段允许的字段白名单。未知字段会被记录（不静默丢弃）。
// body 阶段支持 fragmentId：一篇正文可拆多场，docId 相同、fragmentId 不同即不同场。
const TITLE_FIELDS = ['docId', 'type', 'participants', 'announcement', 'market', 'needsBody', 'missing']
const BODY_FIELDS = ['docId', 'fragmentId', 'type', 'participants', 'contextParties', 'publisherRelation', 'announcement', 'issuer', 'theme', 'wave',
  'market', 'marketEvidence', 'events', 'products', 'conflicts', 'missing']
const PARTICIPANT_FIELDS = ['name', 'role', 'refs']
const EVENT_FIELDS = ['kind', 'date', 'raw', 'scope', 'refs']
const PRODUCT_FIELDS = ['name', 'priceText', 'method', 'channel', 'limits', 'refs']

// 长度与数量上限（防膨胀、防越界）。
export const LIMITS = {
  docId: 64, name: 80, raw: 120, scope: 120, priceText: 60, themeText: 80,
  participants: 6, refs: 8, events: 20, products: 20, limits: 12, missing: 20, results: 200,
}

// ── 2. 基础校验原语 ──────────────────────────────────────────────────
const isStr = (s, max) => typeof s === 'string' && !!s.trim() && s.length <= max
const isInt = n => Number.isSafeInteger(n) && n >= 1
const err = (path, code, message) => ({ path, code, message })

// 标题阶段 refs 指向标题行 0；正文阶段 refs 从 1 起指向原句。
function checkRefs(refs, path, { stage, sentenceCount }) {
  if (!Array.isArray(refs) || refs.length === 0 || refs.length > LIMITS.refs)
    return [err(path, 'refs', '证据编号须为非空数组且不超过 ' + LIMITS.refs + ' 条')]
  const out = []
  if (stage === 'title') {
    for (const r of refs) if (r !== 0) out.push(err(path, 'refs', '标题阶段证据编号只能是 0（标题行）'))
  } else {
    for (const r of refs) {
      if (!isInt(r)) out.push(err(path, 'refs', '正文证据编号须为正整数'))
      else if (sentenceCount != null && r > sentenceCount)
        out.push(err(path, 'refs', `证据编号 ${r} 越界（本篇正文仅 ${sentenceCount} 句）`))
    }
  }
  return out
}

// ── 3. 单条结果校验 ──────────────────────────────────────────────────
// opts: { stage, kind, sentenceCount, hasBody }
export function validateResult(result, { stage = 'title', kind = 'model', sentenceCount = null, hasBody = true } = {}) {
  const errors = []
  if (!result || typeof result !== 'object' || Array.isArray(result))
    return { ok: false, errors: [err('$', 'shape', '结果须为对象')], result: null }

  const fields = stage === 'title' ? TITLE_FIELDS : BODY_FIELDS
  for (const k of Object.keys(result)) if (!fields.includes(k))
    errors.push(err('$.' + k, 'unknownField', '未知字段 ' + k))

  const { docId } = result
  if (!isStr(docId, LIMITS.docId)) errors.push(err('$.docId', 'docId', 'docId 须为非空字符串'))
  if (!RESULT_TYPES.includes(result.type)) errors.push(err('$.type', 'enum', 'type 须为 ' + RESULT_TYPES.join('/')))

  // participants：数组，允许空（rumor/non_collab），role 枚举。
  const participants = result.participants
  if (!Array.isArray(participants) || participants.length > LIMITS.participants)
    errors.push(err('$.participants', 'array', 'participants 须为数组且不超过 ' + LIMITS.participants + ' 方'))
  else {
    const seen = new Set()
    participants.forEach((p, i) => {
      const path = `$.participants[${i}]`
      if (!p || typeof p !== 'object') { errors.push(err(path, 'shape', '参与方须为对象')); return }
      for (const k of Object.keys(p)) if (!PARTICIPANT_FIELDS.includes(k)) errors.push(err(path + '.' + k, 'unknownField', '未知字段'))
      if (!isStr(p.name, LIMITS.name)) errors.push(err(path + '.name', 'name', '参与方名称须为非空字符串'))
      if (!ROLES.includes(p.role)) errors.push(err(path + '.role', 'enum', 'role 须为 ' + ROLES.join('/')))
      if (p.refs !== undefined) errors.push(...checkRefs(p.refs, path + '.refs', { stage, sentenceCount }))
      const key = (p.name || '') + '|' + p.role
      if (key !== '|') { if (seen.has(key)) errors.push(err(path, 'duplicate', '重复参与方 ' + p.name)); seen.add(key) }
    })
  }

  if (stage === 'body' && result.contextParties !== undefined) {
    const names = new Set(Array.isArray(participants) ? participants.map(p => p?.name) : [])
    if (!Array.isArray(result.contextParties) || result.contextParties.length > 20)
      errors.push(err('$.contextParties', 'array', '附属实体须为数组且不超过 20 项'))
    else result.contextParties.forEach((p, i) => {
      const path = '$.contextParties[' + i + ']'
      if (!isStr(p?.name, LIMITS.name) || !['character', 'organization', 'product_line', 'spokesperson', 'creator'].includes(p.role) ||
          Object.keys(p).some(k => !PARTICIPANT_FIELDS.includes(k)) || names.has(p.name)) {
        errors.push(err(path, 'shape', '附属实体名称、分类无效或与其他实体重复'))
        return
      }
      names.add(p.name)
      errors.push(...checkRefs(p.refs, path + '.refs', { stage, sentenceCount }))
    })
  }

  if (!ANNOUNCEMENTS.includes(result.announcement))
    errors.push(err('$.announcement', 'enum', 'announcement 须为 ' + ANNOUNCEMENTS.join('/')))
  if (!MARKETS.includes(result.market))
    errors.push(err('$.market', 'enum', 'market 须为 ' + MARKETS.join('/')))

  if (stage === 'title' && result.needsBody !== undefined && typeof result.needsBody !== 'boolean')
    errors.push(err('$.needsBody', 'type', 'needsBody 须为布尔值'))

  // A03：collab 只认出一方时必须标待补正文，不能靠改 needsBody=false 绕过补正文。
  // 先确认参与方元素与 missing 数组均可用，再做单方业务判断，避免 null.role / 非数组 missing
  // 抛异常中断整批（单篇异常只隔离该篇，其余篇继续）。
  const participantsValid = Array.isArray(participants) && participants.every(p => p && typeof p === 'object')
  const missingArr = Array.isArray(result.missing) ? result.missing : []
  if (stage === 'title' && result.type === 'collab' && participantsValid && participants.length < 2) {
    if (result.needsBody !== true)
      errors.push(err('$.needsBody', 'semantic', 'collab 只认出一方时必须 needsBody=true（需补正文）'))
    const roles = participants.map(p => p.role)
    if (!roles.includes('brand') && !missingArr.includes('brand'))
      errors.push(err('$.missing', 'semantic', 'collab 缺 brand 方，missing 须标出 brand'))
    if (!roles.includes('ip') && !missingArr.some(m => m === 'ip' || m === 'second_party'))
      errors.push(err('$.missing', 'semantic', 'collab 缺 ip/第二方，missing 须标出'))
  }

  if (result.missing !== undefined) {
    if (!Array.isArray(result.missing) || result.missing.length > LIMITS.missing ||
        result.missing.some(m => typeof m !== 'string'))
      errors.push(err('$.missing', 'array', 'missing 须为字符串数组'))
  }

  // 正文阶段专属字段。
  if (stage === 'body') {
    if (result.publisherRelation!=null) {
      const p=result.publisherRelation
      if (!isStr(p.owner,LIMITS.name) || !isStr(p.subject,LIMITS.name) ||
          !['owned_ip','sub_brand'].includes(p.kind) || Object.keys(p).some(k=>!['owner','subject','kind','refs'].includes(k)))
        errors.push(err('$.publisherRelation','shape','须明确所属主体、旗下 IP 或子品牌'))
      else errors.push(...checkRefs(p.refs,'$.publisherRelation.refs',{stage,sentenceCount}))
    }
    // issuer：发布主体，须有 name，refs 越界要拦。
    if (result.issuer !== undefined && result.issuer !== null) {
      if (typeof result.issuer !== 'object' || !isStr(result.issuer.name, LIMITS.name))
        errors.push(err('$.issuer', 'shape', 'issuer 须为 {name, refs}'))
      else if (result.issuer.refs !== undefined)
        errors.push(...checkRefs(result.issuer.refs, '$.issuer.refs', { stage, sentenceCount }))
    }
    if (result.theme !== undefined && result.theme !== null) {
      const t = result.theme
      if (typeof t !== 'object' || !isStr(t.text, LIMITS.themeText)) errors.push(err('$.theme', 'shape', 'theme 须为 {text, refs}'))
      else if (t.refs !== undefined) errors.push(...checkRefs(t.refs, '$.theme.refs', { stage, sentenceCount }))
    }
    if (result.wave !== undefined && result.wave !== null && !isStr(result.wave, LIMITS.name))
      errors.push(err('$.wave', 'type', 'wave 须为字符串或 null'))
    if (result.marketEvidence !== undefined && !Array.isArray(result.marketEvidence))
      errors.push(err('$.marketEvidence', 'array', 'marketEvidence 须为数组'))
    else if (Array.isArray(result.marketEvidence)) result.marketEvidence.forEach((m, i) => {
      const path = `$.marketEvidence[${i}]`
      if (m === null || m === undefined || typeof m !== 'object' || !isStr(m.scope, LIMITS.scope)) {
        errors.push(err(path, 'shape', 'marketEvidence 须为含 scope 的对象')); return
      }
      if (m.refs !== undefined) errors.push(...checkRefs(m.refs, path + '.refs', { stage, sentenceCount }))
    })

    // events：区分 announce/reservation/presale/sale/end/shipment。
    if (result.events !== undefined) {
      if (!Array.isArray(result.events) || result.events.length > LIMITS.events)
        errors.push(err('$.events', 'array', 'events 须为数组且不超过 ' + LIMITS.events + ' 项'))
      else result.events.forEach((e, i) => {
        const path = `$.events[${i}]`
        if (e === null || e === undefined || typeof e !== 'object') { errors.push(err(path, 'shape', '事件须为对象')); return }
        for (const k of Object.keys(e)) if (!EVENT_FIELDS.includes(k)) errors.push(err(path + '.' + k, 'unknownField', '未知字段'))
        if (!EVENT_KINDS.includes(e.kind)) errors.push(err(path + '.kind', 'enum', 'kind 须为 ' + EVENT_KINDS.join('/')))
        if (e.raw !== undefined && !isStr(e.raw, LIMITS.raw)) errors.push(err(path + '.raw', 'raw', 'raw 须为原始日期字符串'))
        if (e.date !== undefined && e.date !== null && !isStr(e.date, 10)) errors.push(err(path + '.date', 'date', 'date 须为 YYYY-MM-DD 或 null'))
        if (e.refs !== undefined) errors.push(...checkRefs(e.refs, path + '.refs', { stage, sentenceCount }))
        // A05：预计/模糊日期只留 raw，date 必须为空。
        if (e.date != null && e.raw && /预计|约|初|计划|有望|或将|暂定|待定/.test(e.raw))
          errors.push(err(path + '.date', 'semantic', '模糊日期（预计/约/初等）只能保留 raw，date 须为 null'))
      })
    }

    // products：name 必有；priceText 允许 null（未知价格）；赠品/非卖不生成单卖价。
    if (result.products !== undefined) {
      if (!Array.isArray(result.products) || result.products.length > LIMITS.products)
        errors.push(err('$.products', 'array', 'products 须为数组且不超过 ' + LIMITS.products + ' 项'))
      else result.products.forEach((p, i) => {
        const path = `$.products[${i}]`
        if (p === null || p === undefined || typeof p !== 'object') { errors.push(err(path, 'shape', '商品须为对象')); return }
        for (const k of Object.keys(p)) if (!PRODUCT_FIELDS.includes(k)) errors.push(err(path + '.' + k, 'unknownField', '未知字段'))
        if (!isStr(p.name, LIMITS.name)) errors.push(err(path + '.name', 'name', '商品名须为非空字符串'))
        // priceText：string（非空）/ null / '' / undefined 均可，其他类型报错。
        if (p.priceText !== undefined && p.priceText !== null && p.priceText !== '' && !isStr(p.priceText, LIMITS.priceText))
          errors.push(err(path + '.priceText', 'priceText', 'priceText 须为字符串或 null'))
        if (p.method !== undefined && !isStr(p.method, LIMITS.scope)) errors.push(err(path + '.method', 'method', 'method 须为字符串'))
        if (p.channel !== undefined && !isStr(p.channel, LIMITS.scope)) errors.push(err(path + '.channel', 'channel', 'channel 须为字符串'))
        if (p.limits !== undefined) {
          if (!Array.isArray(p.limits) || p.limits.length > LIMITS.limits || p.limits.some(l => typeof l !== 'string'))
            errors.push(err(path + '.limits', 'array', 'limits 须为字符串数组'))
        }
        if (p.refs !== undefined) errors.push(...checkRefs(p.refs, path + '.refs', { stage, sentenceCount }))
        else errors.push(err(path + '.refs', 'refs', '商品须绑定证据编号（原文/海报）'))
        // A05：赠品/非卖品不得带单卖价。
        if (p.priceText && p.method && /赠|非卖|免费|兑换|抽选|抽奖/.test(p.method))
          errors.push(err(path + '.priceText', 'semantic', '赠品/非卖品不得生成单卖价'))
      })
    }

    if (result.conflicts !== undefined && !Array.isArray(result.conflicts))
      errors.push(err('$.conflicts', 'array', 'conflicts 须为数组'))
  }

  return { ok: errors.length === 0, errors, result: errors.length === 0 ? result : null }
}

// ── 4. 整批校验（重号、错号、漏号、冒名，隔离受影响项） ───────────────
// payload: { schemaVersion, stage, results }
// opts: { kind, context, expected }
//   context: { docId -> { url, version, sentenceCount, hasBody } }
//   expected: { docId -> 预期 result }（可选）。提供后做漏号/错号/冒名核对。
// 去重键：title 阶段 = docId；body 阶段 = docId + fragmentId（一篇多场各自可追溯）。
// 重号：同一去重键的 result 全部拒绝，不保留任何一个到 valid。
export function validateBatch(payload, { kind = 'model', context = {}, expected } = {}) {
  const errors = []
  if (!payload || typeof payload !== 'object' || Array.isArray(payload))
    return { ok: false, valid: [], rejected: [], missing: [], extra: [], errors: [err('$', 'shape', '整包须为对象')] }
  if (payload.schemaVersion !== SCHEMA_VERSION)
    errors.push(err('$.schemaVersion', 'version', 'schemaVersion 须为 ' + SCHEMA_VERSION))
  if (!STAGES.includes(payload.stage))
    errors.push(err('$.stage', 'enum', 'stage 须为 ' + STAGES.join('/')))
  if (!Array.isArray(payload.results) || payload.results.length > LIMITS.results)
    errors.push(err('$.results', 'array', 'results 须为数组且不超过 ' + LIMITS.results + ' 条'))
  if (errors.length) return { ok: false, valid: [], rejected: [], missing: [], extra: [], errors }

  const stage = payload.stage
  const keyOf = r => stage === 'body' ? (r?.docId ?? '') + '#' + (r?.fragmentId ?? '') : (r?.docId ?? '')
  // 先标记重复键：同键 result 全部进 rejected，不保留任何一个。
  const counts = new Map()
  for (const r of payload.results) { const k = keyOf(r); counts.set(k, (counts.get(k) ?? 0) + 1) }

  const valid = [], rejected = [], missing = [], extra = []
  const seenExpected = new Set()
  payload.results.forEach((r, i) => {
    const docId = r?.docId
    const key = keyOf(r)
    if (docId != null && counts.get(key) > 1) {
      rejected.push({ docId, index: i, errors: [err(`$.results[${i}].docId`, 'duplicate', '重复 ' + (stage === 'body' ? 'docId+fragmentId' : 'docId') + '：' + key)] })
      return
    }
    const src = context[docId]
    const res = validateResult(r, { stage, kind, sentenceCount: src?.sentenceCount ?? null, hasBody: src?.hasBody ?? true })
    if (!res.ok) { rejected.push({ docId: docId ?? null, index: i, errors: res.errors }); return }
    // 预期核对：错号 + 冒名。
    if (expected) {
      if (docId == null || !Object.hasOwn(expected, docId)) {
        rejected.push({ docId: docId ?? null, index: i, errors: [err(`$.results[${i}].docId`, 'extra', 'docId 不在预期集合：' + docId)] })
        extra.push(docId)
        return
      }
      const diff = diffResult(r, expected[docId])
      if (diff.length) {
        rejected.push({ docId, index: i, errors: diff.map(d => err('$.results[' + i + ']', 'mismatch', d.field + ' 与预期不符')) })
        return
      }
      seenExpected.add(docId)
    }
    valid.push(r)
  })

  if (expected) {
    for (const docId of Object.keys(expected)) {
      if (expected[docId]?.docId == null) continue // 跳过 note 等元字段
      if (!seenExpected.has(docId)) missing.push(docId)
    }
  }

  const ok = rejected.length === 0 && (expected ? missing.length === 0 && extra.length === 0 : true)
  return { ok, valid, rejected, missing, extra, errors }
}

// ── 5. docId → URL/版本/原句关联（区分「本来没有正文」与「片段丢失」）──
export function resolveRefs(result, sources) {
  const src = sources[result.docId]
  if (!src) return { docId: result.docId, status: 'no_source', reason: 'docId 无对应来源（本来就没有正文）' }
  if (src.hasBody === false) return { docId: result.docId, status: 'no_body', reason: '该篇本来就没有正文' }
  const refs = collectRefs(result)
  const max = src.sentenceCount ?? 0
  const outOfRange = refs.filter(r => r > max)
  if (outOfRange.length)
    return { docId: result.docId, status: 'fragment_missing', reason: `声明引用的片段丢失（编号 ${outOfRange.join(',')} 超过正文 ${max} 句）`, refs: outOfRange }
  return { docId: result.docId, status: 'ok', url: src.url, version: src.version, refs }
}
function collectRefs(result) {
  const out = []
  const grab = x => { if (Array.isArray(x)) x.forEach(grab); else if (x && typeof x === 'object') Object.entries(x).forEach(([k, v]) => { if (k === 'refs' && Array.isArray(v)) out.push(...v); else grab(v) }) }
  grab(result)
  return [...new Set(out)]
}

// ── 6. 片段与快照完整性（A04：错挂、缺失、重复、缺 ID） ──────────────
// items: 报告片段数组 [{docId, fragment, refIndex}]
// expectedDocIds: 期望有片段的 docId 列表（独立标注）
// participantsByDocId: { docId -> [参与方名] }（错挂检测：片段须含对应参与方名）
export function validateFragments(items, expectedDocIds, participantsByDocId = {}) {
  const errors = []
  const seen = new Set()
  for (const [i, item] of items.entries()) {
    const path = `fragments[${i}]`
    if (!item || typeof item !== 'object') { errors.push(err(path, 'shape', '片段须为对象')); continue }
    if (!isStr(item.docId, LIMITS.docId)) { errors.push(err(path + '.docId', 'docId', '片段缺 docId')); continue }
    if (seen.has(item.docId)) errors.push(err(path + '.docId', 'duplicate', '重复片段 docId ' + item.docId))
    seen.add(item.docId)
    if (!expectedDocIds.includes(item.docId)) errors.push(err(path + '.docId', 'extra', '片段 docId 不在预期：' + item.docId))
    const names = participantsByDocId[item.docId]
    if (names && names.length && item.fragment) {
      if (!names.some(n => (item.fragment || '').includes(n)))
        errors.push(err(path + '.fragment', 'mismatched', '片段内容与 docId ' + item.docId + ' 的参与方不符（错挂）'))
    }
  }
  for (const docId of expectedDocIds) if (!seen.has(docId)) errors.push(err('fragments', 'missing', '缺失片段 docId ' + docId))
  return { ok: errors.length === 0, errors }
}

// rows: 快照行 [{docId, kind, id}]
// expectedIds: 期望的存量 ID 列表（独立标注）
export function validateSnapshot(rows, expectedIds) {
  const errors = []
  const seen = new Set()
  for (const [i, row] of rows.entries()) {
    if (!row || typeof row !== 'object' || row.id == null)
      errors.push(err(`rows[${i}]`, 'missing_id', '快照行缺 id'))
    else {
      if (seen.has(row.id)) errors.push(err(`rows[${i}]`, 'duplicate_id', '重复快照 id ' + row.id))
      seen.add(row.id)
    }
  }
  for (const id of expectedIds) if (!seen.has(id)) errors.push(err('rows', 'missing_id', '缺失存量 id ' + id))
  return { ok: errors.length === 0, errors }
}

// ── 7. 新旧 facts 适配 ────────────────────────────────────────────────
// 旧 facts：数组 [type,subject,amount,refs]（3/4 元素）或对象 {type,subject,amount,refs,evidence,warning}。
function toRow(f) {
  if (Array.isArray(f)) {
    if (f.length >= 4) return { type: f[0], subject: f[1], amount: f[2], refs: f[3], evidence: null }
    if (f.length === 3) return { type: f[0], subject: f[1], amount: '', refs: f[2], evidence: null }
    return { type: f[0], subject: f[1], amount: '', refs: [], evidence: null }
  }
  return { type: f?.type, subject: f?.subject, amount: f?.amount ?? '', refs: f?.refs ?? [], evidence: f?.evidence ?? null }
}
const refsOverlap = (a, b) => (a ?? []).some(r => (b ?? []).includes(r))

// 旧 facts → 新协议 products。挂接用「同名且 refs 有交集」，避免赠品与另售串价。
export function factsToProducts(facts) {
  const products = []
  for (const f of facts) {
    const { type, subject, amount, refs } = toRow(f)
    if (!type || !subject) continue
    if (type === '商品' || type === '款式') {
      products.push({ name: subject, refs })
    } else if (/价$/.test(type)) {
      // 单卖价不得挂到赠品/非卖品：同句赠品与另售同名时，价格独立保留，避免串价。
      const match = products.find(p => p.name === subject && refsOverlap(p.refs, refs) &&
        !/赠|非卖|免费|兑换|抽选|抽奖/.test(p.method ?? ''))
      if (match) match.priceText = amount || null
      else products.push({ name: subject, priceText: amount || null, refs })
    } else if (type === '渠道') {
      const match = products.find(p => refsOverlap(p.refs, refs) && !/赠|抽|兑换/.test(p.method ?? ''))
      if (match) match.channel = subject
      else products.push({ name: subject, channel: subject, refs })
    } else if (type === '限制') {
      const match = products.find(p => refsOverlap(p.refs, refs))
      if (match) (match.limits ??= []).push(subject)
      else products.push({ name: subject, refs })
    } else if (type === '赠品' || type === '加价购' || type === '抽选' || type === '兑换') {
      products.push({ name: subject, method: type, refs })
    }
  }
  return products
}

// 从原文/证据判断事件动作。先看 subject（raw），再看 evidence；裸日期无动作 → null（待核）。
function eventKindFrom(raw, evidenceText) {
  const s = raw || ''
  if (/预售|预订|预约|预定|先行/.test(s)) return 'presale'
  if (/发货|配送|寄送|到货/.test(s)) return 'shipment'
  if (/开售|发售|开卖|上市|上架|售卖/.test(s)) return 'sale'
  if (/结束|截止|终止/.test(s)) return 'end'
  if (/官宣|宣布|公布|公开/.test(s)) return 'announce'
  const ev = evidenceText || ''
  if (/预售|预订|预约|预定|先行/.test(ev)) return 'presale'
  if (/发货|配送|寄送|到货/.test(ev)) return 'shipment'
  if (/开售|发售|开卖|上市|上架|售卖/.test(ev)) return 'sale'
  if (/结束|截止|终止/.test(ev)) return 'end'
  if (/官宣|宣布|公布|公开/.test(ev)) return 'announce'
  return null
}

// 旧 facts → 新协议 events。依据不足（裸日期无动作）时 kind=null 待核，不臆造开售。
export function factsToEvents(facts, lines) {
  const events = []
  for (const f of facts) {
    const { type, subject, refs, evidence } = toRow(f)
    if (type !== '时间') continue
    const raw = subject
    const evidenceText = evidence ? evidence.join('') : (lines && refs ? refs.map(r => lines[r - 1] ?? '').join('') : '')
    const m = raw.match(/(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})日?/)
    const date = m ? `${m[1]}-${String(m[2]).padStart(2, '0')}-${String(m[3]).padStart(2, '0')}` : null
    events.push({ kind: eventKindFrom(raw, evidenceText), date, raw, refs })
  }
  return events
}

// 新协议 → 旧 facts。保留 method（赠品/加价购等）与原文 raw，保证往返不改含义。
// 时间的动作词不在此臆造：raw 保留原文，往返时由 factsToEvents 读证据判断 kind。
export function resultToFacts(result) {
  const facts = []
  for (const p of result?.products ?? []) {
    const method = ['赠品', '加价购', '抽选', '兑换'].includes(p.method) ? p.method : null
    if (method) facts.push([method, p.name, '', p.refs ?? []])
    else facts.push(['商品', p.name, '', p.refs ?? []])
    if (p.priceText) facts.push(['单品价', p.name, p.priceText, p.refs ?? []])
    if (p.channel) facts.push(['渠道', p.channel, '', p.refs ?? []])
    for (const l of p.limits ?? []) facts.push(['限制', l, '', p.refs ?? []])
  }
  for (const e of result?.events ?? []) {
    facts.push(['时间', e.raw || e.date || '', '', e.refs ?? []])
  }
  return facts
}

// ── 8. 与独立标注核对（正序/逆序） ────────────────────────────────────
// expected 可能混有 note 等元字段，只取含 docId 的 result 条目。
// 输入 results 若含重复 docId，明确失败（不后值覆盖）。
export function compareToExpected(results, expected) {
  const gotKeys = results.map(r => r?.docId)
  const dup = gotKeys.filter((k, i) => gotKeys.indexOf(k) !== i)
  const want = new Map(Object.entries(expected).filter(([, v]) => v && typeof v === 'object' && v.docId != null))
  const got = new Map(results.map(r => [r.docId, r]))
  const missing = [...want.keys()].filter(d => !got.has(d))
  const extra = [...got.keys()].filter(d => !want.has(d))
  const mismatches = []
  for (const [docId, exp] of want) {
    const g = got.get(docId)
    if (!g) continue
    const diff = diffResult(g, exp)
    if (diff.length) mismatches.push({ docId, diff })
  }
  const ok = dup.length === 0 && missing.length === 0 && extra.length === 0 && mismatches.length === 0
  return { ok, duplicates: dup, missing, extra, mismatches }
}

// 逐字段比对（只比较协议字段）。
function diffResult(got, exp) {
  const out = []
  for (const k of ['type', 'announcement', 'market', 'needsBody']) {
    if (exp[k] !== undefined && got[k] !== exp[k]) out.push({ field: k, got: got[k], expected: exp[k] })
  }
  if (exp.participants !== undefined) {
    const g = (got.participants ?? []).map(p => p.name).sort().join('|')
    const e = exp.participants.map(p => p.name).sort().join('|')
    if (g !== e) out.push({ field: 'participants', got: g, expected: e })
    const gr = (got.participants ?? []).map(p => p.name + ':' + p.role).sort().join('|')
    const er = exp.participants.map(p => p.name + ':' + p.role).sort().join('|')
    if (gr !== er) out.push({ field: 'participantRoles', got: gr, expected: er })
  }
  return out
}
