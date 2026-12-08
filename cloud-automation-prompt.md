# 联名速递每日采集 · 云端定时任务 Prompt

> 用途：在手机 App / 微信小程序里新建「云端定时任务」时，把下面
> `===== 分割线 =====` 之间的内容**整体复制粘贴**到任务提示词里。

## 云端任务要点（照着做）

1. **不要引用任何本地文件路径** —— 本 prompt 已满足（全程只抓网页 + 写云数据库，不读本地文件）。
2. **不需要选工作空间、不需要设权限** —— 云端任务自动无人值守执行，不会卡在"等你确认"。
3. **先「试跑一次」**，确认能正常写入云数据库后，再挂定时（每天 8:00）。
4. 云端任务**不支持推送企业微信**，收尾报告会留在云端运行记录里，去运行记录里查看即可。

===== 以下为 prompt 正文，整体复制 =====

为「联名速递」采集最新的品牌×IP 联名/周边信息，写入云数据库。每次运行只补充新增联名（url 不重复的），不要重复插入已有数据。单源失败不拖垮整轮（某个源抓失败就跳过，继续抓其他源）。

## 采集（四类固定信源 + 搜索兜底）
1. 用 WebFetch 抓取 SocialBeta 8 个入口（案例总索引 + 7 标签），提取每条联名的标题、链接、日期：
   - 案例总索引 https://socialbeta.com/campaigns（单页 30 条，最全）
   - 跨界联名 / 联名产品 / IP联名 / 游戏IP / 动漫IP / 品牌周边 / 跨界营销（后两个是 2026-12-03 新增，捞不打联名标签的自有周边）
   - 各标签 URL 形如 https://socialbeta.com/tag/<URL编码>，标题在 .tit a，日期在 .con .date，链接补全域名
2. 抓取游民星空搜索页（游戏联名富矿），关键词依次「联名」「联动」「周边」「跨界」，channels 必须含 all（全站）+ shouyou（只搜 shouyou 会漏网游/单机/主机/硬件联名）：
   - URL https://so.gamersky.com/{channel}/news?s=<URL编码关键词>&p=<页码>（带 User-Agent，翻 2-3 页）
   - 标题在 div.t2 内 a 标签，日期在同一条 li 容器的 div.time（YYYY-MM-DD）
3. 抓取游研社「游研上新」标签页（IP 授权/官方周边上新，非品牌联名）：
   - https://www.yystv.cn/ntag/393
   - 标题在 a.news-item-text（取第一行文本），链接 /n/xxx 补全为 https://www.yystv.cn/n/xxx，日期在 .news-item 容器里的 .news-item-latest-info（"最新回复：YYYY-MM-DD"，取日期部分）
4. 抓取新创华「品牌授权」动态页（日漫授权，遍历其所有 IP，不写死单个）：
   - URL 模板 https://www.scla.com.cn/Cn/Index/listView/catid/18/ip/{ipId}/t/{tab}/p/{page}.html
   - 遍历这些 IP（ipId→名称）：12→名侦探柯南、13→新世纪福音战士(EVA)、16→初音未来、18→奥特曼、11→假面骑士、10→犬夜叉、8→怪兽娘、14→奥特欢乐园、17→机动奥特曼、23→恐龙特急克塞号、24→超级战队、25→风都侦探、26→面包超人、31→哥斯拉、32→超次元英雄传
   - tab：1=国内消息(cn)、2=海外消息(overseas)，各抓 3 页（每页 9 条，不足 9 条自动停）
   - 标题在 a[href*="pageView/catid/18/id/"] 内的 .l_hdlbz，日期在 .l_sjzh（"2026年11月27日"格式），链接补全为 https://www.scla.com.cn + href
   - 标题去掉「国内消息/海外消息/国内新品」前缀（可能带「|」或「【】」包裹）；region 按 tab 定（1=cn、2=overseas）
   - 含「×/联动/联名/携手」的标题按 × 拆 brand/ip；否则是纯周边上新，ip=该频道 IP 名、brand 从 IP 名前切厂牌（"怡芽面包超人营养杯面"→怡芽）
   - **方向以频道 IP 为准**：新创华标题常把 IP 写在「×」左边（"假面骑士×布鲁可"），直接按左右拆会得到 brand=假面骑士 / ip=布鲁可（反了）。标题里出现该频道 IP 名时，ip 必须是它、另一侧当 brand；另一侧只是「款/礼盒/周边」这类产品后缀则视为没有品牌方
5. 用 WebSearch 搜索兜底（核心原则：品类词扫描为主，不靠枚举 IP 名单——名单永远补不完，新 IP 靠通用词自动浮出）：
   - 动态时间扫（治本主力）：用 freshness（d1=今天、d2=最近2天）搜品类词：「联名 官宣」「联名 上新」「IP 联名 周边」「跨界联名」「国漫 联名」「日漫 联名」「动漫 周边 上新」「游戏 联名 联动」，清单外新 IP/新品牌自动浮出
   - 季节定向扫（补未来开售预告，2026-12-08 按实测换词）：用 freshness=d7 搜「联名」「联名 预售」「联名 礼盒」「联名 首发」「联名 周边」「联名 限定」「联名 上新」「圣诞 联名」「跨年 联名」。实测「联名 预售/礼盒/首发/周边/限定/上新」7 天内都有产出，其中「联名 预售」直接命中预售/未来开售（致态×影之刃零礼盒预售、鹰角×ATK 2027 新春礼盒预售）；「联动 官宣」「联动 定档」「联名 定档」「联名 官宣」实测 0 产出已弃用。多词 query 是 AND 语义会漏「官宣联动」类标题，单词为主、组合为辅
   - 头部 IP/品牌必搜（兜底，每个都搜不跳过）：宝可梦、三丽鸥、chiikawa、海绵宝宝、泡泡玛特、原神、鸣潮；国漫一人之下/非人哉/时光代理人/天官赐福/狐妖小红娘/魔道祖师/斩神；茶饮餐饮星巴克/瑞幸/库迪/喜茶/奈雪/蜜雪冰城/霸王茶姬/MANNER/肯德基/麦当劳

## 过滤（两层剔除，务必执行）
- 第一层传闻词：剔除含「传闻/网传/或将/疑似/据传/爆料/谣言/辟谣/有望/谍照/偷跑/尚未官宣/暂未确认」的未定内容（注意「未定」后跟「事件簿」是游戏《未定事件簿》，别误杀）；剔除「招募/招聘/诚聘」等招聘信息
- 第二层评论噪声：剔除含「不咋地/也烂/吐槽/盘点/回顾/评测/试玩/前瞻/详解/分析/为什么/凭什么/居然/竟然/离谱/炸裂/翻车/争议/风波/最爱/身材/丝袜/大妈/如何评价/你怎么看/玩家热议/网友热议/评论区/冲上热搜/引发热议/吗？/呢？」等评论/盘点/八卦语气的内容（不是官方联名公告）；也剔除「闭店/结业/撤店/关闭/停业」等闭店新闻（「周边」会误命中邻周商户）、人事调动/SEO 垃圾/活动回顾公关稿
- 只收「品牌 × IP 联名/周边」，标题须含「×」「联名」「联动」「携手」或「周边」

## 时效（看活动期，不只看发文日）
- 发文日近 90 天内保留；或活动未结束（end_date ≥ 今天）；或活动尚未开始（start_date ≥ 今天）——满足其一就保留
- 纯预告（upcoming 且抽不到活动期）的条目：发文日窗口收紧到 30 天，避免陈年「即将上线」堆积
- start_date/end_date 抽取（格式容错 + 模糊日期推断）：
  * 支持「2026 年1月23日」带空格、「1月23日（周五）」带括号、「1月23日发售」等格式
  * 日期后跟「邀请/到店/见面会/举办/展出」等活动动词也算开始日（如「11月16日邀请玩家到店」）
  * 模糊日期可推断：「X月底/X月末」→当月最后一天、「X月初/上旬」→1日、「X月中旬」→15日、「X月下旬」→20日，date_source 标「标题模糊日期推断」；「初」排除初音未来、模糊日期后跟闭店动词（闭店/结业/撤店/关闭/停业/关停）不推断
  * 抽不到日期就留空；标题明说「现已发售/正式上线」但没日期时，用发文日做开始日下界，date_source 标「发文日推断」

## 分类 category + 品牌赛道 brand_track
- category（IP 类型）：game 游戏（王者荣耀/原神/鸣潮/绝区零/影之刃/明日方舟/崩坏星穹铁道/无畏契约/鹅鸭杀等；游民星空来源默认 game）/ anime 动漫（火影/海贼王/JOJO/一人之下/非人哉/时光代理人/天官赐福/狐妖小红娘/chiikawa/新世纪福音战士/名侦探柯南/初音未来/奥特曼/假面骑士/哥斯拉/间谍过家家等）/ toy 潮玩卡通（海绵宝宝/三丽鸥/宝可梦/史努比/CareBears/HelloKitty/迪士尼/泡泡玛特/Labubu 等）/ other 其他
- brand_track（品牌赛道，与 category 正交的第二筛选轴）：food 茶饮餐饮（星巴克/瑞幸/喜茶/奈雪/蜜雪/霸王茶姬/MANNER/肯德基/麦当劳/海底捞等）/ toy 潮玩 / beauty 美妆 / fashion 时尚 / lux 奢侈 / culture 文化 / life 生活方式

## 地区 region
- cn 国内默认；overseas 海外：标题含「日本/韩国/美国/海外/欧美/全球/国际服/日服/韩服/外服/港澳台」，或新创华「海外消息」tab，或已知海外限定活动

## 写入数据库
用工具 mcp__genie-baas__workbuddy_cloudservice_db_exec_sql，applicationId="wbapp_xJcfplAzA3ksc3kOcjhCiz"、mode="write"、sql 为一条 INSERT：
INSERT INTO collabs (title, brand, ip_name, product, url, source, pub_date, region, category, start_date, end_date, date_source, phase, brand_track, collab_type, image_url, fingerprint, also_urls, also_sources, completeness) VALUES (...),(...) ON CONFLICT (url) DO NOTHING;
- collab_type：brand 和 ip_name 都有 → 'collab'（品牌×IP 联名）；只有 IP、brand 为空 → 'licensing'（纯授权动态，前端打「授权动态」标签并排序靠后）。**这一列必须写**，留空会让前端丢标签
- brand/ip_name 拆分：优先按「×」（含全角 ×、前后非英文字母的 x/X）拆，左=brand 右=ip_name；无「×」时按「携手/联动/联名」拆；分隔符左侧若含「与/和」再切一次双方（"鹰角网络与ATK联名"→鹰角网络/ATK，词典跨度内的"与/和"不切，防误伤"光与夜之恋"）；ip_name 只取 IP 名本身（《》书名号 > 英文词 > 描述动词/标点前切分），别把描述尾巴算进去；brand 清洗去宣传前缀/口号空格前缀/周年年份系列尾巴/末尾官宣动词（"小米官宣"→小米）
- start_date/end_date/date_source/phase：按「时效」规则（格式容错 + 模糊日期推断，date_source 标来源）
- fingerprint（跨源去重，品牌+IP 排序拼接）：有 brand+ip_name 且标题含联名分隔符（×/携手/联动/联名）时，pair = 双方归一化后排序用「|」拼接（媒体常写反，如"原神联动小米" vs "小米×原神"）；有 start_date → "bis:"+pair+"|"+start_date；无 start_date → "bi:"+pair+"|"+发文年月(YYYY-MM)。缺 brand 或 ip、或纯周边上新（标题无 ×/携手/联动/联名 分隔符）→ "t:"+归一化标题。归一化 = 小写 + 去标点空格
- also_urls/also_sources：同一联名多家媒体报道（同 fingerprint）时，保留字段更全的一条，被合并条的 url/source 挂到 also_urls/also_sources（JSON 数组字符串，如 ["url1"]），不丢溯源
- completeness：字段完整度打分（brand 2 + ip 2 + 日期 1 + start_date 2 + end_date 1 + product 1）
- pub_date 用 YYYY-MM-DD；相对时间「X小时前/分钟前/天前/刚刚」按当天换算；无法解析写 NULL（不带引号）
- 标题单引号转义为两个单引号；单条 SQL 只含一条 INSERT

## 正文补抽活动期
- 标题抽不到开售日的条目，再抓一次原文正文补抽活动期，只认「预订时间/活动时间/发售时间/售卖时间」等上下文词 + 紧邻日期；容器：socialbeta .content、gamersky .Mid2L_con、scla .l_bianjqbox、yystv .news-wrapper（侧栏/推荐位日期是噪声，别全页扫）
- 正文明说「同步上线/全国上新/现已发售」但没日期 → 官宣日作开始日下界，date_source 标「正文在售措辞」

## 封面图 image_url（这一列以前漏写，导致每天新增的条目全无封面）
- 每条都要给 image_url：抓原文正文第一张有效图，**抓不到就写 NULL，绝不编造链接**（前端会降级成渐变封面）
- 固定信源的选择器：socialbeta `img[src*="oss-cn-hangzhou.aliyuncs.com/upload/"]`、gamersky `.Mid2L_con img[src*="gamersky.com"]`（裸选择器会先命中频道默认 banner）、scla `.l_bianjqbox img[src*="ueditor/upload/image"]`、yystv `img[src*="alioss.yystv.cn/news/"]`
- 游民星空：正文图是 `small_` 懒加载缩略图，入库前把 `small_` 换成 `origin_` 拿高清原图；文首的 `icon.jpg`（旧游戏图标）要跳过取下一张；**正文只有 1.5KB 空壳的重定向页，跟进页面里的 `data-link`（club.gamersky.com/activity/…）到活动页取 `img1b.gamersky.com/users/clubcontent/…` 的图**
- 搜索兜底 / 角研社补漏的门户文章（qq/sina/163/nfnews 等）没有固定选择器：先取 `meta[property="og:image"]`（排除含 logo/share/avatar/default/blank 的），没有再扫正文 `<img>`（含 `data-src` 懒加载）挑第一张**可直链**的
- **可直链 CDN 白名单**（无防盗链、前端 no-referrer 也能加载）：`inews.gtimg.com`、`n.sinaimg.cn`、`media.nfnews.com`、`objectmc*` 开头的 aliyuncs、`nimg.ws.126.net`、`a.zdmimg.com`、`media.4anet.com`、`cdn.sounova.com`、`socialbeta.oss-cn-hangzhou.aliyuncs.com`、`image-cdn.hypb.st`、`upload-bbs.miyoushe.com`、`img*.iqilu.com`、`img*.pconline.com.cn`
- **不直链、一律跳过**：微博图 `wx*.sinaimg.cn`（需 referer，前端 no-referrer 返 403）、微信图 `mmbiz.qpic.cn`（反爬）、`pics0.baidu.com` 等聚合页图
- `http://` 开头的统一改成 `https://`；`//` 开头的补 `https:`

## 收尾
报告本次新增了几条联名、其中游戏/动漫/周边上新各几条、海外几条、带活动期几条、未来预告（start_date 在未来）几条、缺品牌/缺开始日几条。

===== 复制到此结束 =====
