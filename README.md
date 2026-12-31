# 联名速递（lianming-hot）

联名速递收集品牌与 IP 合作，保留公开依据，提供活动日历和商品攻略。核心使用 Node 24，WorkBuddy 负责当前站点托管、云数据存储和定时启动。

**在本机独立运行**　首次安装依赖用 `npm ci`。运行 `npm run daily:local` 读取公开来源并保存经核实的本地记录，默认不调用模型。要保留原 ID 和撤回状态，可先按[独立日采手册](pilot/DAILY.md)导入完整快照。运行 `npm run preview:snapshot` 查看本地站点，首次缺少静态包先按下文安装 FFmpeg 并一键打包。

[网站打包与上线](#guide-20-日常打包与上线) · [独立日采与审核](pilot/DAILY.md) · [接入当前定时任务](#workbuddy-日采接入-deepseek)

[独立攻略补全实施与验收清单](pilot/GUIDE-BACKFILL.md)记录 DeepSeek 后续定位、逐步交付物和测试结果。该计划与现行日采分开维护，尚未启用新的定时任务。

[智能采集 PRD · 公开来源与分工](pilot/COLLECTION-PRD.md#公开来源与分工) · [当前批次与独立验收](pilot/COLLECTION-ACCEPTANCE.md#51-b3-与-b4-交接) · [本机前置识别现状](pilot/DAILY.md#可选的前置识别b3)。开发目标、当前实现和线上启用状态分别核对。

## Guide 2.0 日常打包与上线

**平时只需双击 [一键打包.cmd](一键打包.cmd)，成功后把记事本里的全文发给 WorkBuddy。** 适用于页面、日历、封面和静态攻略更新。打包只在本地运行，不会自动上线、采集、调用付费模型、写库或改定时任务。

### 1. 本地打包

本机需有 Node.js 24、项目依赖和支持 `libwebp` 的 FFmpeg（命令行可运行 `ffmpeg`）。图片在打包时转成 WebP，保留透明底和原始素材。正式包只有两个入口和一套 `static/` 资源。旧管理站已废弃，仅保留本地开发源码。

1. 保存修改，双击项目根目录的 `一键打包.cmd`。脚本会依次执行 `npm test`、`npm run release:build`、`npm run release:check`，最后按正式预览的规则逐个检查文件。
2. 看到 **「打包成功，尚未上线」** 后，核对窗口里的版本号、正式包路径和文件数。记事本会自动打开 [本次发版提示词](data/releases/workbuddy-publish.txt)。版本、大小和文件数以最后的正式包为准。
3. 如果提示失败或窗口意外关闭，**不要发布**。构建阶段就会更新 `latest.json`，它不能单独证明校验成功。修复后重新打包。

已经打开终端时，在项目根目录运行 `npm run release:pack` 效果相同，完成后自行打开提示词文件。PowerShell 也可以运行 `.\一键打包.cmd --no-pause`，跳过记事本和按键等待。

### 2. 预览正式包（可选）

在项目根目录运行 `npm run preview:release`，打开 [首页](http://127.0.0.1:8323/)、[日历](http://127.0.0.1:8323/?calendar=2026-12-18) 和 [兼容入口](http://127.0.0.1:8323/guide/)。预览只读公开云数据。服务启动时会锁定版本，每次重新打包后先在旧窗口按 `Ctrl+C`，再启动预览。

### 3. 交给 WorkBuddy 发布

在能访问本项目目录的 WorkBuddy 会话中，发送「请读取并执行本项目 `data/releases/workbuddy-publish.txt`，按文件要求回报结果。」也可粘贴文件全文。文件开头会自动填写本次版本、路径和文件数。不要复制上一次聊天里的旧指令。发布前如有新修改，重新打包并使用新文件。

下面是脚本读取的通用提示词。维护时保留紧邻代码块的 `workbuddy-publish` 标记和 `text` 格式。手动复制时，请连同成功窗口里的项目目录、指定版本、文件数和正式包目录一起发送。

<!-- workbuddy-publish -->
```text
请发布指定的「联名速递 Guide 2.0」静态包。原应用 wbapp_xJcfplAzA3ksc3kOcjhCiz，原域名 https://lianming.app.workbuddy.host 。保留原应用和云服务，不改库、权限、采集或定时任务，不调用付费模型。

1. 核对目标和 data/releases/latest.json 的 revision，逐文件核对 live/ 路径、数量和 SHA-256。发现多余文件、链接跳转、读不到或不符就停止，不重打包。先在非公开位置备份线上静态站并确认能恢复。
2. 优先原址更新。若空间不足或旧文件无法清理，可用有权限的独立空白静态站和新网址，沿用原云数据和同等访问限制。不得删除原应用或放宽权限。新址验收前保留原站。需额外授权、付费或无法隔离时先报告。
3. 只传指定 live/ 内的文件到站点根，保留相对路径。首次迁移或平台仅支持全量时传完整小包。支持增量覆盖且已逐文件验证线上基线清单时，可用 node src/release-delta.js 线上版本号 本次版本号 列出变化文件。先更新 static/ 再切换两个入口。不要上传项目、父目录、备份或清单。
4. 从线上回读全部文件比对 SHA-256，验证 /、/guide/、分享入口、云数据、搜索、日历、详情、WebP、关注和心愿单，检查权限、缓存和资源错误。换域名须实测跨域读取并提醒本地收藏不自动迁移。失败时停止清理，原址恢复备份并复核，新址保留原服务。
5. 验收通过后清理废弃静态资源。先核对 workbuddy-retired.json 摘要及 revision，仅处理原站和更新目标中清单列出的普通文件，逐项确认路径在站点内、无链接跳转、不属于当前生效版本且线上 SHA-256 命中候选值。只删符合条件的文件及已空的旧资源目录，禁止整站清空。换址时仍被原站引用的文件须先由平台停用旧静态站且确认不影响云服务。权限不足或无法核对的项保留并报告。
6. 复查两入口和云数据，确认 /legacy/、旧资源直链与目录列表不可访问。回复可用域名、版本、校验通过数/总数、验收结果、已清理文件数和空间、残留和原因。无法核实的磁盘配额、清空发布或自动回收能力请列为平台待确认。不要公开分享码。
```

### 4. 验收和常见问题

收到回执后，对照打包窗口的版本和文件数，打开验收通过的分享链接复查本次改动。只有静态文件随这次发布更新。云数据、日采任务和模型配置分别维护，详见 [上线与回退手册](guide/RELEASE.md) 和 [日采说明](pilot/README.md)。

| 遇到的情况 | 处理方法 |
|---|---|
| 新电脑、缺少 npm 或依赖 | 安装 Node.js 24，在项目根目录运行一次 `npm ci`。依赖锁文件变化后也要重装。 |
| 提示发布图片转换失败 | 检查 `ffmpeg -encoders` 能否找到 `libwebp`，再核对报错的原图。 |
| 提示缺少快照、计划或基线不匹配 | `data/` 不随 Git 同步。从可信备份恢复同一批的 `data/cloud-snapshot.json`、`data/migration/latest.json` 和清单中 `dir` 对应的 `data/migration/<dir>/plan.json`。不要只刷新其中一份。需要重新制作整套资料时按上线手册操作。 |
| 预览还是旧版或提示端口 8323 被占用 | 停止之前的预览服务，重新运行 `npm run preview:release` 并刷新页面。 |
| WorkBuddy 读不到本地路径 | 在 WorkBuddy 中打开同一项目目录，再发送本次指令。不要把项目根目录当作待发布文件夹。 |

## WorkBuddy 执行机配置清单

在 **WorkBuddy 定时任务实际使用的项目目录** 中核对 `pilot/local/deepseek.json`。Git 忽略此文件，拉取代码不会更新它。只补缺少的入口，保留已有信源、预算和其他设置，不要用[配置示例](pilot/DAILY.md)覆盖整份文件。

- [ ] **P0-2.1 · SocialBeta 消费场景**　确认 `recognition.titles` 和 `recognition.bodies` 两个数组都包含 `socialbeta-scenes`。
- [ ] **P0-2.2 · 品牌公开动态**　同上两个数组都包含 `brand-posts`。该入口每天可见上千条账号列表、本批只核读数十条原文，接通后单日调用量会上升；先用 `--max-calls` 小跑一批，核对 `recognition.json` 里已读原文的账号帖确实进入正文识别。
- [ ] **P0 微博指定账号原帖（2026-12-31）**　同上两个数组都包含 `weibo-account`。指定账号已扩到 50 个（`brand-posts.accounts`，`freshnessDays=7`、`maxPostReads=200`）：列表按统一近 7 日窗口登记全部有效行，编号先到微博主帖核读（`weibo-account` 入口），新浪详情页作补充证据。已核原帖跳过标题模型直接正文识别；弱信号列表行不占付费额度。核读与统计对账看 `discovery.json` 里 brand-posts 的 `weibo` 字段（verified/failed/restricted/sinaDetail/sinaFailed/unconfigured）与逐账号 `accounts[].listed/earliest`（首屏有内容不等于覆盖完整 7 天）。执行机 `pilot/local/deepseek.json` 若只列了 `brand-posts`，需补上 `weibo-account`，否则独立核读的原帖全部落为「来源未适配」。
- [ ] **P0-1.1、P0-1.2 · 微博与微信外链跟读**　核对两个数组中的 `linked-weibo` 和 `linked-weixin`。这两个派生入口不传给 `--sources`。对照 `titles.json` 的 `via`、可选的 `alias` 和 `recognition.json` 的 `summary.bySource` 核实跟读结果。独立发现按[PRD 第十节](pilot/AUTO-INTAKE-PRD.md#十怎样接入日采并验证效果)另验。
- [ ] **Node 24 启动路径**　`workbuddy-daily.cmd` 首选 `D:\Program Files\nodejs\node.exe`。该路径不存在时依次回退到环境变量 `LM_NODE24`、`NVM_SYMLINK` 和 `NVM_HOME` 下的 `v24*`，仍强制主版本 24。nvm 管理 Node 的机器（本机 Node 24 在 `D:\Program Files\nvm\v24.16.0`）靠回退生效；换机后跑一次 `workbuddy-daily.cmd --check`，确认输出 `calls: 0`、`cloudWrites: 0`。
- [ ] **验证生效**　查看下一次正常日采的 `pilot/local/daily/<批次号>/recognition.json`。只对本轮计划启用的入口检查 `summary.unwired`，再用该入口独有且需要读正文的稿件核对标题和正文的识别或缓存命中记录。当批没有合适稿件时，标记为“配置已核对，运行待验证”。

**P0-2.3 暂缓。** 360 资讯仅作低优先级补漏，保留 `so-news` 现有配置。普通搜索和定向补搜共用开关，不为补搜扩大识别范围。`summary.unwired` 中的暂缓项无需补开，不影响微信、微博验收。

## WorkBuddy 日采接入 DeepSeek

> B9 使用 [一次性接入手册](pilot/B9-WORKBUDDY.md) 和 [新版日采正文](pilot/WORKBUDDY-B9-DAILY.txt)。以下为旧版对照，禁止用它替换 B9 任务。

唯一日采任务为 `5095a1e4-e5e8-44d7-a440-0f991cb59eb4`，北京时间每日 21:00。运行时保持本机和调度器可用。ACTIVE 只表示调度已启用，任务正文若为「只读试跑」，每天只生成计划，云库不会新增。静态发布和本地文件更新都不会改动已保存的任务。

- [只读试跑](pilot/WORKBUDDY-TRIAL.md)用于手动验证。确认授权基础新增并验证写入条件后，可将下一句交给 WorkBuddy 切换到[正式任务正文](pilot/WORKBUDDY-ACTIVE.md)。
  > 请按 pilot/WORKBUDDY-PATCH.md 备份原任务，保留原 ID，用 pilot/WORKBUDDY-ACTIVE.md 全文替换任务正文，回读核对 21:00、基础新增、模型关闭和正文摘要，只有我明确要求立即执行时才跑新批次。
- 正式任务只执行程序审核通过的基础新增。已核一手公告或符合[转述核验条件](pilot/DAILY.md#免费路径自动核实的范围)的官宣报道可以入选。无合格记录就不写，攻略与日历扩展另审。仓库任务模板中的 DeepSeek 默认关闭，开启需单独授权。模板的 `--live` 只处理规划后的攻略，未包含首次规划前的 `--recognize`。
- 验收看 `base-check.json`。`actual.inserted` 是回读确认的新增数，`latest` 和 `actual.featured` 分别是其中可进入最新和推荐的条数。两者按当前站点规则计算，实际排序随用户偏好和图片加载情况变化。
- 所有 DeepSeek 入口按北京时间每个自然日合计最多 1 元，未结算停止付费。估算、预留和实扣分别核对。日常运行和回退见[独立日采](pilot/DAILY.md)、[管理端说明](pilot/WORKBUDDY-DAILY.md)及[扩展审核](pilot/DELIVERY.md)。

## 核心特点

以下关键词、指纹和词表规则描述旧版 `npm run collect`。智能采集由 DeepSeek 理解公开文本，程序核对来源与证据。旧版标题关键词不能作为前置识别门槛，已核一手合作不要求先公布商品或价格。

- **只收官方已确认**：标题须含「× / 联名 / 联动 / 携手 / 周边」，剔除「传闻 / 网传 / 或将 / 疑似 / 据传 / 爆料」等未定内容，另剔除评论 / 盘点 / 八卦 / 闭店新闻类噪声文
- **时效看活动期，不只看发文日**：采集层 90 天发文窗口，但活动未结束 / 尚未开始的条目一律放行；展示层默认「活动期相交」窗口（可切近 7 / 30 / 90 天官宣 / 全部）
- **事件驱动、不写死 IP 名单**：新游戏、新动漫 IP 自动进来
- **跨源去重**：url 去重之外按指纹（品牌+IP+开始日；无开始日退品牌+IP+发文年月；再缺退归一化标题）合并同一联名的多家报道，保留溯源
- **brand/ip 方向查表不猜**：IP 词表与品牌词表分开（`src/dicts.js`），只有「左侧命中 IP 表 + 右侧命中品牌表」这种角色冲突才调换方向；缩写别名（柯南→名侦探柯南、EVA→新世纪福音战士）统一归一

## 本地采集与 Guide 2.0 预览

使用 **Node.js 24**。以下操作用于采集和开发调试，日常发版可跳过。旧版 `npm run collect` 仍联网采集，采集后只离线复核，不自动调用付费模型。

```bash
npm ci

# 1) 采集：抓取信源 → 过滤 / 去重 / 打标 → 写 data/lianming.json + coverage.json
npm run collect

# 2) 仅在使用旧版管理页时生成预览数据
node src/make-preview.js

# 3) 起本地预览服务（127.0.0.1:8321，PORT 环境变量可改端口）
npm run preview

# 4) 未知 IP / 品牌候选（不写词表，只出 data/candidates.json + .md 供人工确认）
npm run candidates            # 可加 -- --min=2 --top=20；--strict 恢复「含已知实体直接丢」的旧口径
```

服务启动后打开 [Guide 2.0](http://127.0.0.1:8321/guide/)。根地址、旧书签 `/index.html?preview=1` 和 `?cloud=1` 均与正式站共用公开只读数据和推荐规则。浏览器收藏、关注和个性化顺序可能不同。仅在调试采集结果时使用 [本地采集预览](http://127.0.0.1:8321/guide/?local=1)。修改预览服务后需要重启服务。

旧版五视图保留在 [旧管理页](http://127.0.0.1:8321/legacy/index.html?preview=1)。双击仓库根目录的 `index.html` 也只会打开旧版。

旧版管理页预览数据说明：

- `assets/preview-data.js` 含本地采集结果和待审线索，Git 忽略此文件，正式包也会排除它。新检出项目或更新采集结果后，如需旧管理页预览，在有 `data/lianming.json` 时运行 `node src/make-preview.js`。
- 旧管理页在 `file://`、网址带 `?preview=1` 或云 SDK 缺失时使用预览数据。Guide 2.0 默认读取公开云数据。
- 判断「漏没漏」看 `data/coverage.json`（各源 raw/kept、过滤计数、缺字段统计）和网页采集台，别靠感觉

## 架构

```
手动运行或调度器调用 pilot/daily.mjs
        ▼
sources.json → 单篇公开正文 → 核实双方、官宣与活动市场 → 查重和分级
        ▼
封面实测、商品审核、独立日历 → 主表与扩展各自审批
        ▼
本地 JSON 或受信存储端应用计划 → 回执和展示核对 → Guide 2.0
```

## 信源

| 信源 | 说明 |
|---|---|
| SocialBeta 8 入口 | 案例总索引 + 7 标签（跨界联名 / 联名产品 / IP联名 / 游戏IP / 动漫IP / 品牌周边 / 跨界营销），主力 |
| 游民星空搜索 | 游戏联名，all + shouyou 双频道（只搜手游会漏网游 / 单机 / 硬件联名） |
| 游研社「游研上新」 | IP 授权 / 官方周边上新（补充，低频） |
| 新创华「品牌授权」 | 日漫授权动态，遍历 15 个 IP × 国内海外 × 3 页（柯南 / EVA / 初音未来 / 奥特曼 / 假面骑士 / 哥斯拉 等） |
| 搜索兜底 | 品类词扫描（「国漫 联名」「日漫 联名」「动漫 周边 上新」等）+ 动态时间扫，不依赖枚举 IP 名单 |
| 360资讯·定向扫描 | 本地 search 型源：品类词 + 季节词（圣诞/跨年/春节）扫近 7 天资讯，补未来联名预告；时效靠客户端时间戳硬过滤 |

固定源配置在 `sources.json`，加信源只改配置不改代码（新信源类型才需要加 parse 函数）。

## 目录结构

```
lianming-hot/
├── 一键打包.cmd            # Windows 双击打包，成功后打开本次发版提示词
├── guide/                 # Guide 2.0 页面、资源和上线手册
├── index.html             # 旧版管理页（五视图容器）
├── assets/
│   ├── app.js             # 前端逻辑（全量拉取 + 客户端筛选/排序/搜索/收藏/日历/采集台）
│   ├── app.css            # 样式（含响应式）
│   └── preview-data.js    # 本地预览数据（make-preview.js 生成）
├── sources.json           # 信源配置
├── db/migration.sql       # collabs 表升级 DDL + 回填（云侧执行，见下）
├── data/                  # 采集输出（gitignore）：lianming.json / coverage.json / period-cache.json
└── src/
    ├── pack-release.js    # 本地测试、构建、校验、生成 WorkBuddy 提示词
    ├── release.js         # 生成单份 Guide 2.0 正式包，两个入口共用 static/
    ├── collect.js         # 采集脚本（抓取 + 过滤 + 去重 + enrich + 正文补抽）
    ├── dicts.js           # 词表：IP 表 / 品牌表 / 角色不明 + 缩写别名（方向判定查表用）
    ├── split.js           # brand / ip_name 拆分（《》>英文>词典>动词切分 + 方向查表校正）
    ├── candidates.js      # 未知 IP / 品牌候选探测（npm run candidates，只提示不写词表）
    ├── categorize.js      # 10 类 IP 分类 + 品牌赛道（只打标，不决定采集范围）
    ├── period.js          # 活动期抽取（标题 / 正文两层，只认明写日期）+ 阶段推断
    ├── make-preview.js    # 采集结果 → 预览数据
    └── serve.js           # 本地静态预览服务（npm run preview）
```

## 技术栈

- Node.js 24（原生 fetch + cheerio）、ESM（`"type": "module"`）
- WorkBuddy Cloud：云数据库 `collabs` 表 + 静态网页发布 + 每日定时自动化

## 云侧操作（需在 WorkBuddy 会话执行）

静态站点按本文开头的步骤更新，正式包只用 `live/`。只修改云端数据时无需重新发布网页。涉及数据迁移、回退或日采任务切换时，单独按 [Guide 2.0 上线与回退手册](guide/RELEASE.md) 操作。

## 约定

- **不写死 IP 名单**：信源按「联名事件」收录，新 IP 自动进来；词典只用于打标
- **去重**：`ON CONFLICT (url) DO NOTHING`（url UNIQUE）+ 指纹部分唯一索引跨源合并
- **日期不猜**　正式日采仅采信明确的一手活动日期。旧版抽取器留下的报道日推断、月底及旬等近似时间不能直接成为确定日历。
- **预告不堆积**：纯预告（upcoming 且无活动期）发文窗口收紧到 30 天，其余 90 天；活动未结束 / 尚未开始的条目一律放行
- **海外分区**：`region` 字段；新创华由 tab 决定（1=cn、2=overseas），已知海外活动即使标题没写地区也手动标 overseas
- 更完整的踩坑约定（前端 data-on/data-open、窄屏 sticky、相对日期解析等）见 [AGENTS.md](AGENTS.md) 第五章
