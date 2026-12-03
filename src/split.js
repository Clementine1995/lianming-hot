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
  '蛋仔派对', '第五人格', '恋与深空', '第五人格', '剑来', '赛尔号', 'QQ飞车', 'QQ 飞车',
  '这城有良田', '韵律源点', '乱涂!彩世界', '乱涂！彩世界', '心动小镇', '太空杀', '十日终焉', '太平年',
  '苏丹的游戏', '盗墓笔记', '逆水寒', '终末地', '复联',
  // 动漫
  '新世纪福音战士', '名侦探柯南', '魔法少女小圆', '樱桃小丸子', '虹猫蓝兔七侠传', '迪迦奥特曼',
  '排球少年', '鬼灭之刃', '伊藤润二', '海贼王', '火影忍者', '间谍过家家', '蜡笔小新',
  '一人之下', '非人哉', '时光代理人', '天官赐福', '狐妖小红娘', '夏目友人帐', '进击的巨人',
  '无敌掌门狗', '葫芦兄弟', '小新', '柯南', 'EVA', 'eva', 'JOJO',
  // 潮玩卡通
  'HelloKitty', 'Hellokitty', 'CareBears', 'Line Friends', 'Pop Mart', '海绵宝宝', '比奇堡',
  '三丽鸥', '宝可梦', 'Pokémon', '皮卡丘', '史努比', 'Snoopy', '迪士尼', 'Disney', 'Labubu',
  '泡泡玛特', 'Molly', '线条小狗', '小王子', '天线宝宝', '帕恰狗', '库洛米', '美乐蒂', '大耳狗',
  '布丁狗', '小黄人', '熊本熊', '大笨狗', '浪浪山', '米奇', 'Mickey', 'Pingu',
  // other 类（品牌 / 机构 / 明星 / 艺术家）
  '智力有限设计工作室', '丰子恺研究会', '北京华尔道夫', '万代南梦宫', '广东粤剧院',
  'Pharrell Williams', 'Chopova Lowena', 'Keith Haring', 'HELLY HANSEN', 'Rick Owens',
  'CoCo 都可', 'noko noko', '丝芙兰', '陕历博', '周大福', '人美社', '徐良', '炫迈',
  '趣多多', '汉堡王', '绝区零', 'ATK', 'Margiela', 'Nutella', 'Erewhon', 'Marimekko',
  'SPOOKY', 'FAKEME', 'Goodbai', 'ALUMNI', 'RIIZE', 'Sting', 'smart', 'X.kit', '诺心',
  '猪猪侠',
]

// 按长度降序，保证最长匹配优先（"火影忍者疾风传" 优先于 "火影忍者"）
const SORTED_DICT = [...new Set(IP_DICT)].sort((a, b) => b.length - a.length)

// 中文 IP 名后接的描述引导词（动词/助词），用于兜底切分
const STOP_RE = /画出|呈现|打造|推出|开启|一起|共赴|共同|携手|联动|联名|合作|重现|解锁|定格|讲述|重绽|探寻|寻找|预热|宣布|官宣|上新|限定|活动|礼盒|礼包|开售|预售|上线|来袭|登场|主题|系列|同款|正式|欢迎|请来|邀你|陪你|为你|与你|带你|喊你|二联|跨界|首发|全新|新品|续写|诠释|打造|把|将|为|和|与|让|带|邀|献|喊|请|陪|在|用|「|『|（|\(|：|:|，|,|。|！|!|？|\?/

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

  // 4. 中文兜底：连续中文串，切到第一个描述引导词/标点之前
  const stop = t.search(STOP_RE)
  const head = stop >= 0 ? t.slice(0, stop) : t
  const cn = head.match(/^[\u4e00-\u9fa5]{1,16}/)
  return cn ? cn[0].trim() : head.trim()
}

// 清洗 brand（去掉修饰前缀 / 提取《》内主体）
function cleanBrand(b) {
  const t = (b || '').trim()
  if (!t) return ''
  // brand 含《...》时优先取书名号内（如"益世界《这城有良田》"→"这城有良田"）
  const books = [...t.matchAll(/《([^》]{1,40})》/g)]
  if (books.length) return books[books.length - 1][1].trim()
  // 去掉末尾分隔词残留（按"词"匹配，避免字符类误删"联名/成名"里的单字）
  return t.replace(/(?:携手|联动|联名|\s)+$/g, '').trim()
}

// 主入口：拆分标题 → { brand, ip_name }
export function splitBrandIp(title) {
  const t = (title || '').trim()
  if (!t) return { brand: '', ip_name: '' }

  // 1. 优先 ×（全角乘法符）、或前后非英文字母的 x/X（避免把 BOX/EXQUISITE 里的 X 当乘号）
  let sep = t.match(/×|(?<![A-Za-z])[xX](?![A-Za-z])/)
  let sepText = sep ? sep[0] : ''

  if (!sep) {
    // 2. 无 ×，退而求其次：携手 / 联动 / 联名
    sep = t.match(/携手|联动|联名/)
    sepText = sep ? sep[0] : ''
  }

  if (!sep) {
    // 完全无分隔符：优先全局《》提取 IP（如"奖池上新：《苏丹的游戏》授权周边"），否则只提 IP、brand 留空
    const book = t.match(/《([^》]{1,40})》/)
    if (book) return { brand: '', ip_name: book[1].trim() }
    return { brand: '', ip_name: extractIp(t) }
  }

  const idx = sep.index
  const brand = cleanBrand(t.slice(0, idx))
  const right = t.slice(idx + sepText.length)
  const ip = extractIp(right)

  return { brand, ip_name: ip }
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
  ]
  for (const s of samples) {
    console.log(JSON.stringify(splitBrandIp(s)) + '  <=  ' + s)
  }
}
