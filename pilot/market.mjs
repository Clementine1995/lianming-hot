// 排的是本场活动市场。代购、配送能力、库存、价格和购买门槛都不决定优先级。
export const markets = ['cn','unknown','overseas']
export const marketOrder = (a,b) => markets.indexOf(a.market)-markets.indexOf(b.market)

const mainland = /中国大陆|中国内地|内地|国区|国服|国行|大陆地区|国内(?!外)|北京|天津|上海|重庆|广州|深圳|成都|杭州|武汉|南京|苏州|长沙|西安|郑州|青岛|济南|厦门|福州|昆明|南宁|宁波|合肥|佛山|东莞|贵阳|沈阳|大连|哈尔滨|长春|南昌|海口|三亚|石家庄|太原|兰州|拉萨|乌鲁木齐|呼和浩特|银川|西宁/
const overseas = /海外|境外|港澳台|香港|澳门|台湾|台北|日本|东京|東京|大阪|横滨|名古屋|韩国|首尔|新加坡|马来西亚|泰国|曼谷|欧美|美国|加拿大|纽约|洛杉矶|英国|伦敦|法国|巴黎|德国|意大利|澳大利亚|澳洲|拉各斯|日服|美服|国际服/
const event = /联名|联动|快闪|主题店|门店|旗舰店|旗艦店|专卖店|限定|首发|首秀|巡展|巡演|活动|上线|上新|登场|上市|发售|开售|预售|开卖|开幕|开店|开业|登陆|落地|举办|抽选|抽签|预约|开订|官网|発売|開催|[一-龥]店$/
// 明确排除：国内地名（含城市）+ 否定动作，或 否定动作 + 国内地名。「上海门店不参与」等
// 被排除/不参与的地区不能作为该市场有效依据；不含/不参与中国大陆则本场不在国内。
const exclude = new RegExp(
  '(?:'+mainland.source+')(?:市场|地区|门店)?(?:暂未上线|尚未上线|暂不参与|不参与|不在范围|未上线|没有发售计划|不发售|除外|无计划)' +
  '|(?:不含|不包括|不涵盖|不面向|不在|不登陆|不适用于|不包含|排除)(?:'+mainland.source+')')
const background = /此前|上次|上回|去年|往年|曾经|上一[弹波]|继首次|拍摄|取景|灵感|产地|原产|爆料|传闻|猜测|有望|未确认|尚未确定|本部：|本社：|所在地：/
// 配送/邮寄/代购只描述交付范围，不决定本场销售市场。覆盖「仅配送上海」「直邮国内」等。
// 注意：「仅限」不是配送词，「仅限上海门店发售」是销售范围（须判 cn），不得当作交付范围剥掉。
const delivery = /(?:直邮|寄往|运往|配送|邮寄|仅配送|仅限配送)(?:至|到)?(?:中国大陆|中国内地|内地|国内|海外|境外|全国|[一-龥]{2,8}(?:市|省|地区)?)|(?:中国大陆|中国内地|内地|国内|海外|境外)(?:包邮|代购|直邮|转运|转售|配送)/g
const origin = new RegExp('(?:'+mainland.source+'|'+overseas.source+')(?:的)?(?:知名|人气|街头|潮流|专业|本土|老牌|新锐|经典)*(?:品牌|设计师|厂牌|艺人|艺术家|音乐人|歌手|演员|工作室|插画师|公司|动漫|动画|漫画|游戏|IP|队长|团队|总部)','gi')
// 作品名里的地名不能决定市场：《东京复仇者》的「东京」不是销售地区。
const worksName = /《[^《》]{1,40}》/g
// 全球统一活动单独处理：含中国大陆才投影 cn，明确不含才 overseas，否则待市场证据。
const globalAct = /全球(?:统一|同步)?|全地区|各国(?:和|及)?地区|世界范围/

export function marketOf({title='',body='',feed}) {
  let cn='', foreign='', excluded=''
  // 正文有结论时不以标题的泛化表述覆盖。保留原句供核对。
  for (const text of [body,title]) {
    for (const line of text.split(/[。\n！？；]/)) {
      const cleanLine=line.replace(/\s/g,'').replace(delivery,'').replace(origin,'').replace(worksName,'')
      const isGlobal=globalAct.test(cleanLine)
      for (const clause of line.split(/[，,]/)) {
        let s=clause.replace(/\s/g,'').replace(delivery,'').replace(origin,'').replace(worksName,'')
        if (feed==='jp') s=s.replace(/国内/g,'')
        if (background.test(s)) continue
        if (exclude.test(s)) { excluded ||= line.trim(); continue }
        if (isGlobal) {
          // 全球统一活动：本身不定市场，只按本句明确地区门店依据投影（含中国大陆→cn，海外门店→overseas）。
          // 背景语（拍摄/取景/产地）已在上方过滤；「含/覆盖中国大陆」等范围句无动作词也须识别，故不要求 event。
          if (overseas.test(s) && !mainland.test(s)) foreign ||= line.trim()
          else if (mainland.test(s) && !overseas.test(s)) cn ||= line.trim()
          continue
        }
        if (!event.test(s)) continue
        if (mainland.test(s) || (feed!=='jp' && /全国.{0,8}(?:门店|城市|联动|联名|主题店|上线|发售)/.test(s) &&
            !overseas.test(s) && !overseas.test(line))) cn ||= line.trim()
        if (overseas.test(s) && !/携手.{0,18}品牌/.test(s)) foreign ||= line.trim()
      }
    }
    if (cn || excluded || foreign) break
  }
  if (cn && excluded) return {market:'unknown',marketEvidence:[cn,excluded],marketNote:'国内场次信息有冲突'}
  if (cn) return {market:'cn',marketEvidence:[cn]}
  if (excluded || foreign) return {market:'overseas',marketEvidence:[excluded || foreign]}
  return {market:'unknown',marketEvidence:[]}
}
