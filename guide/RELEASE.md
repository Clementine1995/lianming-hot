# 联名速递 2.0 · WorkBuddy 上线与回退手册

**2026 年 12 月 19 日，2.0 已在 WorkBuddy 原应用上线。** 保留原分享链接和访问方式，根路径与 `/guide/index.html` 指向新版，`/legacy/index.html` 保留旧管理。首发版本 `f5554a8c955987a6` 的 183 个文件已逐个回读比对。后续发布以当次清单和线上回读结果为准。定时任务由 WorkBuddy 独立管理，发布静态包不改变其运行状态。

本次补缺使用 [固定清单](../data/migration/0c51d7bee7e5453c/manifest.json)，以 [生产核对记录](../data/preflight-1219/production.json) 为准。早期目录 `a90d7c7036855d84` 和当时的 `latest.json` 只用于追溯，不能用来接续写入。历史冲突和新增候选未纳入此次写入。重新规划前须拉取当前快照，保护已有扩展。以下命令不会向云端提交 SQL、替换任务或部署网站。

## 日常开发

验收正式网页时，依次运行 `npm test`、`npm run release:build` 和 `npm run preview:release`，打开 [正式包预览](http://127.0.0.1:8323/)。预览服务在启动时核对并锁定 `live` 包，重建后需重启。它从云端只读获取公开数据，无需迁移或写库。

公开图文保存在 `guide/articles.js`。只有云端仍为精选、身份字段及扩展版本均匹配的记录才会补入空缺的图文或时间节点。云端修改或撤回后以云端为准。原文缓存、审核材料和专项核验表不得放进公开图文。只更新静态内容时上传当次清单对应的 `live` 目录。

同场报道的公开补充单独保存在 `guide/campaigns.js`。以瑞幸 × 原神为例，线上保留云记录 381，本地兼容核过的微信、周刊小节及 SocialBeta 地址。每条公告与攻略单独标注出处，不能并入微信正文。只有原记录、联动双方、地区、日期都吻合且云端尚无扩展时才补充。出现撤回、冲突、扩展读取失败时停用。每次发布运行 `npm run release:check`，用正式包复核卡片和第二弹，避免只测本地核验表。

日历缺口的公开资料在 `guide/calendar-evidence.js`。已有主记录按身份、地区、日期和公开扩展版本核对。五篇没有对应云记录的报道只在日历、搜索和收藏中提供入口，保留原报道网址，不生成云 ID。已绑定扩展的条目在扩展变更或不再可见时停用，匿名查询无法区分最初就隐藏的扩展和未建档。扩展表不可用时关闭补充。在[正式包日历](http://127.0.0.1:8323/?calendar=2026-12-18)关闭「包含报道」复核。

其他专项核验仍在本地。只读回放用 `node test/verify-guide.mjs`，本地预览用 `npm run preview -- --replay-guide`。与普通质量检查的口径差异见 [设计交接第 14 节](DESIGN.md#14-方案-a-本地验收与质量检查12)。正式构建保留空核验表，不打包 `purchase-notes.js`。

只读本地检查用 `npm run audit:check`。`npm run follow-up` 联网复查已收录原文及补搜站外线索，只使用已有云端快照，会写入本地复核队列和质量报告。`npm run review-status` 还会读取公开云库。传入 `-- --offline` 会跳过联网，仍会写本地队列和报告。此次补搜只用模拟响应验证，实际搜索限流和 WorkBuddy 任务尚未验收。本地预览的人工补录不随静态包发布，需另核对基础记录、扩展节点和正式展示。

使用 .nvmrc 指定的 Node 24，先运行 npm ci。新检出目录没有 data，首次生成迁移计划还需要已有本地采集数据、gallery-cache、status-review，可用 npm run collect 和 npm run review-status 生成。已有快照时可直接使用，避免无意重新采集。用 npm run preview 查看以下入口。

| 变更 | 命令及验收 |
|---|---|
| 界面、搜索、收藏 | npm test，然后 npm run release:build。无需迁移或修改任务。访问 [预览](http://127.0.0.1:8321/guide/) 与 [真实云库只读](http://127.0.0.1:8321/guide/?cloud=1) |
| 商品、图集、状态 | 先看 npm run audit 和 data/audit.md。npm run release:prepare 会拉取公开快照、生成差异、校验批次、演练回退、构建和核对静态包 |
| 信源与云端任务 | 运行 npm test、node test/verify-sources.mjs 和 node test/verify-gallery.mjs，在 WorkBuddy 手动会话以只读模式试跑，核对正文、去重和审计结果 |
| 管理员修改 | 旧版入口修改前保存原始行，使用 node src/ingest-leads.js 导出文件路径。逐条审阅独立批次。无旧行、预览或 URL 变更拒写，新增进入 review.json。删除遇到外键依赖时停止，不级联删除 |

## A5、A6 数据准备

1. 在 WorkBuddy 管理端核对应用与旧链接。导出完整主表、扩展表、权限、当前站点包、自动化配置和最近成功记录，确认可以恢复。公开快照只能看到可读行，不能替代备份。用 [预检 SQL](../db/preflight.sql) 查看字段、约束、角色和权限。避免与日采同时写。
2. 先在隔离项目验证 [增量 DDL](../db/details.sql) 及 anon、authenticated 角色只读。仅在确认扩展表不存在且有授权时执行一次。旧 migration.sql 带历史回填，不能替代本次 DDL。云端 REST 404 可能是未建表、权限或接口未刷新，需要管理端判定。
3. 目标应用的扩展表可读后，重新运行 npm run release:prepare。查看 [清单](../data/migration/latest.json)，固定其中 dir，核对 detailsAvailable 为 true。当前只读快照若显示 false，仅可做离线预演。计划和 SQL 均在 data/migration/对应目录。不要把公开查询未返回的记录当作可覆盖对象。
4. 比对 plan.json 和 manifest.json，保留审核时的目录 ID。受信管理端先执行 apply-01.sql，逐项核对 RETURNING 的 ID 及修订号，再按编号执行后续文件。返回行不符或超限即停止复核。每份 SQL 一条语句，首批至多 10 条，其后至多 20 条。若平台不支持当前语句或大小，不得截断或跳过旧值条件。
5. 每批之后执行 `npm run migration:reconcile -- 目录ID apply 1`（末位是已执行的累计批次数）。全部执行后可省略批次数。该命令只读对照原主行和公开扩展内容。任何原行变化均需核查。并发插入、手工修正、隐藏行可能导致实际结果不同。
6. 只按完整 URL 关联已核实内容。已有人工数据和已有非空字段组均保护，冲突、关联待核和候选新增不写入。现有非空组后续变更仍需受信审核。发现旧证据失效时先在授权环境核查并撤下对应扩展，不能指望本地复核自动撤下生产内容。

## A7 每日采集与每周复核

已启用 DeepSeek 的本机在 `npm run collect` 后自动对近期缺攻略的公开原文补抽，已有快照可单跑 `npm run collect:review`。增量日采用 `npm run pilot:daily:live`。两条流程共用本地模型账本和 1 元累计预留，见 [日采配置](../pilot/README.md)。模型结果供审核使用。发布静态包不会更新 WorkBuddy 已保存的任务。

独立增量已接入[本地审核与受信端规划](../pilot/README.md)，[固定样本复测](../pilot/VALIDATION.md)只覆盖本地。用 `npm run pilot:daily` 离线回放，`npm run pilot:preview` 查看独立核对页。默认网页、采集快照和定时任务不读该队列。国内优先按活动市场判断。审核、原始正文、模型账本、公告、SQL 及回执仅留在受信目录。新接入的原文和审批未通过时不允许用旧报告继续。

在 WorkBuddy 单独会话明确指定“独立脚本试跑”。授权范围内可手动触发，不要求新增定时任务。先检查 Node 24、依赖、基线、工作目录持久性和锁，不假设可直连本机。只读两轮分别验证新稿与同批重放、未结算暂停、原文复读失败恢复、原任务未变。新稿可在无付费额度时按编号交回摘录。正式基础新增还需在隔离环境确认主表查重摘要、实际权限和受信工具支持，回读应对齐且重复新增为零。A6 扩展独立放行，未确认扩展表可见性时保留基础资料。原任务切换及付费预算另行授权。

核对 WorkBuddy 原每日任务真实 ID、时间、时区、配额及写权限。保留当前生产任务，先手动试跑 [长版](../cloud-automation-prompt.md) 或 [短版](../cloud-automation-prompt-short.md)。两版默认只读，直接覆盖正在运行的任务可能停止自动入库。按提示词的验收条件通过两轮后，再决定是否启用基础新增。周复核与日采错峰，[周报模板](../cloud-status-review-prompt.md) 只输出候选证据，不写云库。

收到周报后，核对 URL、证据原句、时间、商品范围及全部波次。采用独立公告或两家媒体交叉确认时，原记录 ID 与 URL 保持不变，节点的 `sources` 需逐一核对来源名、HTTPS 链接和短引文。核对不同出版方有独立报道，排除转载、同稿和日期冲突。核实后规划包保留节点的实际引文链接。仅在预览自动识别的节点不能直接发布。使用下列顺序，替换 report.json 为实际本地文件路径。

```sh
npm run cloud:snapshot
npm run review-status
npm run review:import -- report.json
npm run review:import -- report.json --apply
npm run review-status -- --offline
npm run release:prepare
```

--apply 只更新本地复核快照，写前备份。报告中的事件数组必须覆盖该 URL 完整的有效时间线。格式校验不能证明原文真实性。新增或变化的公开内容须经过 A6 的审核。不要在公开目录放报告与管理数据。

## A8、A9 切换与回退

[发布清单](../data/releases/latest.json) 中 revision 对应 data/releases 下的版本目录。三个站点各自独立，上传时仅选择目标目录。不要上传 data、整个仓库、上级版本目录或迁移 SQL。正式模式只读云表，扩展表不可用时提示并降级到报道信息，主表失败可重试。管理入口的显示参数不提供写权限。

| 发布目录 | 用途 |
|---|---|
| candidate | 根路径是旧站，/guide/index.html 是云端新版。先在隔离地址验收 |
| live | 根路径为新版，保留 /guide/index.html 兼容候选分享地址，/legacy/index.html 用于旧管理 |
| fallback | 本次源码生成的旧版兼容站点。需要精确回退时优先用已备份的原始线上包 |

放行前验证 iOS 和 Android 微信、桌面、慢网、旧分享链接、带 id 的详情、失效图片、跨日、收藏迁移、权限和旧版管理。用隔离环境演练切站再切回。旧收藏只在同源且 ID 对应时导入，跨设备没有同步。首次真实发布要保留原域名和访问参数。若站点只能单版本发布，先完成隔离环境测试，避免影响原站。

异常时按影响范围暂停相关写入，优先切回备份网页和原任务。静态回退不改数据库。若确需撤回扩展，按已执行批次逆序执行同一目录中的 rollback 文件。仅本批未变更行可撤回。新增行清空后保留 withheld，补缺行还原原值。核对 RETURNING 后执行 `npm run migration:reconcile -- 目录ID rollback`。隐藏行必须额外在管理端核实，不能根据公开接口推断已删除。
