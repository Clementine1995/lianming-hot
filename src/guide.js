// 每条攻略保留有条件、单位和时间的原句。不要把满赠门槛、加购价或价值当成售价。
const rules = [
  ['赠品', /赠品|赠送|附赠|随单赠|加赠|满赠|套餐赠|即赠|获赠|购买.{0,22}(?:赠送|即送|可得)|满\d+元赠/],
  ['获取方式', /套餐|满\d+元|加价购|加购|换购|凭.{1,15}(?:领取|兑换)|集章|(?:购买|下单).{0,22}(?:可得|即送|获赠)|购买.{0,12}联[名动].{0,12}即可获得|消费.{0,12}(?:满|赠)|扫码领取|积分兑换|储值礼赠|抽奖活动|免费获取联动|完成任务抽/],
  ['款式', /随机(?:一|款|发|送|赠|抽|获|得|角色|掉落)|盲抽|盲袋|盲盒|自选|任选|指定款|不可选|隐藏款|整套发售/],
  ['渠道', /小程序|官方(?:网站|商城|线上商店|在线商店|App|APP)|官网|天猫|京东|旗舰店|线上商城|线上店|官方店铺|堂食|外卖|线下门店|实体门店|发售渠道[：:].{1,24}(?:店|商城)/],
  ['限定', /限购|限量|仅限|限售|售完即止|送完即止|先到先得|会员专享|每人限|指定门店|地区限定|城市限定|门店限定/],
  ['门店', /主题(?:门)?店|快闪(?:店|空间)|指定门店|家.{0,6}(?:门店|旗舰店)|(?:线下|全国|开设)旗舰店|全国门店|实体门店|门店限定|应援店|限定店/],
  ['活动时间', /第[一二三四五六\d]+(?:波|弹)|\d+月\d+(?:日|[—至-]\d{1,2}日).{0,35}(?:联名活动|主推|上线|开售|发售|开卖|预售|预购|开订|上新|开启|开幕|开业|截止|开抢|门店|主题店)/],
  ['商品', /立牌|徽章|吧唧|挂件|钥匙扣|马克杯|联名杯|杯套|纸杯|保温杯|手账本|贴纸|光栅卡|透卡|小卡|明信片|毛绒|玩偶|手办|抱枕|帆布袋|手机壳|限定礼盒|联名礼盒|主题包装|联名包装|戒指|联名鼠标|联名键盘|联动服装|联动外观|上新.{0,30}(?:拿铁|布丁|鞋款|家纺|床品)|(?:联名|主打|推出|主推|包含|内含|上线|涵盖|带来).{0,30}(?:新品|饮品|茶饮|拿铁|布丁|水壶|斗篷|配饰|外套|卫衣|服饰|鞋款|球鞋|家纺|床品|腕表|手环|镜框|礼盒|皮肤|周边)/],
]

// 整篇存在撤回、猜测、权益未定时，其他段落也不能孤立使用。
const uncertain = /网传|有望|传闻|爆料|猜测|疑似|或将|预计|据传|待定|暂未|尚未|未公布|未官宣|仅供猜测|无相关|取消|更正|辟谣|不赠|不再赠|不附赠|不含赠品|无赠品|不参与赠|售罄|已结束|已下架/
const unrelated = /[？?]|…|\.{3}|点击|相关阅读|扫码关注|买家秀|预购奖励|游戏本体|游戏将于.{0,20}登陆|(?:国区|游戏)(?:标准版|豪华版)|KOL|博主|媒体礼盒|饰有|装饰|游戏本体|仅限参考|仅供参考|样品|此前|上次|去年|往年|回顾|曾经|希望|愿望|可能|有机会|猜想|应该|假如|如果|据悉.*前后/i
const action = /购买|消费|下单|买即|套餐|换购|定价|售价|发售|开售|开卖|上新|上线|推出|带来|主打|主推|包含|包括|内含|涵盖|切换为|开设|开幕|开启|开业|门店参与|附赠|可领取|可兑换|限购|限量发放|售卖|预订|预售|发放|抽奖活动|完成任务抽|登陆.{0,60}实体门店|(?:奖品内容|产品款式|联动服装)[：:]/

// 满赠正文另起一句的排除条件也要保留，尤其是平台与不可使用日期。
const exclusion = /(?:订单|渠道|平台|门店|地区)不(?:适用|参与)|(?:不能|不可)使用(?:该|指定)?优惠券/
// 只对同一句里的明确商品标价。价目表以完整款名区分不同角色，保留含税说明。
const money = /[¥￥$]?\d+(?:[,，]\d{3})*(?:\.\d+)?(?:美|港|日|欧)?元|[¥￥$]\d+(?:,\d{3})*(?:\.\d+)?/g
const pricedItem = /礼盒|套餐|手柄|戒指|挂件|挂饰|徽章|水壶|保温瓶|饭盒|立牌|球鞋|耳机|鼠标|键盘|马克杯|手机壳|冰箱贴|钥匙扣|吊坠|挂毯|整套产品|软胶|荧光棒|挂绳|发箍|毛巾|文件夹|生写照片|T恤|擦手巾|贴纸/g
function pricedProduct(before, after) {
  if (/^(?:单杯|双杯)套餐$/.test(before) && /^起?(?:$|[，,])/.test(after)) return before
  const overseas = before.match(/(联名(?:鞋款|球鞋|腕表|手柄|耳机)[A-Za-z0-9-]{1,28})将于\d+月\d+日(?:全球同步)?发售[，,]海外定价$/)
  if (overseas) return overseas[1]
  if (/(?:购买|下单)$/.test(before) && /^(?:联名|单杯|双杯)套餐/.test(after)) return '套餐'
  if ((!before || /[，,：:]$/.test(before)) && /^(?:单杯|双杯)套餐/.test(after)) return '套餐'
  const listed = before.match(/^([^|｜]{2,56})[|｜]各?$/)
  if (listed && /^(?:[（(]不?含税[）)])?$/.test(after) && listed[1].match(pricedItem)) return listed[1]
  const name = before.match(/^(.+?)[，,]?(?:单款)?(?:售价|定价)(?:为|[:：])?$/)?.[1]
  if (!name) return
  const products = name.match(pricedItem) || []
  const product = products.at(-1)
  if (product && (name.endsWith(product) || (products.length === 1 && name.startsWith(product) && /[，,]售价/.test(before) &&
      /^(?:在|以|采用)/.test(name.slice(product.length)) && !/另|其他|其余|搭配|另售/.test(name)))) return product
}

export function extractGuide(item, body = '', type = '') {
  // 与扩展表导入的证据要求一致，不能以采集时间代替报道日。
  if (!/^https?:\/\/[^\s]+$/.test(item.url) || !URL.canParse(item.url) ||
      !/^\d{4}-\d\d-\d\d$/.test(item.date) || !Number.isFinite(Date.parse(item.date)) ||
      !new Date(item.date).toISOString().startsWith(item.date)) return []
  // 盘点文只准使用自己的小节。其余只读指定正文，不使用标题、搜索摘要或合并前的旧报道。
  const digest = type === 'digest'
  const raw = digest ? item.snippet : body
  if (!raw || uncertain.test(raw.replace(/\s/g, ''))) return []
  const facts = []
  const seen = new Set()
  const prices = new Set()
  for (const line of raw.split(/[。；;\n]/)) {
    const text = line.replace(/\s+/g, ' ').trim()
    const key = text.replace(/\s/g, '')
    if (key.length < 5 || text.length > 180 || unrelated.test(key) || seen.has(key)) continue
    const fields = rules.filter(([, re]) => re.test(key)).map(([field]) => field)
    const restricted = exclusion.test(key)
    if (restricted && !fields.includes('限定')) fields.push('限定')
    const amounts = key.match(money) || []
    if (amounts.length) {
      if (amounts.length !== 1) continue
      const [before, after] = key.split(amounts[0])
      // 门槛、加购和换购只作领取条件，不作售价。
      if ((/(?:满|加价|加购)$/.test(before) && /^.{0,24}(?:赠|换购|获取|获得|入手|随机得|参与抽选)/.test(after)) || /^换购/.test(after)) {
        if (!fields.includes('获取方式')) fields.push('获取方式')
      } else {
        const product = pricedProduct(before, after)
        if (!product) continue
        if (prices.has(product) || /满减|加价|加购|换购|券后|折扣|原价|价值|二手|转售|代购|预估|约合/.test(key)) return []
        prices.add(product)
        fields.unshift('价格')
        if (!fields.includes('商品')) fields.push('商品')
      }
    } else if (!restricted && !action.test(key)) continue
    if (!fields.length || (fields.length === 1 && fields[0] === '获取方式' && !/购买|下单|绑定|兑换|换购|赠|领取|开售|加购|加价|包含|积分|参与抽选/.test(key))) continue
    seen.add(key)
    facts.push({ fields, text, source: digest ? '摘要' : '正文', url: item.url, date: item.date })
  }
  return facts
}


