import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { fileURLToPath } from 'node:url'
import { extractGuide } from '../../src/guide.js'
import { cases, hits } from './cases.mjs'
import { prepare, reserve, verify, officialKey, request } from './model.mjs'
import { grouped, offers } from './group.mjs'
import { poster, sourceLinks, articleImages } from './poster.mjs'

const path = p => new URL(p, import.meta.url)
const read = p => JSON.parse(readFileSync(p, 'utf8'))
const cost = n => (n / 1e6).toFixed(6)
const count = flags => flags.filter(Boolean).length

export function plan(jobs) {
  const total = jobs.reduce((n, job) => n + reserve(job.payload), 0)
  if (jobs.length > 11 || total > 200000) throw Error('超过单轮 11 篇或 0.20 元预留上限，本轮未发送')
  return total
}

// 自带样本仅在内容、提示和参数与首轮一致时回放，变更不自动付费重跑。
function samples(input) {
  if (input) {
    const doc = read(input)
    return [{ doc, label: doc.title, checks: [], group: '新输入' }]
  }
  const items = read(path('../../data/lianming.json')).items
  const cache = read(path('../../data/guide-cache.json'))
  return cases.map(([label, url, checks, group = '主样本']) => ({
    label, checks, group, doc: { ...items.find(i => i.url === url), body: cache[url]?.text },
  }))
}

export function compare(input, useGroups = false) {
  const recorded = ['trial.jsonl','round2.jsonl'].flatMap(p =>
    readFileSync(path(p), 'utf8').trim().split(/\r?\n/).map(s => JSON.parse(s)))
  return samples(input).map(({ doc, label, checks, group }) => {
    const { id, lines, payload } = (useGroups ? grouped : prepare)(doc)
    const file = path('local/' + id + '.json')
    const record = recorded.find(r => r.id === id) || (existsSync(file) ? read(file) : null)
    if (record && (record.pending || record.id !== id)) throw Error('存在未完成请求，请先核账，已阻止重复调用')
    const base = extractGuide(doc, doc.body)
    const { facts, rejected } = (useGroups ? offers : verify)(lines, record?.rows || [])
    return { id, lines, payload, file, label, url: doc.url, date: doc.date, checks, group,
      base, facts, useGroups, rejected: [...(record?.rejected || []), ...rejected], usage: record?.usage,
      rule: hits(checks, base, true), model: hits(checks, facts) }
  })
}

async function live(jobs, total) {
  const key = officialKey()
  const before = await request(key)
  if (before < total) throw Error('余额不足以预留整轮费用')
  mkdirSync(path('local/'), { recursive: true })
  let used = 0, balance = before
  for (const { file, id, label, lines, payload, useGroups, ranges } of jobs) {
    // 先独占写入占位，超时或异常时也不自动重发。
    writeFileSync(file, '{"pending":true}', { flag: 'wx' })
    const { usage, rows } = await request(key, payload)
    if (useGroups || ranges) {
      writeFileSync(file, JSON.stringify({ id, usage, rows }))
    } else {
      const { facts, rejected } = verify(lines, rows)
      const accepted = facts.map(f => [f.type, f.subject, f.amount, f.refs])
      writeFileSync(file, JSON.stringify({ id, usage, rows: accepted, rejected }))
    }
    used += reserve(payload)
    balance = await request(key)
    console.log(`${label}　输入 ${usage.input} / 输出 ${usage.output} / 命中缓存 ${usage.hit}`)
    if (before - balance > used + 10000 || balance < total - used) throw Error('余额异常，停止后续请求')
  }
  console.log('账户余额差额（元）', cost(before - balance))
}

async function main() {
  const { values: { live: paid, input, details, grouped: useGroups, jpeg } } = parseArgs({ options: {
    live: { type: 'boolean' }, input: { type: 'string' }, details: { type: 'boolean' },
    grouped: { type:'boolean' }, jpeg: { type:'string' },
  } })
  if (input === '' || jpeg === '' || (useGroups && !input) || (input && jpeg)) throw Error('请指定单篇 --input 或单张 --jpeg')
  if (input) {
    const {body, html} = read(input)
    if (typeof body === 'string' && (html === undefined || typeof html === 'string')) {
      for (const url of sourceLinks(body,html)) console.log('候选出处（省略查询参数）',url)
      if (html) for (const url of articleImages(html)) console.log('正文图片候选',url)
    }
  }
  if (jpeg) {
    const bytes = readFileSync(jpeg)
    const job = poster('', bytes)
    const saved = read(path('posters.json')).find(s => s.sha256 === job.sha256)
    const id = saved?.id || job.id
    const file = path('local/' + id + '.json')
    if (!existsSync(file)) {
      const total = plan([job])
      if (saved) throw Error('已测图像缺少本地原记录，停止重复计费')
      console.log('图段数',job.ranges.length,'预留（元）',cost(total))
      if (!paid) return
      await live([{ ...job, file, label:'长图' }],total)
    }
    const record = read(file)
    if (record.id !== id || record.pending) throw Error('存在未完成请求，请先核账')
    for (const row of record.rows) {
      if (Array.isArray(row) && Number.isInteger(row[0]) && job.ranges[row[0]-1] && typeof row[1] === 'string')
        console.log('图像待核',row[0],row[1])
    }
    return
  }
  let results = compare(input,useGroups)
  const jobs = results.filter(s => !s.usage)
  if (jobs.length && !input) throw Error('样本已变化，原对照失效。可用 --input 单独验证新正文')
  const total = plan(jobs)
  console.log(`${paid ? '实测' : '离线'}　已记录 ${results.length - jobs.length} 篇，未记录 ${jobs.length} 篇，新增请求预留 ${cost(total)} 元`)
  if (paid && jobs.length) {
    await live(jobs, total)
    results = compare(input,useGroups)
  }
  for (const s of results) {
    const scores = s.checks.length ? `规则 ${count(s.rule)}/${s.checks.length}，模型 ${count(s.model)}/${s.checks.length}` : '无正向考点'
    console.log(`${s.label}　${scores}，模型候选 ${s.usage ? s.facts.length : '未运行'}，其中待核 ${s.facts.filter(f => f.warning).length}，拦截 ${s.rejected.length}`)
    if (input || details) {
      console.log(s.date, s.url)
      for (const f of s.base) console.log('规则', f.fields.join('·'), f.text)
      for (const f of s.facts) console.log(f.warning ? '待核（' + f.warning + '）' : '候选', f.type, f.subject, f.amount, f.refs.join(','), f.evidence.join(' ｜ '))
      for (const reason of s.rejected) console.log('拦截', reason)
      if (s.usage) for (const [i, check] of s.checks.entries()) if (!s.model[i]) console.log('未命中', ...check)
    }
  }
  for (const group of ['主样本', '回归']) {
    const rows = results.filter(s => s.group === group)
    if (!rows.length) continue
    const checks = rows.flatMap(s => s.rule)
    const union = rows.flatMap(s => s.rule.map((v, i) => v || s.model[i]))
    const screened = rows.flatMap(s => hits(s.checks, s.facts.filter(f => !f.warning)))
    console.log(group, '规则命中', count(checks), '模型命中', count(rows.flatMap(s => s.model)),
      '两者并集', count(union), '模型排除待核后', count(screened),
      '排除待核后并集', count(checks.map((v,i) => v || screened[i])), '考点数', checks.length)
  }
  const usages = results.map(r => r.usage).filter(Boolean)
  const sum = k => usages.reduce((n, u) => n + u[k], 0)
  const peak = (sum('input') - sum('hit')) * 2 + sum('hit') * 0.04 + sum('output') * 8
  console.log(`已记录样本合计，输入 ${sum('input')}（命中 ${sum('hit')}），输出 ${sum('output')}，高峰估算 ${cost(peak)} 元。回放无新增费用。`)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch(e => {
  console.error('已停止。', e.name === 'SyntaxError' ? '请检查 JSON 文件' : e.message)
  process.exitCode = 1
})
