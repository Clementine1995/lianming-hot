# P0-1.1 微博公开原帖独立发现 · 交付报告

2026-12-30 · 分支 `codex/recall-first` · 直接在 `F:\codex-project\lianming-hot` 开发
新增模块 `pilot/weibo-discovery.mjs`，专项测试 `pilot/tests/weibo-discovery.test.mjs`。
未修改任何公共文件（discover / platform-posts / recognition / admission / collect.js / sources.json 均原样）。

## 一、实际验证过的发现方式及效果

全部用本机 Node 24 真实联网实测（无 cookie、无 referer、桌面 UA，不登录、不调付费模型、不访问云库）。

| 候选入口 | 实测结果 | 是否采用 |
| --- | --- | --- |
| **360 网页搜索** `www.so.com/s?q=site:weibo.com <词>` | 200，结果卡 `h3 a[data-mdurl]` 即微博原帖直链；`p.res-desc` 首行带索引日期 | **✓ 唯一可用主力** |
| 微博搜索 `s.weibo.com/weibo?q=` | 302 → `passport.weibo.com/visitor`，Sina Visitor System 访客墙 | ✗ |
| 微博移动 API `m.weibo.cn/api/container/getIndex` | 302 → `visitor.passport.weibo.cn` 访客墙 | ✗ |
| 微博移动 HTML `m.weibo.cn/search` | 同上访客墙 | ✗ |
| 微博新版 `weibo.com/2/search?q=` | 同上访客墙 | ✗ |
| 搜狗网页 / 搜狗微博垂直 | 网页版跳验证码；`weibo.sogou.com` 连接失败 | ✗ |
| 百度网页 `site:weibo.com` | 跳「安全验证码-独立验证」 | ✗ |
| 新浪搜索 `search.sina.com.cn` | 640 字节 SPA 空壳，无结果 | ✗ |
| 必应 `cn.bing.com/search` | 200 但 fetch 无可用结果卡（疑 JS 渲染/验证），未取到微博帖 | ✗ |
| 360 资讯 `news.so.com/ns` | 200 但不收录微博原帖（0 条 weibo 链接） | ✗ |
| 新浪逐号聚合 `sina.cn/media/<uid>` | 现有 `brand-posts` 已覆盖 11 个固定账号；`/media/` 无跨品牌总目录 | 不属独立发现 |
| 微博开放平台检索 open.weibo.com | 需账号授权与额度，未获授权 | ✗（权限边界） |
| **原帖读取** `weibo.com/2/detail/<编号\|短码>` | 服务端渲染主帖可读，复用 `parseWeibo` 五者同源核验 | **✓ 读取层** |

关键实测结论：
- **360 网页搜索没有可用的时间排序**：`sort=time`、`rank=rank_time` 返回与默认完全一致；页面无时间过滤参数。**时效靠「日期词 + 客户端摘要日筛选」**——把当前月份拼进泛词（如「联名 12月」）能显著把新帖顶上来（实测挖到蜜雪冰城×盗墓笔记官方帖 11-30、瑞幸×原神第二弹 12-15）。
- 结果卡锚点是 `so.com/link?m=…` 跳转包装（裸跟返回 400），**直链在 `data-mdurl` 属性**，无需跟跳转。
- 直链常带 `mod=weibotime / type=comment / type=repost / sudaref` 等展示参数或 `www.weibo.com` 主机；剥参数、归一主机后交 `platformLink` 统一转 `/2/detail/`。账号主页（`/u/`、`/p/`、自定义域名）被 `platformLink` 正确拒收。
- 连续约 20 次 360 网页搜索请求仍返回完整结果（约 270KB），未见限流；但模块仍设词间隔与「空页/验证即停」保护（360 资讯约 10 次即限流，网页搜索阈值未知，保守处理）。

## 二、最终采用的实现方案

`discoverWeibo({names, now, read, maxQueries, maxReads, windowDays, delayMs, onProgress})`：

1. **检索计划** `queryPlan`：日期词泛词（时效最好）→ 泛词 → 品类词 → 动态词，按 query 去重、总量封顶。
   - 泛词/品类词是**事件/品类词**（联名、联名 官宣、茶饮 联名、游戏 联动），不是品牌/IP 名单。
   - 动态词由调用方传入的 `names` 生成（`<名字> 联名`）；`leadNames` 可从本地 `data/lianming.json` 近期行只读提取活跃品牌/IP，**不写词表、不写死名单**。
2. **取结果卡** `parseSearchCards`：`data-mdurl` 直链 + 标题 + 摘要索引日期。
3. **归一去重** `normalizeWeiboUrl`：剥展示参数/碎片、`www→apex`，交 `platformLink` 转 `/2/detail/`；同一原帖被多词命中只留一条、合并全部发现路径 `entries`。
4. **时效分层**：近期摘要日(0) > 无摘要日(1) > 明确过旧(2)。过旧帖记 `stale` 不占核读额度；近期/无日期按 `maxReads` 核读，超额记 `not-read`。
5. **核读原帖**：复用 `publicHtml` 取页 + `parseWeibo` 做「请求编号=主帖编号=账号=时间=正文」同源核验，产出 title/date/account/accountId/postId/certified/body/bodyDigest。
6. **状态区分**：`read`（发现且可读）/ `read-failed`+`access:restricted`（HTTP/访客墙/限流）/ `read-failed`+`access:verify-failed`（编号错配、转发、长文截断等核验拒收）/ `stale` / `not-read`。

设计边界（按要求）：发现阶段只找到并核读原帖，**不签发官宣、不评分、不设信源配额、不加调度/审核**；蓝 V 不是读取条件（实测无蓝 V 主帖照常读）；不因缺联名词/问句/陌生 IP 丢弃线索（内容判定留给下游）；无法确认的字段留空；独立发现**无报道 `via`**。

## 三、实际发现的原帖样例（非给定链接，搜索主动发现）

一次实跑（`--from-data --max-queries 12 --max-reads 8`，动态词自动取自本地近期线索：原神/瑞幸咖啡/影之刃零/盗墓笔记/哈利波特/蜜雪冰城）：
**发现 66 条原帖，核读成功 5，核验拒收 3，过旧 48，未读 10。** 成功样例：

| 发布日 | 账号（蓝V?） | 标题 | 发现入口 | 原帖 |
| --- | --- | --- | --- | --- |
| 2026-12-14 | 手游大叔（无） | 瑞幸咖啡×《原神》联名周边第一弹公开，6款主题杯… | 动态·原神 | weibo.com/2/detail/RvSVO49q7 |
| 2026-12-10 | Salomon萨洛蒙（蓝V） | 联名企划｜Salomon x SOULGOODS 双城赴同程 | 泛词·联名 | weibo.com/2/detail/Rvk78sWow |
| 2026-12-08 | 直播预告推送（无） | 瑷尔博士联名款礼盒10件套首次活动 | 泛词·联名 | weibo.com/2/detail/Rv0uknkL1 |
| 2026-12-08 | M大肉（无） | 阿道夫 哈利波特联名沐浴露500ml | 动态·哈利波特 | weibo.com/2/detail/Rv2KZkk8H |
| 2026-12-08 | 白菜坑（无） | 阿道夫 哈利波特联名沐浴露500ml | 动态·哈利波特 | weibo.com/2/detail/Rv2KMoBXU |

这些账号（Salomon萨洛蒙、手游大叔、直播预告推送、M大肉、白菜坑）**都不在 sources.json 的 11 个固定账号里**，证明能发现未收录品牌；4 个无蓝 V 账号照常读到正文，证明蓝 V 非读取硬条件。完整结果见 `data/weibo-discovery-report.json`（gitignore）。

核验拒收样例（发现成功但现有严格读取器拒收，属"发现≠可读"）：
- `weibo.com/2/detail/5376388627435588`（瑞幸×原神保温杯第二弹 12-15）→「微博帖子编号与发布时间对不上」（显示时间格式边界）。
- `weibo.com/2/detail/Rv0ukfDCu`、`…/RuOSg8qkx` →「卡片正文与主帖记录不一致」（疑转发/长文截断/多卡片）。

## 四、修改文件

仅新增两个文件，未改任何公共文件：
- `pilot/weibo-discovery.mjs`（发现模块 + 手动试跑 CLI）
- `pilot/tests/weibo-discovery.test.mjs`（7 项离线专项测试）

运行产物 `data/weibo-discovery-report.json` 在 gitignore 内。

测试：专项 7/7 通过；全量 `node --test pilot/tests/*.test.mjs` 497 项中 494 过 / 2 败 / 1 跳过，**本模块 7 项在全量里全过**。两项失败均在 `collection-six.test.mjs`（共享管线变更计数 sources 3≠4），经 grep 确认公共代码零引用本模块，属并行会话改动共享链路所致，与本次无关。

## 五、后续统一接入需要做的最小改动

本模块输出已经对齐现有派生入口形态（`sourceId / url / alias / entries / title / date / account / accountId / postId / bodyDigest / public`），接入时：

1. **登记派生入口**：把 `weibo-discovery` 加入执行机 `recognition.titles` 与 `recognition.bodies`（同 `linked-weibo`，只列识别配置、不传 `--sources`、不进 sources.json 的 sources、不设单独额度）。
2. **放宽 adapted 的 via 要求**：`recognition.mjs` 的 `adapted()` 对 `platformIds` 现要求 `entryUrl(row.via)`。独立发现无 `via`，需为 `weibo-discovery` 增加一条「`platformOf(url)` 成立且无 via 也放行」的分支（PRD 第九节「直接发现时允许没有报道 via」）。这是接入的关键一行级改动。
3. **喂入 titles**：把 `discoverWeibo().items` 中 `status==='read'` 的行按 `linkedTitle` 形态 push 进 `titles`，`origin` 保留 `postId/accountId/account/bodyDigest` 与发现路径 `entries`，`via` 留空。读取/识别/准入/去重完全复用现有通路。
4. **官宣身份留给 P0-1.3**：`platformProof` 现要求 `doc.via`，独立发现的一手官宣签发需 P0-1.3 支持无 via 的身份核验（数字账号 ID 命中已核账号，或署名与正文宣布方逐字一致+认证）。本模块不做身份签发。
5. **调度接入点**：在日采发现阶段并行调用 `discoverWeibo`（与媒体栏目、微信独立发现并行），`names` 由本轮线索/近期活跃实体提供；沿用现有总预算与缓存，不新增调度层。

## 六、尚未解决的问题

- **现有严格读取器拒收部分原帖**：转发、长文未展开（「全文」）、多卡片、相对时间格式边界会被 `parseWeibo` 拒收（本次 3/8）。这是 platform-posts.mjs 的保守核验（另一会话负责），发现层只能如实记 `verify-failed`，不能绕过。
- **时效依赖日期词与索引日期**：360 网页搜索无服务端时间排序，默认相关排序旧帖多（本次 66 条里 48 条过旧）。日期词能提升新帖占比但非精确时间过滤；摘要索引日期偶有异常（如某帖显示 2002 年），权威日期仍以 `parseWeibo` 编号还原为准。
- **发现量受引擎收录与排序限制**：冷门品牌/刚官宣且未被搜索引擎收录的帖可能搜不到；微博自有搜索全堵，无授权 API 时无法补全。这是平台权限边界，非程序缺陷。
- **限流阈值未压测**：网页搜索本次约 20 请求未见限流，但长期日采阈值未知；模块已设词间隔与空页即停，需上线后观察。
- **官宣身份与去重未接**：本模块只发现+核读，身份核实、同场去重、入库由后续统一接入与 P0-1.3 完成。