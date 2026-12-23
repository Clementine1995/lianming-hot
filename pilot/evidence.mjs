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

const norm = s => String(s ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')

// ──────────────────────────────────────────────────────────────────────
// A14 · 发布主体真实性
// ──────────────────────────────────────────────────────────────────────

// 发布主体角色。brand/copyright 有完整认证时可作一手依据；media 只能作为明确转述媒体
// （基础报道），channel/repost/lead 只提供线索。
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

/**
 * 分类发布主体：区分品牌、版权方、已授权主体、明确转述媒体、渠道、转载与线索账号。
 * 返回 { role, verified, basis, reason }。
 *   verified=true 表示可作为一手官宣依据（可建档）；否则只保留线索或另核主体。
 * 同名个人号、冒用、转载不升级；渠道价不能代替官方发售依据。
 *
 * 只有同时满足「账号静态核验通过（数字 ID/名称/认证/品牌齐全）」+「认证主体与品牌对应」+
 * 「公司全名或官方标识」才可作一手来源。无关公司名称、非数字 ID 不得误通过。
 */
export function classifyPublisher(account, { roleHint } = {}) {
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

function participantKey(scene) {
  return [...new Set((scene?.participants ?? []).map(p => norm(p?.name)).filter(Boolean))]
    .sort().join('|')
}
const sameMarket = (a, b) => a === b || a === 'unknown' || b === 'unknown'

/**
 * 判断两个场次是否同场。依据共同企划证据（主题、波次、市场）判断同场/分场/待比，
 * 不能仅凭参与方相同或主题同名就合并。
 * 返回 { decision: 'same'|'distinct'|'pending', reason, evidence }。
 */
export function judgeSameField(a, b) {
  const pa = participantKey(a), pb = participantKey(b)
  const ca = pa ? pa.split('|').length : 0
  const cb = pb ? pb.split('|').length : 0
  const themeA = a?.theme?.text?.trim(), themeB = b?.theme?.text?.trim()
  const waveA = a?.wave?.trim(), waveB = b?.wave?.trim()
  const marketA = a?.market, marketB = b?.market
  const sameTheme = themeA && themeB && norm(themeA) === norm(themeB)
  const differentWave = waveA && waveB && norm(waveA) !== norm(waveB)
  const differentMarket = marketA && marketB && marketA !== 'unknown' && marketB !== 'unknown' &&
    marketA !== marketB

  // 参与方不完整（缺一方）时无法判同场/分场，保留待比。
  if (ca < 2 || cb < 2) return { decision: 'pending', reason: '参与方不完整，待补证' }

  // 明确不同波次或不同市场：一律分场，不因参与方或主题同名合并。
  if (differentWave) return { decision: 'distinct', reason: '不同波次', evidence: ['wave'] }
  if (differentMarket) return { decision: 'distinct', reason: '市场不同', evidence: ['market'] }

  // 参与方集合一致：仍需共同企划证据（同主题）才合并，不能只凭同组合。
  if (pa === pb) {
    if (sameTheme) return { decision: 'same', reason: '共同企划（同主题）', evidence: ['theme'] }
    return { decision: 'pending', reason: '参与方相同但缺共同企划证据，待比' }
  }

  // 参与方不同：只有存在参与方重叠且同主题同市场时才可能同场，否则分场。
  // 完全不同的参与方不能仅凭同名主题判同场。
  const setA = new Set(pa.split('|').filter(Boolean))
  const setB = new Set(pb.split('|').filter(Boolean))
  const overlap = [...setA].some(x => setB.has(x))
  if (sameTheme && sameMarket(marketA, marketB) && overlap)
    return { decision: 'same', reason: '共同企划（同主题同市场且参与方重叠）', evidence: ['theme'] }
  return { decision: 'distinct', reason: '参与方不同且无共同企划依据' }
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
  const entry = admission?.items?.find(x => x.base?.url === url)
  const skip = admission?.skipped?.find(x => x.url === url)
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
      const confirmed = sceneStatus === 'valid' && !!e.date && (
        (e.kind === 'sale' && e.date === base?.start_date && e.scope === startScope) ||
        (e.kind === 'end' && e.date === base?.end_date && e.scope === endScope)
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
