# 12 月 26 至 28 日旧版离线验收

本目录用于复现旧系统的结果、定位漏收环节、对比后续版本。业务要求统一维护在 [自动收录与去重改动方案](../AUTO-INTAKE-PRD.md)。这里的命令只操作本地验收文件和内存 PGlite。

## 读懂这次结果

统一旧版为 `897da8f`，初始主表 504 条。历史生产记录为三天新增 2 场，隔离回放新增 5 场。模拟多出的 3 场缺历史二次读取的网页，不能算作改造收益。回放从留存的采集结果开始，无法衡量从未被采集的活动。

| 口径 | 旧版结果 |
| --- | --- |
| 416 条意见 | 更正后应收 214，存疑 37，不收 165。第 63 条只在评分时更正 |
| 整篇覆盖 | 12/214 可核实全部活动和来源关联。其余含材料不足、部分覆盖和关联缺口 |
| 独立活动 | 暂定 240 场，其中 33 场可核实，均为存量。周刊表图等材料缺失，真实分母未定 |
| 原链接未关联的应收稿 | 127 篇中 103 篇未进历史逐项审核，24 篇被暂缓。47 篇标注标题来源未启用，46 篇已取得正文 |

12/214 不能用作全站实际召回率。日后比较时应同时查看逐篇结果、独立场次、误收、重复、错配和无法复现的样本。

## 换机和复现

使用仓库锁文件对应的依赖，验证环境为 Node.js 24.16.0。在仓库根运行。只拿到 Git 工作树时，可单独运行 `node --test --test-isolation=none pilot/baseline/tools.test.mjs` 检查工具逻辑。

完整验收另需私有目录 `pilot/local/audit/auto-intake-baseline-1226-1228/`。换机须通过可信的私有途径保留此目录的原始字节和相对路径。目录中含快照、账本投影和工作日志，受 Git 忽略，禁止强制提交。已有的 `candidates/` 对照结果可省略。

- 保留 `frozen/`、`baseline-manifest.json` 和独立评分映射 `scoring-events.json`。评分映射无法由冻结脚本生成。缺清单时不要用另一台电脑的日采状态重建同名基线。
- 保留 `baseline-report.md`、原始交付清单 `baseline-delivery.json`、自动结果及其封存摘要、评分产物。交付清单中脚本摘要对应首次交付版本。复核后的脚本以 Git 提交为准。
- 验收目录完全缺失时，依赖私有数据的测试会明确跳过。要复现旧版，确认本地材料齐全，并确认生产依赖与旧版一致。工具允许 Git 对代码和信源配置转换行尾，冻结原件与回放结果仍按原始字节校验。

```powershell
node pilot/baseline/freeze.mjs
node pilot/baseline/replay.mjs baseline
node pilot/baseline/replay.mjs repeat
node pilot/baseline/replay.mjs remove
node --max-old-space-size=4096 pilot/baseline/score.mjs
node --test --test-isolation=none pilot/baseline/tools.test.mjs pilot/baseline/baseline.test.mjs pilot/tests/match-activity.test.mjs pilot/tests/item-review.test.mjs
```

已有清单时第一条命令只核验冻结材料。每条命令成功后再进入下一步。三种回放依次验证连续三天、当日重复运行、移除首日收稿已关联活动后的恢复能力。移除实验只覆盖已核实的 33 场中的 27 场。评分在自动结果封存后单独执行。

对比修改后的生产代码时，给三条回放和一条评分命令各追加同一个新参数，如 `--candidate trial-01`。结果另存于 `candidates/trial-01/`。逐项对照查看 `baseline-comparison.json`，逐场查看 `baseline-events.json`，各阶段损失查看 `baseline-funnel.json`。缺可验证的历史响应时，必须单列材料缺口。旧版断言只用于核对原始基线。

冻结配置当时没有列入识别范围的入口，可在对照运行里补做识别：追加 `--recognize brand-posts`（逗号分隔多个入口 ID）。它只把该入口加进本次回放的 `recognition.titles` 与 `recognition.bodies`，不改写冻结原件，也不能用于封存基线本身；结果里的 `recognitionOverride` 记录加宽的入口和该入口在冻结收稿中的列表行数、已有正文篇数。该入口没有可用正文时命令直接失败。历史响应缺失仍按材料缺口单列，不算识别成功。
