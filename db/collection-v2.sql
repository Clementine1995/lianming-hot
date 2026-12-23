-- B5 离线增量结构。由 collection-migration.mjs 在事务内首次安装。
-- 不改旧表、索引、触发器或已发布数据。只有 collabs 和通过旧 RLS 的详情用于展示。
CREATE TABLE public.entities (
  entity_id text PRIMARY KEY,
  canonical_name text NOT NULL CHECK (btrim(canonical_name)<>''),
  kind text NOT NULL CHECK (kind IN ('brand','ip','character','organization')),
  scope text NOT NULL
);
CREATE TABLE public.entity_aliases (
  entity_id text NOT NULL REFERENCES public.entities,
  alias text NOT NULL,
  normalized text NOT NULL,
  scope text NOT NULL,
  origin text NOT NULL,
  state text NOT NULL CHECK (state IN ('approved','pending')),
  PRIMARY KEY (entity_id,alias,scope)
);
CREATE INDEX aliases_by_name ON public.entity_aliases(normalized,scope);

CREATE TABLE public.collection_activities (
  collab_id bigint PRIMARY KEY REFERENCES public.collabs,
  activity_key text NOT NULL UNIQUE,
  parent_id bigint REFERENCES public.collection_activities CHECK (parent_id<>collab_id),
  theme text,
  wave text,
  market text,
  revision bigint NOT NULL DEFAULT 1 CHECK (revision>0)
);
CREATE TABLE public.collab_participants (
  collab_id bigint NOT NULL REFERENCES public.collection_activities,
  entity_id text NOT NULL REFERENCES public.entities,
  role text NOT NULL CHECK (role IN ('brand','ip','character','organization','unknown')),
  original_name text NOT NULL,
  position smallint NOT NULL CHECK (position>0),
  PRIMARY KEY (collab_id,entity_id,role),
  UNIQUE (collab_id,position)
);
CREATE INDEX participants_by_entity ON public.collab_participants(entity_id,collab_id);

-- 一行是一篇文档的一个版本。旧文没有原文摘要，不把它伪装成已核读版本。
CREATE TABLE public.sources (
  source_id text PRIMARY KEY,
  normalized_url text,
  version text NOT NULL,
  UNIQUE (normalized_url,version)
);
CREATE TABLE public.collab_sources (
  collab_id bigint NOT NULL REFERENCES public.collection_activities,
  source_id text NOT NULL REFERENCES public.sources,
  fragment_id text NOT NULL,
  doc_id text NOT NULL,
  original_url text NOT NULL,
  publisher text,
  published_on date,
  checked_at timestamptz,
  evidence jsonb NOT NULL CHECK (jsonb_typeof(evidence)='object'),
  PRIMARY KEY (collab_id,source_id,fragment_id)
);
CREATE INDEX activities_by_source ON public.collab_sources(source_id,fragment_id);
CREATE TABLE public.collab_products (
  collab_id bigint NOT NULL,
  source_id text NOT NULL,
  fragment_id text NOT NULL,
  product_key text NOT NULL,
  scope text,
  price_type text,
  product jsonb NOT NULL CHECK (jsonb_typeof(product)='object'),
  PRIMARY KEY (collab_id,source_id,fragment_id,product_key),
  FOREIGN KEY (collab_id,source_id,fragment_id) REFERENCES public.collab_sources
);
CREATE TABLE public.collection_candidates (
  candidate_id text PRIMARY KEY,
  collab_id bigint REFERENCES public.collection_activities,
  source_id text NOT NULL REFERENCES public.sources,
  doc_id text NOT NULL,
  fragment_id text NOT NULL,
  reason text NOT NULL,
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','resolved')),
  payload jsonb NOT NULL,
  raw_response jsonb,
  retry_at timestamptz
);
CREATE TABLE public.collection_operations (
  operation_id text PRIMARY KEY,
  batch text NOT NULL,
  collab_id bigint NOT NULL,
  source_id text NOT NULL,
  fragment_id text NOT NULL,
  changes jsonb NOT NULL,
  FOREIGN KEY (collab_id,source_id,fragment_id) REFERENCES public.collab_sources
);

-- 即使平台通过默认权限自动授权，客户端也不能查询这些表。无客户端 RLS 放行策略。
DO $private$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['entities','entity_aliases','collection_activities','collab_participants',
    'sources','collab_sources','collab_products','collection_candidates','collection_operations']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated',t);
  END LOOP;
END $private$;
