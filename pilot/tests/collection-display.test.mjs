// B8 · A32 写前后展示核对（程序化）。
// 1) complete=true 且 displayMatches=false：写入完成但 Guide 展示不符，只报展示问题，不判写入中断。
// 2) v2 受保护写入不触碰人工扩展（guide/小笺/补图/日历），计划外扩展变动被拒绝。
// 3) 公开投影保留已发布人工攻略、排除撤回项。
import test from 'node:test'
import assert from 'node:assert/strict'
import { fingerprint } from '../../src/collect.js'
import { insert } from '../insert.mjs'
import { projectFingerprint } from '../admission.mjs'
import { hash, shanghai } from '../store.mjs'
import { reconcileRun, reconcileEvidence } from '../reconcile.mjs'
import { liveView } from '../delivery.mjs'
import { snapshotForPreview } from '../../src/serve-snapshot.js'
import { snapshotDigest, snapshotCounts } from '../collection-snapshot.mjs'
import { rehearsal, now } from '../activity-fixture.mjs'

const emptyColumns = { region_scope: null, cities: null, channels: null, last_verified_at: null }

test('A32 · featured 无封面：召回优先下仍进推荐（生成封面兜底），complete 与 displayMatches 均 true', () => {
  const base = {
    title: '测试品牌 × 测试IP 联名', brand: '测试品牌', ip_name: '测试IP',
    url: 'https://socialbeta.com/campaign/99999', source: 'SocialBeta·案例总索引',
    pub_date: '2026-12-23', region: 'cn', category: 'other', brand_track: null,
    collab_type: 'collab', completeness: 5,
    product: null, start_date: null, end_date: null, date_source: null, phase: null,
    image_url: null, also_urls: null, also_sources: null, tier: 'featured',
  }
  base.fingerprint = projectFingerprint(base)
  const before = { local: true, readAt: '2026-12-23T00:00:00.000Z', items: [], details: [], detailsAvailable: true }
  const after = { local: true, readAt: '2026-12-23T01:00:00.000Z', details: [], detailsAvailable: true,
    items: [{ ...base, ...emptyColumns, id: 1, created_at: '2026-12-23T01:00:00.000Z' }] }
  const admission = { batch: shanghai(now) + '-a32', baseline: hash(before.items), poolHash: 'a'.repeat(64),
    items: [{ base, sql: insert(base, [], true) }], skipped: [] }
  const receipts = [{ id: 1, url: base.url }]
  const report = reconcileRun({ before, admission, receipts, after, delivery: null, targets: [], now })
  assert.equal(report.complete, true)            // 写入计数一致
  assert.equal(report.displayMatches, true)      // 召回优先：无封面也进推荐（生成封面兜底）
  assert.equal(report.actual.inserted, 1)
  const row = report.rows.find(r => r.id === 1)
  assert.equal(row.status, '已交付')
  assert.ok(!row.visibilityReason)               // 不再因缺封面报展示问题
  // 写入完成且展示一致：liveView 中该行进入推荐。
  const view = liveView(snapshotForPreview(after), now).get(1)
  assert.equal(view.featured, true)
  assert.ok(view.latestPosition >= 1)            // 最新亦可见
})

test('A32 · v2 写入保留人工扩展，计划外扩展变动被拒绝', async t => {
  const r = await rehearsal(t, { recognize: true, id: '2026-12-23-b8a32', count: 3 })
  await r.run('apply-changes')
  const after = r.get('change-after')
  // 同场追加与新建只动主表/关系，不触碰任何既有扩展（含撤回项）。
  assert.deepEqual(after.details, r.before.details)
  const check = r.get('change-check')
  assert.equal(check.status, 'complete')
  // 篡改写后扩展（改撤回项修订号，仍是合法 v2 快照）→ 独立回读判定计划外变化，complete=false。
  const tampered = structuredClone(after)
  tampered.details[0].revision += 1
  tampered.counts = snapshotCounts(tampered)
  tampered.digest = snapshotDigest(tampered)
  const bad = reconcileEvidence({ before: r.before, plan: r.get('change-plan'), receipts: r.get('change-receipts'), after: tampered, now })
  assert.equal(bad.complete, false)
  assert.ok(bad.reasons.some(x => x.includes('计划外')))
})

test('A32 · 公开投影保留已发布人工攻略、排除撤回项', async t => {
  const r = await rehearsal(t, { recognize: true, id: '2026-12-23-b8a32p', count: 3 })
  await r.run('apply-changes')
  const after = structuredClone(r.get('change-after'))
  // 给 id1 补一条已发布人工攻略（小笺），给 id2 保持撤回。
  after.details = after.details.filter(d => d.collab_id !== 1)
  after.details.push({ collab_id: 1, state: 'published', revision: 1, import_batch: 'manual',
    checked_at: '2026-12-23T01:00:00.000Z', updated_at: '2026-12-23T01:00:00.000Z', image_source: null,
    guide: [{ source: '测试报', url: 'https://example.test/old', quote: '联名陶瓷杯售价29元。', date: '2026-12-23',
      checkedAt: '2026-12-23T01:00:00.000Z', observed: true, fields: ['单品价'], text: '联名陶瓷杯 29元' }],
    events: [], images: [] })
  after.details.sort((a, b) => a.collab_id - b.collab_id)
  after.counts = snapshotCounts(after)
  after.digest = snapshotDigest(after)
  const projected = snapshotForPreview(after)
  const d1 = projected.details.find(d => d.collab_id === 1)
  assert.ok(d1)                                  // 已发布攻略保留
  assert.equal(d1.guide.length, 1)
  assert.equal(d1.guide[0].text, '联名陶瓷杯 29元')
  assert.ok(!projected.details.some(d => d.collab_id === 2)) // 撤回项不进入公开投影
})

test('B8整改 · 已核主题/波次/来源补充经公开投影传到前端（§3 展示路径）', async t => {
  const r = await rehearsal(t, { recognize: true, id: '2026-12-23-b8disp', count: 3 })
  await r.run('apply-changes')
  const beforeProj = snapshotForPreview(r.before)
  const afterProj = snapshotForPreview(r.get('change-after'))

  // 新建活动乙（id3）的已核主题/波次/市场与来源进入公开记录。
  const yi = afterProj.items.find(x => x.id === 3)
  assert.ok(yi, '新建活动应进入公开投影')
  assert.deepEqual(yi.activity, { theme: '冬雪系列', wave: '第二波', market: 'cn' })
  assert.ok(yi.sources.some(s => s.url === 'https://socialbeta.com/campaign/10002'))
  // 商品须独立核准才正式写入；未核商品不凑数（§8），此处不断言商品已写入。

  // 旧活动甲（id1）补充的来源进入公开记录，写前写后公开记录确有变化。
  const jiaAfter = afterProj.items.find(x => x.id === 1)
  const jiaBefore = beforeProj.items.find(x => x.id === 1)
  assert.ok(jiaAfter.sources.some(s => s.url === 'https://socialbeta.com/campaign/10001'))
  assert.ok(!jiaBefore.sources?.some(s => s.url === 'https://socialbeta.com/campaign/10001'))
  assert.notDeepEqual(jiaAfter, jiaBefore)
  // 身份保留：收藏/分享/别名搜索依赖的 id 与 url 不变。
  assert.equal(jiaAfter.url, 'https://example.test/old')
  assert.equal(jiaAfter.brand, '喜茶')

  // 不暴露管理关系表、原稿与审核记录。
  assert.ok(!afterProj.relations)
  const json = JSON.stringify(afterProj)
  for (const leak of ['evidence', 'raw_response', 'collection_candidates', 'collection_operations', 'fragment_id', 'doc_id'])
    assert.ok(!json.includes(leak), '公开投影泄露私有字段 ' + leak)
  // 撤回项仍不公开。
  assert.ok(!afterProj.details.some(d => d.collab_id === 2))

  // 完整路径：公开快照经前端 publicData 后仍携带已核活动信息。
  const { publicData } = await import('../../guide/cloud.js')
  const view = publicData(afterProj)
  const yiView = view.items.find(x => x.id === 3)
  assert.deepEqual(yiView.activity, { theme: '冬雪系列', wave: '第二波', market: 'cn' })
  assert.ok(yiView.sources.some(s => s.url === 'https://socialbeta.com/campaign/10002'))
})