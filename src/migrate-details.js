// A6 离线规划。只读快照并生成审阅包，不连接数据库。
import { createHash } from 'node:crypto'
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { fingerprint, pairKey } from './collect.js'
import { needsRecheck, statusFor } from '../guide/status.js'
import { verified } from '../guide/verified.js'

const sha = s => createHash('sha256').update(s).digest('hex')
const nonempty = v => typeof v === 'string' && !!v.trim()
const web = v => nonempty(v) && /^https?:\/\/[^\s]+$/.test(v) && URL.canParse(v)
const validDay = d => /^\d{4}-\d\d-\d\d$/.test(d) && Number.isFinite(Date.parse(d)) && new Date(d).toISOString().startsWith(d)

function list(raw, valid, warnings, field) {
  if (!raw) return []
  let a = raw
  if (typeof a === 'string') {
    try { a = JSON.parse(a) } catch { /* 早期库中也有纯 URL */ }
  }
  if (!Array.isArray(a)) a = [a]
  if (!a.every(valid)) warnings.push(field + ' 格式异常')
  return a.filter(valid)
}

function identity(x) {
  const warnings = []
  const urls = [x.url, ...list(x.also_urls, web, warnings, 'also_urls')]
  const sources = list(x.also_sources, s => nonempty(s) && !/^[\[\{]/.test(s), warnings, 'also_sources')
  const pair = x.brand && x.ip_name ? pairKey(x) : null
  return { urls, sources, pair, warnings, fp: fingerprint({ ...x, date: x.pub_date || x.date }) }
}

function candidates(x, a, cloud) {
  return cloud.flatMap(({ row, key }) => {
    if (row.url === x.url) return []
    const why = []
    if (a.urls.some(u => key.urls.includes(u))) why.push('关联链接')
    if (a.fp === row.fingerprint || a.fp === key.fp) why.push('指纹')
    if (a.pair && a.pair === key.pair) {
      if (x.start_date && x.start_date === row.start_date) why.push('同双方同开始日')
      if (Math.abs(Date.parse(x.date) - Date.parse(row.pub_date)) <= 14 * 86400000) why.push('同双方近14日')
    }
    return why.length ? [{ id: row.id, why, url: row.url, title: row.title, region: row.region, product: row.product, fingerprint: row.fingerprint }] : []
  })
}

function payload(row, x, review, gallery, warnings) {
  const { url } = row
  const subject = { ...row, ...x, url, changedAt: review?.changedAt, verification: review?.verification }
  if (needsRecheck(subject)) {
    warnings.push('正文变化待核')
    return null
  }
  const saved = verified[url]
  const v = saved && (!subject.verification || Date.parse(saved.checkedAt) > Date.parse(subject.verification.checkedAt)) ? saved : subject.verification
  const timeline = statusFor(subject, '2000-01-01').timeline
  const events = []
  for (const e of timeline) {
    if (!v || !nonempty(e.quote) || e.kind === 'pending' || !Number.isFinite(Date.parse(v.checkedAt))) {
      warnings.push('节点缺核实引文或待审：' + e.label)
      continue
    }
    // 只接受已核节点。与主记录的关联仍用原 URL，节点引文指向实际公告。
    events.push({ date: e.date, kind: e.final ? 'final' : e.kind, label: e.label, scope: e.scope,
      quote: e.quote, url: e.sources?.[0].url || url, checkedAt: v.checkedAt, ...(e.sources && { sources:e.sources }) })
  }
  const guide = []
  for (const g of x?.guide || []) {
    if (g.url === url && validDay(g.date) && nonempty(g.source) && nonempty(g.text) &&
        Array.isArray(g.fields) && g.fields.length && g.fields.every(nonempty)) {
      guide.push({ fields: g.fields, text: g.text, source: g.source, date: g.date, url })
    } else warnings.push('攻略缺原句或来源不符')
  }
  const proof = gallery[url]
  const images = [...new Set(x?.images || [])].filter(i => web(i) && i.startsWith('https://') &&
    validDay(proof?.at) && proof.title === x.title && proof.images?.includes(i)).slice(0, 6)
  if (images.length < (x?.images?.length || 0)) warnings.push('未收录缺同源校验的图片')
  if (!events.length && !guide.length && !images.length) return null
  return { collab_id: row.id, guide, images, image_source: images.length ? url : null,
    events, checked_at: events.length ? v.checkedAt : null, state: 'published' }
}

export function planMigration(snapshot, local, reviews, gallery) {
  const cloud = snapshot.items.map(row => ({ row, key: identity(row) }))
  const locals = new Map(local.map(x => [x.url, x]))
  const details = new Map(snapshot.details.map(x => [x.collab_id, x]))
  const history = new Map(reviews.map(x => [x.url, x]))
  if (!cloud.length || cloud.some(({ row }) => !Number.isSafeInteger(row.id) || !row.url) ||
      new Set(cloud.map(x => x.row.id)).size !== cloud.length || new Set(cloud.map(x => x.row.url)).size !== cloud.length ||
      locals.size !== local.length || details.size !== snapshot.details.length) throw Error('快照缺少主键或有重复记录')
  const result = []
  for (const { row, key } of cloud) {
    const x = locals.get(row.url)
    locals.delete(row.url)
    const a = x && identity(x)
    const warnings = [...key.warnings, ...(a?.warnings || [])]
    const related = x ? candidates(x, a, cloud) : []
    if (related.length) warnings.push('另有相近记录，不跨原文合并')
    const old = details.get(row.id) || null
    const data = { url: row.url, id: row.id, base: row, local: x || null, key, related, warnings, old, next: null, action: '保留' }
    result.push(data)
    if (!web(row.url) || !history.has(row.url)) {
      warnings.push('链接异常或无复核快照')
      continue
    }
    if (x) {
      for (const k of ['region','start_date','end_date','image_url','product']) {
        if (x[k] && row[k] && x[k] !== row[k]) warnings.push(k + ' 冲突')
      }
      if ((x.start_date && x.start_date === row.end_date && !row.start_date) ||
          (x.end_date && x.end_date === row.start_date && !row.end_date)) warnings.push('日期含义冲突')
      if (a.pair && key.pair && a.pair !== key.pair) warnings.push('双方不一致')
    }
    if (old && (old.state !== 'published' || !old.import_batch || !Number.isSafeInteger(old.revision))) {
      warnings.push('已有扩展，保留人工维护或撤回结果')
      continue
    }
    // 日期、地区或归属有争议时不带入采集结果，主表任何字段均不覆盖。
    if (warnings.some(s => /格式异常|双方不一致|冲突/.test(s) && !s.startsWith('image_url'))) {
      data.action = '冲突待核'
      continue
    }
    data.next = payload(row, x, history.get(row.url), gallery, warnings)
    if (old && data.next) {
      let added = false
      for (const k of ['guide', 'images', 'events']) {
        if (old[k].length) data.next[k] = old[k]
        else if (data.next[k].length) added = true
      }
      if (old.images.length) data.next.image_source = old.image_source
      if (old.events.length) data.next.checked_at = old.checked_at
      if (!added) data.next = null
    }
    if (data.next) data.action = '补缺'
    else if (warnings.length) data.action = '待核'
  }
  for (const x of locals.values()) {
    const key = identity(x)
    const related = candidates(x, key, cloud)
    result.push({ url: x.url, id: null, local: x, key, related, old: null, next: null, warnings: key.warnings,
      action: related.length || key.warnings.length || !web(x.url) ? '关联待核' : '候选新增' })
  }
  return result
}

export function batchSQL(batch) {
  const json = JSON.stringify(batch.map(({ base, old, next }) => ({ base, prior: old, dest: next })))
  const tag = sha(json)
  const input = `WITH p AS (
  SELECT base, prior, dest FROM jsonb_to_recordset(E'${json.replaceAll('\\','\\\\').replaceAll("'", "''")}'::jsonb) AS b(base jsonb, prior jsonb, dest jsonb)
)\n`
  const apply = input + `, unchanged AS (
  SELECT p.prior,p.dest FROM p JOIN public.collabs c ON c.id=(p.dest->>'collab_id')::bigint
  WHERE to_jsonb(c)=to_jsonb(jsonb_populate_record(NULL::public.collabs,p.base))
  FOR SHARE OF c
), filled AS (
  UPDATE public.collab_details d SET guide=dest->'guide',images=dest->'images',image_source=dest->>'image_source',
    events=dest->'events',checked_at=(dest->>'checked_at')::timestamptz,import_batch='${tag}'
  FROM unchanged WHERE d.collab_id=(dest->>'collab_id')::bigint AND d.revision=(prior->>'revision')::bigint
    AND to_jsonb(d)=to_jsonb(jsonb_populate_record(NULL::public.collab_details,prior))
  RETURNING d.collab_id,d.revision,d.updated_at
), inserted AS (
INSERT INTO public.collab_details(collab_id,guide,images,image_source,events,checked_at,state,import_batch)
SELECT (dest->>'collab_id')::bigint,dest->'guide',dest->'images',dest->>'image_source',dest->'events',
  (dest->>'checked_at')::timestamptz,dest->>'state','${tag}' FROM unchanged
WHERE prior IS NULL
ON CONFLICT (collab_id) DO NOTHING RETURNING collab_id,revision,updated_at
) SELECT * FROM inserted UNION ALL SELECT * FROM filled;`
  const rollback = input + `UPDATE public.collab_details d SET state=coalesce(prior->>'state','withheld'),
  guide=coalesce(prior->'guide','[]'),images=coalesce(prior->'images','[]'),image_source=prior->>'image_source',
  events=coalesce(prior->'events','[]'),checked_at=(prior->>'checked_at')::timestamptz,import_batch=prior->>'import_batch'
FROM p WHERE d.collab_id=(dest->>'collab_id')::bigint AND d.import_batch='${tag}'
  AND d.revision=coalesce((prior->>'revision')::bigint,0)+1
  AND d.state='published' AND d.guide=dest->'guide' AND d.images=dest->'images' AND d.events=dest->'events'
  AND d.image_source IS NOT DISTINCT FROM (dest->>'image_source')
  AND d.checked_at IS NOT DISTINCT FROM (dest->>'checked_at')::timestamptz
RETURNING d.collab_id,d.revision,d.updated_at;`
  return { apply, rollback, tag }
}

function main() {
  const read = name => JSON.parse(readFileSync(new URL('../data/' + name + '.json', import.meta.url), 'utf8'))
  const snapshot = read('cloud-snapshot')
  const local = read('lianming')
  const review = read('status-review')
  const plan = planMigration(snapshot, local.items, review.items, read('gallery-cache'))
  const pending = plan.filter(x => x.next)
  const batches = []
  const files = { 'plan.json': JSON.stringify(plan, null, 2) }
  while (pending.length) {
    const entries = pending.splice(0, batches.length ? 20 : 10)
    const suffix = String(batches.length + 1).padStart(2, '0') + '.sql'
    const { apply, rollback, tag } = batchSQL(entries)
    files['apply-' + suffix] = apply
    files['rollback-' + suffix] = rollback
    batches.push({ suffix, tag, ids: entries.map(x => x.id), apply: sha(apply), rollback: sha(rollback) })
  }
  const summary = { readAt: snapshot.readAt, collectedAt: local.collectedAt, detailsAvailable: snapshot.detailsAvailable,
    baseline: sha(JSON.stringify(snapshot)), plan: sha(files['plan.json']),
    counts: Object.fromEntries(Object.entries(Object.groupBy(plan, x => x.action)).map(([k,v]) => [k,v.length])), batches }
  const dir = sha(JSON.stringify(summary)).slice(0, 16)
  const root = new URL('../data/migration/', import.meta.url)
  mkdirSync(new URL(dir, root), { recursive: true })
  const manifest = JSON.stringify({ dir, ...summary }, null, 2)
  for (const [name, body] of Object.entries({ ...files, 'manifest.json': manifest })) writeFileSync(new URL(dir + '/' + name, root), body)
  writeFileSync(new URL('latest.json', root), manifest)
  console.log('本地迁移包 data/migration/' + dir, summary.counts, batches.length + ' 批。仅供隔离验证，未执行。')
}

if (fileURLToPath(import.meta.url) === process.argv[1]) main()
