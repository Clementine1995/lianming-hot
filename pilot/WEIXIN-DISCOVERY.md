# P0-1.2 微信公众号公开原文独立发现 · 交付报告

2026-12-30 · 分支 `codex/recall-first` · 直接在 `F:\codex-project\lianming-hot` 开发
新增模块 `pilot/weixin-discovery.mjs`，专项测试 `pilot/tests/weixin-discovery.test.mjs`。
**未修改任何公共文件**（`pilot/discover.mjs`、`pilot/platform-posts.mjs`、`pilot/recognition.mjs`、`pilot/admission.mjs`、`sources.json` 均原样，`git diff` 为空）。
本机 Node 24 真实联网实测：无 cookie、无 referer、不登录、不绕过访问限制、不调付费模型、不访问云库、不改定时任务。

## 一、实际验证过的发现入口

| 候选入口 | 实测结果 | 是否采用 |
| --- | --- | --- |
| **CLE 中国授权展·行业资讯目录** `chinalicensingexpo.com/cn/media_center/news?page=N` | 200；列表锚点直接就是 `mp.weixin.qq.com/s/<短编号>` 原文直链，第 1/2/3 页分别 19/17/13 条，第 4 页 0 条（翻到空即停） | **✓ 唯一可用的匿名主力** |
| CLE 站内搜索 `cn/media_center?keyword=联名` | 200，但返回通用列表，0 条原文直链（关键词未在服务端生效）；`cn/search?keyword=` 直接 302 | ✗ |
| CLE 站内详情页 `cn/media_center/<id>` | 200，但 `.content` 正文只有 ~84 字摘要，公众号链接全在 `.recom`（推荐阅读 4 条）与 `.next`（下一篇 1 条），与列表页完全重复，实测 0 新增 | 能力保留，该目录设 `detail:0` |
| 360 搜索 `site:mp.weixin.qq.com 联名` / `… 瑞幸联名` | 200、408–438 KB 结果页，**页面内 0 条 mp.weixin 链接**（短链长链都没有，只有 `so.com/link?` 跳转壳） | ✗ |
| 必应 `cn.bing.com/search?q=site:mp.weixin.qq.com 联名` | 200、102 KB，0 条；`data-mdurl` 也没有 | ✗ |
| 搜狗微信 `weixin.sogou.com/weixin?type=2&query=联名` | 200 但响应 0 字节空壳 | ✗ |
| DuckDuckGo `site:` | fetch failed（不可达） | ✗ |
| 公众号账号主页 `mp.weixin.qq.com/mp/profile_ext?action=home&__biz=…` | 200「验证」页，访客墙 | ✗ |
| 品牌官网新闻室 `mcdonalds.com.cn` / 瑞幸 / 肯德基 | 403 / fetch failed / 404 | ✗ |
| 三文娱 `sanwen.net` | 520 | ✗ |
| 中外玩具网 `cwtoy.com` | 200 但 114 字节空壳 | ✗ |
| CBNData `cbndata.com` | 200、66 KB，0 条公众号直链 | ✗ |
| 品牌星球 / 玩世代 / 雷报 / 胖鲸 / TopDigital / 中国玩协 | 301 / fetch failed / 仅 HTTP | ✗ |
| 其它行业站 IP365X、sfi-sh、阅文、prnasia、anyknew、pedaily、ebrun | 列表页与详情页均 0 条公众号直链（anyknew 搜索 302） | ✗ |
| 公众号文章镜像 `wxnmh.com`（首页/账号页/搜索） | fetch failed | ✗ |
| 原文页内的「话题合集」`appmsgalbum` 链接 | 抽样 4 篇真实原文，页面 0 条合集链接，无法匿名验证该路线 | ✗（未能验证） |

**结论**：匿名、可持续、零成本的入口只有「公开跨品牌目录页」这一类。关键词搜索必须有授权或付费接口（搜狗微信接口、新榜、西瓜数据一类），本轮不越权、不自建爬墙。

## 二、采用的方式与三种模式的落地

- **目录模式（已接通）**：`origins[].list(page)` 逐页读列表 → 抽公众号原文直链；可选 `detail` 补读站内详情页正文里引用的原文（按容器分 `body` / `recom` / `next` 标注来源区块，推荐阅读不冒充正文引用；页脚平台链接不采信）。
- **泛词 / 品类模式（已接通，用于标注与排序）**：`genericTerms` + `categoryTerms` 命中写进候选的 `matched`，只作排序与人工盘点线索，**不作为淘汰条件**——标题完全没有「联名」字样的原文同样入库待识别。
- **动态定向模式（已接通，词来自已有数据）**：`dynamicTerms()` 从 `data/lianming.json` 的 `brand` / `ip_name` 取近 45 天活跃实体（也支持未来开售的 `start_date`），过 `split.js` 的 `isEntityLike` 实体名闸，不写任何品牌或 IP 名单。
- **搜索模式（配置项已就绪，无可用入口故未启用）**：`origins[]` 支持 `search(term,page)` + `searchPages` + `maxTerms`，`planPages()` 会把动态词排在泛词前面逐词取页。将来接入授权接口只需加一个配置对象，不改代码。
- 没有新增信源额度、没有评分体系、没有新的调度层；解析、身份、准入、去重全部复用现有 `platform-posts.mjs` / `discover.mjs` / `recognition.mjs`，本模块一行识别逻辑都没重写。

## 三、真实发现样例（全部实测回读，非模拟）

一轮发现 `{listings:3, searches:0, details:0, direct:49, relinked:0, repeat:2, declined:0}` → 49 条去重候选。核读全部 49 条：

| 发布日期 | 标题 | 账号 | 发现路径 |
| --- | --- | --- | --- |
| 2026-12-28 | 经典IP品牌如何留住年轻人？NBC环球徐迅光谈经典与创新的平衡之道 | CLE中国授权展 `gh_343ef7fa4376` | `…/news?page=1#listing` |
| 2026-12-25 | 霸王茶姬X史努比、罗意威X圣诞夜惊魂、脆升升X Pingu……圣诞联名都有哪些新玩法 | 同上 | `…/news?page=1#listing` |
| 2026-12-11 | 52TOYSx小羊肖恩、周大生x小羊波德莱尔、喜隆多x喜羊羊与灰太狼 | 同上 | `…/news?page=1#listing` |
| 2026-11-09 | 三只松鼠x阴阳师、库迪咖啡x无畏契约、老庙黄金x罗小黑战记 | 同上 | `…/news?page=2#listing` |
| 2026-09-09 | IP×食品｜当经典零食遇上超级IP，这些联名案例把「好吃」玩出了新高度 | 同上 | `…/news?page=3#listing` |

每条都带回 `msgId`（如 `2649878352-1`）、`accountBiz`、`postId(sn)`、`bodyDigest`，即账号、图文编号、正文版本三者齐备，可直接进现有链路。

## 四、品牌一手 vs 行业媒体（分开说明）

- 49 条可读原文**全部属于同一个行业账号**「CLE中国授权展」（`gh_343ef7fa4376`）：**0 条品牌一手**。
- 形态标注：`industry-roundup` 30 条（多组品牌×IP 配对的盘点）、`single-topic` 19 条。按项目口径，行业账号的盘点文**不能当作品牌官宣**，只作为线索与后续原链读取的入口。
- 也就是说：P0-1.2 的目标「SocialBeta／NOWRE 没报道时也能发现联名」**只达成了一半**——能稳定发现行业媒体已收录的公众号原文，**发现不到未被报道的品牌一手官宣**。根因是品牌一手号的新文章没有匿名可检索入口（见第一节搜索行），不是代码缺失。要补齐需要一次授权或付费决定：搜狗微信接口 / 新榜 / 西瓜数据 / 品牌方 RSS 桥，任选其一登记为 `search` 型入口即可接通。

## 五、剩余限制

1. **单目录依赖**：目前只有一个已验证目录。同层目录追加走私有配置 `pilot/local/weixin-origins.json`（登记的是入口，不是账号白名单）。
2. **目录跨度旧**：列表页含 9 月及更早的条目，本模块不做时效淘汰，仍由下游 `isFresh`／活动期窗口把关。
3. **动态词表脏**：本地 `data/lianming.json` 的 `brand` 字段有脏值（实测生成过 `刚过又来大促`、`歌剧魅影看见`、`上海表复刻沪上旧时光`），目前这些词只用于排序不影响入库；真接搜索接口前要复用识别阶段的实体质量闸。
4. **纯图 / 转载 / 受限**：本轮 49 条全部可读（1 条瞬时失败复测即通），这三种形态在线上没有样本，只由离线 fixture 覆盖状态分支，尚未在真实公众号文章上验证。
5. **不做 OCR**：图文无法识别的条目保留 URL 与线索，留给后续图文核验，本轮不展开。
6. **未提交 Git**：本轮按要求不提交，避免混入并行会话改动（工作区另有 P0-1.1 微博发现与文档改动）。

## 六、公共链路接入方案（下一步，一次改完）

1. `pilot/platform-posts.mjs` 的 `entryUrl(via)` 目前只认「已适配稿件地址」和「已核账号帖」，**目录页地址被判为非派生入口**，`recognition.mjs` 的 `adapted()` 会把线索丢掉。接入点就是这一行：让登记在 `weixin-discovery.mjs` 的 `origins`（及私有追加文件）里的目录页成立——**按 `entry` 记录采信，不是把域名放开给任意页面**。
2. `pilot/discover.mjs` 把 `asTitles(candidate)` 产出的线索行并入 `titles`（字段已对齐：`sourceId:'linked-weixin'`、`url`、`via`、`title`、`titleOrigin:'目录锚文本'`、`listedTitle`）。
3. 原链读取与识别不改：`platformProof` 的 gh_／`msg_link`／`biz+mid+idx+sn` 同条绑定、`publisherIdentity` 的身份判定、`bodyDigest` 版本、`summary.duplicates` 一次识别都直接复用；同一条原文被目录与媒体报道同时发现时合并进现有缓存与 `also_*` 溯源。
4. 额度：沿用现有每轮原链读取额度，目录读页是列表级请求（一轮 3 页），不新增调度层，不进 `--sources` 额度表。

## 七、自测

- `node --test pilot/tests/weixin-discovery.test.mjs` → 8 用例全绿（不给文章链接也能发现、路径/入口/hop/slot/查询词留痕、跨页去重保多条路径、正文引用与推荐阅读分开标注、页脚平台链接不算发现、目录不可读记原因、可读/纯图/转载/受限分层与账号与版本、动态词实体闸与窗口、候选转线索行形态与 `platformOf` 契约、`planPages` 逐词翻页）。
- 变异检查 12 条全部有牙（选择器退化、区块不分、关键词变淘汰、重复合并失效、转载/纯图分层失效、实体闸与窗口失效、丢 `via`、忽略搜索模板、搜索页当目录页、丢查询词），跑完源文件字节一致还原。
- 相邻套件 `platform-posts` / `weibo-discovery` / `discover` / `recognition-sources` 共 45 用例全绿；按要求未跑全量（`collection-six` 有 2 条既有失败，与本次无关，已在 HEAD worktree 复核）。

手动复跑：`node pilot/weixin-discovery.mjs --articles=80 --read=8 --json=weixin-discovery-live.json`（结果写私有目录 `pilot/local/`）。
