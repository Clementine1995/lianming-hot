// 只用于离线计分。每项要求同一条带标签的原文证据同时命中所有词，售价另核精确金额。
export const cases = [
  ['卡匠 × 初音未来', 'https://www.scla.com.cn/Cn/Index/pageView/catid/18/id/4754/ip/16.html', [
    ['单品价', '45元', '/个'], ['套餐价', '405元', '/端', '9个不重复'],
    ['款式', '12普通款', '1隐藏款', '全款共13个'], ['时间', '预售', '9月30日', '10月31日'],
  ]],
  ['怪兽学 × 哥斯拉', 'https://www.scla.com.cn/Cn/Index/pageView/catid/18/id/4688/ip/31.html', [
    ['单品价', '2600RMB'], ['限制', '限量', '35体'],
    ['抽选', '抽选', 'www.kaijugaku.com'], ['时间|抽选', '抽选时间', '09.22', '09.24'],
  ]],
  ['JOKU 哥莫拉', 'https://www.scla.com.cn/Cn/Index/pageView/catid/18/id/4802/ip/18.html', [
    ['单品价', '14100日元', '含税'], ['渠道|限制', '圆谷线上商店', '仅支持日本境内配送'],
    ['时间', '预定时间', '10月19日', '11月27日'],
  ]],
  ['Xbox × 漫威', 'https://www.gamersky.com/news/202612/2265891.shtml', [
    ['抽选', 'Instagram', '关注', '转发', '话题标签', '12月31日'],
    ['单品价', '159.99美元', '手柄'],
  ]],
  ['Peets × HELLY HANSEN', 'https://socialbeta.com/campaign/28626', [
    ['商品', '冰箱贴', '地垫', '保温杯'], ['抽选', '小程序', '消费', '抽取联名礼盒'],
  ]],
  ['吉考斯 × 影之刃零', 'https://www.gamersky.com/news/202610/2236074.shtml', [
    ['渠道|时间', '天猫旗舰店','10月29日10:00'], ['商品', '衬衫', '卫衣', '斜挎包'],
  ]],
  ['华为 × 流浪地球3', 'https://www.gamersky.com/news/202612/2263906.shtml', []],
  ['沪上阿姨 × 某某', 'https://socialbeta.com/campaign/28551', [
    ['商品|时间|赠品', '9月21日', '单杯套餐', '联名透卡'],
    ['商品|时间|赠品', '9月28日', '定格仲夏', '光栅吧唧'],
    ['赠品|限制', '主题店', '校服卡套', '9月28日', '双杯周边套餐'],
    ['款式|商品', '六杯', '任选'],
  ]],
  ['炫迈 × 异环', 'https://shouyou.gamersky.com/news/202610/2235480.shtml', [
    ['渠道|商品', '套餐A', '）*3', '10:00', '天猫'],
    ['渠道|商品', '套餐B', '）*2', '10:00', '京东'],
    ['渠道|商品', '套餐C', '）*4', '17:00', '抖音'],
  ]],
  ['霸王茶姬 × 爱心小熊', 'https://socialbeta.com/campaign/29117', [
    ['赠品', '指定轻因系列饮品套餐', '获赠'], ['加价购', '加价购', '零钱包', '毛绒小本'],
    ['限制|商品|渠道', '部分门店', '冰箱贴套餐'],
  ]],
  // 已为原规则开发使用过的压力样本，单列。
  ['必胜客日本 × 鸣潮', 'https://www.gamersky.com/news/202611/2255344.shtml', [
    ['赠品', '1500日元', '指定优惠券', '文件夹', '明信片'], ['限制|赠品', '24日和25日', '不能使用'],
    ['抽选', '2000日元', '抽选', '50名'], ['限制|渠道', '第三方外卖平台订单不适用'],
    ['兑换|限制', '2027年5月31日', '限兑换一次'],
    ['套餐价', '2980日元', 'M尺寸', '外带'], ['套餐价', '3480日元', 'M尺寸', '配送'],
    ['套餐价', '4080日元', 'L尺寸', '外带'], ['套餐价', '4800日元', 'L尺寸', '配送'],
  ], '回归'],
]

const categories = { 单品价:'价格', 套餐价:'价格', 起售价:'价格', 时间:'活动时间', 限制:'限定', 抽选:'获取方式', 兑换:'获取方式', 加价购:'获取方式', 渠道:'渠道|门店' }
const norm = s => s.replace(/\s/g, '')
export function hits(checks, facts, baseline = false) {
  return checks.map(([tags, ...terms]) => facts.some(f => {
    const accepted = tags.split('|').some(t => baseline
      ? (categories[t] || t).split('|').some(k => f.fields.includes(k))
      : t === f.type)
    if (!accepted || (!baseline && f.type.endsWith('价') && norm(f.amount) !== terms[0])) return false
    const text = norm(baseline ? f.text : f.evidence.join('\n'))
    return terms.every(s => text.includes(s))
  }))
}
