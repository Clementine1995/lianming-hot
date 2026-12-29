import test from 'node:test'
import assert from 'node:assert/strict'
import {dependencyMatches, sha} from './files.mjs'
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
