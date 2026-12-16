import assert from 'node:assert/strict'
import { planIngest } from '../src/ingest-leads.js'

const old = { id: 73, title: '原始标题', url: 'https://example.org/73', image_url: null }
const patch = { image: "https://example.org/a'b.jpg" }
const sample = {
  cloudExport: true, before: { 73: old }, overrides: { 73: { ...patch, title: old.title } },
  changes: { 73: patch }, extra: [{ title: '新增', url: 'https://example.org/new' }]
}
const { statements, candidates } = planIngest(sample)
assert.deepEqual(candidates, sample.extra)
assert.equal(statements.length, 1)
assert.match(statements[0].sql, /SET image_url = E'https:\/\/example.org\/a''b.jpg' WHERE/)
const deletion = planIngest({ ...sample, deleted: ['73', '73'] })
assert.equal(deletion.statements.length, 1)
assert.equal(deletion.statements[0].kind, 'delete')
for (const { sql } of [...statements, ...deletion.statements]) {
  assert.ok(sql.includes("WHERE c.id = 73 AND c.url = E'https://example.org/73'"))
  assert.ok(sql.includes(`to_jsonb(c) = to_jsonb(jsonb_populate_record(NULL::public.collabs,E'${JSON.stringify(old)}'::jsonb)) RETURNING`))
}
for (const invalid of [
  { cloudExport: false }, { before: {} }, { before: { 73: { ...old, id: 1 } } },
  { before: { 73: { ...old, url: '' } } }
]) {
  for (const deleted of [[], ['73']]) {
    const result = planIngest({ ...sample, ...invalid, deleted })
    assert.equal(result.statements.length, 0)
    assert.equal(result.skipped.length, 1)
  }
}
assert.equal(planIngest({ overrides: sample.overrides, deleted: ['73'] }).statements.length, 0)
assert.equal(planIngest({ ...sample, changes: { 73: { url: 'https://example.org/another' } } }).statements.length, 0)
console.log('管理回灌保护测试通过')
