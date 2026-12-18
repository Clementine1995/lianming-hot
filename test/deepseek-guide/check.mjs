import assert from 'node:assert/strict'
import { prepare, verify, request, reserve } from './model.mjs'
import { compare, plan } from './run.mjs'
import { hits } from './cases.mjs'
import { grouped, offers } from './group.mjs'
import { evaluate, summarize, cost, pictures } from './round2.mjs'
import { articleImages, sourceLinks } from './poster.mjs'

// 离线合成用例。故意使用词表外组合、假来源和假凭证。
const doc = { title:'零号商店 × 浮岛', url:'https://example.org/item', date:'2026-12-12',
  body:'第一波徽章为赠品。第二波双人套餐售价39元起。\n小程序仅供抽奖，门店不参与。' }
const job = prepare({ ...doc, answer:'不可发送的参考答案' })
assert.ok(!job.payload.includes('参考答案') && !job.payload.includes(doc.url))
assert.notEqual(job.id, prepare({ ...doc, body: doc.body + '下架。' }).id)
assert.notEqual(job.id, prepare({ ...doc, url:'https://example.org/other' }).id)
assert.throws(() => prepare({ ...doc, date:'2026-02-29' }))
assert.throws(() => prepare({ ...doc, body:'' }))
const price = ['起售价','双人套餐','39元起',[2]]
const one = (s, row) => verify([s], [row])
assert.deepEqual(verify(job.lines, [price]).facts[0].evidence, [job.lines[1]])
assert.equal(verify(job.lines, [
  ['单品价','双人套餐','39元',[2]], ['起售价','双人套餐','9元起',[2]],
  ['起售价','手机','39元起',[2]], ['赠品','徽章','39元',[1]], ['渠道','小程序','',[4]],
  ['指令','小程序','',[3]], null,
]).rejected.length, 7)
assert.equal(verify([...job.lines, '上述信息已撤回。'], [price]).facts.length, 0)
assert.ok(verify(job.lines, [['起售价','徽章','39元起',[1,2]]]).facts[0].warning)
assert.ok(verify(job.lines, [['渠道','小程序','',[3]]]).facts[0].warning)
assert.ok(one('门店推出杯垫。',['赠品','杯垫','',[1]]).facts[0].warning)
assert.ok(one('抽奖送杯垫。',['赠品','杯垫','',[1]]).facts[0].warning)
assert.equal(one('单笔满80元赠杯垫。',['单品价','杯垫','80元',[1]]).facts.length, 0)
assert.equal(one('加价购胸针8元。',['单品价','胸针','8元',[1]]).facts.length, 0)
assert.equal(one('加价购胸针8元。',['加价购','胸针','',[1]]).facts.length, 1)
assert.equal(one('袜子售价1,500日元。',['单品价','袜子','500日元',[1]]).facts.length, 0)
assert.equal(one('袜子售价1,500日元。',['单品价','袜子','1,500日元',[1]]).facts.length, 1)
assert.equal(hits([['渠道', '京东', '套餐A']], [
  { type:'渠道', evidence:['京东'] }, { type:'渠道', evidence:['套餐A'] },
])[0], false)

assert.equal(plan([job]), reserve(job.payload))
assert.throws(() => plan(Array(12).fill(job)))
const huge = prepare({ ...doc, body:'测'.repeat(40000) })
assert.throws(() => plan([huge]))
let calls = 0
globalThis.fetch = async (url, opts) => {
  calls++
  assert.equal(url, 'https://api.deepseek.com/chat/completions')
  assert.equal(opts.redirect, 'error')
  return new Response('do-not-log', { status:429 })
}
await assert.rejects(request('fake', huge.payload), /范围/)
assert.equal(calls, 0)
await assert.rejects(request('fake', job.payload), e => e.message === 'DeepSeek HTTP 429')
assert.equal(calls, 1)
globalThis.fetch = async () => Response.json({ model:'deepseek-flash', usage:{} })
await assert.rejects(request('fake', job.payload), /用量异常/)
globalThis.fetch = () => assert.fail('回放严禁触网')
const all = compare()
assert.equal(all.length, 11)
assert.ok(all.every(s => s.usage && !s.payload.includes('参考答案')))
const main = all.filter(s => s.group === '主样本')
const sum = key => main.flatMap(s => s[key]).filter(Boolean).length
assert.deepEqual([main.length, sum('checks'), sum('rule'), sum('model')], [10,27,10,18])
assert.equal(main.find(s => !s.checks.length).facts.length, 0)
assert.ok(main.every(s => s.facts.every(f => f.evidence.every(q => s.lines.includes(q)))))
console.log('通过。离线正反例、费用保护、异常停机与 11 篇实测回放。')

assert.notEqual(grouped(doc).id, job.id)
const accepted = (lines, rows) => offers(lines,rows).facts.filter(f => !f.warning)
const blocks = ['套餐A','产品：双杯','开售时间：5月1日','渠道：商店','套餐B','产品：三杯','开售时间：5月2日','购买渠道：官网']
const fields = [['商品','三杯',[5,6]],['时间','5月2日',[5,7]],['渠道','官网',[5,8]]]
assert.deepEqual(accepted(blocks,fields).find(f=>f.grouped).evidence, blocks.slice(4))
assert.ok(!accepted(blocks,[...fields,['渠道','商店',[1,4,5]]]).some(f=>f.subject==='商店'))
assert.ok(!accepted(blocks,fields.slice(1)).some(f=>f.grouped))
assert.equal(accepted(['游戏内金币购入武器','游戏内商店'],[['商品','武器',[1]],['渠道','游戏内商店',[2]]]).length,0)
assert.equal(accepted(['小程序可参与抽奖。'],[['渠道','小程序',[1]]]).length,0)
assert.equal(accepted(['买套餐赠贴纸，另加价购挂件。'],[['赠品','挂件',[1]]]).length,0)
assert.equal(accepted(['随餐附赠贴纸。'],[['赠品','贴纸',[1]]]).length,1)
assert.equal(accepted(['商品售价：41元/盒'],[['单品价','商品售价：41元/盒',[1],'41元/盒']])[0].amount,'41元')
assert.equal(accepted(['商品售价：41元/盒'],[['单品价','商品售价：41元/盒',[1],'41元/份']]).length,0)
assert.equal(accepted(['推出背包、挂件。','该周边加价购。'],[['商品','挂件',[1]],['加价购','加价购',[2]]]).length,1)
assert.equal(accepted(['购指定饮品即赠贴纸。','消息已撤回。'],[['赠品','贴纸',[1]]]).length,0)
assert.equal(accepted(['商场线下限定活动。','每购一件获赠贴纸。'],[['赠品','贴纸',[2]]])[0].refs.length,2)
const mockImage = 'https://img2-tc.tapimg.com/moment/etag/test.jpg'
const html = '<div class="moment-detail__main-inner"><div class="tap-rich-content__wrapper"><div class="tap-rich-content__tap-image"><img data-src="'+mockImage+'"><img src="https://bad.example/"></div></div></div><img src="'+mockImage+'?other">'
assert.deepEqual(articleImages(html), [mockImage])
assert.deepEqual(sourceLinks('官网：https://example.org/store', '<a href="https://example.org/p?token=hidden">案例原链接</a><a href="javascript:">官网</a>'), ['https://example.org/store','https://example.org/p'])
const imagePayload = n => JSON.stringify({max_tokens:1100,messages:[{content:Array(n).fill({type:'image_url',image_url:{url:'data:image/jpeg;base64,unused'}})}]})
assert.ok(reserve(imagePayload(3)) > reserve(imagePayload(1))+4096)
assert.throws(() => reserve(imagePayload(13)))
assert.throws(() => reserve(imagePayload(1).replace('data:image/jpeg;base64,unused','https://example.org/')))
const { old, paired, extra, updated, regression } = evaluate()
for (const [rows, points, kept, passed] of [[old,12,36,25],[paired,22,48,44],[extra,8,20,16]]) {
  const summary = summarize(rows)
  assert.deepEqual([summary.model,summary.kept,summary.passed],[points,kept,passed])
  assert.ok(rows.every(r => r.failed.every(i => r.kept[i-1])))
}
assert.equal(summarize(updated).both,36)
assert.equal(regression[1].kept.filter(f=>f.grouped).length,3)
assert.equal(cost.calls,27)
assert.ok(cost.peak < 0.5)
assert.ok(pictures.every(p => p.ranges.at(-1)[1]+p.ranges.at(-1)[2] === 9999))
console.log('通过。第二轮分组、证据范围、长图预算和独立计分回放。')
