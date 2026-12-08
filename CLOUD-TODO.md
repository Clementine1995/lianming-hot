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
