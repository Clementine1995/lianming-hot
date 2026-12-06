-- 联名速递 · collabs 表结构升级
-- 执行方式：mcp__genie-baas__workbuddy_cloudservice_db_exec_sql
--           applicationId: wbapp_xJcfplAzA3ksc3kOcjhCiz
--           mode: "migrate"（DDL 绕 RLS）
--
-- 全部字段可空、全部带默认值，旧数据与旧前端不受影响，可分次执行。
-- 网页端已做兼容：读不到新列时自动退回 pub_date 逻辑。

-- ① 活动期：解决「按发文日过滤 + 过期下线」导致的漏报（最高优先级）
--    旧逻辑下「10月官宣、12月开售」的活动会在 30 天窗口后消失，但用户还买得到。
ALTER TABLE collabs ADD COLUMN IF NOT EXISTS start_date DATE;
ALTER TABLE collabs ADD COLUMN IF NOT EXISTS end_date   DATE;
ALTER TABLE collabs ADD COLUMN IF NOT EXISTS date_source TEXT;   -- 日期从哪来：标题定档 / 标题日期区间 / 人工补全
ALTER TABLE collabs ADD COLUMN IF NOT EXISTS phase      TEXT;    -- upcoming 未开售 / live 在售中（标题措辞推断）

-- ② 品牌赛道：与 category（IP 类型）正交的第二根筛选轴
--    「库迪 × 火影忍者」IP 类型是动漫，品牌赛道是茶饮咖啡，两个维度都要能筛。
ALTER TABLE collabs ADD COLUMN IF NOT EXISTS brand_track TEXT;

-- ③ 跨源合并：同一联名多家媒体报道时 url 不同，旧版只按 url 去重会留重复条目
ALTER TABLE collabs ADD COLUMN IF NOT EXISTS fingerprint  TEXT;
ALTER TABLE collabs ADD COLUMN IF NOT EXISTS also_urls    TEXT;  -- JSON 数组字符串
ALTER TABLE collabs ADD COLUMN IF NOT EXISTS also_sources TEXT;  -- JSON 数组字符串

-- ④ 渠道与限定范围：区域限定 / 门店物料是机器最容易漏的一类
ALTER TABLE collabs ADD COLUMN IF NOT EXISTS region_scope TEXT;  -- national / city / online / overseas
ALTER TABLE collabs ADD COLUMN IF NOT EXISTS cities       TEXT;  -- JSON 数组字符串
ALTER TABLE collabs ADD COLUMN IF NOT EXISTS channels     TEXT;  -- JSON 数组字符串

-- ⑤ 核验状态：支撑「待补全」队列与采集看板的完整度指标
ALTER TABLE collabs ADD COLUMN IF NOT EXISTS completeness   SMALLINT DEFAULT 0;
ALTER TABLE collabs ADD COLUMN IF NOT EXISTS last_verified_at TIMESTAMPTZ;

-- 索引：展示层改为全量拉取 + 客户端筛选，但仍保留按活动期与分类的服务端查询能力
CREATE INDEX IF NOT EXISTS idx_collabs_period   ON collabs (start_date, end_date);
CREATE INDEX IF NOT EXISTS idx_collabs_category ON collabs (category);
CREATE INDEX IF NOT EXISTS idx_collabs_track    ON collabs (brand_track);
CREATE INDEX IF NOT EXISTS idx_collabs_pub      ON collabs (pub_date DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_collabs_fingerprint ON collabs (fingerprint) WHERE fingerprint IS NOT NULL;

-- 回填：把已有 pub_date 当作活动开始日的下界估计（仅在 start_date 为空时）
-- 注意这是保守估计，真实活动期仍需靠标题抽取或人工补全。
UPDATE collabs SET start_date = pub_date WHERE start_date IS NULL AND pub_date IS NOT NULL;

-- 回填 fingerprint（旧行保守口径：归一化标题。新写入走 collect.js 的 bi/bis 口径：
-- 品牌+IP 排序拼接，有开始日 bis:pair|start，无开始日 bi:pair|发文年月）
UPDATE collabs
SET fingerprint = 't:' || regexp_replace(lower(title), '[\s《》「」『』【】\[\]（）()·・.,，。!！?？:：;；|｜\-—~～"''’”“]', '', 'g')
WHERE fingerprint IS NULL;

-- 校验
-- SELECT category, count(*) FROM collabs GROUP BY category ORDER BY 2 DESC;
-- SELECT count(*) FILTER (WHERE start_date IS NOT NULL) AS with_start,
--        count(*) FILTER (WHERE end_date   IS NOT NULL) AS with_end,
--        count(*) FILTER (WHERE brand_track IS NOT NULL AND brand_track <> '') AS with_track
-- FROM collabs;