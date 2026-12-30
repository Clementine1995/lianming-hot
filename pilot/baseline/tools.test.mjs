import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {batches, dependencyMatches, sha, widenRecognition, recognitionSummary} from './files.mjs'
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
  assert.equal(widenRecognition(frozen, []), frozen)
  assert.equal(recognitionSummary([], material), null)
  const config = widenRecognition(frozen, ['posts', 'posts'])
  const override = recognitionSummary(['posts', 'posts'], material)
  assert.deepEqual(config.recognition, {titles: ['socialbeta-index', 'posts'], bodies: ['socialbeta-index', 'posts']})
  assert.deepEqual({collect: frozen.collect, dailyCapMicros: frozen.dailyCapMicros},
    {collect: config.collect, dailyCapMicros: config.dailyCapMicros}, '预算与采集开关不得被改动')
  assert.deepEqual(override, {sources: ['posts', 'posts'], material: [{sourceId: 'posts', listed: 210, withBody: 68},
    {sourceId: 'posts', listed: 210, withBody: 68}]})
  assert.deepEqual(frozen.recognition.titles, ['socialbeta-index'], '冻结配置必须原样保留')
  assert.throws(() => recognitionSummary(['ghost'], material), /可用正文/)
  assert.throws(() => recognitionSummary(['missing'], material), /可用正文/)
})

test('补开两个入口用各自当日材料统计，重复运行不翻倍，封存后仍禁止倒读', async t => {
  const {database, now} = await import('../activity-fixture.mjs')
  const {collectionSnapshot} = await import('../collection-migration.mjs')
  const initial = await collectionSnapshot(await database(t), now)
  const config = {collect: true, recognition: {titles: ['socialbeta-index'], bodies: ['socialbeta-index']}}
  const inputs = {initial, config, 'initial-ledger': {_meta: {historicalReserved: 488440}},
    'initial-waiting': [], excerpts: {}, 'title-inputs': {}}
  for (const [i, batch] of batches.entries()) {
    const date = batch.slice(0, 10), cutoff = date + 'T13:00:00.000Z'
    const sourceId = i === 2 ? 'brand-posts' : 'socialbeta-scenes'
    const url = i === 2 ? 'https://www.sina.cn/news/detail/5100000000000001.html' : 'https://socialbeta.com/campaign/' + (90000 + i)
    const doc = {sourceId, url, date, public: true, checkedAt: cutoff, title: '青禾茶社联名礼盒'}
    const raw = {batch, items: [{...doc, body: '青禾茶社与雾港携手发布联名礼盒。'}]}
    const daily = {raw, titles: [doc], time: {cutoff}, discovery: {stats: [], pending: [], complete: 1}, supplement: [], settlements: {}}
    for (const [name, data] of Object.entries(daily)) inputs[batch + '/' + name] = data
  }

  // 子进程保留真实 CLI 的模块加载顺序和 isolation 守卫。冻结材料及输出均在内存中。
  const fixture = `
    import fs from 'node:fs'
    import path from 'node:path'
    import assert from 'node:assert/strict'
    import {batches, out, result, runFile, sha} from './files.mjs'
    const memory = new Map(), files = []
    for (const [key, input] of Object.entries(JSON.parse(fs.readFileSync(0, 'utf8')))) {
      const name = 'input/' + key + '.json', bytes = Buffer.from(JSON.stringify(input))
      files.push({path: name, sha256: sha(bytes)})
      memory.set(path.join(out, 'frozen', name), bytes)
    }
    files.push({source: 'sources.json', sha256: sha(fs.readFileSync('../../sources.json'))})
    memory.set(result('baseline-manifest'), JSON.stringify({revision: 'fixture', code: [], files}))
    const read = fs.readFileSync, exists = fs.existsSync
    const local = p => typeof p === 'string' && p.startsWith(out + path.sep)
    fs.readFileSync = (p, ...args) => local(p) ? memory.get(p) : read(p, ...args)
    fs.existsSync = p => local(p) ? memory.has(p) : exists(p)
    fs.mkdirSync = p => assert.equal(p, path.dirname(runFile('test-repeat')))
    fs.writeFileSync = (p, bytes) => memory.set(p, bytes)
    await import('./replay.mjs')
    const bytes = memory.get(runFile('test-repeat'))
    assert.equal(JSON.parse(memory.get(runFile('test-repeat-seal'))).sha256, sha(bytes))
    const {rounds, recognitionOverride} = JSON.parse(bytes)
    assert.deepEqual(rounds.map(r => r.batch), batches)
    // The last brand post has no verified account in this fixture. Only
    // the first two SocialBeta rows actually require title requests.
    for (const round of rounds.slice(0,2)) {
      assert.equal(round.recognition.summary.calls, 0)
      assert.equal(round.recognition.summary.stopped, '')
      assert(round.gaps.some(g=>g.stage==='new-request'))
      assert(round.recognition.items.some(i=>i.title.reason==='离线缺匹配的历史识别响应'))
    }
    assert.deepEqual(recognitionOverride.material, [
      {sourceId: 'socialbeta-scenes', listed: 2, withBody: 2},
      {sourceId: 'brand-posts', listed: 1, withBody: 1}
    ])
    assert.throws(() => fs.readFileSync(path.join(out, 'frozen', 'input', batches[0], 'raw.json')), /回放输入跨日乱序/)
  `
  execFileSync(process.execPath, ['--input-type=module', '--eval', fixture, 'fixture', 'repeat',
    '--candidate', 'test-order', '--recognize', 'socialbeta-scenes,brand-posts'],
    {cwd: new URL('.', import.meta.url), input: JSON.stringify(inputs), windowsHide: true})
})
