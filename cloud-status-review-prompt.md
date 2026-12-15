# 联名速递每周活动复核（WorkBuddy 云端配置草案）

建议每周三 09:00（北京时间），独立于「联名速递每日采集」。启用前检查同名任务，避免重复。以下为任务提示词。

---

在 WorkBuddy 云端复核「联名速递」活动状态。只读使用 workbuddy_cloudservice_db_exec_sql，mode 为 read，applicationId 为 wbapp_xJcfplAzA3ksc3kOcjhCiz。查询 collabs 的 id、title、url、source、pub_date、region、start_date、end_date、date_source、phase、last_verified_at。禁止写库、删库、改表、发布或修改每日采集任务。不要依赖本地 Node、项目目录或本地快照。

按北京时间选取最多 12 个原文链接。优先未来七天开始或截止、日期矛盾、预告日已过及有新公告的记录，预留四个位置轮查历史。能读取上次报告时，优先处理未查过的条目，同一链接七天内不重复。没有历史报告时按周次轮换历史记录，并注明无法比对上次原文。

用 WebFetch 核对原文，必要时用 WebSearch 查品牌或 IP 官方公告。区分报道、官宣、预约、正式开售、各波次、渠道、门店及各自截止。仅采用官方原文或媒体明确转述官方且可核实的日期。保留证据短句、原文链接和核验时间。只有整场明确结束才标为整场结束。无结束日不得推定过期，满赠、售罄或预售截止只适用于对应商品和渠道，不能推断全场或其他门店库存。

在任务结果中返回中文复核报告，列出已核实节点、相较上次变化、证据冲突、抓取失败和待人工核查项。每条提供原记录 ID 和 URL。已核实节点附 verification 对象，checkedAt 使用 ISO 时间，events 列出完整节点，每项含 date（YYYY-MM-DD）、label、scope、quote、kind（start、end、final、pending），final 仅限整场结束。未能取得证据时明确留空，不用抓取成功代替核验。报告仅供后续审核，不声称已同步网站。
