import test from 'node:test'
import assert from 'node:assert/strict'
import {brandProof} from './brand-proof.mjs'
import {planAdmissions} from './admission.mjs'

// 离线虚构样本，不请求账号或文章。
const account={id:'1234567890',name:'灯塔玩具官方',cert:'北京灯塔玩具有限公司',brand:'灯塔玩具',role:'brand'}
const date='2026-12-20',checkedAt=date+'T02:00:00Z',now=Date.parse(checkedAt)
const quote='灯塔玩具 × 《星屿邮局》联名手办在上海门店正式发售'
const doc={sourceId:'brand-posts',accountId:account.id,accountName:account.name,cert:account.cert,
  title:'灯塔玩具 × 星屿邮局 联名手办上市',url:'https://www.sina.cn/news/detail/1234567890123456.html',
  date,checkedAt,public:true,body:quote+'。欢迎到店体验！'}
const proof=patch=>brandProof({...doc,...patch},account,now)
const reject=result=>{assert.ok(result.reason);assert.equal(result.official,undefined)}

test('品牌同句官宣原引直接通过既有准入，未知新作品不依赖名单，不推断日期',()=>{
  const result=proof({})
  assert.equal(result.official?.quote,quote)
  assert.equal(result.ip_name,'星屿邮局')
  assert.equal(result.brand,account.brand)
  assert.equal(result.region,'cn')
  const before={local:true,readAt:checkedAt,items:[],details:[],detailsAvailable:true}
  const proposed=[{...result,title:doc.title,url:doc.url,pub_date:date,source:'品牌动态',category:'toy'}]
  const plan=planAdmissions(before,{batch:date+'-brand',items:[doc],proposed},now)
  assert.equal(plan.items.length,1)
  assert.equal(plan.items[0].base.start_date,null)
  const authorized='灯塔玩具获得《星屿邮局》正版授权，联名盲盒在日本门店开售'
  assert.equal(proof({body:authorized}).region,'overseas')
  assert.equal(proof({body:'灯塔玩具与星屿邮局联名推出手办，在中国大陆门店发售。'}).ip_name,'星屿邮局')
  const authorizedOnly='星屿邮局官方正版授权的灯塔玩具系列暖手宝在上海门店正式上线'
  assert.equal(proof({title:'暖手宝上新',body:authorizedOnly}).official?.quote,authorizedOnly)
  assert.match(proof({title:'暖手宝上新',body:authorizedOnly.replace('在上海门店','')}).reason,/市场/)
  reject(proof({title:'暖手宝上新',body:authorizedOnly.replace('正式上线','未上线')}))
})

test('A13 · 反向标题「IP × 品牌」同样提取双方，角色互联不误判',()=>{
  // 品牌在后：EXO 在前、灯塔玩具在后，仍提取出双方。
  const reverse=proof({title:'EXO × 灯塔玩具 联名手办上市',body:'EXO × 灯塔玩具联名手办在上海门店正式发售。'})
  assert.equal(reverse.ip_name,'EXO')
  assert.equal(reverse.brand,account.brand)
  assert.equal(reverse.official?.quote,'EXO × 灯塔玩具联名手办在上海门店正式发售')
  // 品牌在前照常。
  const forward=proof({title:'灯塔玩具 × EXO 联名手办上市',body:'灯塔玩具 × 《EXO》联名手办在上海门店正式发售。'})
  assert.equal(forward.ip_name,'EXO')
  // 两个非品牌角色互联，不因品牌出现在别处而误判。
  reject(proof({body:'小星 × 小月联名手办在上海门店发售。灯塔玩具。'}))
})

test('A14 · 认证主体与品牌不对应或非数字 ID 不签发，与核验结论一致',()=>{
  // 认证主体与品牌不对应（无关公司名称）→ 不签发。
  reject(brandProof(doc,{...account,cert:'无关印刷有限公司'},now))
  // 非数字 ID → verifyAccount 失败 → 不签发。
  reject(brandProof(doc,{...account,id:'bad'},now))
  // 认证非公司全名或官方标识（个人博主）→ 不签发。
  reject(brandProof(doc,{...account,cert:'个人博主'},now))
})

test('14 天内正常，15 天旧稿仅正文线索待核，不因文本匹配放行',()=>{
  const upcoming='灯塔玩具 × 《星屿邮局》联名手办将于2026年12月21日在上海门店正式发售'
  // 14 天：正常提取官宣。
  assert.equal(proof({date:'2026-12-06',body:upcoming}).official?.quote,upcoming)
  // 15 天：即使正文有未来开售节点（文本匹配），也保留待核，不 auto-official。
  const day15=proof({date:'2026-12-05',body:upcoming})
  assert.equal(day15.official,undefined)
  assert.match(day15.reason,/待核/)
  // 15 天无未来节点：同样待核。
  assert.match(proof({date:'2026-12-05'}).reason,/待核/)
})

test('来源、自报认证、渠道账号、缺失正文、过期及日期异常均不签发',()=>{
  for(const role of ['lead','channel',undefined]) reject(brandProof(doc,{...account,role},now))
  for(const patch of [{sourceId:'other'},{accountId:'0'},{accountName:'另一账号'},{cert:''},
    {url:doc.url.replace('.cn/','.cn.invalid/')},{url:doc.url+'?x=1'},{public:false},{truncated:true},
    {title:'灯塔玩具 × 月光物语 联名手办发售'},
    {snippet:true},{date:'2026-11-01'},{date:'2026-12-21'},{checkedAt:'2026-12-19T02:00:00Z'},
    {body:''},{withdrawn:true},{conflict:true},{dateConflict:true},{unavailable:true}]) reject(proof(patch))
})

test('普通新品、角色互联、抽奖、待定、无市场和不同场次不能拼成官宣',()=>{
  assert.match(proof({body:'星屿邮局系列手办今日开售。库存可能变化。'}).reason,/同句/)
  assert.match(proof({body:quote+'。该合作可能有变。'}).reason,/不确定/)
  for(const body of ['灯塔玩具推出全新手办在上海门店正式发售。',
    '灯塔玩具推出《星屿邮局》系列手办在上海门店正式发售。',
    '灯塔玩具推出小星 × 小月联名盲盒在上海门店发售。',
    '小星 × 小月联名盲盒在上海门店发售。灯塔玩具。',
    '灯塔玩具 × 《星屿邮局》联名手办正式发售。上海门店另有活动。',
    quote.replace('上海门店','线上'),quote.replace('上海门店','国内包邮'),
    quote.replace('星屿邮局','上海邮局').replace('在上海门店',''),
    quote.replace('星屿邮局','神秘品牌'),quote.replace('手办','游戏内皮肤'),
    quote.replace('发售','展出'),quote+'。'+quote.replace('星屿邮局','月光物语'),
    ...['粉丝自制','转发抽奖','疑似联名','尚未官宣','消息不属实','发售待定','去年回顾','已售罄','活动已结束','活动截至12月1日',
      '仅限非卖品','国内门店不参与','日本门店开售','活动时间12月1日至12月3日',
      '2025年12月已发售','抽签领取'].map(s=>quote+'。'+s)]) reject(proof({body}))
})

test('A16 · 无商品官宣与跨句共证可建基础预告，第二弹保留波次不误拒',()=>{
  // 无商品：仅官宣合作 + 活动地点，无商品/价格/日期 → 建基础预告（IP 正确）。
  const preview=proof({title:'灯塔玩具 × 《星屿邮局》正式官宣联名合作',body:'灯塔玩具 × 《星屿邮局》正式官宣联名合作，本次联名活动在上海门店举办。'})
  assert.equal(preview.ip_name,'星屿邮局')
  assert.equal(preview.region,'cn')
  // 跨句：官宣与商品/市场分布在不同句 → 同场两句共证。
  const cross=proof({title:'灯塔玩具 × 《星屿邮局》正式官宣联名合作',body:'灯塔玩具 × 《星屿邮局》正式官宣联名合作。联名手办在上海门店正式发售。'})
  assert.equal(cross.ip_name,'星屿邮局')
  assert.equal(cross.region,'cn')
  // 跨句：双方+商品在前、动作+市场在后。
  const split=proof({body:'灯塔玩具 × 《星屿邮局》联名手办。上海门店开售。'})
  assert.equal(split.ip_name,'星屿邮局')
  assert.equal(split.region,'cn')
  // 第二弹：独立波次，不再报时效/波次复核，提取 wave 供 A13 分场。
  const wave2=proof({body:quote+'。属于星河企划第二弹。'})
  assert.equal(wave2.ip_name,'星屿邮局')
  assert.equal(wave2.wave,'第二弹')
  assert.equal(wave2.theme,'星河企划')
  const wave1=proof({body:quote+'。属于星河企划第一弹。'})
  assert.equal(wave1.wave,'第一弹')
  assert.equal(wave1.theme,'星河企划')
})
