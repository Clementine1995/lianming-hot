// discovery 源（关键词搜索型信源）的正文确证。
//
// 为什么需要：SocialBeta / 新创华 / 游研社这类信源整站就是联名/授权内容，标题带联名词基本可信；
// 游民星空搜索、360 资讯搜索是「按关键词搜全网」，命中「联名」二字的绝大多数不是品牌合作
// （联名信、联名要求、UP 主晒联名、总监称正谈联动……）。这些噪声是语义层面的，
// 靠往标题黑名单里加词永远补不完，所以改成「抓原文，验证这篇文章是不是官方合作公告」。
//
// 三道硬门槛 + 一道计分项（全部看正文，不看标题措辞）：
//   1. IP 锚点：拆出来的 IP 名（或标题里的《》名）出现在正文 —— 证明文章讲的是这个 IP 的合作，
//      而不是顺带提了一句「联名」。
//   2. 商业语境：「联名/联动/合作/携手/跨界」附近有发售/开售/上线/推出/预售/限定/礼盒/周边…
//      这类商业动作词 —— 「合作公告」与「请愿/文书/评论」的分界。
//   3. 否决：请愿文书语境（联名信/联名要求/请愿…，标题正文都查）与未定语境
//      （传闻/疑似/神似/正谈…，只查正文 —— 官方公告里顺带提一句「此前爆料」不该被否）。
//   4. 官方措辞（只计分、不拦截）：同一处附近有官宣/宣布/将于/正式/官方/公布…。媒体稿常写成
//      「携手 XX 带来线下主题店活动」，没有官宣字样但确实是真合作；fixtures 里 9 条噪声没有一条
//      是靠这一道单独拦下的，硬卡只会误杀（2026-12-08 实测救回 3 条真联名）。
// 品牌锚点同样只计分：媒体常把品牌写成别名（标题「耐克」正文「Nike」）。
//
// 改这里的规则后跑 `npm test`（test/fixtures.json 有正反例），别凭感觉调。
import { DESCRIPTIVE_RE } from './split.js'
import { ipVariants, brandVariants } from './dicts.js'

const COLLAB_WORD_RE = /联名|联动|合作|携手|跨界|联合推出/g

const COMMERCE_RE =
  /发售|开售|开订|预订|预售|上线|推出|上新|首发|亮相|限定|礼盒|礼包|周边|套餐|系列|活动|款|上市|开启|登场/

const OFFICIAL_RE = /官宣|宣布|正式|将于|即将|官方|定档|公布|公开|首发|揭晓|开启|上线|发售|开售|预售|推出|开订|接受预订/

// 「联名」当文书/请愿用：联名信、联名要求、联名呼吁、联名抗议、联名请愿、联名签名…
const PETITION_RE =
  /联名(信|要求|呼吁|抗议|请愿|签名|上书|声明|协议|合同|函|书|倡议|举报|投诉|维权|诉讼|追讨)|请愿|万人联名|签名支持/

// 还没定下来（只查正文）。刻意不收「爆料」：官方公告里也常写「结合此前的爆料」，收了就误杀。
const UNCONFIRMED_RE =
  /传闻|网传|疑似|据传|神似|猜测|正谈|洽谈中|有意联动|有意合作|尚未官宣|暂未确认|有望/

// 实体名归一化：与 collect.js 的 normTitle 同口径（小写 + 去标点空格）
function norm(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[\s《》「」『』【】\[\]（）()·・.,，。!！?？:：;；|｜\-—~～"'’”“]/g, '')
}

// 描述性尾巴：实体名后面常跟「宣传片公布」「新鞋造型公布」这类修饰，截断后才是实体本身
const TAIL_RE = DESCRIPTIVE_RE

/**
 * 一侧的候选锚点：全名、缩写别名（ip_name 已归一成规范名，正文常写缩写：
 * 库里「新世纪福音战士」而正文写 EVA）、截断描述尾巴后的名字、标题里的《》名
 */
function anchors(name, title, variants = []) {
  const out = new Set()
  const n = String(name || '').trim()
  if (n) {
    for (const v of [n, ...variants]) {
      if (!v) continue
      out.add(norm(v))
      const cut = v.search(TAIL_RE)
      if (cut >= 2) out.add(norm(v.slice(0, cut)))
    }
  }
  for (const m of String(title || '').matchAll(/《([^》]{2,40})》/g)) out.add(norm(m[1]))
  return [...out].filter((a) => a.length >= 2)
}

function hitNear(body, wordRe, probeRe) {
  for (const m of body.matchAll(wordRe)) {
    const win = body.slice(Math.max(0, m.index - 60), m.index + 60)
    if (probeRe.test(win)) return true
  }
  return false
}

/**
 * @param {{title?:string, brand?:string, ip_name?:string, body?:string}} it
 * @returns {{pass:boolean, score:number, reasons:string[]}}
 */
export function verifyCollab({ title = '', brand = '', ip_name = '', body = '' } = {}, requireBoth = false) {
  const b = String(body || '').replace(/\s+/g, ' ')
  if (!b.trim()) return { pass: false, score: 0, reasons: ['正文为空，无法确证'] }
  const nb = norm(b)

  // 新增媒体必须各自命中双方。标题里的《作品名》不能同时充当品牌和 IP 的证据。
  const ipHit = anchors(ip_name, requireBoth ? '' : title, ipVariants(ip_name)).some((a) => nb.includes(a))
  const brandHit = anchors(brand, '', brandVariants(brand)).some((a) => nb.includes(a))
  const commerce = hitNear(b, COLLAB_WORD_RE, COMMERCE_RE)
  const official = hitNear(b, COLLAB_WORD_RE, OFFICIAL_RE)

  const veto = []
  if (PETITION_RE.test(b) || PETITION_RE.test(title)) veto.push('请愿/文书语境（联名信、联名要求…）')
  if (UNCONFIRMED_RE.test(b)) veto.push('正文自述传闻/猜测/洽谈中，尚未官宣')

  const reasons = [...veto]
  if (requireBoth && !brandHit) reasons.push('正文里没出现品牌「' + brand + '」')
  if (!ipHit) reasons.push(`正文里没出现 IP「${ip_name || '(未拆出)'}」`)
  if (!commerce) reasons.push('正文里没有「联名/联动 + 发售/上线/推出」这类商业动作语境')
  if (!official) reasons.push('正文里没有「联名/联动 + 官宣/宣布/将于」这类官方措辞' + (requireBoth ? '' : '（只扣分，不拦截）'))

  const score = (ipHit ? 2 : 0) + (brandHit ? 1 : 0) + (commerce ? 1 : 0) + (official ? 1 : 0)
  // 官方措辞只计分不作门槛：媒体稿常写成「携手 XX 带来线下主题店活动」，没有「官宣/宣布」字样，
  // 但 IP 锚点 + 商业语境 + 无请愿/传闻否决已经足够说明是真实合作（fixtures 里 9 条噪声没有一条
  // 是靠这一道单独拦下的）。硬卡它只会误杀真联名。
  const pass = ipHit && commerce && veto.length === 0 && (!requireBoth || (brandHit && official))

  return { pass, score, reasons }
}
