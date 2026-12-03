// IP 类型分类：10 类
// game 游戏 / anime 动漫 / toy 潮玩卡通 / food 茶饮餐饮 / beauty 美妆个护
// fashion 服饰运动 / lux 奢品珠宝 / culture 文创艺术 / life 家居数码 / other 其他
//
// 词典只用于给「已采集到」的联名打分类标签，不决定采集范围（采集是事件驱动的）。
// 词条一律是「专有名词」（IP 名 / 品牌名 / 商品形态词），不放通用词，避免误判。
//
// 判定优先级（2026-12-03 重构）：
//   1. 萌系卡通 / 潮玩 IP 词典（最强信号，沿用旧规则）
//   2. 商品形态（手办/毛绒/卡牌/文具/腕表/鞋服/口红…）—— 新 IP 靠形态也能归位
//   3. 来源强信号（游戏IP / 动漫IP / 新创华 / 游民星空）
//   4. IP 词典（游戏 > 动漫 > 文创 > 奢品 > 美妆 > 服饰 > 数码）
//   5. 品牌侧兜底（IP 未知时按品牌赛道归类）
//   6. other
//
// 重构动因：旧版 ANIME_RE 没有奥特曼/哥斯拉/假面骑士/超级战队/面包超人/初音未来，
// 导致新创华整条日漫授权源（约 60 条）全部掉进 other；茶饮品牌联名也全在 other。

const re = (terms) => new RegExp(terms.join('|'), 'i')

// ---------- 1. 萌系卡通 / 潮玩 IP 与厂牌 ----------
const TOY_IP_RE = re([
  // 三丽鸥家族
  '三丽鸥', 'Sanrio', 'Hello ?Kitty', '凯蒂猫', '库洛米', 'Kuromi', '美乐蒂', 'My Melody',
  '大耳狗', '玉桂狗', 'Cinnamoroll', '帕恰狗', 'Pochacco', '布丁狗', 'Pompompurin',
  '双子星', 'LittleTwinStars', '许愿兔', 'Wish Me Mell', '酷企鹅', '人鱼汉顿', 'Hangyodon',
  '蛋黄哥', '懒蛋蛋', 'Gudetama', '大眼蛙', 'Keroppi', '蜜糖邦尼', '花小兔', '棉花糖猫',
  '可乐铃', '兔丸', 'Usamaru', '山姆企鹅', 'Lloromannic', 'Bonbonribbon',
  // 日系治愈 / 表情包 IP（女性向主力）
  'chiikawa', '吉伊卡哇', '小八猫', 'Hachiware', '栗子馒头', '飞鼠', 'Momonga', '海獭师傅',
  '狮萨', '古本屋', 'Loopy', 'Zanmang', '卡皮巴拉', '水豚', 'Capybara', '黄油小熊',
  'Butterbear', '线条小狗', 'Maltese', '大笨狗', '猫福珊迪', 'mofusand', '鲨鱼猫', 'Pingu',
  'CareBears', '爱心熊', '天线宝宝', 'Teletubbies', '花园宝宝', '小猪佩奇', 'Peppa',
  '海绵宝宝', '比奇堡', 'SpongeBob', '派大星', '小黄人', 'Minions', '熊本熊', 'Kumamon',
  'Line Friends', '布朗熊', '可妮兔', '莎莉鸡', 'Molang', '萌浪兔', 'Kakao', 'Joguman',
  '浪浪山', '小妖怪的夏天', '萌牙怪兽', 'FUGGLER', 'Monchhichi', '蒙奇奇', '莉卡', 'Licca',
  '森贝儿', 'Sylvanian', '小羊肖恩', 'Shaun the Sheep', '无敌掌门狗',
  // 迪士尼 / 达菲家族
  '迪士尼', 'Disney', '米奇', 'Mickey', '米妮', '唐老鸭', '维尼', 'Winnie', '草莓熊', 'Lotso',
  '玲娜贝儿', 'LinaBell', '星黛露', 'StellaLou', '达菲', 'Duffy', '雪莉玫', 'ShellieMay',
  '杰拉多尼', 'Gelatoni', '可琦安', 'CookieAnn', '奥乐米拉', '疯狂动物城', 'Zootopia',
  '冰雪奇缘', 'Frozen', '艾莎', 'Elsa', '玩具总动员', 'Toy Story', '巴斯光年', '胡迪',
  '三眼仔', '皮克斯', 'Pixar', '漫威', 'Marvel', '蜘蛛侠', '钢铁侠', '美国队长', '复仇者联盟',
  '复联', 'Avengers', '死侍', '金刚狼', 'X战警',
  // 潮玩厂牌 / 自有 IP
  '泡泡玛特', 'POP ?MART', 'Labubu', '拉布布', 'Molly', 'DIMOO', 'SKULLPANDA', 'HIRONO',
  'Zsiga', 'Crybaby', '哭娃', 'HACIPUPU', 'PUCKY', '毕奇', '小甜豆', 'Sweet Bean',
  'AZURA', 'Nyota', 'PINO JELLY', '星星人', '寻找独角兽', 'Finding Unicorn', 'Shinwoo',
  'RICO', 'FAYA', 'AAMY', '若来', 'Rolife', 'Robotime', 'Nanci', '囡茜', 'Suri', 'TNTSPACE',
  'Zoraa', 'ToyCity', '城仕', 'IPSTAR', '潮玩星球', '52TOYS', 'BOXCAT', '盒猫', 'Kimmy',
  'LULU猪', '罐头猪', 'TOYZERO', 'TOP TOY', '名创优品', 'MINISO', '酷乐潮玩', '九木杂物社',
  'The Green Party', 'KKV', 'X11', 'NOME', '三福', '卡游', 'Kayou', '奥飞', '灵动创想',
  '星辉', 'Rastar', '布鲁可', 'Bloks', '积木人', '启蒙', 'Qman', '森宝', 'Sembo', '咔搭',
  'CaDA', '美泰', 'Mattel', '孩之宝', 'Hasbro', '芭比', 'Barbie', 'Bratz', '风火轮',
  'Hot Wheels', '多美卡', 'Tomica', 'TOMY', 'Takara', '小马宝莉', 'My Little Pony',
  '紫悦', '云宝', '叶罗丽', '变形金刚', 'Transformers', '擎天柱', '万代', 'BANDAI',
  '高达', 'Gundam', '钢普拉', 'Good Smile', 'GSC', '黏土人', 'Nendoroid', '寿屋',
  'Kotobukiya', 'MegaHouse', '海洋堂', 'Kaiyodo', 'threezero', 'Hot Toys', 'Soap Studio',
  '海雅', 'Haivivi', 'moeyu', 'Artverse', '怪兽学', 'JOKU', 'HyperMod', 'Sofubi',
  'EXQUISITE', '圆谷', 'Tsuburaya', '宝可梦', 'Pokémon', 'Pokemon', '皮卡丘', '伊布',
  '可达鸭', '胖丁', '超梦', '史努比', 'Snoopy', '花生漫画', 'Peanuts', '加菲猫', 'Garfield',
  '小王子', 'Le Petit Prince', '辛普森', 'Simpsons', '咱们裸熊', '探险活宝', '乐高', 'LEGO',
  '幻影忍者', 'Ninjago', '悟空小侠',
])

// ---------- 2. 商品形态（事件驱动：新 IP 靠形态归位）----------
const TOY_FORM_RE =
  /手办|毛绒|公仔|搪胶|盲盒|扭蛋|一番赏|积木|卡牌|卡池|卡包|吧唧|徽章|立牌|挂件|钥匙扣|谷子|痛包|棉花娃娃|娃衣|雕像|figure|plush|贴纸|闪卡|收藏卡|集换式|色纸|亚克力|流麻|小卡|透卡|镭射票|捏捏|解压玩具|布偶|玩偶|拼装模型/

const CULTURE_FORM_RE =
  /中性笔|钢笔|文具|笔袋|笔记本|手账|日历|台历|挂历|书签|便签|胶带|印章|信纸|明信片|绘本|画册|图鉴|立体书|剧场书|图书|书籍|出版|连载|漫画|小说|唱片|黑胶|CD|专辑|唱片机|留声机|文创|博物馆|博物院|美术馆|艺术展|画展|非遗|刺绣|剪纸|皮影|年画|春联|香薰|香氛|蜡烛|扩香|线香|茶具|茶叶/

const LIFE_FORM_RE =
  /手机壳|耳机|音箱|音响|键盘|鼠标|显示器|平板电脑|智能手表|腕表|手表|手环|体温计|电动牙刷|冲牙器|剃须刀|吹风机|美容仪|扫地机|吸尘器|空气净化|加湿器|电饭煲|破壁机|咖啡机|养生壶|电吉他|吉他|贝斯|乐器|钢琴|电子琴|麦克风|话筒|相机|镜头|拍立得|投影仪|充电宝|充电器|数据线|交通卡|地铁卡|公交卡|银行卡|电话卡|AI互动|对话器|机器人|无人机|电动车|自行车|滑板|平衡车|汽车|座驾|家电|冰箱|洗衣机|空调|电视|游戏机|主机|手柄|显卡|内存|固态|硬盘|U盘|散热|机箱|电竞椅/

const BEAUTY_FORM_RE =
  /口红|唇釉|唇泥|唇膏|唇彩|眼影|眼线|睫毛膏|眉笔|腮红|高光|修容|粉底|气垫|散粉|定妆|遮瑕|妆前|隔离|卸妆|洁面|洗面奶|面膜|精华|面霜|乳液|爽肤水|化妆水|眼霜|防晒|身体乳|护手霜|沐浴露|浴球|洗发水|护发素|发膜|染发|香水|淡香|浓香|古龙|牙膏|漱口水|口腔|卫生巾|护垫|棉条|脱毛|美甲|指甲油|穿戴甲|假睫毛|美妆蛋|化妆刷|粉扑|美妆|个护|护肤|彩妆/

const FASHION_FORM_RE =
  /球鞋|运动鞋|跑鞋|板鞋|帆布鞋|皮鞋|靴|凉鞋|拖鞋|洞洞鞋|童鞋|水母鞋|T恤|卫衣|毛衣|针织|衬衫|外套|夹克|羽绒服|棉服|风衣|大衣|西装|裤|裙|内衣|文胸|内裤|家居服|睡衣|泳衣|袜|帽|围巾|手套|腰带|皮带|领带|丝巾|手袋|托特包|双肩包|斜挎包|钱包|卡包|行李箱|旅行箱|墨镜|太阳镜|眼镜|镜框|首饰|项链|手链|手镯|戒指|耳环|耳钉|胸针|发饰|珠宝|运动服|瑜伽|球衣|队服|冲锋衣|防晒衣|速干|运动内衣/

const FOOD_FORM_RE =
  /奶茶|果茶|拿铁|咖啡|美式|生椰|奶盖|气泡水|可乐|汽水|饮料|果汁|酸奶|牛奶|冰淇淋|雪糕|冰棒|甜筒|圣代|蛋糕|面包|吐司|可颂|贝果|甜甜圈|饼干|曲奇|巧克力|糖果|软糖|棒棒糖|薯片|膨化|坚果|辣条|杯面|泡面|方便面|拌面|拉面|乌冬|意面|披萨|比萨|汉堡|炸鸡|薯条|鸡块|套餐|下午茶|甜品|布丁|果冻|月饼|粽子|汤圆|青团|糕点|桃酥|蛋黄酥|麻薯|泡芙|司康|华夫|松饼|火锅|串串|烤肉|寿司|饭团|便当|轻食|沙拉|三明治|热狗|卷饼|煎饼|包子|饺子|馄饨|豆浆|燕麦|麦片|能量棒|蛋白棒|代餐|白酒|啤酒|红酒|威士忌|清酒|梅酒|果酒|气泡酒|预调酒|茶饮|柠檬茶|鲜奶|椰乳|燕麦奶/

// ---------- 3. IP 词典 ----------
const GAME_RE = re([
  '王者荣耀', '原神', '崩坏', '星穹铁道', '绝区零', '鸣潮', '明日方舟', '终末地', '无畏契约',
  'VALORANT', '金铲铲', '燕云十六声', '我的世界', 'Minecraft', '影之刃', '阴阳师', '鹅鸭杀',
  '洛克王国', '光与夜之恋', '未定事件簿', '恋与深空', '恋与制作人', '第五人格', '英雄联盟',
  'League of Legends', '和平精英', '蛋仔派对', '闪耀暖暖', '无限暖暖', '奇迹暖暖', '世界之外',
  '遗忘之海', 'QQ飞车', '桃源深处', '使命召唤', '植物大战僵尸', '赛尔号', '火影忍者手游',
  '部落冲突', '荒野行动', '永劫无间', '逆水寒', '剑网3', '天涯明月刀', '一梦江湖', '梦幻西游',
  '大话西游', '问道', '诛仙', '完美世界', '天龙八部', '地下城与勇士', 'DNF', '穿越火线',
  'CS2', 'CSGO', 'DOTA', '刀塔', '炉石传说', '魔兽', '守望先锋', '暗黑破坏神', '星际争霸',
  'APEX', 'PUBG', '绝地求生', '堡垒之夜', 'Fortnite', '彩虹六号', '命运2', '光环', 'Halo',
  '塞尔达', 'Zelda', '马里奥', 'Mario', '动物森友会', '星露谷', '泰拉瑞亚', '空洞骑士',
  '哈迪斯', 'Hades', '死亡搁浅', '艾尔登法环', 'Elden Ring', '黑神话', '只狼', '血源',
  '黑暗之魂', '最终幻想', 'Final Fantasy', '勇者斗恶龙', '怪物猎人', 'Monster Hunter',
  '生化危机', '鬼泣', '街头霸王', '铁拳', '任天堂', 'Nintendo', 'Switch', 'PlayStation',
  'PS5', 'Xbox', 'Steam', 'Roblox', '糖豆人', 'Among Us', '太空杀', '十日终焉', '苏丹的游戏',
  '这城有良田', '太平年', '韵律源点', '乱涂!彩世界', '乱涂！彩世界', '心动小镇', '摩尔庄园',
  '奥比岛', '奥拉星', '造梦西游', '跑跑卡丁车', 'QQ炫舞', '偶像梦幻祭', 'Ensemble Stars',
  'IDOLiSH7', '扭曲仙境', 'Twisted Wonderland', '催眠麦克风', 'Paradox Live', '歌之王子殿下',
  '薄樱鬼', '刀剑乱舞', '文豪野犬', '魔法使的约定', '食之契约', '食物语', '少女前线',
  '碧蓝航线', '碧蓝档案', '蔚蓝档案', '公主连结', '赛马娘', '偶像大师', 'LoveLive',
  'BanG Dream', 'D4DJ', '世界计划', 'Project Sekai', 'pjsk', '游戏王', 'Yu-Gi-Oh',
  '决斗大师', '卡片战斗先导者', 'WIXOSS', '宝可梦卡牌', 'PTCG', 'OPCG', '万智牌',
  '影之诗', 'Shadowverse', '符文之地', '昆特牌', '三国杀', '狼人杀', '剧本杀', 'UNO',
  '大富翁', 'Monopoly', '卡坦岛', '璀璨宝石', '阿瓦隆', '拉密', '赛博朋克', 'Cyberpunk',
  '边缘行者', '双城之战', 'Arcane', '云顶之弈', '金克丝', 'Jinx', '皮城', '祖安',
])

const ANIME_RE = re([
  // 日漫
  '火影忍者', 'NARUTO', '博人传', '海贼王', 'ONE PIECE', '航海王', '路飞', '索隆', 'JOJO',
  '奇妙冒险', '蜡笔小新', 'Crayon Shin', '间谍过家家', 'SPY×FAMILY', 'SPYxFAMILY', '阿尼亚',
  'Anya', '约尔', '鬼灭', 'Demon Slayer', '炭治郎', '祢豆子', '咒术回战', 'Jujutsu', '五条悟',
  '虎杖悠仁', '宿傩', '龙珠', 'Dragon Ball', '贝吉塔', '名侦探柯南', '柯南', 'Detective Conan',
  '工藤新一', '怪盗基德', '灰原哀', '毛利兰', '葫芦兄弟', '葫芦娃', '雪孩子', '排球少年',
  'Haikyuu', '日向翔阳', '影山飞雄', '灌篮高手', 'SLAM DUNK', '樱木花道', '流川枫', '哆啦A梦',
  'Doraemon', '机器猫', '大雄', '樱桃小丸子', '小丸子', '光之美少女', 'Precure', '进击的巨人',
  'Attack on Titan', '利威尔', 'EVA', '新世纪福音战士', 'Evangelion', '碇真嗣', '绫波丽',
  '明日香', '渚薰', '初号机', '夏目友人帐', '猫咪老师', '银魂', 'Gintama', '坂田银时',
  '犬夜叉', 'Inuyasha', '杀生丸', '桔梗', '钢之炼金术师', 'Fullmetal', '死亡笔记', 'Death Note',
  '夜神月', 'Code Geass', '反叛的鲁路修', '鲁路修', '命运石之门', 'Steins;Gate', '心理测量者',
  'Psycho-Pass', '攻壳机动队', 'Ghost in the Shell', '阿基拉', 'AKIRA', '星际牛仔',
  'Cowboy Bebop', '混沌武士', '无头骑士异闻录', 'Durarara', '物语系列', 'Monogatari',
  '战场原黑仪', '凉宫春日', '轻音少女', 'K-ON', 'Clannad', 'Angel Beats', '紫罗兰永恒花园',
  'Violet Evergarden', '薇尔莉特', '京阿尼', '京都动画', '新海诚', '你的名字', '天气之子',
  '铃芽之旅', '秒速五厘米', '言叶之庭', '宫崎骏', '吉卜力', 'Ghibli', '龙猫', 'Totoro',
  '千与千寻', '无脸男', '哈尔的移动城堡', '天空之城', '风之谷', '幽灵公主', '魔女宅急便',
  '红猪', '波妞', 'Ponyo', '起风了', '借东西的小人阿莉埃蒂', '虞美人盛开的山坡', '侧耳倾听',
  '猫的报恩', '你想活出怎样的人生', '苍鹭与少年', '细田守', '夏日大作战', '狼的孩子雨和雪',
  '怪物之子', '龙与雀斑公主', '今敏', '未麻的部屋', '千年女优', '红辣椒', 'Paprika',
  '东京教父', '大友克洋', '蒸汽男孩', '押井守', '机动警察', '高畑勋', '辉夜姬物语',
  '庵野秀明', '新哥斯拉', 'Shin Godzilla', '新奥特曼', '新假面骑士', '东映', 'Toei',
  '日升', 'Sunrise', '骨头社', 'BONES', 'MAPPA', 'WIT STUDIO', '霸权社', 'Ufotable',
  '飞碟社', 'CloverWorks', 'J.C.STAFF', 'Madhouse', 'Production I.G', '扳机社',
  // 特摄（新创华代理富矿，旧版完全没覆盖 → 整条源掉进 other）
  '奥特曼', 'Ultraman', 'ウルトラマン', '迪迦', 'Tiga', '戴拿', '盖亚', '高斯', '奈克瑟斯',
  '麦克斯', '梦比优斯', '赛罗', '捷德', '欧布', '罗布', '泰迦', '泽塔', '特利迦', '德凯',
  '布莱泽', '亚刻', '诺亚奥特曼', '雷杰多', '赛迦', '奥特之父', '奥特之母', '奥特之王',
  '哥莫拉', '雷德王', '巴尔坦星人', '杰顿', '艾雷王', '皮古蒙', '贝利亚', '托雷基亚',
  '伽古拉', '奥特名鉴', '假面骑士', 'Kamen Rider', '仮面ライダー', '空我', 'Kuuga', 'Agito',
  '龙骑', 'Faiz', '响鬼', 'Kabuto', '电王', 'Kiva', 'Decade', 'OOO', 'Fourze', 'Wizard',
  '铠武', 'Drive', 'Ex-Aid', 'Build', 'Zi-O', 'Zero-One', 'Saber', 'Revice', 'Geats',
  'Gotchard', 'Gavv', '假面小鸟', '超级战队', 'Super Sentai', '豪兽者', 'Gozyuger',
  '头号战队', '爆上战队', '奔奔者', '王样战队', '君王者', '虫王战队', '暴太郎战队',
  '咚兄弟', '机界战队', '全开者', '魔进战队', '煌辉者', '骑士龙战队', '龙装者',
  '快盗战队', '鲁邦连者', '警察战队', '巡逻连者', '宇宙战队', '九连者', '动物战队',
  '兽王者', '手里剑战队', '忍忍者', '烈车战队', '特急者', '兽电战队', '强龙者',
  '特命战队', '海贼战队', '豪快者', '天装战队', '护星者', '侍战队', '真剑者', '炎神战队',
  '轰音者', '兽拳战队', '激气连者', '轰轰战队', '冒险者', '魔法战队', '特搜战队',
  '刑事连者', '爆龙战队', '暴连者', '忍风战队', '破里剑者', '百兽战队', '牙吠连者',
  '未来战队', '时间连者', '救急战队', '星兽战队', '银河人', '电磁战队', '百万连者',
  '激走战队', '车连者', '超力战队', '王连者', '忍者战队', '隐连者', '五星战队', '大连者',
  '鸟人战队', '喷射人', '地球战队', '高速战队', '超兽战队', '光战队', '覆面人',
  '超新星闪光人', '电击战队', '变化人', '超电子生化人', '科学战队', '炸药人', '风镜战队',
  '太阳战队', '电子战队', '战斗狂热', '秘密战队', '五连者', '哥斯拉', 'Godzilla', 'ゴジラ',
  '加美拉', 'Gamera', '摩斯拉', 'Mothra', '拉顿', '王者基多拉', '机械哥斯拉', '美加基拉斯',
  '太空哥斯拉', '戴斯特洛伊亚', '红莲哥斯拉', '怪兽娘', '奥特欢乐园', '机动奥特曼',
  '恐龙特急克塞号', '克塞号', '风都侦探', '超次元英雄传', '面包超人', 'Anpanman',
  'アンパンマン', '细菌小子', '吐司超人', '咖喱面包超人', '蜜瓜包妹妹', '起司狗',
  // 少女 / 女性向动漫
  '魔法少女小圆', 'Madoka', '鹿目圆', '晓美焰', '巴麻美', '丘比', '魔法少女奈叶', 'Nanoha',
  '魔卡少女樱', 'Cardcaptor', '百变小樱', '木之本樱', '李小狼', '知世', '美少女战士',
  'Sailor Moon', '月野兔', '水兵月', '小小兔', '地场卫', '夜礼服假面', '福星小子', '拉姆',
  '乱马', 'Ranma', '高桥留美子', '相聚一刻', '境界之轮回', '半妖的夜叉姬', '北斗神拳',
  '城市猎人', 'City Hunter', '猫眼三姐妹', '乌龙派出所', '骷髅13', '迷宫饭', 'Dungeon Meshi',
  '莱欧斯', '玛露希尔', '葬送的芙莉莲', 'Frieren', '芙莉莲', '费伦', '修塔尔克', '辛美尔',
  '我推的孩子', 'Oshi no Ko', '星野爱', '阿库亚', '有马加奈', '蓝色监狱', 'Blue Lock',
  '洁世一', '蜂乐回', '凪诚士郎', '黑子的篮球', 'Kuroko', '网球王子', '越前龙马',
  '足球小将', 'Captain Tsubasa', '大空翼', '棒球英豪', '棋魂', 'Hikaru no Go', '进藤光',
  '藤原佐为', '三月狮子', '蜂蜜与四叶草', '交响情人梦', 'Nodame', 'NANA', '大崎娜娜',
  '小松奈奈', '矢泽爱', '天堂之吻', 'Paradise Kiss', '近所物语', '溺水小刀', '堀与宫村',
  'Horimiya', '辉夜大小姐', 'Kaguya', '四宫辉夜', '白银御行', '藤原千花', '五等分的新娘',
  '五等分', '中野一花', '中野二乃', '中野三玖', '中野四叶', '中野五月', '上杉风太郎',
  '我们无法一起学习', '唯我成幸', '古桥文乃', '绪方理珠', '武元润香', '桐须真冬',
  '租借女友', '水原千鹤', '七海麻美', '更科瑠夏', '樱泽墨', '木之下和也', '杜鹃的婚约',
  '海野凪', '天野绘里香', '式守同学不只可爱而已', '式守', '恋上换装娃娃', '喜多川海梦',
  '五条新菜', '乾纱寿叶', '我内心的糟糕念头', '市川京太郎', '山田杏奈', '小林家的龙女仆',
  '托尔', '康娜', '艾尔玛', '露科亚', '法夫纳', '伊露露', '工作细胞', '细胞大作战',
  // 虚拟歌手 / 虚拟主播（角色 IP，不是游戏）
  '初音未来', 'Hatsune Miku', 'Miku', '镜音', '巡音', 'piapro', 'VOCALOID', '洛天依',
  '乐正绫', '言和', '墨清弦', '五维介质', 'Vsinger', 'A-SOUL', '嘉然', '向晚', '乃琳',
  '贝拉', '珈乐', '永雏塔菲', '东雪莲', '阿梓', '七海', '星瞳', '鹿鸣', 'VTuber',
  '彩虹社', 'Nijisanji', 'Hololive',
  // 国漫 / 国产动画
  '全职高手', '斗罗大陆', '斗破苍穹', '凡人修仙传', '吞噬星空', '魔道祖师', '天官赐福',
  '人渣反派自救系统', '狐妖小红娘', '一人之下', '非人哉', '时光代理人', '斩神', '剑来',
  '万界仙踪', '武神主宰', '灵笼', '雾山五行', '大理寺日志', '罗小黑', '刺客伍六七', '伍六七',
  '中国奇谭', '哪吒', '姜子牙', '深海', '大鱼海棠', '白蛇', '青蛇', '新神榜', '杨戬',
  '长安三万里', '雄狮少年', '茶啊二中', '熊出没', '喜羊羊', '猪猪侠', '超级飞侠',
  '巴啦啦小魔仙', '铠甲勇士', '巨神战击队', '火力少年王', '数码宝贝', 'Digimon', '爆丸',
])

const CULTURE_IP_RE =
  /故宫|紫禁城|敦煌|莫高窟|陕历博|陕西历史博物馆|国家博物馆|国博|苏州博物馆|苏博|上海博物馆|上博|湖南博物院|三星堆|金沙遗址|兵马俑|观复博物馆|颐和园|天坛|圆明园|大英博物馆|British Museum|大都会博物馆|卢浮宫|Louvre|奥赛博物馆|梵高博物馆|丰子恺|人美社|人民美术出版社|中国邮政|千里江山图|清明上河图|富春山居图|韩熙载夜宴图|洛神赋图|簪花仕女图|步辇图|五牛图|瑞鹤图|兰亭序|王羲之|颜真卿|苏轼|苏东坡|宋徽宗|赵佶|唐伯虎|文徵明|沈周|仇英|八大山人|朱耷|石涛|徐渭|董其昌|倪瓒|黄公望|吴镇|王蒙|齐白石|张大千|徐悲鸿|林风眠|潘天寿|傅抱石|李可染|黄宾虹|吴冠中|赵无极|朱德群|常玉|张乐平|华君武|丁聪|叶浅予|黄永玉|韩美林|村上隆|Takashi Murakami|Kaikai Kiki|青岛千穗|高野绫|MADSAKI|奈良美智|Yoshitomo Nara|草间弥生|Yayoi Kusama|空山基|Hajime Sorayama|Sexy Robot|Keith Haring|凯斯哈林|KAWS|Companion|Daniel Arsham|阿尔轩|Future Relic|Ron English|Shepard Fairey|Banksy|班克西|Invader|Vhils|Swoon|Futura|Stash|ESPO|Barry McGee|Chris Johanson|Jeffrey Gibson|Oscar yi Hou|侯一鸣|Dominique Fung|Jadé Fadojutimi|Flora Yukhnovich|Lucy Bull|Anna Weyant|Chloe Wise|Tala Madani|Shara Hughes|Katherine Bernhardt|Jordy Kerwick|Robert Nava|Edgar Plans|Javier Calleja|Mr Doodle|Beeple|XCOPY|Fewocious|Tyler Hobbs|Dmitri Cherniak|Refik Anadol|Casey Reas|Zach Lieberman|Golan Levin|Kyle McDonald|Memo Akten|Mario Klingemann|Robbie Barrat|Sofia Crespo|Anna Ridler|Gene Kogan|Tom White|Scott Eaton|Daniel Shiffman|Matt DesLauriers|Inconvergent|Manoloide|Licia He|Jared Tarbell|Robert Hodgin|Aaron Koblin|Chris Milk|Zach Gage|智力有限设计工作室|北京华尔道夫|华尔道夫|广东粤剧院|诺心|ROSYDOEDIAN|TWOI|noko noko|X\.kit|Maison Kitsuné|Erewhon|Marimekko|玛丽美歌|VEJA|Dr\. Martens|马丁靴|CLOT|陈冠希|SPOOKY|FAKEME|Goodbai|ALUMNI|RIIZE|Sting|Nutella|Fender|怪兽学|Artverse|Haivivi|moeyu|上海交通卡|麦和|广博|怡芽|牧童|绮遇记|vinlaa|piapro characters|クッピーラムネ|唐吉坷德|哈利波特|Harry Potter|霍格沃茨|Hogwarts|魔杖|魁地奇|指环王|霍比特人|权力的游戏|冰与火之歌|猎魔人|Witcher|盗墓笔记|鬼吹灯|遮天|雪中悍刀行|庆余年|赘婿|大奉打更人|诡秘之主|宿命之环|《某某》|伪装学渣|《撒野》|《默读》|镇魂|杀破狼|天涯客|山河令/

const LUX_IP_RE =
  /LOUIS VUITTON|路易威登|GUCCI|古驰|DIOR|迪奥|CHANEL|香奈儿|PRADA|普拉达|MIU MIU|FENDI|芬迪|LOEWE|罗意威|CELINE|思琳|BALENCIAGA|巴黎世家|BURBERRY|博柏利|巴宝莉|COACH|蔻驰|MICHAEL KORS|TORY BURCH|汤丽柏琦|LONGCHAMP|珑骧|BOTTEGA VENETA|葆蝶家|SAINT LAURENT|YSL|圣罗兰|VALENTINO|华伦天奴|GIVENCHY|纪梵希|VERSACE|范思哲|ARMANI|阿玛尼|BVLGARI|宝格丽|Cartier|卡地亚|TIFFANY|蒂芙尼|周大福|周生生|老凤祥|老庙黄金|六福珠宝|潮宏基|周大生|宝珀|Blancpain|劳力士|Rolex|欧米茄|OMEGA|浪琴|Longines|天梭|Tissot|斯沃琪|Swatch|G-SHOCK|Daniel Wellington|潘多拉珠宝|Pandora|施华洛世奇|Swarovski|APM Monaco|Jacquemus|Loro Piana|Brunello Cucinelli|Max Mara|Marni|Jil Sander|Thom Browne|Ami Paris|Kenzo|Moschino|Diesel|Repetto|Roger Vivier|Manolo Blahnik|Jimmy Choo|Christian Louboutin|红底鞋|Stuart Weitzman|Tod's|Salvatore Ferragamo|菲拉格慕|Bally|巴利|Montblanc|万宝龙|Chopard|萧邦|Piaget|伯爵|江诗丹顿|爱彼|百达翡丽|IWC万国|积家|沛纳海|百年灵|泰格豪雅|宇舶|真力时|帝舵|豪利时|汉米尔顿|美度|雷达表|Grand Seiko|冠蓝狮|宝玑|格拉苏蒂|朗格|亨利慕时|MB&F|Urwerk|Richard Mille|理查德米勒|De Bethune|F\.P\. Journe|儒纳|Laurent Ferrier|罗伦斐|Kari Voutilainen|Philippe Dufour|Rexhep Rexhepi|Akrivia|Simon Brette|Petermann Bédat|Andreas Strehler|David Candaux|Antoine Preziuso|Vincent Calabrese|Svend Andersen|Paul Gerber|Marco Lang|Moritz Grossmann|Lang & Heyne/

const BEAUTY_IP_RE =
  /完美日记|Perfect Diary|花西子|Florasis|橘朵|Judydoll|珂拉琪|Colorkey|屈臣氏|Watsons|丝芙兰|Sephora|半亩花田|into you|心慕与你|彩棠|Timage|酵色|Joocyee|花知晓|Flower Knows|毛戈平|MAOGEPING|珀莱雅|PROYA|薇诺娜|Winona|自然堂|CHANDO|百雀羚|Pechoin|韩束|KANS|丸美|MARUBI|欧莱雅|L'Oreal|兰蔻|Lancome|雅诗兰黛|Estee Lauder|SK-II|资生堂|Shiseido|悦木之源|Origins|科颜氏|Kiehl's|修丽可|SkinCeuticals|理肤泉|La Roche-Posay|薇姿|Vichy|馥蕾诗|祖玛珑|Jo Malone|KAYALI|观夏|To Summer|闻献|DOCUMENTS|气味图书馆|冰希黎|野兽派|THE BEAST|Diptyque|蒂普提克|Byredo|百瑞德|Le Labo|Aesop|伊索|欧舒丹|L'Occitane|凡士林|Vaseline|妮维雅|NIVEA|多芬|Dove|舒肤佳|Safeguard|海飞丝|潘婷|Pantene|沙宣|施华蔻|Schwarzkopf|卡诗|Kerastase|馥绿德雅|爱茉莉|Amorepacific|innisfree|悦诗风吟|兰芝|Laneige|雪花秀|Sulwhasoo|Whoo后|春雨|Papa Recipe|蒂佳婷|Dr\.Jart|美迪惠尔|Mediheal|espoir|艾丝珀|clio|珂莱欧|peripera|菲丽菲拉|rom&nd|romand|3CE|三熹玉|dasique|黛西珂|fwee|菲薇|lilybyred|Amuse|hince|欣诗|Naming|Cipi Cipi|TIRTIR|媞乐媞乐|SKIN1004|理肤天使|Anua|阿努亚|Round Lab|柔恩莱|Torriden|桃瑞丹|Dr\.G|蒂迩肌|COSRX|珂丝艾丝|Some By Mi|莎柏蜜|By Wishtrend|Dear Klairs|I'm From|Beauty of Joseon|朝鲜美女|Numbuzin|Ma:nyo|魔女工厂|Benton|Purito|Isntree|Klavuu|Aestura|Illiyoon|一理润|Pyunkang Yul|扁康率|Dr\.Ceuracle|Goodal|果达儿|Hera|赫妍|IOPE|艾诺碧|Mamonde|梦妆|Etude|爱丽小屋|Holika Holika|The Saem|得鲜|Missha|谜尚|A'pieu|奥普|舒客宝贝|舒客|Saky|云南白药牙膏|好来|DARLIE|佳洁士|Crest|高露洁|Colgate|舒适达|Sensodyne|狮王|LION|花王|Kao|碧柔|Biore|珂润|Curel|芙丽芳丝|Freeplus|肌研|Hada Labo|曼秀雷敦|Mentholatum|乐敦|Rohto|肌美精|Kracie|嘉娜宝|Kanebo|苏菲娜|Sofina|艾天然|Attenir|Fancl|芳珂|DHC|蝶翠诗|奥尔滨|Albion|黛珂|Decorte|POLA|宝丽|RMK|SUQQU|Addiction|Three|Celvoke|Lunasol|日月晶采|Kate|凯朵|Cezanne|倩丽|Canmake|井田|Kiss Me|奇士美|Heroine Make|Dejavu|UZU|Flowfushi|熊野职人|Excel|Sana|莎娜|Maquillage|心机|Integrate|Elixir|怡丽丝尔|Anessa|安热沙|安耐晒|Allie|皑丽|Primavista|Jill Stuart|Paul & Joe|Anna Sui|安娜苏|Laduree|拉杜丽|Guerlain|娇兰|KissKiss|Abeille Royale|帝皇蜂姿|Orchidée Impériale|御廷兰花|Terracotta|Meteorites|幻彩流星|Rouge G|Shalimar|一千零一夜|Mon Guerlain|La Petite Robe Noire|小黑裙|Aqua Allegoria|Habit Rouge|满堂红|Vetiver|Jicky|姬琪|L'Heure Bleue|蓝调时光|Mitsouko|蝴蝶夫人|Vol de Nuit|午夜飞行|Samsara|Nahema|Chamade|Parure|Liu|Idylle|Insolence/

const FASHION_IP_RE =
  /优衣库|UNIQLO|Urban Revivo|太平鸟|PEACEBIRD|乐町|LEDIN|安踏|ANTA|斐乐|FILA|李宁|LI-NING|中国李宁|特步|XTEP|361度|鸿星尔克|ERKE|匹克|PEAK|乔丹体育|Nike|耐克|Air Jordan|adidas|阿迪达斯|三叶草|Yeezy|PUMA|彪马|New Balance|Converse|匡威|Chuck Taylor|Vans|Champion|波司登|Bosideng|雪中飞|海澜之家|HLA|森马|Semir|巴拉巴拉|Balabala|以纯|YISHION|美特斯邦威|Metersbonwe|GXG|杰克琼斯|Jack Jones|ONLY|VERO MODA|ZARA|H&M|GAP|MUJI|无印良品|蕉内|Bananain|Ubras|内外NEIWAI|爱慕|Aimer|曼妮芬|安莉芳|黛安芬|Triumph|华歌尔|Wacoal|维多利亚的秘密|Victoria's Secret|维密|回力|Warrior|飞跃|Feiyue|人本帆布鞋|Crocs|卡骆驰|斯凯奇|Skechers|亚瑟士|ASICS|美津浓|Mizuno|Salomon|萨洛蒙|HOKA|昂跑|On Running|始祖鸟|Arc'teryx|北面|The North Face|哥伦比亚|Columbia|迪卡侬|Decathlon|骆驼户外|CAMEL|探路者|Toread|凯乐石|Kailas|HELLY HANSEN|Dr\. Martens|马丁靴|VEJA|Marimekko|CLOT|Stussy|Supreme|Palace|Carhartt|Dickies|Wrangler|Levi's|Levis|李维斯|Lululemon|露露乐蒙|Alo Yoga|Vuori|Particle Fever|粒子狂热|MAIA ACTIVE|暴走的萝莉|VFU|安高若|An Ko Rau|Kolon Sport|可隆|Descente|迪桑特|Kappa|卡帕|Umbro|茵宝|Lotto|Diadora|K-Swiss|Pro-Keds|Keds|Tretorn|Superga|Sperry|Sebago|Timberland|添柏岚|大黄靴|Caterpillar|Merrell|迈乐|Keen|Teva|Chaco|Birkenstock|勃肯|Chopova Lowena|WOOYOUNGMI|FAKEME|Goodbai|ALUMNI|Rick Owens|Maison Margiela|MM6|Pharrell Williams|水母鞋/

const LIFE_IP_RE =
  /华为|HUAWEI|Mate|Pura|小米|Xiaomi|Redmi|红米|POCO|OPPO|vivo|iQOO|一加|OnePlus|荣耀|HONOR|realme|真我|魅族|Meizu|努比亚|nubia|红魔|RedMagic|ROG玩家国度|联想|Lenovo|ThinkPad|ThinkBook|Legion|拯救者|戴尔|Dell|XPS|Alienware|外星人|惠普|HP|暗影精灵|华硕|ASUS|ZenBook|VivoBook|ProArt|天选|微星|MSI|技嘉|GIGABYTE|AORUS|苹果|Apple|iPhone|iPad|MacBook|Mac mini|Mac Studio|iMac|AirPods|Apple Watch|Vision Pro|HomePod|三星|Samsung|Galaxy|Z Fold|Z Flip|索尼|Sony|PlayStation|PS5|Xperia|Walkman|BRAVIA|任天堂|Nintendo|Switch|微软|Microsoft|Xbox|Surface|罗技|Logitech|雷蛇|Razer|赛睿|SteelSeries|海盗船|Corsair|樱桃|Cherry|Keychron|阿米洛|Varmilo|杜伽|Durgod|ikbc|Filco|Leopold|HHKB|致态|ZHITAI|长江存储|西部数据|SanDisk|闪迪|希捷|Seagate|金士顿|Kingston|HyperX|铠侠|KIOXIA|英睿达|Crucial|海康威视|HIKVISION|大疆|DJI|Mavic|Osmo|Insta360|影石|GoPro|佳能|Canon|EOS|尼康|Nikon|富士|Fujifilm|Instax|拍立得|徕卡|Leica|理光|Ricoh|松下|Panasonic|Lumix|奥林巴斯|OM System|哈苏|Hasselblad|飞利浦|Philips|Sonicare|博朗|Braun|戴森|Dyson|Supersonic|Airwrap|追觅|Dreame|石头科技|Roborock|科沃斯|ECOVACS|云鲸|Narwal|添可|Tineco|摩飞|Morphyrichards|北鼎|Buydeem|小熊电器|苏泊尔|SUPOR|九阳|Joyoung|美的|Midea|格力|GREE|海尔|Haier|卡萨帝|Casarte|西门子家电|Siemens|博世家电|Bosch|TCL|海信|Hisense|创维|Skyworth|长虹|康佳|极米|XGIMI|坚果投影|JMGO|当贝|Dangbei|峰米|Formovie|爱普生|Epson|明基|BenQ|宜家|IKEA|NITORI|宜得利|造作|ZAOZUO|梵几|Fnji|失物招领|吱音|ziinlife|林氏木业|LINSY|源氏木语|YESWOOD|顾家家居|KUKA|芝华仕|CHEERS|喜临门|SLEEMON|慕思|DeRucci|网易严选|YANXUAN|京东京造|蕉下|Beneunder|Ohsunny|VVC|天堂伞|富光|希诺|乐扣乐扣|Lock&Lock|膳魔师|THERMOS|象印|ZOJIRUSHI|虎牌|TIGER|Stanley|斯坦利|Hydro Flask|Klean Kanteen|Contigo|Camelbak|网易云音乐|QQ音乐|酷狗音乐|酷我音乐|喜马拉雅|知乎|哔哩哔哩|bilibili|小红书|抖音|TikTok|微博|支付宝|Alipay|微信支付|美团|饿了么|滴滴|高德地图|百度|携程|飞猪|去哪儿|马蜂窝|Keep|悦跑圈|咕咚|超级猩猩|乐刻|CASETiFY|PopSockets|MOFT|Native Union|贝尔金|Belkin|安克|Anker|Soundcore|声阔|eufy|绿联|UGREEN|倍思|Baseus|品胜|PISEN|罗马仕|ROMOSS|紫米|ZMI|酷态科|CUKTECH|闪极|SHARGE|图拉斯|TORRAS|亿色|ESR|摩米士|MOMAX|耐尔金|NILLKIN|邦克仕|Benks|铁三角|Audio-Technica|森海塞尔|Sennheiser|拜雅|Beyerdynamic|AKG|JBL|Marshall|马歇尔|Bose|Sonos|Bang & Olufsen|Beoplay|Devialet|帝瓦雷|宝华韦健|KEF|天朗|Tannoy|Monitor Audio|达尼|DALI|劲浪|Focal|势霸|Sonus faber|丹拿|Dynaudio|TANITA|百利达|欧姆龙|OMRON|鱼跃|Yuwell|可孚|Cofoe|三诺|Sinocare|九安|Andon|iHealth|Withings|Fitbit|Garmin|佳明|颂拓|Suunto|华米|Amazfit|Zepp|宜准|EZON|北斗手表|海能达|Hytera|摩托罗拉|Motorola|Fender|Gibson|吉普森|Yamaha|雅马哈|Roland|罗兰|Korg|Nord|Clavia|Moog|穆格|Sequential|Dave Smith|Oberheim|Buchla|Make Noise|Mutable Instruments|Eurorack|Doepfer|Intellijel|Erica Synths|Befaco|Expert Sleepers|Meng Qi|孟奇|Ciat-Lonbarde|Peter Blasser|Plumbutter|Cocoquantus|Sidrassi|Tetrax/

// ---------- 品牌侧兜底（IP 未知时按品牌赛道归类）----------
const FOOD_BRAND_RE =
  /金典|satine|伊利|蒙牛|特仑苏|光明乳业|认养一头牛|瑞幸|luckin|喜茶|HEYTEA|奈雪|NAYUKI|霸王茶姬|CHAGEE|茶百道|ChaPanda|古茗|沪上阿姨|蜜雪冰城|蜜雪|MIXUE|库迪|Cotti|MANNER|M Stand|Seesaw|星巴克|Starbucks|Peet's|Peets|皮爷咖啡|Tims|Tim Hortons|乐乐茶|LELECHA|书亦烧仙草|甜啦啦|CoCo都可|茉莉奶白|爷爷不泡茶|茶颜悦色|益禾堂|快乐柠檬|贡茶|一点点奶茶|KOI|茶救星球|柠季|LINLEE|挞柠|丘大叔|麦当劳|McDonald|金拱门|肯德基|KFC|必胜客|Pizza Hut|汉堡王|Burger King|塔斯汀|Tastien|德克士|Dicos|华莱士|派乐汉堡|牛约堡|Shake Shack|海底捞|Haidilao|呷哺|凑凑|巴奴|捞王|珮姐|楠火锅|朱光玉|怂火锅|太二|九毛九|好利来|Holiland|鲍师傅|泸溪河|墨茉点心局|虎头局|泽田本家|广莲申|詹记|元祖|GANSO|85度C|面包新语|BreadTalk|巴黎贝甜|Paris Baguette|多乐之日|Tous Les Jours|原麦山丘|爸爸糖|轩妈|旺旺|Want Want|达美乐|Domino|寿司郎|Sushiro|萨莉亚|Saizeriya|元气寿司|争鲜|禾绿|百事可乐|Pepsi|可口可乐|Coca-Cola|雪碧|Sprite|芬达|Fanta|美汁源|农夫山泉|东方树叶|茶π|元气森林|三顿半|Saturnbird|隅田川|Tasogare|永璞|时萃|鹰集|鱼眼咖啡|明谦|治光师|乔治队长|茅台|Moutai|五粮液|江小白|锐澳|RIO|泸州老窖|汾酒|洋河|郎酒|剑南春|水井坊|舍得|古井贡|西凤|习酒|国台|珍酒|梦之蓝|天之蓝|海之蓝|国缘|今世缘|炫迈|Stride|趣多多|Chips Ahoy|Nutella|奥利奥|Oreo|乐事|Lay's|好丽友|Orion|不二家|Fujiya|徐福记|大白兔|北冰洋|汉口二厂|茉酸奶|Blueglass|酸奶罐罐|KUMO KUMO|LeTAO|六花亭|Royce|白色恋人|Yoku Moku|文明堂|虎屋|Toraya|荣太楼|格力高|Glico|固力果|Pocky|百奇|Pretz|百力滋|Bourbon|布尔本|KitKat|奇巧|雀巢|Nestle|Nescafe|Nespresso|Costa|咖世家|Lavazza|illy|Segafredo|Tchibo|DeLonghi|德龙|Jura|优瑞|Krups|Melitta|Breville|铂富|KitchenAid|凯膳怡|Kenwood|凯伍德|Cuisinart|美膳雅|Vitamix|Blendtec|Nutribullet|Ninja|Instant Pot|Thermomix|美善品|Magimix|Smeg|斯麦格/

const CULTURE_BRAND_RE =
  /晨光文具|M&G|得力|Deli|齐心|Comix|广博|GuangBo|kinbor|九木杂物社|故宫文创|故宫淘宝|敦煌研究院|陕历博|国家博物馆|国博衍艺|苏州博物馆|上海博物馆|湖南博物院|三星堆博物馆|观复博物馆|单向空间|单向街|西西弗|言几又|茑屋|Tsutaya|诚品书店|eslite|三联书店|读库|人美社|人民美术出版社|丰子恺研究会|中国邮政|中信出版|磨铁|新经典|果麦|读客|中华书局|商务印书馆|上海译文|译林出版社|企鹅兰登|观夏|To Summer|闻献|DOCUMENTS|气味图书馆|野兽派|THE BEAST|三联生活周刊|三联中读|看理想|Vistopia|理想国|imaginist|一頁folio|后浪出版|未读|UnRead|湛庐|得到|罗辑思维|樊登|帆书|知乎盐选|豆瓣时间|十三邀|许知远|单读|阿那亚|Aranya|孤独图书馆|三联韬奋|模范书局|正阳书局|Page One|方所|Fangsuo|例外|EXCEPTION|无用|WUYONG|上下SHANG XIA|蒋琼耳|端木良锦|DUANMU|朱赢椿|随园书坊|先锋书店|钱小华|碧山书局|怡芽|牧童|诺心|ROSYDOEDIAN|TWOI|noko noko|X\.kit|Maison Kitsuné|Erewhon|北京华尔道夫|华尔道夫|广东粤剧院|智力有限设计工作室/

export const CATEGORY_LABEL = {
  game: '游戏',
  anime: '动漫',
  toy: '潮玩卡通',
  food: '茶饮餐饮',
  beauty: '美妆个护',
  fashion: '服饰运动',
  lux: '奢品珠宝',
  culture: '文创艺术',
  life: '家居数码',
  other: '其他',
}

// 展示顺序：按目标用户（年轻女性）的浏览热度排
export const CATEGORY_ORDER = [
  'toy', 'anime', 'game', 'food', 'beauty', 'fashion', 'culture', 'lux', 'life', 'other',
]

// 品牌赛道：与 category（IP 类型）正交的第二根轴。
// 「库迪 × 火影忍者」的 IP 类型是动漫，但品牌赛道是茶饮咖啡——
// 用户想按「最近哪些茶饮在联名」浏览时走这条轴，不必扭曲 IP 分类语义。
export function brandTrack(brand = '', title = '') {
  const text = `${brand} ${title}`
  if (FOOD_BRAND_RE.test(text)) return 'food'
  if (TOY_IP_RE.test(text)) return 'toy'
  if (BEAUTY_IP_RE.test(text)) return 'beauty'
  if (FASHION_IP_RE.test(text)) return 'fashion'
  if (LUX_IP_RE.test(text)) return 'lux'
  if (CULTURE_BRAND_RE.test(text)) return 'culture'
  if (LIFE_IP_RE.test(text)) return 'life'
  return ''
}

export const TRACK_LABEL = {
  food: '茶饮餐饮',
  toy: '潮玩谷子',
  beauty: '美妆个护',
  fashion: '服饰运动',
  lux: '奢品珠宝',
  culture: '文创艺术',
  life: '家居数码',
}

export function categorize(source = '', title = '', brand = '', ip = '') {
  const text = `${source} ${title} ${brand} ${ip}`

  // 1. 萌系卡通 / 潮玩 IP 与厂牌（最强信号，沿用旧规则）
  if (TOY_IP_RE.test(text)) return 'toy'

  // 2. 来源强信号
  if (source.includes('游戏IP')) return 'game'
  if (source.includes('动漫IP')) return 'anime'
  // 新创华是日漫/特摄授权富矿：此前整条源都掉进 other，这里兜住
  if (source.includes('新创华')) {
    if (GAME_RE.test(text)) return 'game'
    return ANIME_RE.test(text) ? 'anime' : 'toy'
  }
  if (source.includes('游民星空')) {
    return ANIME_RE.test(text) && !GAME_RE.test(text) ? 'anime' : 'game'
  }

  // 3. IP 词典（保持项目既定的「按 IP 类型分类」语义：IP 类型优先于商品形态）
  if (GAME_RE.test(text)) return 'game'
  if (ANIME_RE.test(text)) return 'anime'
  if (CULTURE_IP_RE.test(text)) return 'culture'
  if (LUX_IP_RE.test(text)) return 'lux'
  if (BEAUTY_IP_RE.test(text)) return 'beauty'
  if (FASHION_IP_RE.test(text)) return 'fashion'
  if (LIFE_IP_RE.test(text)) return 'life'

  // 4. 商品形态兜底：词典没覆盖到的新 IP，靠形态也能归位（事件驱动）
  if (TOY_FORM_RE.test(title)) return 'toy'
  if (BEAUTY_FORM_RE.test(title)) return 'beauty'
  if (FASHION_FORM_RE.test(title)) return 'fashion'
  if (CULTURE_FORM_RE.test(title)) return 'culture'
  if (LIFE_FORM_RE.test(title)) return 'life'
  if (FOOD_FORM_RE.test(title)) return 'food'

  // 5. 品牌侧兜底：茶饮/餐饮等品牌联名不再掉进 other
  if (FOOD_BRAND_RE.test(text)) return 'food'
  if (CULTURE_BRAND_RE.test(text)) return 'culture'

  return 'other'
}