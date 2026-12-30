# 联名速递 B9 一次性接入和真实验证

请现在执行以下步骤，返回真实结果。保留本地全部未提交、未跟踪及忽略文件。不得运行旧迁移、旧适配器、手写写库 SQL、制造测试数据、重置预算、绕过证据或建立第二个定时任务。不自动回退。不要在对话中显示凭据、分享参数、账本明细、原始文章、模型响应或 SQL。

1. 在 D:\Documents\WorkBuddy\2026-12-01-19-39-16\lianming-hot 核对应用 wbapp_xJcfplAzA3ksc3kOcjhCiz、正式域名 https://lianming.app.workbuddy.host 、分支 codex/lianming-guide 含 9bc64e6。使用 workbuddy-daily.cmd 解析出的 Node 24 绝对路径（首选 D:\Program Files\nodejs\node.exe，缺失时回退 LM_NODE24、%NVM_SYMLINK%\node.exe、%NVM_HOME%\v24*；本机实测为 D:\Program Files\nvm\v24.16.0\node.exe，下文 node 均指它）。确认原任务 5095a1e4-e5e8-44d7-a440-0f991cb59eb4 仍是唯一 ACTIVE，Asia/Shanghai 每天 21:00，目录一致。备份其完整配置、正文和摘要到 .workbuddy/b9-backups 下新目录，验证可读。检查无在途或结果未知的写入。若已成功执行本次补跑，仅核对结果，不得重复。
2. 用 .\workbuddy-daily.cmd --check 确认原环境。只用 WorkBuddy 提供的 genie-baas 受信连接，mode=read 查 db/preflight.sql 和九表权限，核实 owner、RLS、历史攻略、撤回、序列、唯一约束、索引、两客户端只读且九表不可见。缺权限、无法保障事务或回退即停。运行 node pilot/cloud-daily.mjs install 一次。程序先双读 11 表、做本地隔离恢复验证，再通过单个受保护 DO 新建受限 SECURITY INVOKER 函数 public.lianming_b9_apply_v2(jsonb)（已装 v1 的环境也需安装一次 v2，保留 v1，不自动切换旧批次） 并在同事务撤销客户端执行权。已存在只核验，不覆盖。不得重做 v2 迁移。核对安装回读、前后数据相同。报错就停止，勿改用旧路径。
3. 用北京时间新批次 B（YYYY-MM-DD-dailyHHmmss），运行 node pilot/cloud-daily.mjs sample B 一次。仅本次选 SocialBeta 总索引小批，取最新管理基线、重读公开原文、复用经重验的已有缓存。程序先 --scan 再 --recognize，采用原 perRunLimit 和上海自然日全项目 ¥1 上限，未结算或余额异常停止。程序对已结算且缺关键依据或引用异常的正文最多补解析一次，与首轮共用同一预算。核对 recheck 和 waiting，延期由后续批次按当日原文续处理。不要改旧批次、反复开新批或手动重发失败请求。
4. 核对本批 recognition-queue.json。仅正文识别成功或同版缓存重验通过的候选可继续准入。延期、未授权、失败或仅部分识别的候选保留待核，禁止用标题、署名、报道规则或 checks.json 补签。优先查验 https://socialbeta.com/campaign/29287 中植村秀与《剧院魅影》的活动、原链接公告、上海市场与主办信息，也可核对 https://pitchina.com.cn/articles/shu-uemura-phantom-of-the-opera-unmask/ 的明确转述。核对两种剧名、品牌别称和现有来源，绝不重复建档。该报道只是候选，禁止为凑数指定入库。核对其他候选同理。按 pilot/DAILY.md 仅在核到真实一手公告及本批版本时提供 checks.json，不以媒体页充当官方，不改冻结数据，不手编审批。未确认的日期、商品、价格、渠道不公开。
5. 运行 node pilot/cloud-daily.mjs plan B，程序自动两次核对，确认无 review.json 复算异常。若 blocked，逐项说明阻断依据，不得提交。若 ready、executable=true、摘要一致，逐项核实本批全部操作均为获准、真实、可追溯的小批新增或补证且合计不超过 3 场，方可运行一次 node pilot/cloud-daily.mjs commit B D（D 为本批完整 digest）。不允许截断计划或跳过存疑项。空 ready 也运行该命令，只读回查。核实非零时有真实 RETURNING，独立只读回查 11 表，change-check.complete=true，计划、回执、回读、日报及四类数量逐项一致。超时或证据不全只运行 node pilot/cloud-daily.mjs probe B，停止，不得补写。
   图片按 [封面核验](COVERS.md) 检查。对照 covers.json 与受保护计划，确认新建带图和存量补图的主链接、正文版本、实测摘要及归属。存量补图仅填空值。回读后核对日报 experience.photos.added 和 filled，不以候选数代替实际写入数。

6. 真实写入后访问正式站，核对桌面和手机首页、最新、图片、详情、搜索别名、同场多稿、分享旧链接、收藏、关注、日历及撤回状态。未命中逐项标待观察。没有静态改动不发包。只有非零真实写入、对账和页面验证均通过，才对比备份并将 pilot/WORKBUDDY-B9-DAILY.txt 全文替换原任务正文，保留 ID、时区、21:00、工作目录、原权限和推送。保存后完整回读，按 UTF-8 LF 计算并比较 SHA-256，保存差异。未达到条件保留已备份的原任务状态，明确报告未切换。不要把本文件贴到定时任务。
7. 返回安装与备份结果、批次、调用/缓存/失败、当日估算和实扣状态、计划、真实回执、独立对账、真实新增/更新/来源/商品、站点实测、任务前后摘要及证据路径。未核实数字报未知，正文失败不算非合作。缺新建或补旧真实样本分别待验证。次日运行待观察。

## 事故恢复

停止新增写入和付费，原任务如有变动只从本次私有备份恢复并回读。先 probe 原批。仅在确认需要处置时运行 node pilot/cloud-daily.mjs rollback-plan B 生成私有条件回退计划，不会执行。正式处置前须另核授权及计划。只有完整前后证据、无后续变动或外部依赖时才允许由受信端执行生成的整个单条事务，涉及新记录时核准隔离策略。保留主键、网址、来源关系和审计，旧行仅还原本批补入字段并递增修订号。独立管理回读与 expected.json 逐表比较，并核实两客户端和站点的可见性。禁止删表或整库覆盖。
