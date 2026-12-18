// split.js —— 从联名标题里拆分 brand（品牌）和 ip_name（IP 名）
// 说明：词表只用于「给已采集的标题切分 brand/ip」，不决定采集范围（采集是事件驱动）。
// 用途：collect.js 采集后打标 + 回填历史脏数据。与定时自动化 prompt 里的解析规则保持一致。
//
// 词表在 dicts.js：IP_NAMES（纯 IP）/ BRAND_NAMES（纯品牌）/ BOTH（角色不明）。
// 方向判定（B1，2026-12-09）：不再「左边当品牌、右边当 IP」硬猜，而是两边分别查表——
// 左侧命中 IP 表且右侧命中品牌表（角色冲突）就调换方向；其余情况（都未知 / 都是 IP /
// 都是品牌 / 角色不明）一律保持旧约定，避免把 IP×IP、品牌×品牌拆错。

import {
  ENTITY_DICT,
  roleOf,
  isBrandName,
  canonicalIp,
  canonicalBrand,
  ipVariants,
} from './dicts.js'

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
  //    词表是 IP + 品牌的合并表（ENTITY_DICT）：这一步只管「切出实体名」，方向由 resolveDirection 查表定
  for (const w of ENTITY_DICT) {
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
  // 中文串只是描述语、后面紧跟拉丁专名时取专名（"韩国设计师品牌Woo Youngmi" → "Woo Youngmi"，
  // 而不是"韩国设计师品牌"）。判据复用既有的 DESCRIPTIVE_RE 结构规则，不是往黑名单加词。
  if (cn && DESCRIPTIVE_RE.test(cn[0])) {
    const rest = t.slice(cn[0].length).trim()
    const lat = rest.match(/^[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ0-9·&'’.\-®™]*(?:\s+[A-Za-zÀ-ÿ0-9·&'’.\-®™]+)*/)
    if (lat) return lat[0].trim().replace(/\s+\d+$/, '').trim()
  }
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
  // 去掉末尾括号限定语（"霸王茶姬（新加坡）" → "霸王茶姬"）：括号里是地区/渠道限定，不是品牌名
  // 的一部分；留着会让同一品牌在不同地区的联名对不上指纹（地区由 region 字段表达）。
  t = t.replace(/[（(][^）)]{0,12}[）)]\s*$/, '').trim()
  // 拉丁与中文之间的空格不是词边界（"CoCo 都可" → "CoCo都可"、"Tims 天好" → "Tims天好"）。
  // 中文不用空格分词，这类空格只是排版残留，留着会让跨源指纹对不上。纯拉丁品牌（M Stand）不受影响。
  t = t
    .replace(/([A-Za-z0-9])\s+(?=[\u4e00-\u9fa5])/g, '$1')
    .replace(/([\u4e00-\u9fa5])\s+(?=[A-Za-z0-9])/g, '$1')
    .trim()
  // 去掉副标题 / 周年 / 年份尾巴
  t = t.replace(BRAND_TAIL_RE, '').trim()
  // 去掉末尾分隔词/官宣动词残留（按"词"匹配，避免字符类误删"联名/成名"里的单字）
  return t.replace(/(?:携手|联动|联名|官宣|宣布|预热|推出|开启|合作|\s)+$/g, '').trim()
}

// 无分隔符标题里，开头往往是品牌而不是 IP（"瑞幸欢迎比奇堡的居民入驻！"）。
// 命中品牌表（isBrandName）就把开头当品牌，再去后半句找 IP。
// 以前这里是一张 58 条的 BRAND_HINTS 小表，现在统一查 dicts.js 的品牌表（口径一致、不会再漏品牌）。

// 主入口：拆分标题 → { brand, ip_name }
// 「联名款 / 联名机 / 联名礼盒」这类只是产品后缀，不是 IP 名
export const PRODUCT_SUFFIX_RE = /^(款|新款|机|礼盒|礼包|周边|内容|系列|单品|套餐|同款|新品|上新|限定|版本|套装|款型|发售|开售|上市)$/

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
    return { brand: b, ip_name: canonicalIp(book.trim()), ok: true }
  }
  return { brand, ip_name, ok: false }
}

/**
 * 方向校正（查表，不猜）：左侧命中 IP 表、右侧命中品牌表 → 标题把 IP 写在了左边，调换。
 * 只有「角色冲突」这一种确凿证据才换：
 *   - 只有一侧在表里（另一侧未知）→ 不换（另一侧可能只是没收进词表的 IP / 品牌，换了反而错）；
 *   - 两侧都是 IP（IP×IP）或都是品牌（品牌×品牌）→ 不换，保持「左品牌 / 右 IP」的旧约定；
 *   - 任一侧角色不明（both，如工作室 / 版权方）→ 不换。
 */
function resolveDirection(brand, ip) {
  if (!brand || !ip || brand === ip) return { brand, ip }
  if (roleOf(brand) === 'ip' && roleOf(ip) === 'brand') return { brand: ip, ip: brand }
  return { brand, ip }
}

/** 收尾：先补「紧贴书名号」的 IP 修正，再做方向查表 */
function finish(brand, ip, title) {
  const d = resolveDirection(brand, ipFromFollowingBook(title, ip))
  return { brand: d.brand, ip_name: d.ip }
}

function splitRaw(title) {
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
    // 开头是品牌（查品牌表）→ 当品牌处理，去后半句找 IP
    if (isBrandName(head)) {
      const rest = t.slice(t.indexOf(head) + head.length)
      const restBook = rest.match(/《([^》]{1,40})》/)
      if (restBook) return { brand: head, ip_name: restBook[1].trim() }
      for (const w of ENTITY_DICT) {
        if (!isBrandName(w) && rest.includes(w)) return { brand: head, ip_name: w }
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
      const spanned = ENTITY_DICT.some((w) => {
        const s = left.indexOf(w)
        return s >= 0 && s < i && i < s + w.length
      })
      if (!spanned) {
        const b = cleanBrand(left.slice(0, i))
        const ip2 = extractIp(left.slice(i + 1))
        if (b && ip2) return finish(b, ip2, title)
      }
    }
  }

  let brand = cleanBrand(left)
  let ip = extractIp(right)

  // 「联名款 / 联名机 / 联名礼盒 / 联名周边」：右侧只是产品后缀，不是 IP → 清空。
  if (ip && PRODUCT_SUFFIX_RE.test(ip)) ip = ''

  // 右侧抽不到 IP（后缀词、或「A联名礼盒」这种 IP 藏在左侧）：回退到左侧词典扫一遍。
  if (!ip && left) {
    for (const w of ENTITY_DICT) {
      if (!isBrandName(w) && left.includes(w)) {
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

  return finish(brand, ip, title)
}

/**
 * 主入口：拆分标题 → { brand, ip_name }
 * 拆完统一做别名归一（柯南 → 名侦探柯南、EVA → 新世纪福音战士、POP MART → 泡泡玛特…），
 * 这样跨源指纹、IP 图谱、品牌榜看到的都是同一个写法。
 */
export function splitBrandIp(title) {
  const r = splitRaw(title)
  return { brand: canonicalBrand(r.brand), ip_name: canonicalIp(r.ip_name) }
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
// 只在 IP 名（或它的缩写别名）确实出现在标题中、且前面还有 2~12 个字符时才认，避免把整句当品牌。
export function inferBrandBeforeIp(title, ipName) {
  const t = (title || '').trim()
  const ip = (ipName || '').trim()
  if (!t || !ip) return ''
  // 频道 IP 可能是规范名而标题写的是缩写（ip=名侦探柯南、标题写「柯南」）→ 按全部写法找位置
  let idx = -1
  for (const v of ipVariants(ip)) {
    const i = t.indexOf(v)
    if (i > 0 && (idx < 0 || i < idx)) idx = i
  }
  if (idx <= 0) return ''
  const head = t.slice(0, idx).trim()
  if (head.length < 2 || head.length > 12) return ''
  // 前缀里含标点/口号说明不是品牌，是宣传语
  if (/[，,。！!？?；;：:｜|「」『』《》\s]/.test(head)) return ''
  return canonicalBrand(cleanBrand(head))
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
