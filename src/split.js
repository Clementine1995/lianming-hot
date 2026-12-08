// split.js —— 从联名标题里拆分 brand（品牌）和 ip_name（IP 名）
// 说明：这里的词典只用于「给已采集的标题切分 brand/ip」，不决定采集范围（采集是事件驱动）。
// 用途：collect.js 采集后打标 + 回填历史脏数据。与定时自动化 prompt 里的解析规则保持一致。

// ---------- 已知 IP / 品牌名词典（用于中文边界锚定，按长度降序做最长匹配）----------
const IP_DICT = [
  // 游戏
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
  // 动漫
  '新世纪福音战士', '名侦探柯南', '魔法少女小圆', '樱桃小丸子', '虹猫蓝兔七侠传', '迪迦奥特曼',
  '排球少年', '鬼灭之刃', '伊藤润二', '海贼王', '火影忍者', '间谍过家家', '蜡笔小新',
  '夏目友人帐', '进击的巨人', '无敌掌门狗', '葫芦兄弟', '小新', '柯南', 'EVA', 'eva', 'JOJO',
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
  // 特摄（新创华代理 15 个 IP，此前词典完全没覆盖）
  '新世纪福音战士', '机动奥特曼', '奥特欢乐园', '恐龙特急克塞号', '超次元英雄传', '风都侦探',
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
  // 潮玩卡通 / 女性向 IP
  'HelloKitty', 'Hellokitty', 'Hello Kitty', 'CareBears', 'Line Friends', 'Pop Mart', 'POP MART',
  '海绵宝宝', '比奇堡', '三丽鸥', '宝可梦', 'Pokémon', 'Pokemon', '皮卡丘', '史努比', 'Snoopy',
  '迪士尼', 'Disney', 'Labubu', 'LABUBU', '泡泡玛特', 'Molly', 'MOLLY', 'DIMOO', 'SKULLPANDA',
  'HIRONO', 'Crybaby', 'HACIPUPU', 'PUCKY', '小甜豆', '星星人', '寻找独角兽', 'Shinwoo',
  '线条小狗', '小王子', '天线宝宝', '帕恰狗', '库洛米', '美乐蒂', '大耳狗', '玉桂狗', '布丁狗',
  '小黄人', '熊本熊', '大笨狗', '浪浪山', '米奇', 'Mickey', 'Pingu', '双子星', '许愿兔',
  '酷企鹅', '人鱼汉顿', '蛋黄哥', '懒蛋蛋', '大眼蛙', '蜜糖邦尼', '花小兔', '棉花糖猫',
  '可乐铃', '兔丸', '山姆企鹅', 'chiikawa', 'Chiikawa', 'CHIIKAWA', '吉伊卡哇', '小八猫',
  '栗子馒头', '飞鼠', '海獭师傅', '狮萨', '古本屋', 'Loopy', 'Zanmang', '卡皮巴拉', '水豚',
  '黄油小熊', 'Butterbear', '猫福珊迪', 'mofusand', '鲨鱼猫', '爱心熊', '花园宝宝', '小猪佩奇',
  '派大星', 'Minions', 'Kumamon', '布朗熊', '可妮兔', '莎莉鸡', 'Molang', '萌浪兔', 'Kakao',
  'Joguman', '萌牙怪兽', 'FUGGLER', 'Monchhichi', '蒙奇奇', '莉卡', 'Licca', '森贝儿',
  'Sylvanian', '小羊肖恩', '玲娜贝儿', 'LinaBell', '星黛露', 'StellaLou', '达菲', 'Duffy',
  '雪莉玫', '杰拉多尼', '可琦安', '奥乐米拉', '草莓熊', 'Lotso', '维尼', 'Winnie', '米妮',
  '唐老鸭', '疯狂动物城', 'Zootopia', '冰雪奇缘', 'Frozen', '艾莎', 'Elsa', '玩具总动员',
  '巴斯光年', '胡迪', '三眼仔', '皮克斯', 'Pixar', '漫威', 'Marvel', '蜘蛛侠', '钢铁侠',
  '美国队长', '复仇者联盟', '死侍', '金刚狼', 'X战警', '辛普森', '咱们裸熊', '探险活宝',
  '芭比', 'Barbie', 'Bratz', '小马宝莉', 'My Little Pony', '紫悦', '云宝', '叶罗丽',
  '变形金刚', 'Transformers', '擎天柱', '风火轮', 'Hot Wheels', '多美卡', 'Tomica', 'TOMY',
  '美泰', 'Mattel', '孩之宝', 'Hasbro', '万代', 'BANDAI', '高达', 'Gundam', 'Good Smile',
  '黏土人', 'Nendoroid', '寿屋', 'Kotobukiya', 'MegaHouse', '海洋堂', 'Kaiyodo', 'threezero',
  'Hot Toys', 'Soap Studio', '海雅玩具', '海雅', 'Haivivi', 'moeyu', 'Artverse', '怪兽学',
  'JOKU', 'HyperMod', 'Sofubi', 'EXQUISITE', '圆谷', 'Tsuburaya', '卡游', 'Kayou', '布鲁可',
  'Bloks', '积木人', 'TOP TOY', 'TOPTOY', '名创优品', 'MINISO', '52TOYS', '酷乐潮玩',
  '九木杂物社', 'KKV', 'X11', 'NOME', '三福', '若来', 'Rolife', 'Robotime', 'Nanci', '囡茜',
  'TNTSPACE', 'ToyCity', 'IPSTAR', '潮玩星球', 'BOXCAT', 'LULU猪', '罐头猪', 'TOYZERO',
  '奥飞', '灵动创想', '星辉', 'Rastar', '启蒙', 'Qman', '森宝', 'Sembo', '咔搭', 'CaDA',
  '乐高', 'LEGO', '幻影忍者', '悟空小侠', '加菲猫', 'Garfield', '花生漫画', 'Peanuts',
  '哈利波特', 'Harry Potter', '霍格沃茨', '指环王', '霍比特人', '权力的游戏', '猎魔人',
  // 艺术家 / 机构 / 明星 / 设计师（other 类 IP）
  '智力有限设计工作室', '丰子恺研究会', '北京华尔道夫', '华尔道夫', '万代南梦宫', '广东粤剧院',
  'Pharrell Williams', 'Chopova Lowena', 'Keith Haring', 'HELLY HANSEN', 'Rick Owens',
  'CoCo 都可', 'CoCo都可', 'noko noko', '丝芙兰', '陕历博', '周大福', '人美社', '徐良', '炫迈',
  '趣多多', '汉堡王', 'ATK', 'Margiela', 'Nutella', 'Erewhon', 'Marimekko', 'SPOOKY', 'FAKEME',
  'Goodbai', 'ALUMNI', 'RIIZE', 'Sting', 'smart', 'X.kit', '诺心', '猪猪侠', '村上隆',
  'Takashi Murakami', '奈良美智', 'Yoshitomo Nara', '草间弥生', 'Yayoi Kusama', '空山基',
  'Hajime Sorayama', 'KAWS', 'Daniel Arsham', 'Banksy', 'Shepard Fairey', 'Mr Doodle',
  'Javier Calleja', 'Edgar Plans', 'Robert Nava', 'Jordy Kerwick', 'Anna Weyant', 'Lucy Bull',
  'Flora Yukhnovich', 'Jadé Fadojutimi', 'Dominique Fung', 'Oscar yi Hou', 'Refik Anadol',
  'Beeple', 'XCOPY', 'Fewocious', 'Tyler Hobbs', 'Dmitri Cherniak', 'WOOYOUNGMI', '禹英美',
  'Maison Kitsuné', 'VEJA', 'Dr. Martens', 'Dr Martens', 'CLOT', 'TWOI', 'ROSYDOEDIAN',
  'vinlaa', '绮遇记', '怡芽', '牧童', '广博', '麦和', '上海交通卡', 'Fender', 'TANITA',
  '雅漾', 'Avene', '舒客宝贝', '舒客', 'KAYALI', '观夏', '闻献', '气味图书馆', '野兽派',
  'クッピーラムネ', '唐吉坷德', 'Tapioca', 'yurushito', 'BearPanda', 'bilibiligoods',
  '盖世小鸡', 'GameSir', 'Priroll', 'Yumemirize', 'TMS', 'CASETiFY', 'Sony Store', '一加',
  '益世界', '达美乐', '寿司郎', '宝珀', 'MANNER', 'M Stand', 'Peets', 'Tims', '茉莉奶白',
  '爷爷不泡茶', '沪上阿姨', '霸王茶姬', '茶百道', '古茗', '库迪咖啡', '库迪', '瑞幸', '喜茶',
  '奈雪', '蜜雪冰城', '星巴克', '乐乐茶', '茉酸奶', '雀巢咖啡', '雀巢', '百事可乐', '麦当劳',
  '肯德基', '必胜客', '塔斯汀', '好利来', '旺旺', '农夫山泉', '元气森林', '三顿半', '茅台',
]

// 按长度降序，保证最长匹配优先（"火影忍者疾风传" 优先于 "火影忍者"）
const SORTED_DICT = [...new Set(IP_DICT)].sort((a, b) => b.length - a.length)

// 中文 IP 名后接的描述引导词（动词/助词），用于兜底切分
const STOP_RE = /画出|呈现|打造|推出|开启|一起|共赴|共同|携手|联动|联名|合作|重现|解锁|定格|讲述|重绽|探寻|寻找|预热|宣布|官宣|上新|限定|活动|礼盒|礼包|开售|预售|上线|来袭|登场|主题|系列|同款|正式|欢迎|请来|邀你|陪你|为你|与你|带你|喊你|祝你|祝福|二联|跨界|首发|全新|新品|续写|诠释|把|将|为|和|与|让|带|邀|献|喊|请|陪|在|用|「|『|（|\(|：|:|，|,|。|！|!|？|\?|｜|\|/

// 宣传前缀：品牌名前面挂着的口号小句（"光耀首发，英雄登场！奥特曼" → "奥特曼"）
const PROMO_SPLIT_RE = /[，,！!。；;｜|]/

// 品牌名尾巴：副标题 / 周年 / 年份 / 系列（"初音未来·未来有你2026" → "初音未来"、"荣耀 700 系列" → "荣耀"）
const BRAND_TAIL_RE = /(?:[·・].*|\s*\d+\s*周年.*|\s*\d+\s*系列.*|\s*\d{4}\s*年?.*)$/

// 提取 IP 名（参数是分隔符右侧的字符串）
function extractIp(s) {
  const t = (s || '').trim()
  if (!t) return ''

  // 1. 开头即《...》 → 取书名号内
  if (t.startsWith('《')) {
    const m = t.match(/^《([^》]{1,40})》/)
    if (m) return m[1].trim()
  }

  // 2. 词典最长匹配（含英文/中英混合条目，优先于通用英文提取）
  for (const w of SORTED_DICT) {
    if (t.startsWith(w)) return w
  }

  // 3. 英文兜底（开头英文/数字，含拉丁扩展、·&'’.-®™、中间可带空格）
  const en = t.match(/^[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ0-9·&'’.\-®™]*(?:\s+[A-Za-zÀ-ÿ0-9·&'’.\-®™]+)*/)
  if (en) {
    // 去掉末尾「空格+纯数字」尾巴（如"YOUCARD 30周年"里的" 30"是修饰，不是 IP 名）
    return en[0].trim().replace(/\s+\d+$/, '').trim()
  }

  // 4. 日文假名兜底（新创华海外源常见，如"クッピーラムネ"）
  const kana = t.match(/^[\u3040-\u30ff\u31f0-\u31ffー]{2,20}/)
  if (kana) return kana[0].trim()

  // 5. 中文兜底：连续中文串，切到第一个描述引导词/标点之前
  const stop = t.search(STOP_RE)
  const head = stop >= 0 ? t.slice(0, stop) : t
  const cn = head.match(/^[\u4e00-\u9fa5]{1,16}/)
  return cn ? cn[0].trim() : head.trim()
}

// 清洗 brand（去掉宣传前缀 / 副标题尾巴 / 提取《》内主体）
function cleanBrand(b) {
  let t = (b || '').trim()
  if (!t) return ''
  // brand 含《...》时优先取书名号内（如"益世界《这城有良田》"→"这城有良田"）
  const books = [...t.matchAll(/《([^》]{1,40})》/g)]
  if (books.length) return books[books.length - 1][1].trim()
  // 品牌名后接发布动词，取动词前（"CHERRY发布PIXIU80三模机械键盘" → "CHERRY"）
  const v = t.search(/发布|官宣|宣布|预热|推出|开启|上新|上线/)
  if (v > 0) t = t.slice(0, v).trim()
  // 去掉宣传前缀：取最后一个口号小句之后的部分
  if (PROMO_SPLIT_RE.test(t)) {
    const parts = t.split(PROMO_SPLIT_RE).map((s) => s.trim()).filter(Boolean)
    if (parts.length) t = parts[parts.length - 1]
  }
  // 去掉【】前缀标记
  t = t.replace(/^【[^】]{0,12}】\s*/, '').trim()
  // 中文口号前缀+空格+品牌（"整合会员体系 东航" → "东航"）；英文带空格品牌（Sony Store）不动
  const sp = t.split(/\s+/).filter(Boolean)
  if (sp.length > 1 && sp.slice(0, -1).every((s) => /^[一-龥]{4,}$/.test(s)) && /^[一-龥]{2,8}$/.test(sp[sp.length - 1])) {
    t = sp[sp.length - 1]
  }
  // 去掉副标题 / 周年 / 年份尾巴
  t = t.replace(BRAND_TAIL_RE, '').trim()
  // 去掉末尾分隔词/官宣动词残留（按"词"匹配，避免字符类误删"联名/成名"里的单字）
  return t.replace(/(?:携手|联动|联名|官宣|宣布|预热|推出|开启|合作|\s)+$/g, '').trim()
}

// 无分隔符标题里，开头往往是品牌而不是 IP（"瑞幸欢迎比奇堡的居民入驻！"）。
// 命中这张表就把开头当品牌，再去后半句找 IP。
const BRAND_HINTS = new Set([
  '瑞幸', '喜茶', '奈雪', '霸王茶姬', '茶百道', '古茗', '沪上阿姨', '蜜雪冰城', '库迪', '库迪咖啡',
  'MANNER', 'M Stand', '星巴克', '乐乐茶', '茉莉奶白', '爷爷不泡茶', '麦当劳', '肯德基', '必胜客',
  '汉堡王', '塔斯汀', '好利来', '旺旺', '农夫山泉', '元气森林', '三顿半', '茅台', '百事可乐',
  '雀巢', '雀巢咖啡', '茉酸奶', 'Tims', 'Peets', '一加', '华为', '小米', '优衣库', '名创优品',
  '泡泡玛特', '卡游', '布鲁可', '晨光', '得力', '观夏', '野兽派', '丝芙兰', '屈臣氏', '周大福',
  '宝珀', 'CASETiFY', 'Sony Store', 'adidas', 'Nike', 'CLOT', 'DW', '益世界', '达美乐', '寿司郎',
])

// 主入口：拆分标题 → { brand, ip_name }
// 「联名款 / 联名机 / 联名礼盒」这类只是产品后缀，不是 IP 名
export const PRODUCT_SUFFIX_RE = /^(款|新款|机|礼盒|礼包|周边|系列|单品|套餐|同款|新品|上新|限定|版本|套装|款型|发售|开售|上市)$/

// 描述/产品/动词词：出现在拆出来的名字里，说明拆到的是一句话而不是实体
// （"必胜客联动国产二游大作《鸣潮》" 拆出 "国产二游大作"、"《影之刃零》联动海底捞宣传片公布" 拆出 "海底捞宣传片公布"）
export const DESCRIPTIVE_RE =
  /宣传片|宣传视频|视频|海报|图片|造型|外观|设计|公布|公开|亮相|登场|推出|上线|发售|开售|预售|官宣|宣布|正式|将于|即将|联动|联名|合作|携手|活动|系列|限定|周边|礼盒|礼包|套餐|新品|上新|首发|来袭|开启|发布|详情|一览|揭晓|曝光|贵出|天际|做工|精美|好看|晒|秀|称|表示|回应|的|与|和|及/

/** 拆出来的名字像不像一个实体（用于入库前的质量闸） */
export function isEntityLike(s) {
  const t = String(s || '').trim()
  if (t.length < 2 || t.length > 16) return false
  if (DESCRIPTIVE_RE.test(t)) return false
  // 空书名号是 cleanBrand 把《》清剩的残渣（"《影之刃零》又有联名" → brand "《》又有"）
  if (t.includes('《》')) return false
  return !/^[。，！？、…\s·\-—]+$/.test(t)
}

/**
 * 拆不出可信实体时回退：IP 取标题里的《》名，brand 里若含同一个 IP 就剥掉。
 * 返回 { brand, ip_name, ok }，ok=false 表示这条不该直接入库。
 */
export function reliablePair(title) {
  const { brand, ip_name } = splitBrandIp(title)
  if (isEntityLike(ip_name) && (!brand || isEntityLike(brand))) return { brand, ip_name, ok: true }
  const book = ((title || '').match(/《([^》]{2,40})》/) || [])[1]
  if (book) {
    const b = isEntityLike(brand) && !brand.includes(book) ? brand : ''
    return { brand: b, ip_name: book.trim(), ok: true }
  }
  return { brand, ip_name, ok: false }
}

export function splitBrandIp(title) {
  // 去掉结尾省略号（360 等源会把标题截断成「…联名...」，否则 ip 会拆成 "..."）
  const t = (title || '').trim().replace(/[.…]{2,}\s*$/, '').trim()
  if (!t) return { brand: '', ip_name: '' }

  // 1. 优先 ×（全角乘法符）、或前后非英文字母的 x/X（避免把 BOX/EXQUISITE 里的 X 当乘号）
  //    & / ＆ 也是常见联名连接符（"哥斯拉&海雅玩具"）
  let sep = t.match(/×|(?<![A-Za-z])[xX](?![A-Za-z])|[&＆](?![A-Za-z])/)
  let sepText = sep ? sep[0] : ''

  if (!sep) {
    // 2. 无 ×，退而求其次：携手 / 联动 / 联名
    sep = t.match(/携手|联动|联名/)
    sepText = sep ? sep[0] : ''
  }

  if (!sep) {
    // 完全无分隔符：优先全局《》提取 IP（如"奖池上新：《苏丹的游戏》授权周边"）
    const book = t.match(/《([^》]{1,40})》/)
    if (book) return { brand: '', ip_name: book[1].trim() }
    const head = extractIp(t)
    // 开头是品牌 → 当品牌处理，去后半句找 IP
    if (BRAND_HINTS.has(head)) {
      const rest = t.slice(t.indexOf(head) + head.length)
      const restBook = rest.match(/《([^》]{1,40})》/)
      if (restBook) return { brand: head, ip_name: restBook[1].trim() }
      for (const w of SORTED_DICT) {
        if (!BRAND_HINTS.has(w) && rest.includes(w)) return { brand: head, ip_name: w }
      }
      return { brand: head, ip_name: '' }
    }
    return { brand: '', ip_name: head }
  }

  const idx = sep.index
  const left = t.slice(0, idx)
  const right = t.slice(idx + sepText.length)

  // 「A与B联名…」：双方都写在动词分隔符左侧时，再按 与/和 切一次
  // （"鹰角网络与ATK联名推出…" → 鹰角网络 / ATK）。词典跨度内的 与/和 不切（"光与夜之恋"）。
  if (/^(携手|联动|联名)$/.test(sepText)) {
    const m = left.match(/[与和]/)
    if (m && m.index >= 2) {
      const i = m.index
      const spanned = SORTED_DICT.some((w) => {
        const s = left.indexOf(w)
        return s >= 0 && s < i && i < s + w.length
      })
      if (!spanned) {
        const b = cleanBrand(left.slice(0, i))
        const ip2 = extractIp(left.slice(i + 1))
        if (b && ip2) return { brand: b, ip_name: ip2 }
      }
    }
  }

  let brand = cleanBrand(left)
  let ip = extractIp(right)

  // 「联名款 / 联名机 / 联名礼盒 / 联名周边」：右侧只是产品后缀，不是 IP → 清空。
  if (ip && PRODUCT_SUFFIX_RE.test(ip)) ip = ''

  // 右侧抽不到 IP（后缀词、或「A联名礼盒」这种 IP 藏在左侧）：回退到左侧词典扫一遍。
  if (!ip && left) {
    for (const w of SORTED_DICT) {
      if (!BRAND_HINTS.has(w) && left.includes(w)) {
        ip = w
        // brand 尾部残留同一个 IP（"致态影之刃零联名礼盒" / "拯救者《影之刃零》联名机"）会让 pair 退化成
        // 「IP|IP」，既与其它源的写法对不上、也会让不同品牌的同 IP 联名撞同一指纹 → 从 brand 里剥掉。
        if (brand.endsWith(w)) {
          const i = left.indexOf(w)
          let rest = left.slice(0, i) + left.slice(i + w.length)
          if (rest.endsWith('》')) rest = rest.slice(0, -1)
          if (rest.endsWith('《')) rest = rest.slice(0, -1)
          brand = cleanBrand(rest)
        }
        break
      }
    }
  }

  return { brand, ip_name: ipFromFollowingBook(title, ip) }
}

/**
 * 「必胜客联动国产二游大作《鸣潮》」这类标题：分隔符右侧开头是一段泛指修饰语，真正的 IP 在紧随其后的《》里。
 * 判据很窄——拆出来的名字在标题里必须**紧贴**书名号，才认定它只是修饰语。
 */
function ipFromFollowingBook(title, ip) {
  if (!ip) return ip
  const t = String(title || '')
  if (!t.includes(`${ip}《`)) return ip
  const m = t.slice(t.indexOf(`${ip}《`)).match(/^[^《]*《([^》]{1,40})》/)
  const book = m && m[1].trim()
  return book && !book.includes(ip) ? book : ip
}

// 纯周边上新标题（无分隔符）里，IP 名前面的部分往往就是品牌/厂牌。
// 例："怡芽面包超人营养杯面" + ip=面包超人 → brand=怡芽
// 只在 IP 名确实出现在标题中、且前面还有 2~12 个字符时才认，避免把整句当品牌。
export function inferBrandBeforeIp(title, ipName) {
  const t = (title || '').trim()
  const ip = (ipName || '').trim()
  if (!t || !ip) return ''
  const idx = t.indexOf(ip)
  if (idx <= 0) return ''
  const head = t.slice(0, idx).trim()
  if (head.length < 2 || head.length > 12) return ''
  // 前缀里含标点/口号说明不是品牌，是宣传语
  if (/[，,。！!？?；;：:｜|「」『』《》\s]/.test(head)) return ''
  return cleanBrand(head)
}

// 命令行自测：node src/split.js
if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1].replace(/\\/g, '/')}`).href) {
  const samples = [
    '喜茶 × 智力有限设计工作室画出你的「日常小表情」',
    '霸王茶姬 × CareBears 轻轻游入梦境',
    'CASETiFY × Pokémon 重现 30 周年经典旅程',
    'Sony Store × CoCo 都可 × noko noko 寻找冬日「心软的神」',
    '一加 × 《凡人修仙传》修仙界传送通道已开启！',
    '达美乐携手《我的世界》开启线下大冒险',
    '宝珀携手王者荣耀讲述 「命定之约」',
    '寿司郎联动《迷宫饭》开启美味冒险',
    '奖池上新：《苏丹的游戏》授权周边现已在线上线下同步上架',
    '4周年即将启幕！《太空杀》×《十日终焉》联动定档12月4日',
    '麦当劳 × 燕云十六声中秋「如月而至」',
    '库迪咖啡 × 火影忍者疾风传「燃」起来了！',
    'MANNER × 丝芙兰 KAYALI 解锁香调奇遇',
    '瑞幸欢迎比奇堡的居民入驻！',
    '益世界《这城有良田》×《太平年》联动的选择逻辑',
    // 2026-12-03 新增：真实采集里拆错的样本
    'DW × 小羊肖恩祝你「咩都顺利」！',
    '初音未来·未来有你2026 × 布鲁可积木人 奇迹版 闪耀登场',
    '光耀首发，英雄登场！奥特曼× Haivivi 跃然联名系列来袭',
    '假面骑士55周年 x上海交通卡 实体卡正式上线',
    '哥斯拉&海雅玩具 | EXQUISITE BASIC系列 美加基拉斯 可动手办来袭！',
    '假面骑士×麦和 荣光铸时系列腕表概念展示',
    'piapro characters xクッピーラムネ 联动浴球在唐吉坷德限定发售',
    '沪上阿姨 ×《某某》重温不一样的「开学季」',
    'piapro characters×广博｜演出开始系列首发',
    // 2026-12-06 新增：无 × 标题的动词切分 / 双方同侧样本
    '小米官宣联动原神!或推出魈主题手环定制版',
    '鹰角网络与ATK联名推出2027新春限定礼盒 售价359元含定制鼠标及键帽',
    '鹰角网络携手ATK推出2027新春联名周边套装 涵盖鼠标键帽等多样好物',
    '整合会员体系 东航与华住会开启联名合作',
    '荣耀 700 系列 × 鞠婧祎一起「投鞠所好」',
    '瑞幸和和平精英联名上线',
    '光与夜之恋联名瑞幸开启',
    // 2026-12-06 追加：联名款/联名机/联名礼盒 后缀 + 结尾省略号 + 发布动词清洗
    'CHERRY发布PIXIU80三模机械键盘联名款',
    '拯救者《影之刃零》联名机开售！魂大人机身帅爆',
    '致态影之刃零联名礼盒1179元起:内含专属定制物',
    'CHERRY XTRFY PIXIU80键盘亮相,《少女前线2:追放》莉丝贝特联名...',
  ]
  for (const s of samples) {
    console.log(JSON.stringify(splitBrandIp(s)) + '  <=  ' + s)
  }
  console.log('--- inferBrandBeforeIp ---')
  for (const [t, ip] of [
    ['怡芽面包超人营养杯面', '面包超人'],
    ['牧童面包超人童鞋', '面包超人'],
    ['卡游面包超人中性笔治愈来袭', '面包超人'],
    ['哥斯拉日历2027 现已发售！', '哥斯拉'],
  ]) {
    console.log(JSON.stringify(inferBrandBeforeIp(t, ip)) + '  <=  ' + t)
  }
}