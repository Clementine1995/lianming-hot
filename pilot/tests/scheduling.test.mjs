// B2 · 优先级排序与时效分级测试（A06 / A07）。
// 纯函数级验证：日期→档位、缺日期不冒充当天、临近/变更提级、统一排序与限额续读。
import test from 'node:test'
import assert from 'node:assert/strict'
import { shanghai } from '../store.mjs'
import {
  ageDays, bandForAge, nearWindow, priorityOf, orderCandidates, rotateAccounts, RANK, NEAR_DAYS,
} from '../scheduling.mjs'

const today = '2026-12-21'
const d = n => new Date(Date.parse(today) - n * 86400000).toISOString().slice(0, 10)

// ── A06：日期 → 档位，含边界与缺日期 ─────────────────────────────────
test('A06 发文日天数命中 PRD 3.3 对应档位（含边界）', () => {
  const cases = [
    [0, 'P1'], [3, 'P1'],
    [4, 'P2'], [7, 'P2'], [8, 'P2'], [14, 'P2'],
    [15, 'P3'], [30, 'P3'],
    [31, 'P4'], [90, 'P4'],
    [91, 'P5'], [200, 'P5'],
  ]
  for (const [n, band] of cases) {
    const age = ageDays(d(n), today)
    assert.equal(age, n, `ageDays(${n})`)
    assert.equal(bandForAge(age), band, `${n} 天 → ${band}`)
    assert.equal(priorityOf({ date: d(n) }, today).band, band, `priorityOf ${n} 天`)
  }
})

test('A06 缺日期待核不冒充当天，未来发文单列异常', () => {
  const missing = priorityOf({ date: null }, today)
  assert.equal(missing.band, 'P_MISSING')
  assert.equal(missing.trigger, '缺日期')
  assert.equal(missing.rank, RANK.P_MISSING)
  assert.ok(missing.reason.includes('不冒充当天'))
  const future = priorityOf({ date: d(-2) }, today) // 未来 2 天
  assert.equal(future.band, 'P_FUTURE')
  assert.equal(priorityOf({}, today).band, 'P_MISSING')
})

test('A06 91 天前官宣、明天开售且有依据时提至 P0', () => {
  const c = { date: d(91), start_date: d(-1) } // 发文 91 天前，明天开售
  assert.equal(bandForAge(ageDays(c.date, today)), 'P5', '按发文日本应 P5')
  const p = priorityOf(c, today)
  assert.equal(p.band, 'P0', '临近活动提至 P0')
  assert.equal(p.trigger, '临近')
})

test('A06 无结束日不自动判有效，结束日已过不临近', () => {
  // 只有 start_date 在未来窗口才提级；缺 end_date 不因“临近结束”提级。
  const onlyStart = priorityOf({ date: d(50), start_date: d(-1) }, today)
  assert.equal(onlyStart.band, 'P0')
  const ended = priorityOf({ date: d(50), end_date: d(3) }, today) // end_date 3 天前
  assert.equal(ended.band, 'P4', '已过结束日不判临近，按发文日 P4')
  // 结束日在 6 天窗口内才提 P0。
  const nearEnd = priorityOf({ date: d(50), end_date: d(-5) }, today)
  assert.equal(nearEnd.band, 'P0')
})

test('A06 变更（改期/撤回/纠错）提级 P0', () => {
  const changed = priorityOf({ date: d(200), changed: true }, today)
  assert.equal(changed.band, 'P0')
  assert.equal(changed.trigger, '变更')
})

test('A06 跨午夜：上海自然日决定 today，档位不随验收日漂移', () => {
  // 上海 2026-12-21 23:30（UTC 15:30）→ 上海日期 2026-12-21。
  assert.equal(shanghai('2026-12-21T15:30:00Z'), '2026-12-21')
  // 上海 2026-12-22 00:30（UTC 16:30）→ 上海日期 2026-12-22。
  const next = shanghai('2026-12-21T16:30:00Z')
  assert.equal(next, '2026-12-22')
  // 同一篇 3 天前的稿，跨午夜后变成 4 天 → P1 变 P2。
  assert.equal(priorityOf({ date: d(3) }, today).band, 'P1')
  assert.equal(priorityOf({ date: d(3) }, next).band, 'P2')
})

test('A06 nearWindow 当天及之后 6 个自然日', () => {
  for (let i = 0; i <= NEAR_DAYS; i++) assert.equal(nearWindow(d(-i), today), true, `+${i} 天`)
  assert.equal(nearWindow(d(-(NEAR_DAYS + 1)), today), false, `+${NEAR_DAYS + 1} 天`)
  assert.equal(nearWindow(d(1), today), false, '过去日期不算临近')
  assert.equal(nearWindow(null, today), false)
})

// ── A07：统一排序与限额 ─────────────────────────────────────────────
test('A07 100 旧积压＋1 当天新稿＋1 明日开售旧稿，前两篇依次 P0 与 P1', () => {
  const backlog = Array.from({ length: 100 }, (_, i) => ({
    url: `https://socialbeta.com/campaign/${1000 + i}`, since: d(40), // 只有入队日、无发文日 → P_MISSING
  }))
  const fresh = { url: 'https://socialbeta.com/campaign/1', date: today } // 当天 → P1
  const near = { url: 'https://socialbeta.com/campaign/500', date: d(91), start_date: d(-1) } // 明天开售 → P0
  const ordered = orderCandidates([...backlog, fresh, near], today)
  assert.equal(ordered[0].url, near.url, 'P0 明日开售旧活动最先')
  assert.equal(ordered[1].url, fresh.url, 'P1 当天新稿其次')
  assert.equal(ordered.length, 102)
  // 100 条旧积压（无发文日）单列 P_MISSING，都排在新稿后面（可续读）。
  assert.deepEqual(ordered.slice(2).map(x => x.url).sort(), backlog.map(x => x.url).sort())
  // 限额 2：前两篇被选中，其余 100 篇延期续读。
  const limit = 2
  assert.deepEqual(ordered.slice(0, limit).map(x => x.url), [near.url, fresh.url])
  assert.equal(ordered.slice(limit).length, 100)
})

test('A06 入队日 since 只作等待时长，不冒充发文日定档', () => {
  // 掉榜续读只有入队日（昨天），不得因此被当成“昨天发文”提为 P1。
  const dropOff = priorityOf({ since: d(1) }, today)
  assert.equal(dropOff.band, 'P_MISSING')
  assert.equal(dropOff.trigger, '缺日期')
  assert.equal(dropOff.rank, RANK.P_MISSING)
  // 有可信发文日时按发文日定档，since 不干扰。
  const withDate = priorityOf({ date: d(40), since: d(1) }, today)
  assert.equal(withDate.band, 'P4')
  // 同档内 since 越早越优先（等待越久越优先），但都仍是 P1。
  const newer = { url: 'https://x/a', date: today, since: d(0) }
  const older = { url: 'https://x/b', date: today, since: d(3) }
  assert.deepEqual(orderCandidates([newer, older], today).map(x => x.url),
    ['https://x/b', 'https://x/a'])
})

test('A07 档内国内优先、普通续读优先、等待越久越优先', () => {
  const base = { date: today }
  const cn = { ...base, url: 'https://x/cn', region: 'cn' }
  const os = { ...base, url: 'https://x/os', region: 'overseas' }
  const unk = { ...base, url: 'https://x/unk' }
  assert.deepEqual(orderCandidates([os, unk, cn], today).map(x => x.url),
    ['https://x/cn', 'https://x/unk', 'https://x/os'])
  // 失败重试靠后：普通未读续读先读，失败项稍后再取证。
  const retry = { ...base, url: 'https://x/r', retry: true, since: d(2) }
  const plain = { ...base, url: 'https://x/p', since: d(1) }
  assert.deepEqual(orderCandidates([retry, plain], today).map(x => x.url),
    ['https://x/p', 'https://x/r'], '普通续读优先，失败重试靠后')
})

test('A07 稳定键打破平局，排序可重放', () => {
  const items = ['https://x/b', 'https://x/a', 'https://x/c'].map(url => ({ url, date: today }))
  assert.deepEqual(orderCandidates([...items].reverse(), today).map(x => x.url),
    ['https://x/a', 'https://x/b', 'https://x/c'])
})

test('A07 同档账号轮转：各账号轮流取一篇，不连续堆同一账号', () => {
  const A = id => ({ url: `https://sina.cn/a/${id}`, accountId: 'brand', mediaPriority: 0, mediaTime: '2026-12-20 19:00' })
  const B = id => ({ url: `https://sina.cn/b/${id}`, accountId: 'channel', mediaPriority: 0, mediaTime: '2026-12-20 19:00' })
  // brand 5 篇 + channel 1 篇，账号 brand 在前。
  const orderedA = rotateAccounts([A(1), A(2), A(3), A(4), A(5), B(6)])
  assert.deepEqual(orderedA.map(x => x.accountId), ['brand', 'channel', 'brand', 'brand', 'brand', 'brand'],
    'brand 在前：轮转后 channel 第二篇就被读到')
  // channel 在前。
  const orderedB = rotateAccounts([B(6), A(1), A(2), A(3), A(4), A(5)])
  assert.deepEqual(orderedB.map(x => x.accountId), ['channel', 'brand', 'brand', 'brand', 'brand', 'brand'])
  // mediaPriority 分组：高优先组先轮转，再低优先组。
  const p0 = [{ ...A(1), mediaPriority: 0 }, { ...B(6), mediaPriority: 0 }]
  const p1 = [{ ...A(2), mediaPriority: 1 }, { ...B(7), mediaPriority: 1 }]
  assert.deepEqual(rotateAccounts([...p1, ...p0]).map(x => x.url),
    [A(1).url, B(6).url, A(2).url, B(7).url])
})
