// 临时：生成补数据 INSERT SQL（新创华抓到的柯南 + 手动搜到的国漫联名）
import { readFileSync, writeFileSync } from 'node:fs'
import { splitBrandIp } from './split.js'

const data = JSON.parse(readFileSync(new URL('../data/lianming.json', import.meta.url), 'utf8'))

// 1. 新创华源抓到的条目（collect 已算好 brand/ip_name，直接复用）
const scla = data.items
  .filter((i) => i.source.includes('新创华'))
  .map((i) => ({
    title: i.title,
    brand: i.brand || '',
    ip_name: i.ip_name || '',
    url: i.url,
    source: i.source,
    pub_date: (i.date || '').slice(0, 10) || null,
    region: i.region,
    category: i.category,
  }))

// 2. 手动搜到的国漫联名（日期明确、官方已确认）
const manual = [
  { title: '华为手机配件 × 一人之下 24款镌刻主题上线', url: 'https://news.qq.com/rain/a/20261127A0BCOW00', source: '华为终端官方', pub_date: '2026-11-27', region: 'cn', category: 'anime' },
  { title: '小郎酒 × 一人之下 万圣限定联名', url: 'https://new.qq.com/rain/a/20261102A05YM100', source: '腾讯网', pub_date: '2026-10-31', region: 'cn', category: 'anime' },
  { title: '合肥轨道 × 一人之下 官方联名纪念票卡', url: 'https://m.toutiao.com/article/7702262642261443106', source: '今日头条', pub_date: '2026-10-30', region: 'cn', category: 'anime' },
  { title: '非人哉 × 艾丝乐小兔 联名周边线下发售', url: 'https://www.sina.cn/news/detail/5367011846390086.html', source: '新浪新闻', pub_date: '2026-11-20', region: 'cn', category: 'anime' },
].map((m) => {
  const { brand, ip_name } = splitBrandIp(m.title)
  return { ...m, brand, ip_name }
})

const all = [...scla, ...manual]
const q = (s) => (s == null ? 'NULL' : "'" + String(s).replace(/'/g, "''") + "'")

const rows = all.map((r) =>
  `  (${q(r.title)}, ${q(r.brand)}, ${q(r.ip_name)}, NULL, ${q(r.url)}, ${q(r.source)}, ${q(r.pub_date)}, ${q(r.region)}, ${q(r.category)})`
).join(',\n')

const sql = `INSERT INTO collabs (title, brand, ip_name, product, url, source, pub_date, region, category) VALUES\n${rows}\nON CONFLICT (url) DO NOTHING;`

writeFileSync(new URL('../data/backfill-scla.sql', import.meta.url), sql, 'utf8')
console.log(sql)
console.log('\n--- 共 ' + all.length + ' 条（新创华 ' + scla.length + ' + 国漫 ' + manual.length + '）---')
