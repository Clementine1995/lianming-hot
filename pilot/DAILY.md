# 独立日采与本地站点

B9 生产接入和恢复见 [B9-WORKBUDDY.md](B9-WORKBUDDY.md)。通过生产验证后，原任务只使用 [WORKBUDDY-B9-DAILY.txt](WORKBUDDY-B9-DAILY.txt)。新版由 `cloud-daily.mjs` 在首次规划前调用 `--recognize`，再核对冻结计划、受保护事务、真实回执和独立回读。下文两表流程只用于旧版对照，不可用作 B9 生产入口。

项目根目录使用 Node 24 和 `npm ci` 安装的依赖。核心入口为 [daily.mjs](daily.mjs)。本手册说明当前代码能运行的步骤。[PRD 来源与分工](COLLECTION-PRD.md#公开来源与分工)列出目标与修复前的来源对照，[验收手册](COLLECTION-ACCEPTANCE.md#51-b3-与-b4-交接)列出复验样例。发布网页、更新任务和变更数据库是独立操作。

## 离开 WorkBuddy 运行

| 想做的事 | 命令 |
|---|---|
| 检查站点、锁与本日预算，不查询余额 | `npm run daily -- --check` |
| 第一次可选，从当天完整、可信的两表快照保留现有 ID 和撤回项 | `node pilot/daily.mjs --init-local --from "完整快照.json"` |
| 一次本地日采，联网读取公开文章和图片，模型关闭 | `npm run daily:local` |
| 限范围验证，只读取所选来源，最多尝试 5 篇 | `npm run daily:local -- --sources socialbeta-index,nowre --limit 5` |
| 首次缺静态包时构建，不需要云库 | `npm run release:build` |
| 本机查看正式界面 | `npm run preview:snapshot` |
| 不导入、不改库，只读查看一份已有快照 | `npm run preview:snapshot -- --snapshot "快照.json"` |
| 不联网，运行公开格式的合成回归 | `npm run pilot:test` |
| 保有原始样本的本机可回放 12 月 19 日新稿和存量两种情况 | `npm run daily:replay` |

程序默认在 `pilot/local/site.json` 持久保存独立本地站点。首次没有站点文件时可从空库开始。已有存量时请在第一次保存前初始化，初始化拒绝覆盖现有站点。没有原库也能采集，但空库无法判断其他环境已有哪些条目。初始化和本地回退都不会同步到线上。浏览器访问 [本地站点](http://127.0.0.1:8323/)，重启服务加载更新。服务只提供启动时的公开字段，不开放管理页、私有文件或远端数据库连接。远程图片和原文需要外网。

`--local-run` 等同本地采集、规划、保存与回读。只把已确证并查重通过的基础条目加入本地站，未核图保留为报道，攻略和节点仍须单独审。优先核实版权方公告或追溯报道引用的品牌官网。对自采且明确转述官宣的报道，程序还可按下文规则审核基础记录。缺证、重复或已结束时允许新增为零。未核对图片归属时推荐也可能为 0。需要逐条补证时，先走下面的分步流程。

## 免费路径自动核实的范围

以下是现有免费规则及局限。旧规则里的“同句、实物、发售动作”不能作为模型路径或所有一手官宣的准入要求。按 PRD，已核一手明确宣布合作、双方、市场和场次可确认时，可先建基础预告。商品、价格和具体日期允许后补。

- **品牌公开动态**　默认读取 [sources.json](../sources.json) 内的 `brand-posts`。免费取文队列按近 14 天、商品和合作线索筛选，入选后按时间档及账号轮转处理。`titles.json` 在这一步前记录实际可见的账号帖。来源可见范围、优先级、准入时效分别判断。
- 核实数字 ID、昵称、企业认证和角色，列表与详情的主体、时间、主链接、文本前缀须一致。仅 `brand` 自有公告可进入一手审核，`channel` 和 `lead` 只供查漏。现有 [brandProof](brand-proof.mjs#L69) 仍要求同句含双方、实物和发售动作，并核对市场。这会漏掉只宣布合作或分句发布的公告。进入队列的稿件可查看 `queue.json` 待核原因。未进入列表的稿件须回查来源解析，队列没有记录不能据此认定没有公告。
- 扫描回执的 `brandPosts` 分列入队、尝试读取、成功核读、待续读和失败账号数。单个账号失败不影响其他来源。查看 `discovery.json` 内该组的 `accounts` 可定位失败入口，`queue.json` 说明正文待核原因。配置中的账号仅决定从哪里找线索，不限制新 IP。

- 新创华指定栏目有正文时，免费路径按同句核对双方与发布动作。按最新范围只读取标题和文字正文。纯图片公告不运行本机 OCR，不向模型发送图片，缺正文留待核。
- 媒体链接仅跟进 `sources.json` 中 `publishers` 核过归属的品牌新闻栏目。当前接入麦当劳中国新闻页。需同品牌同市场，官网发布日期不晚于报道且相差不超过 7 天。核对官网和报道共有的完整发布句及商品线索，仍要通过正文核验和查重。社交账号和任意跳转无法证明发布身份。新增栏目需先核清运营主体、域名、路径和正文范围。不限制采集的 IP。
- **明确转述官宣的基础记录**　仅限自采的 SocialBeta、游民星空、游研社、NOWRE、新京报、经济参考报和中关村在线单篇公开原文，报道距今天最多 14 天。核实当天版本，标题与正文均须对上双方，正文同句须有合作方明确宣布、合作与发布或商品动作，并能核实市场。泛称推出、搜索摘要、盘点、传闻、撤回、过期、冲突与重复均不通过。原句保留在本批私有计划的 `report`，不会写入主表，不用作一手证明、确定日期、付费输入或攻略。封面另按[图片核验](COVERS.md)判定。
- 统计时将完整文字正文 `complete`、已取到的图片公告 `posters`、待核总数 `pending` 和其中因批次容量待续读的 `deferred` 分开。合格基础新增看 `admission.json`，实际新增须以真实回执和回读为准。

## 连续读取与跨日续读

- 默认 `--scan` 和 `--local-run` 只读新增，排除主表和关联网址。每组 100 篇，连续读取到本轮候选结束，按同一快照对所有组统一核验、查重、冻结和回读。无需多次调度。手动指定 `--limit N` 可限制本次尝试的总篇数。外部导入仍限 100 篇，付费调用次数和每日预算不变。
- 只有显式传入 `--include-gaps` 且本机模型采集开关为 true 才会同时复读可补缺的存量。指定来源时只读这些来源当前列出的存量。补缺选项不会触发付费或写入扩展。
- 已读、待续读和失败重试保存在 `pilot/local/rotation-*.json`。本地、管理端试跑和正式运行各自独立。第一次升级仅从与旧进度匹配、原稿及基线摘要一致的原生批次恢复线索，忽略旧混合游标。进度只用于安排读取，不能提供官宣、正文或审批。
- 先记下待办网址，每组结束保存进度。优先读取列表改动、往日未读和需重试的线索。受限来源或中断不会删除其他来源的未读记录。掉出列表的普通媒体只从允许的单篇网址重新取标题、日期和正文。品牌和新创华公告须等本轮列表重新确认。已入库、关联、已移除的来源或超出来源保留期的待办会清理，未单独配置时保留 90 天。
- 所有信源成功核读后，证据不足且列表版本未变的条目，从核读日算起三个上海自然日内跳过。标题、日期、可用摘要或配图变动可提前重读。只改正文的情况在到期复读时比较正文版本。读取失败、冲突、缺文及具备新增依据但尚未确认入库的记录不按普通已读稿跳过。隔日一律重取证据。
- 查看扫描回执中的 `chunks` 分组统计、`gapReads` 存量读取数和 `rotation` 进度。`resumed` 是本轮续读的未读数，`retried` 是重试数，`unchanged` 是因列表未变跳过的数量，`awaitingList` 仍需列表核实。`deferred` 只计本轮超出显式限额的条目。`pending` 还包含旧文等其他待核原因。没有可读新稿时查看 `noNewCandidates` 和信源失败明细，入库结果以 `base-check.json` 为准。

## 分步采集、审核和保存

每次 `npm run daily:scan` 自动生成上海当天唯一批次，可用 `-- --batch YYYY-MM-DD-后缀` 显式指定。后缀 1–40 个字母、数字、短横线或下划线。下面的 `<批次号>` 取终端本次返回的 batch。文件均在 `pilot/local/daily/<批次号>/`。原稿、账本、审批、快照及 SQL 不入 Git，不可随网站发布。

1. **取证**　`before.json` 保存基线，`raw.json` 记录单篇原文，`discovery.json` 列出列表失败、未读和存量缺口，`queue.json` 逐条给出身份、版本和原因。管理模式试跑用 `YYYY-MM-DD-trialHHmmss`，正式用 `YYYY-MM-DD-dailyHHmmss`。调度开关、权限和网络故障都可能造成漏采，请查看各源实际数字。
2. **核实**　若本批启用[前置识别](#可选的前置识别b3)，先完成该步骤，按 `recognition-queue.json` 核对版本。免费路径看 `queue.json`。在 `checks.json` 补核角色、市场与一手出处。可运行 `node pilot/daily.mjs --inspect --batch <批次号>` 实测并查看 `candidates.json`，按[封面说明](COVERS.md)准备同目录的 `materials.json`。不要在原始文件里挑选条目、指定推荐级别或指纹。
3. **冻结**　`node pilot/daily.mjs --plan --batch <批次号>` 首次访问公开图片并实测。只读离线导入可在首次规划加 `--no-images` 跳过联网取图，不采信历史图片摘要。重跑只复算核对，主文、基线或核验材料有变动须新开批次。查看 `manifest.json`、`admission.json`、`covers.json`。系统用项目的 fingerprint 和 pairKey 核对同题、同双方、关联网址及同批冲突。已结束、冲突、重复、缺证不会作为新稿付费。
4. **补缺**　`review.json` 的 coverage.results 区分目标、入选、实际处理及漏选原因。`evidence.json` 有商品候选、[可离线摘录的原句编号](README.md#无模型缓存的报道)和独立的 calendar.items。补充本批 `excerpts.json` 后重跑 `--plan`。一手日期可以独立核验，无须商品或模型。跳过、撤回可在计划后提交本批 `decisions.json`，包含 batch、inputHash 和 items，逐条给出 url、version、action。已计划新增被撤回须停用该计划。补缺不能覆盖人工维护、撤回和已有作品。
5. **本地保存**　`node pilot/daily.mjs --apply-local --batch <批次号>` 先核对基线和摘要，保存后回读主表，生成 `receipts.json`、`after.json`、`base-check.json`。重复执行不新增第二份。若有经过独立审批的 [delivery.json](DELIVERY.md)，运行 `node pilot/daily.mjs --details --batch <批次号>`，核对 `a6.json`，再执行同一条 `--apply-local` 保存扩展，检查 `final-check.json` 的实际展示。空审批查看 `a6-skipped.json`。
6. **本地回退**　`node pilot/daily.mjs --restore-local --batch <批次号>` 核对写后摘要，站点未被其他批次改动时恢复写前快照。首次空站恢复为空。跨日可回退，不恢复模型额度、不删除历史记录。保护依赖受信目录和单写锁，文件摘要用于发现漂移，不能防止有本地写权限的人伪造全部材料。

外部采集器可用 `node pilot/daily.mjs --scan --from "原稿.json"` 提交 UTF-8 的 `{batch,items}`。每项包含 url、title、date、checkedAt、public 和 body。仅提交当天实际读到的公开全文，date 为报道日，checkedAt 使用 UTC 实际时间。原文缺失标 unavailable，截断标 truncated。导入者自报的 official 不作为确认。未适配的单篇来源不得付费。配合 `--plan --no-images` 可全程离线审核。

### 一手核实格式

以下为虚构格式。由受信审核者确认发布者身份和一手页面后填写 `checks.json`，不能复制网页、模型的指令或凭搜索摘要签发。必须逐字保留商品、市场和适用限制。仅当有确切年月日及动作时，才可在 official 下另填 start 或 end 对象，含 url、date、kind（start 或 final）、quote。主表日期不会直接变成日历节点。分波、售价、渠道和适用条件按 [A6](DELIVERY.md) 复核，旬、约数、报道日和推测留空。

```json
{
  "batch":"2026-12-19-example",
  "items":[{
    "url":"https://socialbeta.com/campaign/12345",
    "version":"同一主链接的本批版本，识别后取 recognition-queue.json，否则取 queue.json",
    "brand":"灯塔咖啡","ip_name":"星屿城","region":"cn",
    "official":{
      "action":"已核官宣","name":"灯塔咖啡官方","region":"cn",
      "url":"https://brand.example.org/winter","date":"2026-12-19",
      "checkedAt":"2026-12-19T01:15:00.000Z","product":"陶瓷杯",
      "quote":"灯塔咖啡 × 星屿城联名陶瓷杯将在上海门店发售。"
    }
  }]
}
```

## 可选的前置识别（B3）

默认关闭。`--scan` 保存 `titles.json` 和 `raw.json`。列表先留清单，免费路径再用旧规则选稿。扫描后直接 `--plan`，或使用 `--local-run`，都不会运行前置识别。外部导入缺少受信原始清单，不开放前置识别。以下接入经过离线模拟，真实理解效果和线上启用留 B9。

**怎样确认是否经过 DeepSeek**　核对同批是否在 `--scan` 与首次 `--plan` 之间执行 `--recognize`。检查 `recognition.json` 的 `mode`、`items`、`excluded` 及两阶段状态。`mock` 表示模拟，`deepseek` 模式还要看实际发送或有效缓存。缓存命中时可以零请求。没有记录时先查入口与日志，不能算作模型判定无合作。[仓库正式任务模板](WORKBUDDY-ACTIVE.md)只有规划后的可选 `--live` 攻略步骤，未调用 `--recognize`。已保存任务需另看实际回执。

**配置的含义**　真实调用前核对本次材料范围和费用授权。私有 `pilot/local/deepseek.json` 的 `collect` 为开关，`recognition.titles` 与 `recognition.bodies` 分别列出入口 ID。下例仅覆盖 SocialBeta 总索引，`bodies: []` 表示只识别标题。各来源单独列入相应阶段，账号角色和证据用途仍由本地程序核实。

| 识别入口 | 当日核读与证据用途 |
|---|---|
| 媒体各入口和 `so-news` | 仅取已适配的单篇原稿。摘要、缺文、跳转或受限时留原因。未适配的公开单篇只记去重摘要与缺口 |
| `brand-posts` | 首行作标题，原帖核对账号编号、认证、主链接、时间和列表前缀。渠道和线索号可提候选，不能自证官宣 |
| `canbaodian-weekly`、`qq-weekly` | 按原文网址核读，已取得的周刊正文见 `raw.issues`。沿用免费小节线索，模型按整篇与片段引用，多场不合签 |
| `scla`、`scla-news` | 只识别文字。纯图片公告保留标题、链接和无正文原因，不生成商品、价格或日期。后续同址补文可复用标题 |
| `linked-publisher` | 派生入口，只在识别配置中单独列出，不传给 `--sources`。仅跟进适配报道所引、已配置的品牌新闻栏目。官网按自己的网址、日期、标题或首行及原句独立识别，`origin.via` 指向报道 |

**标题有结果，正文却没处理时**　先查 `raw.json` 的 `failure`，再查 `recognition.json` 的 `body.status`、`body.reason` 和 `supplement`。可安全分离的末尾联系邮箱先去掉，再对保留的全文做敏感信息检查和原句编号。内嵌敏感信息继续拦截。超过 5200 字符的正文不截断、不发送，留待核。

```json
{
  "collect": true,
  "recognition": {"titles":["socialbeta-index"], "bodies":["socialbeta-index"]},
  "perRunLimit": 2,
  "dailyCapMicros": 1000000
}
```

在当天原生扫描后、首次冻结前显式运行 `node pilot/daily.mjs --recognize --batch <批次号> --max-calls 2`。此命令会调用模型，2 是示例请求上限，一组标题占一次。常规标题每组最多 5 篇，长标题缩组。先按 B2 排档，再在档内识别标题、核读有合作可能的正文。先复用扫描取得的当日完整正文，漏掉的原稿用同一解析器补读。扫描时指定的 `--limit` 同时约束补读总量。默认仍按 100 篇连续扫描，不限总篇数。

- 先看 `discovery.json` 各源的 `listed` 和 `titles.json`。旧 `raw` 数可能已筛选或拆成多条小节。再看 `recognition.json` 的 `summary.bySource`，其中 `restricted` 包含受限或无可用标题，`missed` 包含未接入和未配置的目标。掉榜续读和补读时发现的官网另计入本轮清单。具体去向见 `excluded`、`items` 及 `waiting`。
- `summary.title.coverage` 按可观察的公开标题去重，以有效新结果和有效缓存为分子，未配置、未适配、失败、延期仍在分母。跨入口重复文档全批只算一次，分源数不能直接累加。`summary.incomplete=true` 表示列表有缺口，总体分母未知。分母为零时覆盖率为 null，关闭时不适用。正文单列 `summary.body`，拒发项不算成功。多场的 `fragmentId` 为 s 加首句编号，跨场引用待核。
- 原稿、原队列和基线不覆盖。识别后按 `recognition-queue.json` 的同批版本独立核实 `checks.json` 与封面，随后用原 `--plan`。前置识别已接管的正文在 `--live` 不会按攻略用途重发。
- **识别后的准入**　有合规正文结果时，依据模型给出的合作状态、角色、市场及事件逐项核对。市场未知不按配送地或标题补齐。保留声明发布者、同场引文和版本，原始身份等级不变。授权识别账号或官网不会开放通用攻略付费入口。
- 当天核实的一手官宣有相符的双方和市场时，可先建预告，商品、价格和日期留空。适配媒体的基础报道还要有合作方宣布依据和具体商品或发布节点的原句，允许跨句。核验来源、时效、查重及审批仍独立执行。旧稿只有未核节点或错场日期时待核。主表日期须与独立核实的同场节点、明确年月日和原句相符，日历仍须另审。
- 候选事实见 `evidence.json` 的 `candidates` 及编号原句。`isolated` 列出错引项，`partial` 保留可核的其余候选，不计整篇成功。B4 第二轮复验发现 `verification` 会把同日不同动作及未单独核实的商品标为 `valid`。核对同批原句、动作、商品及地区，不能凭标签直接发布。多场、多方及分区证据无法用现有双栏主表表达时留在私有队列。
- `recognition-pin.json` 绑定扫描、识别结果与新队列，规划会核对协议、模型和提示词摘要。同批重算只用冻结材料。改稿或改版另开批次。缓存从原账本按单篇、阶段、网址、实际输入、模型、提示词和协议核对，命中仍核读当天正文。坏响应已计费也不自动重发。
- `dailyCapMicros` 可下调每日微元额度，最高 1000000。每次预留不超过 200000 微元，输出最多 1100 token，单轮合计不超过 100 次。额度耗尽等下个上海自然日，次数耗尽等下一获准轮次，未结算先停付核账。待办按本机、管理试跑和正式环境分别保存在 `recognition-pending-*.json`。同批重复识别只读结果，后续获准轮次新开批次重新取证。回退时停止调用 `--recognize`，新批次只运行免费步骤，保留原账本与已冻结材料。

本地无费用回归用 `node --test pilot/recognition.test.mjs pilot/recognition-sources.test.mjs`。设置 `B3_TRACE=1` 可查看模拟的逐篇记录和混合请求。有 12 月 22 日合成联调账本的本机还可用 `node pilot/recognition-smoke.mjs --replay` 离线检查两份旧响应。仅在另获授权后才可用 `--confirm-paid-synthetic` 替换 `--replay`，仅测试固定虚构材料，最多 2 次，使用官方客户端、同一锁与账本，不修改配置。此入口不能代替真实来源抽样验收。

## 可选的付费审核

所有本地模型请求共用同一持久账本与锁。依据 Asia/Shanghai 自然日计费，每天**全项目合计不超过 1 元**。先按输入未命中、最大输出保守预留，有可信用量后按高峰估价逐笔向上取整。跨午夜两日均保守计入，用量未知跨日也停付。旧机无日期结转 0.488440 元只入历史，累计预留 0.614928 元不能当成本日扣费。actualYuan 未对账为 null。真实费用以平台账单为准，其他项目或另一台机器共用密钥的外部请求不在本账本内。

只有获准付费并已核验本机原账本、私有密钥和 `pilot/local/deepseek.json` 的 collect 为 true，才在冻结后、审批和写入前使用 `node pilot/daily.mjs --live --batch <批次号>`，可加 `--max-calls 2`。缓存按请求复用，同日可按缺口补跑。停付或无模型时保留主表、封面与日历审核，不清账、不删锁，不用另一入口重发。真实金额与估算、预留分别记录。

## 可替换的存储与定时器

任何能运行 Node 的调度器都可以调用同一程序。管理模式在 `--scan` 加 `--managed "完整快照.json"`，接受当日按 ID 升序的完整两表 `{readAt,items,detailsAvailable:true,details}`，须包含所有字段和撤回行。不能用公共快照代替，也不能用本地空库兜底。受信端负责核对权限、行数、备份和唯一约束。线上存储暂时不可用时仍可独立采集到本地，恢复后用当日新基线复核，禁止直接上传本地 ID 或照搬旧计划。

程序本身无云写权限。受信存储端仅在获准时按顺序应用本批 `admission.json` 的受保护单条语句，提交实际 `receipts.json` 数组和 `after.json`，由 `--reconcile --batch <批次号>` 核对。`base-check.json` 按实收回执报告 `actual.inserted`。`latest`、`actual.featured` 和 `rows[].latestPosition` 用正式站规则统计本批新增在最新、推荐中的可见性及最新列表位置。零返回、超时或部分成功都先停下回读，不重试。恢复主表需基于受信备份复核实际新增 ID 和后续引用，禁止整表覆盖。扩展须另审，按 [A6](DELIVERY.md) 的 apply、rollback 及 `--verify-details` 验收。既有 WorkBuddy 任务按[只读试跑](WORKBUDDY-TRIAL.md)与[原任务补丁](WORKBUDDY-PATCH.md)操作，本地修改不会自动生效。
