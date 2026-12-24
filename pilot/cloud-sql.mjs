// B9 生产端只允许静态表名和列名。所有采集值都通过同一个 jsonb 参数提交。
import {createHash} from 'node:crypto'
import {collectionTables, snapshotCounts, snapshotDigest} from './collection-snapshot.mjs'
import {management} from './activity-plan.mjs'

const tables={collabs:['id'],collab_details:['collab_id'],...collectionTables}
const names=Object.keys(tables)
const timestamps={collabs:['created_at','last_verified_at'],collab_details:['updated_at','checked_at'],
  collab_sources:['checked_at'],collection_candidates:['retry_at']}
const sha=s=>createHash('sha256').update(s).digest('hex')
// 云库返回 +08:00，B7 投影使用 UTC。保留微秒，不经 JS Date 截断。
function tableSQL(name) {
  const order=tables[name][0].split(' ').map(k=>`r.${k}`+(['id','collab_id'].includes(k)?'':' COLLATE "C"')).join(',')
  const dates=(timestamps[name]??[]).map(k=>
    `'${k}',rtrim(rtrim(to_char(r.${k} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US'),'0'),'.')||'+00:00'`)
  const row='to_jsonb(r)'+(dates.length?' || jsonb_build_object('+dates.join(',')+')':'')
  return `'${name}',(SELECT coalesce(jsonb_agg(${row} ORDER BY ${order}),'[]'::jsonb) FROM public.${name} r)`
}
const snapshot=`jsonb_build_object(${names.map(tableSQL).join(',\n')})`
export const snapshotSQL=`SELECT ${snapshot}::text AS payload`
export const guardSQL=`SELECT encode(sha256(convert_to(${snapshot}::text,'UTF8')),'hex')`
export const lockSQL=`LOCK TABLE ${names.map(n=>'public.'+n).join(',')} IN SHARE ROW EXCLUSIVE MODE NOWAIT;`
export function decodeSnapshot(rows,now) {
  if (rows?.length!==1 || typeof rows[0].payload!=='string') throw Error('缺完整管理查询结果')
  const {payload}=rows[0],{collabs:items,collab_details:details,...relations}=JSON.parse(payload)
  const value={schemaVersion:2,access:'management',readAt:new Date(now).toISOString(),detailsAvailable:true,
    items,details,relations}
  value.counts=snapshotCounts(value)
  value.digest=snapshotDigest(value)
  management(value,now)
  return {value,baseline:sha(payload)}
}

// 仅供离线构造事故回退的前后条件。PGlite 只把 JSON 转为 PostgreSQL 规范文本。
export async function baselineHash(s) {
  const {PGlite}=await import('@electric-sql/pglite')
  const db=new PGlite()
  try {
    const json=JSON.stringify({collabs:s.items,collab_details:s.details,...s.relations})
    return sha((await db.query('SELECT $1::jsonb::text AS payload',[json])).rows[0].payload)
  } finally {await db.close()}
}

// 必须是管理端，主表和详情只开放查询，九张内部表不向客户端开放。
const access=`(SELECT count(*)=${names.length} AND bool_and(
    c.relowner=(current_user::regrole)::oid AND c.relrowsecurity AND c.relkind='r'
    AND NOT EXISTS (SELECT FROM pg_roles r WHERE r.rolname IN ('anon','authenticated')
      AND (r.rolbypassrls OR has_table_privilege(r.oid,c.oid,'INSERT,UPDATE,DELETE,TRUNCATE')
        OR has_table_privilege(r.oid,c.oid,'SELECT')<>(c.relname IN ('collabs','collab_details'))))
    AND NOT EXISTS (SELECT FROM pg_policy p WHERE p.polrelid=c.oid AND
      (p.polcmd<>'r' OR c.relname NOT IN ('collabs','collab_details'))))
  FROM pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relname IN (${names.map(n=>"'"+n+"'").join(',')}))
  AND (SELECT count(*)=2 FROM pg_roles WHERE rolname IN ('anon','authenticated'))
  AND EXISTS (SELECT FROM pg_policies WHERE schemaname='public' AND tablename='collab_details'
    AND policyname='published_only' AND cmd='SELECT' AND qual LIKE '%published%')
  AND EXISTS (SELECT FROM pg_policies WHERE schemaname='public' AND tablename='collabs'
    AND cmd='SELECT' AND qual='true')
  AND EXISTS (SELECT FROM pg_index i WHERE indrelid='public.collabs'::regclass AND indisunique AND indisvalid
    AND pg_get_indexdef(i.indexrelid) LIKE '%(url)' AND indpred IS NULL)
  AND EXISTS (SELECT FROM pg_index i WHERE indrelid='public.collabs'::regclass AND indisunique AND indisvalid
    AND pg_get_indexdef(i.indexrelid) LIKE '%(fingerprint)%' AND pg_get_expr(indpred,indrelid)='(fingerprint IS NOT NULL)')`
export const accessSQL=`SELECT (${access}) AS ok`

// 关系白名单由 B5 定义，不能从调用参数生成 SQL。共享实体和来源必须逐字段相同。
function insertRelations(table) {
  const columns=collectionTables[table].join(' ').split(' ')
  const linked=columns.includes('collab_id')
  const shared=!linked
  return `FOR v_row IN SELECT value FROM jsonb_array_elements(v_op->'relations'->'${table}') LOOP
    ${linked?"v_row := v_row || jsonb_build_object('collab_id',v_id);":''}
    ${table==='collection_operations'?`
    v_row := jsonb_set(jsonb_set(v_row,'{changes,after,main}',v_main),'{changes,after,activity}',v_activity);
    IF v_row->>'batch' IS DISTINCT FROM p->>'batch' OR
       v_row#>>'{changes,planDigest}' IS DISTINCT FROM p->>'planDigest' THEN
      RAISE EXCEPTION 'B9 operation binding';
    END IF;`:''}
    INSERT INTO public.${table} AS t SELECT * FROM jsonb_populate_record(NULL::public.${table},v_row)
       ${shared?'ON CONFLICT DO NOTHING':''} RETURNING to_jsonb(t) INTO v_returned;
    IF NOT FOUND THEN
      IF NOT EXISTS (SELECT FROM public.${table} t WHERE to_jsonb(t)=v_row)
        THEN RAISE EXCEPTION 'B9 conflicting relation ${table}'; END IF;
    ELSE
      IF v_returned IS DISTINCT FROM v_row THEN RAISE EXCEPTION 'B9 changed relation ${table}'; END IF;
      v_expected := jsonb_set(v_expected,'{${table}}',(v_expected->'${table}')||jsonb_build_array(v_returned));
      ${table==='collection_operations'?"v_oid := v_returned->>'operation_id';":''}
    END IF;
  END LOOP;`
}
const fields='title,brand,ip_name,url,source,pub_date,region,category,brand_track,collab_type,fingerprint,completeness,product,start_date,end_date,date_source,phase,image_url,also_urls,also_sources,tier'
const relationSQL=['entities','entity_aliases','collection_activities','collab_participants','sources',
  'collab_sources','collab_products','collection_operations']
  .map(k=>k==='collection_activities'?`IF NOT v_append THEN ${insertRelations(k)} END IF;`:insertRelations(k)).join('\n')
const name='public.lianming_b9_apply_v2'
const body=`
DECLARE
  v_expected jsonb; v_seen jsonb; v_op jsonb; v_main jsonb; v_activity jsonb;
  v_row jsonb; v_returned jsonb; v_receipts jsonb := '[]'; v_id bigint;
  v_oid text; v_append boolean; v_table text; v_max bigint;
BEGIN
  IF current_setting('transaction_isolation')<>'read committed' OR
     NOT pg_try_advisory_xact_lock(hashtext('lianming-b9-v1')) THEN
    RAISE EXCEPTION 'B9 busy or isolation mismatch'; END IF;
  ${lockSQL}
  IF (${access}) IS NOT TRUE THEN RAISE EXCEPTION 'B9 access'; END IF;
  IF left(p->>'batch',10) IS DISTINCT FROM (clock_timestamp() AT TIME ZONE 'Asia/Shanghai')::date::text
     OR (clock_timestamp() < (p->>'expiresAt')::timestamptz) IS NOT TRUE
     OR (jsonb_array_length(p->'ops')>0) IS NOT TRUE
     OR EXISTS (SELECT FROM public.collection_operations WHERE batch=p->>'batch') THEN
    RAISE EXCEPTION 'B9 stale or repeated'; END IF;
  SELECT ${snapshot} INTO v_expected;
  IF encode(sha256(convert_to(v_expected::text,'UTF8')),'hex') IS DISTINCT FROM p->>'baseline'
    THEN RAISE EXCEPTION 'B9 baseline'; END IF;
  SELECT max(id) INTO STRICT v_max FROM public.collabs;
  FOR v_op IN SELECT value FROM jsonb_array_elements(p->'ops') LOOP
    v_oid := NULL;
    v_append := v_op->>'kind'='append';
    v_main := v_op->'main';
    IF jsonb_array_length(v_op#>'{relations,collection_operations}') IS DISTINCT FROM 1
       OR NOT (jsonb_array_length(v_op#>'{relations,collab_sources}')>0 OR
         (v_append AND v_main->>'image_url' IS NOT NULL
          AND v_op#>>'{expected,main,image_url}' IS NULL
          AND v_main - 'image_url' = (v_op#>'{expected,main}') - 'image_url'
          AND EXISTS (SELECT 1 FROM public.collab_sources s
            WHERE s.collab_id=(v_main->>'id')::bigint AND s.original_url=v_main->>'url'
              AND s.source_id=v_op#>>'{relations,collection_operations,0,source_id}'
              AND s.fragment_id=v_op#>>'{relations,collection_operations,0,fragment_id}'))) THEN
      RAISE EXCEPTION 'B9 incomplete relations'; END IF;
    IF v_append THEN
      v_id := (v_main->>'id')::bigint;
      SELECT to_jsonb(c) INTO STRICT v_returned FROM public.collabs c
        WHERE c.id=v_id AND to_jsonb(c)=v_op#>'{expected,main}' FOR UPDATE;
      IF v_main<>v_returned THEN
        UPDATE public.collabs AS c SET
          brand=coalesce(c.brand,d.brand),ip_name=coalesce(c.ip_name,d.ip_name),
          region=coalesce(c.region,d.region),start_date=coalesce(c.start_date,d.start_date),
          end_date=coalesce(c.end_date,d.end_date),image_url=coalesce(c.image_url,d.image_url)
          FROM jsonb_populate_record(NULL::public.collabs,v_main) d WHERE c.id=v_id
          RETURNING to_jsonb(c) INTO STRICT v_returned;
      END IF;
      v_expected := jsonb_set(v_expected,'{collabs}',(v_expected->'collabs') -
        (SELECT (n-1)::int FROM jsonb_array_elements(v_expected->'collabs') WITH ORDINALITY x(r,n)
          WHERE r->>'id'=v_id::text));
    ELSIF v_op->>'kind' IN ('create','split') AND v_main->>'product' IS NULL THEN
      INSERT INTO public.collabs AS c (${fields})
        SELECT ${fields} FROM jsonb_populate_record(NULL::public.collabs,v_main)
        RETURNING to_jsonb(c) INTO STRICT v_returned;
      v_id := (v_returned->>'id')::bigint;
      IF v_id<=v_max THEN RAISE EXCEPTION 'B9 identity'; END IF;
      v_max := v_id;
      v_main := v_main || jsonb_build_object('id',v_id,'created_at',v_returned->'created_at');
    ELSE RAISE EXCEPTION 'B9 unsupported action'; END IF;
    IF v_returned IS DISTINCT FROM v_main OR (v_main->>'created_at') IS NULL THEN
      RAISE EXCEPTION 'B9 main drift'; END IF;
    v_expected := jsonb_set(v_expected,'{collabs}',(v_expected->'collabs')||jsonb_build_array(v_main));
    v_activity := (v_op#>'{relations,collection_activities,0}') || jsonb_build_object('collab_id',v_id);
    IF v_append THEN
      UPDATE public.collection_activities AS a SET
        theme=coalesce(a.theme,d.theme),wave=coalesce(a.wave,d.wave),market=coalesce(a.market,d.market),
        revision=a.revision+1
        FROM jsonb_populate_record(NULL::public.collection_activities,v_activity) d
        WHERE a.collab_id=v_id AND to_jsonb(a)=v_op#>'{expected,activity}'
          AND a.revision=(v_op#>>'{expected,revision}')::bigint
        RETURNING to_jsonb(a) INTO STRICT v_returned;
      IF v_returned IS DISTINCT FROM v_activity THEN RAISE EXCEPTION 'B9 revision drift'; END IF;
      v_expected := jsonb_set(v_expected,ARRAY['collection_activities',
        (SELECT (n-1)::text FROM jsonb_array_elements(v_expected->'collection_activities') WITH ORDINALITY x(r,n)
          WHERE r->>'collab_id'=v_id::text)],v_activity);
    END IF;
    ${relationSQL}
    IF v_oid IS DISTINCT FROM v_op->>'operation_id' THEN RAISE EXCEPTION 'B9 missing operation'; END IF;
    v_receipts := v_receipts || jsonb_build_array(jsonb_build_object(
      'operation_id',v_oid,'collab_id',v_id,'url',v_main->>'url','created_at',v_main->>'created_at','status','written'));
  END LOOP;
  SELECT ${snapshot} INTO v_seen;
  FOR v_table IN SELECT jsonb_object_keys(v_expected) LOOP
    IF (SELECT jsonb_agg(x ORDER BY x) FROM jsonb_array_elements(v_seen->v_table) x)
       IS DISTINCT FROM (SELECT jsonb_agg(x ORDER BY x) FROM jsonb_array_elements(v_expected->v_table) x)
       THEN RAISE EXCEPTION 'B9 unexpected changes'; END IF;
  END LOOP;
  RETURN jsonb_build_object('batch',p->>'batch','planDigest',p->>'planDigest',
    'writtenAt',clock_timestamp(),'receipts',v_receipts);
END
`
// 一次性新增受信函数，创建与撤销客户端执行权限在同一事务。不替换同名已有对象。
export const installSQL=`DO $install$
BEGIN
  CREATE FUNCTION ${name}(p jsonb) RETURNS jsonb
    LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog SET TimeZone='UTC'
    AS $writer$${body}$writer$;
  REVOKE ALL ON FUNCTION ${name}(jsonb) FROM PUBLIC, anon, authenticated;
END $install$`
export const inspectSQL=`SELECT oid::text AS id,proowner=(current_user::regrole)::oid AND NOT prosecdef
    AND NOT has_function_privilege('anon',oid,'EXECUTE')
    AND NOT has_function_privilege('authenticated',oid,'EXECUTE')
    AND proconfig @> ARRAY['search_path=pg_catalog','TimeZone=UTC']
    AND encode(sha256(convert_to(prosrc,'UTF8')),'hex')='${sha(body)}' AS ok
  FROM pg_proc WHERE oid=to_regprocedure('${name}(jsonb)')`
export const applySQL=`SELECT ${name}($1::jsonb) AS result`
