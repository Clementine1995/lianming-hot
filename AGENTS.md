# AGENTS.md — 联名速递（lianming-hot）项目交接手册

这是给在这个项目里工作的 AI（包括每日定时采集的 Agent、以及后续接手维护的会话）看的手册。动手前先读这份文件，再读对应代码。

**WorkBuddy 日采交接**　新增信源需要调整执行机私有配置时，更新 [执行机配置清单](README.md#workbuddy-执行机配置清单)。换机或上线日采前，按清单核对实际运行目录中的配置，单独报告代码同步和配置生效情况。

**Guide 2.0 入口更新**　用户首页、发现、最新、日历和详情由 `guide/index.html`、`guide/app.js`、`guide/feed.js` 和 `guide/style.css` 实现。先核对 `src/serve.js` 的开发入口与 `src/release.js` 的 `live` 映射。仓库根 `index.html` 和 `assets/app.js` 仅用于本机旧管理页。正式包只生成 `live/`，首页和 `/guide/` 共用 `static/`，不再发布 `/legacy/`。下文涉及五视图的说明均为旧版。日常发版遵循 README 的一键打包流程。

## 一、这个项目是什么

一个**轻量的「品牌 × IP 联名/周边」信息采集站**。每天自动收集最新的联名信息（茶饮咖啡、游戏、动漫、潮玩卡通等年轻人喜欢的 IP），过滤掉"传闻/未定"和过期旧文，写进云数据库，通过一个静态网页展示，按 IP 类型分类 + 国内/海外分区。

**核心诉求（用户反复强调）**：
- 只要**官方已确认**的联名，假的、没定下来的不要。
- **时效性**：过期的、买不到的不要。
- **不写死 IP 名单**：新游戏、新动漫 IP 要能自动进来（事件驱动）。

**技术路线**：放弃了 AIHOT 重框架（三进程 + PostgreSQL + pg-boss + 大模型评分，装不进 WorkBuddy「发布为应用」的单端口沙箱，且用户明确不需要评分），改为轻量自建：Node 采集脚本 + WorkBuddy 云数据库 + 静态网页 + WorkBuddy 定时自动化。**0 成本，全程在 WorkBuddy 内。**

## 二、架构一览

```
北京时间每天 21:00（WorkBuddy 调用 workbuddy-daily.cmd → pilot/daily.mjs）
        │                     或本地 `npm run collect`
        ▼
采集：SocialBeta 8 入口（总索引+7 标签）+ 游民星空搜索（all+shouyou 双频道）
      + 游研社上新 + 新创华 15 IP×国内海外×3 页 + 搜索兜底
        │
        ▼
过滤：传闻/评论噪声剔除 → 官方已确认（×/联名/联动/携手/周边）
      → 信源分级：discovery 源抓原文正文确证（确证不了进待审队列，不入库）
      → 时效（发文 90 天窗口 **或** 活动未结束/未开始）→ url 去重 → 跨源指纹合并
        │
        ▼
 enrich：split.js 拆 brand/ip → period.js 抽活动期/阶段 → categorize.js 打 10 类 IP + 品牌赛道
        │
        ▼
写库：mcp__genie-baas__workbuddy_cloudservice_db_exec_sql（INSERT ON CONFLICT(url) DO NOTHING）
      本地另写 data/lianming.json + data/coverage.json（覆盖度报告）
        │
        ▼
展示：Guide 2.0 → 发现（推荐 / 最新）、关注、上新日历、心愿单
      旧管理页 /legacy/ → 雷达 / 日历 / IP 图谱 / 采集台 / 收藏夹
```

## 三、目录结构

```
lianming-hot/
├── guide/                 # Guide 2.0 正式前端与上线手册
├── index.html             # 旧管理页（五视图容器，逻辑在 assets/app.js）
├── assets/
│   ├── app.js             # ★ 前端逻辑（全量拉取+客户端筛选/排序/搜索/收藏/日历/采集台）
│   ├── app.css            # 样式（含响应式；窄屏 toolbar 不 sticky，见约定 17）
│   └── preview-data.js    # 本地预览数据（file:// 或 ?preview=1 时用；make-preview.js 生成）
├── sources.json           # ★ 信源配置（加信源只改这里，不改代码）
├── db/migration.sql       # ★ collabs 表升级 DDL+回填（活动期/品牌赛道/指纹/渠道/完整度）
├── package.json           # type: module；scripts: { collect: node src/collect.js }
├── data/lianming.json     # 本地采集输出（collect.js 每次覆盖写）
├── data/coverage.json     # 覆盖度报告（各源 raw/kept、过滤计数、缺字段统计）
├── data/period-cache.json # 正文补抽缓存（url → 活动期/抓取日；失败不缓存、下轮重试）
├── data/review-queue.json # ★ 待审队列（discovery 源没过正文确证的条目；合并保留 45 天内的旧线索）
├── test/
│   ├── fixtures.json      # ★ 过滤规则回归测试集（正例=真联名 / 反例=噪声，带抓下来的正文摘录）
│   ├── fixtures-digest.html      # ★ 盘点文形态A fixture（12-07 期真实 .article-body，保留 <strong> 切碎结构）
│   ├── fixtures-digest-b.html    # ★ 形态B（11-30 期：序号全局连续 + 描述独立成段「事件：…」）
│   ├── fixtures-digest-c.html    # ★ 形态C（11-23 期：行业分析体，小节里混趋势/自有新品）
│   ├── fixtures-digest-index.html # ★ 账号页 window.doc_list_data fixture（期次自动发现）
│   ├── run.mjs            # npm test：标题规则 + 实体质量闸 + 正文确证 + digest 解析断言一起跑，报误杀/漏放
│   └── refresh-fixtures.mjs # 重新抓 fixtures 里的正文（规则或原文变了才需要跑）
└── src/
    ├── collect.js         # ★ 采集脚本（读 sources.json，抓取+分级确证+过滤+去重+enrich，写 data/）
    ├── verify.js          # ★ discovery 源正文确证（IP 锚点 + 商业语境 + 官方措辞 + 请愿/传闻否决）
    ├── imgcheck.js        # ★ 封面图「实测可直链」闸（无 referer 取一次：200 + image/* + 3KB~12MB）；白名单只做候选优先级
    ├── split.js           # ★ brand/ip_name 拆分（《》>英文>词典>动词切分）+ inferBrandBeforeIp + reliablePair 实体质量闸
    ├── dicts.js           # ★ 词表：IP 表 / 品牌表 / 角色不明 BOTH + 缩写别名（方向判定查表用，B1）
    ├── candidates.js      # ★ 未知 IP/品牌候选探测（npm run candidates；只出 data/candidates.* 供人工确认，不写词表）
    ├── digest.js          # ★ 盘点文解析（digest 型信源）：账号页自动发现期次 + 只取「联名」小节，纯 HTML 解析不做 enrich
    ├── recall.js          # ★ 召回率闭环（npm run recall）：盘点文清单当 ground truth 量漏采；collect.js 每轮也调它写 coverage.recall
    ├── categorize.js      # 10 类 IP 分类 + brandTrack 品牌赛道，只用于打标、不决定采集范围
    ├── period.js          # ★ 活动期抽取（start/end_date，标题明写日期 + 空格/括号/活动动词容错 + 模糊日期推断）+ inferPhase 阶段
    ├── make-preview.js    # data/lianming.json → assets/preview-data.js（collect 后跑）
    ├── seed.js            # 初始种子（SocialBeta 首批，历史用）
    ├── seed-gamersky.js   # 游民星空灌库脚本（历史用，含手动 overseas 修正）
    ├── backfill-category.js # 分类回填（历史用）
    ├── backfill-brand-ip.js # brand/ip_name 回填（历史用，2026-12-02 修复过早期脏数据）
    ├── seed-scla-backfill.js # 新创华柯南 + 国漫联名灌库（历史用，2026-12-02）
    ├── seed-v2-backfill.js  # 全量灌库 SQL 生成（历史用，2026-12-05；ON CONFLICT(url)，指纹撞索引需按清单人工核对）
    ├── seed-v3-backfill.js  # 日期字段回填 SQL 生成（历史用，2026-12-05；COALESCE 只填空，须在 v2 之后跑）
    ├── seed-image-backfill.js # 主图回填 SQL 生成（2026-12-06；按 url 批量 UPDATE image_url）
    ├── backfill-images.js     # 缺图条目补采（缺清单时自动从 data/lianming.json 挑缺图条目；候选图过 imgcheck.js 实测闸；输出目录带日期戳）
    ├── ingest-leads.js        # ★ 网页「导出回灌云端」JSON → UPDATE/DELETE/INSERT SQL 批次（2026-12-08 补上，此前导出弹窗引用的脚本并不存在）
    └── digest-jiaoyan.js      # ★ 角研社周刊盘点补漏（2026-12-06；把「人工/搜索确认的联名清单」转 INSERT SQL，补潮玩/新消费盲区）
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
| category | TEXT | 10 类：toy/anime/game/food/beauty/fashion/culture/lux/life/other |
| region | TEXT DEFAULT 'cn' | cn 国内 / overseas 海外 |
| start_date / end_date | DATE | 活动期（period.js 从标题抽，抽不到 NULL；end 空=长期） |
| date_source | TEXT | 日期出处（标题定档/标题日期区间/发文日推断/人工补全） |
| phase | TEXT | upcoming 未开售 / live 在售（标题措辞推断，只影响徽章排序） |
| brand_track | TEXT | 品牌赛道：food/toy/beauty/fashion/lux/culture/life（与 category 正交） |
| fingerprint | TEXT | 跨源去重指纹（`bis:品牌|IP排序|开始日` / 无开始日 `bi:品牌|IP排序|发文年月` / 缺品牌或IP `t:归一化标题`），部分唯一索引 |
| also_urls / also_sources | TEXT | JSON 数组字符串，跨源合并时保留的被合并条溯源 |
| region_scope / cities / channels | TEXT | 限定范围 national/city/online/overseas + 城市/渠道 JSON 数组 |
| completeness | SMALLINT DEFAULT 0 | 字段完整度 0-100，支撑待补全队列 |
| last_verified_at | TIMESTAMPTZ | 最近核验时间 |
| image_url | TEXT | 封面主图（原文正文第一张有效图；新创华从列表页 `img[src*="uploadfile"]` 取，SocialBeta/游民星空/游研社抓详情页正文图；空则前端降级生成式渐变封面） |
| collab_type | TEXT DEFAULT 'collab' | 联名类型：`collab`=品牌×IP 联名 / `licensing`=授权动态（只有 IP、无品牌方）。前端据此打「授权动态」标签并排序靠后；`normalize` 有兜底（brand 空则判 licensing）。**collect.js 2026-12-08 起在 enrich 里写这一列**（`it.brand ? 'collab' : 'licensing'`）——此前一直留 NULL、自动化 prompt 也没写，导致前端标签全丢；写库/灌库脚本的 INSERT 列清单要带上它 |

**封面图抓取踩坑（2026-12-06 修，详见 `backfill-images.js` / `collect.js` 的 `IMG_SEL`）**：
- 游民星空正文图要**限定在 `.Mid2L_con` 容器内**取，裸选择器会先命中频道默认 banner（shouyou 页所有文章都是同一张 `origin_202511251946547188.png`，它其实是「逆战：未来」游戏图标，不是正文图）。
- 游民星空正文图有**三条 CDN**：旧 `img1…/upimg/pic/…`、新 `img1b…/new/content/…`、图文 `img1…/imageYYYY/…`。选择器直接按 `.Mid2L_con img[src*="gamersky.com"]` 匹配最稳（容器内全是正文图）。
- 游民星空正文图是 `small_` 懒加载缩略图，入库前把 `small_` → `origin_` 换更高清原图（`/(\/|_)(small)_(\d+)/` → `$1origin_$3`）。
- 部分 shouyou 文首图是游戏 `icon.jpg`（2023 年旧图标），要跳过取下一张正文图（`/\/icon\.(jpg|png)$/` 过滤）。
- 新创华详情页补图用 `.l_bianjqbox img[src*="ueditor/upload/image"]`（正文容器内第一张），裸 `img[src*="uploadfile/images"]` 会先命中站点 banner。
- 部分游民星空旧文是重定向页（`data-link="…club.gamersky.com/activity/…"`，正文无图）——**2026-12-08 起会跟进 data-link 到活动页取图**（见下方「缺图根因与修复」第 3 条），活动页也取不到才留空走渐变降级。
- 杂源（360/微博/微信/QQ/头条/新浪/donews）结构各异：360 缩略图只有 123×82 太糊、微博图 `wx*.sinaimg.cn` 无 referer 返 403、微信/QQ/头条是 JS 渲染或反爬、donews 正文 JS 渲染。这些条目补图靠 `backfill-images.js` 的通用启发式（og:image 非 logo + 内容 CDN 优先 + data-src 懒加载 + zol `t_s` 尺寸升级），能中一部分、中不了走渐变降级。

**封面图：实测可直链才入库，不靠白名单（2026-12-08 根治）**：`src/imgcheck.js` 是唯一的闸——候选图用**无 Referer**（等价于前端 `<img referrerpolicy="no-referrer">`）+ 浏览器图片 Accept 真取一次，**200 + `content-type: image/(jpeg|png|webp|gif|avif)` + 体积 3KB~12MB** 才写 `image_url`，否则写 NULL 走前端渐变降级。`collect.js`（`pickImage` / `portalCandidates`）与 `backfill-images.js` 共用这一套。**旧的白名单降级为「候选优先级」**（`PREFER_IMG_RE`：已知媒体 CDN 排在其它图前面，命中与否都能用），`SKIP_IMG_RE` 是已知取不到的（微博 `wx*.sinaimg.cn`、微信 `mmbiz.qpic.cn`、`pics*.baidu.com`、统计代码），连请求都不发；文件名含 logo/icon/avatar/qrcode/sprite/loading/default/blank/spacer/placeholder/watermark/share 的按占位图直接丢。门户候选顺序：**og:image → 已知媒体 CDN → 文档顺序**，单条最多实测 6 张（`pickImage` 的 `max`）。**新门户/新图床从此不用再人工补名单**——这正是白名单时代的病根（新京报 `media.bjnews.com.cn` 就是漏在名单外）。实测校验过的存量：226 张现有封面全部通过，切换零掉图；固定信源抽样 9/9 与旧结果一致。

**缺图根因与修复（2026-12-08，用户反馈「很多卡片没背景图」）**：本地 244 条缺 40 条，逐条抓原文实测 **37 条原文有图、3 条是游民星空重定向页（跟进 `data-link` 到 club 活动页也有图）**，也就是几乎全能从来源补回来——缺图是采集侧的毛病，不是原文没图：
1. `IMG_MAX` 原来只有 80 且 `break`，一轮只抓 80 条、剩下的永远轮不到（SocialBeta 那 15 条全栽在这）→ 提到 **300**；**2026-12-08 再提到 400**，因为新创华那 132 条以前在列表页就有图、直接 `continue` 不占额度，现在也要过实测（见下方「封面图：实测可直链才入库」）；
2. 抓失败/无图也写进 `data/image-cache.json` 永久缓存（已有 6 条死缓存），一次限流就永久缺图 → 现在**只缓存成功的图**，失败记 `{ fail: 'YYYY-MM-DD' }`、**7 天后重试**（`IMG_RETRY_DAYS`）；
3. 游民星空「重定向页」正文只有 1.5KB 空壳，图在 `data-link`（`club.gamersky.com/activity/…`）指向的活动页里 → 新增 `fetchGamerskyClubImage()` 跟进，取 `img1b.gamersky.com/users/clubcontent/…`（`small_`→`origin_`，实测无 referer 200）。**两个坑**：活动页图片是 `src="blank.png"` + 真图在 `data-src`，只读 `src` 会全漏；**只认 `users/clubcontent`**，放宽到 `upimg` 会抓到站点通用的旧图（`upimg/new_preview/2022/…`，实测踩过）；
4. 门户白名单太窄 → 当时补了 `img*.iqilu.com`、`img*.pconline.com.cn`；**门户正文图要 `data-src` 优先**（pconline 用 `src="blank.gif"` 占位、真图在 `data-src`，只读 `src` 会全漏）；占位图 `blank.*`/专题页 `blank.png`/logo 一律排掉。**但补名单是治标**——2026-12-08 已改成实测闸（见上方「封面图：实测可直链才入库」），名单只做优先级；
5. **云端定时任务的 prompt 原来完全没有 image_url 规则**（两份 prompt 文件 0 处提及，AGENTS 却写着「已同步」）→ 已在两个 prompt 文件补上完整规则与 INSERT 列，**云端任务要手动重贴才生效**。
补图脚本 `src/backfill-images.js` 已同步 1~4，并改成**没有 `data/missing-image-urls.json` 时自动从 `data/lianming.json` 挑缺图条目**；实测 39/40 抓到且全部通过「无 referer 直链 + content-type 是 image + 体积 >3KB」校验，产出 `data/image-batches-2/ib2-01.sql`（UPDATE ... FROM VALUES，按 url 匹配）。**云库写不了时只能生成 SQL 交到 WorkBuddy 会话执行**（Qoder 侧没有 genie-baas 工具）。当时唯一补不到的是经济参考报那条（记为图床 `*.xhcloud.news.cn` 取不到）——**2026-12-08 已解决**：它的正文图实际在 `cbres.jjckb.cn`，实测无 referer 直链 200 image/png 1.39MB。

**这次漏图的经过（2026-12-08，用户反馈「原文明明有图、卡片却是渐变」）**：新京报那条 SHAKE SHACK×泡泡玛特 的原文 `https://www.bjnews.com.cn/detail/1796385872129289.html` **没有 `og:image` meta**，正文两张真图在 `media.bjnews.com.cn`——不在当时的静态白名单里，`fetchPortalImage()` 直接判无图。当天先补了三个域名（`media.bjnews.com.cn` 200 image/jpeg 78KB、`img.jiemian.com` 200 image/jpeg 225KB、`cbres.jjckb.cn` 200 image/png 1.39MB，顺带补上了此前记为「经济参考报图床取不到」的那条），**但用户要的是根治**，于是把判定从「名单」改成「实测」（见上方「封面图：实测可直链才入库」）。补图产出 `data/image-batches-2/ib2-02.sql`（3 条 UPDATE；本地 230 条里只剩 `www.sznews.com` 那条确实无正文图、留空走渐变）。**注意 `backfill-images.js` 现在的输出目录带日期戳**（`data/image-batches-YYYYMMDD/`），重跑不会像以前那样 `rmSync` 掉上一批还没执行的 SQL。

**管理员手动补封面图（2026-12-08 加）**：「补全 / 编辑」表单新增「封面图链接」字段（带实时预览、校验必须 http(s)、留空即回退渐变），存进本地覆盖层 `overrides`（localStorage `lianming.radar.v1`）。**回灌链路原来是断的**——导出弹窗让人跑 `node src/ingest-leads.js`，但这个文件并不存在，站长补全/删除只存在浏览器里；现已补上 `src/ingest-leads.js`：`node src/ingest-leads.js <导出的json>` → `data/ingest-batches/{update,delete,insert}-NN.sql`（一个文件一条语句，exec_sql 不保证能跑多语句）。补全只写导出里出现的字段（前端 item 字段→列名映射在脚本顶部 `COL`），新增走 `extra`（去掉 `_local` 与合成 id，补 `collab_type`、fingerprint 留空避免撞唯一索引）。**已知局限**：补全改了 brand/ip_name/title 时云库 fingerprint 不会重算，需另跑查重清理。
**顺带修掉一个老 bug**：`saveEdit()` 读 `f.scope.value`，而表单里那个下拉叫 `name="regionScope"` → 点「保存补全」直接抛 `Cannot read properties of undefined (reading 'value')`，**补全功能一直整体失效**（不是这轮改坏的）。已改成 `f.regionScope.value`。教训：改表单时 `name` 与 `saveEdit` 读取的字段名必须对上，这类错只在真点一遍保存时才暴露。

**表升级状态（2026-12-03）**：`db/migration.sql` 已写好（全部 `IF NOT EXISTS`、可分次执行、含 pub_date→start_date 与 fingerprint 回填）。**是否已在云库执行未确认**——Qoder 侧会话没有 genie-baas 工具，执行/核验要在 WorkBuddy 会话里做：`mode:"migrate"` 跑 migration.sql，再跑文件末尾的校验 SELECT。前端已兼容旧表（读不到新列自动退回 pub_date 逻辑），所以迁移没跑也不会白屏。

**写库工具**：`mcp__genie-baas__workbuddy_cloudservice_db_exec_sql`
- `mode: "read"` 查询、`mode: "write"` 写数据（DML）、`mode: "migrate"` 改表结构（DDL，绕 RLS）
- 参数：`applicationId: "wbapp_xJcfplAzA3ksc3kOcjhCiz"` + `sql`（或 `sqlBase64`，长 SQL 用 base64）

## 五、核心约定（都是踩坑踩出来的，别重蹈覆辙）

1. **不写死 IP 名单，事件驱动**。信源（SocialBeta 标签页、游民星空关键词）是按"联名事件"收录的，新 IP 自动进来。`categorize.js` 里的词典只用于给已采集内容**打分类标签**，绝不用于决定采集范围。
2. **只收官方真实**。标题须含 `×` / `联名` / `联动` / `携手` / `周边`；剔除含「传闻/网传/或将/疑似/据传/爆料」的未定内容。**collect.js 已实现两层**：`isRumor`（传闻词，注意 `未定(?!事件簿)` 别误杀《未定事件簿》）+ `isNoise`（评论/盘点/八卦/闭店新闻/人事调动/SEO 垃圾/活动回顾公关稿，游民星空 all 频道与 360 资讯这类噪声明显多；注意「周边」会误命中邻周商户，如"广场闭店 周边商户搬走"）。自动化 prompt 也要同口径。
   **2026-12-08 收紧（起因：跑马灯出现「前总监:博塔弗戈员工曾被强迫签支持…的联名信」）**：①`FAKE_COLLAB_RE`——「联名信/联名协议/联名合同/联名声明/联名公告/联名函/联名书/联名请愿/联名上书/联名举报/联名投诉/联名诉讼/联名维权/联名倡议/联名签名」里的「联名」是**文件文书**不是品牌合作，`isCollab` 判信号前先把这些词从标题里抹掉（抹完没有别的联名信号就丢）；②`isNewsStory`——引语式新闻标题（含「：」+ 被/曾/表示/称/回应/透露/纠纷/员工/总监/教练/球员 等叙述词）且没有「实体×实体」形态（`[^\s：:，。！？、]{1,14}\s*×\s*[^\s：:，。！？、]{1,14}`）→ 判噪声；③`NOISE_RE` 追加新闻叙事与体育叙事词（欠薪/罢训/起诉/被判/涉嫌/调查/转会/球迷/裁判/绝杀/降级…），`RUMOR_RE` 追加「正谈/洽谈中/有意联动/有意合作」（标题自述还在谈 = 未官宣）。**⚠️ 别把「曝光」加进 NOISE_RE**——「联名套曝光」「悬念图曝光」是真联名，实测会误杀 3 条。④`collect.js` 末尾改成 `export { isCollab, isRumor, isNoise, isNewsStory }` + `fileURLToPath(import.meta.url) === process.argv[1]` 守卫（为了能 import 做干跑校验；Windows 下已验证守卫成立）。三处过滤（rumor/noise/news）在主循环与正文补抽 pending 两处都要调，`counts.news` 记进 coverage.json 与日志。两份自动化 prompt 已同步这套口径（云端定时任务要手动重贴）。本轮干跑本地 244 条只拦下 2 条且都是真噪声，云库清理 SQL 在 `data/noise-cleanup/`（先 nc-01-check 查有没有，再 nc-02-delete）。
3. **时效看活动期，不只看发文日**：采集层 `publishedAfterDays=90` 是发文窗口，但 `isFresh` 放行「活动未结束（end_date≥今天）或尚未开始（start_date≥今天）」的条目——治「早官宣晚开售」漏报。展示层默认「活动期相交」窗口（可切近 7/30/90 天官宣/全部）。**start/end_date 抽自标题（含格式容错），抽不到留 NULL**；唯一例外是标题明说「现已发售」时用发文日做下界并在 date_source 标「发文日推断」。**纯预告（upcoming 且无活动期）的条目发文窗口收紧到 30 天**（`UPCOMING_NO_DATE_DAYS`），避免陈年「即将上线」堆积。日期抽取的容错/推断（2026-12-05 加，见 period.js）：①空格容错「2026 年1月23日」；②括号容错「1月23日（周五）」；③日期后跟活动动词也算开始日「11月16日邀请玩家到店」；④模糊日期推断「X月底→月末/X月初→1日/X月中旬→15日/X月下旬→20日」，date_source 标「标题模糊日期推断」；**只认「中旬」，不认裸「中」**（2026-12-08 修：「12月中国首店」「9月中秋」「3月中央大街」里的「中」是词的一部分，推断出 15 日等于凭空造日期，且伪造的未来日期会让条目永久通过 isFresh）；⑤模糊日期后跟闭店动词（闭店/结业/撤店/关闭/停业/关停）不推断开始日，「初」排除初音未来。

   **抽不到结束日 ≠ 长期有效（2026-12-08 加，起因：用户问「海绵宝宝跟瑞幸联动什么时候结束、怎么判断下架了」——原文没写结束日时旧文案写「长期 · 无结束日」，用户看到会以为还在卖）**。实测本地 230 条里只有 2 条抽到了 `end_date`，101 条有开始日无结束日、127 条完全没有活动期。**用户定的口径是「不推定结束日、只改文案 + 保留并打标签」**，所以：
   - **不写库**：`end_date` 仍然抽不到就留 NULL，**绝不编造结束日**；判定只发生在展示层 `assets/app.js`。
   - 新状态 `gone` = 「已结束（推定）」：`computeStatus` 里**没有结束日**且距开始日（没开始日就用官宣日）超过 `ASSUME_ENDED_DAYS = 45` 天 → `gone`。有 `end_date` 的照旧按 `end < today` 判 `ended`。改天数只改这一个常量。
   - 文案：卡片状态条打「已结束（推定）」、活动期行写「结束日未官宣」（**不再写「长期 · 无结束日」**）、进度条 100% 并置灰（`.period[data-ended="1"]`）；票券堆写「未官宣 / 结束日」；详情抽屉时间线「结束 未官宣」+ 一行说明「原文没写结束日，距开始已 N 天，按已结束处理（超过 45 天）」。状态筛选下拉多了 `gone` 选项。
   - **推定已结束的条目不隐藏**：`inWindow` 的 `active` 窗口对 `gone` 直接 `return true`（只挡确认 `ended`），但 `filtered()` 把 `ended`/`gone` 作为**第一排序键沉底**——实测 230 条里 151 条未结束在前、79 条推定已结束全部排在后面。**别改成默认隐藏**，用户明确要求「看得到记录」。
   - 顺带修掉一个老 bug：确认已结束（`ended`）的卡片初始渲染写的是 `剩 -N 天`（要等 30 秒的 `cdTimer` 才纠正成「已结束」），现在渲染时就直接给「已结束」。
4. **海外分区**：`region` 字段。标题含「日本/韩国/海外/欧美/全球/外服/港澳台」等 → `overseas`，否则 `cn`。已知的海外活动（如必胜客×鸣潮是日本活动）即使标题没写地区，也要**手动标 overseas**。
5. **去重用 `ON CONFLICT (url) DO NOTHING`**，`url` 列有 UNIQUE 约束。
6. **`pub_date` 空值必须写 `NULL`，不能写空字符串**（空字符串会报 `DATABASE_22007`）。
7. **微博/公众号免费抓取全部被反爬**（m.weibo.cn 返回 432，桃子圈 403）。不要在这上面浪费时间，官方一手靠定时自动化的搜索兜底。**百度新闻搜索几次请求后触发安全验证、Google News RSS 本机网络不通、摩点搜索是纯 SPA 壳**（2026-12-06 实测），都别做固定源；本地搜索型信源用 360 资讯（见第六章 search 类型）。
8. **游民星空日期**：结构是 `<li><div class="tit"><div class="t2">…`，日期要用 `$t2.closest('li').find('.time')`，不是 `.t2.next('.bot')`（`.t2` 的直接兄弟不是 `.bot`，`next` 抓不到）。
9. **`sources.json` 路径**：collect.js 里用 `new URL('../sources.json', import.meta.url)`（`../` 因为脚本在 `src/` 子目录、配置在项目根）。
10. **分类优先级**（`categorize.js`）：萌系卡通（toy）> 来源标签（游戏IP/动漫IP）> 游民星空来源默认 game（除非标题明确动漫/卡通）> 词典（game > anime）> other。
11. **brand/ip_name 拆分**（`split.js`）：从标题拆品牌和 IP 名。分隔符优先「×/x/X」，其次「携手/联动/联名」；**动词分隔符左侧若含「与/和」再切一次双方**（"鹰角网络与ATK联名…"→鹰角网络/ATK；词典跨度内的与/和不切，防误伤"光与夜之恋"）。IP 名提取优先级《》书名号 > 英文词 > 已知 IP 词典（最长匹配）> 描述动词/标点切分兜底。**只取 IP 名本身，别把描述尾巴算进去**（如"喜茶 × 智力有限设计工作室画出…"的 ip 只取"智力有限设计工作室"）。brand 清洗去宣传前缀/口号空格前缀/周年年份系列尾巴/末尾官宣动词（"小米官宣"→小米）。**2026-12-06 追加**：①结尾省略号先剥掉（`…联名...` 否则 ip 拆成 "..."）；②「联名款/联名机/联名礼盒/联名周边」这类右侧只是产品后缀不是 IP → 清空后回退左侧词典扫一遍（"致态影之刃零联名礼盒"→ip 影之刃零）；③brand 后接发布/官宣/推出等动词时取动词前（"CHERRY发布PIXIU80…"→CHERRY）。**2026-12-08 追加**：④回退在左侧命中 IP 时，若 brand 尾部残留同一个 IP，必须把 IP（连同紧邻的《》）从 brand 里剥掉——否则 pair 退化成「IP|IP」：既与其它源写法对不上（库里「致态×影之刃零 3 条」重复的根因），又会让不同品牌的同 IP 联名撞同一指纹。期望：`致态影之刃零联名礼盒1179元起:内含专属定制物`→brand 致态 / ip 影之刃零；`拯救者《影之刃零》联名机开售`→brand 拯救者 / ip 影之刃零。**只剥「brand 以该 IP 结尾」的情况**，brand 不以 IP 结尾的不动（`CHERRY XTRFY PIXIU80键盘亮相,《少女前线2:追放》莉丝贝特联名...` 仍 brand=少女前线2:追放）。真有 × 的标题不受影响（`益世界《这城有良田》×《太平年》` 仍 brand=这城有良田）。**2026-12-08 再追加**：⑤拆出来的 IP 名在标题里**紧贴**书名号时（`必胜客联动国产二游大作《鸣潮》`），认定它只是泛指修饰语、改取书名号里的名字（→ip 鸣潮）——判据就是 `title.includes(ip + '《')`，很窄、不会误伤；⑥`PRODUCT_SUFFIX_RE` 补「新款」（`五粮液·一见倾心联名新款上线` 的 ip 原本拆成「新款」）；⑦`isEntityLike` 判「含空书名号《》」为非实体（`《影之刃零》又有联名！…` 的 brand 会被 cleanBrand 清成「《》又有」残渣）→ 回退用《》名当 IP、brand 留空。这三条都是实跑 231 条里逐条看脏 IP 名发现的，改完 `npm test` 46/46 仍通过。前端 `validIp()` 同口径：单字/后缀词/省略号都判无效，不展示、不高亮、排序往后放。`collect.js` 与定时自动化 prompt 两处逻辑要保持一致。历史上脏数据就是"按 × 右侧整段当 IP"造成的。

    **2026-12-09 词典拆角色 + 方向查表（B1）**：原先只有一张 `IP_DICT`（734 条里混着 ~49 个品牌名），而规则是「左品牌/右 IP」+ 右侧用这张混表最长匹配 → 方向靠猜，IP 写在左边就拆反（`《原神》联动小米`→brand 原神 / ip 小米；`piapro characters×广博`→brand piapro / ip 广博）。现在词表独立到 **`src/dicts.js`**：`IP_NAMES`（570）/ `BRAND_NAMES`（195）/ `BOTH`（角色不明：工作室、版权方、产品线如 圆谷/EXQUISITE/积木人/智力有限设计工作室，两张表都收，**不作为方向证据**）+ `IP_ALIASES`/`BRAND_ALIASES`（柯南→名侦探柯南、EVA→新世纪福音战士、JOJO→JOJO的奇妙冒险、POP MART→泡泡玛特…）。`split.js` 的 `resolveDirection()` **只在「左侧命中 IP 表 且 右侧命中品牌表」这种角色冲突时才调换方向**；只有一侧在表里、两侧都是 IP（IP×IP）、两侧都是品牌（品牌×品牌）、任一侧角色不明 → 一律保持旧约定不换（避免把没收录的 IP 换错）。`splitBrandIp/reliablePair/inferBrandBeforeIp` 出口统一做别名归一（`canonicalIp`/`canonicalBrand`），所以指纹、IP 图谱、品牌榜看到的是同一个写法。`BRAND_HINTS`（58 条小表）已删除，无分隔符标题的「开头是品牌」判断与回退扫描的「跳过品牌」都改查品牌表（`isBrandName`，纯品牌；both 仍允许当 IP）。实测 257 条真实标题：28 条方向修正、15 条别名归一、**0 条入库闸翻转**，fixtures 52/52 通过（20 条带 brand/ip 断言）。**已知边界**：只有一侧在表里时不换（`异环×炫迈`、`索尼×孤独摇滚` 仍左品牌/右 IP），要靠补词表解决；`roleOf` 的宽松子串匹配（`瑞幸咖啡`→瑞幸）要求名字长度 ≤ 词条+6，名字里恰好含某品牌词的未收录 IP 可能被误判。定时自动化 prompt 仍是旧口径，**要同步贴**。

    **2026-12-09 补词表的抓手：`npm run candidates`（`src/candidates.js`）**。B1 的已知边界（只有一侧在表里就不换方向）只能靠补词表解决，这个脚本就是「该补哪些词」的探测器：扫 `data/lianming.json` + `data/review-queue.json`，把**没命中词表**的实体名按频次排出来，写 `data/candidates.json` + `data/candidates.md`（含示例标题/来源、建议归类 ip/brand/unknown、以及「brand 空但标题有分隔符」的疑似漏拆清单）。**只提示、绝不自动写 `dicts.js`**（自动写会把噪声词洗成已知实体）。三层来源按可信度：字段 brand/ip_name（level 3）> 标题《》名（2）> 分隔符两侧开头片段（1）；同一条标题里互相包含的候选只留 level 高的（`Miu Miu` vs `Miu`、`五粮液` vs `五粮液·一见倾心`）。词级闸宁可少而准：活动/传闻/描述词、品类通用词、产品尾巴（`PS5手柄`/`cubyfun口袋琴`）、量词开头（`款可孚`）、月份、内部还带引号括号一律丢。**名字里含已知实体（或其中文前 3 字）的候选默认不丢，只打 `confidence: low` + `flags: ['contains-known-entity']` 并在 md 里单列一张表**——这个补丁的目的就是捞漏识别的新 IP，把「含已知词的新 IP」直接丢掉方向反了（2026-12-09 用户要求）；旧严格口径用 `--strict` 切回。置信度：字段里出现过 = high、只在书名号/分隔符片段 = mid、含已知实体 = low。**建议归类只是提示**：`unknown` = 只在标题片段出现过、或两边都是未收录实体（IP×IP / 品牌×品牌，方向无从判断）；「在品牌位但对面是已知品牌」会提示疑似拆反（`异环×炫迈`），但**品牌方本身当 IP 授权方时这条会误报**（`SHAKE SHACK × 泡泡玛特`），要人工看示例标题。实测本地 258 条：候选 68 个（正常 66 = high 63 + mid 3，低置信 2），频次 ≥2 的 9 个（GTA6 8、光之守护 5、鹰角网络 3、致态 3、PS5 3…）。参数：`--min=2`（只看高频）、`--top=20`、`--strict`、`--json=`/`--md=` 换输出路径。
12. **SocialBeta 日期可能是相对时间**（"10小时前/X分钟前/X天前/刚刚"），`collect.js` 的 `parseDate` 已支持，按抓取当天换算；解析不出的写 NULL，别写空串（见约定 6）。`parseDate` 统一返回本地 `YYYY-MM-DD`（用 `fmtLocal`，**别用 `.toISOString()`**——它转 UTC 会让日期差一天，曾踩坑）。
13. **新创华源（scla）是日漫授权富矿，要「遍历全部 IP」而非写死单个**：新创华代理 15 个 IP（名侦探柯南/EVA/初音未来/奥特曼/假面骑士/犬夜叉/哥斯拉/面包超人/超级战队等），每个 IP 的授权动态页结构一致：`listView/catid/18/ip/{ipId}/t/{1|2}/p/{page}.html`（1=国内、2=海外，每页 9 条）。标题在 `a[href*="pageView/catid/18/id/"]` 内的 `.l_hdlbz`，日期在 `.l_sjzh`（"2026年11月27日"格式）。region 由 tab 决定（1=cn、2=overseas），不靠标题猜。整频道都是授权动态，`collect.js` 过滤对它放行；含「×/联动/联名」的标题用 splitBrandIp 拆，否则是纯周边上新、ip=该频道 IP 名、brand 用 `inferBrandBeforeIp` 从 IP 名前切厂牌（"怡芽面包超人营养杯面"→怡芽）。新增 IP 时只需在 sources.json 的 `ips` 数组加一条 `{id, name}`。**乘号匹配用 `×|(?<![A-Za-z])[xX](?![A-Za-z])`，避免把 BOX/EXQUISITE 里的 X 当乘号。** **方向以频道 IP 为准（2026-12-08 修）**：新创华标题常把 IP 写在「×」左边（"假面骑士×布鲁可"），`splitBrandIp` 只认左右、直接用会得到 brand=假面骑士 / ip=布鲁可（反了）。parseScla 里补一步：标题里出现频道 IP 名、且 brand 含它而 ip_name 不含时，ip_name 改成频道 IP、另一侧当 brand；另一侧只是 `PRODUCT_SUFFIX_RE`（款/机/礼盒/周边…，从 split.js 导出）这类产品后缀则视为没有品牌方（brand 留空 → collab_type=licensing）。 **2026-12-09**：这段逻辑抽成纯函数 `resolveSclaPair(title, ipName)`（`parseScla` 与 `test/run.mjs` 共用），且频道 IP 匹配改成 `mentionsIp()`——**认缩写别名**（频道名「名侦探柯南」而标题写「柯南」也能校正），旧写法只认全名所以漏掉了 `柯南×YOUCARD`。拆完统一过 `canonicalIp/canonicalBrand`。
14. **跨源去重两层**：url 去重之外，collect.js 按 `fingerprint()` 二次合并，保留字段更全的一条，被合并条的 url/source 挂到 `also_urls/also_sources` 不丢溯源。指纹口径（2026-12-06 打磨）：有品牌+IP 时**双方归一化后排序拼接**（媒体常写反，"原神联动小米" vs "小米×原神"），有开始日 `bis:pair|start_date`，**无开始日退 `bi:pair|发文年月`**（同月官宣的同一事件跨源合并，不同月波次不混）；缺品牌或 IP、**或纯周边上新（标题无 ×/携手/联动/联名 分隔符，每条是独立商品）** 才退 `t:归一化标题`。**2026-12-08 两处修正**：①**发文日也缺失时退 `t:归一化标题`**，不能退 `bi:pair|`——`isFresh` 对无 date 的条目无条件放行，而 `bi:pair|` 会把同品牌×同 IP 的所有无日期事件（不同波次/不同商品）并成一条，写库时两条不同 url 撞同一 `uq_collabs_fingerprint`、`ON CONFLICT(url)` 挡不住，整批 INSERT 会失败；②**「是否联名标题」保护门补上 `[&＆](?![A-Za-z])`**——split.js 的分隔符正则认 `&`/`＆`（"哥斯拉&海雅玩具"→brand 哥斯拉 / ip 海雅玩具），指纹保护门原先不含 `&` 导致这类条目有 brand+ip 却走 `t:`、跨源合并不生效。云库侧对应 `uq_collabs_fingerprint` 部分唯一索引；migration.sql 的旧行回填仍是保守 t: 口径。 **2026-12-09**：`fingerprint()` 的 pair 先过 `canonicalBrand/canonicalIp` 再归一化拼接——否则「EVA×麦当劳」和「新世纪福音战士×麦当劳」指纹不同、跨源合并不了（**副作用**：库里已有的同事件不同写法行会开始撞 `uq_collabs_fingerprint`，写库前先按 `data/` 里的清单核对，必要时先合并旧行）。**seed-v2/v3 里有 fingerprint 副本，改口径必须三处同步**。

   **⚠️ 已知局限（2026-12-06 踩坑）**：指纹含「时间维度」（start_date / 发文年月），导致「同一场联名活动被不同媒体、在不同时间点报道」时指纹各不相同 → `uq_collabs_fingerprint` 挡不住，库里会累积「海底捞×影之刃零 5 条」「致态×影之刃零 3 条」「鹰角×ATK 3 条」这类跨源跨月重复。本次已手工清理 12 组（合并删 17 条，保留信息最全一条、被删条 url 挂 `also_urls`；「哥斯拉×怪兽学」「假面骑士×Artverse/布鲁可」3 组是不同商品/波次，**保留不并**）。**查重正确姿势**：用 `LEAST(brand,ip_name)`+`GREATEST(brand,ip_name)` 排序拼对再 `count>1`，比 `GROUP BY brand,ip_name` 更全（能揪出 brand/IP 写反的重复，如「沪上阿姨×初音未来」vs「初音未来×沪上阿姨」）。彻底根治要指纹去掉时间维度，但会误合并「同品牌×同 IP 的不同波次」（如哥斯拉×怪兽学的 3 个手办），权衡后**未改**，采用「定期查重清理」而非改指纹。
15. **前端开关状态属性叫 `data-on`，按钮的详情 id 叫 `data-open`，两者绝不能混**：drawer/scrim/modal/viewPop 的显隐用 `data-on="1"`（CSS 选择器同），全局 click 委托用 `closest('[data-open]')` 取详情 id。2026-12-03 曾把开关也写成 data-open，导致抽屉/弹窗内任何点击（收藏/提醒/补全/输入框）都被委托截胡去重开抽屉，交互全废。改这两个属性时全局搜 `data-open` 核对。**移动端关抽屉（2026-12-08 加）**：打开抽屉时 `history.pushState({ lmDrawer: 1 })`，系统返回手势（iOS 左缘右滑 / Android 侧滑返回）经 `popstate` 变成「关抽屉」而不是直接退出网页；抽屉内右滑跟手关闭（只有横向占优才接管、编辑态不拦截，`.drawer` 上 `touch-action: pan-y`）。用户反馈「右滑想关详情却直接退出网页」，改抽屉交互时这两条别删。
16. **预览数据再生成**：`npm run collect && node src/make-preview.js`。preview-data.js 只在 `file://` 或 `?preview=1` 或 SDK 缺失时用；线上读云库。改采集字段后记得重生成，否则本地预览与线上口径不一致。
17. **窄屏（≤720px）toolbar 不 sticky**：筛选区换行后约 280px 高，sticky 会盖住半屏并挡住卡片点击（实测踩坑）。改响应式时别把 sticky 加回去。
18. **覆盖度是可观测指标**：collect.js 每轮写 `data/coverage.json`（各源 raw/kept/失败原因、过滤各环节计数、缺字段数、分类/赛道/地区/阶段分布；2026-12-08 起加了 `image: { tried, verified, missing }`——封面图实测了几条、几条可直链、还缺几条）。判断「漏没漏」看它和网页采集台/IP 图谱，别靠感觉。已知缺口示例：2026-12-03 轮瑞幸/chiikawa/原神 0 条——固定源抓不到，靠自动化搜索兜底补。
19. **正文补抽活动期**（2026-12-03 加）：标题抽不到开售日的条目再抓一次原文，`extractPeriodFromBody` 只认「活动期上下文词（预订时间/活动时间/发售时间…）+ 紧邻日期」，**调用方必须传正文容器内文本**：socialbeta `.content`、gamersky `.Mid2L_con`、scla `.l_bianjqbox`、yystv `.news-wrapper`（侧栏/推荐位全是噪声日期，gamersky 侧栏还有游戏上市日，全文扫描必抽错）。正文明说「同步上线/全国上新/现已发售」但没日期 → 官宣日作开始日下界，date_source 标「正文在售措辞」。url 级缓存 `data/period-cache.json` + 每轮新抓上限 `BODY_MAX`（2026-12-08 从 60 提到 200，治「end_date 长期只有 1 条」的补抽覆盖不足），抓取失败不缓存下轮重试。只填空缺、不覆盖标题已抽到的事实。卡片上仍无日期的显示「日期见原文」（不再叫"活动期待补"），真长期联名显示「长期 · 无结束日」。

    **2026-12-09 修两个根因（起因：LLM 抽取评测暴露现有规则在 30 条人工标注上 start 只命中 8/21、end 0/3）**：
    - **根因一·顺序**：`collect.js` 里「标题称已在售 → 用发文日」这条推断跑在正文补抽**之前**，而补抽队列按 `!it.start_date` 过滤 → 标题带「上线/开售」的条目**永远进不了正文补抽**。现在推断值打 `startInferred` 标记，补抽队列收 `(!start_date || startInferred)`，且 `applyBody` 允许**正文里明写的日期覆盖推断值**（正文自己的「在售措辞兜底」不覆盖——那和推断同值）。补抽队列排序改成「完全没有开始日的排前面，其次只有推断值的」。`startInferred` 只是内部标记，写 `data/` 与云库前会 `delete`。
    - **根因二·覆盖**：`extractPeriodFromBody` 新增**分句扫描**（A 层上下文词规则仍优先，只填空缺）。它不是全文扫日期，是一道闸：①文档级否决——原文自己说「尚未公布/尚未揭晓/有待后续公布/正与潜在合作方」→ 不抽；②分句级否决——公测/赛事/锦标赛/亚运会/总决赛/兑换码有效期/发货/宣传片/出货量/节目… 这些日期属于别的东西，整句不算；③日期必须紧邻「起 / 开售动词 / 区间连接符 / 结束动词」（中间允许 ≤14 字不含数字标点的修饰语，如「11月9日在伦敦牛津街旗舰店推出」），本句没有动词时借用后 1~2 个分句的动词，但要求**动词出现在后句自己的日期之前**（否则动词属于别的日期——门户侧栏「…在12月3日完成全服更新维护，…魔域12月18日上线新资料片」就是这么误抽的）；④带秒的时间戳（`2026-12-03 15:01:33`）一律跳过，ISO 日期不允许借后句动词；⑤合理性窗口——开始日不早于发文日 90 天、不晚于 400 天；⑥多候选取**最早开始 + 最晚结束**，date_source 写明；⑦门户整页文本先按结构标记（相关资讯/相关阅读/关键词：/责任编辑…）切掉非正文区段。
    - **在售措辞兜底也收紧**：改成**分句级**，且该分句必须带联名实体词（联名/联动/授权/周边/礼盒/套餐/限定…）——旧写法整篇正则一扫，会把游民星空每篇文末的「全收集工具站现已上线」当成「已在售」（实测误抽过玩家开箱贴）。
    - **实测**：30 条人工标注（`test/period-labels.json`）上 start 8/21 → **20/21**、end 0/3 → **3/3**、错值 6 → **0**；`npm test` 52/52。**全量实跑验证**（`npm run collect`，清空 `period-cache` 重抓）：本地 230 → 233 条，有 `start_date` 的 103 → **131**、有 `end_date` 的 2 → **10**；新增开始日 29 条、把「发文日推断」改写成正文真日期 15 条（如海底捞×影之刃零 11-22 → 11-16）、**可疑日期 0 条**（无早于发文 90 天/晚于 400 天/end<start）。丢掉开始日的 4 条都是旧兜底的误判（SocialBeta 导航栏文本、游民星空「全收集工具站现已上线」站点自营位、游戏自身发售日、「10 月初」这种模糊日期），核对后确认该空。**已知边界**：赛事类活动期仍不抽（分句否决所致，如「明宇×王者荣耀 授权线下赛事」）；标题「已在售 → 发文日」这条推断本身保留（date_source 已标明是推断）。**这批标注同时也是调参依据，所以别把它当泛化成绩**——新条目进来要抽着看。**注意**：start_date 变了会连带改 `fingerprint`（约定 14），写库前按新指纹查一次重。
    - **评测工具**：`test/period-labels.json`（30 条活动期人工标注，含 traps/alt）、`test/label-periods.mjs`（生成标注）、`test/fetch-pubdates.mjs`（抓原文发文日）、`test/extract-eval.mjs`（`--baseline` 只跑规则、`--dry` 看 prompt、`--probe` 测模型连通；模型走 `LLM_BASE_URL/LLM_API_KEY/LLM_MODEL`，`.env` 已 gitignore，用 `node --env-file=.env` 跑）。2026-12-09 实测 deepseek-flash：抽取层 start 16/21、入库层 19/21、**30 条全部通过「证据片段能在原文逐字找到」校验（零编造日期）**，但 brand/ip 只有 3/7（基线 7/7）——**LLM 适合补活动期，不要用来替代 `split.js` + 词表**。
    - **这 30 条标注已接进 `npm test`（2026-12-09，A2）**：跑的是**入库层**口径（标题抽取 → 标题称已在售则发文日推断 → 正文明写日期可覆盖该推断 → 补结束日），与 collect.js 同一条链；正文取自 `test/fixtures.json`（按 url 关联）、**纯离线**。判定：`wrong`（给了但不对）**永远算失败**；`miss`/`over` 进 `test/run.mjs` 里的显式 `KNOWN_BOUNDARY` 清单（当前 2 条：海报图里的日期 → 发文日推断误抽、赛事类被分句否决 → 漏抽），**清单长度被断言，只能变少不能变多**——修好一条就删掉一条，新增一条就是回归。变异测试验过有牙：关掉分句扫描 → 错值 4 + 漏抽 11；关掉分句否决 → 错值 1 + 误抽 2。**改 `period.js` 的词表/闸之前先跑 `npm test`**。
    - **CI（2026-12-09，A1）**：`.github/workflows/test.yml` 在 push/PR 到 main 时跑 `npm ci && npm test`，Node 版本取 `.nvmrc`（24）。`npm test` 全程离线（import 链无顶层 fetch、fixtures 都在 `test/`），CI 不需要网络与密钥。`package.json` 的 `engines: >=18` 只是警告、拦不住 v16（undici `ReadableStream is not defined`），所以必须靠 `.nvmrc` + CI 兜。
20. **未来活动（预告）漏采的根因是信源机制，不是日期抽取**（2026-12-05 诊断）：现有 4 类固定信源（SocialBeta 案例 / 游民星空新闻 / 游研社上新 / 新创华授权动态）都是「已发生 / 刚发生」的内容，天然不采「未来开售预告」。日期抽取 bug（约定 3 已修：空格/括号/活动动词/模糊日期）只是**次要原因**——它让「标题写了日期但没抽到」的漏了。实抓验证：修复后 1095 条原始数据里真正「未来开售」的只有 2~3 条，库里 future_start 长期 = 0。要真正补「未来开售预告」，需在**信源层**动手：①**已做（2026-12-06）**：本地 `search` 型信源「360资讯·定向扫描」（品类词+季节词、freshness 7 天硬过滤，见第六章），自动化 prompt 侧需同步同口径 WebSearch 扫描（第七章⑨）；②预告型信源实测全堵：摩点纯 SPA、百度安全验证、Google RSS 不通、微博反爬（约定 7），暂无解，靠①与自动化搜索兜底。
21. **站长口令门（2026-12-06 加）**：后台能力（采集台 / 收藏夹 / 爆料联名 / 删除 / 补全 / 收藏 / 提醒 / 页脚「导出本地变更」）默认对访客隐藏，带 `?admin=<口令>` 才显示。实现：app.js 顶部 `ADMIN_KEY`（默认 `lm2026`，改口令改这一个常量）+ `isAdmin` 判 `location.search`，写 `document.body.dataset.admin`；CSS 一条 `body:not([data-admin="1"]) [data-admin-only] { display:none }`；DOM 里后台元素都标 `data-admin-only`；`setView` 对 `console`/`saved` 加非管理员拦截。**这是软门槛不是真鉴权**（前端源码对访客可见），要真权限得上云服务登录。改后台 UI 时新加的站长元素记得标 `data-admin-only`。**访客也不该看到运维字段（2026-12-08 加）**：详情抽屉里的「数据完整度」整块和「入库」时间对访客隐藏（都标 `data-admin-only`），只有站长看得到——用户反馈「这些需要给用户看到吗」。新加的统计/内部字段同理，标 `data-admin-only` 而不是只靠 CSS 类名。
22. **角研社周刊是补「潮玩/新消费联名」盲区的关键信源**（2026-12-06 定位）：这个盲区的根因是「这类联名主要发微信公众号，微信反爬 + SocialBeta 不收纯周边联名 + 搜索兜底泛词排不到冷门 IP」。角研社周刊每周盘点 40~59 起联名（茶咖/潮玩/鞋服/连锁餐饮/零食/美妆/游戏），且**网易号有同步转载**（`https://www.163.com/dy/article/{16位id}.html`，后 8 位 `05567CI0` 是账号 ID），网易号正文综述文字可 fetch、完整表格是图片抓不到。**完整清单文本要靠 WebSearch 拿**（微信原文被搜索引擎索引，返回里含「事件/IP类型/联名内容/时间」表格）。补录字段约定：`url` 用周刊网易号文章 URL + `#d序号` 锚点保证唯一（同一期多条第 N 条依次 d1/d2/...）；`source=角研社周刊第N期`；`date_source=角研社周刊（上线日）`；日期不明的 start_date 留空、**绝不编造**。只补「品牌×IP 双方明确」的真联名；纯 IP 授权动态（只有 IP 无品牌方，如新创华那批）走 `collab_type='licensing'`，不在这里补。
23. **微信分享卡片两个硬坑（2026-12-07）**：①WorkBuddy 静态托管对 `/assets/*` 也校验 sharecode，**裸请求 403**；给 `og:image` 加 `?sharecode=` 后浏览器 curl 200，但微信抓图器会丢弃 query 串、仍按 403 处理 → 卡片只剩灰色占位图。**正解：og:image 用无 query 的公开直链**。本项目先用 raw.githubusercontent（curl 200），但微信只出标题不出图，判定 raw.githubusercontent 被微信抓图器挡；改用 `https://gcore.jsdelivr.net/...`（jsDelivr GCore）微信仍不出图，最终正解是**给仓库开启 GitHub Pages**（POST `https://api.github.com/repos/Clementine1995/lianming-hot/pages`，source main:/，用 git credential 里的 token），封面走 `https://clementine1995.github.io/lianming-hot/assets/og-cover-v4.jpg`（无 query、直出 image/jpeg、200、国内可达），标题+图正常。换图时递增文件名里的版本号（og-cover-v4.jpg → v5.jpg）并同步把 og:url 的 v 递增，强制微信重抓。②微信按 `og:url` 做卡片缓存，**分享链接后面的 `&v=2` 如果 og:url 没同步，微信仍复用旧卡片**；`og:url` 必须写成对外分享的完整 URL（含同一 v 值），换版本时同步递增并让对方复制这一条完整链接。补充 `og:image:width/height/type` 和 `og:locale` 提高命中率。另：不要指望 `?v=N` 能刷新 og:image 本身，图片 URL 必须本身无参数且可直连。③`og:image` 和 `og:url` 的 HTML 属性里如果出现 `&`（如 `?sharecode=...&v=3`），**必须写成 `&amp;`**，否则严格解析器按非法实体丢弃整组 OG 标签，微信只显示纯 URL 链接、连标题都没有。分享到朋友圈必须走「浏览器打开 → 分享到微信 → 分享到朋友圈」；纯粘贴 URL 永远是文字链接。
24. **默认排序是「为你推荐」= 年轻人向分层（2026-12-08 加，2026-12-09 改为加权打分）**：用户诉求「排序更贴近年轻人、尤其女孩子」。`ipHeat()` 从 3 档改 4 档——`GIRL_IP_RE`/`GIRL_CAT_RE` 命中 → 0（女性向热门）、`HOT_IP_RE` → 1（其它年轻人热门）、都不中 → 2（中性）、`LOW_IP_RE` → 3（冷门/中年男性向，如白酒/航展/政务/显卡/体育）。**判断顺序是 女性向 > 热门 > 冷门**，避免「泡泡玛特×某政务号」被冷门词误压。`GIRL_CAT_RE` 刻意不收「手办/盲盒/扭蛋/毛绒」——那类词在授权周边上新里满地都是，会把整批周边顶到最前。默认 `sort` 从 `'ending'` 改成 `'young'`（`restore()` 里把旧的 `'ending'` 迁移过去），`#selSort` 在非默认值时点亮。**文案必须中性**：下拉里写「为你推荐」，源码内部才叫 young/女性向——用户明确要求「别把女性向优先这几个字放到网页上」。改默认排序或调分层时别把这两条弄反。

    **2026-12-09 追加（用户要求「日期新的尽量靠前，年轻人喜欢的也要靠前」）**：原先是「热度硬分档 → 档内才比日期」，结果三个月前的女性向条目能压过昨天刚官宣的中性条目。现在 `youngScore = recencyPts + HEAT_PTS[ipHeat] + URGENCY_PTS`（`app.js` 的 `HEAT_PTS=[30,20,0,-15]`、`URGENCY_PTS=8`、`recencyPts` 按官宣日 3/7/14/30/60/90 天给 100/85/70/55/35/15/0），**默认排序用它做尾键**：`已结束/推定已结束 → 缺 IP 联名 → 授权动态 → youngScore（同分比官宣日）`。**其它 5 个排序（ending/newest/start/ipfreq/az）是用户明确选的，按其语义纯排，不再被热度分档打乱。** 调权重只改这三张表，**别改回硬分层**。实测默认流前 16 条全部 ≤9 天、top-24 里 18 条是热门/女性向 IP。
25. **首屏与渲染阻塞（2026-12-08 加）**：①移动端要把首屏让给卡片：≤720px 隐藏 `.hero-lede` 和 `.ticketstack`（票堆在窄屏纯占位）、隐藏 `#btnDensity`（单列网格下密度开关无效）、压缩 hero/toolbar 的 padding 与 gap，实测首张卡片顶从 650px 降到 594px；②**head 里的境外资源不能阻塞渲染**：Google Fonts 样式表改成 `media="print" onload="this.media='all'"`，云 SDK 与 `preview-data.js`/`app.js` 全部 `defer`（defer 保序：SDK → preview-data → app.js）。用户反馈「第一次打开提示网页无法打开、刷新一次才好」——根因是境外资源阻塞渲染、国内网络一卡就白屏到超时（刷新有缓存才恢复）。改 head 时别把同步 `<script>` 或阻塞 stylesheet 加回去。③改前端资源记得 bump 版本号（`app.css?v=…` / `app.js?v=…`），否则老访客拿旧缓存。
26. **视觉方向是「手帐贴纸杂志」（2026-12-08 改版，用户要求更贴近年轻人/女孩子）**：奶油点阵手帐纸（`.dots`）+ 莓果红主导 + 电光紫/抹茶绿/琥珀点缀；**卡片/按钮/面板统一「2px 墨线描边 + 硬投影」**（`--edge` 描边色、`--pop` 投影色、`--shadow-pop`/`--shadow-pop-lg`，暗色主题各自有值），按下时投影收拢、悬停时抬起——**别把模糊阴影加回去**，那会退回旧观感。细节层：卡片封面与正文之间是**票根缺口**（`.cardbody::before/::after` 半圆 + `clip-path`，靠 `.card` 的 `overflow:hidden` 裁掉外侧一半）、抽屉/弹窗顶部贴**和纸胶带**（`.drawer::before`、`.modal .sheet::before`）、标题下手绘波浪线（`.hero h1::after`、`.sechead h2::after` 的 SVG data URI）、hero 里 4 个漂浮贴纸（`.deco`，≤720px 隐藏）。**改这套视觉时必须知道的三条**：①`.card` 的入场动画用 `animation-fill-mode: backwards`，**不能写 `both`**——`both` 会让 keyframe 的 `to{transform:none}` 一直生效，hover 位移永远不触发（这是改版时顺带修掉的老问题）；②跑马灯 `.ttrack` 与 `.titem` 必须 `flex: 0 0 auto`，否则 nowrap 的条目被 flex 压缩后文字会溢出叠到下一条上（用户截图里看着像「文字重叠」）；③窄屏首屏高度是硬指标，改版后实测首张卡片顶 601px（基线 594px），加边框/投影后记得把 hero、`.eyebrow`、`.stat`、ticker 的高度压回去。卡片上的「缺 N 项」是运维字段，已标 `data-admin-only`（约定 21）。


27. **噪声根治：信源分级 + 正文确证 + 待审队列 + 回归测试（2026-12-08）**。此前挡噪声全靠往 `RUMOR_RE`/`NOISE_RE` 加词，线上看到一条补一条，永远补不完——因为噪声是**语义**层面的（谁发布的、正文是不是合作公告），不是某个词。实测本轮 244 条里噪声几乎全来自两个「关键词搜索型」信源（游民星空 50 条里 8+ 条、360 资讯 10 条里 3 条边界），SocialBeta/新创华/游研社基本干净。改成：
    - **分级**：`sources.json` 的 `tier`（缺省 `trusted`）。`trusted`=SocialBeta/新创华/游研社/角研社，整站就是联名或授权内容，标题过词形即可；`discovery`=游民星空搜索 + 360 资讯搜索，**只当线索**，必须抓原文确证。
    - **正文确证**（`src/verify.js` 的 `verifyCollab`，三道硬门槛全看正文）：①IP 锚点——拆出的 IP 名或标题《》名出现在正文；②商业语境——「联名/联动/合作/携手/跨界」±60 字内有发售/开售/预售/上线/推出/限定/礼盒/周边/套餐/活动…；③否决——标题或正文含「联名信/联名要求/联名呼吁/联名请愿/联名签名/请愿/万人联名」，正文含「传闻/网传/疑似/据传/神似/猜测/正谈/洽谈中/尚未官宣/暂未确认/有望」。**「爆料」刻意不收进否决词**（官方公告里也常写「结合此前的爆料」，收了会误杀）。**「官方措辞」（联名词附近有官宣/宣布/将于…）只计分不拦截**——2026-12-08 实测：fixtures 里 9 条噪声没有一条是靠它单独拦下的，硬卡会误杀「携手 XX 带来线下主题店活动」这类真合作（实测救回 3 条）。品牌锚点同样只计分——媒体常写别名（标题「耐克」正文「Nike」）。
    - **确证必须放在时效与 url 去重之后**（2026-12-08 踩坑）：第一版把确证循环放在过滤主循环之前，结果 150 条额度里 123 条被过期旧闻占掉、真条目全进待审队列。现在 `ensureVerified(it)` 在主循环里、`isFresh` + `byUrl` 之后调用，额度只花在真要入库的条目上（`VERIFY_MAX` 300）。
    - **游民星空重定向空壳页**（`data-link` → `club.gamersky.com/activity/…`）正文只有 1.5KB，确证会拿到空正文；`ensureVerified` 会跟进 data-link 取 club 页文本（封面图那边是 `fetchGamerskyClubImage`）。club 页是玩家讨论帖时照样会被商业语境/官方措辞拦下——这是对的。
    - **实体质量闸**（`split.js` 的 `isEntityLike`/`reliablePair`）：拆出来的是描述词（「做工精美」「周边贵出天际」「海底捞宣传片公布」）就回退用标题《》名当 IP、品牌留空；仍不可信则 `pairOk=false` → 不入库。脏 IP 名会直接污染 IP 图谱。
    - **待审队列**：确证失败/抓不到正文/额度用尽的 discovery 条目**不入库**，写 `data/review-queue.json`（按 url 与上一轮合并、只留 45 天内）。`make-preview.js` 把它灌成 `window.PREVIEW_LEADS`，预览模式的采集台里可一键采纳/忽略（`state.leadDone` 记住已处理的），采纳后走既有「导出回灌云端」→ `ingest-leads.js` 生成 INSERT（保留原 source/pub_date/region/category/活动期）。
    - **回归测试集**：`test/fixtures.json`（正例=真联名、反例=噪声，带抓下来的正文摘录），`npm test` 跑标题规则+实体质量闸+正文确证，报误杀/漏放。**改任何过滤规则先跑 `npm test`**，这是「不来回补」的关键——现在不是靠线上肉眼发现再补词。新增用例：往 fixtures.json 加一条再跑 `node test/refresh-fixtures.mjs`。
    - **判定依据是正文不是标题语气**：标题党但事件确实是官方联名的（价格报道/带货/官方宣传片）算通过——fixtures 里那三条最初被我标成噪声，核实后改成正例；标题像联名但正文是请愿/传闻/个人发帖的一律拦。
    - **顺手修的两个根因**：①`fetchHtml` 按页面声明的字符集解码（门户站 pconline 是 GBK，当 UTF-8 读整页乱码 → 确证/活动期/封面图全白抓）；②详情页 HTML 进程内缓存 `getHtml`——确证、活动期补抽、封面图三处读同一篇原文，不缓存会对同一 url 抓三次（360 连续约 10 次请求后限流）。
    - 两份自动化 prompt 已同步这套口径（云端定时任务要手动重贴）。`counts.unverified` 与 `coverage.verify` 记进覆盖度报告。

28. **触屏适配：hover 只给鼠标，触屏走「按压 + 滚动揭示」（2026-12-08 加，用户反馈「移动端没有鼠标这一说，能否再好看一点」）**。改之前所有 `:hover` 都是无条件的，触屏上点一下就**粘住**（sticky hover）：卡片一直浮着、选中的 chip/按钮颜色被 hover 覆盖。现在：
    - **所有 `:hover` 规则一律包进 `@media (hover: hover) and (pointer: fine) { … }`**（共 31 条，只剩 `::-webkit-scrollbar-thumb:hover` 例外——触屏不显示滚动条）。**新增 hover 效果必须同样包起来**，否则手机上就是粘滞高亮。⚠️ 别把 hover 规则「集中搬到文件末尾」图省事：`[aria-pressed]`/`[aria-current]` 选中态与 hover 同特异性且原本排在后面，搬走会让「选中的 chip 一 hover 就掉色」。
    - **按压反馈替代 hover**（`app.css` 末尾「触屏适配」段）：`.card:active` 投影收拢 + 封面图 `scale(1.06)` 微推近；`.navtab/.chip/.toolbtn/.stat/.calcell/.srcrow/.rel/.rank/.srow/.srccard/.dclose/.stepper/…` 都有 `:active`。**只用 transform / box-shadow，不改颜色**——改颜色会盖掉 `[aria-pressed]` 选中态。
    - **滚动揭示**：`app.js` 的 `revealCards()`（IntersectionObserver，`renderGrid()` 末尾调用）给首屏外的卡片打 `data-reveal="0"`，滚进视口改 `1`；CSS **只在 ≤720px** 定义 `[data-reveal="0"] { opacity:0; transform: translateY(24px) rotate(var(--rot)) scale(.96) }`，同时把 `.card` 的 `animation` 置 none（避免和 `cardin` 双重动效）。**安全前提**：CSS 只认 `[data-reveal="0"]`，JS 没跑/不支持 IO 就没有属性 → 卡片照常显示；`revealedIds` 记住已揭示的 id，筛选/加载更多重渲染后不重复动。**别加 `[data-reveal="1"] { transform: none }`**——它和 `.card:active` 同特异性且在后面，会把按压反馈吃掉。**2026-12-08 复核补的两条硬约束**：①**视口高度为 0 时必须全部显示**（`vh = max(innerHeight, documentElement.clientHeight)`，为 0 就 `cards.forEach(show)` 直接 return）——后台标签页/隐藏 iframe/预渲染 webview 里 `innerHeight` 是 0，`fold` 会算成 0、所有卡片被判成「首屏外」，而 IO 在零高度根下永远不触发 → **整页卡片永久隐形**（实测复现：24/24 全是 `data-reveal="0"`）；②**每轮 `revealCards()` 要 `revealObserver.disconnect()`**——它只在 `renderGrid()` 刚换完 `innerHTML` 后调用，旧卡片已全部脱离文档，不 disconnect 会一直挂在观察列表里（搜索框每敲一个字符就换一轮，泄漏会随输入次数线性增长）。
    - **手指尺寸 + iOS 细节**（≤720px）：`.act` 30→38px、`.dclose` 34→40px、`.stepper button` 28→34px、`.af/.kw button` 14/15→22/20px；**输入框字号统一 16px**（<16px 时 iOS 一点就放大整页且不还原）；`viewport-fit=cover` + `env(safe-area-inset-bottom)` 给抽屉底栏/底部弹窗/toast；`html` 去 tap highlight、`* { touch-action: manipulation }`、按钮 `user-select:none`、滚动容器 `overscroll-behavior: contain`（抽屉/弹窗/横向标签条滚到头不带动整页）。**首屏工具条尺寸故意不动**——约定 26③ 的首屏高度是硬指标（实测 390px 下首张卡片顶 599px，比改版前 601px 还低）。
    - 实测方式：in-app browser 里插一个 390×844 的同源 iframe（媒体查询按 iframe 视口算），读 computed style / 首卡 top / 滚动后隐藏卡片数；`hover: none` 无法在桌面浏览器里伪造，靠 CSSOM 静态核对「所有 `:hover` 都在 pointer-only 媒体查询里」。
29. **日历是「手帐月历」，格子只放名牌（2026-12-09 改版）**。用户要 BA 那种可爱的日历，但明确否掉了两样东西：**格内不放封面图/品牌 logo**（「格子空间有限，再放一个 logo 就很难受」，移动端更放不下）、**不加吉祥物**（「咱自己的 IP 还没定，别加不确定的东西」——`index.html` 里只留一行注释占位）。实现要点：
    - **格子只显示「这一天开始」的联名**（`(it.start || it.pubDate) === ds`），一条跨月联名只在开始那天出名牌，其余日子只显示淡的 `在架 N`。起因是 `piapro characters` 12-10→01-10 曾把整月每格都占成同一个名字。`calDayMap()` 仍按 `start → end` 摊开（跨日条目要靠它算「在架」），但**渲染时必须先 `filter` 出 `fresh`**。
    - 一天多条只放一条名牌 + `+N`，全部在当日面板 `.daypanel`（`.rel` 列表，带原文标题小字）。
    - 空日用涂鸦填（`CAL_DOODLES` 按日期哈希，同一天永远同一枚）；节点只放**固定公历**（`CAL_NODES` 11 个）——农历每年不同，硬编码必错。
    - 窄屏（≤720px）名牌只放**一个名字**（`calShortName`，优先 IP）、最多 3 行、`word-break:normal + overflow-wrap:break-word`（英文名只在真放不下时才断，别用 `word-break: break-word`，会把 `characters` 切成 `charac/ters`）。
    - 仍然**没有活动期区间**：228/230 条无 `end_date`，日历本质是「官宣日/开售日日历」，页面已诚实改名「上新日历」。要画跨日条得先有 `end_date`（约定 3 / B2）。
    - 实测方式同约定 28：1280×900 与 390×844 同源 iframe 读计算样式与几何；**没有真机截图**，发布前要在手机上看一眼。

30. **漏采的根因是「采集单元错了」+「没有召回率度量」（2026-12-09 根治）**。起因：用户报「库迪×蓝精灵没有」。**先排除回归**——新旧纯函数对跑 9 种标题写法全部 pass，B1 词典改动唯一差异是改进（库迪→库迪咖啡）；本地/待审队列/云库三处都没有该条，连候选都没成为。真因是两层：
    - **采集单元错了**：现有模型是「一篇文章 = 一条联名」+「标题必须含联名词」，但茶咖/新消费联名的真实载体是**一篇盘点文 = N 条联名**，且盘点文标题里根本没有「联名」二字（「一周茶咖大事件 | …」）。于是四条路全堵：SocialBeta 不收（编辑选择）、360 按标题匹配「联名」匹配不到、一手渠道在微博/微信（约定 7 反爬）、**「头部品牌必搜」兜底也失效**（瑞幸×原神 就在第七章必搜名单里照样漏）。→ 解法是新增 `digest` 信源类型（见第六章），不是再加搜索词。
    - **没有召回率度量**：`coverage.json` 只统计「自己抓到多少」，没有「外面有多少」，所以漏采不可观测、只能等用户肉眼发现。→ 解法是 `npm run recall`（`src/recall.js`）+ collect.js 每轮写 `coverage.recall`。**ground truth = 盘点文的联名清单**（编辑筛过、与采集管线独立）。**两个数都报**：`hitAll` 含 digest 自身（接近满值是应该的，别当成绩）；`hitWithoutDigest` 才是其余信源的真实覆盖力。实测 12-07 期 11 条里其它信源只命中 4 条（36%），漏的 7 条含瑞幸×原神、蜜雪冰城×盗墓笔记（定档 12/14）、CoCo×战双帕弥什；三期合计 ground truth 14 条，剔除盘点文后其它信源只命中 6 条（43%）。`coveredOnlyByDigest` 就是盲区的具象清单。
    - **实测收益**：本地 233 → 245+ 条，digest 贡献 10+ 条（沪上阿姨×初音未来已在库被指纹合并）。`src/digest-jiaoyan.js`（手工抄一期清单生成 INSERT）已标记废弃——那正是「治标补丁」样板：清单写死、期次写死、下期再抄一遍。
    - **已知 tradeoff**：①盘点文有滞后（库迪×蓝精灵那期还写「预告…具体产品暂未公布」，实际当天已上线）→ 采到的是预告态，日期抽不到就留 NULL、**绝不编造**，后续复核接 B2 的 `last_verified_at`；②二手信源，准确性依赖编辑；③**只覆盖茶咖**，潮玩/鞋服/美妆仍靠角研社（清单是图片、本地抓不到，留在自动化 prompt 侧靠 WebSearch，约定 22）；④跨期重复（预告期+上线期）会撞约定 14 的指纹时间维度局限，靠定期查重清理。
    - **量云库召回率**：`npm run recall` 默认量本地采集输出；量云库要先导出云库行到 `data/cloud-rows.json`（Qoder 侧可在 Node 里 eval `@tencent-ai/workbuddy-cloud-sdk` 的 global bundle，用 publishableKey `createWorkBuddyCloud` 后 `from('collabs').select(...).limit(2000)` 只读拉取；WorkBuddy 侧用 `exec_sql` mode:read 导出），再 `npm run recall --rows=data/cloud-rows.json`。**`--offline` 只用 `data/digest-cache/` 里已抓的期次**，不打网络。实测本地 4/11（36%）、云库 6/11（55%）——云端自动化的 `搜索兜底·一周茶咖大事件` 已捞到一部分，但仍漏库迪×蓝精灵等 5 条。
    - **查「这条在不在库」必须同时查 `url` 和 `also_urls`**：跨源合并的条目，新 url 只进已有行的 `also_urls` 数组、`url` 列查不到。只查 `url` 会把已合并的误判成待插入（2026-12-09 实测踩过：13 条 digest 里 3 条已并入 id=128/11 的 also_urls，生成器却报「待插入 3 条」）。写库前的查重脚本两个列都要扫。
    - **云库 fingerprint 与 ip_name 可能不同字**（2026-12-09 实测 id=468：`ip_name` 是罗渽民 U+6E3D，`fingerprint` 里是罗滽民 U+6EFD）——指纹去重对这类行失效，本地算出同 pair 的指纹也撞不上，以后会插出重复行。发现这种行要单独 UPDATE 修指纹，**改之前先查有没有别的行已占该指纹**。
    - **写库前必须做语义查重，不能只靠指纹**：云库存储的 fingerprint 口径不一致（实测 id=402 的 pair **没排序**、id=381 还是 `t:` 标题 fallback、id=400 是后来回填 start_date 但指纹没重算），`uq_collabs_fingerprint` **挡不住语义重复**。判定要「精确指纹相等 **或** 归一化排序 pair 相同 + 开始日相同/发文同月」。同一事件改走 UPDATE 追加 `also_urls/also_sources`，**不要重复 INSERT、也不要顺手改 fingerprint**（改它可能撞别的行的唯一索引）。SQL 全文内嵌在 `CLOUD-TODO.md` 第 ⑥ 节。
    - **顺带修的两个共享闸（都对全部现有数据验证过）**：①`split.js` 的 `extractIp` 中文兜底加**拉丁专名优先**——中文串含描述词且后面紧跟拉丁专名时取专名（「韩国设计师品牌Woo Youngmi」→ ip `Woo Youngmi`，不是「韩国设计师品牌」）；`cleanBrand` 剥末尾括号限定语（「霸王茶姬（新加坡）」→「霸王茶姬」，地区由 region 表达）+ 归一拉丁与中文之间的排版空格（「CoCo 都可」→「CoCo都可」）。272 条现有标题只有 2 条变化、都是空格归一，**IP 名零变化**。②`detectRegion` 先抹**产地修饰语**再判市场（`ORIGIN_ADJ_RE`：「韩国设计师品牌」「全球总部旗舰店」里的地名是国籍/门店级别，不是活动市场）——与 `FAKE_COLLAB_RE` 先抹「联名信」同一手法；`OVERSEAS_RE` 补新加坡/马来西亚/泰国/越南等实测漏掉的市场。284 条现有标题只有 2 条变化且都是修正。**不加这两条，digest 会把国内联名误判成 overseas、把描述词当 IP 写进图谱。**

31. **公开微信图文与微博主帖接入（2026-12-30，第二阶段第一步）**　约定 7 说「微博/公众号免费抓取全部被反爬」只对**当时的入口形态**成立：本次实测 `mp.weixin.qq.com/s/编号` 与 `weibo.com/2/detail/编号` 都能用现有 `publicHtml` 直读到服务端渲染的正文（4.5MB 的公众号页在 8MB 上限内）。新增 `pilot/platform-posts.mjs`，把报道引用的公开原帖接进现有 discover → recognition → admission：
    - **只有派生入口，不是新信源**：`linked-weixin` / `linked-weibo` 与 `linked-publisher` 同性质——不写进 `sources.json` 的 `sources`、不传给 `--sources`、不设单独额度、不进调度层，只在执行机 `recognition.titles` 与 `recognition.bodies` 里单独放行（漏一项该入口当日已读正文不参与识别，`summary.unwired` 会报出来）。跟读发生在 `articleReader` 里 `parsed.posts` 上（`parseArticle` 各分支从正文容器锚点 + 正文文本取链接），结果进 `doc.linked` → `titles` → `recognize.originals` → `recognition.supplement` → 准入，**完全复用 `linked-publisher` 那条已有通路**：同一篇被多篇报道引用时按网址只取一次文、`registerTitle` 按 `hash([网址,标题])` 合并成一条识别请求（`summary.duplicates` 计数），但每条 `titles` 行各自保留 `via`（入口稿件）、`alias`（发现时的原链接形态）和入口归属。掉榜续读仍只覆盖普通媒体，派生原帖靠下一轮入口稿件重新带出。
    - **形态与编号（实测，别再改回去）**：`weibo.com/账号/短码` 与 `m.weibo.cn/status|detail` 直接访问是 Sina Visitor System 访客墙（`weibo.com/账号/短码` 返 200 但是 9KB 空壳、`m.weibo.cn` 302 到 `visitor.passport.weibo.cn`）；**同一编号写进 `weibo.com/2/detail/编号` 就是服务端渲染的主帖**，短码和数字编号都收。公众号只认 `/s/编号`，`/s?__biz=…&sn=…` 长链不采信（实测拿 `sn` 拼 `/s/<sn>` 返回「参数错误」页，编号不能互推）。分享参数（`scene`/`sharer`/`srcid`/`refer_flag`/`pagetype`/`utm_*`…）整串剥掉，出现未知参数（如 `token=`）就只留原因、不发请求。
    - **同一条主帖的绑定核验（2026-12-30 修正，别退回旧口径）**：微博原页把主帖写成一条 flight 记录 `{"id","uid","header":{name,verified,createAt},"content":{"id","uid",…,"text"}}`，解析必须让**请求编号、实际主帖编号、发布账号、发布时间、正文五者同源**——① 路由段回显 `"2","detail","<请求编号>"`（前导空段数量随构建变化，不参与匹配）；② 全页只能有**一条** `"id":"16位","uid":"…","header":` 记录，出现两条即按转发/嵌套拒收（推荐区条目只带自己的 `text`，不带 `uid`+`header`，实测每页 20 条、另页可达 123 条 `text`，所以正文只能取该记录窗口内的 `content.text`）；③ 卡片的 DOM 署名/显示时间/蓝 V 标识要逐个等于记录里的 `name`/`createAt`/`verified:"vblue"`；④ **卡片正文与该记录的 `content.text` 去标签后逐字相等**才认（防止拿推荐区文字顶替）；⑤ 数字编号右移 22 位加固定偏移 515483462 即发布秒（7 条真帖逐条验过，±1s），页面显示既有 `M-D HH:MM` 也有 `2小时前/昨天 HH:MM`（新帖常见，旧写法会把当天新帖误杀），两种都要与编号还原的时刻自洽才补全年份；⑥ `og:url`/JSON-LD/`article:published_time` 存在时再逐条对上。公众号：`msg_link` 必须自指所请求的短链，署名要与页面同一条记录里的 `user_name: 'gh_…'` 成对出现（`nick_name` 不同条即拒），标题、`ct`/`create_time` 各自两处一致；`msg_source_url` 或正文首行「来源：」判为转载，只留原因不入库。
    - **追溯字段必须留全**：`postId`（微博数字编号 / 公众号 sn）、`accountId`（微博数字 uid / 公众号 gh_ 号）、`accountBiz`、`msgId`（`mid-idx`）、`account`、`bodyDigest`（正文版本）随 `linkedTitle` 进 `titles.json`，进 `versionOf` 的稿件版本（换帖子、换署名、改正文都不能沿用旧识别结果），并由 `recognition.mjs` 写进 `item.origin` → `evidence.json` 的 `candidates[].origin`，与 `via`/`alias` 一起可回指入口稿件。`official` 另带 `basis`、`postId`、`accountId`、`account`、`version`。
    - **别把平台名称或昵称当官宣证据（用户明确要求）**：`publisherIdentity` 只认两条——① 原页**数字账号 ID 命中 `sources.json` 已核账号**（`account.id` 就是微博 uid）且 `classifyPublisher` 通过认证主体核验，再看该账号配置的 `brand` 是否本场宣布方；② 原页署名与正文提取的宣布方**逐字相同**且带平台认证标识。昵称近似一律不签发：`霸王茶姬CHAGEE`↔`霸王茶姬`、`luckincoffee瑞幸咖啡`↔`瑞幸`、`POPMART泡泡玛特`↔`泡泡玛特`、`CLE中国授权展`↔`瑞幸` 全部走待核，只留线索。配置为 `lead`/`channel` 的账号（实测肯德基、京东服饰）认证核验不过，同样不自证官宣。宁可少签发，也不给同名号、粉丝号或行业盘点号放行。
    - **已知边界（报告过，不要当 bug 反复修）**：品牌公众号图文**多数正文只有海报图**（实测三篇 SocialBeta 引用的公众号原帖全部 `#js_content` 文字为 0），按「仅有图片」留待核，补文字要靠本机识字、属另一件事；`sina.cn/news/detail/编号` 的编号其实等于微博 mid，但账号帖已经核过同一篇原帖，不再跟读一次造成重复稿件；带未知参数的原帖一律不猜，日报按原因计缺。



## 六、信源

**六路信源全景**：
1. SocialBeta 8 入口 —— 案例总索引（单页 30 条，比标签页多）+ 7 标签：跨界联名/联名产品/IP联名/游戏IP/动漫IP/品牌周边/跨界营销（后两个 2026-12-03 实测新增，捞不打联名标签的自有周边）
2. 游民星空搜索 —— 游戏联名（游戏主力），**channels 必须含 all**（全站）+ shouyou，只搜 shouyou 会漏网游/单机/主机/硬件联名
3. 游研社「游研上新」—— IP 授权/官方周边上新（补充，低频）
4. 新创华「品牌授权」—— 日漫授权动态，**遍历 15 个 IP × 国内海外 × maxPages=3**（2026-12-03 从 1 提至 3，旧版每 IP 每 tab 只取 9 条漏更早动态）
5. 搜索兜底 —— **品类词扫描**（「国漫 联名」「日漫 联名」「动漫 周边 上新」等通用词 + 动态时间扫），不靠枚举 IP 名单（在定时自动化 prompt 里，见第七章）
6. 360资讯·定向扫描 —— 本地 `search` 型固定源（2026-12-06 加）：品类词 + 季节定向词（圣诞/跨年/春节）扫近 7 天资讯，补「未来开售预告」缺口（约定 20①）
7. 角研社周刊·盘点补漏 —— 补**潮玩/新消费联名盲区**（2026-12-06 加，见约定 22）。角研社周刊是「每周盘点 IP 联名」的行业媒体（已出到第 72 期），覆盖茶咖/潮玩/鞋服/连锁餐饮/零食/美妆/游戏等联名——**正是固定源抓不到的盲区**（这类联名主要发微信公众号）。实现要点：完整清单在微信原文（反爬），网易号转载里**表格是图片、只有综述文字可抓**；**完整清单文本靠 WebSearch 拿**（微信原文被搜索引擎索引），所以这一路放在**定时自动化 prompt**（第七章），另配 `digest-jiaoyan.js` 脚本把「已确认的联名清单」转 INSERT SQL（url 用周刊网易号文章 URL + `#d序号` 锚点保证唯一、source=「角研社周刊第N期」）。只补「品牌×IP 双方明确」的真联名，纯 IP 授权动态（无品牌方）不补。

**固定源在 sources.json，五种类型**：
- `socialbeta`：SocialBeta 标签页/索引页，**单页即全部、无分页**（标签 20 条、索引 30 条；?page=/?p=//page/N 实测全返回同一批）。
- `gamersky`：游民星空搜索页，`urlTemplate: https://so.gamersky.com/{channel}/news?s={keyword}&p={page}`，`channels: ["all","shouyou"]`，关键词「联名/联动/周边/跨界」，分页 `&p=2,3`（每页 30 条，不足 30 条停止，maxPages=3）。
- `yystv`：游研社「游研上新」标签页 `https://www.yystv.cn/ntag/393`，**IP 授权/官方周边上新**（原神官方周边、谷子、手办、盲盒，非品牌联名）。单页无分页。标题在 `a.news-item-text`（取 text 第一行），链接 `/n/xxx` 需补全域名，日期在 `.news-item` 容器 `.news-item-latest-info`（"最新回复：YYYY-MM-DD"，取日期部分）。更新频率低（10 天～几月一次），是补充源。
- `scla`：新创华「品牌授权」列表页，`urlTemplate: https://www.scla.com.cn/Cn/Index/listView/catid/18/ip/{ip}/t/{tab}/p/{page}.html`，`ips: [{id,name}×15]`（遍历全部 IP）、`tabs: [1,2]`（1=国内、2=海外）、`maxPages: 3`（每页 9 条，不足 9 条自动停）。标题在 `a[href*="pageView/catid/18/id/"]` 内的 `.l_hdlbz`，日期在 `.l_sjzh`（"2026年11月27日"格式），链接补全 `https://www.scla.com.cn` 前缀。**region 由 tab 决定（1=cn、2=overseas）**；整频道放行过滤；含「×/联动/联名」用 splitBrandIp 拆，否则 ip=频道 IP 名、brand 空；**拆完还要按频道 IP 校一次方向**（"假面骑士×布鲁可"→brand 布鲁可 / ip 假面骑士，见约定 13）。
- `search`：360 资讯搜索页（2026-12-06 加，补未来预告的信源层缺口），`urlTemplate: https://news.so.com/ns?q={keyword}&rank=rank_time&src=srp&fr=none`，`keywords` **2026-12-08 按实测换词**：联名 / 联名 预售 / 联名 礼盒 / 联名 首发 / 联名 周边 / 联名 限定 / 联名 上新 + 季节定向词（圣诞 联名 / 跨年 联名），`freshnessDays: 7`、`delayMs: 1500`。实测 7 天内产出：「联名」10 /「联名 礼盒」8 /「联名 首发」5 /「联名 周边」5 /「联名 限定」4 /「联名 预售」3 /「联名 上新」2 条；「联动 官宣」「联动 定档」「联名 定档」「联名 官宣」**实测 0 产出已删**；品类多词（谷子/美妆/茶饮/潮玩 上新）只返回几个月前的旧文，不加。「联名 预售」直接补未来开售预告（致态×影之刃零礼盒预售、鹰角×ATK 2027 新春礼盒预售）。**360 资讯连续约 10 次请求后开始返回 2751 字节空页（限流）**，所以关键词之间单独 `delayMs: 1500`；实测被限流后连控制组「联名」都返回空页——看到某批词全 0 条先怀疑限流、别急着删词。季节词过完元旦换成「春节 联名」。**多词 query 是 AND 语义**（「联名 官宣」会漏「官宣联动」类标题），**pn 分页不可靠**（pn=2 返回去年旧闻）→ 每词只取时间排序首页 10 条。标题取 `a[title]`（完整标题，避开 `<em>` 高亮残片），时间 `span.time`（相对/绝对走 parseDate），摘要 `p.summary`。**时效靠客户端时间戳硬过滤**（引擎时间参数不可靠），无时间戳卡片直接丢；search 源的正文补抽直接跑 snippet，不抓原文、不占 BODY_MAX。**引擎选型实测（2026-12-06）**：百度新闻几次请求后触发安全验证、必应网页版 ez5 时间过滤无效且混百科旧文、必应资讯版无 cookie 重定向首页、Google News RSS 本机网络不通、摩点纯 SPA 壳 → 360 资讯是唯一稳定的。

- `digest`：**盘点文**（2026-12-09 加，治信源覆盖缺口）。采集单元是「**一篇文章 = N 条联名**」，与其它源的「一篇文章 = 一条」根本不同。配置：`url`=账号页、`titlePattern`=期次标题正则、`sectionPattern`=联名小节标题正则、`maxIssues`=取最近几期。实测源「餐宝典·一周茶咖」（网易号 `T1491965090307`）：账号页内嵌 `window.doc_list_data` JSON 自动发现期次（**不写死单篇 URL**）；正文容器 `.article-body`；**只解析「联名」小节**，「一周大事件」（财报/融资/招聘/辟谣）与「一周典型新品」（纯新品）整节跳过——这比往 NOISE_RE 加词根本。每条 url 用 `文章URL#d序号`（约定 22 口径），desc 当 snippet 走既有活动期补抽路径（不占 BODY_MAX）。tier 缺省 trusted（整节是编辑筛过的清单），但**仍过实体质量闸**（`pairOk=false` 不入库，计 `counts.badPair`）。**三种期次形态都要支持**（写死一种就整期解析出 0 条，实测踩过）：A `1. 品牌 × IP｜描述` 同段、序号每小节从 1 起；B `8. 品牌×IP` 独立成段 + 描述在下一段（「事件：…」）、**序号跨小节全局连续**；C 行业分析体 `6. 趋势标题：正文`、正文还在后续段落里，小节混着趋势/自有新品，靠「pair 必须含联名连接符」+ 实体闸筛。**边界靠序号连续性 + 栏目序号标记（独立成段的 "3"/"5"）/短标题**，不能用「任意非条目段落即结束」（形态 C 会在第一条就断）。**必须走 m.163.com**：账号页 JSON 的 `url` 字段指向 www.163.com，实测连接超时，digest.js 做主机镜像归一；collect.js 的 `uaFor()` 按 `m.` 主机名选移动 UA（桌面 UA 打 m 站也超时）。

**加固定源**：在 `sources.json` 的 `sources` 数组里加一条即可，`collect.js` 不用改（除非是新类型，那需要加对应的 parse 函数）。**新信源必须定 `tier`**（缺省 `trusted`）：整站就是联名/授权内容的写 `trusted`；靠关键词搜索捞线索的写 `"tier": "discovery"`（会被抓原文正文确证，确证不了进待审队列不入库，见约定 27）。搜索兜底词在自动化 prompt 里改，见第七章。

## 七、定时自动化

「联名速递每日采集」任务 ID 为 `5095a1e4-e5e8-44d7-a440-0f991cb59eb4`，北京时间 21:00。WorkBuddy 启动 `workbuddy-daily.cmd`，由 `pilot/daily.mjs` 负责采集、核验、查重和规划。当前保存的模式以平台回读为准。只读试跑见 `pilot/WORKBUDDY-TRIAL.md`，获基础新增授权后按 `pilot/WORKBUDDY-PATCH.md` 切换同一任务为 `pilot/WORKBUDDY-ACTIVE.md`。仅执行程序核实后生成的计划，以真实回执及回读验收。基础新增、付费模型与攻略扩展分别授权。不得把旧版采集方式追加到现有任务。

### 历史自动化方案（仅供追溯，不执行）
- **重要**：自动化的 Agent **不跑 `collect.js`**，而是自己用 WebFetch 抓 SocialBeta 8 入口 + 游民星空搜索（all+shouyou）+ 游研社上新 + 新创华「品牌授权」（**遍历 15 个 IP × 2 tab × 3 页**），再用 WebSearch 兜底，再调 `exec_sql` 写库。搜索兜底**核心是品类词扫描、不靠枚举 IP 名单**：①**动态时间扫**（治本主力，用 freshness=d1/d2 搜「联名 官宣」「国漫 联名」「日漫 联名」「动漫 周边 上新」等品类词，扫最近 1~2 天所有新联名，清单外的新 IP/品牌自动浮出）；②头部 IP/品牌必搜（兜底，防品类词漏掉的跨品类联名：宝可梦/三丽鸥/chiikawa/海绵宝宝/泡泡玛特/原神/鸣潮 + 国漫一人之下/非人哉/时光代理人/天官赐福/狐妖小红娘/魔道祖师/斩神 + 茶饮餐饮品牌星巴克/瑞幸/库迪/喜茶/奈雪/蜜雪/霸王茶姬/MANNER/肯德基/麦当劳）。**教训**：曾漏过"星巴克×宝可梦"、柯南和国漫——根因是"靠枚举 IP 名单 + 随机挑词"，所以现在改成品类词扫描为主、名单只是兜底，且新创华遍历 IP 覆盖了日漫。改采集逻辑时，**两处要同步**：`collect.js`/`sources.json`（本地脚本）和自动化的 prompt（定时任务）。
- **以下 ①~⑬ 口径均已同步到自动化 prompt**：
  - **2026-12-03 升级口径**：①传闻词 + 评论噪声两层剔除（约定 2）；②写库带新列 `start_date/end_date/date_source/phase/brand_track/fingerprint/also_urls/also_sources`（活动期只认标题明写日期，约定 3）；③时效放行活动未结束/未开始条目；④跨源同标题合并挂 also_*；⑤单源失败不拖垮整轮；⑥缺开售日条目抓原文正文补抽活动期（容器选择器与上下文词见约定 19，正文在售措辞→官宣日下界）。
- **2026-12-05 追加同步口径**：⑦日期格式容错（空格/括号/活动动词）+ 模糊日期推断（X月底→月末/X月初→1日/X月中旬→15日/X月下旬→20日，date_source 标「标题模糊日期推断」，「初」排除初音未来、后跟闭店动词不推断）；⑧纯预告（upcoming 且无活动期）发文窗口收紧 30 天（`UPCOMING_NO_DATE_DAYS`），其余仍 90 天，且在正文补抽之后判定。信源层预告缺口见约定 20（①已做、②受阻）。
- **2026-12-06 追加同步口径**：⑨季节定向扫描补未来预告：WebSearch 用与 sources.json `so-news` 相同的 keywords，freshness=d7；注意多词 AND 语义会漏「官宣联动」类，单词扫描为主；结果同走传闻/噪声/时效过滤与指纹合并。⑩指纹与拆分打磨：fingerprint 品牌+IP 排序拼接、无开始日退 `bi:pair|发文年月`（约定 14）；split 无 × 标题「A与B联名…」按 与/和 再切一次（词典跨度内不切，防误伤"光与夜之恋"）、brand 尾巴去官宣动词（小米官宣→小米）、中文口号前缀+空格剥离（整合会员体系 东航→东航）。
- **2026-12-08 追加同步口径（已同步进 `cloud-automation-prompt.md` / `cloud-automation-prompt-short.md`，但云端定时任务的提示词要手动贴过去）**：⑨'季节定向扫关键词换成实测有效词：联名 / 联名 预售 / 联名 礼盒 / 联名 首发 / 联名 周边 / 联名 限定 / 联名 上新 + 圣诞 联名 / 跨年 联名；「联动 官宣」「联动 定档」「联名 定档」「联名 官宣」实测 0 产出已弃用。⑪新创华 brand/ip 方向以频道 IP 为准（约定 13）：标题里出现频道 IP 名时 ip 必须是它、另一侧当 brand，另一侧只是「款/礼盒/周边」等产品后缀则视为无品牌方。⑫INSERT 列必须带 `collab_type`（brand+ip 都有 → 'collab'；只有 ip、brand 空 → 'licensing'）——此前 prompt 漏写这列，库里全 NULL、前端「授权动态」标签全丢。⑬INSERT 列必须带 `image_url`，并按 prompt 里新增的「封面图 image_url」整节抓图（固定信源选择器 + 游民星空重定向页跟进 data-link + 门户 og:image/白名单/排除微博微信图；抓不到写 NULL、绝不编造）——**此前两份 prompt 文件里一条 image_url 规则都没有**，每天新增的条目全无封面。

- **2026-12-09 追加同步口径（已同步进两份 prompt 文件，云端定时任务要手动重贴）**：⑭**新增第 5 路「盘点文 digest」采集**（见第六章 digest 类型与约定 30）：账号页自动发现期次、只取「联名」小节、三种期次形态、序号连续性定边界、整段纯文本、按首个 `｜` 切、pair 必须含连接符、url 用 `文章URL#d序号`、活动期从描述抽、region 看标题+描述。⑮**地区判定先抹产地修饰语**（「韩国设计师品牌」「全球总部旗舰店」是来源不是市场），`OVERSEAS_RE` 补新加坡/马来西亚/泰国/越南等。⑯trusted 源清单加上「餐宝典盘点文的联名小节」。
- **写库脚本口径同步（2026-12-09 修）**：`seed-v2-backfill.js` / `seed-v3-backfill.js` 的 fingerprint 副本漏了 B1 的别名归一（`canonicalBrand/canonicalIp`），已补齐——约定 14 要求三处同步，漏了会让「EVA×麦当劳」与「新世纪福音战士×麦当劳」算出不同指纹。`seed-v2-backfill.js` 的 INSERT 列清单还**漏了 `collab_type` 与 `image_url`**（第七章 ⑫⑬ 要求必写），已补；用它生成 SQL 前注意这两列以前是缺的。

## 八、发布

- 网页改完后重新发布：`workbuddy_sites_deploy`，参数 `appId: wbapp_xJcfplAzA3ksc3kOcjhCiz`、`directory: <项目路径>`、`domainPrefix: lianming`、`language: static`。**index.html 与 assets/ 一起发**（逻辑/样式已拆出 assets，只发 index.html 会 404）。
- 数据是网页端动态读云数据库的，**改数据不用重新发布**，刷新网页即可；只有改 `index.html`/`assets/` 才需要重新发布。
- 项目根有 `.wbapp_xJcfplAzA3ksc3kOcjhCiz.genie` 标记文件，**不要删除**（内部应用追踪用）。
- **云侧待办状态**：①2026-12-03 挂起的 4 件待办已于 2026-12-05 全部执行完毕（迁移建表+回填 fingerprint/start_date、采集写库 114 条新 url、重新发布网页链接不变、同步自动化 prompt ⑦⑧）；②2026-12-06 远程 31496e4 新增「360资讯定向扫描 + 指纹/拆分打磨」，其云侧待办（同步 prompt ⑨⑩ + 360 新数据写库 11 条）也于 2026-12-06 完成。③**2026-12-08 挂起 4 件，详见仓库根目录 `CLOUD-TODO.md`（SQL 全文内嵌，因为 `data/` 被 gitignore 同步不过去）**：回灌封面图 39+3 条、清 2 条噪声条目、重贴两份自动化 prompt、重新发布网页。

## 九、写代码约定

- ESM（`package.json` 已 `"type": "module"`），Node 22 原生 fetch + cheerio，无构建步骤。
- 简单方案优先：本项目规模小，能用 30 行 cheerio 解决的问题不要上框架/依赖。
- 改动采集、分类、时效逻辑后，**跑一次 `npm run collect` 实抓验证**，看结果是否符合预期；改 Guide 前端后用开发服务的 `/guide/` 实测，旧管理页单独访问 `/legacy/index.html?preview=1`。
- **改任何过滤规则（`isCollab`/`isRumor`/`isNoise`/`isNewsStory`/`verify.js`/`split.js` 的实体质量闸）之前先跑 `npm test`**（`node test/run.mjs`，46 条 fixtures，报误杀/漏放）。这是「不来回补词」的关键：不再靠线上肉眼看到噪声再补黑名单，新增用例往 `test/fixtures.json` 加一条、跑 `node test/refresh-fixtures.mjs` 抓正文。详见约定 27。
- 前端交互改动要真点一遍：抽屉内收藏/提醒/补全、弹窗输入、视图保存这几个路径曾整体失效（约定 15），只看不点发现不了。
- 不要提交 `.env`、密钥；publishableKey 是公开的（网页里就有），不算密钥。
