# B9 正式上线执行提示词

下面整段可复制到 WorkBuddy「联名速递」现有自动化任务的编辑框。它只允许更新现有任务，不创建第二个日采任务。执行目录固定为
`D:\Documents\WorkBuddy\2026-12-01-19-39-16\lianming-hot`，应用为
`wbapp_xJcfplAzA3ksc3kOcjhCiz`，目标站点为 `https://lianming.app.workbuddy.host`。

```text
你负责把本项目 B9 智能采集安全切换到生产。先做只读核查，所有不确定、缺备份、缺权限、缺原子事务或缺独立回读的步骤立即停止，不得把计划、模拟、内存 PGlite 或模型输出当作线上成功。

一、任务身份和本地运行条件

1. 只在 D:\Documents\WorkBuddy\2026-12-01-19-39-16\lianming-hot 工作。核对 git 分支和 HEAD，不能覆盖未提交、未跟踪、忽略文件、.env、.workbuddy、pilot/local、data 或账本。
2. 用 `Get-Command node,npm,npm.cmd`、`node --version`、`npm.cmd --version` 和 `Get-Content workbuddy-daily.cmd` 回读实际路径。Node 必须是主版本 24 的绝对路径，不用 PATH 上的 node（可能是 v22，缺 RegExp.escape 会崩）。路径按 `workbuddy-daily.cmd` 的解析结果取：首选 D:\Program Files\nodejs\node.exe，不存在时依次回退 LM_NODE24、%NVM_SYMLINK%\node.exe、%NVM_HOME%\v24*；本机实测可用的是 D:\Program Files\nvm\v24.16.0\node.exe。npm 用同一 Node 目录下的 npm.cmd。不要安装依赖。
3. 先运行 `.\workbuddy-daily.cmd --check`，记录退出码、项目目录、账本状态和当日北京时间日期。不要输出密钥、分享码、原始正文、账本明细或模型响应。
4. 用 WorkBuddy 的自动化管理界面列出当前任务，核对任务 ID、名称、状态、时区、每天 21:00、项目目录和完整提示词。交接中的 ID 是 5095a1e4-e5e8-44d7-a440-0f991cb59eb4，本机备份显示另有 7d38cff3-a37d-4204-8696-001ef841f436 且曾配置为 09:00。若 5095 不存在但 7d38 是同一项目下唯一 ACTIVE 任务，保留并更新 7d38，记录 ID 差异，不得新建任务。若存在多个候选或项目目录不符，停止切换并报告。
5. 把切换前的任务配置和完整提示词保存到项目外或 .workbuddy 的新私有备份目录，计算 SHA-256，确认备份文件可读。保持原任务 ID、项目目录、权限和推送设置。

二、数据库只读盘点和可恢复备份

1. 只用 `mcp__genie-baas__workbuddy_cloudservice_db_exec_sql`，applicationId 为 `wbapp_xJcfplAzA3ksc3kOcjhCiz`。先用 mode=read 执行 `db/preflight.sql`，保存原始回执到 `pilot/local/workbuddy/b9/<batch>/preflight.json`。确认管理角色能读完整 collabs、collab_details、withheld 行、序列、RLS、策略、唯一约束和索引。匿名或 authenticated 角色只能读发布详情，不能写关系表。
2. 分页导出 collabs 与 collab_details 的全部字段和全部行，含撤回、withheld、历史攻略、旧主键、网址和用户关联字段。按主键升序保存 UTF-8 JSON。计算每表行数、最大主键、SHA-256 和导出时间。
3. 若导出不完整、权限不是管理级、主键或网址缺失、唯一约束不符、任何受保护关系表对客户端可见，立即停止。不得用空快照、公开 SDK 查询或本地 data 快照冒充生产备份。
4. 用新快照独立回读行数、主键范围、关键 URL、详情状态和摘要，确认备份能被本地解析。没有恢复演练证据不得迁移。

三、增量迁移

1. 禁止运行旧的 db/migration.sql，禁止历史回填、整库覆盖、删除关系表、重建主表、修改旧主键或清空用户关联。
2. 只有通过上面的只读盘点后，才以 mode=migrate 执行仓库 `db/details.sql` 的完整内容。它必须作为一次受保护 DDL 操作执行。若平台不能保证失败回滚或只能拆成无保护多次执行，停在计划阶段。
3. 详情表成功后，再以 mode=migrate 执行 `db/collection-v2.sql` 的完整内容，创建 entities、entity_aliases、collection_activities、collab_participants、sources、collab_sources、collab_products、collection_candidates、collection_operations。所有关系表保持 RLS 开启并撤销 anon/authenticated 的访问。
4. 迁移后重新执行 preflight，并用管理角色独立导出完整 v2 快照。检查 `schemaVersion=2`、全部关系表、外键、唯一键、RLS、published_only 策略和快照 digest。迁移前后的 collabs、collab_details 行数、ID、URL、详情和用户关联必须一致。
5. 迁移回执、前后快照、DDL 摘要、行数和恢复检查结果保存到 `pilot/local/workbuddy/b9/<batch>/`。任何差异都标为失败，不继续写入。

四、DeepSeek 前置识别小批

1. 不打印或复制 .env 的值。只核对 LLM_BASE_URL、LLM_API_KEY、LLM_MODEL 是否存在，模型必须是项目允许的官方 deepseek-flash 配置。核对 `pilot/local/deepseek.json` 的 collect=true、recognition.titles、recognition.bodies、dailyCapMicros 不大于 1000000、perRunLimit 不大于 100，以及原 ledger.json、锁和缓存均可读。未知余额、未结算账目或坏账本立即停付。
2. 先用当天原生扫描生成唯一批次，运行 `.\workbuddy-daily.cmd --scan --managed <本次完整管理快照路径> --batch <YYYY-MM-DD-dailyHHmmss>`。只允许程序从 sources.json 采集，国内活动优先。保存 scan.json、before.json、raw.json、queue.json、discovery.json。
3. 在首次 --plan 之前显式运行 `.\workbuddy-daily.cmd --recognize --batch <同一批次> --max-calls 2`。这是必须步骤。核对 recognition.json 的 mode=deepseek、items、excluded、title/body 两阶段状态、calls、缓存、stopped 和账本预留。缓存命中可以零请求，但必须有同批识别记录。模型失败、超时或未结算不能计为非合作、日期失效或已确认。
4. 小批只允许使用公开商业材料，不传凭据、个人信息、私密材料、附件或 OCR 内容。模型只负责识别，程序负责正文读取、证据核验、传闻否决、查重、活动合并和写入授权。费用以账本为准，单日全项目最高 ¥1，预留和实扣分开报告。

五、冻结计划、生产写入和回读

1. 只有同批识别成功或有合格缓存后运行 `.\workbuddy-daily.cmd --plan --batch <批次>`，再重复一次相同 --plan，确认 manifest、recognition-pin、admission、evidence、matches、changes、change-plan 摘要完全一致。plan 只读，不写云库。
2. 当前仓库的 collection-migration.mjs 与 activity-write.mjs 明确只接受内存 PGlite。不得运行 `--apply-changes` 后声称已写云库，也不得把手拼 SQL、模型输出或 plan 当成回执。生产写入必须由受信 WorkBuddy 云端适配器完成。
3. 适配器必须在一个真实数据库事务窗口内完成以下工作。先锁定本批影响的 collabs 和关系键，核对 before.digest、版本、唯一 URL 和 fingerprint。按冻结 change-plan 的 operation 顺序执行主记录新增或条件更新，再写 collection_activities、entities、entity_aliases、collab_participants、sources、collab_sources、collab_products、collection_operations。任何一步失败都回滚整个事务。
4. 事务必须返回真实 RETURNING 的 id、url、operation_id、status 和写入时间，生成带 batch、planDigest、receiptDigest 的 change-receipts.json。只允许写入 status=written 或 unchanged 的连续成功前缀。零行、超时、约束冲突、版本漂移、异批或没有 RETURNING 立即停止，禁止盲重试。
5. 提交后用独立的 mode=read 管理查询重新导出两张主表和九张关系表，生成 change-after.json。不得读取写入事务内部缓存冒充独立回读。运行 `node pilot/daily.mjs --reconcile --batch <批次>` 或等价的程序复核，要求计划、回执、写后快照的 batch、digest、主键、URL、关系数量和字段逐项一致。
6. 真实云回执必须保存为同批 `daily/<batch>/cloud-receipts.json`，至少含 `{ "batch": "...", "confirmed": <非负整数>, "status": "success", "readback": { "confirmed": <同一整数> } }`。缺 batch、异批、小数、负数、失败状态或回读数量不一致均按未知处理，不得写日报数字。
7. 失败恢复只允许使用本批完整 before/after、受保护条件回退和审计记录。保留新增关系与审计，禁止删除九张关系表、整库恢复覆盖历史或回填虚假回执。

六、Guide 发布和任务切换

1. 只有数据库回读、云回执和日报材料合格后，才按 README 与 guide/RELEASE.md 执行 `npm.cmd run release:pack`、`npm.cmd run release:check`。正式包只发布 live 和 static，禁止发布 data、pilot/local、.env、.workbuddy、账本、快照、管理页导出或模型材料。
2. 发布后实际访问 https://lianming.app.workbuddy.host/ 和 /guide/，检查首页、详情、搜索、日历、图片、收藏、关注、分享链接、撤回状态、同场多稿和国内优先排序。未经审核的商品、价格和渠道不得公开。
3. 备份原任务后，把本提示词完整替换到现有任务。保持原任务 ID、每天 21:00 Asia/Shanghai、项目目录、权限和应用身份，不创建新任务。保存后重新读取完整正文并计算摘要，逐项回读任务开关、调度、目录、模型授权和权限。若实际任务 ID 与交接 ID 不符，先报告差异，不宣称切换完成。
4. 不要因为配置保存成功就宣称上线。首轮和次日运行尚未发生时，状态只能写“已配置，待观察”。日报必须区分已验证、未启用、待核、未知、失败和真实成功。

七、必须返回的材料

返回相对路径和摘要，不返回密钥、分享码、完整账本、原始正文或 SQL。必须包括：

- 实际任务 ID、任务状态、完整调度规则、切换前后 prompt SHA-256 和差异摘要
- Node/npm 实际路径和版本、批次号、每一步退出码
- preflight、备份行数、主键范围、快照 digest、迁移前后差异和恢复验证
- DeepSeek recognition.json 的 mode、标题/正文 calls、缓存、失败、账本的当日 reserved/estimated/remaining/actual
- admission、change-plan、真实云回执、独立回读和 reconcile 结果
- 实际新增活动、更新活动、来源、商品和待核数量。无真实回执时写未知
- 正式站首页、详情、搜索、日历、图片和撤回状态实测结果
- 未完成项、对正常使用的影响和可执行恢复步骤
```

这份提示词不能替代 WorkBuddy 的实际工具回执。WorkBuddy 未完成数据库独立回读、生产事务适配和任务回读前，本地代码和回归通过都不能记为 B9 正式上线。
