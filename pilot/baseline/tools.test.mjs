import test from 'node:test'
import assert from 'node:assert/strict'
import {dependencyMatches, sha, widenRecognition} from './files.mjs'
import {confirmedSources, matchesRole, traces} from './trace.mjs'

test('代码依赖允许 Git 换行转换，内容变化仍然失败', () => {
  const lf = Buffer.from('第一行\nsecond\n')
  const crlf = Buffer.from('第一行\r\nsecond\r\n')
  assert.notEqual(sha(lf), sha(crlf))
  assert(dependencyMatches(crlf, sha(lf)))
  assert(dependencyMatches(lf, sha(crlf)))
  assert(!dependencyMatches(Buffer.from('第一行\r\nsecond \r\n'), sha(lf)))
  assert(!dependencyMatches(Buffer.from('第一行\nsecond'), sha(lf)))
})

test('评分只对明确留空的角色接受其他有效角色，回读角色仍须已知', () => {
  assert(matchesRole(null, 'character'))
  assert(matchesRole('brand', 'brand'))
  assert(!matchesRole('brand', 'ip'))
  assert(!matchesRole(undefined, 'ip'))
  for (const role of [null, '', 'unknown', 'invalid']) assert(!matchesRole(null, role))
})

test('按已确认的操作区分新建、分场、只补来源及未写入的计划', () => {
  const operations = ['create', 'split', 'append', 'create'].map((kind, i) => ({
    kind, operation_id: i, sources: [{original_url: 'https://example.test/' + i}]
  }))
  const rows = operations.map(({operation_id}) => ({
    operation_id, collab_id: 12, status: operation_id === 3 ? 'failed' : 'confirmed'
  }))
  const rounds = [{plan: {operations}, readback: {rows}}]
  assert.deepEqual([...confirmedSources(rounds, ['create', 'split'])], ['https://example.test/0', 'https://example.test/1'])
  assert.deepEqual([...confirmedSources(rounds, ['append'])], ['https://example.test/2'])
})

test('缺少同组结算缓存时，每篇原文都能追到本批材料缺口', () => {
  const items = ['d1', 'd2', 'd3'].map(docId => ({docId, url: 'https://example.test/' + docId}))
  const documents = items.slice(0, 2).map(({docId}) => ({docId, key: docId + '-key'}))
  const round = {
    batch: '2026-12-26-fixture', recognition: {items, excluded: []},
    gaps: [{stage: 'new-request', id: 'request', documents}],
    admission: {skipped: [], items: []}, matches: [], queue: [],
    review: {items: []}, plan: {operations: []}
  }
  const result = traces(round, {titles: [], raw: {items: []}, supplement: [], discovery: {}})
  for (const {url, docId} of items.slice(0, 2)) {
    const trace = result.get(url)
    assert.equal(trace.stop[0], 6)
    assert.deepEqual(trace.gaps.map(g => g.docId), [docId])
  }
  assert.deepEqual(result.get(items[2].url).gaps, [])
})

test('补做识别只加宽冻结配置的识别范围，缺正文材料时拒绝', () => {
  const frozen = {collect: true, dailyCapMicros: 1000000, recognition: {titles: ['socialbeta-index'], bodies: ['socialbeta-index']}}
  const material = {posts: {listed: 210, withBody: 68}, ghost: {listed: 4, withBody: 0}}
  const same = widenRecognition(frozen, [], material)
  assert.equal(same.config, frozen)
  assert.equal(same.override, null)
  const {config, override} = widenRecognition(frozen, ['posts', 'posts'], material)
  assert.deepEqual(config.recognition, {titles: ['socialbeta-index', 'posts'], bodies: ['socialbeta-index', 'posts']})
  assert.deepEqual({collect: frozen.collect, dailyCapMicros: frozen.dailyCapMicros},
    {collect: config.collect, dailyCapMicros: config.dailyCapMicros}, '预算与采集开关不得被改动')
  assert.deepEqual(override, {sources: ['posts', 'posts'], material: [{sourceId: 'posts', listed: 210, withBody: 68},
    {sourceId: 'posts', listed: 210, withBody: 68}]})
  assert.deepEqual(frozen.recognition.titles, ['socialbeta-index'], '冻结配置必须原样保留')
  assert.throws(() => widenRecognition(frozen, ['ghost'], material), /可用正文/)
  assert.throws(() => widenRecognition(frozen, ['missing'], material), /可用正文/)
})
