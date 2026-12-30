# B9 写入链路及云端兼容性验收报告

验收日期：2026-12-30（北京时间）　执行机：GF14001129（Windows）　分支：`codex/recall-first`（未切分支、未建 worktree）
Node：`D:\Program Files\nvm\v24.16.0\node.exe`（v24.16.0）　全程离线：未访问生产云库、未安装真实函数、未迁移、未外部采集、未调用付费模型、未发布部署、未提交推送。

> **本报告已推翻上一版结论。** 上一版（同日早些时候）写「新收录口径与 B9 完全兼容、无阻断，唯一阻断在写入链路之外」。独立审查会话在真实受信函数 SQL 上复现出**两处写入链路内的真实缺陷**，均已在本轮原样复现、定位并修复。下文第零节是新结论，第三节起保留上一版 C1–C13 的验收表与边界记录。

## 零、更新后的结论

**新收录口径本身与受信函数兼容，但写入计划层（`activity-plan.mjs`）有两处真实缺陷，会让合格联名整批回滚或整场被拒。两处均已修复，13 项反例回归全绿，不需要数据库迁移，也不需要升级受信函数。**

| # | 缺陷 | 修复前 | 修复后 |
|---|---|---|---|
| ① | 同批新实体多写法（小云茶坊 / 小云·茶坊） | `B9 conflicting relation entities`，**整批回滚，两条联名都进不去** | 两条联名均入库，共用 1 条实体、2 条已核别名 |
| ② | 同场 A×B 简讯 + A×B×C 完整稿 | `参与方身份或角色不符`，`operations=0`，**整场被拒** | 以完整稿建档，简讯作补充来源，1 条活动 2 条来源 |

- **守卫一字未改**：`B9 conflicting relation entities`、`B9 changed relation`、`B9 baseline`、`B9 main drift`、`B9 stale or repeated` 全部原样保留。修复是在**计划层消除冲突源**，不是放宽校验、不是忽略数据库错误、不是拆成逐条 SQL、不是只改本地模拟写入器，也没有对任何品牌名写死特殊处理。
- **今晚是否有上线阻断**：**没有由这两处缺陷造成的阻断**。仍需人工完成第六节的执行机事项（重贴任务正文、核对 Node 24 路径），这两项是操作项不是代码缺陷。

## 一、复现（修复前，真实受信函数 SQL + PGlite 隔离库）

日志：`pilot/local/b9-write-compat/entity-01.log`。13 项反例中 **7 项**报 `B9 conflicting relation entities`，1 项报 `参与方身份或角色不符`。

- **缺陷①**：同批两篇不同联名，品牌方分别写作「小云茶坊」与「小云·茶坊」。匹配、准入、逐项审核全部 PASS，`operations=2`，提交时受信函数在 `insertRelations` 的 `to_jsonb(t)=v_row` 校验上失败 → **整批回滚，两条都没入库**。
- **缺陷②**：同一场联名，简讯只提 A×B，完整稿提 A×B×C。`match-activity.mjs` 第 475–479 行按「子集 + 共享≥2 + 同主题」判 `same`，匹配层归并成功、审核 1 条 PASS（2 个来源），但写入计划层返回 `参与方身份或角色不符`，`operations=0`，**整场进 skipped**。

## 二、根因与修复

### 缺陷①：同 ID 不同 canonical_name

- `entities.mjs` 的 `resolveEntity`：新实体（词典未收录）时 `const standard = scope ? name : canonical ?? name`，`canonical_name` 直接取**原文写法**；而 `entity_id = hash([role, entityKey(standard), scope])` 已把标点、大小写、「和/与/及」归一。于是同一身份键的不同写法 → **同一个 entity_id、不同的 canonical_name**。
- `activity-plan.mjs` 的 `operation()` 只查 `before.relations`，看不见**本批其他待新增活动**已分配的规范名；`activity-check.mjs` 的 `projectOperation` 把每条 `p.entity` 原样推进 `relations.entities`；`cloud-sql.mjs` 的 `insertRelations` 用 `ON CONFLICT DO NOTHING` + 全行比对 → 正确地判定关系冲突并整批回滚。**守卫是对的，计划层喂了矛盾数据。**

**修复**（`pilot/activity-plan.mjs`）：

1. 新增 `batchEntities({changes,units,before,reviewed})`：遍历**逐项审核 PASS** 的 create/split/append 候选的全部来源参与方，按 `[role, entityKey(canonicalEntityName(role,name))]` 分组（与 `resolveEntity` 的 targetKey 同口径）。
2. 三种情况**一律不抢建**，保留既有隔离：任一写法已能解析到库内实体；任一写法解析不出；库内同角色同 scope 已有同键实体。另加一条：各写法本来就解析到同一条实体记录（词典已有规范名，如 POP MART / POPMART → 泡泡玛特）时不干预。
3. 其余情况按**「先短后长、同长码点升序」**确定性选代表写法（**与输入顺序无关**），生成 1 条 entity + 每个原始写法 1 条 `state:'approved', origin:'review'` 别名。**原始写法一条不删。**
4. `buildChangePlan` 在 `reviewed` 之后构造 `relations={...before.relations,...batchEntities(...)}`，经 ctx 传入 `operation()`，`operation()` 内用 `rel=ctx.relations??r` 做 `resolveEntity`。

> 修复过程中自查纠正过一次：`batchEntities` 最初用 `entityKey(part.name)` 当分组键，对词典已收录名会造出第二条伪实体（canonical 变成 POPMART）。改为先过 `canonicalEntityName` 再 `entityKey`，并补上「解析结果已一致就不干预」这一条。E3 钉住了这个反例。

### 缺陷②：参与方 ID 集合必须完全相等

- `operation()` 原有 `selected.some(u => !equal(u.scene.participants.map(...).sort(), ids))` 要求**各来源参与方 ID 集合完全相等**。匹配层早已允许子集归并，两层口径不一致 → 匹配放行、写入拒绝。

**修复**（`pilot/activity-plan.mjs` 的 `operation()` 参与方段）：

1. `initial` 先做原有可信依据校验（peer 检查移到隔离之后，避免误伤被隔离来源）。
2. 每个来源解析 parties，取 `union`；`anchor = 覆盖 union 的那篇 ?? initial[0]`。
3. `kept = 主体是 anchor 子集的来源`；`dropped` 中若存在**比 anchor 更完整的超集** → 返回新原因 `'同场来源主体互不覆盖，待核'`，**整场隔离，不强制合并**。
4. 否则隔离 dropped、`basis` 同步过滤、`selected=kept`；操作对象**条件性**带 `isolated:[{url,version,fragmentId,reason:'主体与同场完整报道冲突'}]`。
5. `activity-check.mjs` 的 `changes` 同样**仅在非空时**带 `isolated`，避免影响既有深比较用例。

### 修复后实证（`pilot/local/b9-write-compat/evidence-final.log`）

**缺陷①**：`operations=2`、`skipped=0`、`status=complete`、`counts={inserted:2,filled:0,sources:2,products:0}`、`confirmed=2`。**两条联名都入库了。**

| 表 | 回读内容 |
|---|---|
| `collabs` | id 3 → 97001，brand `小云茶坊`，ip `海星乐团`；id 4 → 97002，brand `小云·茶坊`，ip `雨城`；均 `collab_type=collab` |
| `entities` | `73128e69af4a…` canonical `小云茶坊` kind brand（**仅 1 条**）；`28de332b3e0e…` 海星乐团 ip；`5642198f324d…` 雨城 ip |
| `entity_aliases` | `73128e69af4a…` 两条：`小云茶坊`、`小云·茶坊`，均 `state=approved, origin=review` |
| `collab_participants` | collab 3 brand→`73128e69af4a…`（原文名 小云茶坊）；collab 4 brand→**同一个** `73128e69af4a…`（原文名 小云·茶坊） |
| `collection_activities` | collab 3 `v2:cce48ac3ac8d0…`、collab 4 `v2:9801411b8cfd4…`，`parent_id=null`、`revision=1`（两场独立，未误合并） |
| `collab_sources` | collab 3→97001，collab 4→97002 |

> **主表 `brand` 沿用该篇原文写法是正确行为**（`change.filled.brand` 是字符串时不覆盖），身份与规范名统一在 `entities` 表。所以 97002 的 brand 是 `小云·茶坊` 而非 `小云茶坊`，不是缺陷。

**缺陷②**：`operations=1`、`skipped=[]`、`isolated=null`、`status=complete`、`counts={inserted:1,filled:0,sources:2,products:0}`、`confirmed=1`。

| 表 | 回读内容 |
|---|---|
| `collabs` | id 3 → **97402（完整稿）**，brand `青野咖啡`，ip `白山书店` |
| `entities` | `c2e3497f41ec…` 青野咖啡 brand；`26a858cdfac1…` 白山书店 ip；`c5356f58df13…` 云上美术馆 **organization** |
| `collab_participants` | 三条，角色 brand / ip / organization 齐全，均指向上述实体 |
| `collection_activities` | collab 3 `v2:22c8859250bcc…`，`parent_id=null`、`revision=1` |
| `collab_sources` | **两条**：97401（简讯）与 97402（完整稿），简讯**没有被删**，作为补充来源保留 |

两例均由 harness 另做**独立快照回读**并与 `change-after` 全表逐字比对一致（`sameTables`），不以 admission/review 结果代替写入成功。

## 三、上一版验收测试（C1–C13，结论仍成立）

`pilot/tests/cloud-write-compat.test.mjs`，13 项，全部在 PGlite 隔离库执行**真实受信函数 SQL**（`installSQL` 原样安装，只冻结时钟），不经本地模拟写入器。每项走完整链路并做独立回读 + 对账。**修复后重跑 13/13 仍全绿。**

| 用例 | 覆盖 | 关键断言 |
|---|---|---|
| C1 | 九类新收录场景一次性入库 | 9 条 create 全部 `complete`；brand/ip_name/collab_type 正确；region=unknown，start/end/image/product/phase/date_source 全为 NULL；参与方角色与来源逐条核对；同批重放 `unchanged` 且零写请求 |
| C2 | 同场多来源互证、跨批次只补来源 | 两源建一场；同版重复零增量；第三个独立来源只追加 `collab_sources`，主表字段逐字不变 |
| C3 | 已有活动只补空字段 | `coalesce` 补入 brand，其余列逐字不变，`collection_activities.revision` +1 |
| C4 | 一文多场分别新增 | 同网址 s1/s2 各建一场、共用一条来源版本；传闻场在准入/匹配层隔离，不牵连合格场 |
| C5 | 弱来源被拒后副来源独立建档 | 开箱稿 REJECT，合格稿 PASS 并单独入库，被拒网址不写进来源表 |
| C6 | PASS/HOLD 混合、纯 HOLD、真正空计划 | 混合只写合格项；纯 HOLD 为 `blocked` 且拒绝提交（不误报安全空跑）；真正空计划 `zero` + `complete=true`；被隔离稿件换批次后可正常入库 |
| C7 | 计划篡改、材料篡改、关系失败、基线漂移、回执缺失 | 五类异常各自拒绝；失败后整批无残留；缺 RETURNING 保持未知且禁止重发 |
| C8 | 同文章旧场补来源 + 新场分场 | append 只补空主题、split 挂 `parent_id`，父活动修订号 +1 |
| C9 | 受信函数层重放与重复建档 | 同批 payload 重放报 `B9 stale or repeated`；换批次并刷新基线后撞 url 唯一索引，整批回滚 |
| C10 | overseas / mixed / character 授权 | 地区原样落库不被改写成 cn；角色授权主体 brand 空、collab_type=licensing |
| C11 | 同网址换稿（现状记录） | 不重复建档、不覆盖已审字段，整场隔离待核 |
| C12 | 受信函数残留边界 | create 携带非空 product 被 `B9 unsupported action` 拒绝 |
| C13 | 新口径条件回退 | 只隐藏本批新增（RLS restrictive policy），关联与审计保留；写后漂移整批隔离；重复回退被基线守卫拒绝 |

## 四、本轮新增反例回归（E1–E13，13/13 通过）

新文件 `pilot/tests/cloud-entity-compat.test.mjs`，同样走真实受信函数 SQL + PGlite。共用夹具抽到 `pilot/tests/cloud-harness.mjs`（文件名不以 `.test.mjs` 结尾，不被 `pilot:test` 的 glob 收集），C 系列改为从它 import，行为不变。

| 用例 | 覆盖 | 关键断言 |
|---|---|---|
| E1 | 小云茶坊 / 小云·茶坊 两场不同联名 | 两条均入库；实体唯一、canonical 唯一；两条别名 approved；主表 brand 各自沿用原文写法 |
| E2 | PHANTACI / PHANTACi 大小写变体 | 同一实体，两种写法都留别名 |
| E3 | POP MART / POPMART 词典已收录 | **词典规范名优先**（泡泡玛特），不造第二条伪实体 |
| E4 | 喜羊羊和灰太狼 / 喜羊羊与灰太狼 | 连接词归一为同一 IP 实体 |
| E5 | 同批四篇多写法不同活动 | 全部入库，实体仍唯一 |
| E6 | 库内已有规范实体后追加新活动 | 复用原实体与原规范名，不新建身份 |
| E7 | 同实体同批参与 create / split / append | 三类操作共用一条实体记录（`inserted:2, filled:0, sources:3`） |
| E8 | 同批含无关正常联名 + 歧义候选 | 歧义项隔离，其余 3 条照常入库 |
| E9 | 交换输入顺序 | 实体身份、规范名与活动归属完全一致（确定性选名） |
| E10 | 同批重放 + 跨批重跑 | 零增量，实体与别名不重复，`zero` 且全表一致 |
| E11 | 简讯 + 完整稿同批 | 完整稿作主稿，简讯作补充来源；`isolated` 为空；1 条活动 2 条来源 |
| E12 | 完整稿在前、简讯在后 | 同样成立，交换顺序结果一致 |
| E13 | 实质主体冲突（互不覆盖） | 不强制合并；匹配层判为另一场，写入层保证同一活动内不出现两个冲突机构 |

**测试期望被真实行为证伪、已按正确行为改写的四点（口径，勿改回）**：

1. 主表 `collabs.brand` 沿用该篇原文写法，身份与规范名统一在 `entities` 表。
2. E11 两篇在匹配层归并成**一条 change**，逐项审核只有 **1 条 PASS**（sources 2 条），不是 2 条 PASS。
3. E10 跨批重跑必须用**完全相同的写法**；把两篇写法对调等于同网址换稿 → 走 gap 阶段 → plan blocked（与 C11 记录的现状一致）。
4. E13 匹配层把互不覆盖的第三篇判成**另一场**（2 个 create），写入层只需保证同一活动里不同时出现两个冲突机构。

## 五、启动器与任务正文一致性复核（本轮修复）

### Node 24 路径

- **事实**：`D:\Program Files\nodejs` 在本机只有 `node_cache`、`node_global` 两个子目录，**没有 node.exe**。本机 Node 24 由 nvm 管理，实际在 `D:\Program Files\nvm\v24.16.0\node.exe`。PATH 上的 node 是 v22.23.2，**缺 `RegExp.escape`，跑测试直接崩**。
- `workbuddy-daily.cmd`（上一轮已修）：首选原固定路径，缺失时依次回退 `LM_NODE24` → `%NVM_SYMLINK%\node.exe` → `%NVM_HOME%\v24*`，主版本 24 强制校验一字未改。本轮复跑 `--check` 退出码 0，`calls:0, cloudWrites:0, localRows:11, remainingYuan:1`。
- **本轮修复的文案不一致**：任务正文第 1 步原写死「使用 D:/Program Files/nodejs/node.exe」，第 2/4/5 步的 `node pilot/cloud-daily.mjs …` 沿用该路径。`--check` 靠 cmd 兜底能过，但**正式 collect/plan/commit 会起不来**。已把下列文件的 Node 口径统一改为「按 `workbuddy-daily.cmd` 的解析结果取 Node 24 绝对路径，不用 PATH 上的 node」，并注明本机实测路径：
  `pilot/WORKBUDDY-B9-DAILY.txt`、`pilot/WORKBUDDY-B9-PROMPT.txt`、`pilot/WORKBUDDY-B9-LAUNCH.md`、`pilot/WORKBUDDY-DAILY-PRODUCTION.txt`、`pilot/B9-WORKBUDDY.md`、`pilot/DELIVERY.md`。

### 摘要口径

- **事实**：`activity-plan.mjs` 的 `frozenHashes` 对 review 取 `hash(args.review)`——**整份 review 对象（含其自身 digest 字段）的 hash**；`cloud-daily.mjs` 第 154 行正是按 `plan.frozen.review !== hash(reviewPlan)` 校验。而 `plan.review.digest = args.review.digest` 是 review 自身的 seal digest。**两者不是同一个值。**
- 任务正文第 4 步原写「`frozen.review` 等于 `review-plan.json` 摘要」，按字面理解会去比对 `review-plan.json` 的 `digest` 字段，**核对必然不符**。已改为明确表述，并在 `pilot/DAILY.md` 第 65 行同步同一口径（该文件第 146 行原本就写对了 `frozen.review=hash(review-plan)`）。

## 六、执行机依赖与上线顺序

1. **重贴任务正文**（必须，人工）：`pilot/WORKBUDDY-B9-DAILY.txt` 本轮改了第 1 步 Node 口径与第 4 步摘要口径，**云端定时任务不重贴不生效**。保留原任务 ID 与 21:00 调度。
2. **核对 Node 24**：换机后跑 `workbuddy-daily.cmd --check`，确认退出码 0、`calls:0`、`cloudWrites:0`。nvm 机器靠回退生效，也可用 `LM_NODE24` 显式指定。**待核实**：正式执行机 `D:\Documents\WorkBuddy\2026-12-01-19-39-16\lianming-hot` 上的 Node 24 实际路径，本会话无法访问该目录。
3. **不需要数据库迁移，也不需要升级受信函数**。本轮未改 `cloud-sql.mjs`，云端已安装的 v2 无需重装；`commitCloud` 内的 `writer()` 会自动比对函数体摘要，不一致会拒绝写入。首次上线仍建议在 WorkBuddy 会话做一次只读 inspect。
4. **只读核对表结构**：`db/migration.sql` 与 `db/collection-v2.sql` 是否已在云库执行，本地无法确认。`checkAccess` 会在写前拦截缺表/缺索引/权限异常，不会静默写坏。
5. 之后按 `pilot/B9-WORKBUDDY.md` 正常走 collect → plan → commit → probe。

## 七、是否仍有整批失败风险

**这两处缺陷造成的整批失败已消除**，但下列全局停止条件**是设计如此，本轮未动**：

1. 数据库结构、权限、基线漂移、事务、证据完整性、摘要或两次复算不符 → 整批停止（`B9 baseline` / `B9 main drift` / 冻结材料校验）。
2. 同批 payload 重放 → `B9 stale or repeated`（C9）。
3. create/split 携带非空 `product` → `B9 unsupported action`（C12，见第八节边界 1）。
4. **同品牌×同 IP 的不同波次撞 `uq_collabs_fingerprint`**（AGENTS.md 约定 14 的已知局限，指纹含时间维度）→ 仍可能整批 INSERT 失败。本轮未改指纹口径，按既有「定期查重清理」处理。
5. 纯 HOLD 批次是 `blocked` 不是安全空跑（第八节边界 3）。

**降级为单项隔离、不再牵连整批的**：同场来源主体互不覆盖（新原因 `同场来源主体互不覆盖，待核`，整场进 skipped，其他场照常）；歧义候选（E8 实测其余 3 条正常入库）。

## 八、需要知晓的边界（不是阻断，未修）

1. **受信函数仍禁止 create/split 携带非空 `product`**。当前准入把商品全部放进 `collab_products` 待审队列、主表 `product` 恒为 NULL，所以不触发。**若将来要把商品写进主表，必须先升级受信函数**，否则整批 `B9 unsupported action`。C12 已钉成回归。
2. **同一网址换稿不会自动追加新来源版本**。已关联主链接的单场稿在 `discover.mjs` 走 `gap` 阶段（`proposing = !old || oldMulti`），不进新增准入，换稿后按待核隔离。结果安全（不重复、不覆盖），但「同网址新版本自动补证」这条路目前是断的。属匹配/发现模块，留给对应会话。
3. **纯 HOLD 批次是 `blocked` 而非安全空跑**。`ready` 要求「有操作」或「无候选」，纯 HOLD 属于有候选零操作 → `blocked`，按任务正文第 4 步应停止并逐类报告。被隔离项保留在 `review-plan.json` 与 `skipped`，换自然日批次可继续。
4. **`region` 写入 unknown/mixed 与 `COLLECTION-PRD.md` 第 214 行的旧口径分歧**。旧文档写「不把 mixed/unknown 直接写进旧字段」，新 PRD 与 B9 任务正文明确允许 unknown 保留。实测两者都能落库（`collabs.region` 无 CHECK 约束），前端分区展示由对应会话确认。

## 九、测试与证据（修复后重跑，全部离线）

| 范围 | 结果 |
|---|---|
| 新增 `cloud-entity-compat.test.mjs`（E1–E13） | **13 / 13 通过**（修复前 3 通过 / 10 失败） |
| `cloud-write-compat.test.mjs`（C1–C13） | **13 / 13 通过**（修复后无回归） |
| 指定六文件（cloud-write-compat、cloud-adapter、cloud-rollback、activity-write、activity-chain、p0-4-acceptance） | **54 / 54 通过** |
| `pilot/tests/*.test.mjs` 全量 | **632 项：631 通过、0 失败、1 跳过**（既有本机中文 OCR 用例，环境依赖） |
| `node test/run.mjs` | 52/52 用例；digest 断言全通过；活动期 30 条标注错值 0 / 漏抽 0 / 误抽 0 / 已知边界 2 |
| `workbuddy-daily.cmd --check` | 退出码 0，`calls:0, cloudWrites:0, remainingYuan:1` |

> 全量数从上一版的 605 增至 632：本轮新增 E 系列 13 项，其余增量来自同一工作树中负责匹配/准入的其他会话，非本轮改动。

日志与诊断脚本在 `pilot/local/b9-write-compat/`（Git 忽略）：
`entity-01.log`（修复前复现）、`entity-07.log`（E 系列全绿）、`c-after.log`、`required-after.log`、`pilot-all-after.log`、`root-after.log`、`evidence-final.mjs` / `evidence-final.log`（两处缺陷修复后的六表 ID 回读）、`probe-e1.mjs` / `probe-e3e7.mjs` / `probe-isolation.mjs`（诊断探针）。

重跑命令：

```
& "D:\Program Files\nvm\v24.16.0\node.exe" --test pilot/tests/cloud-entity-compat.test.mjs
& "D:\Program Files\nvm\v24.16.0\node.exe" --test pilot/tests/cloud-write-compat.test.mjs
& "D:\Program Files\nvm\v24.16.0\node.exe" --test "pilot/tests/*.test.mjs"
& "D:\Program Files\nvm\v24.16.0\node.exe" test/run.mjs
```

## 十、本轮改动清单

工作树 `F:\codex-project\lianming-hot` 由多个会话共用，下表**只列本会话的改动**；`admission.mjs`、`match-activity.mjs`、`entities.mjs`、`discover.mjs` 等由负责匹配与准入的会话维护，本会话未触碰。

| 文件 | 性质 |
|---|---|
| `pilot/activity-plan.mjs` | **修复**：新增 `batchEntities()`；`buildChangePlan` 构造并传入 `relations`；`operation()` 参与方段重写为 anchor/kept/dropped/isolated；条件性输出 `isolated` |
| `pilot/activity-check.mjs` | **修复**：`projectOperation` 的 `changes` 仅在非空时带 `isolated` |
| `pilot/tests/cloud-entity-compat.test.mjs` | 新增：13 项反例回归 E1–E13 |
| `pilot/tests/cloud-harness.mjs` | 新增：C/E 系列共用隔离库夹具（不参与 glob 收集） |
| `pilot/tests/cloud-write-compat.test.mjs` | 重构：改为从 `cloud-harness` 导入夹具，行为不变 |
| `workbuddy-daily.cmd` | 修复（上一轮）：Node 24 路径回退，保留原首选路径与版本校验 |
| `README.md` | 文档（上一轮）：执行机配置清单加 Node 24 路径核对项 |
| `pilot/WORKBUDDY-B9-DAILY.txt` | 文档：第 1 步 Node 路径口径、第 4 步摘要口径 |
| `pilot/WORKBUDDY-B9-PROMPT.txt`、`pilot/WORKBUDDY-B9-LAUNCH.md`、`pilot/WORKBUDDY-DAILY-PRODUCTION.txt`、`pilot/B9-WORKBUDDY.md`、`pilot/DELIVERY.md` | 文档：Node 24 路径口径统一 |
| `pilot/DAILY.md` | 文档：`frozen.review` 摘要口径澄清 |
| `pilot/B9-WRITE-COMPAT.md` | 本报告：推翻旧结论并更新 |

**未改动**：准入、实体匹配、识别、前端、数据库结构、受信函数 SQL、任何守卫。已删除临时垫片 `pilot/local/node22-regexp-escape.mjs`（改用真 Node 24 后不再需要）。