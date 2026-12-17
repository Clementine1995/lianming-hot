import fs from 'node:fs'

const base = JSON.parse(fs.readFileSync(new URL('./_base.json', import.meta.url), 'utf8'))

const TRACK = { food: 'tea', game: 'game', anime: 'anime', toy: 'toy', culture: 'culture', fashion: 'fashion', life: 'life', beauty: 'beauty', other: 'life' }

// 人工撰写的一句话摘要 + 参与方式。价格/限量/渠道全部来自已抓取的原文，未写的留 null。
const E = {
  0: { sum: 'M Stand 联名英国老牌 Barbour，把腊肠犬印上杯身与宠物围巾。', gate: '门店购', price: null, waves: [], ch: ['M Stand 门店'] },
  1: { sum: 'Off&Relax 携手敦煌文创，洗护礼盒做成「吉羊如意」新年款。', gate: '直接买', price: null, waves: [], ch: ['线上旗舰店'] },
  2: { sum: 'B&C 与 Hunter Boots 出联名雨靴，甜点配色。', gate: '直接买', price: null, waves: [], ch: ['线上'] },
  4: { sum: '洛天依 × OPPO Reno17 惊喜盒子，购机赠联名周边。', gate: '购机赠', price: null, waves: [], ch: ['OPPO 渠道'] },
  5: { sum: 'vivo S70 系列 × 光遇定制礼盒，12 月 14 日发布。', gate: '未公布', price: null, start: '2026-12-14', waves: [{ from: '2026-12-14', item: 'S70 光遇定制礼盒', gate: '未公布', price: null, channel: 'vivo 渠道' }], ch: ['vivo 渠道'] },
  6: { sum: '爷爷不泡茶联名《以闪亮之名》，鲜果茶换装主题杯与贴纸。', gate: '套餐赠', price: null, waves: [], ch: ['爷爷不泡茶门店'] },
  7: { sum: '全家便利店 × Fantasticman，把门店做成灵感便利店。', gate: '门店购', price: null, waves: [], ch: ['全家门店'] },
  8: {
    sum: '麦当劳 × EVA：炸鸡桶、薯条盒、可乐杯三款变形玩具，加 66 元得一款。',
    gate: '加价购', price: 66, start: '2026-12-02',
    waves: [
      { from: '2026-12-02', item: 'EVA 变形玩具（初号机炸鸡桶 / 2 号机薯条盒 / 零号机可乐杯，三选一）', gate: '加价购', price: 66, note: '任意购买餐品后加价', channel: '全国门店' },
      { from: '2026-12-02', to: '2026-12-08', item: '镭射徽章套组 + 联名杯套', gate: '套餐赠', price: null, channel: '全国门店' },
      { from: '2026-12-09', item: '镭射票套组 + 联名杯套（第二波替换）', gate: '套餐赠', price: null, channel: '全国门店' },
      { from: '2026-12-02', item: '限量联名礼盒：3 款变形玩具 + 5 款角色徽章 + 5 款镭射票 + 礼盒限定亚克力立牌套组', gate: '抽选', price: null, limit: '限量 500 份', channel: '抽选' },
      { from: '2026-12-02', item: '主题门店福利：主题小票 + 限定明信片', gate: '到店领', price: null, limit: '全国 21 家主题店（上海唯一一家在静安大悦城）', channel: '主题门店' },
    ],
    ch: ['全国门店', '主题门店'], stores: 21,
  },
  10: { sum: '蜜雪冰城 ×《盗墓笔记》，12 月 1 日起主题杯与周边。', gate: '未公布', price: null, start: '2026-12-01', waves: [], ch: ['蜜雪冰城门店'] },
  11: { sum: '星巴克 × 宝可梦，12 月 1 日起联名杯与周边。', gate: '未公布', price: null, start: '2026-12-01', waves: [], ch: ['星巴克门店'] },
  12: {
    sum: '霸王茶姬 ×《逆水寒》手游：游戏里攒茶帖兑好茶券，28 家主题门店。',
    gate: '任务兑', price: 0.01, start: '2026-12-04',
    waves: [
      { from: '2026-11-27', item: '游戏内任务攒「茶帖」，兑换好茶券', gate: '任务兑', price: null, limit: '共 419 万张，其中 365 张 0.01 元券', channel: '逆水寒手游' },
      { from: '2026-12-04', item: '饮品端兑换开启', gate: '券兑换', price: 0.01, channel: '28 家主题门店' },
    ],
    ch: ['逆水寒手游', '主题门店'], stores: 28,
  },
  13: { sum: '库迪咖啡 × 蓝精灵，联名饮品与杯套周边。', gate: '未公布', price: null, waves: [], ch: ['库迪门店'] },
  17: { sum: 'CoCo 都可 ×《战双帕弥什》，主题杯与角色周边。', gate: '未公布', price: null, waves: [], ch: ['CoCo 门店'] },
  18: { sum: '瑞幸 × 原神「桑多涅冬日茶会」，12 月 14 日起联名饮品与周边。', gate: '未公布', price: null, start: '2026-12-14', waves: [], ch: ['瑞幸门店'] },
  19: { sum: 'MANNER × 韩国设计师品牌 Woo Youngmi，杯身与纸袋换装。', gate: '门店购', price: null, waves: [], ch: ['MANNER 门店'] },
  21: { sum: '《守望先锋》官宣联动《猪猪侠》，游戏内内容。', gate: '游戏内', price: null, buyable: false, waves: [], ch: ['游戏内'] },
  23: { sum: '致态 ×《影之刃零》联名礼盒，1179 元起，含定制固态与周边。', gate: '直接买', price: 1179, waves: [{ from: '2026-12-05', item: 'TiPlus9100 固态硬盘 + 联名定制配件礼盒', gate: '直接买', price: 1179, note: '1179 元起', channel: '线上' }], ch: ['线上旗舰店'] },
  24: { sum: 'SHAKE SHACK × 泡泡玛特 Nyota：五周联名，按周上新挂饰。', gate: '套餐赠', price: null, start: '2026-12-01', waves: [{ from: '2026-12-01', item: '限定餐品 + 按周上新的 Nyota 挂饰（共五周）', gate: '套餐赠', price: null, channel: 'SHAKE SHACK 门店' }], ch: ['SHAKE SHACK 门店'] },
  26: { sum: '荣耀 700 系列 × 鞠婧祎，「投鞠所好」定制礼盒。', gate: '购机赠', price: null, waves: [], ch: ['荣耀渠道'] },
  27: { sum: '《原神》联动小米，定制版产品将至，日期未公布。', gate: '未公布', price: null, waves: [], ch: ['小米渠道'] },
  30: { sum: '鹰角网络 × ATK 2027 新春限定礼盒，359 元含定制鼠标及周边。', gate: '预售', price: 359, waves: [{ from: '2026-12-04', item: '2027 新春限定礼盒（定制鼠标 + 周边）', gate: '预售', price: 359, channel: '线上' }], ch: ['线上'] },
  33: { sum: 'DW × 小羊肖恩，「咩都顺利」新年表盘与表带。', gate: '直接买', price: null, waves: [], ch: ['DW 渠道'] },
  34: { sum: 'CASETiFY × 哈利波特节日系列，手机壳与配件。', gate: '直接买', price: null, waves: [], ch: ['CASETiFY 官网'] },
  36: { sum: '周大福 × CLOT 联名金饰上新，克价回落到 1077 元。', gate: '直接买', price: 1077, waves: [{ from: '2026-12-03', item: 'CLOT 联名金饰（按克计价）', gate: '直接买', price: 1077, note: '克价，非整件价', channel: '周大福门店' }], ch: ['周大福门店'] },
  37: { sum: '盖世小鸡 × 绝区零联动手柄，玩家向外设。', gate: '直接买', price: null, waves: [], ch: ['线上'] },
  38: { sum: 'Tims × Nutella 冬日「榛心美味」，榛果风味饮品与甜点。', gate: '门店购', price: null, waves: [], ch: ['Tims 门店'] },
  40: { sum: '喜茶 × 智力有限设计工作室，把「日常小表情」画上杯子。', gate: '套餐赠', price: null, waves: [], ch: ['喜茶门店'] },
  41: { sum: '毕生之研 × 海绵宝宝，联名润唇膏与淡纹礼盒。', gate: '直接买', price: null, waves: [], ch: ['线上旗舰店'] },
  42: { sum: '《无期迷途》官宣联动《三体》，游戏内角色内容。', gate: '游戏内', price: null, buyable: false, waves: [], ch: ['游戏内'] },
}

// 腾讯新闻《一周联名事件》2026-11-30 期，已抓取原文逐条核对。
const QQ = 'https://news.qq.com/rain/a/20261130A08MME00'
const weekly = [
  {
    brand: '霸王茶姬', ip: 'Care Bears 爱心小熊', cat: 'toy', track: 'tea', region: 'cn',
    title: '霸王茶姬 × Care Bears「轻因·游梦星河」全国上新',
    sum: '葡萄黑枸杞轻因茶，星星月亮云朵印上杯身；贴纸冰箱贴随套餐赠，零钱包毛绒本加价购。',
    date: '2026-11-27', start: '2026-11-27', end: null,
    gate: '套餐赠', price: 16.9,
    waves: [
      { from: '2026-11-27', item: '「轻因·游梦星河」葡萄黑枸杞饮品 + 主题杯', gate: '门店购', price: null, channel: '全国门店' },
      { from: '2026-11-27', item: '滴胶贴纸 + 金属冰箱贴盲袋', gate: '套餐赠', price: null, channel: '全国门店' },
      { from: '2026-11-27', item: 'Care Bears 零钱包', gate: '加价购', price: 21.9, channel: '全国门店' },
      { from: '2026-11-27', item: 'Care Bears 毛绒小本', gate: '加价购', price: 16.9, channel: '全国门店' },
      { from: '2026-11-27', item: 'gelato 门店限定贴纸 + 眼罩', gate: '套餐赠', price: null, channel: 'gelato 门店' },
      { from: '2026-11-27', item: '0.01 元兑换券', gate: '抽选', price: 0.01, limit: '抽一万份', channel: '主题门店' },
    ],
    ch: ['全国门店', 'gelato 门店', '主题门店'], stores: null, note: '官方对咖啡因降幅有两处口径（70% / 15% 以上），可落地口径为「轻因＝咖啡因低于 100mg 每杯」，检测方梅里埃检测技术（上海）。',
  },
  { brand: '肯德基', ip: '樱桃小丸子', cat: 'anime', track: 'food', region: 'cn', title: '肯德基 × 樱桃小丸子', sum: '11 月 27 日同日发车，套餐与周边细节官方尚未列全。', date: '2026-11-27', start: '2026-11-27', gate: '未公布', price: null, waves: [], ch: ['肯德基门店'] },
  { brand: '好利来', ip: '史努比', cat: 'toy', track: 'food', region: 'cn', title: '好利来 × 史努比', sum: '烘焙联名，11 月 27 日上新。', date: '2026-11-27', start: '2026-11-27', gate: '未公布', price: null, waves: [], ch: ['好利来门店'] },
  { brand: 'DQ', ip: '美乐蒂', cat: 'toy', track: 'food', region: 'cn', title: 'DQ × 美乐蒂', sum: '冰淇淋联名，11 月 27 日上新。', date: '2026-11-27', start: '2026-11-27', gate: '未公布', price: null, waves: [], ch: ['DQ 门店'] },
  { brand: '华莱士', ip: '鹅鸭杀', cat: 'game', track: 'food', region: 'cn', title: '华莱士 × 鹅鸭杀', sum: '快餐 × 社交推理游戏，11 月 27 日上新。', date: '2026-11-27', start: '2026-11-27', gate: '未公布', price: null, waves: [], ch: ['华莱士门店'] },
  {
    brand: 'Supreme', ip: 'The North Face', cat: 'fashion', track: 'fashion', region: 'overseas',
    title: 'Supreme × The North Face「Bones」骨骼系列',
    sum: '时隔约两年再合作，肋骨手臂骨腿骨放大到羽绒服、冲锋衣与长裤上。',
    date: '2026-11-27', start: '2026-11-27', gate: '直接买', price: null,
    waves: [
      { from: '2026-11-27', item: 'Nuptse 羽绒服 / Mountain 冲锋衣 / 长裤', gate: '直接买', price: null, channel: '美国官网先行' },
      { from: '2026-11-28', item: '同系列亚洲发售', gate: '直接买', price: null, channel: '亚洲渠道' },
    ],
    ch: ['Supreme 官网', '亚洲渠道'],
  },
  {
    brand: 'HOKA', ip: 'WTAPS', cat: 'fashion', track: 'fashion', region: 'overseas',
    title: 'HOKA × WTAPS 首次从鞋扩到配件',
    sum: 'SPEEDGOAT TS 联名越野鞋 1399 元，水袋背心 1599 元，越野帽 349 元。',
    date: '2026-11-27', start: '2026-11-27', gate: '直接买', price: 349,
    waves: [
      { from: '2026-11-27', item: 'SPEEDGOAT TS 联名越野鞋', gate: '直接买', price: 1399, channel: '微信小程序 / 抖音旗舰店' },
      { from: '2026-11-27', item: '联名水袋背心', gate: '直接买', price: 1599, channel: '微信小程序 / 抖音旗舰店' },
      { from: '2026-11-27', item: '联名越野帽', gate: '直接买', price: 349, channel: '微信小程序 / 抖音旗舰店' },
    ],
    ch: ['微信小程序', '抖音旗舰店'],
  },
  {
    brand: '第五人格', ip: '雪孩子（上美影）', cat: 'anime', track: 'game', region: 'cn',
    title: '第五人格 × 上美影《雪孩子》联动第二弹',
    sum: '26 号守卫「雪孩子」时装做任务免费领，活动开到 12 月 9 日。',
    date: '2026-11-26', start: '2026-11-26', end: '2026-12-09', gate: '游戏内', price: 0, buyable: false,
    waves: [{ from: '2026-11-26', to: '2026-12-09', item: '26 号守卫「雪孩子」时装', gate: '免费领', price: 0, note: '做任务即得', channel: '游戏内' }],
    ch: ['游戏内'],
  },
  {
    kind: 'popup', brand: '', ip: '吉伊卡哇', cat: 'toy', track: 'toy', region: 'cn',
    title: '吉伊卡哇「诊所」主题快闪 · 上海百联 ZX',
    sum: '11 月 27 日开门，展到 2027 年 1 月 7 日。头两天要预约，29 日起免预约直接进。',
    date: '2026-11-27', start: '2026-11-27', end: '2027-01-07', gate: '预约', price: null,
    waves: [
      { from: '2026-11-27', to: '2026-11-28', item: '入场需预约，一人一码一证', gate: '预约', price: null, channel: '上海百联 ZX' },
      { from: '2026-11-29', to: '2027-01-07', item: '免预约直接进', gate: '到店', price: null, channel: '上海百联 ZX' },
      { from: '2026-11-27', item: '现场商品目录与定价', gate: '未公布', price: null, note: '官方尚未放出，已有代购收定金——先看价再掏钱', channel: '现场' },
    ],
    ch: ['上海百联 ZX'], cities: ['上海'],
  },
  {
    brand: '瑞幸咖啡', ip: '（周边未定）', cat: 'life', track: 'tea', region: 'cn',
    title: '瑞幸 11 月 30 日波次：保温杯与鼠标垫走储值任务',
    sum: '社区爆料称不随咖啡送、需储值任务，官方页尚未确认。',
    date: '2026-11-30', start: '2026-11-30', gate: '储值任务', price: null, verified: '待核',
    waves: [{ from: '2026-11-30', item: '保温杯 / 鼠标垫', gate: '储值任务', price: null, note: '据社区爆料，具体以官方页为准', channel: '瑞幸门店' }],
    ch: ['瑞幸门店'],
  },
]

const out = []
// 源数据里两条实体拆分错误，按原文纠正（原文：洛天依联名好礼OPPO Reno17 / vivo S70系列联名光遇）
const FIX = { 4: { brand: 'OPPO', ip: '洛天依' }, 5: { brand: 'vivo', ip: '光遇' } }

const PICK = [0, 1, 2, 4, 5, 6, 7, 8, 10, 11, 12, 13, 17, 18, 19, 21, 23, 24, 26, 27, 30, 33, 34, 36, 37, 38, 40, 41, 42]
base.forEach((r, i) => {
  const e = E[PICK[i]] || {}
  const fx = FIX[PICK[i]] || {}
  out.push({
    id: 'r' + i,
    brand: fx.brand || r.brand, ip: fx.ip || r.ip_name, title: r.title,
    sum: e.sum || r.title,
    date: r.date, start: e.start || r.start_date || null, end: e.end || r.end_date || null,
    cat: r.category, track: TRACK[r.category] || 'life', region: r.region,
    source: r.source, url: r.url, image: r.image_url || null,
    gate: e.gate || '未公布', price: e.price ?? null,
    waves: e.waves || [], ch: e.ch || [], cities: [], stores: e.stores || null,
    buyable: e.buyable === false ? false : true,
    verified: '原文明写', kind: 'collab', note: e.note || null,
  })
})
weekly.forEach((w, i) => {
  out.push({
    id: 'w' + i, brand: w.brand, ip: w.ip, title: w.title, sum: w.sum,
    date: w.date, start: w.start || null, end: w.end || null,
    cat: w.cat, track: w.track, region: w.region,
    source: '腾讯新闻·一周联名事件', url: QQ, image: null,
    gate: w.gate, price: w.price ?? null, waves: w.waves || [], ch: w.ch || [],
    cities: w.cities || [], stores: w.stores || null,
    buyable: w.buyable === false ? false : true,
    verified: w.verified || '盘点文核对', kind: w.kind || 'collab', note: w.note || null,
  })
})

fs.writeFileSync(new URL('./data.js', import.meta.url), 'window.LM_DATA = ' + JSON.stringify(out, null, 1) + ';\n')
console.log('records', out.length, 'buyable', out.filter(x => x.buyable).length, 'withWaves', out.filter(x => x.waves.length).length)