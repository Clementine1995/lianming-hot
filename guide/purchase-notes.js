// 本地购买依据。键为原报道（含盘点小节），来源编号从 1 起。仅经核实的节点可启用。
const checkedAt='2026-12-18'
export const purchases={
  'https://m.163.com/dy/article/LE4P088S0519EGA0.html#d3':{
    title:'瑞幸咖啡×《原神》',relatedTitle:'瑞幸咖啡 × 原神 桑多涅冬日茶会联名',brand:'瑞幸咖啡',ip:'原神',region:'cn',
    date:'2026-12-21',label:'第二弹上新',
    sources:[
      ['瑞幸咖啡 · 第二弹公告','2026-12-15','https://sina.cn/news/detail/5376388627435588.html','12月21日第二弹联名周边准时上线'],
      ['江山不易改 · VGTip 攻略','2026-12-10','https://vgtip.3loumao.org/article/yuan-shen-rui-xing-ka-fei-lian-1.html','四杯套餐（可预存）可得贴纸+全套4款可动挂件'],
      ['慕颜喵 · 套餐攻略','2026-12-13','https://www.sina.cn/news/detail/5375763568395374.html','指定饮品*2＋贴纸*1＋可动挂件*1（四选一）'],
      ['速发稿 · 预付渠道','2026-12-11','https://sufagao.com/news/596','多杯预付套餐则放在瑞幸App与微信小程序里售卖'],
    ],
    rows:[
      ['第二弹','商品 活动时间','12 月 21 日上新。以下指定饮品套餐由两篇攻略交叉核对。',1,2,3],
      ['单杯','赠品 获取方式','1 杯配 1 张联名贴纸。',2,3],
      ['双杯','赠品 获取方式 款式','2 杯配贴纸 1 张、可动挂件 1 个。哥伦比娅、达达利亚、阿蕾奇诺、奥黛塔四选一。',2,3],
      ['四杯预存','赠品 获取方式 款式','贴纸 1 张和全套 4 个挂件，每款各 1 个。',2,3],
      ['去哪找','渠道','预付套餐可在瑞幸 App 或微信小程序查看，先核对第二弹套餐内容。',4],
    ],gap:'未能读到官方规则长图。第二弹价格、参与门店和券期请在下单页确认。'
  },
  'https://hk.news.yahoo.com/pok-mon-%E8%88%87-yoshida-co-090002090.html':{
    title:'宝可梦 × POTR(吉田包) 30周年联名系列',brand:'POTR',ip:'宝可梦',region:'overseas',
    date:'2026-12-23',label:'门店发售',
    sources:[
      ['FASHIONSNAP · 日本门店','2026-12-08','https://www.fashionsnap.com/article/2026-12-08/potr-pokemon/','PORTER EXCHANGEを除く国内のPORTER STOREおよびPOTR STORE'],
      ['Impress Watch · 包款与抽选','2026-12-09','https://www.watch.impress.co.jp/docs/news/2162955.html','バッグにはオリジナル巾着が付属する。'],
      ['阪急梅田本店 · 价目与首日规则','2026-12-14','https://www.hankyu-dept.co.jp/honten/shopnews/detail/12722202_2067.html','バッグ類：1アイテムにつき1点まで'],
    ],
    rows:[
      ['日本门店','门店 活动时间','12 月 23 日起到 PORTER STORE 或 POTR STORE，PORTER EXCHANGE 除外。',1],
      ['含税单价','商品 价格 款式','迷你双肩包 42,900、工具包 71,500、单肩包 74,800、托特包 85,800、背包 99,000 日元。',2,3],
      ['随包','赠品','包款附束口袋。钥匙挂件、尾巴挂饰和 T 恤另售。',2],
      ['大阪首日','限定 获取方式 门店','仅阪急梅田本店。当地 9:15 前到 2 楼 17 号出入口旁抽入场顺序，10:10 起按券到 8 楼。每人每单包、挂件每款限 1 件，入场不保购。',3],
      ['线上抽选','限定','吉田官网抽选申请已于 12 月 15 日中午截止。',1,2],
    ],gap:'其他店的入场安排、限购和余量须各店确认。'
  },
  'https://m.dongman.la/news/c/4522.html':{
    title:'《吉伊卡哇口袋》手游第五弹周边12月19日发售',brand:'',ip:'吉伊卡哇',region:'overseas',
    date:'2026-12-19',label:'第五弹发售',
    sources:[
      ['Applibot · 第五弹发售清单','2026-12-07','https://www.applibot.co.jp/news/202612071308234872/','単品 495円 / BOX 3,465円（税込）※ランダム'],
      ['TTJ 台日圈 · 快闪整理券','2026-12-11','https://teamtaiwan.jp/shopping/japan-chiikawa-pocket-5th-2026-guide','池袋是 12/19～1/11，1/1 除外'],
    ],
    rows:[
      ['去哪找','渠道 门店 活动时间 限定','日本官方网店 12 月 19 日当地 11:00 开售，仅配送日本境内。东京、仙台、大阪、名古屋、福冈快闪分期开店。',1,2],
      ['含税单价','商品 价格 限定','白雪公主小玩偶共 7 款，每款 2,200 日元，每人每款限 1 个。',1],
      ['随机款','商品 价格 款式 限定','刺绣徽章单枚 385、整盒 2,695 日元。马戏团立牌单个 495、整盒 3,465 日元。均含税，各 7 款，每人每类限 7 个（1 盒）。',1],
      ['满赠','赠品 获取方式','网店或快闪含税满 2,200 日元送贴纸 1 张，背面序列码可兑换游戏家具「水壶与暖炉」。快闪达标还送专用购物袋。',1],
      ['东京入场','门店 限定','西武池袋本店 12 月 19 日至 1 月 11 日用 LINE 领入场整理券，元旦休馆。',2],
    ],gap:'未确认整盒能否集齐及赠品余量。其他城市取券安排请看各店公告。',
    links:[['日本官方网店','https://chiikawa-pocket-goods-store.com/'],['西武池袋入场说明','https://www.sogo-seibu.jp/ikebukuro/topics/chiikawa-pocket052026']]
  },
  'https://mp.weixin.qq.com/s?__biz=Mzg2NzYxOTU2OA==&mid=2247499170&idx=1&sn=de998f47cda5a38cc3e7bb06dfd3c0d7':{
    title:"洛克王国:世界 × M&M's 联名新年礼盒",brand:"M&M's",ip:'洛克王国:世界',region:'cn',
    date:'2026-12-18',label:'新年礼盒开售',
    sources:[
      ['洛克王国：世界 · 联动公告','2026-12-17','https://www.taptap.cn/moment/882698071631202499','12月18日中午12：00， M&M\'S 电商官方渠道开售联名新年礼盒'],
      ['M 豆 · 礼盒内容','2026-12-17','https://weibo.com/2/detail/5377177576282046','一颗炫彩精灵蛋的游戏道具兑换码'],
      ['洛克王国：世界 · 快闪攻略','2026-12-11','https://www.taptap.cn/moment/880460259552923594','线下快闪12月11日19点开启预约'],
    ],
    rows:[
      ['礼盒','商品','扭蛋机造型，内含巧克力豆、亚克力摇摇乐挂件、红包 DIY 桌面纸摆及 2027 年日历卡。',1,2],
      ['兑换','获取方式','盒内附炫彩精灵蛋兑换码，可兑换游戏道具。',2],
      ['线上','渠道 活动时间','12 月 18 日中午 12:00 在 M&M’S 官方电商渠道开售。',1],
      ['快闪','门店 限定 活动时间','12 月 18 至 20 日「逗趣洛园」同步售礼盒。入场需提前预约，预约从 12 月 11 日 19:00 开始。',1,3],
    ],gap:'可读公告未列售价、店铺名、快闪地址、剩余名额和兑换截止日。'
  },
  'https://news.qq.com/rain/a/20261213A07YNY00':{
    title:'Vans × INVINCIBLE 第三次联名鞋款',brand:'Vans',ip:'INVINCIBLE',region:'cn',
    date:'2026-12-19',label:'第三次联名发售',
    sources:[
      ['VansChina · 官宣','2026-12-17','https://www.sina.cn/news/detail/5377083209683383.html','12 月 19 日，即将发售'],
      ['Freestyle · 上海发布稿','2026-12-10','https://www.freestyle666.com/m/view.php?aid=30685','VN00111MCCZ  | LX Authentic C Frayed  | Invincible CANVAS MARSHMALLOW  | ¥899'],
      ['JUKSY · 指定门店','2026-12-10','https://www.juksy.com/article/157415','上海、成都與雅加達正式發售'],
    ],
    rows:[
      ['国区单价','商品 价格 款式','第三次合作 Crash Work，LX Authentic C Frayed 奶白款（VN00111MCCZ）899 元。',1,2],
      ['去哪找','渠道 门店 活动时间','12 月 19 日起查 Vans 中国官网及指定店铺、INVINCIBLE 官网及指定门店。',1,2],
      ['门店','门店','INVINCIBLE 发售城市包括上海、成都。',3],
    ],gap:'完整门店清单、各店限购与尺码库存未核实。'
  },
  'https://www.163.com/dy/article/LD33VB9I05567CI0.html#d12':{
    title:'优衣库 × 吉卜力工作室 联名',brand:'优衣库',ip:'吉卜力工作室',region:'cn',
    date:'2026-12-18',label:'UT 系列发售',product:'「Live For Today, My Dear」系列(成人+童装)',
    sources:[
      ['优衣库网络旗舰店 · 官宣','2026-12-11','https://www.sina.cn/news/detail/5374923989587293.html','成人装&童装同步亮相'],
      ['BRANDZINEMedia · 价目与渠道','2026-11-16','https://www.sina.cn/news/detail/5365942117730779.html','成人T恤共5款，售价99元人民币；童装T恤共4款，售价79元人民币'],
    ],
    rows:[
      ['大陆单价','商品 价格 款式','吉卜力 UT 短袖，成人 5 款，每件 99 元。童装 4 款，每件 79 元。',1,2],
      ['去哪找','渠道 门店 活动时间','12 月 18 日起查中国大陆门店、官网、微信小程序，或京东、天猫、抖音的优衣库店铺。',2],
    ],gap:'门店款色、尺码和库存请按商品页核对。',
    links:[['京东优衣库 · 逐款查看','https://mall.jd.com/view_page-917285876.html']]
  },
  'https://news.qq.com/rain/a/20261212A09Z5Y00':{
    title:'名创优品 MINISO × Blythe小布娃娃联名系列',brand:'名创优品',ip:'Blythe小布娃娃',region:'cn',
    date:'2026-12-18',label:'梦核系列开售',
    sources:[
      ['名创优品 · 官宣','2026-12-14','https://www.sina.cn/news/detail/5375965846307127.html','12.18 起 多渠道开售'],
      ['Blythe 小布娃娃 · 官宣','2026-12-11','https://www.sina.cn/news/detail/5375022329234380.html','Polka Dot Dreamcore 波点梦核'],
    ],
    rows:[
      ['找这款','商品 款式','MINISO × Blythe 梦核少女系列，也称「波点梦核」。设计元素有波点、蕾丝、丝带和水钻。',1,2],
      ['上新','活动时间','12 月 18 日起多渠道开售。',1],
    ],gap:'官宣文字未列具体店铺、单品和价格。展览预约不能作为购买入口。'
  },
  'https://www.163.com/dy/article/LE4GFB8F0511CPVM.html':{
    title:'买一加Turbo 7 Pro免费送!《一人之下》联名限定礼盒公布:手机包、...',brand:'',ip:'一人之下',region:'cn',
    date:'2026-12-18',label:'Pro 新机开售',
    sources:[
      ['一加中国区总裁李杰 · 礼盒','2026-12-14','https://www.sina.cn/news/detail/5376041595962633.html','可以选择免费获得《一人之下》联名礼盒！数量有限，先到先得。'],
      ['PChome · 机型与内容','2026-12-16','https://www.pchome.tech/article/news/oneplus-turbo-7-yirenzhixia-cooling-pv','购买任意一加Turbo 7 Pro（不含Turbo 7）可免费选限量联名礼盒'],
      ['IT之家 · 手机零售价','2026-12-17','https://m.ithome.com/html/1043720.htm','12GB+256GB 版零售价 4299 元'],
      ['京东手机通讯 · 购机赠礼','2026-12-16','https://weibo.com/2/detail/5376712705575303','限量赠《一人之下》 联名礼盒'],
      ['新浪数码 · 指定渠道','2026-12-17','https://finance.sina.com.cn/tech/mobile/n/n/2026-12-17/doc-inkemyvf1583709.shtml','在指定渠道购买一加 Turbo 7 Pro'],
    ],
    rows:[
      ['怎么拿','获取方式 赠品 限定','指定渠道买一加 Turbo 7 Pro，可免费选《一人之下》礼盒，限量先到先得。普通 Turbo 7 不适用。',1,2,5],
      ['礼盒内','赠品','随行手机包、工牌吧唧套和 5 枚角色反光吧唧。',1,2],
      ['手机价','商品 价格 活动时间','12 月 18 日 10:00 开售，12GB + 256GB 版手机零售价 4,299 元。',3],
      ['去哪找','渠道','在京东搜「一加 Turbo 7 Pro」，下单前确认可选联名礼盒。',4],
    ],gap:'完整赠礼渠道、礼盒余量及补贴资格需看下单页。'
  },
  'https://nowre.com/fashion/1086258/wacko-maria-xieshou-careering-tuichuquanxinhezuoxilie/':{
    title:'WACKO MARIA 携手 CAREERING 推出全新合作系列',brand:'WACKO MARIA',ip:'CAREERING',region:'overseas',
    date:'2026-12-19',label:'联名配饰发售',
    sources:[
      ['WACKO MARIA · 发售门店','2026-12-14','https://cdn.wackomaria.co.jp/news/careering-wackomaria-26fwlook','2026年12月19日よりPARADISE TOKYO'],
      ['WACKO MARIA · 价目与时间','2026-12-15','https://cdn.wackomaria.co.jp/news/careering-wackomaria-26fw','WILL BE AVAILABLE 12/19/2026 12:00 JST.'],
      ['MELTING POT · 经销商含税价','2026-12-15','https://www.meltingpotinc.com/view/news/20261215184315','PRICE: 47,300 (tax included）'],
      ['HOUYHNHNM · 金戒款式','2026-12-17','https://www.houyhnhnm.jp/news/1198189/','PARADISE 12 RING K18/ SIZE_15、17、19、21 / MATERIAL_18金 ¥363,000'],
    ],
    rows:[
      ['含税单价','商品 款式 价格','925 银戒指 PARADISE 07 为 44,000 日元，12 为 47,300 日元。HAVE A NICE DAY 夹扣钥匙扣 297,000 日元。',2,3],
      ['金戒','商品 款式 价格','PARADISE 12 的 K18 金款 363,000 日元。',2,4],
      ['日本发售','渠道 门店 活动时间','12 月 19 日起查 PARADISE TOKYO、指定经销店和双方官方网店。WACKO MARIA 网店为日本时间 12:00。',1,2],
    ],gap:'07 金戒标价与 15 号尺码归属在不同资料中有出入，购前请按货号向店方确认。'
  },
  'https://socialbeta.com/campaign/29230':{
    title:'BAPE × LISA 联名粉亮登场',brand:'BAPE',ip:'LISA',region:'cn',
    date:'2026-12-19',label:'限量系列发售',
    sources:[
      ['Freestyle · 内地发售清单','2026-12-14','https://www.freestyle666.com/m/view.php?aid=30702','BAPE®天猫官方旗舰店'],
    ],
    rows:[
      ['有什么','商品 款式','BABY LISA 印花 T 恤、粉色迷彩连帽卫衣与长裤，另有钥匙扣、毛绒挂饰等配件。',1],
      ['线上','渠道 活动时间 限定','内地 12 月 19 日限量发售，可查 BAPE 天猫或抖音官方旗舰店。',1],
      ['部分门店','门店','北京三里屯太古里、上海新天地和前滩太古里、广州太古汇、成都太古里和银泰中心 in99、长沙 IFS 等。完整名单见发售清单。',1],
    ],gap:'内地清单未列人民币售价、各店配货和限购规则。'
  },
  'https://socialbeta.com/campaign/29186':{
    title:'Nike 携手《铁拳》致敬经典格斗角色',brand:'Nike',ip:'铁拳',region:'cn',
    date:'2026-12-19',label:'国区鞋款发售',
    sources:[
      ['FLIGHTCLUB 中文站 · 国区 SNKRS 预告转述','2026-12-15','https://www.flightclub.cn/news/90033','登陆 SNKRS 以及 NIKELAB 上海延庆坊、PHANTACi 上海、XH55 广州三家线下店铺'],
    ],
    rows:[
      ['国区鞋款','商品 款式','《铁拳 3》King 主题 Air Max 1 Low Poly “Combo”，货号 IW1290-001，随盒附角色收藏卡。',1],
      ['去哪找','渠道 门店 活动时间','12 月 19 日，国区 SNKRS、NIKELAB 上海延庆坊、PHANTACi 上海、XH55 广州。',1],
    ],gap:'国区售价、抽选规则及另一鞋款渠道待核。原报道的 12 月 18 日及 Reserve 预订不能套用到国区。'
  }
}

for (const note of Object.values(purchases)) {
  note.sources=note.sources.map(([source,date,url,quote])=>({source,date,url,quote,checkedAt}))
  note.facts=note.rows.map(([label,tags,text,...refs])=>({
    label,fields:tags.split(' '),text,refs,linked:true,eventDate:note.date,eventLabel:note.label
  }))
}
