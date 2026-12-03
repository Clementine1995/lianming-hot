# AGENTS.md — 联名速递（lianming-hot）项目交接手册

这是给在这个项目里工作的 AI（包括每日定时采集的 Agent、以及后续接手维护的会话）看的手册。动手前先读这份文件，再读对应代码。

## 一、这个项目是什么

一个**轻量的「品牌 × IP 联名/周边」信息采集站**。每天自动收集最新的联名信息（茶饮咖啡、游戏、动漫、潮玩卡通等年轻人喜欢的 IP），过滤掉"传闻/未定"和过期旧文，写进云数据库，通过一个静态网页展示，按 IP 类型分类 + 国内/海外分区。

**核心诉求（用户反复强调）**：
- 只要**官方已确认**的联名，假的、没定下来的不要。
- **时效性**：过期的、买不到的不要。
- **不写死 IP 名单**：新游戏、新动漫 IP 要能自动进来（事件驱动）。

**技术路线**：放弃了 AIHOT 重框架（三进程 + PostgreSQL + pg-boss + 大模型评分，装不进 WorkBuddy「发布为应用」的单端口沙箱，且用户明确不需要评分），改为轻量自建：Node 采集脚本 + WorkBuddy 云数据库 + 静态网页 + WorkBuddy 定时自动化。**0 成本，全程在 WorkBuddy 内。**

## 二、架构一览

```
每天早 8 点（定时自动化，Agent 用 WebFetch/WebSearch 抓）
        │                     或本地 `npm run collect`
        ▼
采集：SocialBeta 5 标签（品牌×IP 联名）+ 游民星空搜索（游戏联名）+ 游研社上新（IP 周边）+ 搜索兜底
        │
        ▼
过滤：只收含「×/联名/联动/携手/周边」的官方已确认 + 近 90 天时效
        │
        ▼
写库：mcp__genie-baas__workbuddy_cloudservice_db_exec_sql（INSERT ON CONFLICT(url) DO NOTHING）
        │
        ▼
展示：静态 index.html 读云数据库（WorkBuddy Cloud SDK），分类 + 时效 + 海外分区
```

## 三、目录结构

```
lianming-hot/
├── index.html             # 展示网页（静态，读云数据库渲染，已发布）
├── sources.json           # ★ 信源配置（加信源只改这里，不改代码）
├── package.json           # type: module；scripts: { collect: node src/collect.js }
├── data/lianming.json     # 本地采集输出（collect.js 每次覆盖写）
└── src/
    ├── collect.js         # ★ 采集脚本（读 sources.json，抓取+过滤+去重，写 data/lianming.json）
    ├── split.js           # ★ brand/ip_name 拆分（《》>英文>词典>动词切分），collect.js 引入
    ├── categorize.js      # 分类规则（game/anime/toy/other），只用于打标、不决定采集范围
    ├── seed.js            # 初始种子（SocialBeta 首批，历史用）
    ├── seed-gamersky.js   # 游民星空灌库脚本（历史用，含手动 overseas 修正）
    ├── backfill-category.js # 分类回填（历史用）
    ├── backfill-brand-ip.js # brand/ip_name 回填（历史用，2026-12-02 修复过早期脏数据）
    └── seed-scla-backfill.js # 新创华柯南 + 国漫联名灌库（历史用，2026-12-02）
```

## 四、云服务与数据库

- **应用**：`联名速递`，appId `wbapp_xJcfplAzA3ksc3kOcjhCiz`
- **endpoint**：`https://lianming.app.workbuddy.host`
- **publishableKey**（公开，网页 SDK 用）：`wbpk_xJcfplAzA3ksc3kOcjhCiz_skTBoN3RjKP4OxECxFEmspRn7G2wpQSF`
- **分享链接**：`https://lianming.app.workbuddy.host/?sharecode=<本地文件 .workbuddy/local-secrets.md>`
- **管理入口**：用户侧「设置—数据管理—应用」

**表 `collabs`**（公开可读，RLS 已开 SELECT 给 authenticated/anon）：

| 字段 | 类型 | 说明 |
|---|---|---|
| id | BIGINT IDENTITY PK | 自增主键 |
| title | TEXT NOT NULL | 联名标题 |
| brand | TEXT | 品牌（标题「×」左侧） |
| ip_name | TEXT | IP（标题「×」右侧） |
| product | TEXT | 产品（暂未使用） |
| url | TEXT NOT NULL UNIQUE | 原文链接，**去重键** |
| source | TEXT | 来源名（如 `SocialBeta·跨界联名` / `游民星空·联动`） |
| pub_date | DATE | 发布日期 |
| created_at | TIMESTAMPTZ DEFAULT now() | 入库时间 |
| category | TEXT | game / anime / toy / other |
| region | TEXT DEFAULT 'cn' | cn 国内 / overseas 海外 |

**写库工具**：`mcp__genie-baas__workbuddy_cloudservice_db_exec_sql`
- `mode: "read"` 查询、`mode: "write"` 写数据（DML）、`mode: "migrate"` 改表结构（DDL，绕 RLS）
- 参数：`applicationId: "wbapp_xJcfplAzA3ksc3kOcjhCiz"` + `sql`（或 `sqlBase64`，长 SQL 用 base64）

## 五、核心约定（都是踩坑踩出来的，别重蹈覆辙）

1. **不写死 IP 名单，事件驱动**。信源（SocialBeta 标签页、游民星空关键词）是按"联名事件"收录的，新 IP 自动进来。`categorize.js` 里的词典只用于给已采集内容**打分类标签**，绝不用于决定采集范围。
2. **只收官方真实**。标题须含 `×` / `联名` / `联动` / `携手` / `周边`；剔除含「传闻/网传/或将/疑似/据传/爆料」的未定内容。
3. **时效双层**：采集层 `sources.json` 的 `publishedAfterDays=90`（抓的时候就丢旧文）；展示层网页默认 30 天窗口（可切 7 天/30 天/全部）。两层口径自洽。
4. **海外分区**：`region` 字段。标题含「日本/韩国/海外/欧美/全球/外服/港澳台」等 → `overseas`，否则 `cn`。已知的海外活动（如必胜客×鸣潮是日本活动）即使标题没写地区，也要**手动标 overseas**。
5. **去重用 `ON CONFLICT (url) DO NOTHING`**，`url` 列有 UNIQUE 约束。
6. **`pub_date` 空值必须写 `NULL`，不能写空字符串**（空字符串会报 `DATABASE_22007`）。
7. **微博/公众号免费抓取全部被反爬**（m.weibo.cn 返回 432，桃子圈 403）。不要在这上面浪费时间，官方一手靠定时自动化的搜索兜底。
8. **游民星空日期**：结构是 `<li><div class="tit"><div class="t2">…`，日期要用 `$t2.closest('li').find('.time')`，不是 `.t2.next('.bot')`（`.t2` 的直接兄弟不是 `.bot`，`next` 抓不到）。
9. **`sources.json` 路径**：collect.js 里用 `new URL('../sources.json', import.meta.url)`（`../` 因为脚本在 `src/` 子目录、配置在项目根）。
10. **分类优先级**（`categorize.js`）：萌系卡通（toy）> 来源标签（游戏IP/动漫IP）> 游民星空来源默认 game（除非标题明确动漫/卡通）> 词典（game > anime）> other。
11. **brand/ip_name 拆分**（`split.js`）：从标题拆品牌和 IP 名。分隔符优先「×/x/X」，其次「携手/联动/联名」；IP 名提取优先级《》书名号 > 英文词 > 已知 IP 词典（最长匹配）> 描述动词/标点切分兜底。**只取 IP 名本身，别把描述尾巴算进去**（如"喜茶 × 智力有限设计工作室画出…"的 ip 只取"智力有限设计工作室"）。`collect.js` 与定时自动化 prompt 两处逻辑要保持一致。历史上脏数据就是"按 × 右侧整段当 IP"造成的。
12. **SocialBeta 日期可能是相对时间**（"10小时前/X分钟前/X天前/刚刚"），`collect.js` 的 `parseDate` 已支持，按抓取当天换算；解析不出的写 NULL，别写空串（见约定 6）。`parseDate` 统一返回本地 `YYYY-MM-DD`（用 `fmtLocal`，**别用 `.toISOString()`**——它转 UTC 会让日期差一天，曾踩坑）。
13. **新创华源（scla）是日漫授权富矿，要「遍历全部 IP」而非写死单个**：新创华代理 15 个 IP（名侦探柯南/EVA/初音未来/奥特曼/假面骑士/犬夜叉/哥斯拉/面包超人/超级战队等），每个 IP 的授权动态页结构一致：`listView/catid/18/ip/{ipId}/t/{1|2}/p/{page}.html`（1=国内、2=海外，每页 9 条）。标题在 `a[href*="pageView/catid/18/id/"]` 内的 `.l_hdlbz`，日期在 `.l_sjzh`（"2026年11月27日"格式）。region 由 tab 决定（1=cn、2=overseas），不靠标题猜。整频道都是授权动态，`collect.js` 过滤对它放行；含「×/联动/联名」的标题用 splitBrandIp 拆，否则是纯周边上新、ip=该频道 IP 名。新增 IP 时只需在 sources.json 的 `ips` 数组加一条 `{id, name}`。**乘号匹配用 `×|(?<![A-Za-z])[xX](?![A-Za-z])`，避免把 BOX/EXQUISITE 里的 X 当乘号。**

## 六、信源

**五路信源全景**：
1. SocialBeta 5 标签 —— 品牌×IP 联名（主力）
2. 游民星空搜索 —— 游戏联名（游戏主力）
3. 游研社「游研上新」—— IP 授权/官方周边上新（补充，低频）
4. 新创华「品牌授权」—— 日漫授权动态，**遍历 15 个 IP**（柯南/EVA/初音未来/奥特曼/假面骑士/犬夜叉/哥斯拉/面包超人/超级战队等，国内+海外消息）
5. 搜索兜底 —— **品类词扫描**（「国漫 联名」「日漫 联名」「动漫 周边 上新」等通用词 + 动态时间扫），不靠枚举 IP 名单（在定时自动化 prompt 里，见第七章）

**固定源在 sources.json，四种类型**：
- `socialbeta`：SocialBeta 标签页，**单页 20 条即全部、无分页**。5 个标签：跨界联名（最全总标签）、联名产品、IP联名、游戏IP、动漫IP。
- `gamersky`：游民星空搜索页，`urlTemplate: https://so.gamersky.com/shouyou/news?s={keyword}&p={page}`，关键词「联名/联动/周边/跨界」，分页 `&p=2,3`（每页 30 条，不足 30 条停止，maxPages=3）。
- `yystv`：游研社「游研上新」标签页 `https://www.yystv.cn/ntag/393`，**IP 授权/官方周边上新**（原神官方周边、谷子、手办、盲盒，非品牌联名）。单页无分页。标题在 `a.news-item-text`（取 text 第一行），链接 `/n/xxx` 需补全域名，日期在 `.news-item` 容器 `.news-item-latest-info`（"最新回复：YYYY-MM-DD"，取日期部分）。更新频率低（10 天～几月一次），是补充源。
- `scla`：新创华「品牌授权」列表页，`urlTemplate: https://www.scla.com.cn/Cn/Index/listView/catid/18/ip/{ip}/t/{tab}/p/{page}.html`，`ips: [{id,name}×15]`（遍历全部 IP）、`tabs: [1,2]`（1=国内、2=海外）、`maxPages: 1`（每页 9 条）。标题在 `a[href*="pageView/catid/18/id/"]` 内的 `.l_hdlbz`，日期在 `.l_sjzh`（"2026年11月27日"格式），链接补全 `https://www.scla.com.cn` 前缀。**region 由 tab 决定（1=cn、2=overseas）**；整频道放行过滤；含「×/联动/联名」用 splitBrandIp 拆，否则 ip=频道 IP 名、brand 空。

**加固定源**：在 `sources.json` 的 `sources` 数组里加一条即可，`collect.js` 不用改（除非是新类型，那需要加对应的 parse 函数）。搜索兜底词在自动化 prompt 里改，见第七章。

## 七、定时自动化

- id：`<本地文件 .workbuddy/local-secrets.md>`，名称「联名速递每日采集」
- 调度：`FREQ=DAILY;BYHOUR=8;BYMINUTE=0`（每天早 8 点）
- **重要**：自动化的 Agent **不跑 `collect.js`**，而是自己用 WebFetch 抓 SocialBeta 5 标签 + 游民星空搜索 + 游研社上新 + 新创华「品牌授权」（**遍历 15 个 IP**），再用 WebSearch 兜底，再调 `exec_sql` 写库。搜索兜底**核心是品类词扫描、不靠枚举 IP 名单**：①**动态时间扫**（治本主力，用 freshness=d1/d2 搜「联名 官宣」「国漫 联名」「日漫 联名」「动漫 周边 上新」等品类词，扫最近 1~2 天所有新联名，清单外的新 IP/品牌自动浮出）；②头部 IP/品牌必搜（兜底，防品类词漏掉的跨品类联名：宝可梦/三丽鸥/chiikawa/海绵宝宝/泡泡玛特/原神/鸣潮 + 国漫一人之下/非人哉/时光代理人/天官赐福/狐妖小红娘/魔道祖师/斩神 + 茶饮餐饮品牌星巴克/瑞幸/库迪/喜茶/奈雪/蜜雪/霸王茶姬/MANNER/肯德基/麦当劳）。**教训**：曾漏过"星巴克×宝可梦"、柯南和国漫——根因是"靠枚举 IP 名单 + 随机挑词"，所以现在改成品类词扫描为主、名单只是兜底，且新创华遍历 IP 覆盖了日漫。改采集逻辑时，**两处要同步**：`collect.js`/`sources.json`（本地脚本）和自动化的 prompt（定时任务）。

## 八、发布

- 网页改完后重新发布：`workbuddy_sites_deploy`，参数 `appId: wbapp_xJcfplAzA3ksc3kOcjhCiz`、`directory: <项目路径>`、`domainPrefix: lianming`、`language: static`。
- 数据是网页端动态读云数据库的，**改数据不用重新发布**，刷新网页即可；只有改 `index.html` 才需要重新发布。
- 项目根有 `.wbapp_xJcfplAzA3ksc3kOcjhCiz.genie` 标记文件，**不要删除**（内部应用追踪用）。

## 九、写代码约定

- ESM（`package.json` 已 `"type": "module"`），Node 22 原生 fetch + cheerio，无构建步骤。
- 简单方案优先：本项目规模小，能用 30 行 cheerio 解决的问题不要上框架/依赖。
- 改动采集、分类、时效逻辑后，**跑一次 `npm run collect` 实抓验证**，看结果是否符合预期。
- 不要提交 `.env`、密钥；publishableKey 是公开的（网页里就有），不算密钥。
