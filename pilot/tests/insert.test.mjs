import test from 'node:test'
import assert from 'node:assert/strict'
import { PGlite } from '@electric-sql/pglite'
import { fingerprint } from '../../src/collect.js'
import { planInserts } from '../insert.mjs'

function entry(name, overrides={}) {
  const base = {title:name+'联名周边',brand:name+'百货',ip_name:name+'乐园',
    url:'https://example.org/'+name,source:'媒体',pub_date:'2026-12-18',region:'cn',
    category:'toy',brand_track:null,collab_type:'collab',completeness:5,...overrides}
  base.fingerprint=fingerprint({...base,date:base.pub_date})
  return {base,guide:['私有攻略'],proof:{quote:'内部依据'}}
}

test('仅新增主表，快照防变、转义、按序恢复及重复为零',async t=>{
  const db = new PGlite()
  t.after(()=>db.close())
  const rows = async sql => (await db.query(sql)).rows
  const read = async()=>({readAt:new Date().toISOString(),items:
    (await rows('SELECT to_jsonb(c) AS data FROM public.collabs c ORDER BY id')).map(r=>r.data)})
  await db.exec(`CREATE TABLE public.collabs (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, title text NOT NULL, url text UNIQUE NOT NULL,
    brand text, ip_name text, product text, source text, pub_date date, created_at timestamptz DEFAULT now(),
    category text, region text, start_date date, end_date date, date_source text, phase text,
    brand_track text, fingerprint text, also_urls text, also_sources text, region_scope text, cities text,
    channels text, completeness smallint, last_verified_at timestamptz, image_url text, collab_type text);
    CREATE UNIQUE INDEX uq_collabs_fingerprint ON collabs(fingerprint) WHERE fingerprint IS NOT NULL;
    INSERT INTO collabs(title,url,brand,ip_name,also_urls,also_sources,fingerprint,product,image_url)
      VALUES ('早期联名','https://example.org/old','旧百货','旧乐园','https://example.org/a#d1','旧媒体',
        '历史指纹','人工补充','https://example.org/cover'),
      ('独立记录','https://example.org/other',NULL,'旧作品','["https://example.org/b"]',NULL,NULL,NULL,NULL);`)
  const snap=await read()
  const first=entry('春',{title:"🌸 春日联动 \\'); DELETE FROM collabs; --\n\"新款\"",brand_track:'food'})
  const second=entry('夏')
  const entries=[first,second]
  for (const items of [[],[snap.items[0],snap.items[0]],snap.items.toReversed(),
    [{...snap.items[0],also_urls:'['}],[{...snap.items[0],fingerprint:undefined}]]) {
    assert.throws(()=>planInserts({...snap,items},entries))
  }
  const partial=structuredClone(snap)
  delete partial.items[0].also_sources
  assert.throws(()=>planInserts(partial,entries))
  const clash=entry('秋')
  const changed=structuredClone(snap)
  changed.items[0].fingerprint=clash.base.fingerprint
  assert.equal(planInserts(changed,[clash]).skipped[0].reason,'指纹冲突')
  const restricted=[entry('旧'),entry('转载',{url:'https://example.org/a#d1'}),
    entry('同链',{url:'https://example.org/b?utm_source=a'}),entry('同题',{title:'独立记录'}),
    entry('逆序',{brand:first.base.ip_name,ip_name:first.base.brand}),
    entry('不明',{region:'unknown'}),entry('无效',{pub_date:'2026-02-30'}),entry('私有',{proof:'私有'}),
    entry('异常',{url:'javascript:alert(1)'}),{base:{...first.base,fingerprint:'伪造'}}]
  const plan=planInserts(snap,[first,...restricted,first,second])
  assert.equal(plan.skipped.length,restricted.length+1)
  assert.deepEqual(plan.statements.map(x=>x.url),entries.map(x=>x.base.url))
  const [a,b]=plan.statements.map(x=>x.sql)
  assert.doesNotMatch(a+b,/私有攻略|内部依据|collab_details/)
  assert.deepEqual(await rows(b),[]) // 跳步
  const missing=planInserts({...snap,items:snap.items.slice(1)},entries)
  assert.deepEqual(await rows(missing.statements[0].sql),[]) // 快照漏行
  await db.exec('BEGIN')
  await db.exec("UPDATE collabs SET also_urls='https://example.org/春' WHERE id=1")
  assert.deepEqual(await rows(a),[]) // 规划后新增了关联网址
  await db.exec("ROLLBACK; BEGIN; UPDATE collabs SET start_date='2026-12-19' WHERE id=1")
  assert.deepEqual(await rows(a),[])
  await db.exec('ROLLBACK; BEGIN')
  await db.query("INSERT INTO collabs(title,url,fingerprint) VALUES ('并发','https://example.org/c',$1)",[first.base.fingerprint])
  assert.deepEqual(await rows(a),[])
  await db.exec('ROLLBACK')
  const [added]=await rows(a)
  assert.equal(added.url,first.base.url)
  assert.deepEqual(await rows(a),[])
  const resumed=planInserts(await read(),entries)
  assert.deepEqual(resumed.statements,[plan.statements[1]])
  assert.equal((await rows(b))[0].url,second.base.url)
  for (const sql of [a,b]) assert.deepEqual(await rows(sql),[])
  const after=await read()
  assert.deepEqual(after.items.slice(0,snap.items.length),snap.items)
  const inserted=after.items.at(-2)
  assert.equal(inserted.id,added.id)
  for (const [key,value] of Object.entries(first.base)) assert.equal(inserted[key],value)
  assert.equal(inserted.start_date,null)
  assert.equal(inserted.end_date,null)
  assert.equal(inserted.last_verified_at,null)
  assert.equal(planInserts(after,entries).statements.length,0)
})
