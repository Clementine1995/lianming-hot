// 插画只作装饰，活动名称、日期和节点由日历提供。
export const stars = `<svg viewBox="0 0 160 64" aria-hidden="true">
  <path d="M8 50Q27 46 43 29M21 55Q38 51 50 37" fill="none" stroke="#ec91b0" stroke-width="3.5"/>
  <path d="M49 23Q28 9 58 14Q65-8 74 15Q103 12 82 32Q86 56 65 41Q40 54 50 30L45 25"
    transform="rotate(-12 64 29)" fill="#ffe39b" stroke="#cd8753" stroke-width="3.3"/>
  <path d="M58 27l.4 2m13-4 .3 2" stroke="#77485d" stroke-width="4"/>
  <path d="M62 32q4 4 7-1" stroke="#77485d" stroke-width="2.4"/>
  <path d="M52 32l3-1m19-2 3-1" stroke="#fc9a94" stroke-width="4"/>
  <path d="M105 51Q84 31 99 31Q106 30 108 39Q123 27 119 39Q116 46 105 51Z" fill="#ffd1dc" stroke="#eb88a7" stroke-width="2.8"/>
  <path d="M120 9l3 8 9 2-9 3-1 9-4-8-8-2 8-4Z" fill="#e5c3f2"/>
</svg>`

export const trail = `<svg viewBox="0 0 190 64" aria-hidden="true">
  <path d="M4 48C26 69 76 41 53 26S33 57 82 49Q107 47 132 25" stroke="#88bfdc" stroke-dasharray="4 6" stroke-width="2.6"/>
  <path d="M111 16L167 6 144 43 138 24Z" stroke="#6bbdd6" stroke-width="3" fill="#dbf4fe"/>
  <path d="M136 24L167 6 132 22 126 35 140 29Z" stroke="#6bbdd6" fill="#fff9eb"/>
  <path d="M96 31Q67 14 79 8Q86 5 91 14Q102-4 103 10Q102 21 96 31Z" stroke="#f48c99" stroke-width="3"/>
  <path d="M168 39l13-10m-10 18 12 1M22 20l6 9" stroke="#f5b634" stroke-width="4"/>
</svg>`

export const yarn = `<svg viewBox="0 0 230 62" aria-hidden="true">
  <path d="M139 56C158 60 206 29 181 23S171 62 222 42" stroke="#eeb64b" stroke-width="2.5"/>
  <path d="M47 23l-8-8m19 1 1-11m-17 28-13 2" stroke="#e99bbb" stroke-width="4"/>
  <path d="M159 8l3 7 7 2-7 3-2 7-3-7-7-2 7-3Z" fill="#ffc64f"/>
</svg>`

const drawings = {
  car: `<path fill="#ffd478" d="M4 31Q5 26 14 25L23 13Q36 10 44 14L51 26Q61 26 60 39L57 44H6Q1 39 4 31Z"/>
    <path fill="#c1f2fa" d="M17 26L25 16H31V26ZM35 16H42L47 26H35Z"/><path d="M9 33h4m38 0h6M30 9h8"/>
    <g fill="#70688c"><circle cx="16" cy="44" r="6"/><circle cx="49" cy="44" r="6"/></g><path stroke="white" d="M15 44h2m31 0h2"/>`,
  game: `<path fill="#cbc6fc" d="M16 12Q7 15 4 41C4 55 16 51 23 40H41C49 52 61 55 60 41Q57 15 48 12Q42 10 36 14H28Q22 10 16 12Z"/>
    <path stroke="#6a659e" stroke-width="4" d="M13 26H25M19 20V32"/><circle cx="41" cy="28" r="3" fill="#fff29d"/><circle cx="50" cy="23" r="3" fill="#ff92ae"/>
    <path d="M32 13Q31 6 41 6"/>`,
  drink: `<path fill="#8dd9cf" d="M13 16H51L46 52H18Z"/><path fill="#fff3db" d="M11 13H53V20H11Z"/>
    <path fill="#ec9ba3" d="M31 13L38 2H44L37 13Z"/><path fill="#fff" d="M32 39C19 32 26 24 32 29C38 24 45 32 32 39Z"/>
    <path stroke-width="4" stroke-dasharray="1 7" d="M23 46H44"/>`,
  food: `<path fill="#ffdf87" d="M7 12Q30 1 57 16L30 53Z"/><path fill="#f6ac67" d="M8 18Q34 9 55 22Q65 19 59 11Q32-2 5 9Q0 17 8 18Z"/>
    <g fill="#f78676"><circle cx="22" cy="24" r="5"/><circle cx="40" cy="25" r="5"/><circle cx="30" cy="39" r="4"/></g><path stroke="#74ac7e" stroke-width="3" d="M29 20l3 3m-8 9 3-1"/>`,
  ticket: `<path fill="#ffb7c9" d="M4 11H60V22C51 22 51 34 60 34V45H4V34C13 34 13 22 4 22Z"/>
    <path d="M45 12V44" stroke-dasharray="3 4"/><path fill="#fff5b6" d="M26 16L30 24 39 25 32 31 34 40 26 35 18 40 20 31 13 25 22 24Z"/>`,
  gift: `<path fill="#f69cb8" d="M32 18C-4 16 18-13 32 18C40-13 68 12 32 18Z"/>
    <path fill="#ffe099" d="M11 25H53V51H11Z"/><path fill="#fff0bb" d="M7 17H57V28H7Z"/>
    <path fill="#f58aa6" d="M27 17H37V51H27Z"/><path stroke="#fff" d="M17 34v10m26-23h7"/>`,
  mail: `<path fill="#a6d6fa" d="M5 11H59V47H5Z"/><path fill="#e5f3ff" d="M5 47L31 23 59 47Z"/>
    <path fill="#fffdf3" d="M5 11L32 34 59 11Z"/><path fill="#ff8da6" d="M32 39C11 25 27 18 32 26C38 18 52 25 32 39Z"/>`,
  star: `<path fill="#fce69c" d="M32 3L40 18 59 21 45 35 49 52 32 44 15 52 19 35 5 21 24 18Z"/>
    <path fill="#fff" d="M32 17L35 26 43 29 35 32 32 41 29 32 21 29 29 26Z"/>`
}

export function illustration({item, label, kind}) {
  let motif = 'star'
  if (/发货/.test(label)) motif = 'mail'
  else if (/巡游/.test(label)) motif = 'car'
  else if (/满赠|一番赏|抽奖/.test(label + item.title)) motif = 'gift'
  else if (/预约|预订|快闪/.test(label)) motif = 'ticket'
  else if (item.categories.some(c => c.startsWith('茶饮'))) motif = 'drink'
  else if (item.categories.includes('美食零食')) motif = 'food'
  else if (item.category === 'game') motif = 'game'
  else if (kind === 'report') motif = 'mail'
  return `<svg class="j-motif" viewBox="0 0 64 56" aria-hidden="true">${drawings[motif]}</svg>`
}
