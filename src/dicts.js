// dicts.js —— 实体词表：IP 词表 / 品牌词表 / 别名映射
//
// 为什么要拆（2026-12-09 B1）：以前只有一张 IP_DICT，里面混着 ~49 个品牌名（瑞幸/星巴克/乐高/
// 卡游…），而 split.js 的规则是「分隔符左边当品牌、右边当 IP」，右边再用这张混表做最长匹配。
// 结果就是**方向靠猜**：IP 写在左边时（《原神》联动小米 / piapro characters×广博）会拆成
// brand=原神 / ip=小米 这类反 pair，污染 IP 图谱、品牌榜和 brand_track。
//
// 现在拆成三组，方向改成查表：
//   IP_NAMES     —— 纯 IP（游戏 / 动漫 / 特摄 / 潮玩卡通 / 艺术家）
//   BRAND_NAMES  —— 纯品牌（茶饮餐饮 / 潮玩渠道 / 服饰美妆 / 硬件外设 / 零售商…）
//   BOTH         —— 角色不明的（工作室 / 版权方 / 产品线），两张表都收，**不作为方向证据**
// roleOf(name) 返回 'ip' | 'brand' | 'both' | ''，split.js 只在「左侧命中 IP 表 且 右侧命中品牌表」
// 这种**有冲突证据**时才调换方向；其余情况一律保持「左品牌 / 右 IP」的旧约定，不猜。
//
// 词表只用于给已采集的标题切分与打标，**不决定采集范围**（采集是事件驱动的，见 AGENTS.md 约定 1）。

// ---------- IP：游戏 ----------
const GAME_IP = [
  '火影忍者疾风传', '明日方舟：终末地', '明日方舟·终末地', '崩坏星穹铁道', '光与夜之恋', '未定事件簿',
  '金铲铲之战', '英雄联盟', '和平精英', '使命召唤', '植物大战僵尸', '部落冲突', '荒野行动',
  '永劫无间', '洛克王国', '燕云十六声', '影之刃零', '阴阳师', '绝区零', '鸣潮', '原神',
  '王者荣耀', '明日方舟', '无畏契约', '我的世界', '鹅鸭杀', '遗忘之海', '世界之外', '闪耀暖暖',
  '蛋仔派对', '第五人格', '恋与深空', '恋与制作人', '剑来', '赛尔号', 'QQ飞车', 'QQ 飞车',
  '这城有良田', '韵律源点', '乱涂!彩世界', '乱涂！彩世界', '心动小镇', '太空杀', '十日终焉', '太平年',
  '苏丹的游戏', '盗墓笔记', '逆水寒', '终末地', '复联', '无限暖暖', '奇迹暖暖', '凡人修仙传',
  '斗罗大陆', '斗破苍穹', '吞噬星空', '全职高手', '诡秘之主', '宿命之环', '大奉打更人',
  '雪中悍刀行', '庆余年', '鬼吹灯', '天官赐福', '魔道祖师', '人渣反派自救系统', '狐妖小红娘',
  '一人之下', '非人哉', '时光代理人', '斩神', '罗小黑战记', '刺客伍六七', '中国奇谭',
  '偶像梦幻祭', '扭曲仙境', '催眠麦克风', '刀剑乱舞', '文豪野犬', '碧蓝航线', '碧蓝档案',
  '赛马娘', '世界计划', '偶像大师', '食物语', '食之契约', '少女前线', '公主连结',
]

// ---------- IP：动漫 ----------
const ANIME_IP = [
  '新世纪福音战士', '名侦探柯南', '魔法少女小圆', '樱桃小丸子', '虹猫蓝兔七侠传', '迪迦奥特曼',
  '排球少年', '鬼灭之刃', '伊藤润二', '海贼王', '火影忍者', '间谍过家家', '蜡笔小新',
  '夏目友人帐', '进击的巨人', '无敌掌门狗', '葫芦兄弟', '小新', '柯南', 'EVA', 'eva',
  'JOJO的奇妙冒险', 'JOJO',
  '咒术回战', '葬送的芙莉莲', '我推的孩子', '蓝色监狱', '迷宫饭', '堀与宫村', '辉夜大小姐',
  '五等分的新娘', '租借女友', '杜鹃的婚约', '恋上换装娃娃', '小林家的龙女仆', '工作细胞',
  '魔卡少女樱', '百变小樱', '美少女战士', '魔法少女奈叶', '犬夜叉', '福星小子', '乱马',
  '城市猎人', '猫眼三姐妹', '乌龙派出所', '骷髅13', '钢之炼金术师', '死亡笔记', '命运石之门',
  '心理测量者', '攻壳机动队', '星际牛仔', '混沌武士', '无头骑士异闻录', '凉宫春日', '轻音少女',
  '紫罗兰永恒花园', '你的名字', '天气之子', '铃芽之旅', '秒速五厘米', '言叶之庭', '龙猫',
  '千与千寻', '哈尔的移动城堡', '天空之城', '风之谷', '幽灵公主', '魔女宅急便', '波妞',
  '起风了', '借东西的小人阿莉埃蒂', '虞美人盛开的山坡', '侧耳倾听', '猫的报恩', '辉夜姬物语',
  '你想活出怎样的人生', '夏日大作战', '狼的孩子雨和雪', '怪物之子', '龙与雀斑公主',
  '未麻的部屋', '千年女优', '红辣椒', '东京教父', '蒸汽男孩', '机动警察', '阿基拉',
  '哆啦A梦', '灌篮高手', '黑子的篮球', '网球王子', '足球小将', '棒球英豪', '棋魂',
  '三月狮子', '蜂蜜与四叶草', '交响情人梦', '天堂之吻', '近所物语', '溺水小刀', '龙珠',
  '银魂', '北斗神拳', '光之美少女', '雪孩子', '葫芦娃', '数码宝贝', '爆丸',
]

// ---------- IP：特摄（新创华代理 15 个 IP）----------
const TOKUSATSU_IP = [
  '机动奥特曼', '奥特欢乐园', '恐龙特急克塞号', '超次元英雄传', '风都侦探',
  '假面骑士', '超级战队', '奥特曼', '哥斯拉', '面包超人', '初音未来', '怪兽娘', '克塞号',
  '迪迦', '戴拿', '盖亚', '高斯', '奈克瑟斯', '麦克斯', '梦比优斯', '赛罗', '捷德', '欧布',
  '罗布', '泰迦', '泽塔', '特利迦', '德凯', '布莱泽', '亚刻', '诺亚奥特曼', '雷杰多', '赛迦',
  '哥莫拉', '雷德王', '巴尔坦星人', '杰顿', '艾雷王', '皮古蒙', '贝利亚', '托雷基亚', '伽古拉',
  '豪兽者', '头号战队', '爆上战队', '奔奔者', '王样战队', '君王者', '虫王战队', '暴太郎战队',
  '机界战队', '全开者', '魔进战队', '煌辉者', '骑士龙战队', '龙装者', '快盗战队', '鲁邦连者',
  '警察战队', '巡逻连者', '宇宙战队', '九连者', '动物战队', '兽王者', '手里剑战队', '忍忍者',
  '烈车战队', '特急者', '兽电战队', '强龙者', '特命战队', '海贼战队', '豪快者', '天装战队',
  '护星者', '侍战队', '真剑者', '炎神战队', '轰音者', '兽拳战队', '激气连者', '轰轰战队',
  '冒险者', '魔法战队', '特搜战队', '刑事连者', '爆龙战队', '暴连者', '忍风战队', '破里剑者',
  '百兽战队', '牙吠连者', '未来战队', '时间连者', '救急战队', '星兽战队', '银河人',
  '电磁战队', '百万连者', '激走战队', '车连者', '超力战队', '王连者', '忍者战队', '隐连者',
  '五星战队', '大连者', '鸟人战队', '喷射人', '地球战队', '高速战队', '超兽战队', '光战队',
  '覆面人', '超新星闪光人', '电击战队', '变化人', '超电子生化人', '科学战队', '炸药人',
  '风镜战队', '太阳战队', '电子战队', '战斗狂热', '秘密战队', '五连者', '假面小鸟',
  '摩斯拉', '拉顿', '王者基多拉', '机械哥斯拉', '美加基拉斯', '太空哥斯拉', '戴斯特洛伊亚',
  '红莲哥斯拉', '加美拉', '细菌小子', '吐司超人', '咖喱面包超人', '蜜瓜包妹妹', '起司狗',
  '镜音铃连', '镜音', '巡音', 'piapro characters', 'piapro', '洛天依', '乐正绫', '言和',
]

// ---------- IP：潮玩卡通 / 女性向 ----------
const TOY_IP = [
  'HelloKitty', 'Hellokitty', 'Hello Kitty', 'CareBears', 'Line Friends',
  '海绵宝宝', '比奇堡', '三丽鸥', '宝可梦', 'Pokémon', 'Pokemon', '皮卡丘', '史努比', 'Snoopy',
  '迪士尼', 'Disney', 'Labubu', 'LABUBU', 'Molly', 'MOLLY', 'DIMOO', 'SKULLPANDA',
  'HIRONO', 'Crybaby', 'HACIPUPU', 'PUCKY', '小甜豆', '星星人', 'Shinwoo',
  '线条小狗', '小王子', '天线宝宝', '帕恰狗', '库洛米', '美乐蒂', '大耳狗', '玉桂狗', '布丁狗',
  '小黄人', '熊本熊', '大笨狗', '浪浪山', '米奇', 'Mickey', 'Pingu', '双子星', '许愿兔',
  '酷企鹅', '人鱼汉顿', '蛋黄哥', '懒蛋蛋', '大眼蛙', '蜜糖邦尼', '花小兔', '棉花糖猫',
  '可乐铃', '兔丸', '山姆企鹅', 'chiikawa', 'Chiikawa', 'CHIIKAWA', '吉伊卡哇', '小八猫',
  '栗子馒头', '飞鼠', '海獭师傅', '狮萨', '古本屋', 'Loopy', 'Zanmang', '卡皮巴拉', '水豚',
  '黄油小熊', 'Butterbear', '猫福珊迪', 'mofusand', '鲨鱼猫', '爱心熊', '花园宝宝', '小猪佩奇',
  '派大星', 'Minions', 'Kumamon', '布朗熊', '可妮兔', '莎莉鸡', 'Molang', '萌浪兔',
  'Joguman', '萌牙怪兽', 'FUGGLER', 'Monchhichi', '蒙奇奇', '莉卡', 'Licca', '森贝儿',
  'Sylvanian', '小羊肖恩', '玲娜贝儿', 'LinaBell', '星黛露', 'StellaLou', '达菲', 'Duffy',
  '雪莉玫', '杰拉多尼', '可琦安', '奥乐米拉', '草莓熊', 'Lotso', '维尼', 'Winnie', '米妮',
  '唐老鸭', '疯狂动物城', 'Zootopia', '冰雪奇缘', 'Frozen', '艾莎', 'Elsa', '玩具总动员',
  '巴斯光年', '胡迪', '三眼仔', '皮克斯', 'Pixar', '漫威', 'Marvel', '蜘蛛侠', '钢铁侠',
  '美国队长', '复仇者联盟', '死侍', '金刚狼', 'X战警', '辛普森', '咱们裸熊', '探险活宝',
  '芭比', 'Barbie', 'Bratz', '小马宝莉', 'My Little Pony', '紫悦', '云宝', '叶罗丽',
  '变形金刚', 'Transformers', '擎天柱', '高达', 'Gundam',
  '幻影忍者', '悟空小侠', '加菲猫', 'Garfield', '花生漫画', 'Peanuts',
  'Nanci', '囡茜', 'LULU猪', '罐头猪',
  '哈利波特', 'Harry Potter', '霍格沃茨', '指环王', '霍比特人', '权力的游戏', '猎魔人',
  '猪猪侠',
]

// ---------- IP：艺术家 / 明星（人名当 IP 用）----------
const ARTIST_IP = [
  'Pharrell Williams', 'Keith Haring', '徐良', 'RIIZE', '村上隆',
  'Takashi Murakami', '奈良美智', 'Yoshitomo Nara', '草间弥生', 'Yayoi Kusama', '空山基',
  'Hajime Sorayama', 'KAWS', 'Daniel Arsham', 'Banksy', 'Shepard Fairey', 'Mr Doodle',
  'Javier Calleja', 'Edgar Plans', 'Robert Nava', 'Jordy Kerwick', 'Anna Weyant', 'Lucy Bull',
  'Flora Yukhnovich', 'Jadé Fadojutimi', 'Dominique Fung', 'Oscar yi Hou', 'Refik Anadol',
  'Beeple', 'XCOPY', 'Fewocious', 'Tyler Hobbs', 'Dmitri Cherniak',
]

// ---------- 品牌：茶饮咖啡 / 餐饮 / 食品 ----------
const FOOD_BRAND = [
  '瑞幸', '喜茶', '奈雪', '霸王茶姬', '茶百道', '古茗', '沪上阿姨', '蜜雪冰城', '库迪', '库迪咖啡',
  'MANNER', 'M Stand', '星巴克', '乐乐茶', '茉莉奶白', '爷爷不泡茶', '茉酸奶', 'Tims', 'Peets',
  'CoCo 都可', 'CoCo都可', 'noko noko', '挪瓦咖啡',
  '麦当劳', '肯德基', '必胜客', '汉堡王', '塔斯汀', '达美乐', '寿司郎', '好利来', '旺旺',
  '农夫山泉', '元气森林', '三顿半', '茅台', '百事可乐', '雀巢', '雀巢咖啡', 'Nutella', 'Erewhon',
  '怡芽', '炫迈', '趣多多', 'クッピーラムネ', '诺心', '舒客宝贝', '舒客',
]

// ---------- 品牌：潮玩 / 玩具 / 周边渠道 ----------
const TOY_BRAND = [
  '泡泡玛特', 'Pop Mart', 'POP MART', '寻找独角兽', '卡游', 'Kayou', '布鲁可', 'Bloks',
  'TOP TOY', 'TOPTOY', '名创优品', 'MINISO', '52TOYS', '酷乐潮玩', '九木杂物社', 'KKV', 'X11',
  'NOME', '三福', '若来', 'Rolife', 'Robotime', 'TNTSPACE', 'ToyCity', 'IPSTAR', '潮玩星球',
  'BOXCAT', 'TOYZERO', '奥飞', '灵动创想', '星辉', 'Rastar', '启蒙', 'Qman', '森宝', 'Sembo',
  '咔搭', 'CaDA', '乐高', 'LEGO', '美泰', 'Mattel', '孩之宝', 'Hasbro', '万代', 'BANDAI',
  '万代南梦宫', 'Good Smile', '寿屋', 'Kotobukiya', 'MegaHouse', '海洋堂', 'Kaiyodo', 'threezero',
  'Hot Toys', 'Soap Studio', '海雅玩具', '海雅', 'Haivivi', 'moeyu', 'Artverse', '怪兽学',
  'JOKU', 'HyperMod', 'TOMY', '广博', '麦和', '牧童',
]

// ---------- 品牌：服饰 / 美妆 / 生活方式 / 硬件 / 零售 ----------
const LIFE_BRAND = [
  '优衣库', 'adidas', 'Nike', 'CLOT', 'DW', 'CASETiFY', 'Sony Store', '一加', '华为', '小米',
  '晨光', '得力', '屈臣氏', '丝芙兰', '周大福', '宝珀', '益世界', '观夏', '野兽派', '闻献',
  '气味图书馆', '雅漾', 'Avene', 'KAYALI', 'ATK', 'Margiela', 'Marimekko', 'FAKEME', 'Goodbai',
  'ALUMNI', 'smart', 'X.kit', 'WOOYOUNGMI', '禹英美', 'Maison Kitsuné', 'VEJA', 'Dr. Martens',
  'Dr Martens', 'TWOI', 'ROSYDOEDIAN', 'vinlaa', '上海交通卡', 'Fender', 'TANITA', '人美社',
  '盖世小鸡', 'GameSir', 'Priroll', 'Yumemirize', 'TMS', 'bilibiliGoods', '唐吉坷德',
  '北京华尔道夫', '华尔道夫', '广东粤剧院', 'HELLY HANSEN', 'Rick Owens', 'Chopova Lowena',
]

// ---------- 角色不明：两张表都收，不作为方向证据 ----------
// 工作室 / 版权方 / 产品线：既是「IP 方」也常被当成品牌用（喜茶×智力有限设计工作室、圆谷、EXQUISITE 系列…）
const BOTH = [
  '智力有限设计工作室', '丰子恺研究会', '陕历博', '绮遇记', '圆谷', 'Tsuburaya',
  'Sofubi', 'EXQUISITE', '风火轮', 'Hot Wheels', '多美卡', 'Tomica', '黏土人', 'Nendoroid', '积木人',
  'Kakao', 'Tapioca', 'yurushito', 'BearPanda', 'SPOOKY', 'Sting',
]

// ---------- 别名：缩写 / 大小写 / 空格变体 → 规范名 ----------
// 只收「确定是同一个实体」的写法；不确定的（皮卡丘 vs 宝可梦、迪迦 vs 奥特曼）不收，避免改写语义。
export const IP_ALIASES = {
  EVA: '新世纪福音战士',
  eva: '新世纪福音战士',
  柯南: '名侦探柯南',
  小新: '蜡笔小新',
  复联: '复仇者联盟',
  JOJO: 'JOJO的奇妙冒险',
  迪迦: '迪迦奥特曼',
  Pokemon: '宝可梦',
  Pokémon: '宝可梦',
  Mickey: '米奇',
  Snoopy: '史努比',
  Minions: '小黄人',
  Kumamon: '熊本熊',
  LABUBU: 'Labubu',
  MOLLY: 'Molly',
  Chiikawa: 'chiikawa',
  CHIIKAWA: 'chiikawa',
  Hellokitty: 'Hello Kitty',
  HelloKitty: 'Hello Kitty',
  Disney: '迪士尼',
  Marvel: '漫威',
  Pixar: '皮克斯',
  Frozen: '冰雪奇缘',
  Zootopia: '疯狂动物城',
  Transformers: '变形金刚',
  Gundam: '高达',
  Barbie: '芭比',
  'Harry Potter': '哈利波特',
  Garfield: '加菲猫',
  Peanuts: '花生漫画',
  'Takashi Murakami': '村上隆',
  'Yoshitomo Nara': '奈良美智',
  'Yayoi Kusama': '草间弥生',
  'Hajime Sorayama': '空山基',
  'QQ 飞车': 'QQ飞车',
  '明日方舟·终末地': '明日方舟：终末地',
  '乱涂！彩世界': '乱涂!彩世界',
}

export const BRAND_ALIASES = {
  'ROG玩家国度': 'ROG', '华硕玩家国度': 'ROG', '华硕玩家国度（ROG）': 'ROG',
  'Pop Mart': '泡泡玛特',
  'POP MART': '泡泡玛特',
  MINISO: '名创优品',
  TOPTOY: 'TOP TOY',
  Bloks: '布鲁可',
  Kayou: '卡游',
  LEGO: '乐高',
  BANDAI: '万代',
  Mattel: '美泰',
  Hasbro: '孩之宝',
  Rastar: '星辉',
  Qman: '启蒙',
  Sembo: '森宝',
  CaDA: '咔搭',
  Rolife: '若来',
  'CoCo都可': 'CoCo 都可',
  'Dr Martens': 'Dr. Martens',
  Avene: '雅漾',
  Tsuburaya: '圆谷',
  库迪: '库迪咖啡',
  雀巢: '雀巢咖啡',
}

// ---------- 归一化（与 collect.js normTitle / verify.js norm 同口径）----------
function norm(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[\s《》「」『』【】\[\]（）()·・.,，。!！?？:：;；|｜\-—~～"'’”“]/g, '')
}

// ---------- 对外词表 ----------
export const IP_NAMES = [...new Set([...GAME_IP, ...ANIME_IP, ...TOKUSATSU_IP, ...TOY_IP, ...ARTIST_IP, ...BOTH])]
export const BRAND_NAMES = [...new Set([...FOOD_BRAND, ...TOY_BRAND, ...LIFE_BRAND, ...BOTH])]

/** 合并词表，按长度降序（extractIp 的「最长匹配」与回退扫描用；不区分角色，只管切出实体名） */
export const ENTITY_DICT = [...new Set([...IP_NAMES, ...BRAND_NAMES])].sort((a, b) => b.length - a.length)

// 别名先归一化，指向规范名（规范名自身也建索引，方便直接命中）
function buildIndex(names, aliases) {
  const byNorm = new Map()
  for (const n of names) byNorm.set(norm(n), n)
  for (const [alias, canon] of Object.entries(aliases)) byNorm.set(norm(alias), canon)
  return byNorm
}
const IP_INDEX = buildIndex(IP_NAMES, IP_ALIASES)
const BRAND_INDEX = buildIndex(BRAND_NAMES, BRAND_ALIASES)

// 归一化键 → 该名字的全部写法（规范名 + 所有别名），给 verify.js 锚点与 scla 方向校正用
function buildVariants(names, aliases) {
  const byCanon = new Map()
  const add = (canon, v) => {
    if (!byCanon.has(canon)) byCanon.set(canon, new Set())
    byCanon.get(canon).add(v)
  }
  for (const n of names) add(n, n)
  for (const [alias, canon] of Object.entries(aliases)) {
    add(canon, alias)
    add(canon, canon)
  }
  return byCanon
}
const IP_VARIANTS = buildVariants(IP_NAMES, IP_ALIASES)
const BRAND_VARIANTS = buildVariants(BRAND_NAMES, BRAND_ALIASES)

// 精确命中（归一化后）优先；否则做「表内条目是候选名子串」的宽松匹配（瑞幸咖啡 → 瑞幸）
const SUBSTR_MAX_EXTRA = 6
function matchTable(n, index, names) {
  if (!n || n.length < 2) return ''
  const exact = index.get(n)
  if (exact) return exact
  let best = ''
  for (const w of names) {
    if (w.length < 2) continue
    if (n.length > w.length + SUBSTR_MAX_EXTRA) continue
    if (n.includes(norm(w)) && w.length > best.length) best = w
  }
  return best
}

/**
 * 这个名字在词表里的角色：'ip' | 'brand' | 'both'（两张表都命中）| ''（都不在）
 * 只作为**方向证据**用；'both' 与 '' 一律视为「没有证据」。
 */
export function roleOf(name) {
  const n = norm(name)
  if (!n || n.length < 2) return ''
  const ip = matchTable(n, IP_INDEX, IP_NAMES)
  const br = matchTable(n, BRAND_INDEX, BRAND_NAMES)
  if (ip && br) return 'both'
  if (ip) return 'ip'
  if (br) return 'brand'
  return ''
}

/** 纯品牌（不含 both）。回退扫描里要跳过这些，别把品牌当 IP。 */
export function isBrandName(name) {
  return roleOf(name) === 'brand'
}

/** 纯 IP（不含 both）。 */
export function isIpName(name) {
  return roleOf(name) === 'ip'
}

/** 把 IP 名归一成规范写法（柯南 → 名侦探柯南、EVA → 新世纪福音战士）；查不到就原样返回 */
export function canonicalIp(name) {
  const t = String(name || '').trim()
  if (!t) return ''
  return IP_INDEX.get(norm(t)) || t
}

/** 品牌名同理（POP MART → 泡泡玛特、库迪 → 库迪咖啡） */
export function canonicalBrand(name) {
  const t = String(name || '').trim()
  if (!t) return ''
  return BRAND_INDEX.get(norm(t)) || t
}

/** 该 IP 名的全部写法（规范名 + 别名），用于「标题/正文里是否提到它」 */
export function ipVariants(name) {
  const t = String(name || '').trim()
  if (!t) return []
  const canon = IP_INDEX.get(norm(t)) || t
  const set = new Set([t, canon, ...(IP_VARIANTS.get(canon) || [])])
  return [...set].filter(Boolean)
}

/** 品牌名同理 */
export function brandVariants(name) {
  const t = String(name || '').trim()
  if (!t) return []
  const canon = BRAND_INDEX.get(norm(t)) || t
  const set = new Set([t, canon, ...(BRAND_VARIANTS.get(canon) || [])])
  return [...set].filter(Boolean)
}

/** 标题里是否提到这个 IP（含缩写别名：标题「柯南」对频道 IP「名侦探柯南」也算） */
export function mentionsIp(text, name) {
  const t = String(text || '')
  if (!t || !name) return false
  return ipVariants(name).some((v) => v.length >= 2 && t.includes(v))
}
