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

## ⑥ 盘点文（digest）入库：**只剩 3 条合并 + 1 条指纹修正**（2026-12-09 更新）

> **本节已按云库实际状态重写。** 原先写的「10 条 INSERT + 3 条合并」大部分已经落地：2026-12-09 20:11 有一次批量写入，把 13 条盘点文条目里的 **7 条写成了独立行**（id 465–471，含**库迪×蓝精灵**）、**3 条并进了已有行的 `also_urls`**（id=128 星巴克×宝可梦、id=11 茉莉奶白×RIIZE 等）。核对方式：`url` 列查不到时**还要查 `also_urls` 数组**，只查 `url` 会把已合并的误判成待插入。
>
> 当前核对结果（云库 362 行）：本地 13 条 digest → 独立行 7、已并入 also_urls 3、**真缺 3**。

### 6-1 还差的 3 条：合并，不要 INSERT

这 3 条云库已有同一事件，**再 INSERT 会多出重复卡片**。把盘点文 url/source 追加到已有行的 `also_urls`/`also_sources`（现值均为 NULL，所以直接 SET 即可；若已非 NULL 要改成追加而不是覆盖）。

| 盘点文条目 | 并入目标 | 说明 |
|---|---|---|
| `#d1` 蜜雪冰城 ×《盗墓笔记》 | id=402 | 云库 start=2026-12-14，与本地一致 |
| `#d5` 爷爷不泡茶 ×《以闪亮之名》 | id=400 | 云库 start=2026-12-04，与本地一致 |
| `#d10` 瑞幸咖啡 × 原神 | id=381 | 云库 start=2026-12-14，与本地一致 |

```sql
-- 先查现值（确认 also_urls 为 NULL）
SELECT id, title, also_urls, also_sources FROM collabs WHERE id IN (402, 400, 381);

UPDATE collabs SET also_urls = '["https://m.163.com/dy/article/LDI49KGO0519EGA0.html#d1"]', also_sources = '["餐宝典·一周茶咖·2026-12-07"]' WHERE id = 402;
UPDATE collabs SET also_urls = '["https://m.163.com/dy/article/LDI49KGO0519EGA0.html#d5"]', also_sources = '["餐宝典·一周茶咖·2026-12-07"]' WHERE id = 400;
UPDATE collabs SET also_urls = '["https://m.163.com/dy/article/LDI49KGO0519EGA0.html#d10"]', also_sources = '["餐宝典·一周茶咖·2026-12-07"]' WHERE id = 381;
```

**不要顺手改这 3 行的 fingerprint**：云库存储的指纹口径本来就不一致（id=402 的 pair 没排序、id=381 还是 `t:` 标题 fallback、id=400 是后来回填 start_date 但指纹没重算），改它可能撞上别的行的 `uq_collabs_fingerprint`。统一口径留给单独的查重清理。

### 6-2 修 id=468 的指纹与 IP 名不一致（真 bug）

`ip_name` 是 **罗渽民**（U+6E3D），但 `fingerprint` 里是 **罗滽民**（U+6EFD）——两个字不同。指纹去重对这条失效：本地采集算出 `bi:罗渽民|茶百道|2026-12`，与云库的 `bi:罗滽民|茶百道|2026-12` 不相等，以后会插出重复行。

```sql
UPDATE collabs SET fingerprint = 'bi:罗渽民|茶百道|2026-12' WHERE id = 468;
```

⚠️ 执行前先查有没有别的行已经占了这个指纹：`SELECT id, title FROM collabs WHERE fingerprint = 'bi:罗渽民|茶百道|2026-12';`——若有，先合并那两行再改。

### 6-3 7 条盘点文行都缺封面图

id 465–471 的 `image_url` 全为空。盘点文正文里没有逐条配图（整期只有 2 张通用图），所以本地采集也没给它们图。要补只能靠**按品牌+IP 去搜官方物料图**，或先留空走前端渐变降级。**别拿那 2 张通用图当封面**——同一期 7 条共用一张图比没图更糟。

### 6-4 定时任务提示词

两份 prompt 文件已同步（`cloud-automation-prompt.md` / `cloud-automation-prompt-short.md`）。从 20:11 那批写入的 `source` 命名（`餐宝典·一周茶咖·2026-12-07`）和 `url` 口径（`文章URL#d序号`）看，**云端已经按新口径跑过了**。若确认已重贴，本条可跳过；否则手动重贴。

### 6-5 做完怎么验

```sql
-- 应为 13（7 独立行 + 3 已并入 also_urls + 3 本次合并后也进 also_urls）
SELECT count(*) FROM collabs WHERE source LIKE '餐宝典·一周茶咖%' OR also_sources LIKE '%餐宝典·一周茶咖%';
-- 库迪×蓝精灵：region=cn、start_date=2026-12-07、date_source=官方物料「12月7日上线」
SELECT id, title, region, start_date, date_source, fingerprint FROM collabs WHERE id = 466;
-- 3 条合并目标应带上盘点文链接
SELECT id, title, also_urls FROM collabs WHERE id IN (402, 400, 381);
-- 指纹应与 ip_name 同字
SELECT id, ip_name, fingerprint FROM collabs WHERE id = 468;
```

刷新网页搜「蓝精灵」→ 应出现「库迪咖啡 × 蓝精灵」卡片。
