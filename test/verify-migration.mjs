// 只在内存 PostgreSQL 执行。真实数据仅从本地审阅包加载。
import { PGlite } from '@electric-sql/pglite'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { batchSQL } from '../src/migrate-details.js'
import { planIngest } from '../src/ingest-leads.js'

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8')
const db = new PGlite()
const rows = async sql => (await db.query(sql)).rows
try {
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated;
    CREATE TABLE collabs (id bigint PRIMARY KEY, title text, url text UNIQUE);
    GRANT SELECT ON collabs TO anon,authenticated;
    INSERT INTO collabs SELECT i,'test','https://a.test/'||i FROM generate_series(1,6) i;`)
  assert.equal((await rows(read('db/preflight.sql'))).length, 1)
  await db.exec(read('db/details.sql'))
  assert.equal((await rows(read('db/preflight.sql'))).length, 2)
  const all = await rows('SELECT * FROM collabs ORDER BY id')
  const batch = all.slice(0,4).map(base => ({ base, old:null, next:{
    collab_id:base.id, guide:[], images:["https://a.test/o'brien"], image_source:base.url, events:[], checked_at:null, state:'published'
  } }))
  const {apply,rollback} = batchSQL(batch)
  await db.exec(`UPDATE collabs SET title='changed' WHERE id=4;
    INSERT INTO collab_details(collab_id) VALUES(5);`)
  assert.equal((await rows(apply)).length, 3)
  assert.equal((await rows(apply)).length, 0)
  for (const role of ['anon','authenticated']) {
    await db.exec('SET ROLE '+role)
    assert.equal((await rows('SELECT * FROM collab_details')).length, 3)
    for (const stmt of ['INSERT INTO collab_details(collab_id) VALUES(6)','DELETE FROM collab_details',"UPDATE collab_details SET state='published'"]) {
      await assert.rejects(rows(stmt),/permission denied/)
    }
    await db.exec('RESET ROLE')
  }
  await assert.rejects(rows(`INSERT INTO collab_details(collab_id,events,checked_at) VALUES(6,'[{}]',now())`))
  const [old] = await rows('SELECT to_jsonb(d) AS data FROM collab_details d WHERE collab_id=2')
  const fill = batchSQL([{...batch[1],old:old.data,next:{...batch[1].next,guide:[
    {url:all[1].url,date:'2026-12-15',text:'复核',fields:['商品'],source:'正文'}
  ]}}])
  assert.equal((await rows(fill.apply))[0].revision, 2)
  assert.equal((await rows(fill.apply)).length, 0)
  assert.equal((await rows(fill.rollback))[0].revision, 3)
  assert.deepEqual((await rows('SELECT guide FROM collab_details WHERE collab_id=2'))[0].guide, [])
  await db.exec("UPDATE collab_details SET images='[]' WHERE collab_id=1")
  assert.deepEqual((await rows(rollback)).map(x=>x.collab_id), [3])
  assert.equal((await rows(rollback)).length, 0)
  assert.equal((await rows(apply)).length, 0)
  assert.equal((await rows('SELECT * FROM collabs')).length, 6)
  console.log('PGlite 预检、匿名与登录只读、并发、重放、增量补缺及条件撤回通过')
  if (process.argv.includes('--snapshot')) {
    const manifest = JSON.parse(read('data/migration/latest.json'))
    assert.match(manifest.dir,/^[a-f0-9]{16}$/)
    const file = name => read('data/migration/' + manifest.dir + '/' + name)
    const plan = JSON.parse(file('plan.json'))
    const base = plan.filter(x=>x.id).map(x=>x.base)
    const details = plan.filter(x=>x.old).map(x=>x.old)
    const columns = Object.keys(base[0]).map(k=>{
      assert.match(k,/^[a-z_]+$/)
      const types = {id:'bigint primary key',created_at:'timestamptz',last_verified_at:'timestamptz',completeness:'smallint'}
      return k+' '+(types[k] || (k.endsWith('_date')?'date':'text'))
    })
    await db.exec('DROP TABLE collab_details; DROP FUNCTION check_collab_details(); DROP TABLE collabs; CREATE TABLE collabs ('+columns.join(',')+')')
    await db.query('INSERT INTO collabs SELECT * FROM jsonb_populate_recordset(NULL::collabs,$1)',[JSON.stringify(base)])
    const before = await rows('SELECT to_jsonb(c) FROM collabs c ORDER BY id')
    const original = base[0], id = original.id
    const edit = {title:original.title+'（隔离测试）'}
    const [patch] = planIngest({cloudExport:true,before:{[id]:original},changes:{[id]:edit},overrides:{[id]:edit}}).statements
    await db.exec('BEGIN')
    assert.equal((await rows(patch.sql)).length,1)
    assert.equal((await rows(patch.sql)).length,0)
    await db.exec('ROLLBACK')
    await db.exec(read('db/details.sql'))
    if(details.length) {
      await db.exec('ALTER TABLE collab_details DISABLE TRIGGER check_details')
      await db.query('INSERT INTO collab_details SELECT * FROM jsonb_populate_recordset(NULL::collab_details,$1)',[JSON.stringify(details)])
      await db.exec('ALTER TABLE collab_details ENABLE TRIGGER check_details')
    }
    for(const b of manifest.batches){
      const batch = batchSQL(b.ids.map(id=>plan.find(x=>x.id===id)))
      assert.equal(batch.apply,file('apply-'+b.suffix))
      assert.equal(batch.rollback,file('rollback-'+b.suffix))
      const applied = await rows(batch.apply)
      assert.deepEqual(applied.map(x=>x.collab_id).sort(),b.ids.slice().sort())
      assert.equal((await rows(batch.apply)).length,0)
      assert.equal((await rows(batch.rollback)).length,b.ids.length)
      assert.equal((await rows(batch.rollback)).length,0)
    }
    assert.deepEqual(await rows('SELECT to_jsonb(c) FROM collabs c ORDER BY id'),before)
    console.log('真实快照模拟通过',base.length,'条主记录保持不变',manifest.batches.length,'批')
  }
} catch (e) {
  console.error(e.message, e.where || '', e.position || '', e.stack?.slice(0,350))
  process.exitCode=1
} finally {
  await db.close()
}
