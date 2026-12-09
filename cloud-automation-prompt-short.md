# 联名速递每日采集 · 精简版 Prompt（约 1300 字）

> 微信小程序输入框装不下完整版时用这个。整段复制粘贴到提示词框。

为「联名速递」采集最新品牌×IP联名/周边，写入云数据库，每次只补新增（url 不重复）。

【采集信源】
1. SocialBeta：抓 https://socialbeta.com/campaigns（总索引）+ 标签页「跨界联名/联名产品/IP联名/游戏IP/动漫IP/品牌周边」，标题在 .tit a，日期在 .con .date，链接补全域名。
2. 游民星空：https://so.gamersky.com/{all|shouyou}/news?s=<关键词>&p=<页>，关键词「联名/联动/周边/跨界」各翻2页，标题在 div.t2 的 a，日期在 div.time。
3. 游研社上新：https://www.yystv.cn/ntag/393，标题 a.news-item-text，链接 /n/xxx 补全域名，日期 .news-item-latest-info。
4. 新创华日漫授权：https://www.scla.com.cn/Cn/Index/listView/catid/18/ip/{ipId}/t/{1国内|2海外}.html，遍历 ipId=12柯南/13EVA/16初音/18奥特曼/11假面骑士/10犬夜叉/24超级战队/26面包超人/31哥斯拉，标题 .l_hdlbz、日期 .l_sjzh，标题去「国内/海外消息」前缀，含×拆brand/ip，否则ip=该频道IP名。**方向以频道IP为准**：标题里出现该频道IP名时ip必须是它、另一侧当brand（"假面骑士×布鲁可"→brand 布鲁可/ip 假面骑士），另一侧只是「款/礼盒/周边」等产品后缀则视为无品牌方。
5. **盘点文（digest，2026-12-09 加，治茶咖盲区）**：采集单元是「**一篇文章=N条联名**」。茶咖联名真实载体是行业周刊盘点，**标题不含「联名」二字**，所以SocialBeta不收、按标题搜不到、一手在微博微信（反爬）——实测餐宝典12-07期11条库里只有4条（36%），漏瑞幸×原神/蜜雪×盗墓笔记/库迪×蓝精灵。抓账号页 https://m.163.com/news/sub/T1491965090307.html ，内嵌 `window.doc_list_data=[...]`（postid/title/ptime），按标题前缀「一周茶咖大事件」筛最近3期，**不写死单篇URL**。文章页**必须 m.163.com/dy/article/{postid}.html**（JSON的url指向www实测超时），正文容器 `.article-body`。**只取「联名」小节**（独立短段落标题，跨期不固定：「一周典型联名」/「营销与联名」），「一周大事件」（财报/融资/招聘/辟谣）与「一周典型新品」整节跳过。三形态：A `1. 品牌×IP｜描述`同段序号从1起；B `8. 品牌×IP`独立成段+描述在下一段「事件：…」、**序号跨小节全局连续**；C分析体`6. 趋势标题：正文`正文在后续段。边界靠**序号连续性**+栏目序号标记（独立成段的"3"/"5"）/短标题，**不能用「非条目段落即结束」**（C会在第一条断）。`<strong>`把名字切碎（`9. CoCo`+`都可 × 《战双帕弥什》`）**必须取整段纯文本**；描述里也有×，**只按第一个｜切**。pair必须含连接符（×/x/&/联名/联动/携手）才收，趋势/自有新品跳过；拆不出可信品牌IP不收。每条 url=文章URL+`#d序号`、source=`餐宝典·一周茶咖·<期次日期>`、pub_date=期次发文日、活动期从描述抽（抽不到留NULL绝不编造，盘点文有滞后：库迪×蓝精灵那期写「预告…暂未公布」实际当天已上线）、region看**标题+描述**、collab_type='collab'。角研社（潮玩/鞋服/美妆）清单是图片抓不到，仍靠WebSearch拿清单文本，url用周刊网易号URL+`#d序号`。
6. 搜索兜底：WebSearch 用 freshness=d1/d2 搜「联名 官宣/联名 上新/IP联名 周边/国漫 联名/日漫 联名/游戏 联名 联动」；freshness=d7 搜「联名/联名 预售/联名 礼盒/联名 首发/联名 周边/联名 限定/联名 上新/圣诞 联名/跨年 联名」补未来预告（"联动 官宣/联动 定档/联名 定档/联名 官宣"实测0产出已弃用）；必搜 IP：宝可梦、三丽鸥、chiikawa、海绵宝宝、泡泡玛特、原神、鸣潮、柯南；国漫：一人之下、非人哉、时光代理人、天官赐福、狐妖小红娘、魔道祖师、斩神；茶饮餐饮：星巴克、瑞幸、库迪、喜茶、奈雪、蜜雪冰城、霸王茶姬、MANNER、肯德基、麦当劳。

【过滤】
剔除：传闻/网传/或将/疑似/爆料等未定内容，以及「正谈/洽谈/有意联动」这类没谈成的措辞；招聘信息；评论盘点八卦（吐槽/盘点/回顾/评测/为什么/居然/离谱/翻车/争议/身材/丝袜/玩家热议/吗？/呢？）；闭店新闻、人事/SEO垃圾；引语式新闻标题（含「：」+ 被/曾/表示/称/回应/透露/纠纷/员工/总监/教练/球员 等叙述词、且没有「实体×实体」形态）与体育社会新闻词（欠薪/罢训/起诉/涉嫌/调查/转会/球迷/绝杀…）。**别把「曝光」当噪声**——「联名套曝光」「悬念图曝光」是真联名。
假联名信号：「联名信/联名协议/联名合同/联名声明/联名公告/联名函/联名书/联名请愿/联名上书/联名举报/联名维权/联名倡议/联名签名」里的「联名」是文件文书，判信号前先从标题里抹掉，抹完没有别的联名信号就丢弃。
只收标题含「×/联名/联动/携手/周边」的。

【信源分级 + 正文确证（2026-12-08，根治补词）】
trusted 源（SocialBeta/新创华/游研社/角研社/餐宝典盘点文联名小节）过上面过滤即可入库。discovery 源（游民星空搜索、WebSearch 兜底）只当线索，必须抓原文确证：①拆出的 IP 名或标题《》名出现在正文 ②正文「联名/联动/合作」±60 字内有发售/开售/预售/上线/推出/限定/礼盒/周边/套餐/活动 ③否决：标题或正文含联名信/联名要求/联名呼吁/联名请愿/联名签名/请愿/万人联名，正文含传闻/网传/疑似/据传/神似/猜测/正谈/洽谈中/尚未官宣/暂未确认/有望（「爆料」不算否决词）。「官宣/宣布/将于」这类官方措辞与品牌名**只计分不拦截**（媒体稿常写「携手 XX 带来线下主题店活动」，硬卡会误杀）。拆出的品牌/IP 像描述词（做工精美/周边贵出天际/海底捞宣传片公布）就回退用标题《》名当 IP、品牌留空，仍不可信不收。确证不了/抓不到正文（门户可能是 GBK 乱码）就不入库，写进报告的待审清单。**先过时效与 url 去重、再确证**（否则过期旧闻会吃掉确证额度）。判定看正文不看标题语气：标题党但事件是官方联名的可收。

【时效与活动期】
发文近90天保留，或活动未结束（end_date≥今天）或未开始（start_date≥今天）。纯预告无日期窗口30天。日期支持「2026 年1月23日」「1月23日（周五）」「1月23日发售」「11月16日邀请到店」；模糊日期「X月底→月末/X月初→1日/X中旬→15日」标「模糊推断」；抽不到留空。

【分类/赛道/地区】
category：game游戏/anime动漫/toy玩具/other（游民星空默认game；柯南/初音/奥特曼/EVA/假面骑士=anime；宝可梦/三丽鸥/海绵宝宝=toy）。
brand_track：food/toy/beauty/fashion/lux/culture/life（茶饮餐饮=food）。
region：默认cn；含日本/韩国/美国/新加坡/马来西亚/泰国/越南/海外/全球/日服/外服/港澳台/香港澳门或新创华海外tab=overseas。**判前先抹产地修饰语**：「地名+设计师/品牌/动漫/游戏/IP/艺术家/工作室/成员/总部/厂商」是来源不是市场（「韩国设计师品牌Woo Youngmi」「郑州全球总部旗舰店」都在国内卖→cn），不抹会误判overseas。盘点文region看标题+描述（「在韩国、新加坡…等市场上线」→overseas；「中国内地正式开卖」「全国28家旗舰店」→cn）。

【写库】
用 mcp__genie-baas__workbuddy_cloudservice_db_exec_sql，applicationId="wbapp_xJcfplAzA3ksc3kOcjhCiz"，mode="write"：
INSERT INTO collabs (title,brand,ip_name,product,url,source,pub_date,region,category,start_date,end_date,date_source,phase,brand_track,collab_type,image_url,fingerprint,also_urls,also_sources,completeness) VALUES (...) ON CONFLICT (url) DO NOTHING;
- collab_type 必写：brand+ip 都有→'collab'；只有 ip、brand 空→'licensing'（前端打「授权动态」标签）。
- image_url 必写（以前漏写，新增条目全无封面）：抓原文正文第一张有效图，抓不到写 NULL、绝不编造。socialbeta `img[src*="oss-cn-hangzhou.aliyuncs.com/upload/"]`、gamersky `.Mid2L_con img[src*="gamersky.com"]`（small_ 换 origin_、跳过 icon.jpg；正文空壳的重定向页跟进 data-link 到 club 活动页取 img1b.gamersky.com/users/clubcontent/…）、scla `.l_bianjqbox img[src*="ueditor/upload/image"]`、yystv `img[src*="alioss.yystv.cn/news/"]`。门户文章取 og:image（排除 logo/share/avatar/default/blank）或正文图，优先这些实测可直链的图床：inews.gtimg/n.sinaimg/media.nfnews/objectmc*aliyuncs/nimg.ws.126/a.zdmimg/media.4anet/cdn.sounova/socialbeta.oss-cn-hangzhou.aliyuncs/image-cdn.hypb.st/upload-bbs.miyoushe/img*.iqilu.com/img*.pconline.com.cn/media.bjnews.com.cn/img.jiemian.com/cbres.jjckb.cn；**名单不是白名单**，其它媒体自有公开图床也能写，拿不准就写 NULL（本地采集已改成「实测能无 referer 直链才入库」）。微博 wx*.sinaimg.cn、微信 mmbiz.qpic.cn、pics0.baidu.com、统计代码图一律跳过。http:// 改 https://。
- brand/ip拆分：按×（含小写x/大写X但前后非字母）拆，左brand右ip；无×按携手/联动/联名拆；左含「与/和」再切双方；ip只取IP名本身（《》>英文词>动词前切分），brand去口号前缀/周年尾巴/末尾官宣动词。
- fingerprint：有brand+ip且含分隔符→"bis:"+双方归一化排序拼接+"|"+start_date（无start用"bi:"+pair+"|"+发文年月）；否则"t:"+归一化标题。
- completeness：brand2+ip2+日期1+start2+end1+product1。
- pub_date相对时间「X小时前/天前」按当天换算；空写NULL；单引号转义''。
- 标题抽不到开售日→抓原文正文补抽（容器 .content/.Mid2L_con/.l_bianjqbox），正文明说「现已发售」→官宣日作开始日下界标「发文日推断」。

【收尾】
报告：新增几条、游戏/动漫/周边各几条、海外几条、带活动期几条、未来预告几条、缺品牌/缺日期几条。
