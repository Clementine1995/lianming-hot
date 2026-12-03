// 回填脚本：用 splitBrandIp 重算 id<=82 的 brand/ip_name，生成批量 UPDATE/DELETE SQL
// 说明：id>82 是后采的正确数据，不动；id<=82 是早期 seed 的脏数据，统一重算。
import { splitBrandIp } from './split.js'
import { writeFileSync } from 'node:fs'

// [id, title]（仅 id <= 82 的脏数据批次；id 83 不存在）
const rows = [
  [1, '喜茶 × 智力有限设计工作室画出你的「日常小表情」'],
  [2, '毕生之研 × 海绵宝宝一起润唇淡纹！'],
  [3, '霸王茶姬 × CareBears 轻轻游入梦境'],
  [4, '好利来 × 史努比续写冬雪圣诞篇章！'],
  [5, '达美乐携手《我的世界》开启线下大冒险'],
  [6, '雷蛇 × Pokémon 重启像素冒险'],
  [7, 'CASETiFY × Pokémon 重现 30 周年经典旅程'],
  [8, 'Maison Kitsuné × X.kit 初次相「愈」'],
  [9, 'Sony Store × CoCo 都可 × noko noko 寻找冬日「心软的神」'],
  [10, '百事可乐 × Sting 唤能共赴《复联 5》视听盛宴'],
  [11, '茉莉奶白 × RIIZE 一起拉拉拉椅子'],
  [12, '爷爷不泡茶 × 葫芦兄弟喊你来救爷爷！'],
  [13, '一加 × 《凡人修仙传》修仙界传送通道已开启！'],
  [14, '喜茶 × 人美社把「童画」出成书了！'],
  [15, 'MANNER × 丝芙兰 KAYALI 解锁香调奇遇'],
  [16, '塔斯汀 × 丰子恺研究会一起有趣有滋味'],
  [17, 'TWOI × 北京华尔道夫呈现奶熊下午茶'],
  [18, '伊利 × 大笨狗「搭」来全不费工夫！'],
  [19, 'ROSYDOEDIAN × 诺心 Doe 点开心'],
  [20, '奈雪的茶 ×《世界之外》共赴「初雪」之约'],
  [21, 'CLOT 携手 SPOOKY 打造「百鬼夜行」潮流迷宫'],
  [22, 'MANNER × FAKEME 轻松就有型'],
  [23, '星巴克 × 陕历博「一杯盛长安」'],
  [24, 'Peets × HELLY HANSEN 一同向海而行'],
  [25, '沪上阿姨 ×《某某》重温不一样的「开学季」'],
  [26, '霸王茶姬 × CLOT「一抹入山林」'],
  [27, '麦当劳 × 燕云十六声中秋「如月而至」'],
  [28, '高洁丝 × Hellokitty「元气」新生'],
  [29, 'Salomon × Goodbai 二联定格野花绚烂'],
  [30, '瑞幸咖啡 × 海绵宝宝（比奇堡）「海盐坚果」系列'],
  [31, '库迪咖啡 × 火影忍者疾风传 黄油南瓜派系列'],
  [32, '雀巢咖啡 × 影之刃零陪你一起纵横江湖'],
  [33, '汉堡王 ×《明日方舟：终末地》「堡已就位」'],
  [34, '茶百道 ×《遗忘之海》一起探索新航线！'],
  [35, '茶话弄 ×《王者荣耀》以茶话古今'],
  [36, 'MANNER ×《无畏契约》助威巅峰对决'],
  [37, '奈雪的茶 ×《明日方舟·终末地》预备果香补给'],
  [38, '茉酸奶 × 未定事件簿开启心动时光'],
  [39, '宝珀携手王者荣耀讲述 「命定之约」'],
  [40, '海底捞 ×《金铲铲之战》「铲」出美味'],
  [41, 'QQ 飞车 × 徐良带你「重回十七岁」'],
  [42, '优衣库 ×《明日方舟：终末地》和你「定格今夏」'],
  [43, 'On 携手 Erewhon 为日常能量续航'],
  [44, 'VEJA × Marimekko 将「爆米花」印在鞋上'],
  [45, 'adidas 携手 Pharrell Williams 复刻经典水母鞋'],
  [46, 'Dr. Martens 携手 Chopova Lowena 上演朋克童话'],
  [47, 'CLOT 携手周大福用珠宝诠释「胸有成竹」'],
  [48, 'M Stand × smart 为你拓宽生活半径'],
  [49, 'adidas Originals 携手 Rick Owens 把「刀锋」穿上脚'],
  [50, 'Timberland × ALUMNI 在成都开了间「义气茶馆」'],
  [51, '寿司郎携手《JOJO 的奇妙冒险》让「命运齿轮」开始转动'],
  [52, '库迪咖啡 × 火影忍者疾风传「燃」起来了！'],
  [53, 'CROCS × 宝可梦让训练家们「穿上热爱」'],
  [54, 'NIKE ×《海贼王》踏上属于你的伟大航路！'],
  [55, '王者荣耀 × 迪迦奥特曼在峡谷发射光波'],
  [56, '茉莉奶白 ×「黑皮」小新邀你共度漂亮夏天'],
  [57, '乐高 × 海贼王在 BW「热血登陆」'],
  [58, '柠季 × 伊藤润二解锁年度最恐怖联名'],
  [59, '寿司郎联动《迷宫饭》开启美味冒险'],
  [60, '爷爷不泡茶 × 樱桃小丸子开启「Relax」模式'],
  [61, '新创华 SCLA 上海招募营销操盘手，快来加入顶流 IP 授权公司'],
  [62, 'BAPE®携手万代南梦宫打造联名高达立像'],
  [63, 'AAPE ×《樱桃小丸子》重温童年回忆'],
  [64, '沪上阿姨 ×《魔法少女小圆》见证爱与奇迹'],
  [65, '瑞幸 × 鬼灭之刃献上「无限诚意」'],
  [66, '乐乐茶 × 排球少年「扣」响味蕾'],
  [67, '小奥汀 × 伊藤润二重绽「欲望之花」'],
  [68, 'CoCo × eva 开启「橙 C 补完计划」'],
  [69, 'Tims × Nutella 带来冬日「榛心美味」'],
  [70, '必胜客联动国产二游大作《鸣潮》！限量周边活动公布'],
  [71, '4周年即将启幕！《太空杀》×《十日终焉》联动定档12月4日'],
  [72, '《韵律源点》联动《明日方舟》 9首乐曲、全新剧情'],
  [73, '异环×炫迈联名活动10月30日开启！异能爆棚，根本停不下来！'],
  [74, '《鹅鸭杀》携手趣多多，逗趣“开溜”联名礼盒10月22日全平台开售'],
  [75, '《乱涂!彩世界》联动广东粤剧院：共创新潮粤剧'],
  [76, '三国杀一将成名×猪猪侠联动上线！'],
  [77, '《心动小镇》开启首次文旅联动'],
  [78, '盗墓笔记单机化?小哥帅没边了!逆水寒联动开启'],
  [79, '心动小镇x汉堡王全国联动美味上线！邀你一起来小镇寻“堡”'],
  [80, '益世界《这城有良田》×《太平年》联动的选择逻辑'],
  [81, '奖池上新：《苏丹的游戏》授权周边现已在线上线下同步上架'],
  [82, '奖池上新：《影之刃零》正版授权周边现已上架预售'],
]

// 自动解析搞不定的特殊 case 手动指定
const OVERRIDE = {
  56: { brand: '茉莉奶白', ip_name: '蜡笔小新' },
  70: { brand: '必胜客', ip_name: '鸣潮' },
  77: { brand: '心动小镇', ip_name: '' },
}

// 误收内容，直接删除
const DELETE = [61, 78]

const q = (s) => "'" + String(s == null ? '' : s).replace(/'/g, "''") + "'"

const updates = []
const deletes = []

for (const [id, title] of rows) {
  if (DELETE.includes(id)) {
    deletes.push(id)
    continue
  }
  const r = OVERRIDE[id] || splitBrandIp(title)
  updates.push([id, r.brand || '', r.ip_name || ''])
}

// 生成批量 UPDATE SQL
const values = updates.map(([id, b, ip]) => `  (${id}, ${q(b)}, ${q(ip)})`).join(',\n')
const updateSql = `UPDATE collabs AS c SET brand = v.brand, ip_name = v.ip\nFROM (VALUES\n${values}\n) AS v(id, brand, ip)\nWHERE c.id = v.id;`

const deleteSql = deletes.length
  ? `DELETE FROM collabs WHERE id IN (${deletes.join(', ')});`
  : ''

const out = [
  '-- 回填 brand/ip_name（共 ' + updates.length + ' 条 UPDATE）',
  updateSql,
  '',
  deleteSql ? '-- 删除误收（共 ' + deletes.length + ' 条）\n' + deleteSql : '-- 无删除',
  '',
].join('\n')

writeFileSync(new URL('../data/backfill.sql', import.meta.url), out, 'utf8')
console.log(out)
console.log('\n--- 明细 ---')
for (const [id, b, ip] of updates) {
  console.log(`${id}\t${b}\t|\t${ip}`)
}
