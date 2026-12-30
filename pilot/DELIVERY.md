# 同批攻略和日历交付

仅供已授权的受信审核者使用。日常操作统一按 [日采手册](DAILY.md)，扩展应用仍按 [A6](../guide/RELEASE.md) 独立放行。首次生成计划可能读取公开原文并实测封面。下方命令不发起模型请求或写云库。使用 Node 24 绝对路径（由 `workbuddy-daily.cmd` 解析：首选 `D:\Program Files\nodejs\node.exe`，缺失时回退 `LM_NODE24`、`%NVM_SYMLINK%\node.exe`、`%NVM_HOME%\v24*`），Windows 可用 `& "D:\Program Files\nvm\v24.16.0\node.exe"` 代替下方的 `node`；PATH 上的 node 可能是 v22，缺 `RegExp.escape` 会直接崩。

## 1. 复读本批

统一入口使用 `pilot/local/daily/<批次号>/`。所有审核材料仅留受信本机。命令里的占位符请替换为实际值。

```powershell
node pilot/daily.mjs --batch <批次号> --plan
```

查看命令生成的本批 `evidence.json`。脚本按本批正文池和初始快照核对输入摘要，重算候选、原句和版本。所有批准都填文件最外层的 `inputHash`，包括只审日历的批次。内层 `calendar.inputHash` 仅用于核对日历材料。已计划新增若被跳过或撤回，废弃原计划并重开批次，已生效的修改须单独核实回退。

- `items` 是商品候选。没有模型缓存时可按 `pending` 编号准备本批 `excerpts.json`，格式见 [编号摘录](README.md#无模型缓存的报道)。过期版本、未结算请求不得用替代摘录覆盖。
- `calendar.items` 是从完整公开主文独立生成的日历待核清单，`calendar.skipped` 列出跳过原因。纯游戏联动、已导入攻略且尚无节点的活动均可复核，不要求商品、付款或模型候选。进入清单只代表需要审核。主文缺失、标题不符、撤回、人工维护、已核空节点和已绑定版本的关联攻略均保留原值。

## 2. 核实与批准

逐条检查真实回读 ID、原文主链接、双方、日期、市场和商品。新增行需同时核对主表实际 `RETURNING id,url` 和完整回读，存量只接本批原主文。关联报道、不同波次或标题有差异的记录需另核对。仅复制本批当前候选的 `version`，确认的原句序号从 1 起。任何价格须核实同款、同档、原币种及售价，套餐、赠品、换购和抽签须保留全部条件。仅有报道或未确定的渠道、售价、日期、限制不要批准。

实际打开一手公告，核实发布者、活动仍有效、公告日期和逐字短引文。同一公告的补充引文放在 `official.quotes`。公告价格引文需同时含同款商品名称以及售价。渠道、门店、赠品、获取方式、限定和活动时间所选原句须能逐字比回公告。每个节点的 `quote` 必须来自相应公告，保留日期、动作及波次，不得删去否定、例外或限定词。每波分别列明日期和适用范围。程序只能检查材料是否一致，发布者身份、原句真实性及适用条件仍由审核者负责。以当日实际核读时间填 `checkedAt`，跨上海自然日重新核读。

在本批目录写 `delivery.json`。以下是虚构示例，`receipts` 只列实际新增回执，存量补缺使用空数组。仅核验节点时用 `guide: []`，仅批准商品时用 `events: []`。

```json
{
  "batch":"2026-12-19-daily090000",
  "inputHash":"复制本批摘要",
  "receipts":[{"id":87,"url":"https://socialbeta.com/campaign/12345"}],
  "items":[{
    "id":87,"url":"https://socialbeta.com/campaign/12345","version":"复制当前版本",
    "action":"批准补缺","checkedAt":"2026-12-19T02:03:00Z",
    "brand":"灯塔咖啡","ip_name":"星屿城","region":"cn","guide":[1,2,3],
    "official":{
      "name":"灯塔咖啡官方","date":"2026-12-19","url":"https://brand.example.org/winter",
      "product":"陶瓷杯","quote":"灯塔咖啡 × 星屿城联名陶瓷杯2026年12月23日在上海门店发售。",
      "quotes":["联名陶瓷杯售价29元。"]
    },
    "events":[{
      "date":"2026-12-23","kind":"start","label":"发售","scope":"上海门店",
      "quote":"2026年12月23日在上海门店发售。"
    }]
  }]
}
```

- 节点只接受明确年月日或区间。原句缺年份时，须根据公告确认是公告同年并标明 `yearConfirmed: true`。上中下旬、发文日推断和模型猜测不得补为确定日期。局部截止用 `end`，明确整场结束才用 `final` 并填写 `whole: true`。
- 仅有场馆活动公告时，`official` 可用 `city`、`venue`、`occasion` 代替 `product`。须在同一原文及公告核实城市、具体场馆、IP 和同一周年或具名场次。只批准该活动的起止，不能据此批准票务或商品权益。

### 只批准日历

在同一 `delivery.json` 的 `items` 里，每个 ID 至多出现一次。需同时核实完整商品和日期时使用上方的商品候选。只从 `calendar.items` 补节点时使用该条的日历版本、`kind: "calendar"` 和空的 `guide`，例如以下虚构对象。

```json
{
  "id":91,"url":"https://www.gamersky.com/news/202612/1234.shtml",
  "kind":"calendar","version":"复制日历中的当前版本","action":"批准补缺",
  "checkedAt":"2026-12-19T02:05:00Z","brand":"月影","ip_name":"星屿城","region":"cn","guide":[],
  "official":{
    "name":"月影官方","url":"https://games.example.org/news","date":"2026-12-19","region":"cn",
    "quote":"月影与星屿城联动，游戏内活动时间为2026年12月23日至2027年1月5日。"
  },
  "events":[
    {"date":"2026-12-23","kind":"start","label":"游戏联动开始","scope":"游戏内",
     "quote":"游戏内活动时间为2026年12月23日至2027年1月5日"},
    {"date":"2027-01-05","kind":"final","whole":true,"label":"游戏联动结束","scope":"游戏内",
     "quote":"游戏内活动时间为2026年12月23日至2027年1月5日"}
  ]
}
```

同场不同节点可分别填写 `events[i].official`，每个来源独立核对双方、实际市场、日期和原句。外文名称须实际核实后才可在该公告中填 `aliasConfirmed: true`，再以 `aliases` 指明公告原名，`reportAliases` 指明主文原名，均使用 `brand`、`ip_name` 两个键。名称只在本条有效。官方公告只指向游戏内活动时，不能据此写入线下权益。未核实模型结果、预估日期和错配场次一律搁置。已有自动导入的普通攻略可原样保留并补空节点。带 `linked` 的攻略绑定扩展修订号，须另审整组，不自动改绑。

## 3. 回读、验收与回退

在管理端确认备份可恢复、单写入窗口和扩展权限，导出含隐藏行的当天完整 JSON 快照。格式为 `{readAt,items,detailsAvailable:true,details}`，主表按 ID 升序，主表和扩展都要全部字段。只读公开接口看不到的扩展可能已撤回。不得据此覆盖或删除。

```powershell
node pilot/daily.mjs --batch <批次号> --reconcile
node pilot/daily.mjs --batch <批次号> --details
node pilot/daily.mjs --batch <批次号> --verify-details
```

按阶段分别使用以上命令。管理端先准备主表回读 `after.json` 和真实回执 `receipts.json`，用 `--reconcile` 核对。核实完整并保存审批后用 `--details` 生成 `a6.json`，检查 `skipped`、每行 `base`、`old` 和 `next`。空计划禁止写入。执行前复核计划摘要和对应快照，预检失败立即停止。仅在单独获得 A6 写权限且审批仍有效时，受信端逐条使用计划中对应的 `apply`，核对返回的 ID 和修订号。无返回、异常或内容变化立即停下，复读确认，严禁盲重试。全部完成后导出完整快照 `final.json`，再用 `--verify-details` 验收并查看 `final-check.json` 的推荐资格、攻略数和日历节点数。仍需打开正式站核对图片、详情、出处、波次，并关闭日历「包含报道」复查。

以下是受信审核者按阶段使用的离线校验命令，`<本次计划.json>` 填上面同批的 `a6.json` 路径。

```powershell
node pilot/delivery.mjs --plan <本次计划.json> --snapshot <执行前完整快照.json> --mode preflight
node pilot/delivery.mjs --plan <本次计划.json> --snapshot <执行后完整快照.json> --mode apply
node pilot/delivery.mjs --plan <本次计划.json> --snapshot <回退后完整快照.json> --mode rollback
```

如需回退，仅按已成功的条目逆序使用同一计划中的 `rollback`。后续又有更新的扩展不会回退。补缺行还原旧值，新扩展清空并保留 `withheld`。全批回退才用 `rollback` 模式验收。部分执行时逐条复核已返回的记录，保留未执行项和异常清单，不能把部分成功报成整批完成。以上命令不改主表、原 ID、静态站点、真实任务或权限。

## 开发用离线回放

历史工作目录 `pilot/local/workbuddy/<批次号>/` 仅用于旧材料兼容。可运行 `node pilot/delivery.mjs --batch <批次号> --calendar-only`，仅从同日 `pool.json` 和完整 `before.json` 生成 `calendar-evidence.json`，无需模型配置。该模式使用文件自身的 `inputHash`，不可混用统一入口的审核文件。添加 `--snapshot <回读快照.json>` 可在本机演练本人已核准的独立日历计划。历史 12 月 19 日样本另用 `node pilot/replay-pipeline.mjs`，只在内存模拟两条游戏公告和十条未审批的新线索，不产生可执行交付。
