import { purchases } from './purchase-notes.js'
// 逐条核对授权方正文或媒体明确转述的日期，保留适用范围和原句。
const checkedAt = '2026-12-15T11:18:25Z'
const checkedDec18 = '2026-12-18T03:23:38Z'
const teaParty = {name:'瑞幸咖啡活动指南', url:'https://www.sina.cn/news/detail/5374893778275732.html'}
const chiikawa = {name:'Applibot 发行公告', url:'https://www.applibot.co.jp/news/202612071308234872/'}
const raffle = [
  {name:'UP TO DATE',url:'https://uptodate.tokyo/palace-skateboards-x-winmau-holiday-26-week4/',quote:'WEB抽選 12/14 18:00〜12/16 14:59'},
  {name:'SNEAKER HACK',url:'https://sneakerhack.com/archives/295833',quote:'商品ごとのWEB抽選 12月14日（月）18:00〜12月16日（水）14:59'}
]
const popups = [
  ['东京 · 西武池袋本店 1 楼','2026-12-19','2027-01-17','2026年12月19日（土）〜2027年1月17日（日）'],
  ['仙台 · PARCO1 5 楼','2026-12-25','2027-01-11','2026年12月25日（金）〜2027年1月11日（月・祝）'],
  ['大阪 · 天王寺 MIO 本馆 6 楼','2026-12-26','2027-01-12','2026年12月26日（土）〜2027年1月12日（火）'],
  ['名古屋 · PARCO 西馆 8 楼','2027-01-16','2027-01-31','2027年1月16日（土）〜2027年1月31日（日）'],
  ['福冈 · 博多丸井 7 楼','2027-01-29','2027-02-14','2027年1月29日（金）〜2027年2月14日（日）']
]

const checkedBatch = '2026-12-18T03:46:00Z'
const mms = {name:'洛克王国：世界官方公告',url:'https://www.taptap.cn/moment/880455777431586290'}
const kfc = {name:'遗忘之海官方微博',url:'https://www.sina.cn/news/detail/5374878677996895.html'}
const coco = {name:'战双帕弥什官方稿 · 高手游',url:'https://www.gaoshouyou.com/zhuanqu/1004071.html'}
const sony = {name:'CoCo 都可官方微博',url:'https://www.sina.cn/news/detail/5368385896190211.html'}
const heytea = {name:'亿邦动力',url:'https://www.ebrun.com/20261216/728692.shtml'}
const pop = [heytea,{name:'红餐网',url:'https://m.canyin88.com/zixun/2026/12/15/114815.html',quote:'12月18日至12月25日'}]
const donut = {name:'I’m donut？运营方 peace put',url:'https://peaceput.com/news/2026-12-03-9rf4kh4vn2ia/'}
const magic = {name:'游戏日报 · 转述 MAGI 公告',url:'https://news.yxrb.net/2026/1130/7912.html'}
const path = {name:'无期迷途运营团队',url:'https://www.taptap.cn/moment/875804600546888304?group_id=274347'}
const gratte = {name:'米游宇宙共研社 · 转载游戏公告',url:'https://miyouverse.reh.tw/archives/12056'}
const marimo = {name:'Marimo Craft 官方公告',url:'https://marimocraft.co.jp/event/ig1211/'}
const oakley = {name:'Oakley 日本发售公告',url:'https://prtimes.jp/main/html/rd/p/000000134.000053882.html'}
const checkedMore = '2026-12-18T03:50:00Z'
const grenge = 'https://www.grenge.co.jp/news/?p=2642'
const starbucks = {name:'星巴克台湾活动页',url:'https://www.starbucks.com.tw/stores/allevent/show.jspx?n=5424'}
const jojo = {name:'NOWnews',url:'https://www.nownews.com/news/6897969'}
const gamers = {name:'4Gamers',url:'https://www.4gamers.com.tw/news/detail/83742/-jojos-bizarre-adventure-golden-wind-hechalou-tea'}

export const verified = {
  'https://news.tvbs.com.tw/life/4059826': {checkedAt:checkedMore,events:[
    {date:'2026-12-10',label:'会员抢先购',kind:'start',scope:'台湾地区 · 仅星礼程会员',quote:'2026/12/10 (四) 星禮程會員搶先購',sources:[starbucks]},
    {date:'2026-12-11',label:'正式上市',kind:'start',scope:'台湾地区 · DINOTAENG 联名商品',quote:'2026/12/11 (五) 正式上市',sources:[starbucks]}
  ]},
  'https://neww.tw/hechalou-jojo-two': {checkedAt:checkedMore,events:[
    {date:'2026-12-05',label:'第一波开售',kind:'start',scope:'台湾地区 · 扑克牌、布加拉提饮料提袋等',quote:'第一波12月5日起販售',
      sources:[jojo,{...gamers,quote:'12 月 5 日起第一波'}]},
    {date:'2026-12-12',label:'第二波开售',kind:'start',scope:'台湾地区 · 乔鲁诺饮料提袋及购物袋',quote:'第二波12月12日起販售',
      sources:[jojo,{...gamers,quote:'12 月 12 日第二波'}]}
  ]},
  [grenge]: {checkedAt:checkedMore,
    supplement:{title:'波可龙迷宫 × 新世纪福音战士 第三弹联动',brand:'波可龙迷宫',ip_name:'新世纪福音战士',
      source:'Grenge 官方公告',date:'2026-12-01',region:'overseas',category:'game',collab_type:'collab'},
    events:[
      {date:'2026-12-01',label:'第三弹开启',kind:'start',scope:'日本 · 游戏内联动',quote:'2026年12月1日(火)から2026年12月27日(日)まで'},
      {date:'2026-12-27',label:'第三弹结束',kind:'final',scope:'日本 · 本次游戏联动',quote:'2026年12月1日(火)から2026年12月27日(日)まで'}
    ]},
  'https://www.juksy.com/article/157823': {checkedAt:checkedMore,events:[
    {date:'2026-12-09',label:'网店开售',kind:'start',scope:'日本 PREMICO 网店 · 柯南莳绘糖果盒全 3 款',quote:'2026年12月9日(水)より',
      sources:[{name:'PREMICO 运营方公告',url:'https://www.atpress.ne.jp/news/655702'}]}
  ]},
  'https://www.juksy.com/article/157887': {checkedAt:checkedMore,events:[
    {date:'2026-12-09',label:'网店开售',kind:'start',scope:'日本 PREMICO 网店 · 初音未来斜背包',quote:'2026年12月9日（水）より',
      sources:[{name:'PREMICO 运营方公告',url:'https://www.atpress.ne.jp/news/655630'}]}
  ]},
  'https://post.m.smzdm.com/p/ad7o72wp': {checkedAt:checkedMore,events:[
    {date:'2026-12-11',label:'展会先行发售',kind:'start',scope:'日本东京漫展 2026 · 头文字 G 系列',quote:'2026年12月11日(金)～12月13日(日)',sources:[marimo]},
    {date:'2026-12-13',label:'先行销售截止',kind:'end',scope:'仅东京漫展现场',quote:'2026年12月11日(金)～12月13日(日)',sources:[marimo]}
  ]},
  'https://nowre.com/fashion/1086258/wacko-maria-xieshou-careering-tuichuquanxinhezuoxilie/': {checkedAt:checkedMore,events:[
    {date:'2026-12-19',label:'联名配饰发售',kind:'start',scope:'日本 · PARADISE TOKYO、双方官方网店及指定零售店',quote:'2026年12月19日よりPARADISE TOKYO',
      sources:[{name:'WACKO MARIA 官方公告',url:'https://cdn.wackomaria.co.jp/news/careering-wackomaria-26fwlook'}]}
  ]},
  'https://nowre.com/fashion/1086304/oakley-x-kiko-kostadinov-terraforma-xianliangbanjijiangfashou/': {checkedAt:checkedMore,events:[
    {date:'2026-12-17',label:'联名眼镜开售',kind:'start',scope:'日本时间 18:00 · Oakley 与 Kiko Kostadinov 官网',quote:'12月17日（木）18:00～',sources:[oakley]},
    {date:'2026-12-18',label:'指定门店发售',kind:'start',scope:'日本 · Oakley 涩谷直营店和指定授权渠道',quote:'12月18日（金）',sources:[oakley]},
    {date:'2026-12-19',label:'东京店发售',kind:'start',scope:'日本 · Kiko Kostadinov 东京店和指定授权渠道',quote:'12月19日（土）',sources:[oakley]}
  ]},
  'https://mp.weixin.qq.com/s?__biz=MzY4MTQxOTA1MQ==&mid=2247484241&idx=1&sn=c97329841115d8f18892bc18c4ba7f4a': {checkedAt:checkedMore,events:[
    {date:'2026-12-11',label:'周边开售',kind:'start',scope:'eeo Store 上海静安大悦城店及官方旗舰店',quote:'从2026年12月11日开始于 eeo Store上海静安大悦城店',
      sources:[{name:'艾思丽上海官方账号 · 公开存档',url:'https://nitter.rdrama.net/Athree3_China/status/2128746126102982771'}]}
  ]},
  'https://mp.weixin.qq.com/s?__biz=MzE5MTg1NjExMA==&mid=2247488883&idx=1&sn=819ebd59f30a6efb577a09cbb72718be': {checkedAt:checkedBatch, events:[
    {date:'2026-12-15',label:'联名上新',scope:'过冬指南 · 新品、包装及限定周边',kind:'start',
      quote:'12月15日起，喜茶 × 泡泡玛特 × SKULLPANDA 联名限定新品、周边、包装全球上线',
      sources:[{name:'喜茶官方微博',url:'https://www.sina.cn/news/detail/5375241116713245.html'}]},
    {date:'2026-12-18',label:'快闪开始',scope:'灵感小屋 · 北京三里屯、上海丰盛里、深圳湾万象城',kind:'start',
      quote:'12月18日至12月25日',sources:pop},
    {date:'2026-12-25',label:'快闪结束',scope:'仅限京沪深灵感小屋',kind:'end',quote:'12月18日至12月25日',sources:pop},
    {date:'2027-01-03',label:'主题店活动截止',scope:'仅限指定商圈的深度主题店',kind:'end',quote:'2026年12月15日至2027年1月3日',
      sources:[heytea,{...pop[1],quote:'2026年12月15日至2027年1月3日'}]}
  ]},
  'https://m.163.com/dy/article/LDI49KGO0519EGA0.html#d9': {checkedAt:checkedBatch,events:[
    {date:'2026-12-05',label:'套餐开售',scope:'战双联动饮品及套餐，周边数量有限',kind:'start',quote:'开售时间：12/5-12/18',sources:[coco]},
    {date:'2026-12-18',label:'套餐销售截止',scope:'仅限战双联动套餐',kind:'end',quote:'开售时间：12/5-12/18',sources:[coco]}
  ]},
  'https://socialbeta.com/campaign/29093': {checkedAt:checkedBatch,events:[
    {date:'2026-11-24',label:'门店打卡开始',scope:'全国 10 家索尼直营店',kind:'start',quote:'11月24日-12月13日期间',sources:[sony]},
    {date:'2026-12-13',label:'门店打卡截止',scope:'仅限索尼直营店打卡',kind:'end',quote:'11月24日-12月13日期间',sources:[sony]}
  ]},
  'https://ol.3dmgame.com/news/202612/43799.html': {checkedAt:checkedBatch,events:[
    {date:'2026-12-11',label:'套餐上线',scope:'肯德基 × 遗忘之海联动套餐',kind:'start',quote:'联动套餐时间: 2026/12/11~2027/1/1 23:59',sources:[kfc]},
    {date:'2027-01-01',label:'套餐截止',scope:'仅联动套餐 · 23:59',kind:'end',quote:'联动套餐时间: 2026/12/11~2027/1/1 23:59',sources:[kfc]}
  ]},
  'https://mp.weixin.qq.com/s?__biz=Mzg2NzYxOTU2OA==&mid=2247499170&idx=1&sn=de998f47cda5a38cc3e7bb06dfd3c0d7': {checkedAt:checkedBatch,events:[
    {date:'2026-12-18',label:'新年礼盒开售',scope:'12:00 · M&M’S 电商官方渠道',kind:'start',quote:'12月18日12：00， M&M’S 电商官方渠道开售联名新年礼盒',sources:[mms]},
    {date:'2026-12-18',label:'快闪开始',scope:'线下主题快闪，需提前预约入场',kind:'start',quote:'12月18日-12月20日，线下主题快闪启动',sources:[mms]},
    {date:'2026-12-20',label:'快闪结束',scope:'仅限线下主题快闪',kind:'end',quote:'12月18日-12月20日',sources:[mms]}
  ]},
  'https://www.163.com/dy/article/LDSSD8PD05567CI0.html#d33': {checkedAt:checkedBatch,events:[
    {date:'2026-12-18',label:'到店打卡',scope:'茶百道指定活动门店 · 参与活动领暖宝宝',kind:'start',
      quote:'12月18日，期待和各位种星人相逢',sources:[{name:'茶百道活动指南',url:'https://weibo.com/2/detail/5376853218955373'}]}
  ]},
  'https://mp.weixin.qq.com/s?__biz=MzAxNzA0MTYzMQ==&mid=2661641524&idx=2&sn=576fdcdbade5a711840e9f100ea8ab36': {checkedAt:checkedBatch,events:[
    {date:'2026-12-11',label:'联动开启',scope:'中国大陆滨寿司 · 宝可梦主题活动',kind:'start',
      quote:'将于2026年12月11日正式推出',sources:[{name:'旅法师营地 · 联动确认消息',url:'https://www.sina.cn/news/detail/5372351022893552.html'},
        {name:'知遇枢 · 活动攻略',url:'https://zhiyushuip.com/indexNewsDetail/641a4f37-8701-46f8-8ccc-63db47ea42e4',quote:'第一弹2026年12月11日–2027年1月10日'}]}
  ]},
  'https://www.163.com/dy/article/LD33VB9I05567CI0.html#d12': {checkedAt:checkedBatch,events:[
    {date:'2026-12-18',label:'UT 系列发售',scope:'掌上优衣库及中国大陆地区门店',kind:'start',
      quote:'2026年12月18日 掌上优衣库 及中国大陆地区门店开始贩售',sources:[{name:'优衣库中国官网',url:'https://www.uniqlo.cn/htmlcode_ghibli.html'}]}
  ]},
  'https://news.qq.com/rain/a/20261212A09Z5Y00': {checkedAt:checkedBatch,events:[
    {date:'2026-12-18',label:'梦核系列开售',scope:'名创优品 × Blythe 梦核少女系列，多渠道',kind:'start',
      quote:'12.18 起 多渠道开售',sources:[{name:'名创优品官方微博',url:'https://www.sina.cn/news/detail/5375965846307127.html'}]}
  ]},
  'https://www.cqn.com.cn/cj/content/2026-12/15/content_9185543.htm': {checkedAt:checkedBatch,events:[
    {date:'2026-12-14',label:'联名套组开售',scope:'哄你过冬 · 抖音、天猫、京东、唯品会等线上渠道',kind:'start',
      quote:'自12月14日起在DPDP抖音、天猫、京东、唯品会等线上平台发售',sources:[{name:'中国质量新闻网',url:'https://www.cqn.com.cn/cj/content/2026-12/15/content_9185543.htm'},
        {name:'DPDP 官方微博 · 12 月 14 日',url:'https://www.sina.cn/news/detail/5375958291841451.html',quote:'哄你过冬计划正式上线'}]}
  ]},
  'https://socialbeta.com/campaign/29178': {checkedAt:checkedBatch,events:[
    {date:'2026-12-11',label:'鞋款发售',scope:'XA PRO 3D · Salomon 官方线上线下渠道',kind:'start',
      quote:'将于2026 年 12 月 11 日正式上线',sources:[{name:'萨洛蒙官方微博',url:'https://www.sina.cn/news/detail/5374654906897656.html'}]}
  ]},
  'https://www.gamersky.com/news/202611/2256024.shtml': {checkedAt:checkedBatch,events:[
    {date:'2026-11-30',label:'联动上线',scope:'梦幻魔法公主 · 天穗之咲稻姬联动内容',kind:'start',quote:'已于今日正式上线',sources:[magic]},
    {date:'2026-12-13',label:'特惠截止',scope:'仅限本体七五折优惠 · 北京时间 22:59',kind:'end',quote:'12月13日（周日）22:59（北京时间）',sources:[magic]}
  ]},
  'https://www.163.com/dy/article/LDVE6GT60511B8LM.html': {checkedAt:checkedBatch,events:[
    {date:'2026-12-17',label:'联名版开售',scope:'中国大陆 · 影石 X6 哈利·波特限定版',kind:'start',quote:'联名限定版在中国大陆上市',
      sources:[{name:'新浪科技 · 12 月 17 日',url:'https://finance.sina.com.cn/jjxw/2026-12-17/doc-inkemupq0997767.shtml'},
        {name:'IT之家 · 12 月 17 日',url:'https://www.ithome.com/1/043/650.htm',quote:'联名版全景相机今日开售'}]}
  ]},
  'https://news.qq.com/rain/a/20261205A05DNK00': {checkedAt:checkedBatch,events:[
    {date:'2026-12-17',label:'特别篇上线',scope:'逆战：未来 × 灵笼 · PC 和移动端',kind:'start',quote:'联动特别篇12月17日PC/移动上线',
      sources:[{name:'逆战未来官方微博',url:'https://www.sina.cn/news/detail/5372734555296080.html'}]}
  ]},
  'https://shouyou.gamersky.com/news/202612/2265900.shtml': {checkedAt:checkedBatch,events:[
    {date:'2026-12-11',label:'联动皮肤上线',scope:'十日终焉 · 齐夏、陈俊南、乔家劲身份皮肤',kind:'start',quote:'12月11日正式上线',
      sources:[{name:'太空杀官方微博',url:'https://www.sina.cn/news/detail/5374637634486505.html'}]},
    {date:'2027-02-04',label:'皮肤夺宝截止',scope:'仅限十日终焉神话身份皮肤夺宝',kind:'end',quote:'12月11日-2月4日，十日终焉联动神话皮肤夺宝开启！',
      sources:[{name:'好游快爆 · 太空杀更新日志',url:'https://m.3839.com/gamehistorylog/143547.htm'}]}
  ]},
  'https://www.163.com/dy/article/LE4GFB8F0511CPVM.html': {checkedAt:checkedBatch,events:[
    {date:'2026-12-18',label:'Pro 新机开售',scope:'一加 Turbo 7 Pro · 10:00，指定渠道可选一人之下限量礼盒',kind:'start',
      quote:'12 月 18 日 10:00 正式开售',sources:[{name:'IT之家',url:'https://m.ithome.com/html/1043720.htm'},
        {name:'新浪科技',url:'https://finance.sina.com.cn/tech/mobile/n/n/2026-12-17/doc-inkemyvf1583709.shtml',quote:'在指定渠道购买一加 Turbo 7 Pro'}]}
  ]},
  'https://socialbeta.com/campaign/29235': {checkedAt:checkedBatch,events:[
    {date:'2026-12-10',label:'定制礼盒开售',scope:'小米手环 11 原神定制版 · 魈主题',kind:'start',quote:'小米手环11原神定制版现已开售',
      sources:[{name:'派蒙的工作笔记官方微博 · 12 月 10 日',url:'https://www.sina.cn/news/detail/5374669806370884.html'}]}
  ]},
  'https://www.gamersky.com/news/202611/2256400.shtml': {checkedAt:checkedBatch,events:[
    {date:'2026-12-09',label:'主题活动开启',scope:'无期迷途 × 三体 · 群星终将应答',kind:'start',quote:'「群星终将应答」12月09日开启',sources:[path]},
    {date:'2027-01-06',label:'追踪截止',scope:'仅寂宇燃星、星间飞行 · 09:59',kind:'end',quote:'开服后~01月06日 09:59',sources:[path]}
  ]},
  'https://mp.weixin.qq.com/s?__biz=Mzg5MzAzNjIxNA==&mid=2247542626&idx=6&sn=3810f39300603157402532a272d2ce92': {checkedAt:checkedBatch,events:[
    {date:'2026-12-12',label:'限量发售',kind:'start',scope:'日本 · 复仇者联盟：末日之战系列，指定门店及官网',quote:'2026年12月12日（土）より',
      sources:[{name:'BAPE 日本官网',url:'https://jp.bape.com/blogs/news/doomsday'}]}
  ]},
  'https://news.qq.com/rain/a/20261206A07UVB00': {checkedAt:checkedBatch,events:[
    {date:'2026-12-05',label:'第二弹发售',kind:'start',scope:'日本 · MICKEY & FRIENDS 鲨鱼连帽衫，授权门店及官网',
      quote:'2026年12月5日(土)より',sources:[{name:'BAPE 日本官网',url:'https://jp.bape.com/blogs/news/mickey-and-friends-drop2'}]}
  ]},
  'https://japan.asoventure.jp/cn/article/im-donut-dorami-chan-collab-japan-guide-2026': {checkedAt:checkedBatch,events:[
    {date:'2026-12-11',label:'限定开售',kind:'start',scope:'日本 · 哆啦美限定甜甜圈及周边',quote:'販売期間：2026年12月11日（金）〜2027年1月11日（月・祝）',sources:[donut]},
    {date:'2027-01-11',label:'限定销售结束',kind:'end',scope:'日本 · 哆啦美限定系列',quote:'販売期間：2026年12月11日（金）〜2027年1月11日（月・祝）',sources:[donut]}
  ]},
  'https://hk.news.yahoo.com/pok-mon-%E8%88%87-yoshida-co-090002090.html': {checkedAt:checkedBatch,events:[
    {date:'2026-12-23',label:'门店发售',kind:'start',scope:'宝可梦 30 周年 · 日本 PORTER STORE（不含 PORTER EXCHANGE）及 POTR STORE',
      quote:'12月23日からPORTER EXCHANGEを除く国内のPORTER STOREおよびPOTR STOREで取り扱う。',
      sources:[{name:'FASHIONSNAP',url:'https://www.fashionsnap.com/article/2026-12-08/potr-pokemon/'},
        {name:'Impress Watch',url:'https://www.watch.impress.co.jp/docs/news/2162955.html',quote:'店舗発売日は12月23日。'}]}
  ]},
  'https://socialbeta.com/campaign/29230': {checkedAt:checkedBatch,events:[
    {date:'2026-12-19',label:'限量系列发售',scope:'BAPE × LISA · 指定门店及官方线上渠道',kind:'start',quote:'2026年12月19日（土）より',
      sources:[{name:'BAPE 官方公告',url:'https://jp.bape.com/blogs/news/lisa-2026'},
        {name:'Freestyle · 内地门店和天猫',url:'https://www.freestyle666.com/m/view.php?aid=30702',quote:'发售日期：2026年12月19日'}]}
  ]},
  'https://news.qq.com/rain/a/20261213A07YNY00': {checkedAt:checkedBatch,events:[
    {date:'2026-12-19',label:'第三次联名发售',scope:'Crash Work · Vans 国内指定门店及官网',kind:'start',
      quote:'2026 年 12 月 19 日起登陆 Vans 国内指定店铺',sources:[{name:'Freestyle · 上海发布稿',url:'https://www.freestyle666.com/m/view.php?aid=30685'},
        {name:'INVINCIBLE 官方公告',url:'https://global.invincible.com.tw/pages/story-invincible%C2%AE-x-vans-crash-work',quote:'Available in Asia on Saturday, December 19th'}]}
  ]},
  'https://dy.163.com/article/LDLU59QN05188NJM.html': {checkedAt:checkedBatch,events:[
    {date:'2026-12-11',label:'欧美开售',scope:'Holiday 26 · PALACE 欧洲和北美渠道',kind:'start',quote:'It drops Friday, December 11 in Europe and North America',
      sources:[{name:'Shopenauer',url:'https://www.shopenauer.com/en/news/palace-carhartt-wip-december-11-collection'},
        {name:'Hypebeast',url:'https://hypebeast.com/2026/12/palace-skateboards-carhartt-wip-reunite-holiday-26-capsule-release-info',quote:'Friday, December 11, 2026, at 11 a.m. GMT'}]},
    {date:'2026-12-12',label:'日本网店开售',scope:'Carhartt WIP Japan 官网 · 当地 11:00',kind:'start',quote:'12月12日(土)にCarhartt WIP Japan オンラインにてリリース。',
      sources:[{name:'Carhartt WIP 日本官网',url:'https://carhartt-wip.jp/blogs/journal/palace-carhartt-wip-holiday-26-collection'}]}
  ]},
  'https://gnn.gamer.com.tw/detail.php?sn=316334': {checkedAt:checkedBatch,events:[
    {date:'2026-12-09',label:'联动开始',scope:'台北西门站及香港旺角两家门店',kind:'start',quote:'2026年12月9日（三）-2027年1月3日（日）',sources:[gratte]},
    {date:'2027-01-03',label:'门店联动结束',scope:'仅限台北西门站及香港旺角两家门店',kind:'end',quote:'2026年12月9日（三）-2027年1月3日（日）',sources:[gratte]}
  ]},
  'https://news.gamme.com.tw/1775469': {checkedAt:checkedBatch,events:[
    {date:'2026-12-08',label:'预约开始',kind:'start',scope:'日本 · 咒术回战第三季联名表全 7 款',quote:'2026年12月8日予約開始',
      sources:[{name:'ANGEL CLOVER 运营方公告',url:'https://prtimes.jp/main/html/rd/p/000002090.000025284.html'}]},
    {date:'2027-01-22',label:'正式发售',kind:'start',scope:'日本 · 咒术回战第三季联名表全 7 款',quote:'2027年1月22日発売',
      sources:[{name:'ANGEL CLOVER 运营方公告',url:'https://prtimes.jp/main/html/rd/p/000002090.000025284.html'}]}
  ]},
  'https://fashion.ettoday.net/news/3288984': {checkedAt:checkedBatch,events:[
    {date:'2027-01-06',label:'联名包发售',kind:'start',scope:'美乐蒂与钢琴酱 WIREBAG 系列 · 日本官网及门店',quote:'2027年1月6日より',
      sources:[{name:'StartHome · 转述日本品牌公告',url:'https://home.kingsoft.jp/news/life/torso-jack/78268.html'},
        {name:'WWDJAPAN',url:'https://www.wwdjapan.com/articles/2571356',quote:'2027年1月6日、サンリオのキャラクター'}]}
  ]},
  'https://socialbeta.com/campaign/29186': {checkedAt:checkedDec18, events: [
    {date:'2026-12-19', label:'国区鞋款发售', scope:'Air Max 1 Low Poly · 国区 SNKRS 及沪穗指定门店', kind:'start',
      quote:'将于 12 月 19 日正式发售',
      sources:[{name:'FLIGHTCLUB 中文站 · 转述国区 SNKRS 预告',url:'https://www.flightclub.cn/news/90033'}]}
  ]},
  'https://nowre.com/fashion/1086233/palace-x-the-north-face-purple-label-quanxinlianmingxiliefabu/': {checkedAt:checkedDec18, events: [
    {date:'2026-12-14', label:'抽选开始', scope:'nanamica 网店商品抽选 · 日本时间 18:00', kind:'start', quote:raffle[0].quote, sources:raffle},
    {date:'2026-12-16', label:'抽选截止', scope:'仅限 nanamica 网店商品抽选 · 日本时间 14:59', kind:'end', quote:raffle[0].quote, sources:raffle},
    {date:'2026-12-19', label:'日本限定发售', scope:'秋冬系列 · PALACE 日本官网及指定门店，部分渠道需抽选', kind:'start',
      quote:'12月19日（土）より日本国内限定で発売', sources:[
        {name:'Hypebeast 日本',url:'https://hypebeast.com/jp/2026/12/palace-skateboards-the-north-face-purple-label-japan-exclusive-fw26-collection-release-info'},
        {name:'SNEAKER HACK',url:'https://sneakerhack.com/archives/295833',quote:'日本限定コレクションが12月19日発売'}
      ]}
  ]},
  'https://m.163.com/dy/article/LE4P088S0519EGA0.html#d3': {checkedAt:checkedDec18,
    relatedUrl:'https://mp.weixin.qq.com/s?__biz=MzE5MTg1NjExMA==&mid=2247488838&idx=1&sn=1c1f6e15e2e4f622facf331eebfe69b1', events: [
    {date:'2026-12-14', label:'联动上线', scope:'冬日特别茶会 · 第一波', kind:'start',
      quote:'瑞幸咖啡×原神全新联动将于12月14日正式上线',
      sources:[{name:'原神官方微博',url:'https://sina.cn/news/detail/5374531390409695.html'}]},
    {date:'2026-12-14', label:'快闪报名', scope:'14:00 起 · 广州天河金融城广场店', kind:'start',
      quote:'12月14日14:00起', sources:[teaParty]},
    {date:'2026-12-18', label:'快闪开始', scope:'广州天河金融城广场店 · 每天 10:00', kind:'start',
      quote:'12月18日-12月20日', sources:[teaParty]},
    {date:'2026-12-20', label:'快闪最后一天', scope:'仅限广州天河金融城广场店快闪', kind:'end',
      quote:'12月18日-12月20日', sources:[teaParty]},
    {date:'2026-12-21', label:'第二弹上新', scope:'冬日特别茶会 · 贴纸与四款可动挂件', kind:'start',
      quote:'12月21日第二弹联名周边准时上线',
      sources:[{name:'瑞幸咖啡官方微博',url:'https://sina.cn/news/detail/5376388627435588.html'},
        {name:'餐宝典 · 周边款式',url:'https://m.163.com/dy/article/LE4P088S0519EGA0.html#d3',quote:'第二波（12月21日）切换为贴纸和四款可动挂件'}]}
  ]},
  'https://m.163.com/dy/article/LE4P088S0519EGA0.html#d2': {checkedAt:checkedDec18,
    relatedUrl:'https://so.html5.qq.com/page/real/search_news?docid=70000021_9536b163eb453352', events: [
    {date:'2026-12-14', label:'联名开启', scope:'十年重逢，共饮抹茶 · 活动门店', kind:'start',
      quote:'联名今日官宣，12月14日正式开启',
      sources:[{name:'星度视频 · 官宣报道',url:'https://www.sina.cn/news/detail/5370959214677450.html'},
        {name:'蜜雪冰城微博存档',url:'https://peachring.com/u/1704709632-%E8%9C%9C%E9%9B%AA%E5%86%B0%E5%9F%8E/5370892424053027',quote:'12月14日联名活动正式开启'}]}
  ]},
  'https://nowre.com/fashion/1086179/kith-xieshou-marvel-tuichu-doctor-doom-lianmingxilie/': {checkedAt:checkedDec18,
    relatedUrl:'https://dy.163.com/article/LE55EE910518DO84.html', events: [
    {date:'2026-12-14', label:'系列发售', scope:'毁灭博士系列 · 纽约、伦敦、巴黎、东京各时区 11:00', kind:'start',
      quote:'Marvel | Kith for Doctor Doom releases as Kith’s Monday Program™ on December 14th',
      sources:[{name:'Kith 发布公告',url:'https://kith.com/blogs/discover/marvel-kith-for-doctor-doom'}]}
  ]},
  'https://www.gamersky.com/news/202612/2263774.shtml': {checkedAt:checkedDec18, events: [
    {date:'2026-12-15', label:'开放购买', scope:'《沙丘》联动战争债券', kind:'start',
      quote:'folding space to your Super Destroyer on December 15',
      sources:[{name:'PlayStation 官方博客',url:'https://blog.playstation.com/2026/12/08/invasion-of-the-automatons-in-helldivers-2s-wings-of-annihilation-major-update-out-now'}]}
  ]},
  'https://m.dongman.la/news/c/4522.html': {checkedAt:checkedDec18, events: [
    {date:'2026-12-19', label:'第五弹发售', scope:'日本官方网店 · 当地时间 11:00', kind:'start',
      quote:'2026年12月19日（土）より発売！', sources:[chiikawa]},
    ...popups.flatMap(([scope,start,end,quote])=>[
      {date:start, label:'快闪开始', scope, kind:'start', quote, sources:[chiikawa]},
      {date:end, label:'快闪结束', scope, kind:'end', quote, sources:[chiikawa]}
    ])
  ]},
  'https://www.gamersky.com/news/202612/2265526.shtml': {checkedAt, events: [
    {date:'2027-01-26', label:'角色上线', scope:'街霸 6 第四赛季 · 蒂法', kind:'start', quote:'蒂法作为第四赛季新角色，将于2027年1月26日正式上线'}
  ]},
  'https://www.gamersky.com/news/202611/2240181.shtml': {checkedAt, events: [
    {date:'2026-11-04', label:'联动开始', scope:'PS5、Xbox Series X|S、Steam', kind:'start', quote:'2026年11月4日～2027年1月29日——PlayStation5 / Xbox Series X|S / Steam'},
    {date:'2026-11-12', label:'联动开始', scope:'Nintendo Switch 2', kind:'start', quote:'2026年11月12日～2027年1月29日——Nintendo Switch 2'},
    {date:'2027-01-29', label:'联动截止', scope:'《迷宫饭》联动各平台', kind:'final', quote:'2026年11月4日～2027年1月29日——PlayStation5 / Xbox Series X|S / Steam 2026年11月12日～2027年1月29日——Nintendo Switch 2'}
  ]},
  'https://www.scla.com.cn/Cn/Index/pageView/catid/18/id/4414/ip/18.html': {checkedAt, events: [
    {date:'2027-07-09', label:'门店活动截止', scope:'仅限线下门店婚饰主题活动', kind:'end', quote:'品牌线下门店同步开启婚饰主题活动，活动持续至 2027年7月9日'}
  ]},
  'https://3g.ali213.net/news/html/1061073.html': {checkedAt, events: [
    {date:'2026-11-21', label:'满赠开始', scope:'《人中之龙》animate Fair 指定门店', kind:'start', quote:'2026年11月21日至12月13日期间举办“《人中之龙》animate Fair”'},
    {date:'2026-12-13', label:'满赠截止', scope:'《人中之龙》animate Fair 指定门店', kind:'end', quote:'2026年11月21日至12月13日期间举办“《人中之龙》animate Fair”'}
  ]},
  'https://www.scla.com.cn/Cn/Index/pageView/catid/18/id/4893/ip/16.html': {checkedAt, events: [
    {date:'2026-12-04', label:'套餐上线', scope:'全国 · 光之舞台、听见未来', kind:'start', quote:'【光之舞台】单杯周边套餐【听见未来】双杯周边套餐12月4日，全国上线'}
  ]},
  'https://www.scla.com.cn/Cn/Index/pageView/catid/18/id/4810/ip/12.html': {checkedAt, events: [
    {date:'2026-10-23', label:'发售', scope:'一番赏 · 真相的旋律', kind:'start', quote:'一番赏 名侦探柯南 真相的旋律 10月23日正式发售'}
  ]},
  'https://www.scla.com.cn/Cn/Index/pageView/catid/18/id/4795/ip/18.html': {checkedAt, events: [
    {date:'2026-10-29', label:'线上发售', scope:'小怪兽毛绒，原文标注 22:00', kind:'start', quote:'线上发售时间：2026年10月29日 22:00'},
    {date:'2026-10-30', label:'线下发售', scope:'小怪兽毛绒，按商场营业时间', kind:'start', quote:'线下发售时间：2026年10月30日'}
  ]},
  'https://www.scla.com.cn/Cn/Index/pageView/catid/18/id/4763/ip/11.html': {checkedAt, events: [
    {date:'2026-10-20', label:'陆续上市', scope:'荣光铸时系列腕表', kind:'start', quote:'10月20日起陆续上市'}
  ]},
  'https://www.scla.com.cn/Cn/Index/pageView/catid/18/id/4773/ip/31.html': {checkedAt, events: [
    {date:'2026-10-23', label:'快闪开始', scope:'上海五角场 · 主会场', kind:'start', quote:'主会场：2026年10月23日(周五) ～ 11月1日(周日)'},
    {date:'2026-10-24', label:'快闪开始', scope:'上海五角场 · 副会场', kind:'start', quote:'副会场：2026年10月24日(周六) ～ 10月26日(周一)'},
    {date:'2026-10-26', label:'副会场结束', scope:'上海五角场 · 副会场', kind:'end', quote:'副会场：2026年10月24日(周六) ～ 10月26日(周一)'},
    {date:'2026-11-01', label:'快闪结束', scope:'上海五角场 · 主会场', kind:'final', quote:'主会场：2026年10月23日(周五) ～ 11月1日(周日)'}
  ]},
  'https://www.scla.com.cn/Cn/Index/pageView/catid/18/id/4802/ip/18.html': {checkedAt, events: [
    {date:'2026-10-19', label:'预订开始', scope:'圆谷线上商店，限日本境内配送', kind:'start', quote:'预定时间：2026 年 10 月 19 日～2026 年 11 月 27 日'},
    {date:'2026-11-27', label:'预订截止', scope:'圆谷线上商店，限日本境内配送', kind:'end', quote:'预定时间：2026 年 10 月 19 日～2026 年 11 月 27 日'}
  ]},
  'https://www.scla.com.cn/Cn/Index/pageView/catid/18/id/4776/ip/11.html': {checkedAt, events: [
    {date:'2026-10-20', label:'先行预售', scope:'粉红骑士第二弹', kind:'start', quote:'10月20日 先行预售'}
  ]},
  'https://www.scla.com.cn/Cn/Index/pageView/catid/18/id/4930/ip/18.html': {checkedAt, events: [
    {date:'2026-11-14', label:'周边上线', scope:'欧布奥特曼十周年纪念周边', kind:'start', quote:'开播10周年纪念周边将于2026年 11月14日（周六）上线'}
  ]},
  'https://www.scla.com.cn/Cn/Index/pageView/catid/18/id/4923/ip/18.html': {checkedAt, events: [
    {date:'2026-11-10', label:'首发开售', scope:'天猫天闻角川图书旗舰店', kind:'start', quote:'11月10日 10:00天猫“天闻角川图书旗舰店”首发开售'}
  ]},
  'https://www.scla.com.cn/Cn/Index/pageView/catid/18/id/4864/ip/16.html': {checkedAt, events: [
    {date:'2026-10-26', label:'门店联动', scope:'上海指定门店', kind:'start', quote:'10月26日，【上海指定门店】联动开启'}
  ]},
  'https://www.scla.com.cn/Cn/Index/pageView/catid/18/id/4218/ip/11.html': {checkedAt, events: [
    {date:'2026-03-25', label:'预约开始', scope:'Graniph × 假面骑士', kind:'start', quote:'预约时间：2026年3月25日0:00～3月30日23:59'},
    {date:'2026-03-30', label:'预约截止', scope:'Graniph × 假面骑士', kind:'end', quote:'预约时间：2026年3月25日0:00～3月30日23:59'},
    {date:'2026-03-31', label:'发售', scope:'Graniph 官方网店及日本部分门店', kind:'start', quote:'发售时间：2026年3月31日（周二）起'}
  ]}
}

for (const [url,note] of Object.entries(purchases)) verified[url].purchase=note
