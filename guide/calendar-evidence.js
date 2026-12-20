import { statusFor } from './status.js'

// 只发布逐条核实的缺口。主表身份及扩展版本为复核时的快照，云端改动后停止追加。
const checkedAt = '2026-12-19T06:17:34.858Z'
const source = (name,url,quote) => quote ? {name,url,quote} : {name,url}
const event = (date,label,kind,scope,quote,...sources) => ({date,label,kind,scope,quote,sources})

const bindings = [
  {
    row: {id:586, url:'https://www.163.com/dy/article/LEETLOES0526D8LR.html',
      title:'《少女前线 2：追放》携手上海兴国宾馆 解锁游戏 × 城市人文跨界新叙事',
      brand:'上海兴国宾馆', ip_name:'少女前线2:追放', product:null, source:'网易新闻',
      category:'game', region:'cn', collab_type:'collab', tier:'archive',
      pub_date:'2026-12-18', start_date:'2026-12-19', end_date:'2027-01-10', date_source:'正文日期区间'},
    checkedAt:'2026-12-20',
    events: [
      event('2026-12-19', '快闪开始', 'start', '上海兴国宾馆 7 号楼 · 需提前购票', '2026.12.19—2027.01.10',
        source('ACG 地图 · 鎏金会宴', 'https://acgland.cn/events/1881f3d1-eed6-5463-b909-0648df959784')),
      event('2027-01-10', '快闪结束', 'final', '上海兴国宾馆 7 号楼 · 需提前购票', '2026.12.19—2027.01.10',
        source('ACG 地图 · 鎏金会宴', 'https://acgland.cn/events/1881f3d1-eed6-5463-b909-0648df959784'))
    ]
  },
  {
    row: {id:578, url:'https://news.qq.com/rain/a/20261216A0F6OP00',
      title:'阴阳师 × 魔卡少女樱联动第二弹「倚梦飞行」', brand:'阴阳师', ip_name:'魔卡少女樱',
      product:null, source:'搜索兜底·腾讯新闻', category:'game', region:'cn', collab_type:'collab', tier:'archive',
      pub_date:'2026-12-16', start_date:'2026-12-30', end_date:null, date_source:'标题日期'},
    checkedAt:'2026-12-20',
    events: [
      event('2026-12-30', '第二弹开启', 'start', '魔卡少女樱 · 倚梦飞行', '「倚梦飞行」12月30日开启',
        source('网易阴阳师手游官方微博','https://www.sina.cn/news/detail/5376751033126733.html'))
    ]
  },
  {
    row: {id:523, url:'https://www.scla.com.cn/Cn/Index/pageView/catid/18/id/4939/ip/26.html',
      title:'来福士美陈展活动', brand:null, ip_name:'面包超人', product:null, source:'新创华授权·面包超人·国内',
      category:'anime', region:'cn', collab_type:'licensing', tier:'archive',
      pub_date:'2026-12-11', start_date:null, end_date:null, date_source:null},
    checkedAt:'2026-12-20',
    detail:{state:'published',revision:1,updated_at:'2026-12-19T10:39:39.123333+08:00'},
    events: [
      event('2026-12-11', '杭州首展开幕', 'start', '杭州来福士中心 · 冬日奇遇记', '2026.12.11—2027.02.20',
        source('新创华官方微博','https://www.sina.cn/news/detail/5375056692904896.html')),
      event('2027-02-20', '展览结束', 'final', '杭州来福士中心 · 冬日奇遇记', '2026.12.11—2027.02.20',
        source('新创华官方微博','https://www.sina.cn/news/detail/5375056692904896.html'))
    ]
  },
  {
    row: {id:397, url:'https://www.163.com/dy/article/LD33VB9I05567CI0.html#d11',
      title:'优衣库 × 哈利·波特 联名', brand:'优衣库', ip_name:'哈利·波特',
      product:'霍格沃茨四学院UT联名T恤(5款成人+4款童装)', source:'角研社周刊第72期',
      category:'culture', region:'cn', collab_type:'collab', tier:'archive',
      pub_date:'2027-01-04', start_date:'2027-01-04', end_date:null, date_source:'角研社周刊（上线日）'},
    reportedOn:'2026-11-17', checkedAt:'2026-12-20',
    events: [
      event('2027-01-04', 'UT 系列上市', 'start', '霍格沃茨四学院主题 T 恤', '1月4日火热上市',
        source('优衣库官方微博','https://www.sina.cn/news/detail/5366294615953802.html'))
    ]
  },
  {
    row: {id:70, url:'https://www.gamersky.com/news/202611/2255344.shtml',
      title:'必胜客联动国产二游大作《鸣潮》！限量周边活动公布', brand:'必胜客', ip_name:'鸣潮',
      product:'', source:'游民星空·联动', category:'game', region:'overseas', collab_type:'collab', tier:'featured',
      pub_date:'2026-11-27', start_date:'2026-11-27', end_date:null, date_source:null},
    events: [
      event('2026-12-01', '活动开始', 'start', '日本必胜客指定渠道', '2026年12月1日（火）から2027年1月11日（月・祝）の期間',
        source('必胜客日本官方公告', 'https://corp.pizzahut.jp/info/5600')),
      event('2027-01-11', '活动结束', 'final', '日本必胜客联动活动', '2026年12月1日（火）から2027年1月11日（月・祝）の期間',
        source('必胜客日本官方公告', 'https://corp.pizzahut.jp/info/5600'))
    ]
  },
  {
    row: {id:548, url:'https://neww.tw/hechalou-jojo-two',
      title:'鹤茶楼 ×《JOJO黄金之风》联名', brand:'鹤茶楼', ip_name:'JOJO',
      product:null, source:'WebSearch·搜索兜底', category:'anime', region:'overseas', collab_type:'collab', tier:'archive',
      pub_date:'2026-12-15', start_date:'2026-12-05', end_date:null, date_source:'标题日期区间'},
    events: [
      event('2026-12-05', '第一波开售', 'start', '台湾地区 · 扑克牌、布加拉提饮料提袋等', '𝟏𝟐.𝟓 限量開賣',
        source('鹤茶楼官方公告', 'https://hechaloutea.com.tw/jojo_s4_03/')),
      event('2026-12-12', '第二波开售', 'start', '台湾地区 · 乔鲁诺饮料提袋及购物袋', '𝟏𝟐.𝟏𝟐 起接力登場',
        source('鹤茶楼官方公告', 'https://hechaloutea.com.tw/jojo_s4_03/'))
    ]
  },
  {
    row: {id:452, url:'https://gnn.gamer.com.tw/detail.php?sn=316334',
      title:'《绝区零》× animate Gratte 联名活动12/9开跑', brand:'绝区零', ip_name:'animate Gratte',
      product:null, source:'搜索兜底', category:'game', region:'overseas', collab_type:'collab', tier:'archive',
      pub_date:'2026-12-09', start_date:'2026-12-09', end_date:'2027-01-03', date_source:'标题定档'},
    events: [
      event('2026-12-09', '联动开始', 'start', '台北西门站及香港旺角两家门店', '2026年12月9日（三）-2027年1月3日（日）',
        source('米游宇宙共研社 · 转载游戏公告', 'https://miyouverse.reh.tw/archives/12056')),
      event('2027-01-03', '门店联动结束', 'end', '仅限台北西门站及香港旺角两家门店', '2026年12月9日（三）-2027年1月3日（日）',
        source('米游宇宙共研社 · 转载游戏公告', 'https://miyouverse.reh.tw/archives/12056'))
    ]
  },
  {
    row: {id:507, url:'https://mp.weixin.qq.com/s?__biz=MzAxNzA0MTYzMQ==&mid=2661641524&idx=2&sn=576fdcdbade5a711840e9f100ea8ab36',
      title:'滨寿司 × 宝可梦 联名活动上线', brand:'滨寿司', ip_name:'宝可梦',
      product:null, source:'搜索兜底', category:'toy', region:'cn', collab_type:'collab', tier:'archive',
      pub_date:'2026-12-11', start_date:'2026-12-11', end_date:'2027-02-10', date_source:'标题定档'},
    events: [
      event('2026-12-11', '联动开启', 'start', '中国大陆滨寿司 · 宝可梦主题活动', '12月11日起，滨寿司×宝可梦联名重磅开启',
        source('阿里鱼官方微博存档', 'https://peachring.com/u/6068919995-%E9%98%BF%E9%87%8C%E9%AD%9A/5373821713651256'))
    ]
  },
  {
    row: {id:380, url:'https://mp.weixin.qq.com/s?__biz=Mzg5MzAzNjIxNA==&mid=2247542626&idx=6&sn=3810f39300603157402532a272d2ce92',
      title:'BAPE × 漫威 复仇者联盟联名套装官宣', brand:'BAPE', ip_name:'漫威',
      product:null, source:'搜索兜底', category:'anime', region:'overseas', collab_type:'collab', tier:'archive',
      pub_date:'2026-12-06', start_date:'2026-12-12', end_date:null, date_source:'标题定档'},
    events: [
      event('2026-12-12', '限量发售', 'start', '日本 · 复仇者联盟：末日之战系列，指定门店及官网', '2026年12月12日（土）より',
        source('BAPE 日本官网', 'https://jp.bape.com/blogs/news/doomsday'))
    ]
  },
  {
    row: {id:504, url:'https://3g.ali213.net/news/html/1061073.html',
      title:'Animate × 世嘉 人中之龙 联动企划第六弹', brand:'Animate', ip_name:'人中之龙',
      product:null, source:'搜索兜底', category:'game', region:'cn', collab_type:'collab', tier:'archive',
      pub_date:'2026-11-21', start_date:'2026-11-21', end_date:'2026-12-13', date_source:'标题定档'},
    events: [
      event('2026-11-21', '满赠开始', 'start', '《人中之龙》animate Fair 指定门店', '2026年11月21日至12月13日期间举办“《人中之龙》animate Fair”',
        source('游侠网 · 世嘉活动公告', 'https://3g.ali213.net/news/html/1061073.html')),
      event('2026-12-13', '满赠截止', 'end', '《人中之龙》animate Fair 指定门店', '2026年11月21日至12月13日期间举办“《人中之龙》animate Fair”',
        source('游侠网 · 世嘉活动公告', 'https://3g.ali213.net/news/html/1061073.html'))
    ]
  },
  {
    row: {id:402, url:'https://so.html5.qq.com/page/real/search_news?docid=70000021_9536b163eb453352',
      title:'蜜雪冰城 ×《盗墓笔记》梦幻联名官宣', brand:'蜜雪冰城', ip_name:'盗墓笔记',
      product:null, source:'搜索兜底·一周茶咖大事件', category:'anime', region:'cn', collab_type:'collab', tier:'archive',
      pub_date:'2026-11-30', start_date:'2026-12-14', end_date:null, date_source:'标题定档'},
    related: 'https://m.163.com/dy/article/LE4P088S0519EGA0.html#d2',
    events: [
      event('2026-12-14', '联名开启', 'start', '十年重逢，共饮抹茶 · 活动门店', '联名今日官宣，12月14日正式开启',
        source('星度视频 · 官宣报道', 'https://www.sina.cn/news/detail/5370959214677450.html'),
        source('蜜雪冰城微博存档', 'https://peachring.com/u/1704709632-%E8%9C%9C%E9%9B%AA%E5%86%B0%E5%9F%8E/5370892424053027', '12月14日联名活动正式开启'))
    ]
  },
  {
    row: {id:552, url:'https://dy.163.com/article/LE55EE910518DO84.html',
      title:'KITH × Marvel「Doctor Doom」联名系列', brand:'KITH', ip_name:'漫威',
      product:null, source:'WebSearch·搜索兜底', category:'toy', region:'overseas', collab_type:'collab', tier:'archive',
      pub_date:'2026-12-15', start_date:'2026-12-14', end_date:null, date_source:'标题日期区间'},
    related: 'https://nowre.com/fashion/1086179/kith-xieshou-marvel-tuichu-doctor-doom-lianmingxilie/',
    events: [
      event('2026-12-14', '系列发售', 'start', '毁灭博士系列 · 纽约、伦敦、巴黎、东京各时区 11:00', 'Marvel | Kith for Doctor Doom releases as Kith’s Monday Program™ on December 14th',
        source('Kith 发布公告', 'https://kith.com/blogs/discover/marvel-kith-for-doctor-doom'))
    ]
  },
  {
    row: {id:506, url:'https://mp.weixin.qq.com/s?__biz=MzE5MTg1NjExMA==&mid=2247488883&idx=1&sn=819ebd59f30a6efb577a09cbb72718be',
      title:'喜茶 × 泡泡玛特 SKULLPANDA「过冬指南」联名', brand:'喜茶', ip_name:'泡泡玛特SKULLPANDA',
      product:null, source:'搜索兜底', category:'toy', region:'cn', collab_type:'collab', tier:'archive',
      pub_date:'2026-12-11', start_date:'2026-12-15', end_date:null, date_source:'正文发售措辞'},
    events: [
      event('2026-12-15', '联名上新', 'start', '过冬指南 · 新品、包装及限定周边', '12月15日起，喜茶 × 泡泡玛特 × SKULLPANDA 联名限定新品、周边、包装全球上线',
        source('喜茶官方微博', 'https://www.sina.cn/news/detail/5375241116713245.html')),
      event('2026-12-18', '快闪开始', 'start', '灵感小屋 · 北京三里屯、上海丰盛里、深圳湾万象城', '12月18日至12月25日',
        source('亿邦动力', 'https://www.ebrun.com/20261216/728692.shtml'),
        source('红餐网', 'https://m.canyin88.com/zixun/2026/12/15/114815.html', '12月18日至12月25日')),
      event('2026-12-25', '快闪结束', 'end', '仅限京沪深灵感小屋', '12月18日至12月25日',
        source('亿邦动力', 'https://www.ebrun.com/20261216/728692.shtml'),
        source('红餐网', 'https://m.canyin88.com/zixun/2026/12/15/114815.html', '12月18日至12月25日')),
      event('2027-01-03', '主题店活动截止', 'end', '仅限指定商圈的深度主题店', '2026年12月15日至2027年1月3日',
        source('亿邦动力', 'https://www.ebrun.com/20261216/728692.shtml'),
        source('红餐网', 'https://m.canyin88.com/zixun/2026/12/15/114815.html', '2026年12月15日至2027年1月3日'))
    ]
  },
  {
    row: {id:499, url:'https://www.163.com/dy/article/LDSSD8PD05567CI0.html#d33',
      title:'茶百道 × 星布谷地 联名茶饮', brand:'茶百道', ip_name:'星布谷地',
      product:null, source:'角研社周刊第73期', category:'game', region:'cn', collab_type:'collab', tier:'archive',
      pub_date:'2026-12-06', start_date:'2026-12-18', end_date:null, date_source:'角研社周刊（上线日）'},
    events: [
      event('2026-12-18', '到店打卡', 'start', '茶百道指定活动门店 · 参与活动领暖宝宝', '12月18日，期待和各位种星人相逢',
        source('茶百道活动指南', 'https://weibo.com/2/detail/5376853218955373'))
    ]
  },
  {
    row: {id:521, url:'https://www.163.com/dy/article/LE4GFB8F0511CPVM.html',
      title:'买一加Turbo 7 Pro免费送!《一人之下》联名限定礼盒公布:手机包、...', brand:null, ip_name:'一人之下',
      product:null, source:'360资讯·定向扫描·联名', category:'anime', region:'cn', collab_type:'licensing', tier:'archive',
      pub_date:'2026-12-14', start_date:null, end_date:null, date_source:null},
    events: [
      event('2026-12-18', 'Pro 新机开售', 'start', '一加 Turbo 7 Pro · 10:00，指定渠道可选一人之下限量礼盒', '12 月 18 日 10:00 正式开售',
        source('IT之家', 'https://m.ithome.com/html/1043720.htm'),
        source('新浪科技', 'https://finance.sina.com.cn/tech/mobile/n/n/2026-12-17/doc-inkemyvf1583709.shtml', '在指定渠道购买一加 Turbo 7 Pro'),
        source('一加中国区总裁微博', 'https://www.sina.cn/news/detail/5376041595962633.html', '可以选择免费获得《一人之下》联名礼盒！'))
    ]
  },
  {
    row: {id:457, url:'https://hk.news.yahoo.com/pok-mon-%E8%88%87-yoshida-co-090002090.html',
      title:'宝可梦 × POTR(吉田包) 30周年联名系列', brand:'POTR', ip_name:'宝可梦',
      product:null, source:'搜索兜底', category:'toy', region:'overseas', collab_type:'collab', tier:'archive',
      pub_date:'2026-12-09', start_date:'2026-12-23', end_date:null, date_source:'标题定档'},
    events: [
      event('2026-12-23', '门店发售', 'start', '宝可梦 30 周年 · 日本 PORTER STORE（不含 PORTER EXCHANGE）及 POTR STORE', '12月23日からPORTER EXCHANGEを除く国内のPORTER STOREおよびPOTR STOREで取り扱う。',
        source('FASHIONSNAP', 'https://www.fashionsnap.com/article/2026-12-08/potr-pokemon/'),
        source('Impress Watch', 'https://www.watch.impress.co.jp/docs/news/2162955.html', '店舗発売日は12月23日。'))
    ]
  },
  {
    row: {id:256, url:'https://shouyou.gamersky.com/news/202612/2260234.shtml',
      title:'《太空杀》×《十日终焉》联动现已上线', brand:'太空杀', ip_name:'十日终焉',
      product:null, source:'游民星空·联动', category:'game', region:'cn', collab_type:'collab', tier:'featured',
      pub_date:'2026-12-04', start_date:'2026-12-04', end_date:null, date_source:'发文日推断（标题称已在售）'},
    related: 'https://shouyou.gamersky.com/news/202612/2265900.shtml',
    previous: {checkedAt:'2026-12-19T04:07:06.310Z',
      date:'2026-12-31', label:'登顶活动截止', kind:'end', scope:'仅指「终焉列车」，其他内容时间另计',
      quote:'12月4日-12月31日，全新登顶活动「终焉列车」正式开启'},
    events: [
      event('2026-12-11', '联动皮肤上线', 'start', '十日终焉 · 齐夏、陈俊南、乔家劲身份皮肤', '12月11日正式上线',
        source('太空杀官方微博', 'https://www.sina.cn/news/detail/5374637634486505.html')),
      event('2027-02-04', '皮肤夺宝截止', 'end', '仅限十日终焉神话身份皮肤夺宝', '12月11日-2月4日，十日终焉联动神话皮肤夺宝开启！',
        source('好游快爆 · 太空杀更新日志', 'https://m.3839.com/gamehistorylog/143547.htm'))
    ]
  },
  {
    row: {id:455, url:'https://dy.163.com/article/LDLU59QN05188NJM.html',
      title:'PALACE × Carhartt WIP 第三回合作 Holiday 26 联名系列', brand:'PALACE', ip_name:'Carhartt WIP',
      product:null, source:'搜索兜底', category:'fashion', region:'overseas', collab_type:'collab', tier:'archive',
      pub_date:'2026-12-09', start_date:'2026-12-11', end_date:null, date_source:'标题定档'},
    detail: {state:'published', revision:1, updated_at:'2026-12-19T10:41:51.028507+08:00'},
    previous: {checkedAt:'2026-12-18T11:46:00+08:00',
      date:'2026-12-12', label:'日本网店开售', kind:'start', scope:'Carhartt WIP Japan 官网 · 当地 11:00',
      quote:'12月12日(土)にCarhartt WIP Japan オンラインにてリリース。'},
    events: [
      event('2026-12-11', '欧美开售', 'start', 'Holiday 26 · PALACE 欧洲和北美渠道', 'It drops Friday, December 11 in Europe and North America',
        source('Shopenauer', 'https://www.shopenauer.com/en/news/palace-carhartt-wip-december-11-collection'),
        source('Hypebeast', 'https://hypebeast.com/2026/12/palace-skateboards-carhartt-wip-reunite-holiday-26-capsule-release-info', 'Friday, December 11, 2026, at 11 a.m. GMT'))
    ]
  },
  {
    row: {id:475, url:'https://www.scla.com.cn/Cn/Index/pageView/catid/18/id/4912/ip/13.html',
      title:'一番赏 新世纪福音战士新剧场版:破 2026年12月5日发售', brand:null, ip_name:'新世纪福音战士',
      product:null, source:'新创华·海外授权', category:'anime', region:'overseas', collab_type:'licensing', tier:'archive',
      pub_date:'2026-11-12', start_date:'2026-12-05', end_date:null, date_source:'标题定档'},
    detail: {state:'published', revision:1, updated_at:'2026-12-19T10:40:55.434355+08:00'},
    events: [
      event('2026-12-05', '发售', 'start', '日本一番赏官方渠道', '一番赏 新世纪福音战士新剧场版:破 2026年12月5日发售',
        source('新创华官方公告', 'https://www.scla.com.cn/Cn/Index/pageView/catid/18/id/4912/ip/13.html'))
    ]
  },
  {
    row: {id:469, url:'https://m.163.com/dy/article/LDI49KGO0519EGA0.html#d9',
      title:'CoCo都可 × 《战双帕弥什》', brand:'CoCo 都可', ip_name:'战双帕弥什',
      product:null, source:'餐宝典·一周茶咖·2026-12-07', category:'food', region:'cn', collab_type:'collab', tier:'archive',
      pub_date:'2026-12-07', start_date:'2026-12-05', end_date:'2026-12-18', date_source:'正文日期区间 12月5—18日'},
    detail: {state:'published', revision:2, updated_at:'2026-12-19T11:30:28.19084+08:00'},
    events: [
      event('2026-12-05', '联动饮品开售', 'start', '全国活动门店 · 战双联动饮品', '开售时间：12/5-12/18',
        source('战双帕弥什官方公告', 'https://www.taptap.cn/moment/877533786261162365')),
      event('2026-12-18', '联动饮品销售截止', 'end', '全国活动门店 · 战双联动饮品', '开售时间：12/5-12/18',
        source('战双帕弥什官方公告', 'https://www.taptap.cn/moment/877533786261162365'))
    ]
  }
]

// 这些活动没有对应的云记录。只进日历，不生成云端 id。
const standalone = [
  {
    row: {url:'https://www.grenge.co.jp/news/?p=2642',
      title:'波可龙迷宫 × 新世纪福音战士 第三弹联动', brand:'波可龙迷宫', ip_name:'新世纪福音战士',
      source:'Grenge 官方公告', date:'2026-12-01', region:'overseas', category:'game', collab_type:'collab',
      image_url:'https://www.grenge.co.jp/news/wp-content/uploads/2026/11/02.png'},
    events: [
      event('2026-12-01', '第三弹开启', 'start', '日本 · 游戏内联动', '2026年12月1日(火)から2026年12月27日(日)まで',
        source('Grenge 官方公告', 'https://www.grenge.co.jp/news/?p=2642')),
      event('2026-12-27', '第三弹结束', 'final', '日本 · 本次游戏联动', '2026年12月1日(火)から2026年12月27日(日)まで',
        source('Grenge 官方公告', 'https://www.grenge.co.jp/news/?p=2642'))
    ]
  },
  {
    row: {url:'https://nowre.com/fashion/1086233/palace-x-the-north-face-purple-label-quanxinlianmingxiliefabu/',
      title:'PALACE × THE NORTH FACE Purple Label 全新联名系列', brand:'PALACE', ip_name:'THE NORTH FACE Purple Label',
      source:'NOWRE 现客', date:'2026-12-15', region:'overseas', category:'fashion', collab_type:'collab',
      image_url:'https://nowre.com/wp-content/uploads/2026/12/palaceskateboards-1-3x4-4.jpg'},
    events: [
      event('2026-12-14', '入场抽选开始', 'start', '仅限日本直营店 12 月 19 日入场抽选 · 日本时间 18:00', '2026年12月14日（月）18時00分より〜2026年12月16日（水）14時59分',
        source('nanamica 直营店入场抽选', 'https://reg34.smp.ne.jp/regist/is?SMPFORM=pdlc-mfoclc-ca5524bf55e7a64797a15f8d6a2fbb2e')),
      event('2026-12-16', '入场抽选截止', 'end', '仅限日本直营店 12 月 19 日入场抽选 · 日本时间 14:59', '2026年12月14日（月）18時00分より〜2026年12月16日（水）14時59分',
        source('nanamica 直营店入场抽选', 'https://reg34.smp.ne.jp/regist/is?SMPFORM=pdlc-mfoclc-ca5524bf55e7a64797a15f8d6a2fbb2e')),
      event('2026-12-19', '日本限定发售', 'start', '日本限定 · THE NORTH FACE Purple Label 联名冬季系列', '2026年12月19日（土）より日本国内限定で発売予定です',
        source('nanamica 官方公告', 'https://www.nanamica.com/contents/1447'))
    ]
  },
  {
    row: {url:'https://nowre.com/fashion/1086304/oakley-x-kiko-kostadinov-terraforma-xianliangbanjijiangfashou/',
      title:'Oakley × Kiko Kostadinov Terraforma 限量版', brand:'Oakley', ip_name:'Kiko Kostadinov',
      source:'NOWRE 现客', date:'2026-12-15', region:'overseas', category:'fashion', collab_type:'collab',
      image_url:'https://nowre.com/wp-content/uploads/2026/12/oakley-Oakley-x-kikokostadinov-Terrafo-1-3x4-1.jpg'},
    events: [
      event('2026-12-18', '官网及指定门店发售', 'start', '日本 · Oakley 官网、涩谷直营店和指定经销商', '12月18日（金）：\n直営オークリーストア（渋谷店限定）\n対象のオークリー正規取扱店\nオークリー公式オンラインストア（Oakley.com）',
        source('Oakley 日本发售公告', 'https://prtimes.jp/main/html/rd/p/000000134.000053882.html')),
      event('2026-12-19', '东京店发售', 'start', '日本 · Kiko Kostadinov 东京店和指定经销商', '12月19日（土）\nキコ コスタディノフ 東京\n対象のキコ・コスタディノフ正規取扱店',
        source('Oakley 日本发售公告', 'https://prtimes.jp/main/html/rd/p/000000134.000053882.html'))
    ]
  },
  {
    row: {url:'https://nowre.com/fashion/1086258/wacko-maria-xieshou-careering-tuichuquanxinhezuoxilie/',
      title:'WACKO MARIA × CAREERING 联名配饰', brand:'WACKO MARIA', ip_name:'CAREERING',
      source:'NOWRE 现客', date:'2026-12-15', region:'overseas', category:'fashion', collab_type:'collab',
      image_url:'https://files.nowre.com/articles/2026/12/careering.jp_1797241240_4051875536007212104_2964137089.jpg?x-oss-process=image%2Fresize%2Cw_1200%2Fformat%2Cjpg%2Fquality%2Cq_82'},
    events: [
      event('2026-12-19', '联名配饰发售', 'start', '日本 · PARADISE TOKYO、双方官方网店及指定零售店', '2026年12月19日よりPARADISE TOKYO',
        source('WACKO MARIA 官方公告', 'https://cdn.wackomaria.co.jp/news/careering-wackomaria-26fwlook'))
    ]
  },
  {
    row: {url:'https://socialbeta.com/campaign/29230',
      title:'BAPE × LISA 联名粉亮登场', brand:'BAPE', ip_name:'LISA',
      source:'SocialBeta·跨界联名', date:'2026-12-14', region:'cn', category:'fashion', collab_type:'collab',
      image_url:'https://socialbeta.oss-cn-hangzhou.aliyuncs.com/upload/24325-EcdlgvhWnWCdtJsv.jpg'},
    events: [
      event('2026-12-19', '限量系列发售', 'start', 'BAPE × LISA · 指定门店及官方线上渠道', '2026年12月19日（土）より',
        source('BAPE 官方公告', 'https://jp.bape.com/blogs/news/lisa-2026'),
        source('Freestyle · 内地门店和天猫', 'https://www.freestyle666.com/m/view.php?aid=30702', '发售日期：2026年12月19日'))
    ]
  }
]

const byId = new Map(bindings.map(b=>[b.row.id,b]))
const matches = (x,expected) => Object.keys(expected).every(k=>x?.[k]===expected[k])

function canAppend(x,{row,detail,previous},preview) {
  if (x.changedAt || x.dateConflict || x.historyDateConflict || x.dateWithdrawn || x.pending ||
      x.omit || x.guideProblem || x.error || x.relatedEvent || x.campaignDuplicate ||
      x.date!==row.pub_date) return false
  if (preview) {
    // 本地快照没有扩展版本，也可能没有分级。只填确实空白且无扩展依赖的主稿。
    return !detail && !previous && x.cloudId==null && x.calendarDetail===undefined &&
      !x.verification && !statusFor(x,'').timeline.length &&
      Object.entries(row).every(([k,v])=>x[k]===v || x[k]===undefined && (k==='tier'||v===null))
  }
  if (x.cloudId!==row.id || !matches(x,row)) return false
  if (detail) {
    if (!matches(x.calendarDetail,detail) || x.calendarDetail.eventCount!==(previous?1:0)) return false
  } else if (x.calendarDetail!==null) return false

  const v=x.verification
  // 仅追加到原样保留的 256 静态节点、455 云端节点。新核验和已清空的旧节点一律不补。
  if (previous) {
    const {checkedAt,...event}=previous
    return v?.checkedAt===checkedAt && v.events?.length===1 && matches(v.events[0],event) &&
      statusFor(x,'').timeline.length===1
  }
  // 469 与 475 只核过指定版的空日期，绝不补回旧攻略。
  return detail ? v?.checkedAt===null && v.events?.length===0 : v===undefined
}

function urlsOf(x) {
  let also=x.also_urls
  if (typeof also==='string') {
    try { also=JSON.parse(also) } catch { also=[also] }
  }
  const reports=Array.isArray(x.dateReports)?x.dateReports.map(r=>r?.url):[]
  return [x.url,...(Array.isArray(also)?also:[]),...reports]
}

const pair=x=>[x.brand,x.ip_name].map(s=>String(s||'').toLowerCase().replace(/[\s®™]/g,'')).sort().join('|')

export function applyCalendarEvidence(items,{preview=false,detailsAvailable,pilot=false}={}) {
  if (!items.length || pilot || detailsAvailable===false) return items
  // 即使调用方误传了成功标志，也不能把扩展读取失败的快照当成“没有扩展”。
  if (!preview && (detailsAvailable!==true || items.some(x=>!x.calendarOnly && x.calendarDetail===undefined))) return items
  if (preview && items.some(x=>x.cloudId!=null)) return items
  const urls=new Set(items.flatMap(urlsOf))
  const pairs=new Set(items.map(pair))
  const out=items.map(x=>{
    const b=byId.get(x.id)
    if (!b || b.related && urls.has(b.related) || !canAppend(x,b,preview)) return x
    const events=[...(x.verification?.events||[]),...b.events].sort((a,b)=>a.date.localeCompare(b.date))
    return {...x,...(b.reportedOn ? {reportedOn:b.reportedOn} : {}),verification:{checkedAt:b.checkedAt || checkedAt,events}}
  })
  for (const {row,events} of standalone) {
    // 同场进入主表、关联来源或审核记录后，不再生成单独的日历入口。
    if (urls.has(row.url) || pairs.has(pair(row))) continue
    out.push({...row,pub_date:row.date,calendarOnly:true,images:[row.image_url],image_source:row.url,
      verification:{checkedAt,events}})
  }
  return out
}
