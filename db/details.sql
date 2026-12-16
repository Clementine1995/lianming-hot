-- A5 仅限有建表权限的受信角色。先执行 preflight.sql。已有同名表时拒绝接管。
-- 整个块是一条语句。任一步失败时不留下公开半成品。
DO $setup$
BEGIN
  CREATE TABLE public.collab_details (
    collab_id bigint PRIMARY KEY REFERENCES public.collabs(id) ON DELETE RESTRICT,
    guide jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(guide)='array'),
    images jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(images)='array' AND jsonb_array_length(images)<=6),
    image_source text,
    events jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(events)='array'),
    checked_at timestamptz,
    state text NOT NULL DEFAULT 'withheld' CHECK(state IN ('published','withheld')),
    revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
    updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    import_batch text,
    CHECK (images='[]' OR (image_source IS NOT NULL AND image_source ~ '^https://[^[:space:]]+$')),
    CHECK (events='[]' OR checked_at IS NOT NULL)
  );
  ALTER TABLE public.collab_details ENABLE ROW LEVEL SECURITY;
  REVOKE ALL ON public.collab_details FROM PUBLIC, anon, authenticated;
  GRANT SELECT ON public.collab_details TO anon, authenticated;
  CREATE POLICY published_only ON public.collab_details FOR SELECT TO anon, authenticated
    USING (state='published' AND EXISTS (SELECT 1 FROM public.collabs c WHERE c.id=collab_id));

  CREATE FUNCTION public.check_collab_details() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $trigger$
  DECLARE e jsonb;
  BEGIN
    IF TG_OP='UPDATE' THEN
      IF NEW.collab_id<>OLD.collab_id THEN RAISE EXCEPTION 'collab_id immutable'; END IF;
      -- 人工修改不携带新的批次号，后续规划不得把它当作仍可自动补缺的记录。
      IF NEW.import_batch=OLD.import_batch THEN NEW.import_batch := NULL; END IF;
      NEW.revision := OLD.revision+1;
    ELSE
      NEW.revision := 1;
    END IF;
    NEW.updated_at := clock_timestamp();
    FOR e IN SELECT value FROM jsonb_array_elements(NEW.images) LOOP
      IF jsonb_typeof(e)<>'string' OR (e #>> '{}') !~ '^https://[^[:space:]]+$' THEN RAISE EXCEPTION 'invalid image'; END IF;
    END LOOP;
    FOR e IN SELECT value FROM jsonb_array_elements(NEW.guide) LOOP
      IF NOT coalesce(jsonb_typeof(e->'fields')='array' AND jsonb_array_length(e->'fields')>0
        AND length(trim(e->>'text'))>0 AND length(trim(e->>'source'))>0 AND e->>'url' ~ '^https?://[^[:space:]]+$'
        AND (e->>'date')::date::text=e->>'date', false) THEN RAISE EXCEPTION 'invalid guide'; END IF;
    END LOOP;
    FOR e IN SELECT value FROM jsonb_array_elements(NEW.events) LOOP
      IF NOT coalesce(e->>'kind' IN ('start','end','final') AND (e->>'date')::date::text=e->>'date'
        AND length(trim(e->>'quote'))>0 AND length(trim(e->>'scope'))>0 AND length(trim(e->>'label'))>0
        AND e->>'url' ~ '^https?://[^[:space:]]+$' AND (e->>'checkedAt')::timestamptz=NEW.checked_at, false)
      THEN RAISE EXCEPTION 'invalid event evidence'; END IF;
    END LOOP;
    RETURN NEW;
  END $trigger$;
  CREATE TRIGGER check_details BEFORE INSERT OR UPDATE ON public.collab_details
    FOR EACH ROW EXECUTE FUNCTION public.check_collab_details();
END $setup$;
