// 角研社周刊 · 联名盘点补漏
//
// ⚠️ 已被 digest 信源类型取代（2026-12-09），保留仅作历史补录记录，不要再往这里手抄清单。
// 本脚本是「人工抄一期清单 → 生成 INSERT」的一次性治标做法：清单写死在代码里、
// 期次写死、下一期要再抄一遍，漏采依然不可观测。
// 现在的做法见 src/digest.js + sources.json 的 digest 型信源（账号页自动发现期次、
// 只解析联名小节、每条走既有 enrich 管线）与 src/recall.js（每期量召回率）。
// 角研社的清单是图片、本地抓不到，仍留在定时自动化 prompt 侧靠 WebSearch 拿（约定 22）。
//
// 背景：角研社周刊是「每周盘点 IP 联名」的行业媒体，覆盖茶咖/潮玩/新消费联名（本项目的采集盲区）。
// 它的完整清单在微信原文（反爬），网易号转载里表格是图片、只有综述文字可抓；
// 完整清单文本需靠 WebSearch 拿到（微信原文被搜索引擎索引）。
// 本脚本把「人工/搜索确认过的联名清单」转成 INSERT SQL（url 用周刊文章+序号锚点保证唯一），
// 供执行补库。清单数据随期数追加。
//
// 用法：node src/digest-jiaoyan.js   → 生成 data/jiaoyan-bf.oneline.sql
import { writeFileSync } from 'node:fs'

const DIGEST_URL = 'https://www.163.com/dy/article/LD33VB9I05567CI0.html' // 第72期网易号
const SOURCE = '角研社周刊第72期'

// 每条：brand / ip / date(YYYY-MM-DD) / product / cat / track / phase
// cat: game|anime|toy|food|beauty|fashion|lux|culture|life|other
// track: 品牌赛道（food/toy/beauty/...，无则 ''）
// phase: upcoming(未来开售) / live / ''(留空由前端按日期算)
const items = [
  // —— IP+茶咖（10/15~11/23 上线，正是盲区）——
  { brand: '瑞幸咖啡', ip: '王者荣耀KPL', date: '2026-11-02', product: '联名杯套+PP杯+纸袋', cat: 'game', track: 'food', phase: '' },
  { brand: '瑞幸咖啡', ip: '米奇和朋友们', date: '2026-11-16', product: '联名发泡贴纸+抽拉金属磁贴+PU磁贴', cat: 'toy', track: 'food', phase: '' },
  { brand: '库迪咖啡', ip: '无畏契约', date: '2026-10-26', product: '全套包装暗夜换新、金属卡套、纸夹透卡套装', cat: 'game', track: 'food', phase: '' },
  { brand: '茉酸奶', ip: '自嘲熊Joke Bear', date: '2026-10-30', product: '万圣PARTY套餐(金属冰箱贴、小夜灯、保温袋等)', cat: 'toy', track: 'food', phase: '' },
  { brand: '益禾堂', ip: '剑来', date: '2026-11-12', product: '水敏卡、光栅吧唧、亚克力色纸、联名包材、限定小票', cat: 'anime', track: 'food', phase: '' },
  { brand: '爷爷不泡茶', ip: '小熊虫', date: '2026-11-06', product: '3款浓醇可可特调、解压发声按键、双面PP夹、擦手巾、197家主题店', cat: 'toy', track: 'food', phase: '' },
  { brand: 'M Stand', ip: 'Fuwala', date: '2026-10-21', product: '印花杯、毛绒钥匙扣盲盒、联名套餐', cat: 'toy', track: 'food', phase: '' },
  { brand: 'MANNER', ip: '泡泡玛特', date: '2026-11-09', product: '京津冀限定包装(纸袋/杯套/杯)+8家北京主题店', cat: 'toy', track: 'food', phase: '' },
  { brand: '茉莉奶白', ip: 'Chiikawa', date: '2026-10-29', product: '万圣节主题、杯、纸袋、双层杯、冰箱贴、搅拌棒、亚克力立牌', cat: 'toy', track: 'food', phase: '' },
  { brand: '书亦烧仙草', ip: '保卫萝卜4', date: '2026-10-29', product: '万圣节捣蛋夜、黑化主题杯、夜光双杯袋、黑化眼镜', cat: 'game', track: 'food', phase: '' },
  // —— IP+鞋服 ——
  { brand: '优衣库', ip: '哈利·波特', date: '2027-01-04', product: '霍格沃茨四学院UT联名T恤(5款成人+4款童装)', cat: 'culture', track: '', phase: 'upcoming' },
  { brand: '优衣库', ip: '吉卜力工作室', date: '2026-12-18', product: '「Live For Today, My Dear」系列(成人+童装)', cat: 'anime', track: '', phase: 'upcoming' },
  { brand: '名创优品', ip: 'Chiikawa', date: '2026-11-20', product: '松弛蓝调系列(毛绒公仔、包袋、生活用品)', cat: 'toy', track: 'toy', phase: '' },
]

const norm = (s) => String(s || '').toLowerCase().replace(/[\s《》「」『』【】\[\]（）()·・.,，。!！?？:：;；|｜\-—~～"'’”“]/g, '')
const esc = (v) => "'" + String(v).replace(/'/g, "''") + "'"
const escNull = (v) => (v ? esc(v) : 'NULL')

const rows = items.map((it, i) => {
  const title = `${it.brand} × ${it.ip} 联名`
  const pair = [norm(it.brand), norm(it.ip)].sort().join('|')
  const fp = `bis:${pair}|${it.date}`
  const url = `${DIGEST_URL}#d${i + 1}`
  return `(${esc(title)}, ${esc(it.brand)}, ${esc(it.ip)}, ${esc(it.product)}, ${esc(url)}, ${esc(SOURCE)}, ${esc(it.date)}, ${esc(it.cat)}, 'cn', ${esc(it.date)}, '角研社周刊（上线日）', ${escNull(it.phase)}, ${escNull(it.track)}, ${esc(fp)}, 'collab', NULL)`
})

const cols = '(title, brand, ip_name, product, url, source, pub_date, category, region, start_date, date_source, phase, brand_track, fingerprint, collab_type, image_url)'
const sql = `INSERT INTO collabs ${cols} VALUES\n${rows.join(',\n')}\nON CONFLICT (url) DO NOTHING;`
writeFileSync('data/jiaoyan-bf.oneline.sql', sql.replace(/\n/g, ' '), 'utf8')
writeFileSync('data/jiaoyan-bf.sql', sql, 'utf8')
console.log(`生成 ${items.length} 条补录 SQL -> data/jiaoyan-bf.oneline.sql`)
items.forEach((it, i) => console.log(`  ${i + 1}. ${it.brand} × ${it.ip}  ${it.date}  [${it.cat}]`))
