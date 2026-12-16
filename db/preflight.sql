-- A5 只读预检。用管理端和两个客户端角色分别检查。行数仅代表执行角色可见范围。
SELECT current_user AS run_as, current_setting('server_version') AS postgres,
       (SELECT count(*) FROM public.collabs) AS visible_collabs,
       pg_get_serial_sequence('public.collabs', 'id') AS id_sequence,
       to_regtype('jsonb') AS json_type,
       (SELECT jsonb_agg(rolname) FROM pg_roles WHERE rolname IN ('anon','authenticated')) AS client_roles,
       c.relname, c.relrowsecurity AS rls_enabled, pg_get_userbyid(c.relowner) AS owner,
       (SELECT jsonb_object_agg(a.attname,format_type(a.atttypid,a.atttypmod))
          FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped) AS columns,
       (SELECT jsonb_agg(indexdef) FROM pg_indexes WHERE schemaname='public' AND tablename=c.relname) AS indexes,
       (SELECT jsonb_agg(pg_get_constraintdef(oid)) FROM pg_constraint WHERE conrelid=c.oid) AS constraints,
       (SELECT jsonb_agg(to_jsonb(p)) FROM pg_policies p WHERE schemaname='public' AND tablename=c.relname) AS policies,
       (SELECT jsonb_object_agg(rolname, jsonb_build_object(
          'read',has_table_privilege(oid,c.oid,'SELECT'),
          'write',has_table_privilege(oid,c.oid,'INSERT,UPDATE,DELETE,TRUNCATE'),
          'bypass',rolbypassrls OR rolsuper)) FROM pg_roles WHERE rolname IN ('anon','authenticated')) AS clients
FROM pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relname IN ('collabs','collab_details');
