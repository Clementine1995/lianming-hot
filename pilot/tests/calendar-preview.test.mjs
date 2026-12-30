// 「已官宣·日期待定」：IP×IP 双主体写入主表，且未定档的正式预告能进入日历的即将上新。
import test from 'node:test'
import assert from 'node:assert/strict'
import { chain, doc, sc } from './cloud-harness.mjs'
import { upcomingPreview } from '../admission.mjs'
import { statusFor } from '../../guide/status.js'
import { announcedWithoutDate } from '../../guide/date-evidence.js'
import { database, now as fixtureNow } from '../activity-fixture.mjs'
import { collectionSnapshot } from '../collection-migration.mjs'

// cloud-harness 固定时钟为 2026-12-23；公告日与测试日都在同一自然日内。
const DAY = '2026-12-23'
const now = Date.parse(DAY + 'T12:00:00Z')
const title = '国民手游《王者荣耀》联动国民级IP！喜羊羊实机首曝'
const body = '《王者荣耀》官方近日发布多个预告视频，宣布将联动国民级别IP《喜羊羊与灰太狼》。\n' +
  '据了解，此次联动将会推出四款新皮肤：孙权-喜羊羊；嫦娥-美羊羊；阿轲-红太狼；高渐离-灰太狼。'
const scene = {
  fragmentId: 's1', type: 'collab', announcement: 'claimed', market: 'unknown', marketEvidence: [],
  participants: [{ name: '王者荣耀', role: 'ip', refs: [1] }, { name: '喜羊羊与灰太狼', role: 'ip', refs: [1] }],
  contextParties: [], issuer: { name: '王者荣耀', refs: [1] }, theme: null, wave: null,
  products: [], events: [], conflicts: [], missing: []
}

test('IP×IP 联动在识别同为 ip 时主表写全双方；缺日期但未写待定的上线报道不标未定档', async t => {
  const before = await collectionSnapshot(await database(t), fixtureNow)
  const result = chain(before, [{ ...doc({ url: 'https://www.gamersky.com/news/202612/2281344.shtml', title, body, date: DAY }), scenes: [scene] }], { batch: DAY + '-preview1' })
  assert.equal(result.admission.items.length, 1, JSON.stringify(result.admission.skipped))
  assert.equal(result.review.items[0]?.status, 'PASS', JSON.stringify(result.review.items))
  assert.equal(result.plan.operations.length, 1, JSON.stringify(result.plan.skipped))
  const { main, participants } = result.plan.operations[0].after
  assert.deepEqual([main.brand, main.ip_name], ['王者荣耀', '喜羊羊与灰太狼'])
  assert.deepEqual(participants.map(p => [p.name, p.role]), [['王者荣耀', 'ip'], ['喜羊羊与灰太狼', 'ip']])
  assert.deepEqual([main.start_date, main.end_date, main.date_source, main.phase], [null, null, null, null])
  // 这条稿件正文只写「将推出」，没有写日期待定；活动实际已于 28 日上线，不能仅因缺日期就标未定档。
  const item = { ...main, cloudId: 656, date: main.pub_date }
  item.status = statusFor(item, DAY)
  assert.equal(item.status.events.length, 0)
  assert.equal(announcedWithoutDate(item, DAY), false)
  // 原文明确写「尚未定档」的预告才标 upcoming，并进入日历的即将上新。
  const pending = chain(before, [{ ...doc({ url: 'https://socialbeta.com/campaign/88003', title: '三全 × 喜羊羊与灰太狼 联名预告',
    body: '三全发布与喜羊羊与灰太狼的联名预告，将推出联名汤圆，尚未定档。', date: DAY }),
    scenes: [sc({ brand: '三全', ip: '喜羊羊与灰太狼', issuer: '三全', announcement: 'claimed' })] }], { batch: DAY + '-preview2' })
  const pMain = pending.plan.operations[0].after.main
  assert.equal(pMain.phase, 'upcoming')
  const pItem = { ...pMain, cloudId: 999, date: pMain.pub_date, status: statusFor({ ...pMain, date: pMain.pub_date }, DAY) }
  assert.equal(announcedWithoutDate(pItem, DAY), true)
  assert.equal(announcedWithoutDate({ ...pItem, date: '2026-11-01' }, DAY), false)
  assert.equal(announcedWithoutDate({ ...pItem, phase: null }, DAY), false)
  assert.equal(announcedWithoutDate({ ...pItem, brand: '' }, DAY), false)
})

test('未定档预告只在原文明确写日期待定且非已发售语境成立，缺日期不等于未定档', () => {
  const live = { brand: '王者荣耀', ip_name: '喜羊羊与灰太狼', title, body, scene, pub_date: '2026-12-22' }
  assert.equal(upcomingPreview(live, now), false, '只说将推出、没写日期待定的上线报道不能标未定档')
  const base = { ...live, body: body + ' 官方表示具体上线日期尚未确定。' }
  assert.equal(upcomingPreview(base, now), true)
  for (const patch of [
    { brand: null },
    { pub_date: '2026-10-31' },
    { scene: { ...scene, announcement: 'reported' } },
    { scene: { ...scene, type: 'licensing' } },
    { scene: { ...scene, issuer: { name: '第三方媒体' } } },
    { body: '《影之刃零》联名手柄玩家返图！日期待定。' },
    { title: '三全把美羊羊和沸羊羊煮一锅了？', body: '三全携手喜羊羊与灰太狼推出系列汤圆。' }
  ]) assert.equal(upcomingPreview({ ...base, ...patch }, now), false, JSON.stringify(patch))
})
