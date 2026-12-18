import assert from 'node:assert/strict'
import { extractGuide } from '../src/guide.js'
import { buyingGuide,guideLabel } from '../guide/info.js'

const item = { url: 'https://example.org/issue#d2', date: '2026-12-14' }
const read = snippet => extractGuide({ ...item, snippet }, '', 'digest')
const fields = snippet => read(snippet).flatMap(f => f.fields)
const restricted = '注意： 奥特曼门店限定商品，不在圆谷商店线上店售卖'
const product = { status:{timeline:[]}, facts:read('发售渠道：官方在线商店。' + restricted + '。挂件售价50元。立牌售价60元') }
for (const note of [undefined, {有什么:'纪念挂件'}]) {
  const rows = new Map(buyingGuide({...product,note}))
  assert.equal(rows.get('限定'), restricted)
  assert.equal(rows.get('单品价'), '挂件售价50元')
}
assert.deepEqual(buyingGuide({...product,pending:true}), [])
const platform = '活动面向官网及指定门店，第三方外卖平台订单不适用'
const excluded = '12月24日和25日不能使用该优惠券，部分门店不参与'
const limits = new Map(buyingGuide({...product, facts:read(platform + '。消费满1500日元，即可获赠明信片。赠品按门店库存限量发放，文件夹图案不可选；' + excluded)}))
assert.equal(limits.get('去哪找'),platform)
assert.equal(limits.get('限定'),excluded)
assert.ok(fields('双杯套餐29.9元起，赠联名杯套').includes('价格'))
assert.equal(guideLabel(read('双杯套餐29.9元起，赠联名杯套')[0]),'套餐起价')
assert.equal(guideLabel(read('联名贴纸售价10元，购套餐即赠明信片')[0]),'单品价')
assert.equal(guideLabel(read('单杯套餐售价19元')[0]),'套餐价')
const tiers=read('第一波单杯套餐售价19元，赠贴纸。第一波双杯套餐售价35元，赠挂件。第二波双杯套餐售价39元，赠徽章。')
assert.equal(tiers.filter(f=>f.fields.includes('价格')).length,3)
assert.equal(buyingGuide({...product,facts:tiers}).length,3)
assert.deepEqual(read('第一波双杯套餐售价29元。第一波双杯套餐售价39元。'),[])
assert.equal(guideLabel(read('购买指定饮品，加价购9.9元可得限定挂件')[0]),'加价购')
assert.ok(!fields('购买指定饮品，加价购9.9元可得限定挂件').includes('赠品'))
assert.equal(guideLabel(read('单笔满88元可兑换限定明信片')[0]),'兑换')
assert.equal(guideLabel(read('凭购物小票加9元可换购杯套')[0]),'加价购')
assert.equal(guideLabel(read('单笔满2杯赠徽章1枚，款式随机')[0]),'满赠')
assert.ok(fields('徽章售价税込550円').includes('价格'))
assert.ok(!fields('赠送的挂件售价59元').includes('价格'))
assert.ok(!fields('官方公布售价待定，双杯套餐售价39元').includes('价格'))
assert.equal(guideLabel(read('官方小程序预约抽选，中奖后购买限量礼盒')[0]),'抽选')
assert.ok(fields('指定款可自选，每单限购两件').includes('款式'))
assert.ok(!fields('购买指定饮品可得限定徽章').includes('商品'))
assert.ok(!fields('双杯套餐满29.9元赠联名杯套').includes('价格'))
assert.ok(fields('联名鞋款 XA PRO 3D 将于12月11日全球同步发售，海外定价160美元，中国市场渠道以官方信息为准').includes('价格'))
const coco = '12月5—18日 ×《战双帕弥什》联名，主推莓莓双响炮与雪域鲜芋青稞牛奶，双杯套餐赠光栅卡、亚克力摇摇乐。'
for (const label of ['活动时间', '商品', '赠品', '获取方式']) assert.ok(fields(coco).includes(label), label)
const first = '第一波（12月14日）推出五款联名杯、磁吸立牌'
const second = '第二波（12月21日前后）切换为贴纸和四款可动挂件'
assert.deepEqual(read(first + '；' + second).map(x => x.text), [first, second])
const shops = read('郑州与杭州同步开设主题店。全国28家旗舰店推出手账本礼盒、马克杯等限定周边。')
assert.equal(shops.length, 2)
assert.ok(shops.every(x => x.fields.includes('门店') && x.url === item.url))
const conditions = '仅限会员在官方小程序购买39.9元双杯套餐，随机赠送小卡一张，不可自选'
assert.ok(['价格','渠道','限定','款式','赠品','获取方式'].every(k => fields(conditions).includes(k)))
assert.equal(read(conditions)[0].text, conditions)
assert.ok(fields('联名礼盒售价359元起').includes('价格'))
assert.ok(!fields('满99元赠送立牌').includes('价格'))
assert.ok(!fields('加价66元换购限定玩具').includes('价格'))
assert.ok(!fields('周边均绑定指定双杯套餐').includes('赠品'))
assert.ok(!fields('推出联名立牌，售价暂未公布').includes('价格'))
assert.deepEqual(read('游戏将于10月29日登陆PS5与PC平台，国区标准版定价268元。'), [])
assert.deepEqual(read('售价为159.99美元，约1050元人民币。官网：点击前往>>>'), [])
assert.ok(fields('手柄售价为159.99美元').includes('价格'))
assert.ok(fields('凭小票加价66元换购玩具').includes('获取方式'))
for (const text of [
  '消费者任意购买餐品并加价 66 元，即可获得其中一款',
  '需购买指定版本手机并加价269元获取',
  '集齐贴纸即可39元换购旋转徽章奖牌',
  '消费满59元，即随机得明信片1张！',
  '通过日本官网或官方App单笔消费满1500日元（含税），并使用指定优惠券，即可获赠透明文件夹与明信片各一份',
]) {
  const [fact] = read(text)
  assert.equal(fact?.text, text)
  assert.ok(fact.fields.includes('获取方式') && !fact.fields.includes('价格'), text)
}
const shop = '在旗舰店下单指定产品，即可获赠限定周边'
for (const label of ['渠道', '获取方式', '赠品']) assert.ok(fields(shop).includes(label), label)
assert.ok(!fields('购买渠道：天猫官方旗舰店').includes('门店'))
const restriction = '注意：奥特曼门店限定商品，不在圆谷商店线上店售卖'
assert.equal(read(restriction)[0].text, restriction)
for (const label of ['限定', '渠道', '门店']) assert.ok(fields(restriction).includes(label), label)
assert.ok(fields('系列现已登陆伦敦实体门店').includes('门店'))
assert.ok(fields('消费满59元，即随机得明信片1张！').includes('款式'))
assert.deepEqual(read('以1晶核购买投资凭证，即可获得原晶、养成道具与时装奖励'), [])
assert.deepEqual(read('暴蒙上新｜灰度构界系列 新品来啦！'), [])
assert.ok(fields('发售渠道：官方在线商店、日本国内部分门店').includes('渠道'))
assert.ok(fields('产品款式：12普通款+1隐藏款，每端9个').includes('款式'))
assert.ok(fields('奖品内容：桌游、抱枕、毛绒、平面周边等').includes('商品'))
for (const text of [
  '据悉，整套产品售价 499 元，目前已正式开售',
  '购买 99 元联名套餐，还能获得两款游戏道具及一款随机角色橡皮',
  '保温瓶采用双层真空隔热结构，可保温 20 小时，售价 50 欧元',
  '亚克力钥匙扣 布奇｜990日元（含税）',
  '金属挂饰，售价188元',
]) {
  const [fact] = extractGuide(item, text)
  assert.ok(fact?.fields.includes('价格') && fact.fields.includes('商品'), text)
  assert.deepEqual(fact, { ...item, text, source: '正文', fields: fact.fields })
}
const variants = '▪欧布奥特曼 小玩偶挂件｜1,200 日元（含税）\n▪红凯 小玩偶挂件｜1300 日元（含税）'
assert.equal(read(variants).filter(f => f.fields.includes('价格')).length, 2)
assert.deepEqual(read(variants + '\n▪红凯 小玩偶挂件｜1500日元（含税）'), [])
for (const text of ['售价：3,520日元（含税）','游戏本体｜268元','单款随机：550 日元（含税）｜全套：7150 日元（含税）',
  '售价为159.99美元，约1050元人民币','手柄券后售价99元','挂件｜价值699元','购买满99元联名套餐赠小卡',
  '加价购39元双杯套餐','礼盒售价99元，另售199元','礼盒原价199元，折扣售价99元',
  '消费超过39元双杯套餐可得小卡','手柄在本周上架，游戏盘售价166元']) {
  assert.ok(!fields(text).includes('价格'), text)
}
for (const invalid of [{ date: null }, { date: '' }, { date: '2026-02-30' }, { date: '昨天' },
  { url: '' }, { url: 'https://' }, { url: 'javascript:alert()' }]) {
  assert.deepEqual(extractGuide({ ...item, ...invalid }, '金属挂饰，售价188元'), [])
}
assert.ok(!fields('不赠送卡片，仅限付费购买').includes('赠品'))
assert.deepEqual(extractGuide({...item, title:'礼盒售价359元', snippet:'购买套餐赠立牌'}, '', 'search'), [])
assert.deepEqual(read('联名礼盒售价359元。联名礼盒售价399元。'), [])
assert.deepEqual(read('网传以下套餐。购买双杯套餐赠立牌。'), [])
assert.deepEqual(read('购买联名套餐赠徽章。更正：本次不赠送徽章。'), [])
for (const s of ['具体产品暂未公布', '网传双杯套餐赠小卡', '联名礼盒疑似售价99元',
  '双方暂未公布此次联名的主题门店或套餐', '品牌为 KOL 准备的礼盒附赠手套',
  '图片为样品拍摄，仅限参考', '10月29日发布联名视频', '预计联名礼盒售价99元',
  '该款配有银色徽章装饰', '去年购买套餐赠贴纸', '已取消双杯套餐赠品',
  '累计销售额突破300万元', '价值99元的大奖', '你希望赠送哪款立牌？', '联名礼盒售价99元...']) {
  assert.deepEqual(read(s), [], s)
}
assert.equal(read('联名礼盒售价359元。联名礼盒售价359元。').length, 1)
// 不用已知品牌或 IP 词典。价格、门槛、赠物与抽选的含义不同。
for (const [text,yes,no] of [
  ['购买指定饮品2杯，即赠随机徽章1枚，每人限领1次',['赠品','款式','限定','获取方式'],['商品','价格']],
  ['单笔实付满88元，赠明信片一张，可任选',['赠品','获取方式','款式'],['价格','商品']],
  ['凭收银小票加价购19元换购帆布袋',['获取方式'],['价格','赠品']],
  ['凭订单号到店兑换限定贴纸，每单限兑1次',['限定','获取方式'],['价格']],
  ['官方小程序购买指定双杯套餐，赠联名挂件（四选一）',['渠道','商品','款式','赠品'],['价格']],
  ['消费满2000日元可参与抽选，中奖者获得亚克力立牌',['获取方式'],['价格','赠品']],
  ['单杯套餐售价19.9元起，另加5元换购联名杯套',['价格','获取方式'],['赠品']],
  ['单人套餐售价29元起，随单赠贴纸',['价格','商品','赠品'],[]],
  ['帆布袋单价89港元，门店每人限购2件',['价格','限定'],[]],
  ['兑换码有效期至2027年1月1日，每个账号限兑换一次',['获取方式','限定'],['价格']],
  ['发售渠道：上海、广州指定店铺及品牌官网',['渠道','门店'],[]],
  ['预订渠道：官方线上商城，仅支持日本境内配送',['渠道','限定'],[]],
  ['随机亚克力挂件 全16款｜单550/全套8800日元（含税）',['商品','价格','款式'],[]],
  ['套餐提供外带与配送两种价格：M尺寸分别为2980日元、3480日元，L尺寸分别为4080日元、4800日元',['商品','价格','渠道'],[]],
]) {
  const got=fields(text)
  for(const k of yes) assert.ok(got.includes(k),text+' 应有 '+k)
  for(const k of no) assert.ok(!got.includes(k),text+' 不应有 '+k)
}
assert.equal(read('推出联名贴纸。具体售价暂未公布。').length,1)
const local=read('联名贴纸售价10元。上海中山路店的贴纸已售罄。')
assert.equal(local.length,2)
assert.deepEqual(local[1].fields,['限定'])
assert.deepEqual(read('联名贴纸售价10元。联名商品已全部售罄。'),[])
assert.ok(fields('购买指定手机可免费选限定礼盒').includes('赠品'))
assert.ok(!fields('购买指定手机可免费选限定礼盒').includes('商品'))
assert.ok(!fields('首发赠品挂件售价0元，价值99元').includes('价格'))
assert.ok(!fields('全款预付订金59元，满额参加抽选').includes('价格'))
assert.deepEqual(read('联名套餐售价39元。该活动已撤回。'),[])
assert.deepEqual(read('联名套餐售价39元。原定活动延期。'),[])
assert.deepEqual(read('暂无发售计划。指定套餐赠立牌'),[])
console.log('商品攻略：套餐、价格、门店、波次、出处、否决与去重通过')
