import test from 'node:test'
import assert from 'node:assert/strict'
import { marketOf, marketOrder, markets } from '../market.mjs'

// A15 · 作品名、配送地、账号所在地不能决定销售市场；上海门店只证明该范围；
// 全球统一活动一场，旧页有国内依据才投影 cn；日本价格不显示为国内价。

test('A15 · 作品名中的地名不定市场，配送地不定市场', () => {
  assert.equal(marketOf({ body: '《东京复仇者》联名款今日开售。' }).market, 'unknown')
  assert.equal(marketOf({ body: '《东京复仇者》联名陶瓷杯在上海门店售价29元。' }).market, 'cn')
  assert.equal(marketOf({ body: '联名款仅配送上海。' }).market, 'unknown')
  assert.equal(marketOf({ body: '该品牌总部位于东京，联名款线上发售。' }).market, 'unknown')
})

test('A15 · 上海门店只证明该范围，全国门店与全球统一活动按国内依据投影', () => {
  assert.equal(marketOf({ body: '联名款在上海门店开售。' }).market, 'cn')
  assert.equal(marketOf({ body: '联名活动全球同步，上海门店今日开售。' }).market, 'cn')
  assert.equal(marketOf({ body: '全球统一活动，含中国大陆。' }).market, 'cn')
  assert.equal(marketOf({ body: '全球统一活动，不含中国大陆。' }).market, 'overseas')
  assert.equal(marketOf({ body: '该联名活动全球同步上线。' }).market, 'unknown')
})

test('A15 · 未知市场不默认国内，国内与排除依据冲突仍待核', () => {
  assert.equal(marketOf({ body: '该系列联名周边日本限定，价格1980日元。' }).market, 'overseas')
  assert.equal(marketOf({ body: '该系列日本直邮，国内不参与。' }).market, 'overseas')
  // 国内依据与排除国内同时出现 → 冲突，待核（不默认任何一方）。
  const conflict = marketOf({ body: '该系列国内不参与，仅上海门店发售。' })
  assert.equal(conflict.market, 'unknown')
  assert.ok(conflict.marketNote)
})

test('A15 · 仅限门店是销售范围而非配送，全球活动剔除拍摄地后按门店投影', () => {
  // 仅限门店发售 = 销售范围：上海→cn，日本→overseas。
  assert.equal(marketOf({ body: '联名款仅限上海门店发售。' }).market, 'cn')
  assert.equal(marketOf({ body: '联名款仅限日本门店开售。' }).market, 'overseas')
  // 全球活动：拍摄地（宣传照拍摄于上海）不能证明国内销售，日本门店发售才是市场。
  assert.equal(marketOf({ body: '全球联名活动在日本门店发售，宣传照拍摄于上海。' }).market, 'overseas')
  // 全球活动但明确海外门店、无国内依据 → 不默认国内。
  assert.equal(marketOf({ body: '全球统一企划，仅日本门店发售。' }).market, 'overseas')
})

test('A15 · marketOrder 用于同档内国内 > 待核 > 海外的稳定排序', () => {
  assert.deepEqual(markets, ['cn', 'unknown', 'overseas'])
  assert.ok(marketOrder({ market: 'cn' }, { market: 'unknown' }) < 0)
  assert.ok(marketOrder({ market: 'unknown' }, { market: 'overseas' }) < 0)
  assert.equal(marketOrder({ market: 'cn' }, { market: 'cn' }), 0)
})
