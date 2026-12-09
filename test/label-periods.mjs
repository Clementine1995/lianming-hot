// 生成 test/period-labels.json —— fixtures 里「有正文」条目的活动期人工标注（ground truth）。
// 标注依据：逐条读正文，只认原文写出来的活动期；原文没写就留空（绝不推定）。
// pubDate 取自 test/pubdates.json（test/fetch-pubdates.mjs 抓的原文发文日）。
// 用法：node test/label-periods.mjs   （改标注只改下面 LABELS 表，再跑一次）
import { readFileSync, writeFileSync } from 'node:fs'

const fx = JSON.parse(readFileSync(new URL('./fixtures.json', import.meta.url), 'utf8'))
const pub = JSON.parse(readFileSync(new URL('./pubdates.json', import.meta.url), 'utf8'))

// basis：
//   explicit 原文明写活动期日期（绝对日期，可能需要按发文日补年份）
//   rel      原文只有「今日/今晚/明天」这类相对表述 → 结合发文日解析
//   onsale   原文只说「现已发售/已上新/近日发售」没有日期 → 按项目口径用发文日作下界（date_source 正文在售措辞）
//   none     该空：原文没有活动期，或正文里的日期属于别的东西（游戏发售日/赛事期/官宣现场/宣传片发布日）
const LABELS = [
  {
    i: 0,
    basis: 'none',
    start: null,
    end: null,
    traps: ['12月6日（全球总决赛现场＝官宣日）'],
    note: '正文只写「联动即将开启·敬请期待」，12月6日是总决赛现场公布联动的日子，不是活动期 → 该空。',
  },
  {
    i: 1,
    basis: 'none',
    start: null,
    end: null,
    traps: ['今年9月（小米手环11 上市）', '2026年11月6日（手环出货数据）', '2017Q4–2026Q2（出货排名）'],
    note: '官方「尚未揭晓具体信息」，正文里的日期全是手环本身的数据 → 该空。',
  },
  {
    i: 2,
    basis: 'explicit',
    start: '2026-12-02',
    end: null,
    startRaw: '自12月2日 10:45起，玩家前往门店…加价66元即可换购',
    traps: ['标题「今日开售」＝发文日'],
    note: '年份按发文日补；「连续两周推出套餐」没明写结束日 → end 留空（不推定）。',
  },
  {
    i: 3,
    basis: 'explicit',
    start: '2026-12-01',
    end: '2027-01-11',
    startRaw: '将于2026年12月1日至2027年1月11日开展《鸣潮》联动活动',
    endRaw: '至2027年1月11日',
    traps: ['2027年5月31日（兑换码有效期，不是活动期）', '12月24日/25日（优惠券不可用日）'],
    note: '日本必胜客活动（海外）；起止都带年份，是 fixtures 里唯一一条两端都明写的。',
  },
  {
    i: 4,
    basis: 'explicit',
    start: '2026-11-16',
    end: null,
    startRaw: '联名套餐已于11月16日正式上线',
    traps: ['11月22日（宣传片发布日＝发文日）'],
    note: '正文是宣传片公布，但把联名套餐上线日写清楚了。',
  },
  {
    i: 5,
    basis: 'explicit',
    start: '2026-11-11',
    end: null,
    startRaw: '将于11.11联想官网正式开售',
    note: '日期写成 11.11 这种点号格式；年份按发文日补。',
  },
  {
    i: 6,
    basis: 'explicit',
    start: '2026-11-19',
    end: null,
    startRaw: '三款零售配色…预计于11月19日发售，与《GTA6》上线同日',
    traps: ['亲友限定配色（不公开零售，不算活动期）'],
    note: '含「预计」；只有零售配色算活动期。',
  },
  {
    i: 7,
    basis: 'rel',
    start: '2026-11-03',
    end: null,
    startRaw: '联名礼盒于今日10:00正式开售',
    note: '只有「今日」，必须结合发文日 2026-11-03 才能解析；不给发文日就只能是相对表述。',
  },
  {
    i: 8,
    basis: 'explicit',
    start: '2026-11-12',
    end: null,
    startRaw: '11月12日，联名套餐预售开启！',
    alt: { start: '2026-11-16' },
    traps: ['11月16日（正式上线日，可作为 start 的替代答案）'],
    note: '预售 11-12、正式 11-16：标最早可买日，11-16 记为可接受替代。',
  },
  {
    i: 9,
    basis: 'explicit',
    start: '2026-10-30',
    end: null,
    startRaw: '10月30日起，联名产品和主题周边将在线上多平台同步售卖 / 起售时间：10月30日10:00',
    alt: { end: '2026-11-30' },
    traps: ['10月30日5:00-11月30日24:00（游戏内限时道具，子活动）', '11月6日-11月8日（线下快闪，子活动）'],
    note: '整体活动期没写结束日 → end 留空；子活动最晚 11-30 记为可接受替代。',
  },
  {
    i: 10,
    basis: 'explicit',
    start: '2026-09-10',
    end: null,
    startRaw: '双方联名活动于2026年9月10日正式启动',
    note: '「这个九月」只是模糊说法，不作为结束日。',
  },
  {
    i: 11,
    basis: 'explicit',
    start: '2026-09-19',
    end: '2026-10-15',
    startRaw: '自9月19日起…联动美味正式上线',
    endRaw: '联动套餐仍将持续销售至10月15日',
    alt: { end: '2026-10-11' },
    traps: ['9月19日至20日（十城主题店特别活动，子活动）', '10月7日（主题店装饰撤下）', '10月11日（游戏内快闪小摊停业）'],
    note: '分项结束日不同，取最晚的联动可买日 10-15；10-11 记为可接受替代。',
  },
  {
    i: 12,
    basis: 'onsale',
    start: '2026-12-07',
    end: null,
    startRaw: '本次联名限定饮品及周边已陆续在爷爷不泡茶全国门店上新',
    note: '只有「近日宣布」「已陆续上新」，无日期 → 按项目口径用发文日作下界（date_source 正文在售措辞）。',
  },
  {
    i: 13,
    basis: 'none',
    start: null,
    end: null,
    traps: ['2026年12月14日（《白银之城》全球公测日）', '12月5日晚（前瞻节目播出）'],
    note: '联动企划只列了主题曲/手办/茶饮联名等，没有日期 → 该空。这条是最典型的「游戏发售日 ≠ 联名活动期」陷阱。',
  },
  {
    i: 14,
    basis: 'rel',
    start: '2026-12-03',
    end: null,
    startRaw: '将于今晚20:00开启预售',
    traps: ['春节前4月（预计发货时间，不是活动结束日）'],
    note: '「今晚」＝发文日 2026-12-03；发货时间不作为 end。',
  },
  {
    i: 15,
    basis: 'none',
    start: null,
    end: null,
    traps: ['2025年7月 / 2026年1月 / 2026年4月（全是纠纷背景）'],
    note: '噪声条目（联名信/人事纠纷），不该有活动期。',
  },
  {
    i: 16,
    basis: 'none',
    start: null,
    end: null,
    traps: ['2027年4月8日（FF7 终章发售日）'],
    note: '未官宣：总监称正与潜在合作方沟通，「具体合作对象和推出时间尚未公开」→ 该空。',
  },
  {
    i: 17,
    basis: 'none',
    start: null,
    end: null,
    traps: ['11月20日（Mozilla 单独声明日）', '11月24日（发文日）'],
    note: '噪声条目（联名请愿），不该有活动期。',
  },
  {
    i: 18,
    basis: 'none',
    start: null,
    end: null,
    traps: ['11月12日晚（黄仁勋辞职）'],
    note: '噪声条目（联名请愿），不该有活动期。',
  },
  {
    i: 19,
    basis: 'onsale',
    start: '2026-11-07',
    end: null,
    startRaw: '近日，PlayStation×LISA联名DualSense无线限量手柄正式发售',
    note: '只有「近日正式发售」，无具体日期 → 发文日作下界。',
  },
  {
    i: 20,
    basis: 'none',
    start: null,
    end: null,
    traps: ['「今日」＝发文日（玩家开箱日）'],
    note: '玩家开箱贴（UGC），没有官方活动期 → 该空。',
  },
  {
    i: 21,
    basis: 'explicit',
    start: '2026-11-09',
    end: null,
    startRaw: 'Selfridges于11月9日在伦敦牛津街旗舰店推出GTA6主题体验活动',
    note: '体验活动启动日＝发文日，无结束日。',
  },
  {
    i: 22,
    basis: 'onsale',
    start: '2026-11-01',
    end: null,
    startRaw: '目前，国内已有多款联动商品开售',
    note: '「近日公布」＋「已开售」，无具体日期 → 发文日作下界。',
  },
  {
    i: 23,
    basis: 'explicit',
    start: '2026-11-18',
    end: null,
    startRaw: '发售时间定在 11 月 18 日，线上商城和品牌门店同步开卖',
    traps: ['11月19日（《GTA6》正式发售日）'],
    note: '联名比游戏早一天；别把游戏发售日当联名开售日。',
  },
  {
    i: 24,
    basis: 'explicit',
    start: '2026-11-12',
    end: null,
    startRaw: '联名套餐于11月12日开启预售，11月16日正式上线',
    alt: { start: '2026-11-16' },
    traps: ['11月21日（梁其伟发帖日＝发文日）'],
    note: '与「海底捞官宣联动《影之刃零》」是同一事件的跨源报道，两条标注应一致。',
  },
  {
    i: 26,
    basis: 'explicit',
    start: '2026-12-07',
    end: null,
    startRaw: '系列将于12月7日（周一）正式发售',
    traps: ['12月11日（世界飞镖锦标赛开赛）', '12月11日至1月3日（赛事期，不是联名销售期）'],
    note: '典型陷阱：赛事期不是联名活动期。',
  },
  {
    i: 43,
    basis: 'none',
    start: null,
    end: null,
    note: '正文里没有任何日期（时间信息在海报图里，文字未写）→ 该空。',
  },
  {
    i: 44,
    basis: 'explicit',
    start: '2026-11-19',
    end: null,
    startRaw: '预计于2026年11月19日随游戏同步发售',
    traps: ['「近日重新开放预订」（预订开放，不是发售日）'],
    note: '含「预计」；预订开放日 ≠ 发售日。',
  },
  {
    i: 45,
    basis: 'explicit',
    start: '2023-11-04',
    end: null,
    startRaw: '官方授权线下“王者荣耀”赛事活动于2023年11月4日晚在成都…举行',
    traps: ['2023年10月26日（杭州亚运会，背景）'],
    note: '单场线下赛事，只有举行日。',
  },
  {
    i: 46,
    basis: 'explicit',
    start: '2026-12-04',
    end: '2027-02-04',
    startRaw: '12月4日至2月4日（多项联动活动共用这一区间）',
    endRaw: '12月4日至2月4日',
    alt: { end: '2027-02-20' },
    traps: ['12月4日-12月31日（光栅画/冲榜/登顶，子活动）', '12月4日-2月20日（周年联动礼包，子活动）', '12月4日-12月6日（超级联赛币，子活动）'],
    note: '主体活动 12/4–2/4（跨年，end 年份 +1）；礼包到 2/20 记为可接受替代。',
  },
]

const out = {
  note: '活动期人工标注（ground truth），由 test/label-periods.mjs 生成。start/end 只认原文写出来的活动期；原文没写就留 null，绝不推定。basis=explicit 原文明写日期 / rel 只有「今日·今晚」等相对表述（需发文日） / onsale 只有「已发售·已上新」措辞（按项目口径用发文日作下界）/ none 该空。alt 是可接受的替代答案（评分时算对但单独统计）。traps 是正文里容易被误当成活动期的日期。',
  labels: LABELS.map((l) => {
    const e = fx.items[l.i]
    if (!e) throw new Error(`fixtures 没有第 ${l.i} 条`)
    const p = pub[e.url] || {}
    return {
      url: e.url,
      title: e.title,
      source: e.source,
      kind: e.kind,
      tier: e.tier,
      pubDate: p.date || null,
      basis: l.basis,
      start: l.start,
      end: l.end,
      ...(l.startRaw ? { startRaw: l.startRaw } : {}),
      ...(l.endRaw ? { endRaw: l.endRaw } : {}),
      ...(l.alt ? { alt: l.alt } : {}),
      ...(l.traps ? { traps: l.traps } : {}),
      note: l.note,
    }
  }),
}

const seen = new Set()
for (const l of out.labels) {
  if (seen.has(l.url)) throw new Error(`重复 url：${l.url}`)
  seen.add(l.url)
  if (!l.pubDate) throw new Error(`缺发文日：${l.title}`)
  if (l.start && l.end && l.end < l.start) throw new Error(`end < start：${l.title}`)
}

writeFileSync(new URL('./period-labels.json', import.meta.url), JSON.stringify(out, null, 2) + '\n', 'utf8')

const by = {}
for (const l of out.labels) by[l.basis] = (by[l.basis] || 0) + 1
console.log(`已写 ${out.labels.length} 条标注：`, by)
console.log(
  `有 start ${out.labels.filter((l) => l.start).length} 条 / 有 end ${out.labels.filter((l) => l.end).length} 条 / 全空 ${
    out.labels.filter((l) => !l.start && !l.end).length
  } 条`,
)
