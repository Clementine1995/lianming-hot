// 冻结第二轮输出及独立复核。只读本地快照，无 API 调用。
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { extractGuide } from '../../src/guide.js'
import { prepare, verify } from './model.mjs'
import { grouped, screen, contextual, offers } from './group.mjs'
import { holdout, extra } from './holdout.mjs'
import { cases, hits } from './cases.mjs'

const read = name => readFileSync(new URL(name, import.meta.url), 'utf8')
const records = read('round2.jsonl').trim().split(/\r?\n/).map(s => JSON.parse(s))
export const pictures = JSON.parse(read('posters.json'))
const usage = [...records, ...pictures].map(r => r.usage)
const sum = k => usage.reduce((n,r) => n+r[k],0)
export const cost = { calls:usage.length, input:sum('input'), hit:sum('hit'), output:sum('output'),
  peak:((sum('input')-sum('hit'))*2+sum('hit')*0.04+sum('output')*8)/1e6 }

// 每篇按排除待核后顺序编号。只用于核对成绩，不参与提取和校验。
const audit = {
  old: [[],[],[4,5],[],[9,10],[4,5,6,7,8,9],[1],[]],
  paired: [[],[],[4], [3],[10,11],[],[],[]],
  extra: [[],[3,4],[2],[2]],
}
export function evaluate() {
  const snapshot = JSON.parse(read('../../data/lianming.json')).items
  const cache = JSON.parse(read('../../data/guide-cache.json'))
  const sample = (list, stage) => list.map(([label,url,checks],index) => {
    const doc = {...snapshot.find(s => s.url === url), body:cache[url]?.text}
    const { id, lines } = (stage === 'old' ? prepare : grouped)(doc)
    const record = records.find(r => r.id === id)
    if (!record) throw Error('实测输入不匹配，请核对原快照与提示词')
    const fn = { old:verify, paired:screen, extra:contextual, updated:offers, regression:offers }[stage]
    const { facts, rejected } = fn(lines,record.rows)
    const kept = facts.filter(f => !f.warning)
    const rule = hits(checks,extractGuide(doc,doc.body),true)
    const model = hits(checks,kept)
    return { label,url,date:doc.date,checks,rule,model,kept,rejected,
      pending:facts.filter(f=>f.warning), failed:audit[stage]?.[index] }
  })
  return { old:sample(holdout,'old'), paired:sample(holdout,'paired'), extra:sample(extra,'extra'),
    updated:sample([...holdout,...extra],'updated'), regression:sample([cases[3],cases[8],cases[9],cases[10]],'regression') }
}

export function summarize(rows) {
  const total = rows.flatMap(r => r.checks).length
  const count = a => a.filter(Boolean).length
  const rule = count(rows.flatMap(r => r.rule))
  const model = count(rows.flatMap(r => r.model))
  const both = count(rows.flatMap(r => r.rule.map((v,i) => v || r.model[i])))
  const kept = rows.flatMap(r => r.kept).length
  const passed = rows.every(r => r.failed) ? kept - rows.flatMap(r => r.failed).length : null
  return { total,rule,model,both,kept,passed }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const [stage,rows] of Object.entries(evaluate())) {
    const s = summarize(rows)
    console.log(stage,'规则',s.rule,'模型',s.model,'并集',s.both,'考点',s.total,
      '逐条复核',s.passed === null ? '仅回放，不重新计通过率' : s.passed+'/'+s.kept)
    if (process.argv.includes('--details')) for (const r of rows) {
      console.log(r.label,r.date,r.url)
      for (const [i,f] of r.kept.entries()) console.log(i+1,r.failed?.includes(i+1)?'不通过':'候选',f.type,f.subject,f.amount,f.evidence.join(' ｜ '))
      for (const [i,c] of r.checks.entries()) if (!r.model[i]) console.log('漏项',...c)
    }
  }
  console.log('第二轮总用量及高峰估算（元）',cost)
}
