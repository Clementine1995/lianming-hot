// 隔离的恢复演练。仅还原到新建内存库，绝不连接或覆盖正式数据库。
import {readFileSync} from 'node:fs'
import {PGlite} from '@electric-sql/pglite'
import {collectionTables} from './collection-snapshot.mjs'
import {management} from './activity-plan.mjs'
import {decodeSnapshot,snapshotSQL} from './cloud-sql.mjs'
import {sameTables} from './activity-check.mjs'

const schema=name=>readFileSync(new URL('../db/'+name+'.sql',import.meta.url),'utf8')
export async function verifyBackup(before,now=Date.now()) {
  management(before,now)
  const db=new PGlite()
  try {
    await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated;
      CREATE TABLE public.collabs (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,title text NOT NULL,url text NOT NULL UNIQUE,
        brand text,ip_name text,product text,source text,pub_date date,created_at timestamptz DEFAULT now(),
        category text,region text DEFAULT 'cn',start_date date,end_date date,date_source text,phase text,
        brand_track text,fingerprint text,also_urls text,also_sources text,region_scope text,cities text,
        channels text,completeness smallint DEFAULT 0,last_verified_at timestamptz,image_url text,
        collab_type text DEFAULT 'collab',tier text);
      CREATE UNIQUE INDEX uq_collabs_fingerprint ON public.collabs(fingerprint) WHERE fingerprint IS NOT NULL;
      ${schema('details')}
      ${schema('collection-v2')}
      -- 仅在空白内存库导入历史行时保留原有 revision 和 updated_at，外键及 CHECK 仍生效。
      ALTER TABLE public.collab_details DISABLE TRIGGER USER;`)
    const data={collabs:before.items,collab_details:before.details,...before.relations}
    for (const table of ['collabs','collab_details',...Object.keys(collectionTables)]) {
      await db.query(`INSERT INTO public.${table} OVERRIDING SYSTEM VALUE
        SELECT * FROM jsonb_populate_recordset(NULL::public.${table},$1::jsonb)`,[JSON.stringify(data[table])])
    }
    await db.exec(`ALTER TABLE public.collab_details ENABLE TRIGGER USER;
      SELECT setval(pg_get_serial_sequence('public.collabs','id'),(SELECT max(id) FROM public.collabs));`)
    const {value}=decodeSnapshot((await db.query(snapshotSQL)).rows,now)
    if (!sameTables(before,value)) throw Error('隔离恢复结果不一致')
    return true
  } finally {await db.close()}
}
