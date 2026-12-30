// B9 云端写入验收共用夹具：只走 cloud-adapter + cloud-sql 的生产入口，
// 在 PGlite 隔离库安装真实受信函数（仅冻结时钟），不经本地模拟写入器。
// 文件名不以 .test.mjs 结尾，不会被 `node --test pilot/tests/*.test.mjs` 当作用例收集。
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { now } from '../activity-fixture.mjs'
import { assemble } from '../discover.mjs'
import { qualify, makeMatch, makeEvidence } from '../pipeline.mjs'
import { buildReviewPlan } from '../item-review.mjs'
import { buildChangePlan } from '../activity-plan.mjs'
import { commitCloud, checkAccess, writer, cloudSnapshot, rights } from '../cloud-adapter.mjs'
import { installSQL, inspectSQL } from '../cloud-sql.mjs'
import { sameTables } from '../activity-check.mjs'
import { reconcileEvidence } from '../reconcile.mjs'
import { hash, revision } from '../store.mjs'
import { bodyInput, bindResult } from '../recognition-protocol.mjs'

export const DAY = '2026-12-23'
const CHECKED = new Date(now).toISOString()
const sha = s => createHash('sha256').update(s).digest('hex')
// 只冻结隔离库时钟，生产命令不开放时间覆盖。
const testDDL = installSQL.replaceAll('clock_timestamp()', "'2026-12-23T12:00:00Z'::timestamptz")
const testInspect = inspectSQL.replace(sha(installSQL.split('$writer$')[1]), sha(testDDL.split('$writer$')[1]))
let serial = 0
export const nextBatch = tag => `${DAY}-${tag}${++serial}`

export function doc({ url, title, body, sourceId = 'socialbeta-index', date = DAY }) {
  return { url, title, body, public: true, date, checkedAt: CHECKED, sourceId }
}

export function sc({ frag = 's1', parties, brand, ip, roleBrand = 'brand', roleIp = 'ip', issuer = brand, issuerRefs,
  announcement = 'reported', type = 'collab', market = 'unknown', marketEvidence = [], theme = null,
  wave = null, products = [], events = [], conflicts = [], refs = [1], contextParties } = {}) {
  const participants = parties ?? [
    ...(brand ? [{ name: brand, role: roleBrand, refs }] : []),
    ...(ip ? [{ name: ip, role: roleIp, refs }] : []),
  ]
  return { fragmentId: frag, type, announcement, market, participants,
    ...(contextParties ? { contextParties } : {}),
    ...(issuer ? { issuer: { name: issuer, refs: issuerRefs ?? refs } } : { issuer: null }),
    ...(theme ? { theme: { text: theme, refs } } : { theme: null }),
    wave: wave ?? null, marketEvidence, products, events, conflicts, missing: [] }
}

// 与生产 cloud-daily 一致：permissions=cloud rights、approvals=[]，逐项审核清单先冻结。
export function chain(before, cases, { batch = nextBatch('cw'), covers = [] } = {}) {
  const docs = cases.map((c, i) => {
    const d = { ...doc(c), url: c.url ?? `https://socialbeta.com/campaign/${95000 + serial * 100 + i}` }
    for (const k of ['originalMetadata', 'publisher', 'notice', 'lead', 'photoDigest', 'conflict', 'omit', 'state'])
      if (c[k] !== undefined) d[k] = c[k]
    return d
  })
  const recognition = { batch, version: 1, supplement: [], items: cases.map((c, i) => {
    const d = docs[i], docId = 'd' + (i + 1), inputHash = hash(bodyInput(d))
    const bound = bindResult({ usage: {}, recognition: { stage: 'body', documents: [{ docId, key: 'k' }] },
      object: { schemaVersion: 1, stage: 'body', results: c.scenes.map(s => ({ ...s, docId })) } },
      { input: bodyInput(d), stage: 'body', key: 'k', docId })
    if (bound.reason) throw Error(`协议校验失败：${c.title} ${bound.reason}`)
    return { url: d.url, docId, version: revision(d), origin: 'live',
      body: { status: 'recognized', inputHash, ...bound } }
  }) }
  const raw = { batch, items: docs }
  const assembled = assemble(raw, before, null, now, { native: true, recognition })
  for (const { url, fragmentId, cover } of covers) {
    const row = assembled.pool.proposed.find(p => p.url === url && (!fragmentId || p.fragmentId === fragmentId))
    if (row) row.cover = cover
  }
  const coverProofs = covers.map(({ url, version, fragmentId, cover }) =>
    ({ stage: 'new', url, version, fragmentId, cover, candidates: [{ ...cover, kind: 'article' }] }))
  const qualified = qualify(assembled.pool, before, now)
  const scan = { batch, native: true, local: false, source: hash({ before, raw }) }
  const pin = { source: hash(scan), queue: hash(assembled.queue), result: hash(recognition) }
  const evidence = makeEvidence({ ...qualified, pool: assembled.pool, review: { batch, items: [] } }, {}, now)
  const args = { batch, before, raw, recognition, admission: qualified.admission, input: qualified.input,
    now, scan, pin, queue: assembled.queue, covers: coverProofs, evidence, permissions: rights, approvals: [],
    ...makeMatch({ input: qualified.input, admission: qualified.admission, before }, now) }
  const review = buildReviewPlan(args)
  const frozen = JSON.parse(JSON.stringify({ ...args, review }))
  const plan = buildChangePlan(frozen)
  return { batch, raw, docs, recognition, assembled, ...qualified, evidence, review, plan, frozen, args,
    matches: args.matches, changes: args.changes }
}

// 受信连接的本机替身：同一份 SQL 直接交给 PGlite，不经任何本地写入器。
export async function connection(db) {
  let writes = 0
  const query = async (mode, sql, args) => {
    if (mode === 'write') writes++
    if (mode === 'migrate') { assert.equal(sql, installSQL); return db.exec(testDDL) }
    return (await db.query(sql === inspectSQL ? testInspect : sql, args)).rows
  }
  await checkAccess(query)
  await writer(query, true)
  return { query, writes: () => writes }
}

export function ledger() {
  const store = new Map()
  return { get: k => store.get(k),
    put: (k, v) => { assert.equal(store.has(k), false, '证据重复落盘 ' + k); store.set(k, structuredClone(v)) } }
}

// 提交 + 独立回读：回读走 snapshotSQL，不复用写入器的任何中间结果。
export async function commit(db, result, { conn } = {}) {
  const { query, writes } = conn ?? await connection(db)
  const { get, put } = ledger()
  const opts = { query, plan: result.plan, input: result.frozen, get, put, clock: () => now }
  const res = await commitCloud(opts)
  const independent = (await cloudSnapshot(query, () => now)).value
  assert.ok(sameTables(independent, get('change-after')), '独立回读与写后快照不一致')
  const check = reconcileEvidence({ before: result.frozen.before, plan: result.plan,
    receipts: get('change-receipts'), after: independent, now })
  assert.equal(check.complete, true, JSON.stringify(check.reasons))
  return { res, get, put, opts, query, writes, independent, check }
}