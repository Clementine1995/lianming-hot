-- 656《王者荣耀》×《喜羊羊与灰太狼》（游民星空 2281344）补齐封面 / 图集 / 攻略并核正上线日
-- 执行环境：拥有 genie-baas 的 WorkBuddy 会话，mcp__genie-baas__workbuddy_cloudservice_db_exec_sql
--   applicationId = wbapp_xJcfplAzA3ksc3kOcjhCiz，mode = "write"
--   本工具单次只执行一条语句，下面两条 UPDATE 请分两次执行；末尾 SELECT 用于回读核对。
--
-- 依据：
--   1) 原文 https://www.gamersky.com/news/202612/2281344.shtml（游民星空 2026-12-28）：
--      正文 17 张图（origin_ 原图均可无 referer 直连）；「据了解，此次联动将会推出四款新皮肤：孙权-喜羊羊；嫦娥-美羊羊；阿轲-红太狼；高渐离-灰太狼。」
--   2) 官方公告 https://pvp.qq.com/web201706/newsdetail.shtml?tid=814334（王者荣耀官网 2026-12-28，王者运营团队）：
--      · 12 月 29 日版本更新后 S46 赛季战令（喜羊羊与灰太狼联动主题）开启：免费版 5 级高渐离-灰太狼（勇者）、40 级升史诗；188 点券进阶版 30 级阿轲-红太狼（史诗）。
--      · 2027 年 1 月 1 日喜羊羊与灰太狼联动上新：孙权-喜羊羊、嫦娥-美羊羊礼包 1 月 1 日 00:00—1 月 7 日 23:59 售 490 点券，1 月 8 日 00:00 上架商城（888 点券，首周 710），至 3 月 1 日 23:59。
--      原 12-28「人工核定上线日」与官网不符，改为 12-29（战令最先可获取日）；end_date 仍留空（战令随赛季结束，官方未在公告正文写死整场截止日）。
--
-- 说明：
--   · collabs.image_url 取原文正文第一张有效图（联动 LOGO 场景）；collab_details.images 按 封面 + 战令双人 + 孙权 + 嫦娥 + 阿轲 + 高渐离 共 6 张（上限 6）。
--   · 攻略原句取原文按「。；」切句后的整句（与 collect 的 extractGuide 自动抽取结果一致）：含分号的长句会被切成
--     「…四款新皮肤：孙权-喜羊羊」，guideIssue 才能整句对上；fields=['商品']，与 product 同归「有什么」行。
--   · collab_details 的 revision / updated_at / import_batch 由 check_collab_details 触发器自动维护，不要手工写。
--   · events[].checkedAt 必须与 checked_at 完全相等（timestamptz），本文件统一写死为 2026-12-31T03:19:52Z。
--   · 未改 fingerprint（v2: 活动键由参与方/企划生成，与 start_date 无关）、url、brand、ip_name。

-- ① 主表：封面、地区、上线日、产品短句、完整度
UPDATE public.collabs SET
  image_url    = 'https://img1.gamersky.com/upimg/pic/2026/12/28/origin_202612281154514184.jpg',
  region       = 'cn',
  start_date   = '2026-12-29',
  date_source  = '官方公告「12月29日版本更新后」',
  phase        = 'live',
  product      = '四款联动皮肤',
  completeness = 8
WHERE id = 656
  AND url = 'https://www.gamersky.com/news/202612/2281344.shtml';

-- ② 详情表：图集、图片出处、攻略原句、时间线（替换原 12-28 人工核定节点）
UPDATE public.collab_details SET
  images = '[
    "https://img1.gamersky.com/upimg/pic/2026/12/28/origin_202612281154514184.jpg",
    "https://img1.gamersky.com/upimg/pic/2026/12/28/origin_202612281154528832.jpg",
    "https://img1.gamersky.com/upimg/pic/2026/12/28/origin_202612281154545864.jpg",
    "https://img1.gamersky.com/upimg/pic/2026/12/28/origin_202612281154548339.jpg",
    "https://img1.gamersky.com/upimg/pic/2026/12/28/origin_202612281154535141.jpg",
    "https://img1.gamersky.com/upimg/pic/2026/12/28/origin_202612281154537624.jpg"
  ]'::jsonb,
  image_source = 'https://www.gamersky.com/news/202612/2281344.shtml',
  guide = '[
    {
      "url": "https://www.gamersky.com/news/202612/2281344.shtml",
      "date": "2026-12-28",
      "text": "据了解，此次联动将会推出四款新皮肤：孙权-喜羊羊",
      "fields": ["商品"],
      "source": "正文"
    }
  ]'::jsonb,
  checked_at = '2026-12-31T03:19:52Z',
  events = '[
    {
      "url": "https://pvp.qq.com/web201706/newsdetail.shtml?tid=814334",
      "date": "2026-12-29",
      "kind": "start",
      "label": "联动战令上线",
      "scope": "S46 赛季战令（高渐离-灰太狼、阿轲-红太狼）",
      "quote": "12月29日版本更新后喜羊羊与灰太狼联动主题赛季战令快乐开启。免费版赛季战令 5 级即可获取高渐离-灰太狼（勇者品级），40级可免费提升至史诗品级。188点券/绑定点券即可开启进阶版战令，30级获取阿轲-红太狼（史诗品级）。",
      "checkedAt": "2026-12-31T03:19:52Z"
    },
    {
      "url": "https://pvp.qq.com/web201706/newsdetail.shtml?tid=814334",
      "date": "2027-01-01",
      "kind": "start",
      "label": "孙权-喜羊羊、嫦娥-美羊羊上线",
      "scope": "孙权-喜羊羊、嫦娥-美羊羊联动皮肤",
      "quote": "2027年1月1日，新年开启。王昭君-梦江南等全新皮肤上线，喜羊羊与灰太狼联动上新，奇幻商店限定皮肤限时返场，精彩内容不容错过。",
      "checkedAt": "2026-12-31T03:19:52Z"
    }
  ]'::jsonb
WHERE collab_id = 656;

-- ③ 回读核对（read 模式）
-- SELECT id, title, region, start_date, end_date, date_source, phase, product, completeness, image_url, fingerprint
-- FROM public.collabs WHERE id = 656;
-- SELECT collab_id, state, revision, import_batch, checked_at, image_source,
--        jsonb_array_length(images) AS images, jsonb_array_length(guide) AS guide, jsonb_array_length(events) AS events
-- FROM public.collab_details WHERE collab_id = 656;
