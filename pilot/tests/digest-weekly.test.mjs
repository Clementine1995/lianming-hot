import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { execute } from '../daily.mjs'
import { discover } from '../discover.mjs'
import { parseDigestSection } from '../../src/digest.js'

const sources = JSON.parse(readFileSync(new URL('../../sources.json', import.meta.url))).sources
const source = id => sources.find(s => s.id === id)
const date = '2026-12-23'
const digest = 'canbaodian-weekly', news = 'so-news'
// 定向扫描信源已从 sources.json 下线；补搜配置移到 supplement，这里用最小夹具跑原扫描/补搜回归。
const newsSource = { id: news, type: 'search', tier: 'discovery', name: '360资讯·补搜',
  urlTemplate: 'https://news.so.com/ns?q={keyword}&rank=rank_time&src=srp&fr=none',
  keywords: ['联名'], delayMs: 0 }
const issueId = 'LF8QQL6F0519EGA0'
const issueUrl = `https://m.163.com/dy/article/${issueId}.html`
const issueTitle = '一周茶咖大事件 12月28日'
const fixture = readFileSync(new URL('../../test/fixtures-digest-d.html', import.meta.url), 'utf8')
  .replace('<html>', `<html><head><title>${issueTitle}</title></head>`)

const target3 = {
  url: 'https://socialbeta.com/campaign/94003',
  title: '奈雪的茶携手堆堆推出联名主题店',
  body: '奈雪的茶携手堆堆正式公布联名主题店与限定杯套，11月28日起在上海门店开售。',
}
const target7 = {
  url: 'https://socialbeta.com/campaign/94007',
  title: '柠季与Ddung 冬己娃娃联名推出限定杯套',
  body: '柠季与Ddung 冬己娃娃正式公布联名主题店与限定杯套，12月1日起在全国门店开售。',
}

const people = title => title.startsWith('奈雪')
  ? ['奈雪的茶', '堆堆'] : ['柠季', 'Ddung 冬己娃娃']

function weekly(html = fixture) {
  const pages = new Map([
    [source(digest).url, 'window.doc_list_data = ' +
      JSON.stringify([{ docid: issueId, title: issueTitle, ptime: date }])],
    [issueUrl, html],
    [target3.url, `<title>${target3.title}｜SocialBeta</title><div class="info_cam">${date}</div>` +
      `<div class="cont_cam"><div class="content">${target3.body}</div></div>`],
    [target7.url, `<title>${target7.title}｜SocialBeta</title><div class="info_cam">${date}</div>` +
      `<div class="cont_cam"><div class="content">${target7.body}</div></div>`],
  ])
  const searchPage = x => `<div class="res-list"><a href="${x.url}" title="${x.title}"></a>` +
    `<p class="summary">简介</p></div>`

  const answer = (d, stage) => {
    const title = d.title ?? ''
    const isTarget = title === target3.title || title === target7.title
    if (stage === 'title') {
      if (!isTarget) return { docId: d.docId, type: 'uncertain', announcement: 'unknown', participants: [],
        market: 'unknown', needsBody: true, missing: [] }
      const [brand, ip] = people(title)
      return { docId: d.docId, type: 'collab', announcement: 'reported', market: 'unknown', needsBody: true,
        participants: [{ name: brand, role: 'brand', refs: [0] }, { name: ip, role: 'ip', refs: [0] }], missing: [] }
    }
    if (!isTarget) return { docId: d.docId, fragmentId: 's1', type: 'uncertain', announcement: 'unknown',
      market: 'unknown', participants: [], issuer: null, products: [], events: [], conflicts: [], missing: [] }
    const [brand, ip] = people(title)
    return { docId: d.docId, fragmentId: 's1', type: 'collab', announcement: 'reported', market: 'unknown',
      participants: [{ name: brand, role: 'brand', refs: [1] }, { name: ip, role: 'ip', refs: [1] }],
      issuer: null, products: [{ name: '限定杯套', refs: [1] }], events: [], conflicts: [], missing: [] }
  }

  const reads = [], sent = [], available = new Set([target3, target7])
  const read = async url => {
    reads.push(url)
    if (pages.has(url)) return pages.get(url)
    if (url.startsWith('https://news.so.com/')) {
      const q = decodeURIComponent(url)
      if (available.has(target3) && /堆堆/.test(q) && /奈雪的茶/.test(q)) return searchPage(target3)
      if (available.has(target7) && /Ddung/.test(q) && /柠季/.test(q)) return searchPage(target7)
      return ''
    }
    return ''
  }
  const model = { send: async (_, payload, objectMode) => {
    if (!payload) return 2000000
    assert.equal(objectMode, true)
    const { stage, documents } = JSON.parse(JSON.parse(payload).messages[1].content)
    const results = documents.toReversed().map(d => answer(d, stage))
    const response = { schemaVersion: 1, stage, results }
    sent.push({ stage, documents, response })
    return { usage: { input: 100, hit: 0, output: 50 }, rows: [response] }
  } }
  const disk = { 'ledger.json': { _meta: { historicalReserved: 488440 } },
    'deepseek.json': { collect: true, recognition: { titles: [digest, news], bodies: [digest, news] } } }
  const storage = { read: (k, v) => structuredClone(disk[k] ?? v), save: (k, v) => { disk[k] = JSON.parse(JSON.stringify(v)) } }
  let now = Date.parse(date + 'T12:00:00.000Z')
  let batch = date + '-weekly'
  const run = (mode, ...args) => execute(['--' + mode, '--batch', batch, ...args], {
    clock: () => now, storage, model, readArticle: read, delayMs: 0,
    collect: opts => discover({ ...opts, read, delayMs: 0, sources: [source(digest), newsSource] }),
  })
  const get = k => storage.read('daily/' + batch + '/' + k + '.json')
  function nextDay() {
    now += 86400000
    batch = new Date(now).toISOString().slice(0, 10) + '-weekly'
    reads.length = 0
    sent.length = 0
  }
  return { run, get, nextDay, reads, sent, available, pages, disk }
}

test('餐宝典周刊：第3、7条分别拆出、各自定向查找并进入正常准入，周刊本身不冒充官宣', async () => {
  const { run, get, reads } = weekly()
  await run('scan', '--sources', [digest, news].join(','))
  const raw = get('raw')
  const issue = raw.issues?.find(x => x.url === issueUrl)
  assert.ok(issue, '周刊整篇应保留在 raw.issues')
  assert.deepEqual(issue.digestLeads.map(x => [x.n, x.pair, x.brand, x.partner]),
    [[3, '奈雪的茶 × 堆堆', '奈雪的茶', '堆堆'], [7, '柠季 × Ddung 冬己娃娃', '柠季', 'Ddung 冬己娃娃']])
  assert.ok(issue.digestLeads.every(x => x.quote && x.url === issueUrl + '#d' + x.n))
  const pending = get('discovery').pending
  const leads = pending.filter(x => String(x.url || '').startsWith(issueUrl + '#d'))
  assert.deepEqual(leads.map(x => x.itemNo).sort((a, b) => a - b), [3, 7])
  assert.deepEqual(leads.map(x => x.pair).sort(), ['奈雪的茶 × 堆堆', '柠季 × Ddung 冬己娃娃'].sort())
  assert.ok(leads.every(x => x.quote && /周刊/.test(x.reason)))

  await run('recognize')
  const recognition = get('recognition')
  assert.deepEqual(recognition.waiting, [])
  const searches = recognition.summary.searches
  assert.equal(searches.length, 2, JSON.stringify(searches))
  const s3 = searches.find(x => x.leads?.some(l => l.n === 3))
  const s7 = searches.find(x => x.leads?.some(l => l.n === 7))
  assert.ok(s3 && s7)
  assert.deepEqual(s3.urls, [target3.url])
  assert.deepEqual(s7.urls, [target7.url])
  assert.deepEqual(s3.leads.map(l => [l.n, l.pair, l.url]), [[3, '奈雪的茶 × 堆堆', issueUrl + '#d3']])
  assert.deepEqual(s7.leads.map(l => [l.n, l.pair, l.url]), [[7, '柠季 × Ddung 冬己娃娃', issueUrl + '#d7']])
  assert.ok(s3.leads[0].quote.includes('堆堆') && s7.leads[0].quote.includes('Ddung 冬己娃娃'))
  assert.ok(reads.some(u => u.includes('news.so.com') && decodeURIComponent(u).includes('堆堆')))
  assert.ok(reads.some(u => u.includes('news.so.com') && decodeURIComponent(u).includes('Ddung')))

  const planned = await run('plan', '--no-images')
  const admission = get('admission')
  assert.equal(admission.items.length, 2, JSON.stringify(admission.skipped))
  assert.deepEqual(admission.items.map(i => i.base.url).sort(), [target3.url, target7.url].sort())
  assert.ok(!JSON.stringify(admission.items).includes(issueUrl))
  assert.equal(planned.planned, 2)
})

test('周刊解析：同一段与跨段合作方、普通新品和常规营销区分，并保留原文映射', () => {
  const html = readFileSync(new URL('../../test/fixtures-digest-d.html', import.meta.url), 'utf8')
  const leads = parseDigestSection(html)
  assert.deepEqual(leads.map(x => [x.n, x.pair, x.brand, x.partner]),
    [[3, '奈雪的茶 × 堆堆', '奈雪的茶', '堆堆'], [7, '柠季 × Ddung 冬己娃娃', '柠季', 'Ddung 冬己娃娃']])
  assert.ok(leads[0].quote.includes('携手潮玩品牌堆堆') && leads[0].desc.includes('限定杯套'))
  assert.ok(leads[1].quote.includes('Ddung 冬己娃娃') && leads[1].desc.includes('12月1日'))
  assert.ok(!leads.some(x => /古茗|霸王茶姬|瑞幸|沪上阿姨|茶百道|书亦/.test(x.pair)))
})

test('周刊线索证据不足时不直接准入，保留两条独立补查记录与待办', async () => {
  const { run, get, available } = weekly()
  available.clear()
  await run('scan', '--sources', [digest, news].join(','))
  await run('recognize')
  const recognition = get('recognition')
  assert.equal(recognition.summary.searches.length, 2)
  for (const s of recognition.summary.searches) {
    assert.equal(s.reason, '未取得新的适配原文')
    assert.deepEqual(s.urls, [])
    assert.equal(s.leads.length, 1)
    assert.ok([3, 7].includes(s.leads[0].n) && s.leads[0].url.startsWith(issueUrl + '#d'))
  }
  const todos = recognition.waiting.filter(w => w.stage === 'search')
  assert.deepEqual(todos.map(w => w.url), [issueUrl + '#d3', issueUrl + '#d7'])
  assert.ok(todos.every(w => w.reason === '未取得新的适配原文' && w.since === date))
  const planned = await run('plan', '--no-images')
  assert.equal(planned.planned, 0)
  assert.equal(get('admission').items.length, 0)
  assert.ok(!JSON.stringify(get('admission').items).includes(issueUrl))
})

test('周刊补搜关闭时分条保留，掉榜后没有新标题也能续查，只结清有独立原文的那场', async () => {
  const { run, get, nextDay, pages, disk, reads, available } = weekly()
  const scope = disk['deepseek.json'].recognition
  scope.bodies = [digest]
  const scan = () => run('scan', '--sources', [digest, news].join(','))
  const todo = () => disk['recognition-pending-local.json'].filter(w => w.stage === 'search')
  await scan()
  await run('recognize')
  assert.deepEqual(todo().map(w => w.url), [issueUrl + '#d3', issueUrl + '#d7'])
  assert.ok(todo().every(w => w.reason.includes('未启用') && w.since === date))
  assert.ok(!reads.some(u => /堆堆|Ddung/.test(decodeURIComponent(u))))

  nextDay()
  pages.set(source(digest).url, 'window.doc_list_data = []')
  scope.bodies = [digest, news]
  available.delete(target7)
  await scan()
  assert.deepEqual(get('titles'), [])
  await run('recognize')
  const searches = get('recognition').summary.searches
  assert.deepEqual(searches.map(s => s.leads[0].n), [3, 7])
  assert.deepEqual(searches[0].urls, [target3.url])
  assert.deepEqual(todo().map(w => [w.url, w.since]), [[issueUrl + '#d7', date]])
  assert.equal((await run('plan', '--no-images')).planned, 1)
  assert.deepEqual(get('admission').items.map(i => i.base.url), [target3.url])

  nextDay()
  available.add(target7)
  await scan()
  await run('recognize')
  assert.deepEqual(get('recognition').summary.searches.map(s => s.urls), [[target7.url]])
  assert.deepEqual(todo(), [])
  assert.equal((await run('plan', '--no-images')).planned, 1)
  assert.deepEqual(get('admission').items.map(i => i.base.url), [target7.url])
})

test('仅采周刊或识别次数用尽，未完成的整篇识别与两条补查独立留存', async () => {
  for (const limited of [false, true]) {
    const { run, get, reads } = weekly()
    await run('scan', '--sources', limited ? [digest, news].join(',') : digest)
    await run('recognize', ...(limited ? ['--max-calls', '1'] : []))
    const { waiting } = get('recognition')
    assert.deepEqual(waiting.filter(w => w.stage === 'search').map(w => w.url), [issueUrl + '#d3', issueUrl + '#d7'])
    if (limited) assert.ok(waiting.some(w => w.url === issueUrl && w.stage === 'body'))
    assert.ok(!reads.some(u => /堆堆|Ddung/.test(decodeURIComponent(u))))
  }
})

test('已找到独立原文但只够识别标题，次日重读完成后结清对应条目且不重复补搜', async () => {
  const { run, get, nextDay, pages, reads, available } = weekly()
  const scan = () => run('scan', '--sources', [digest, news].join(','))
  await scan()
  await run('recognize', '--max-calls', '4')
  const deferred = get('recognition').waiting
  assert.deepEqual(deferred.filter(w => w.stage === 'search').map(w => w.itemNo), [3, 7])
  assert.equal(deferred.filter(w => w.stage === 'body').length, 2)

  nextDay()
  pages.set(source(digest).url, 'window.doc_list_data = []')
  available.clear()
  await scan()
  await run('recognize')
  assert.deepEqual(get('recognition').waiting, [])
  assert.ok(!reads.some(u => /堆堆|Ddung/.test(decodeURIComponent(u))))
  assert.equal((await run('plan', '--no-images')).planned, 2)
})

test('只有补搜入口获识别授权也可从已清洗的周刊线索查证，不发送未授权的周刊正文', async () => {
  const { run, get, disk, sent } = weekly()
  disk['deepseek.json'].recognition = { titles: [news], bodies: [news] }
  await run('scan', '--sources', [digest, news].join(','))
  await run('recognize')
  assert.deepEqual(get('recognition').summary.searches.map(s => s.urls), [[target3.url], [target7.url]])
  assert.ok(sent.every(r => r.documents.every(d => d.title !== issueTitle)))
  assert.equal((await run('plan', '--no-images')).planned, 2)
})

test('普通新品不占补搜名额，名称保留冒号和空格，超出原有三组上限的条目掉榜后优先续查', async () => {
  const html = '<div class="article-body"><p>一周典型新品与联名</p>' +
    '<p>1、古茗｜推出新品草莓和古茗招牌奶茶。</p>' +
    '<p>2、云间茶社｜与《崩坏：星穹铁道》合作推出联名周边。</p>' +
    '<p>3、奈雪的茶｜奈雪的茶×堆堆推出联名主题店。</p><p>12.28正式发售。</p>' +
    '<p>4、冰室｜与Moon Land联名推出限定礼盒。</p>' +
    '<p>5、柠季｜冬季新品计划公布。</p><p>与Ddung 冬己娃娃联名推出限定杯套。</p></div>'
  const { run, get, nextDay, pages, available, reads } = weekly(html)
  const scan = () => run('scan', '--sources', [digest, news].join(','))
  available.clear()
  await scan()
  await run('recognize')
  const first = get('recognition')
  assert.deepEqual(first.summary.searches.map(s => s.leads[0].n), [2, 3, 4, 5])
  assert.ok(first.summary.searches[0].query.includes('崩坏：星穹铁道'))
  assert.ok(first.summary.searches[2].query.includes('Moon Land'))
  assert.match(first.summary.searches[3].reason, /限额/)
  assert.ok(!reads.some(u => decodeURIComponent(u).includes('Ddung')))
  assert.equal(first.summary.waitingByStage.search, 4)

  nextDay()
  pages.set(source(digest).url, 'window.doc_list_data = []')
  available.add(target7)
  await scan()
  await run('recognize')
  const second = get('recognition')
  assert.deepEqual(second.summary.searches[0].urls, [target7.url])
  assert.deepEqual(second.waiting.map(w => w.itemNo), [2, 3, 4])
})

test('补搜原文只谈意向时保留对应待办，另一场可以正常进入计划', async () => {
  const { run, get, pages } = weekly()
  pages.set(target3.url, pages.get(target3.url).replace(target3.body, '奈雪的茶与堆堆宣布达成联名限定杯套合作意向。'))
  await run('scan', '--sources', [digest, news].join(','))
  await run('recognize')
  const report = get('recognition')
  assert.deepEqual(report.summary.searches[0].urls, [target3.url])
  assert.deepEqual(report.waiting.map(w => w.url), [issueUrl + '#d3'])
  assert.equal((await run('plan', '--no-images')).planned, 1)
  assert.deepEqual(get('admission').items.map(i => i.base.url), [target7.url])
})

test('复合名称在周刊与原文仅空格不同，按原文中的实际主体核实', async () => {
  const { run, get } = weekly(fixture.replace('Ddung 冬己娃娃', 'Ddung冬己娃娃'))
  await run('scan', '--sources', [digest, news].join(','))
  await run('recognize')
  const report = get('recognition')
  assert.deepEqual(report.summary.searches[1].urls, [target7.url])
  assert.deepEqual(report.waiting, [])
  assert.equal((await run('plan', '--no-images')).planned, 2)
  assert.equal(get('admission').items.find(i => i.base.url === target7.url).base.ip_name, 'Ddung 冬己娃娃')
})

test('周刊联系邮箱按正文规则清除，敏感正文和错误规范链接不能从二次解析进入补查', async () => {
  const contact = '<p>商务联系邮箱：fixture@example.org</p>'
  const start = fixture.slice(0, fixture.indexOf('<p><strong>4、'))
  const end = '</div></body></html>'
  for (const [html, count] of [
    [start + contact + end, 1],
    [start + contact + '<p>正文继续。</p>' + end, 0],
    [fixture.replace('<head>', '<head><link rel="canonical" href="https://m.163.com/dy/article/OTHER123456789.html">'), 0],
  ]) {
    const { run, get, available, disk, reads, sent } = weekly(html)
    available.clear()
    await run('scan', '--sources', [digest, news].join(','))
    await run('recognize')
    assert.equal(get('discovery').pending.filter(x => x.itemNo).length, count)
    assert.equal(get('recognition').summary.searches.length, count)
    assert.ok(!JSON.stringify([disk, reads, sent]).includes('fixture@example.org'))
  }
})
