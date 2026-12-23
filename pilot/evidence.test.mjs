import test from 'node:test'
import assert from 'node:assert/strict'
import {
  verifyAccount, classifyPublisher, publisherTier,
  judgeSameField, deriveVerification,
} from './evidence.mjs'
// ──────────────────────────────────────────────────────────────────────
// A14 · 发布主体真实性
// ──────────────────────────────────────────────────────────────────────

test('A14 · 品牌公司全名且与品牌对应才 verified，无关公司名称、非数字 ID、个人号不通过', () => {
  // 正例：公司全名 + 品牌对应 + 数字 ID 齐全 → verified。
  const brand = classifyPublisher({ id: '1726303567', name: 'POPMART泡泡玛特', cert: '北京泡泡玛特文化创意有限公司', brand: '泡泡玛特', role: 'brand' })
  assert.equal(brand.verified, true)
  assert.equal(brand.role, 'brand')
  // 无关公司名称：认证主体与品牌不对应 → 不通过。
  const unrelated = classifyPublisher({ id: '1687422352', name: '肯德基', cert: '无关印刷有限公司', brand: '肯德基', role: 'brand' })
  assert.equal(unrelated.verified, false)
  assert.match(unrelated.reason, /不对应/)
  // 非数字 ID：verifyAccount 失败 → 不通过（必须消费核验失败结果）。
  const badId = classifyPublisher({ id: 'bad', name: '肯德基', cert: '示例肯德基餐饮有限公司', brand: '肯德基', role: 'brand' })
  assert.equal(badId.verified, false)
  assert.equal(verifyAccount({ id: 'bad', name: '肯德基', cert: '示例肯德基餐饮有限公司', brand: '肯德基', role: 'brand' }).ok, false)
  // 个人博主：认证非公司全名或官方标识 → 不通过。
  const personal = classifyPublisher({ id: '1687422352', name: '肯德基', cert: '个人博主', brand: '肯德基', role: 'brand' })
  assert.equal(personal.verified, false)
})

test('A14 · 区分品牌、版权方、渠道与线索账号，只有 verified 才升 brand 等级', () => {
  // 版权方：公司全名 + 品牌对应 → verified。
  const copyright = classifyPublisher({ id: '11111111', name: '版权方', cert: '某版权管理有限公司', brand: '某版权', role: 'copyright' })
  assert.equal(copyright.role, 'copyright')
  assert.equal(copyright.verified, true)
  // 渠道：渠道上新须补品牌或版权方依据。
  const channel = classifyPublisher({ id: '2464434403', name: '京东服饰', cert: '京东服饰官方微博', brand: '京东服饰', role: 'channel' })
  assert.equal(channel.role, 'channel')
  assert.equal(channel.verified, false)
  // 线索账号（肯德基）：保留线索，不升级。
  const lead = classifyPublisher({ id: '1687422352', name: '肯德基', cert: '肯德基中国', brand: '肯德基', role: 'lead' })
  assert.equal(lead.role, 'lead')
  assert.equal(lead.verified, false)
  // 已授权主体：须另核授权范围。
  const authorized = classifyPublisher({ id: '1687422352', name: '授权方', cert: '某某授权有限公司', brand: '某品牌', role: 'authorized' })
  assert.equal(authorized.verified, false)
  // 信源等级：只有 verified 才升 brand，否则维持 lead/channel。
  assert.equal(publisherTier({ id: '1726303567', name: '泡泡玛特', cert: '北京泡泡玛特文化创意有限公司', brand: '泡泡玛特', role: 'brand' }).tier, 'brand')
  assert.equal(publisherTier({ id: '1687422352', name: '肯德基', cert: '肯德基中国', brand: '肯德基', role: 'lead' }).tier, 'lead')
  assert.equal(publisherTier({ id: '2464434403', name: '京东服饰', cert: '京东服饰官方微博', brand: '京东服饰', role: 'channel' }).tier, 'channel')
})

test('A14 · verifyAccount 静态核验数字 ID、名称、认证、品牌与角色', () => {
  assert.equal(verifyAccount({ name: '肯德基', cert: '肯德基中国', brand: '肯德基', role: 'lead' }).ok, false) // 缺 ID
  assert.equal(verifyAccount({ id: '1687422352', name: '肯德基', brand: '肯德基', role: 'lead' }).ok, false) // 缺 cert
  assert.equal(verifyAccount({ id: 'abc', name: '肯德基', cert: '肯德基中国', brand: '肯德基', role: 'lead' }).ok, false) // ID 非数字
  assert.equal(verifyAccount({ id: '1687422352', name: '肯德基', cert: '肯德基中国', brand: '肯德基', role: 'lead' }).ok, true)
})

// ──────────────────────────────────────────────────────────────────────
// A13 · 同场与分场
// ──────────────────────────────────────────────────────────────────────

const base = { participants: [{ name: 'EXO' }, { name: '泡泡玛特' }], market: 'cn', theme: { text: '星河企划' }, wave: '第一弹' }

test('A13 · 反向参与方不改变判断，同主题才合并，不同波次/市场正确分场', () => {
  const reversed = { ...base, participants: base.participants.toReversed() }
  assert.equal(judgeSameField(base, reversed).decision, 'same')
  assert.equal(judgeSameField(base, { ...base, wave: '第二弹' }).decision, 'distinct')
  assert.equal(judgeSameField(base, { ...base, market: 'overseas' }).decision, 'distinct')
  assert.equal(judgeSameField(base, { ...base, theme: null }).decision, 'pending')
})

test('A13 · 参与方完全不同且波次不同，不得仅因同名主题判同场', () => {
  const other = { ...base, participants: [{ name: '其他作品' }, { name: '其他品牌' }], wave: '第二弹' }
  assert.equal(judgeSameField(base, other).decision, 'distinct')
})

test('A13 · 参与方重叠且同主题同市场才可判同场，否则分场或待比', () => {
  // 参与方有重叠（EXO 相同）+ 同主题同市场 → same。
  const overlap = { ...base, participants: [{ name: 'EXO' }, { name: '其他品牌' }] }
  assert.equal(judgeSameField(base, overlap).decision, 'same')
  // 参与方完全不同 + 同主题同市场 → 分场。
  const disjoint = { ...base, participants: [{ name: '甲作品' }, { name: '乙品牌' }] }
  assert.equal(judgeSameField(base, disjoint).decision, 'distinct')
  // 参与方不完整 → 待补证。
  assert.equal(judgeSameField({ participants: [{ name: 'EXO' }] }, base).decision, 'pending')
})

// ──────────────────────────────────────────────────────────────────────
// A16 · 逐字段核验结论（派生自准入决策，与准入一致）
// ──────────────────────────────────────────────────────────────────────

const sale = date => ({ kind: 'sale', date, raw: date, scope: '陶瓷杯', refs: [1] })

test('A16 · 核验结论派生自准入：已核实日期+商品才 valid，准入拒绝的日期不标已核实', () => {
  // 准入接受且 start_date + startScope 已核实 → 事件 valid。
  const ok = deriveVerification(
    { url: 'https://a.example/1', status: 'recognized', results: [{ type: 'collab', announcement: 'claimed', events: [sale('2026-12-24')] }] },
    { items: [{ base: { url: 'https://a.example/1', start_date: '2026-12-24', end_date: null }, startScope: '陶瓷杯' }], skipped: [] },
  )
  assert.equal(ok.status, 'valid')
  assert.equal(ok.scenes[0].events[0].status, 'valid')
  // 准入接受但日期未核实（start_date 为空）→ 事件 pending，不标已核实。
  const preview = deriveVerification(
    { url: 'https://a.example/2', status: 'recognized', results: [{ type: 'collab', announcement: 'claimed', events: [sale('2026-12-24')] }] },
    { items: [{ base: { url: 'https://a.example/2', start_date: null, end_date: null } }], skipped: [] },
  )
  assert.equal(preview.status, 'valid') // 合作已核，可建档
  assert.equal(preview.scenes[0].events[0].status, 'pending') // 日期未独立核实
  // 准入拒绝（旧稿缺已核同场有效日期）→ 整体 pending，事件不标已核实。
  const skipped = deriveVerification(
    { url: 'https://a.example/3', status: 'recognized', results: [{ type: 'collab', announcement: 'claimed', events: [sale('2026-12-24')] }] },
    { items: [], skipped: [{ url: 'https://a.example/3', reason: '旧稿缺已核同场有效日期或近期公告' }] },
  )
  assert.equal(skipped.status, 'pending')
  assert.equal(skipped.scenes[0].events[0].status, 'pending')
  assert.deepEqual(skipped.reasons, ['旧稿缺已核同场有效日期或近期公告'])
})

test('A16 · 非合作/撤回判 invalid，部分失败判 pending，空场次判 pending', () => {
  assert.equal(deriveVerification(
    { url: 'https://a.example/4', status: 'recognized', results: [{ type: 'non_collab' }] },
    { items: [], skipped: [{ url: 'https://a.example/4', reason: '合作未确认' }] },
  ).status, 'invalid')
  assert.equal(deriveVerification(
    { url: 'https://a.example/5', status: 'recognized', results: [{ type: 'collab', announcement: 'withdrawn' }] },
    { items: [], skipped: [{ url: 'https://a.example/5', reason: '已撤回' }] },
  ).status, 'invalid')
  // 部分失败：识别状态 failed，即使准入接受也判 pending。
  assert.equal(deriveVerification(
    { url: 'https://a.example/6', status: 'failed', reason: '商品或节点缺同场逐字依据', partial: [{ type: 'collab', events: [] }] },
    { items: [{ base: { url: 'https://a.example/6', start_date: null, end_date: null } }], skipped: [] },
  ).status, 'pending')
  // 空场次不判 valid。
  assert.equal(deriveVerification({ url: 'https://a.example/7', status: 'recognized', results: [] }, { items: [], skipped: [] }).status, 'pending')
})

test('A16 · 同日开售与发货不共享日期结论，商品价格不默认 valid', () => {
  // 准入只核了 sale（start_date），同日 shipment 必须待核；商品一律待核。
  const scenes = [{
    type: 'collab', announcement: 'claimed', market: 'cn',
    events: [
      { kind: 'sale', date: '2026-12-24', raw: '12月24日', scope: '陶瓷杯', refs: [2] },
      { kind: 'shipment', date: '2026-12-24', raw: '12月24日', scope: '围巾', refs: [3] },
    ],
    products: [{ name: '陶瓷杯', refs: [2] }, { name: '围巾', refs: [3] }],
  }]
  const r = deriveVerification(
    { url: 'https://a.example/8', status: 'recognized', results: scenes },
    { items: [{ base: { url: 'https://a.example/8', start_date: '2026-12-24', end_date: null }, startScope: '陶瓷杯' }], skipped: [] },
  )
  assert.equal(r.status, 'valid') // 合作已核
  const sale = r.scenes[0].events.find(e => e.kind === 'sale')
  const ship = r.scenes[0].events.find(e => e.kind === 'shipment')
  assert.equal(sale.status, 'valid') // 开售日期已核
  assert.equal(ship.status, 'pending') // 同日发货不共享「已核」
  assert.deepEqual(r.scenes[0].products.map(p => p.status), ['pending', 'pending']) // 商品不默认 valid
})

test('A16 · 同日不同商品开售，只核一件则不共享另一件', () => {
  // 陶瓷杯与围巾同日开售，核验材料只确认陶瓷杯 → 陶瓷杯 valid、围巾 pending。
  const scenes = [{
    type: 'collab', announcement: 'claimed', market: 'cn',
    events: [
      { kind: 'sale', date: '2026-12-24', raw: '12月24日', scope: '陶瓷杯', refs: [2] },
      { kind: 'sale', date: '2026-12-24', raw: '12月24日', scope: '围巾', refs: [3] },
    ],
    products: [],
  }]
  const r = deriveVerification(
    { url: 'https://a.example/9', status: 'recognized', results: scenes },
    { items: [{ base: { url: 'https://a.example/9', start_date: '2026-12-24', end_date: null }, startScope: '陶瓷杯' }], skipped: [] },
  )
  assert.equal(r.status, 'valid') // 基础联名记录保留
  const cup = r.scenes[0].events.find(e => e.scope === '陶瓷杯')
  const scarf = r.scenes[0].events.find(e => e.scope === '围巾')
  assert.equal(cup.status, 'valid') // 陶瓷杯开售已核
  assert.equal(scarf.status, 'pending') // 围巾开售未独立核验
})

// ──────────────────────────────────────────────────────────────────────
// A13–A16 · makeEvidence 接线：verification 派生自准入决策，fields 输出同场依据
// ──────────────────────────────────────────────────────────────────────

test('A16 · makeEvidence 的 verification 由准入决策派生，修改准入即改变核验结论', async () => {
  const { makeEvidence } = await import('./pipeline.mjs')
  const now = Date.parse('2026-12-20T12:00:00Z')
  const url = 'https://www.yystv.cn/n/1'
  const body = '新雨茶馆今日官宣携手《风灯邮局》，在上海门店推出联名陶瓷杯。'
  const scene = {
    type: 'collab', participants: [{ name: '新雨茶馆', role: 'brand' }, { name: '风灯邮局', role: 'ip' }],
    announcement: 'claimed', theme: { text: '冬雪系列' }, wave: null, market: 'cn',
    events: [{ kind: 'sale', date: '2026-12-24', raw: '2026年12月24日', scope: '陶瓷杯', refs: [1] }],
    products: [], conflicts: [], missing: ['end_date'],
  }
  const input = {
    batch: '2026-12-20-x',
    targets: [{ url, stage: 'new', region: 'cn' }],
    items: [{ url, title: '标题', body, date: '2026-12-20', public: true,
      checkedAt: '2026-12-20T04:00:00Z', recognition: { docId: 'd1', results: [scene] } }],
  }
  const review = { batch: '2026-12-20-x', inputHash: 'h', items: [], paused: false }
  // 准入接受且 start_date + startScope 已核实 → verification valid，事件 valid。
  const admitted = makeEvidence({ input, review, calendar: { items: [] },
    admission: { items: [{ base: { url, start_date: '2026-12-24', end_date: null }, startScope: '陶瓷杯' }], skipped: [] } }, {}, now)
  assert.equal(admitted.verification.length, 1)
  assert.equal(admitted.verification[0].status, 'valid')
  assert.equal(admitted.verification[0].scenes[0].events[0].status, 'valid')
  // 准入拒绝同一候选 → 核验同步变 pending，事件不标已核实。
  const rejected = makeEvidence({ input, review, calendar: { items: [] },
    admission: { items: [], skipped: [{ url, reason: '缺本日核实的一手依据、双方或活动市场' }] } }, {}, now)
  assert.equal(rejected.verification[0].status, 'pending')
  assert.equal(rejected.verification[0].scenes[0].events[0].status, 'pending')
})

test('A13 · makeEvidence 输出本批同场依据（judgeSameField 两两判定）', async () => {
  const { makeEvidence } = await import('./pipeline.mjs')
  const now = Date.parse('2026-12-20T12:00:00Z')
  const body = '泡泡玛特 × EXO 联名毛绒玩具在上海门店正式发售。属于星河企划第一弹。'
  const scene = wave => ({
    type: 'collab', participants: [{ name: '泡泡玛特', role: 'brand' }, { name: 'EXO', role: 'ip' }],
    announcement: 'claimed', theme: { text: '星河企划' }, wave, market: 'cn',
    events: [], products: [], conflicts: [], missing: ['start_date'],
  })
  const mk = (url, docId, wave) => ({ url, title: '标题', body, date: '2026-12-20', public: true,
    checkedAt: '2026-12-20T04:00:00Z', recognition: { docId, results: [scene(wave)] } })
  const a = 'https://www.yystv.cn/n/1', b = 'https://www.yystv.cn/n/2', c = 'https://www.yystv.cn/n/3'
  const input = { batch: '2026-12-20-y', targets: [a, b, c].map(url => ({ url, stage: 'new', region: 'cn' })),
    items: [mk(a, 'd1', '第一弹'), mk(b, 'd2', '第一弹'), mk(c, 'd3', '第二弹')] }
  const review = { batch: '2026-12-20-y', inputHash: 'h', items: [], paused: false }
  const out = makeEvidence({ input, review, calendar: { items: [] },
    admission: { items: [], skipped: [] } }, {}, now)
  assert.ok(Array.isArray(out.fields))
  const same = out.fields.find(f => f.a === a && f.b === b)
  assert.equal(same.decision, 'same') // 同企划同波次
  const wave = out.fields.find(f => f.a === a && f.b === c)
  assert.equal(wave.decision, 'distinct') // 不同波次
  assert.equal(wave.reason, '不同波次')
})

test('A17 · 原文失败保留具体原因，同合作独立成功才记替代关联，波次/市场/主题不同不冒充恢复', async () => {
  const { makeEvidence } = await import('./pipeline.mjs')
  const now = Date.parse('2026-12-20T12:00:00Z')
  const failed = 'https://www.yystv.cn/n/135'
  const success = 'https://socialbeta.com/campaign/901'
  const review = { batch: '2026-12-20-z', inputHash: 'h', items: [], paused: false }
  // 成功稿的场次依据来自 pool.proposed（品牌帖免费路径 theme/wave），供同场核对。
  const ev = (failedTitle, proposed) => makeEvidence({ input: { items: [] }, review, calendar: { items: [] },
    admission: { items: [{ base: { url: success, brand: '新雨茶馆', ip_name: '风灯邮局', region: 'cn',
      title: '新雨茶馆 × 《风灯邮局》冬雪系列联名陶瓷杯上海门店开售公告' } }], skipped: [] },
    pool: { items: [{ url: failed, unavailable: true, failure: 'HTTP 302', title: failedTitle }], proposed } }, {}, now)
  const sameScene = [{ url: success, brand: '新雨茶馆', ip_name: '风灯邮局', region: 'cn',
    official: { action: '已核官宣' }, theme: '冬雪系列', wave: null }]
  // 同场：双方+波次+市场+主题一致 → 关联；failure 保留 HTTP 302（不被「未取得完整正文」覆盖）。
  const same = ev('新雨茶馆 × 《风灯邮局》冬雪系列联名陶瓷杯上海门店开售', sameScene)
  assert.equal(same.recoveries[0].alternative, success)
  assert.equal(same.recoveries[0].failure, 'HTTP 302')
  // 波次不同：失败稿第二弹，成功稿无波次 → 不关联。
  const wave = ev('新雨茶馆 × 《风灯邮局》第二弹夏日系列联名背包日本门店开售', sameScene)
  assert.equal(wave.recoveries[0].alternative, null)
  assert.match(wave.recoveries[0].basis, /待比/)
  // 市场不同：失败稿日本，成功稿上海 → 不关联。
  const market = ev('新雨茶馆 × 《风灯邮局》冬雪系列联名陶瓷杯日本门店开售', sameScene)
  assert.equal(market.recoveries[0].alternative, null)
  // 主题不同：失败稿标题不含成功稿主题「冬雪系列」→ 不关联。
  const theme = ev('新雨茶馆 × 《风灯邮局》联名陶瓷杯上海门店开售', sameScene)
  assert.equal(theme.recoveries[0].alternative, null)
  // 双方不同：完全无关 → 不关联。
  const diff = ev('清泉书店 × 《海风旅途》星夜系列联名背包日本开售', sameScene)
  assert.equal(diff.recoveries[0].alternative, null)
})
