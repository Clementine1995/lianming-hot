// IP 类型分类：game(游戏) / anime(动漫) / toy(潮玩卡通) / other(其他)
// 说明：这里的词典只用于给"已采集到"的联名打分类标签，不用于决定采集范围
// （采集是事件驱动的，新 IP 无论如何都会被收进来，最多先归入 other）

const GAME_RE = /王者荣耀|原神|崩坏|星穹铁道|绝区零|鸣潮|明日方舟|终末地|无畏契约|金铲铲|燕云十六声|我的世界|影之刃|阴阳师|鹅鸭杀|洛克王国|光与夜之恋|未定事件簿|恋与深空|第五人格|英雄联盟|和平精英|蛋仔派对|闪耀暖暖|世界之外|遗忘之海|QQ飞车|桃源深处|使命召唤|植物大战僵尸|剑来|崩坏|赛尔号|火影忍者手游|部落冲突|荒野行动|永劫无间|绝区零/

const ANIME_RE = /火影忍者|海贼王|JOJO|一人之下|蜡笔小新|chiikawa|吉伊卡哇|间谍过家家|鬼灭|咒术回战|龙珠|名侦探柯南|葫芦兄弟|雪孩子|排球少年|灌篮高手|哆啦A梦|樱桃小丸子|光之美少女|进击的巨人|高达|EVA|新世纪福音战士|夏目友人帐|银魂|柯南/

const TOY_RE = /海绵宝宝|比奇堡|三丽鸥|HelloKitty|Hellokitty|宝可梦|Pokémon|皮卡丘|史努比|Snoopy|CareBears|米奇|Mickey|迪士尼|Disney|Labubu|泡泡玛特|Pop Mart|Molly|线条小狗|小王子|天线宝宝|帕恰狗|库洛米|美乐蒂|大耳狗|布丁狗|小黄人|熊本熊|Line Friends|萌牙怪兽|FUGGLER|Monchhichi|大笨狗|浪浪山/

export function categorize(source = '', title = '', brand = '', ip = '') {
  const text = `${source} ${title} ${brand} ${ip}`

  // 1. 萌系卡通优先（宝可梦/海绵宝宝/三丽鸥等，即使来源是"动漫IP"标签也归潮玩卡通）
  if (TOY_RE.test(text)) return 'toy'

  // 2. 来源标签页（游戏IP/动漫IP 是强信号，兜底词典没覆盖到的新 IP）
  if (source.includes('游戏IP')) return 'game'
  if (source.includes('动漫IP')) return 'anime'

  // 3. 游民星空是游戏媒体，来源默认归"游戏"；除非标题明确是动漫/卡通 IP 联名
  if (source.includes('游民星空')) {
    if (ANIME_RE.test(text) && !GAME_RE.test(text)) return 'anime'
    return 'game'
  }

  // 4. 词典判断（游戏 > 动漫）
  if (GAME_RE.test(text)) return 'game'
  if (ANIME_RE.test(text)) return 'anime'

  return 'other'
}

export const CATEGORY_LABEL = {
  game: '游戏',
  anime: '动漫',
  toy: '潮玩卡通',
  other: '其他',
}
