const scenes = [
  ['茶饮咖啡', /茶饮|咖啡|瑞幸|茶百道|肯悦|蜜雪冰城|喜茶|霸王茶姬|茉莉奶白|沪上阿姨|爷爷不泡茶|奈雪|茶话弄|星巴克|挪瓦|M Stand|MANNER|Peets|CoCo\s*都可|Tims|下午茶/i],
  ['谷子周边', /周边|立牌|吧唧|徽章|挂件|小卡|透卡|光栅卡|收藏卡|一番赏|抽赏|卡游|明信片|贴纸|CD BOX|广博|bilibiliGoods/i],
  ['潮玩毛绒', /手办|盲盒|盲袋|扭蛋|毛绒|积木|模型|拼装|玩偶|玩具|陀螺|布鲁可|灵动创想|奥特绒绒|怪兽学|迷你车|奥特名鉴/],
  ['穿搭配饰', /服饰|夹克|连衣裙|腕表|鞋|包袋|婚戒|珠宝|手串|发夹|周大福|Salomon|Miu Miu|Barbour|\bDW\b|Marimekko|安踏|CLOT|Graniph/i],
  ['美妆个护', /美妆|洗发|沐浴|护肤|润唇|洁面|身体乳|洗手|香氛|修护油霜|丝芙兰|舒客|Off&Relax/i],
  ['数码装备', /数码|手机|硬盘|键盘|键帽|鼠标|手柄|雷蛇|音箱|播放器|数据线|CASETiFY|小米|一加|拯救者|荣耀 700|OPPO|vivo|致态/i],
  ['美食零食', /麦当劳|汉堡王|必胜客|餐品|餐饮|寿司郎|海底捞|达美乐|生煎|好利来|炫迈|趣多多|塔斯汀|蛋糕|杯面|百事可乐|Shake Shack|B&C|DQ /i],
  ['快闪主题店', /主题店|主题门店|快闪|应援店|主题房间|灵感便利店/],
  ['生活好物', /日历|手账|手帐|伞面|行李箱|马克杯|中性笔|交通卡|拼图|体温计|书礼盒|电吉他|KACO/i]
]

const guideFields = new Set(['商品','价格','赠品','获取方式','渠道','门店','活动时间','款式','限定'])

export const stampImages = ['box','high-five','leap','look-back','play','sleep','sprint','stretch']
  .map(pose => 'mascot-poses/courier-' + pose + '.png')
let remaining = [], lastStamp
// 每轮随机抽完八种姿势。换轮时避免连续两次相同。
export function drawStamp() {
  if (!remaining.length) remaining = [...stampImages]
  const options = remaining.filter(path => path !== lastStamp)
  lastStamp = options[Math.floor(Math.random() * options.length)]
  remaining.splice(remaining.indexOf(lastStamp), 1)
  return lastStamp
}

// 兼容已入库的「联动内容上线」误拆，保留报道标题，不生成虚假的关注对象。
export const placeholderIp = value => /^(?:内容|联动内容|联名内容)$/.test(value)

// 盘点中的每个 #dN 都是独立原文，其他报道不得用搜索摘要填充。
export function validGuideFact(item, f) {
  return !!f && f.url === item.url && /^https?:\/\//i.test(f.url) && URL.canParse(f.url) &&
    f.source === (/#d\d+$/.test(item.url) ? '摘要' : '正文') &&
    f.date === (item.date || item.pub_date) && /^\d{4}-\d\d-\d\d$/.test(f.date) &&
    Number.isFinite(Date.parse(f.date)) && new Date(f.date).toISOString().startsWith(f.date) &&
    typeof f.text === 'string' && f.text.replace(/\s/g,'').length >= 5 && f.text.length <= 180 &&
    Array.isArray(f.fields) && f.fields.length > 0 && f.fields.every(k => guideFields.has(k))
}

export function info(item) {
  const facts = Array.isArray(item.guide) ? item.guide.filter(f=>validGuideFact(item,f)) : []
  const short = facts.find(f => f.text.length <= 24 && f.text !== item.title)
  const highlight = short?.text || item.product || ''
  const text = [item.title, item.product, ...facts.map(f=>f.text)].join(' ')
  const categories = scenes.filter(([, re]) => re.test(text)).map(([name]) => name)
  if (!categories.length && item.category === 'game' && /联动|剧情|玩法/.test(item.title)) categories.push('游戏联动')
  if (!categories.length) categories.push('其他')
  return { categories, highlight, facts }
}

// 同一句只出现一次。已列通用渠道时，仍需显示另起一行的门店限制。
export function buyingGuide(x) {
  if (x.pending) return []
  const rows = new Map(Object.entries(x.note || {}))
  if (!x.note && x.product) rows.set('有什么', x.product)
  const labels = {价格:'价格',赠品:'赠品',获取方式:'怎么拿',渠道:'去哪找',限定:'限定',门店:'去哪找',活动时间:'时间',商品:'有什么',款式:'款式'}
  for (const fact of x.facts) {
    const key = Object.keys(labels).find(k => fact.fields.includes(k))
    const label = fact.fields.includes('限定') && (x.note || (key==='渠道' && rows.has('去哪找'))) ? '限定' : labels[key]
    if (!label || rows.has(label) || (label==='时间' && x.status.timeline.length)) continue
    if (x.note && !['价格','限定'].includes(label)) continue
    if (![...rows.values()].includes(fact.text)) rows.set(label,fact.text)
  }
  if (x.note) return [...rows]
  return ['有什么','价格','赠品','怎么拿','去哪找','限定','时间','款式'].filter(k=>rows.has(k)).map(k=>[k,rows.get(k)])
}

export function cardCaption(x) {
  if (x.caption) return x.caption
  const uncertain = /[?？…]|\.\.\.|传闻|网传|或将|疑似|据传|爆料|尚未官宣/
  if (x.pending || uncertain.test(x.title)) return ''
  const compact = s => s.replace(/[\s《》]/g,'').toLowerCase()
  const names = [x.brand,x.ip_name].filter(Boolean).map(compact)
  const clean = s => s && s.length <= 20 && !uncertain.test(s) && compact(s)!==compact(x.title)
    && !names.some(name=>compact(s).includes(name))
  const fact = x.facts?.find(f=>f.text===x.highlight)
  if (clean(x.highlight) && (!fact || fact.fields.some(v=>['商品','赠品','款式'].includes(v)))) return x.highlight
  if (clean(x.product)) return x.product

  // 仅在标题开头能对上联名双方时，摘取后面的商品短句。
  const [left,right,extra] = x.title.replace(/[《》]/g,'').split(/\s*×\s*/)
  if (right && !extra && names.length===2 && names.includes(compact(left))) {
    const second = names[0]===compact(left) ? x.ip_name : x.brand
    if (right.startsWith(second)) {
      const tail = right.slice(second.length).replace(/^[\s|｜]+/,'').replace(/[!！~～]+$/,'')
      if (clean(tail) && /系列首发|盒|背包|手办|鞋款|周边|手表|套餐|配件|挂件|茶饮|毛绒|耳机|手串|装扮|玩偶/.test(tail)) return tail
    }
  }
  const scope = x.status?.next?.scope
  return scope && scope.length<=26 && !compact(x.title).includes(compact(scope)) && scope!=='授权方标题明示' ? scope : ''
}

// 分享只使用云端主键。原始地址中的管理、预览和其他私有参数不外传。
export function detailLink(href, cloudId) {
  if (!Number.isSafeInteger(cloudId) || cloudId < 1) return ''
  const page = new URL(href)
  const link = new URL(page.pathname, page.origin)
  const code = page.searchParams.get('sharecode')
  if (code) link.searchParams.set('sharecode', code)
  link.searchParams.set('id', cloudId)
  return link.href
}

// 旧收藏按云 ID 保存。仅标记已映射的 ID，避免用户移出心愿单后被重复导入。
export function importFavorites(state, legacy, items) {
  if (!Array.isArray(legacy?.favs)) return false
  const urls = new Map(items.filter(x=>x.cloudId).map(x=>[String(x.cloudId),x.url]))
  const ids = legacy.favs.map(String)
  const order = Array.isArray(legacy.favOrder) ? legacy.favOrder.map(String).filter(id=>ids.includes(id)) : []
  const imported = new Set(state.importedFavs || [])
  const initial = imported.size
  for (const id of [...order,...ids]) {
    const url = urls.get(id)
    if (!url || imported.has(id)) continue
    imported.add(id)
    if (!state.want.includes(url) && !state.got.includes(url)) state.want.push(url)
  }
  if (imported.size === initial) return false
  state.importedFavs = [...imported]
  return true
}
