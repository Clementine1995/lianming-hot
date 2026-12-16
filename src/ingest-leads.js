// 只生成审核材料，无云端连接。每次导出独立目录，执行后须核对 RETURNING 的主键。
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const COL = {
  title: 'title', brand: 'brand', ip: 'ip_name', product: 'product', url: 'url',
  start: 'start_date', end: 'end_date', cat: 'category', track: 'brand_track',
  region: 'region', regionScope: 'region_scope', cities: 'cities', channels: 'channels',
  image: 'image_url', dateSource: 'date_source',
}

const quote = v => "E'" + v.replaceAll('\\', '\\\\').replaceAll("'", "''") + "'"
const sqlValue = v => v == null || v === '' ? 'NULL' : quote(Array.isArray(v) ? JSON.stringify(v) : v)

export function planIngest(data) {
  const statements = [], skipped = []
  const deleted = new Set((data.deleted || []).map(String))
  const ids = new Set([...Object.keys(data.overrides || {}), ...deleted])
  for (const id of ids) {
    const old = data.before?.[id]
    if (data.cloudExport !== true || !/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(old?.id) ||
        String(old.id) !== id || !/^https?:\/\//i.test(old.url) || !old.title) {
      skipped.push({ id, reason: '缺初始云行、预览数据或主键不匹配' })
      continue
    }
    // 全行相等保护并发修改。时间格式或列结构变化也会安全地跳过，不能改成只按 ID 重试。
    const guard = `WHERE c.id = ${id} AND c.url = ${quote(old.url)} AND to_jsonb(c) = to_jsonb(jsonb_populate_record(NULL::public.collabs,${quote(JSON.stringify(old))}::jsonb)) RETURNING c.id, c.url;`
    if (deleted.has(id)) {
      statements.push({ id, kind: 'delete', sql: 'DELETE FROM public.collabs AS c ' + guard })
      continue
    }
    const diff = Object.entries(data.changes?.[id] || {}).filter(([k]) => Object.hasOwn(COL, k))
    if (diff.some(([k, v]) => k === 'url' || !Object.hasOwn(old, COL[k]) ||
        JSON.stringify(v) !== JSON.stringify(data.overrides[id][k]))) {
      skipped.push({ id, reason: '原文 URL 变更或字段证据不完整' })
      continue
    }
    const sets = diff.map(([k, v]) => `${COL[k]} = ${sqlValue(v)}`)
    if (sets.length) statements.push({ id, kind: 'update', sql: `UPDATE public.collabs AS c SET ${sets.join(', ')} ${guard}` })
  }
  return { statements, skipped, candidates: data.extra || [] }
}

if (fileURLToPath(import.meta.url) === process.argv[1]) {
  const file = process.argv[2] || new URL('../data/local-changes.json', import.meta.url)
  const { statements, skipped, candidates } = planIngest(JSON.parse(readFileSync(file, 'utf8')))
  const root = fileURLToPath(new URL('../data/ingest-batches/', import.meta.url))
  mkdirSync(root, { recursive: true })
  const dir = mkdtempSync(join(root, 'batch-'))
  for (const { id, kind, sql } of statements) writeFileSync(join(dir, `${kind}-${id}.sql`), sql)
  writeFileSync(join(dir, 'review.json'), JSON.stringify({ skipped, candidates }, null, 2))
  console.log(`待审核 SQL ${statements.length} 条，跳过 ${skipped.length} 条，新增候选 ${candidates.length} 条，见 ${dir}`)
  console.log('先核对原始导出及依赖。无返回行时复核并发变化，外键阻止删除时停止。实体变更须复核指纹。')
}
