import assert from 'node:assert/strict'
import { extractGuide } from '../src/guide.js'

const item = { url: 'https://example.org/issue#d2', date: '2026-12-14' }
const read = snippet => extractGuide({ ...item, snippet }, '', 'digest')
const fields = snippet => read(snippet).flatMap(f => f.fields)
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
console.log('商品攻略：套餐、价格、门店、波次、出处、否决与去重通过')
