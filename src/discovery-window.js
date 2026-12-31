// 统一近 7 日发现窗口（P0 · 微博指定账号主动采集）。
// 按北京时间自然日计算：包含今天及前 days-1 天，共 days 个自然日，含两端。
// 例如 2026-12-31 执行，窗口为 2026-12-25 00:00 至实际执行时刻；
// 2027-01-01 执行则从 2026-12-26 开始（跨月、跨年由日期运算保证）。
//
// 注意：不能把旧的「最大日期差 ≤ days」直接当窗口——那会覆盖 days+1 个自然日
// （今天 + 往前 days 天）。列表筛选、原帖核读和识别前检查必须共用同一口径。
export const WEIBO_WINDOW_DAYS = 7

const DATE_RE = /^\d{4}-\d\d-\d\d$/

// 自然日龄：date 距 today 的天数（两者均为北京日历日 'YYYY-MM-DD'）。
// 无效输入返回 null；未来日期返回负数。
export function windowAge(date, today) {
  if (!DATE_RE.test(String(date ?? '')) || !DATE_RE.test(String(today ?? '')) ||
      !Number.isFinite(Date.parse(date)) || !Number.isFinite(Date.parse(today))) return null
  return Math.round((Date.parse(today) - Date.parse(date)) / 86400000)
}

// 是否落在发现窗口内：0 ≤ 年龄 ≤ days-1。日期缺失或无效一律不在窗口内（调用方另行待核）。
export function withinWindow(date, today, days = WEIBO_WINDOW_DAYS) {
  if (!Number.isSafeInteger(days) || days < 1) throw Error('发现窗口天数无效')
  const age = windowAge(date, today)
  return age !== null && age >= 0 && age <= days - 1
}

// 窗口起点（北京日历日）：today-(days-1)。
export function windowStart(today, days = WEIBO_WINDOW_DAYS) {
  if (!DATE_RE.test(String(today ?? '')) || !Number.isFinite(Date.parse(today)))
    throw Error('窗口基准日无效')
  if (!Number.isSafeInteger(days) || days < 1) throw Error('发现窗口天数无效')
  return new Date(Date.parse(today) - (days - 1) * 86400000).toISOString().slice(0, 10)
}
