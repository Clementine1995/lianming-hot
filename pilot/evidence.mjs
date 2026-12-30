// B4 · 证据核验层。把 B3 提取的候选事实接入真实证据核验、准入、冻结和重算流程。
// 纯函数模块：不读磁盘、不访问网络、不碰云库、不付费。所有函数可离线重放。
//
// 职责边界（PRD v1.4 B4）：
//   DeepSeek 负责理解（参与方角色、官宣/传闻/否认语义、市场与适用范围、日期归属、
//   否定/取消/改期、商品价格渠道限制），程序负责验证与执行。
//   本模块只做程序可复跑的核验，不增加语义正则或关键词词表来替代模型的自然语言理解。
//   日期归属、否定关系、改期关系、市场推断一律沿用 B3 结构化结果，这里不重复裁决。
//
//   - 发布主体：区分品牌、版权方、已授权主体、明确转述媒体、渠道、转载与线索账号（A14）。
//   - 同场与分场：依据共同企划证据（主题、波次、市场）判同场/分场/待比（A13）。
//   - 逐字段核验结论：由准入器（admission.mjs 的 evaluate）给出，本模块只把它投影成
//     与准入一致的逐场/逐节点状态，供冻结与重算核对，不独立做第二次语义裁决（A16）。

import {asActivity,matchActivity} from './match-activity.mjs'

const norm = s => String(s ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')

// ──────────────────────────────────────────────────────────────────────
// A14 · 发布主体真实性
// ──────────────────────────────────────────────────────────────────────

// 发布主体角色。brand/copyright 有完整认证时可作一手依据；media 只能作为明确转述媒体
// （基础报道），channel/lead 须另核原帖身份与本场合作关系。
export const PUBLISHER_ROLES = ['brand', 'copyright', 'authorized', 'media', 'channel', 'repost', 'lead', 'unknown']

// 公司全名 / 官方标识：有核验依据才把线索账号升级为品牌一手来源。
const COMPANY = /(?:有限责任公司|股份有限公司|有限公司|集团|股份公司|公司|厂|研究院|院|社)$/
const OFFICIAL_MARK = /官方|官微|官方微博|微博$/

/** 账号配置的静态核验：数字 ID、认证、运营主体、授权范围（role）。 */
export function verifyAccount(account) {
  if (!account) return { ok: false, issues: ['无账号信息'], role: 'unknown' }
  const issues = []
  const { id, name, cert, brand, role } = account
  if (typeof id !== 'string' || !/^\d{6,12}$/.test(id)) issues.push('账号数字 ID 缺失或格式异常')
  if (typeof name !== 'string' || !name.trim() || name.length > 60) issues.push('账号名称缺失或异常')
  if (typeof cert !== 'string' || !cert.trim() || cert.length > 80) issues.push('缺少认证主体或认证异常')
  if (typeof brand !== 'string' || !brand.trim()) issues.push('缺少品牌')
  if (role !== undefined && !PUBLISHER_ROLES.includes(role)) issues.push('未知授权角色 ' + role)
  return { ok: issues.length === 0, issues, role: role ?? 'unknown', account }
}

// 平台适配器负责核读页面。这里只比对同一来源的主页、原帖和配置，不解析平台网址或图标。
export function verifiedAuthor(account,post) {
  const proof=post?.identity
  return !!(verifyAccount(account).ok && account.platform && account.platform===proof?.platform &&
    account.sourceId && post.sourceId===account.sourceId && proof.url===post.url &&
    proof.digest && proof.digest===post.mediaDigest &&
    [proof.profile,proof.author].every(p=>p?.enterprise===true && p.id===account.id &&
      p.name===account.name && p.cert===account.cert))
}

/**
 * 分类发布主体：区分品牌、版权方、已授权主体、明确转述媒体、渠道、转载与线索账号。
 * 返回 { role, verified, basis, reason }。
 *   verified=true 表示可作为一手官宣依据（可建档）；否则只保留线索或另核主体。
 * 同名个人号、冒用、转载不升级；渠道价不能代替官方发售依据。
 *
 * 只有同时满足「账号静态核验通过（数字 ID/名称/认证/品牌齐全）」+「认证主体与品牌对应」+
 * 「公司全名或官方标识」才可作一手来源。无关公司名称、非数字 ID 不得误通过。
 */
export function classifyPublisher(account, { roleHint, post } = {}) {
  if (!account) return { role: 'unknown', verified: false, basis: [], reason: '无账号信息' }
  const check = verifyAccount(account)
  const role = roleHint ?? account.role ?? 'lead'
  const cert = (account.cert ?? '').trim()
  const brand = (account.brand ?? '').trim()
  const isCompany = COMPANY.test(cert)
  const isOfficial = OFFICIAL_MARK.test(cert)
  const brandMatchesCert = norm(brand).length >= 2 && norm(cert).includes(norm(brand))
  const basis = []
  if (/^\d{6,12}$/.test(account.id ?? '')) basis.push('数字ID:' + account.id)
  if (isCompany) basis.push('公司全名:' + cert)
  if (isOfficial) basis.push('官方标识:' + cert)

  if (post && !verifiedAuthor(account,post)) return {role,verified:false,basis,reason:'主页与原帖身份未核实'}
  if (post && ['lead','brand','channel'].includes(role)) {
    const matches=value=>['','中国','官微','官方微博','中国官方微博'].some(s=>norm(value)===norm(brand+s))
    if (norm(brand).length>=2 && matches(account.name) &&
        (matches(cert) || account.operator===cert && isCompany ||
         role==='channel' && brandMatchesCert && COMPANY.test(cert.replace(/官方微博$|官微$/,'')))) {
      basis.push('主页与原帖企业认证、作者及主体一致')
      return {role,verified:true,basis,reason:''}
    }
  }
  switch (role) {
    case 'brand':
      // 品牌官方账号：认证主体必须与品牌对应，且账号静态信息全部通过核验。
      if (!check.ok)
        return { role, verified: false, basis, reason: '账号数字 ID、名称、认证或品牌未通过核验' }
      if (!brandMatchesCert)
        return { role, verified: false, basis, reason: '认证主体与品牌不对应' }
      if (!(isCompany || isOfficial))
        return { role, verified: false, basis, reason: '认证非公司全名或官方标识' }
      return { role, verified: true, basis, reason: '' }
    case 'copyright':
      return {
        role, verified: check.ok && isCompany && brandMatchesCert, basis,
        reason: check.ok && isCompany && brandMatchesCert ? '' : '版权方认证主体未核实',
      }
    case 'authorized':
      // 已授权主体需额外授权范围证据，账号自报不算。
      return { role, verified: false, basis, reason: '已授权主体须另核授权范围' }
    case 'media':
      // 明确转述媒体：只能作为基础报道，不能自证官宣。
      return { role, verified: false, basis, reason: '媒体转述，须指向本次官方发布或商品动作' }
    case 'channel':
      return { role, verified: false, basis, reason: '渠道上新，须补品牌或版权方依据' }
    case 'repost':
      return { role, verified: false, basis, reason: '转载，须追溯独立原文' }
    case 'lead':
    default:
      // 线索账号：即使同名也保留线索，不升级。冒用、同名个人号、未核实认证都落在这里。
      return { role: 'lead', verified: false, basis, reason: '线索账号，须另核发布主体' }
  }
}

/**
 * 信源等级调整：只有角色分类给出 verified=true 的账号，才允许把来源当作一手品牌来源；
 * 否则维持线索等级。返回 { tier, role, basis, reason }。
 */
export function publisherTier(account) {
  const c = classifyPublisher(account)
  if (c.verified) return { tier: 'brand', ...c }
  if (c.role === 'channel') return { tier: 'channel', ...c }
  return { tier: 'lead', ...c }
}

// ──────────────────────────────────────────────────────────────────────
// A13 · 同场与分场
// ──────────────────────────────────────────────────────────────────────

// 证据报告和实际合并调用同一判定；只有写入计划能进一步结合历史实体与来源。
export function judgeSameField(a,b) {
  if ([a,b].some(s=>new Set(s?.participants?.map(p=>norm(p.name))).size<2))
    return {decision:'pending',reason:'参与方不完整，待补证'}
  const unit=scene=>({scene,date:scene.date,parties:scene.participants})
  const result=matchActivity(unit(a),asActivity(unit(b)))
  const decision=({ambiguous:'pending',unrelated:'distinct'})[result.decision]??result.decision
  return {decision,reason:result.reason,evidence:result.hit}
}

// ──────────────────────────────────────────────────────────────────────
// A16 · 逐字段核验结论（派生自准入决策，不独立做语义裁决）
// ──────────────────────────────────────────────────────────────────────

/**
 * 把准入器（admission.mjs evaluate）给出的单一结论投影成逐场、逐节点的核验状态。
 * 准入是唯一事实源：已核实的日期 = base.start_date / base.end_date，其余日期一律待核。
 * 这样保证「准入拒绝某日期」时，核验报告绝不把同一日期标为已核实。
 *
 * candidate：B3 单篇识别结果（{ url, status, results/partial, reason, ... }）。
 * admission：qualify 产出的 { items:[{base}], skipped:[{url,reason}] }。
 */
export function deriveVerification(candidate, admission) {
  const url = candidate?.url
  const scenes = candidate?.results ?? candidate?.partial ?? []
  if (!scenes.length) return { url, status: 'pending', scenes: [], reasons: ['无已核场次'] }
  const fragmentId=candidate.sections?scenes[0].fragmentId:undefined
  const entry = admission?.items?.find(x => (x.sourceUrl??x.base?.url) === url && x.fragmentId===fragmentId)
  const skip = admission?.skipped?.find(x => x.url === url && x.fragmentId===fragmentId)
  const base = entry?.base
  const startScope = entry?.startScope
  const endScope = entry?.endScope
  const partialFailed = candidate?.status === 'failed'
  const per = scenes.map(s => {
    const invalid = s.type === 'non_collab' || s.announcement === 'withdrawn'
    // 只有已确认的合作类型（collab/licensing）且宣布语义为 claimed/reported 才具备「可核」资格。
    // rumor/uncertain/unconfirmed/unknown 一律不能标 valid，避免传闻污染历史已确认事实。
    const confirmable = (s.type === 'collab' || s.type === 'licensing') &&
      (s.announcement === 'claimed' || s.announcement === 'reported')
    // 场次状态：invalid（非合作/撤回）> pending（传闻/未确认/缺准入记录/拒绝/部分失败）> valid（准入接受）。
    // 关键：没有准入记录（entry）也没有拒绝记录（skip）时，不能因为「没出现在 skipped」就默认 valid。
    // 存量改稿仍待核、或本批未进入准入的候选，一律待核。
    const sceneStatus = invalid ? 'invalid'
      : !confirmable ? 'pending'
      : (!entry && !skip) ? 'pending'
      : (skip || partialFailed) ? 'pending'
      : 'valid'
    // 逐节点：只有准入器确认的「动作 + 日期 + 商品 scope」才 valid，其余一律待核，不共享结论。
    //   - sale 命中 base.start_date 且 scope 与核验材料一致 → valid（该商品开售已独立核实）
    //   - end  命中 base.end_date   且 scope 一致 → valid
    //   - 同日不同商品、不同动作（shipment/reservation/presale）、未命中 → pending
    const events = (s.events ?? []).map(e => {
      const scope = e.scope ?? null
      const confirmed = sceneStatus === 'valid' && !!e.date && (
        (e.kind === 'sale' && e.date === base?.start_date && scope === (startScope ?? null)) ||
        (e.kind === 'end' && e.date === base?.end_date && scope === (endScope ?? null))
      )
      return { ...e, status: confirmed ? 'valid' : 'pending' }
    })
    // 商品、价格、渠道、限制：准入器不独立核实，一律未核（pending），不默认 valid。
    const products = (s.products ?? []).map(p => ({ ...p, status: 'pending' }))
    return { ...s, status: sceneStatus, events, products }
  })
  const anyInvalid = per.some(s => s.status === 'invalid')
  const anyPending = per.some(s => s.status === 'pending')
  const status = anyInvalid ? 'invalid' : anyPending ? 'pending' : 'valid'
  // reasons 记录待核/拒绝依据：拒绝理由 > 部分失败 > 传闻未确认 > 缺准入记录。
  const reasons = skip ? [skip.reason]
    : partialFailed ? [candidate.reason].filter(Boolean)
    : per.some(s => !(s.type === 'collab' || s.type === 'licensing') ||
        !['claimed', 'reported'].includes(s.announcement))
      ? ['合作未确认、传闻或撤回，待核']
      : (!entry && !skip) ? ['无准入记录或独立核验依据，待核'] : []
  return { url, status, scenes: per, reasons }
}
