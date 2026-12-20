# 独立日采与本地站点

项目根目录使用 Node 24 和 `npm ci` 安装的依赖。核心入口为 [daily.mjs](daily.mjs)。程序自行从 [sources.json](../sources.json) 采集，核实、选稿、去重、推荐、封面、日历、攻略和展示验收使用同一批主链接。发布网页、更新任务和变更数据库是三项独立操作。

## 离开 WorkBuddy 运行

| 想做的事 | 命令 |
|---|---|
| 检查站点、锁与本日预算，不查询余额 | `npm run daily -- --check` |
| 第一次可选，从当天完整、可信的两表快照保留现有 ID 和撤回项 | `node pilot/daily.mjs --init-local --from "完整快照.json"` |
| 一次本地日采，联网读取公开文章和图片，模型关闭 | `npm run daily:local` |
| 限范围验证，省略源限制时才会主动回补掉出列表的旧主文 | `npm run daily:local -- --sources socialbeta-index,nowre --limit 5` |
| 首次缺静态包时构建，不需要云库 | `npm run release:build` |
| 本机查看正式界面 | `npm run preview:snapshot` |
| 不导入、不改库，只读查看一份已有快照 | `npm run preview:snapshot -- --snapshot "快照.json"` |
| 不联网，运行公开格式的合成回归 | `npm run pilot:test` |
| 保有原始样本的本机可回放 12 月 19 日新稿和存量两种情况 | `npm run daily:replay` |

程序默认在 `pilot/local/site.json` 持久保存独立本地站点。首次没有站点文件时可从空库开始。已有存量时请在第一次保存前初始化，初始化拒绝覆盖现有站点。没有原库也能采集，但空库无法判断其他环境已有哪些条目。初始化和本地回退都不会同步到线上。浏览器访问 [本地站点](http://127.0.0.1:8323/)，重启服务加载更新。服务只提供启动时的公开字段，不开放管理页、私有文件或远端数据库连接。远程图片和原文需要外网。

`--local-run` 等同本地采集、规划、保存与回读。只把已确证并查重通过的基础条目加入本地站，未核图保留为报道，攻略和节点仍须单独审。优先核实版权方公告或追溯报道引用的品牌官网。对自采且明确转述官宣的报道，程序还可按下文规则审核基础记录。缺证、重复或已结束时允许新增为零。未核对图片归属时推荐也可能为 0。需要逐条补证时，先走下面的分步流程。

## 自动核实的范围

- **品牌公开动态**　正式日采默认读取 [sources.json](../sources.json) 内的 `brand-posts`。按上海日期检查最近 14 天的新浪公开账号页，公告、正版授权、周边上新等可不含「联名」。新稿通常预留四分之一给这组，按信号强度分档，同档按账号轮转，空位互补。最近三个自然日已成功核读且列表摘要未变的帖子降权。上次失败、未读或列表有变可重新核读，不继承上次批准。
- 账号需要核实数字 ID、昵称、企业认证和角色。仅 `brand` 自有公告可进入基础审核，`channel` 和 `lead` 只供查漏。列表与详情的主体、时间、主链接、文本前缀必须一致。正文需有同句合作双方、实物、发布动作和活动市场。认证地址、发布地点、角色之间的「×」均不能代替证据。缺证留在 `queue.json`，不自动填活动期，不向商品模型开放新浪域名。封面核查、查重和实际回读沿用原流程。
- 扫描回执的 `brandPosts` 分列入队、尝试读取、成功核读、待续读和失败账号数。单个账号失败不影响其他来源。查看 `discovery.json` 内该组的 `accounts` 可定位失败入口，`queue.json` 说明正文待核原因。配置中的账号仅决定从哪里找线索，不限制新 IP。

- 新创华指定栏目有正文时，沿用正文同句核对双方与发布动作。品牌动态的纯图片公告只认自采、近 30 天、列表和详情同标题同日期且明确双方及上线或发售动作的国内公告。复测公告专属卡图和首张海报，内容变更、冲突、缺证保持待核。Windows 自带的简体中文 OCR 只用于排查首图疑点，未识别时不自动放行。图片公告不生成正文、价格、活动日期或付费输入，缺少实体活动证据时只作报道。
- 媒体链接仅跟进 `sources.json` 中 `publishers` 核过归属的品牌新闻栏目。当前接入麦当劳中国新闻页。需同品牌同市场，官网发布日期不晚于报道且相差不超过 7 天。核对官网和报道共有的完整发布句及商品线索，仍要通过正文核验和查重。社交账号和任意跳转无法证明发布身份。新增栏目需先核清运营主体、域名、路径和正文范围。不限制采集的 IP。
- **明确转述官宣的基础记录**　仅限自采的 SocialBeta、游民星空、游研社、NOWRE、新京报、经济参考报和中关村在线单篇公开原文，报道距今天最多 14 天。核实当天版本，标题与正文均须对上双方，正文同句须有合作方明确宣布、合作与发布或商品动作，并能核实市场。泛称推出、搜索摘要、盘点、传闻、撤回、过期、冲突与重复均不通过。原句保留在本批私有计划的 `report`，不会写入主表，不用作一手证明、确定日期、付费输入或攻略。封面另按[图片核验](COVERS.md)判定。
- 统计时将完整文字正文 `complete`、已取到的图片公告 `posters`、待核总数 `pending` 和其中因批次容量待续读的 `deferred` 分开。合格基础新增看 `admission.json`，实际新增须以真实回执和回读为准。

## 分步采集、审核和保存

每次 `npm run daily:scan` 自动生成上海当天唯一批次，可用 `-- --batch YYYY-MM-DD-后缀` 显式指定。后缀 1–40 个字母、数字、短横线或下划线。下面的 `<批次号>` 取终端本次返回的 batch。文件均在 `pilot/local/daily/<批次号>/`。原稿、账本、审批、快照及 SQL 不入 Git，不可随网站发布。

1. **取证**　`before.json` 保存基线，`raw.json` 记录单篇原文，`discovery.json` 列出列表失败、未读和存量缺口，`queue.json` 逐条给出身份、版本和原因。以实际活动市场优先国内，按来源轮转，单批最多 100 篇。全量日采给可读存量缺攻略条目留约两成名额，空位互补。已收录的关联链接不占新稿名额。同日优先未读链接，管理模式试跑用 `YYYY-MM-DD-trialHHmmss`，正式用 `YYYY-MM-DD-dailyHHmmss`。两者分别记录进度，旧版混合进度文件保留但不再读取。调度开关、权限和网络故障都可能造成漏采，请查看各源实际数字。
2. **核实**　按版本在 `checks.json` 补核角色、市场与一手出处。可运行 `node pilot/daily.mjs --inspect --batch <批次号>` 实测并查看 `candidates.json`，按[封面说明](COVERS.md)准备同目录的 `materials.json`。不要在原始文件里挑选条目、指定推荐级别或指纹。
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
    "version":"取自本批 queue.json 同一主链接",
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

## 可选的付费审核

所有本地模型请求共用同一持久账本与锁。依据 Asia/Shanghai 自然日计费，每天**全项目合计不超过 1 元**。先按输入未命中、最大输出保守预留，有可信用量后按高峰估价逐笔向上取整。跨午夜两日均保守计入，用量未知跨日也停付。旧机无日期结转 0.488440 元只入历史，累计预留 0.614928 元不能当成本日扣费。actualYuan 未对账为 null。真实费用以平台账单为准，其他项目或另一台机器共用密钥的外部请求不在本账本内。

只有获准付费并已核验本机原账本、私有密钥和 `pilot/local/deepseek.json` 的 collect 为 true，才在冻结后、审批和写入前使用 `node pilot/daily.mjs --live --batch <批次号>`，可加 `--max-calls 2`。缓存按请求复用，同日可按缺口补跑。停付或无模型时保留主表、封面与日历审核，不清账、不删锁，不用另一入口重发。真实金额与估算、预留分别记录。

## 可替换的存储与定时器

任何能运行 Node 的调度器都可以调用同一程序。管理模式在 `--scan` 加 `--managed "完整快照.json"`，接受当日按 ID 升序的完整两表 `{readAt,items,detailsAvailable:true,details}`，须包含所有字段和撤回行。不能用公共快照代替，也不能用本地空库兜底。受信端负责核对权限、行数、备份和唯一约束。线上存储暂时不可用时仍可独立采集到本地，恢复后用当日新基线复核，禁止直接上传本地 ID 或照搬旧计划。

程序本身无云写权限。受信存储端仅在获准时按顺序应用本批 `admission.json` 的受保护单条语句，提交实际 `receipts.json` 数组和 `after.json`，由 `--reconcile --batch <批次号>` 核对。`base-check.json` 按实收回执报告 `actual.inserted`。`latest`、`actual.featured` 和 `rows[].latestPosition` 用正式站规则统计本批新增在最新、推荐中的可见性及最新列表位置。零返回、超时或部分成功都先停下回读，不重试。恢复主表需基于受信备份复核实际新增 ID 和后续引用，禁止整表覆盖。扩展须另审，按 [A6](DELIVERY.md) 的 apply、rollback 及 `--verify-details` 验收。既有 WorkBuddy 任务按[只读试跑](WORKBUDDY-TRIAL.md)与[原任务补丁](WORKBUDDY-PATCH.md)操作，本地修改不会自动生效。
