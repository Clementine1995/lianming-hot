// 存量参与方关系为空时，追加来源同时补齐缺失关系 —— 走真实 B9 受信函数 SQL + PGlite。
import test from 'node:test'
import assert from 'node:assert/strict'
import { database, now } from '../activity-fixture.mjs'
import { collectionSnapshot } from '../collection-migration.mjs'
import { doc, sc, chain, commit } from './cloud-harness.mjs'

test('B9 真实受信函数：追加来源可补入存量缺失的参与方关系，独立回读一致', async t => {
  const db = await database(t)
  // 模拟历史存量仅有主表 brand/ip_name，参与方关系表为空。
  await db.exec("DELETE FROM collab_participants WHERE collab_id=1")
  // 存量主表品牌用带英文后缀的写法，避免与新稿指纹完全相同被准入按重复跳过。
  await db.exec("UPDATE collabs SET brand='喜茶 HEYTEA', title='喜茶 × 原神 第二波联名', fingerprint='bi:原神|喜茶 HEYTEA|2026-12' WHERE id=1")
  const before = await collectionSnapshot(db, now)
  assert.equal(before.relations.collab_participants.filter(p => p.collab_id === 1).length, 0)
  const url = 'https://socialbeta.com/campaign/97011'
  const result = chain(before, [{
    ...doc({ url, title: '喜茶原神第二波联名礼盒上市', body: '喜茶今日官宣携手原神推出第二波联名礼盒，售价29元。' }),
    scenes: [sc({ brand: '喜茶', ip: '原神', issuer: '喜茶', announcement: 'claimed',
      products: [{ name: '联名礼盒', refs: [1] }] })],
  }])
  assert.equal(result.admission.items.length, 1, JSON.stringify(result.admission.skipped))
  const append = result.plan.operations.find(o => o.kind === 'append')
  assert.ok(append, JSON.stringify(result.plan.skipped))
  assert.equal(append.target.collab_id, 1)
  assert.deepEqual(append.after.participants.map(p => [p.name, p.role, p.position]).sort((a, b) => a[2] - b[2]),
    [['喜茶', 'brand', 1], ['原神', 'ip', 2]], '追加时按主表已有主体补齐关系')
  const done = await commit(db, result)
  assert.equal(done.check.complete, true, JSON.stringify(done.check.reasons))
  const parts = done.independent.relations.collab_participants.filter(p => p.collab_id === 1)
  assert.deepEqual(parts.map(p => [p.original_name, p.role]).sort((a, b) => a[0].localeCompare(b[0], 'zh-CN')),
    [['喜茶', 'brand'], ['原神', 'ip']])
  assert.ok(done.independent.relations.collab_sources.some(s => s.collab_id === 1 && s.original_url === url),
    '新来源写入')
})
