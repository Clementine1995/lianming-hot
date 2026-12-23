# WorkBuddy 日采操作说明

B9 生产接入和恢复见 [B9-WORKBUDDY.md](B9-WORKBUDDY.md)。通过生产验证后，原任务只使用 [WORKBUDDY-B9-DAILY.txt](WORKBUDDY-B9-DAILY.txt)。新版由 `cloud-daily.mjs` 在首次规划前调用 `--recognize`，再核对冻结计划、受保护事务、真实回执和独立回读。下文两表流程只用于旧版对照，不可用作 B9 生产入口。

唯一日采任务为 `5095a1e4-e5e8-44d7-a440-0f991cb59eb4`，北京时间每日 21:00。按[配置补丁](WORKBUDDY-PATCH.md)核对并保存[正式任务正文](WORKBUDDY-ACTIVE.md)全文。ACTIVE 仅代表定时器启用，须回读确认「执行模式 = 基础新增」「模型授权 = 关闭」。[精简版](../cloud-automation-prompt-short.md)和[完整版](../cloud-automation-prompt.md)默认只读，均不可直接替换正式任务。本页仅供核对。

## 程序负责日采，平台只负责启动与存储

- 唯一入口是 `pilot/daily.mjs`。Windows 用项目根目录的 `.\workbuddy-daily.cmd` 调用 Node 24，参数相同。按北京时间命名，正式用 `YYYY-MM-DD-dailyHHmmss`，试跑用 `YYYY-MM-DD-trialHHmmss`，分别记录采集进度。工作目录为 `pilot/local/daily/<批次号>/`。不要再手写文章编号、指纹、日期、分级规则或 SQL，不启动另一个抓取器。站点托管与原域名不随日采变化。
- 平台用 mode=read 按主键升序分页导出当天全列主表和扩展，含 withheld。在批次输出目录外新建私有快照 `{readAt,items,detailsAvailable:true,details}`，不预建 before.json。所有 JSON 用 UTF-8 无 BOM，保留原始类型和时间戳精度。核对行数和状态，确认管理权限涵盖全部状态时 withheld 为零正常。匿名数据、空主表、缺列或完整性不明则停止。
- 长短版均默认只读。只读试跑先用 [试跑说明](WORKBUDDY-TRIAL.md)。执行基础新增须单独确认授权、备份、唯一索引、单一写入窗口及真实回读能力。没有权限就报告，不申请提权，不让模型或临时脚本替代受信步骤。
- 保留已核一手依据。程序自采的可信媒体单篇完整正文，只有明确转述官方宣布或官宣、写明双方、发布或商品动作和活动市场，且通过时效、传闻和重复检查，才可支持基础新增。泛称「推出」或搜索摘要不足。媒体转述不作一手证据，不据此放行攻略、日历或模型调用。

## 本批文件与验收

| 阶段 | 命令或文件 | 核对内容 |
|---|---|---|
| 预检 | `.\workbuddy-daily.cmd --check` | 只查本机环境，不请求模型或云库。首次运行 localRows 为零可继续，无需初始化本地站点 |
| 扫描 | `.\workbuddy-daily.cmd --scan --managed "<完整快照路径>" --batch <批次号>` | 核对 before.json、raw.json、queue.json 和 discovery.json，按 sources.json 记录来源和缺口。分列正文完整数 complete、图文公告数 posters、超限待续读 deferred 和总待核 pending。deferred 已包含在 pending 内。OCR 或封面候选数不计作已确认数量 |
| 审核材料 | checks.json、materials.json | 仅授权审核者可在首次规划前准备。缺证留待核，不由日采补写 |
| 规划 | `.\workbuddy-daily.cmd --plan --batch <批次号>` | 首次实测封面，检查 manifest.json、admission.json、evidence.json、review.json。同批再次规划复核冻结计划与摘要，材料有变须开新批 |
| 可选模型 | `.\workbuddy-daily.cmd --live --batch <批次号>` | 模型关闭时跳过，不影响基础新增。仅限明确授权付费且本机开关和原账本有效，攻略候选另审 |
| 按权限新增 | admission.json 的 items | 核实授权、写入条件和当天基线，按顺序用 mode=write 逐条原样执行 sql，每条须核对 RETURNING 唯一 id、url 和 mode=read 回读才可继续。空计划不写，回执保存空数组 |
| 核对 | `.\workbuddy-daily.cmd --reconcile --batch <批次号>` | 按成功顺序提供 receipts.json 对象数组（即使仅一条）及相同口径重新导出的完整 after.json。验收通过后按 base-check.json 的 actual.inserted 报新增，另报 latest（最新可见）、actual.featured（推荐可见）和 rows 中的 latestPosition（最新位置）。cloudWrites 仅统计本机程序直接写库 |
| 独立 A6 审核 | delivery.json、`.\workbuddy-daily.cmd --details --batch <批次号>` | 交授权审核者生成 a6.json，若无合格项则查看 a6-skipped.json 并停止。日采不写 collab_details |
| 扩展验收 | final.json、`.\workbuddy-daily.cmd --verify-details --batch <批次号>` | 已获独立授权并实际回读后才核对 final-check.json，保留原有回退批次 |

独立审核者可在规划和可选模型步骤完成后，根据 evidence.json 按同批 inputHash 另交 decisions.json，运行 `--plan` 离线复核。此后本批不得再付费。

每次核对本轮成功退出码、上海当日批次及摘要。跨日或输入变更须重新核读。真实回执只记连续成功前缀，冲突、超时、零行、无返回或不符立即暂停，按原网址只读复查并报告，禁止盲重试或补造回执。未交付和未批准分列，缺少展示证据不能宣称上线。

全项目北京时间每个自然日总费用上限 1 元。保留原账本、缓存、锁和未知用量保护。模型不可用时不付费，独立核实的活动、图片和基础计划可分别核对。预留、估算、已对账实扣分别报告。所有私有文件仅存本机，不上传静态站点。
