# 云端待办（需要在有 genie-baas 的那台电脑 / WorkBuddy 会话里做）

> 生成时间：2026-12-08。Qoder 侧没有 `mcp__genie-baas__workbuddy_cloudservice_db_exec_sql`，云库写入、网页发布、改定时任务提示词都只能在那台电脑做。
> 本文件里的 SQL 都是**全文内嵌**，直接复制粘贴即可（`data/` 被 .gitignore 忽略，不会随仓库同步过去）。

写库工具：`mcp__genie-baas__workbuddy_cloudservice_db_exec_sql`，参数 `applicationId: "wbapp_xJcfplAzA3ksc3kOcjhCiz"` + `sql`；写数据 `mode: "write"`、查询 `mode: "read"`。

---

## ① 回灌封面图（39 + 3 条 UPDATE）

背景：2026-12-08 把封面图判定从「静态白名单」改成「实测无 referer 直链」（`src/imgcheck.js`），本地补抓出这 42 张图。**按 url 匹配，重复执行幂等。**

### 1-1 39 条（`data/image-batches-2/ib2-01.sql`）

```sql
UPDATE collabs AS c SET image_url = v.image_url
FROM (VALUES
('https://www.gamersky.com/news/202612/2261841.shtml', 'https://img1b.gamersky.com/users/clubcontent/2026/12/07/origin_10742696_9575130.jpg'),
('https://caijing.iqilu.com/cjzx/2026/1207/5968674.shtml', 'https://img12.iqilu.com/10339/clue/202612/07/1e23308e-351b-4150-9101-36d594d26a98.jpeg'),
('https://www.gamersky.com/news/202612/2260814.shtml', 'https://img1b.gamersky.com/users/clubcontent/2026/12/04/origin_8204994_9556786.jpg'),
('https://news.pconline.com.cn/2186/21868103.html', 'https://img0.pconline.com.cn/pconline/jrzcz/2609/20269/7/17887739776278710.png'),
('https://www.gamersky.com/news/202611/2255206.shtml', 'https://img1b.gamersky.com/users/clubcontent/2026/11/27/origin_11132880_9514552.jpg'),
('https://www.gamersky.com/news/202611/2242400.shtml', 'https://img1.gamersky.com/upimg/pic/2026/11/07/origin_202611071413495010.jpg'),
('https://www.gamersky.com/news/202611/2242366.shtml', 'https://img1b.gamersky.com/new/content/2026/11/07/cas_auto/origin_0_9340444.jpg'),
('https://www.gamersky.com/news/202611/2242143.shtml', 'https://img1.gamersky.com/upimg/pic/2026/11/06/origin_202611061541211671.jpg'),
('https://socialbeta.com/campaign/28908', 'https://socialbeta.oss-cn-hangzhou.aliyuncs.com/upload/224935-k4_R2KZUtElaHu9c.jpg'),
('https://www.gamersky.com/news/202611/2240618.shtml', 'https://img1.gamersky.com/upimg/pic/2026/11/04/origin_202611041409038722.jpg'),
('https://www.gamersky.com/news/202611/2239638.shtml', 'https://img1.gamersky.com/upimg/pic/2026/11/03/origin_202611031056249795.jpg'),
('https://socialbeta.com/campaign/28903', 'https://socialbeta.oss-cn-hangzhou.aliyuncs.com/upload/210618-VXisduimzBqoRqsy.jpg'),
('https://www.gamersky.com/news/202611/2238670.shtml', 'https://img1.gamersky.com/upimg/pic/2026/11/01/origin_202611011743578443.png'),
('https://www.gamersky.com/news/202611/2238564.shtml', 'https://img1.gamersky.com/upimg/pic/2026/11/01/origin_202611011337186152.png'),
('https://www.yystv.cn/n/1015305', 'https://alioss.yystv.cn/news/17342cf3358053ec4adbcf6222ae453e.jpg_w360'),
('https://socialbeta.com/article/111464', 'https://socialbeta.oss-cn-hangzhou.aliyuncs.com/upload/4317-7jqCDOaP_nF0Wtc1.png'),
('https://www.gamersky.com/news/202610/2237620.shtml', 'https://img1.gamersky.com/upimg/pic/2026/10/30/origin_202610300949016284.png'),
('https://socialbeta.com/campaign/28862', 'https://socialbeta.oss-cn-hangzhou.aliyuncs.com/upload/24325-70ZkIN45wyqc0BRI.jpg'),
('https://socialbeta.com/campaign/28852', 'https://socialbeta.oss-cn-hangzhou.aliyuncs.com/upload/198246-kzeEpp6sh6RQAzjB.jpg'),
('https://www.gamersky.com/news/202610/2237532.shtml', 'https://img1.gamersky.com/upimg/pic/2026/10/29/origin_202610291912499239.jpg'),
('https://socialbeta.com/campaign/28818', 'https://socialbeta.oss-cn-hangzhou.aliyuncs.com/upload/198246-mt83P98o8pwURXCe.jpg'),
('https://shouyou.gamersky.com/news/202610/2235480.shtml', 'https://img1.gamersky.com/image2026/10/20261027_lq_233_1/1141_S.jpg'),
('https://socialbeta.com/campaign/28782', 'https://socialbeta.oss-cn-hangzhou.aliyuncs.com/upload/198246-1792576049.jpg'),
('https://shouyou.gamersky.com/news/202610/2232201.shtml', 'https://img1.gamersky.com/image2026/10/20261021_lq_233_1/1277_S.jpg'),
('https://socialbeta.com/campaign/28747', 'https://socialbeta.oss-cn-hangzhou.aliyuncs.com/upload/198246-1792145626.jpg'),
('https://socialbeta.com/campaign/28737', 'https://socialbeta.oss-cn-hangzhou.aliyuncs.com/upload/198246-1791969796.jpg'),
('https://socialbeta.com/campaign/28698', 'https://socialbeta.oss-cn-hangzhou.aliyuncs.com/upload/198246-1791621810.jpg'),
('https://socialbeta.com/campaign/28591', 'https://socialbeta.oss-cn-hangzhou.aliyuncs.com/upload/198246-1791445479.png'),
('https://shouyou.gamersky.com/news/202610/2222814.shtml', 'https://img1.gamersky.com/upimg/pic/2026/10/08/origin_202610080928563150.jpg'),
('https://www.gamersky.com/news/202610/2222609.shtml', 'https://img1.gamersky.com/upimg/pic/2026/10/07/origin_202610071404396073.jpg'),
('https://shouyou.gamersky.com/news/202609/2220551.shtml', 'https://img1.gamersky.com/image2026/09/20260930_hts_21_5/1156_S.jpg'),
('https://socialbeta.com/campaign/28626', 'https://socialbeta.oss-cn-hangzhou.aliyuncs.com/upload/210618-1790677642.jpg'),
('https://shouyou.gamersky.com/news/202609/2218050.shtml', 'https://img1.gamersky.com/upimg/pic/2026/09/28/origin_202609281207415734.jpg'),
('https://www.gamersky.com/news/202609/2216301.shtml', 'https://img1.gamersky.com/upimg/pic/2026/09/24/origin_202609241057363334.jpg'),
('https://socialbeta.com/campaign/28551', 'https://socialbeta.oss-cn-hangzhou.aliyuncs.com/upload/198246-1789901775.jpg'),
('https://shouyou.gamersky.com/news/202609/2213754.shtml', 'https://img1.gamersky.com/image2026/09/20260921_lq_233_2/1186_S.jpg'),
('https://socialbeta.com/campaign/28546', 'https://socialbeta.oss-cn-hangzhou.aliyuncs.com/upload/198246-1789631126.jpg'),
('https://socialbeta.com/campaign/28514', 'https://socialbeta.oss-cn-hangzhou.aliyuncs.com/upload/198246-1789557366.jpg'),
('https://www.gamersky.com/news/202609/2206826.shtml', 'https://img1.gamersky.com/upimg/pic/2026/09/10/origin_202609101141559645.png')
) AS v(url, image_url)
WHERE c.url = v.url;
```

### 1-2 3 条门户条目（`data/image-batches-2/ib2-02.sql`）

新京报 SHAKE SHACK×泡泡玛特 / 界面 / 经济参考报——就是「原文明明有图、卡片却是渐变」那三条。

```sql
UPDATE collabs AS c SET image_url = v.image_url
FROM (VALUES
('http://www.jjckb.cn/20261207/277b63a46b494b4c9d856c018055a50f/c.html', 'https://cbres.jjckb.cn/data/1/images/2026/1207/17966313104521644_800x1067.png'),
('https://www.jiemian.com/article/15412290.html', 'https://img.jiemian.com/101/original/20261205/import_1796443358946520250010.jpg'),
('https://www.bjnews.com.cn/detail/1796385872129289.html', 'https://media.bjnews.com.cn/xn/2026/12/04/6b12881f92f6f1730076b12881f92f6b.jpg?x-oss-process=image/resize,m_lfit,w_800/quality,q_80')
) AS v(url, image_url)
WHERE c.url = v.url;
```

> 注：`data/image-batches-20261208/ib-01.sql` 与 1-2 内容完全相同，**二选一执行即可**。

---

## ② 清掉 2 条噪声条目（先查后删）

2026-12-08 收紧过滤后本地拦下的 2 条：一条「联名信」是文件文书不是品牌合作，一条「正谈更多联动」= 还没官宣。

先查云库里是否真的有：

```sql
SELECT id, title, source, pub_date, url
FROM collabs
WHERE url IN (
  'https://www.163.com/dy/article/LDK23DVA0549BAP0.html',
  'https://www.gamersky.com/news/202611/2255083.shtml'
);
```

确认无误后删除：

```sql
DELETE FROM collabs
WHERE url IN (
  'https://www.163.com/dy/article/LDK23DVA0549BAP0.html',
  'https://www.gamersky.com/news/202611/2255083.shtml'
);
```

---

## ③ 重贴云端定时任务的提示词

两份 prompt 本次都改了封面图规则（白名单 → 优先名单 + 实测口径），**云端定时任务要手动重贴才生效**：

- `cloud-automation-prompt.md`（完整版）
- `cloud-automation-prompt-short.md`（精简版）

按现场用的是哪一份贴哪一份；定时任务 id 见 `.workbuddy/local-secrets.md`（本地文件，不入库）。

---

## ④ 重新发布网页

本次改了 `index.html` + `assets/app.css` + `assets/app.js`（移动端触屏适配、滚动揭示零高度兜底、IntersectionObserver 泄漏修复，版本号已 bump 到 `?v=20261208h`）。

`workbuddy_sites_deploy`，参数：

- `appId`: `wbapp_xJcfplAzA3ksc3kOcjhCiz`
- `directory`: 项目路径
- `domainPrefix`: `lianming`
- `language`: `static`

**必须 `index.html` 和 `assets/` 一起发**，只发 index.html 会 404。

---

## ⑤ 做完怎么验

1. 刷新 `https://lianming.app.workbuddy.host/`，搜「SHAKE SHACK」→ 卡片封面应是海报图而不是渐变。
2. 随机翻几张卡片，封面不该出现裂图（前端 `onerror` 会移除加载失败的图并降级渐变，所以真看到裂图说明 `image_url` 写错了）。
3. 查库确认写进去了：

```sql
SELECT url, image_url FROM collabs
WHERE url IN (
  'https://www.bjnews.com.cn/detail/1796385872129289.html',
  'https://www.jiemian.com/article/15412290.html',
  'http://www.jjckb.cn/20261207/277b63a46b494b4c9d856c018055a50f/c.html'
);
```

4. 明天早 8 点定时任务跑完后，看新增条目是否带封面（③ 生效的标志）。

---

## ⑥ 盘点文（digest）新信源入库：10 条 INSERT + 3 条合并（2026-12-09）

背景：用户报「库迪×蓝精灵没有」，查出根因是**采集单元错了**——茶咖联名的真实载体是「一篇盘点文 = N 条联名」，而盘点文标题不含「联名」二字，所以 SocialBeta 不收、按标题搜不到、一手渠道在微博微信（反爬）。本地已新增 `digest` 信源类型（`src/digest.js` + `sources.json` 的 `canbaodian-weekly`）与召回率闭环（`src/recall.js`、`npm run recall`、`coverage.recall`）。本地 233 → 248 条。

**召回率实测**：餐宝典三期「联名」小节共 14 条 ground truth，全库命中 14；**剔除盘点文后其它信源只命中 6 条（43%）**。对云库单独量是 6/11（55%）——云端自动化的 `搜索兜底·一周茶咖大事件` 已经捞到一部分，但仍漏库迪×蓝精灵、霸王茶姬×逆水寒、CoCo×战双帕弥什等。

### 6-1 先查（确认这 10 条 url 不在库、3 条合并目标还在）

```sql
SELECT id, title, url, start_date, fingerprint FROM collabs
WHERE url LIKE '%m.163.com/dy/article/LDI49KGO0519EGA0%'
   OR url LIKE '%m.163.com/dy/article/LD0PEB8O0519EGA0%'
   OR url LIKE '%m.163.com/dy/article/LCEQ3A920519EGA0%'
   OR id IN (402, 400, 381);
```

### 6-2 INSERT 10 条（`data/digest-batches/insert.oneline.sql`）

**为什么不是 13 条**：蜜雪冰城×盗墓笔记、爷爷不泡茶×以闪亮之名、瑞幸咖啡×原神 云库已有（id 402/400/381）。它们的**存储指纹口径与当前不一致**（402 的 pair 没排序、381 还是 `t:` 标题 fallback、400 是后来回填 start_date 但指纹没重算），所以 `uq_collabs_fingerprint` **挡不住**，直接插会多出 3 条重复。这 3 条走 6-3 合并。

```sql
INSERT INTO collabs (title, brand, ip_name, product, url, source, pub_date, region, category, start_date, end_date, date_source, phase, brand_track, collab_type, image_url, fingerprint, also_urls, also_sources, completeness) VALUES ('星巴克 × 宝可梦', '星巴克', '宝可梦', NULL, 'https://m.163.com/dy/article/LDI49KGO0519EGA0.html#d2', '餐宝典·一周茶咖·2026-12-07', '2026-12-07', 'cn', 'toy', '2026-12-01', NULL, '正文日期+开售动词', NULL, 'food', 'collab', NULL, 'bis:宝可梦|星巴克|2026-12-01', NULL, NULL, '7'), ('霸王茶姬 ×《逆水寒》', '霸王茶姬', '逆水寒', NULL, 'https://m.163.com/dy/article/LDI49KGO0519EGA0.html#d3', '餐宝典·一周茶咖·2026-12-07', '2026-12-07', 'cn', 'game', '2026-12-04', NULL, '正文日期+开售动词', NULL, 'food', 'collab', NULL, 'bis:逆水寒|霸王茶姬|2026-12-04', NULL, NULL, '7'), ('库迪咖啡 × 蓝精灵', '库迪咖啡', '蓝精灵', NULL, 'https://m.163.com/dy/article/LDI49KGO0519EGA0.html#d4', '餐宝典·一周茶咖·2026-12-07', '2026-12-07', 'cn', 'food', NULL, NULL, NULL, NULL, 'food', 'collab', NULL, 'bi:库迪咖啡|蓝精灵|2026-12', NULL, NULL, '5'), ('霸王茶姬（新加坡）× TXT成员SOOBIN', '霸王茶姬', 'TXT', NULL, 'https://m.163.com/dy/article/LDI49KGO0519EGA0.html#d6', '餐宝典·一周茶咖·2026-12-07', '2026-12-07', 'overseas', 'food', '2026-12-04', NULL, '正文日期+开售动词', NULL, 'food', 'collab', NULL, 'bis:txt|霸王茶姬|2026-12-04', NULL, NULL, '7'), ('茶百道 × 罗渽民（NCT）', '茶百道', '罗渽民', NULL, 'https://m.163.com/dy/article/LDI49KGO0519EGA0.html#d7', '餐宝典·一周茶咖·2026-12-07', '2026-12-07', 'overseas', 'food', NULL, NULL, NULL, NULL, 'food', 'collab', NULL, 'bi:罗渽民|茶百道|2026-12', NULL, NULL, '5'), ('CoCo都可 × 《战双帕弥什》', 'CoCo 都可', '战双帕弥什', NULL, 'https://m.163.com/dy/article/LDI49KGO0519EGA0.html#d9', '餐宝典·一周茶咖·2026-12-07', '2026-12-07', 'cn', 'food', NULL, NULL, NULL, NULL, 'food', 'collab', NULL, 'bi:coco都可|战双帕弥什|2026-12', NULL, NULL, '5'), ('Manner × 韩国设计师品牌Woo Youngmi', 'MANNER', 'Woo Youngmi', NULL, 'https://m.163.com/dy/article/LDI49KGO0519EGA0.html#d11', '餐宝典·一周茶咖·2026-12-07', '2026-12-07', 'cn', 'food', '2026-12-02', NULL, '正文日期+开售动词', NULL, 'food', 'collab', NULL, 'bis:manner|wooyoungmi|2026-12-02', NULL, NULL, '7'), ('茉莉奶白×RIIZE', '茉莉奶白', 'RIIZE', NULL, 'https://m.163.com/dy/article/LD0PEB8O0519EGA0.html#d8', '餐宝典·一周茶咖·2026-11-30', '2026-11-30', 'cn', 'culture', '2026-11-26', NULL, '正文日期+开售动词', NULL, 'food', 'collab', NULL, 'bis:riize|茉莉奶白|2026-11-26', NULL, NULL, '7'), ('星巴克×宝可梦', '星巴克', '宝可梦', NULL, 'https://m.163.com/dy/article/LD0PEB8O0519EGA0.html#d9', '餐宝典·一周茶咖·2026-11-30', '2026-11-30', 'cn', 'toy', '2026-11-28', NULL, '正文日期+开售动词（多候选取最早开始/最晚结束）', NULL, 'food', 'collab', NULL, 'bis:宝可梦|星巴克|2026-11-28', NULL, NULL, '7'), ('肯悦×听潮阁', '肯悦', '听潮阁', NULL, 'https://m.163.com/dy/article/LCEQ3A920519EGA0.html#d8', '餐宝典·一周茶咖·2026-11-23', '2026-11-23', 'cn', 'other', NULL, NULL, NULL, NULL, NULL, 'collab', NULL, 'bi:听潮阁|肯悦|2026-11', NULL, NULL, '5') ON CONFLICT (url) DO NOTHING;
```

### 6-3 合并 3 条（`data/digest-batches/merge.sql`，只追加溯源，幂等）

这 3 条云库已有同一事件，**不要重复 INSERT**。把盘点文 url/source 挂到 `also_urls`/`also_sources` 保留溯源。**不动 fingerprint**——改它可能撞上别的行的唯一索引，留给单独的查重清理（约定 14 / B3）。

```sql
UPDATE collabs SET also_urls = '["https://m.163.com/dy/article/LDI49KGO0519EGA0.html#d1"]', also_sources = '["餐宝典·一周茶咖·2026-12-07"]' WHERE id = 402;
UPDATE collabs SET also_urls = '["https://m.163.com/dy/article/LDI49KGO0519EGA0.html#d5"]', also_sources = '["餐宝典·一周茶咖·2026-12-07"]' WHERE id = 400;
UPDATE collabs SET also_urls = '["https://m.163.com/dy/article/LDI49KGO0519EGA0.html#d10"]', also_sources = '["餐宝典·一周茶咖·2026-12-07"]' WHERE id = 381;
```

⚠️ 执行前先跑 6-1 确认这 3 个 id 的 `also_urls` 现值。**若已有值，要把新 url 追加进去而不是覆盖**（上面的 SQL 是按「现值为空」生成的；本地生成时云库这 3 行 `also_urls` 为空）。

### 6-4 重贴定时任务提示词（digest 信源 + 地区口径）

两份 prompt 文件已同步，**云端定时任务要手动重贴才生效**：`cloud-automation-prompt.md`（完整版）/ `cloud-automation-prompt-short.md`（精简版）。本次新增口径：

- 第 5 路「盘点文 digest」采集：账号页自动发现期次、只取「联名」小节、三种期次形态、序号连续性定边界、整段纯文本、按首个 `｜` 切、pair 必须含连接符、url 用 `文章URL#d序号`、活动期从描述抽、region 看标题+描述
- **地区判定先抹产地修饰语**：「韩国设计师品牌」「全球总部旗舰店」里的地名是来源/门店级别，不是活动市场 → cn。不抹会误判 overseas
- trusted 源清单加上「餐宝典盘点文的联名小节」

### 6-5 做完怎么验

```sql
-- 应为 10 条
SELECT count(*) FROM collabs WHERE source LIKE '餐宝典·一周茶咖%';
-- 应有 1 条，region=cn、start_date 为 NULL（原文写「具体产品暂未公布」，不编造日期）
SELECT title, brand, ip_name, region, start_date, date_source FROM collabs WHERE url LIKE '%LDI49KGO0519EGA0.html#d4';
-- 应为 3 行，also_urls 含盘点文链接
SELECT id, title, also_urls FROM collabs WHERE id IN (402, 400, 381);
```

刷新网页搜「蓝精灵」→ 应出现「库迪咖啡 × 蓝精灵」卡片（无活动期，显示「日期见原文」）。搜「逆水寒」「战双帕弥什」「听潮阁」同样应能命中。
