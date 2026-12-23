// B2 · 统一优先级排序与时效分级（纯函数，可离线重放）。
// 对应 PRD 3.3：按 Asia/Shanghai 自然日统一新稿、临近活动、变更、续读与失败重试的排序。
// 14 天只作处理优先级分界，不替换旧稿有效性复核、每组 100 篇与跨日续读。
//
// 候选统一字段（调用方补齐后再排序）：
//   url          稳定键（打破平局）
//   date         发文日 'YYYY-MM-DD'（缺则待核，不冒充当天）
//   start_date   活动开始 'YYYY-MM-DD'（临近窗口内提 P0）
//   end_date     活动结束 'YYYY-MM-DD'（临近窗口内提 P0；缺失不自动判有效）
//   changed      列表或正文变更（改期/撤回/纠错 → P0）
//   retry        失败重试（同档内靠后）
//   since        等待起始日 'YYYY-MM-DD'（仅同档内越早越优先防饿死，不参与定档）
//   region       'cn' | 'overseas' | 其他（档内国内 > 待核 > 海外）

export const NEAR_DAYS = 6
export const BANDS = [
  { band: 'P0', label: '临近活动或可信变更', min: null, max: null },
  { band: 'P1', label: '发文距今 0–3 天', min: 0, max: 3 },
  { band: 'P2', label: '发文距今 4–14 天', min: 4, max: 14 },
  { band: 'P3', label: '发文距今 15–30 天', min: 15, max: 30 },
  { band: 'P4', label: '发文距今 31–90 天', min: 31, max: 90 },
  { band: 'P5', label: '发文超过 90 天', min: 91, max: Infinity },
]
export const RANK = { P0: 0, P1: 1, P2: 2, P3: 3, P4: 4, P5: 5, P_MISSING: 6, P_FUTURE: 6 }

const isDate = s => typeof s === 'string' && /^\d{4}-\d\d-\d\d$/.test(s) &&
  Number.isFinite(Date.parse(s))

// 上海自然日差（date 与 today 均为 'YYYY-MM-DD'，按 UTC 午夜解析，跨午夜稳定）。无效返回 null。
export function ageDays(date, today) {
  if (!isDate(date) || !isDate(today)) return null
  return Math.round((Date.parse(today) - Date.parse(date)) / 86400000)
}

// 临近窗口：当天及之后 NEAR_DAYS 个自然日（含当天）。
export function nearWindow(date, today) {
  if (!isDate(date) || !isDate(today)) return false
  const delta = (Date.parse(date) - Date.parse(today)) / 86400000
  return Number.isFinite(delta) && delta >= 0 && delta <= NEAR_DAYS
}

// 天数 → 档位。缺日期返回 P_MISSING，未来发文返回 P_FUTURE。
export function bandForAge(age) {
  if (age == null || !Number.isFinite(age)) return 'P_MISSING'
  if (age < 0) return 'P_FUTURE'
  if (age <= 3) return 'P1'
  if (age <= 14) return 'P2'
  if (age <= 30) return 'P3'
  if (age <= 90) return 'P4'
  return 'P5'
}

const bandLabel = band => BANDS.find(b => b.band === band)?.label ?? band

// 候选优先级。返回 { rank, band, trigger, reason, age }。
// rank 越小越优先：P0(0) < P1(1) < … < P5(5) < 缺日期/未来(6)。
export function priorityOf(c, today) {
  // P0 · 变更：改期、撤回、纠错。
  if (c.changed) return { rank: RANK.P0, band: 'P0', trigger: '变更', reason: '列表或正文变更，优先复核', age: null }
  // P0 · 临近：已核活动临近开售或截止（当天及之后 6 个自然日）。缺结束日不因“临近结束”提级。
  // 调用方须确保 start_date/end_date 只来自可信日期（推断/模糊日期不得传入），这里不自行判定出处。
  for (const d of [c.start_date, c.end_date]) if (nearWindow(d, today))
    return { rank: RANK.P0, band: 'P0', trigger: '临近', reason: '活动临近开售或截止，优先核实', age: null }
  // 时效只用发文日定档。since（入队日）仅表示等待时长，不冒充发文日；
  // 掉榜后无发文日的续读项在此单列 P_MISSING，不得据此挤占当天新稿。
  if (!isDate(c.date))
    return { rank: RANK.P_MISSING, band: 'P_MISSING', trigger: '缺日期', reason: '日期缺失，待核，不冒充当天', age: null }
  const age = ageDays(c.date, today)
  if (age < 0) return { rank: RANK.P_FUTURE, band: 'P_FUTURE', trigger: '未来', reason: '发文日异常（晚于今天）', age }
  const band = bandForAge(age)
  return { rank: RANK[band], band, trigger: '时效', reason: bandLabel(band), age }
}

const regionRank = r => r === 'cn' ? 0 : (r == null || r === 'unknown' ? 1 : 2)

// 统一排序。candidates 每项为 priorityOf 的输入（含 url/date/start_date/end_date/changed/retry/since/region）。
// 排序键：rank → 变更 → 国内/待核/海外 → 失败重试 → 等待时长 → 稳定键。
export function orderCandidates(candidates, today) {
  return candidates
    .map(c => ({ c, p: priorityOf(c, today) }))
    .sort((a, b) => {
      if (a.p.rank !== b.p.rank) return a.p.rank - b.p.rank
      if (!!a.c.changed !== !!b.c.changed) return a.c.changed ? -1 : 1
      const ra = regionRank(a.c.region), rb = regionRank(b.c.region)
      if (ra !== rb) return ra - rb
      if (!!a.c.retry !== !!b.c.retry) return a.c.retry ? 1 : -1
      if (isDate(a.c.since) && isDate(b.c.since) && a.c.since !== b.c.since)
        return a.c.since.localeCompare(b.c.since)
      return String(a.c.url ?? '').localeCompare(String(b.c.url ?? ''))
    })
    .map(x => x.c)
}

// 同档账号轮转（品牌动态专用）：按 mediaPriority 分组，组内各账号轮流取一篇。
// posts 每项含 mediaPriority/mediaTime；keyOf 取账号稳定键（默认 accountId，缺则 url）。
export function rotateAccounts(posts, keyOf = r => r.accountId || r.url) {
  const ordered = []
  const priorities = [...new Set(posts.map(p => p.mediaPriority ?? 9))].sort((a, b) => a - b)
  for (const priority of priorities) {
    const group = posts.filter(r => (r.mediaPriority ?? 9) === priority)
    const order = [], queues = new Map()
    for (const r of group) {
      const id = keyOf(r)
      if (!queues.has(id)) { queues.set(id, []); order.push(id) }
      queues.get(id).push(r)
    }
    for (const id of order) queues.get(id).sort((a, b) => (b.mediaTime || '').localeCompare(a.mediaTime || ''))
    while (queues.size) for (const id of order) {
      const q = queues.get(id)
      if (!q) continue
      ordered.push(q.shift())
      if (!q.length) queues.delete(id)
    }
  }
  return ordered
}
