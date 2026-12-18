// 只从正文的明确署名和独立价表补缺。候选方必须在标题和正文都出现，禁止按 IP 表反推。
export function byline(title,lines) {
  const hits = []
  const start = title.match(/^([^，。！？、：]{2,24})[，。！？、：]/)?.[1]
  for (const [i,line] of lines.entries()) {
    const signed = line.match(/^([^|｜，。]{2,35}?)\s*[|｜×]\s*([^|｜，。]{2,35}?)\s*联名/)
    const book = line.match(/(?:再次|正式)?[与和]《([^》]{2,24})》(合作|联动|联名)/)
    let names
    if (signed) names = [signed[1],signed[2]]
    else if (book && start && line.slice(0,book.index).includes(start)) names = [start,book[1]]
    if (!names || !names.every(n=>title.includes(n)) || names[0]===names[1]) continue
    const refs = [i+1]
    if (!/推出|限定|上新|开售|发售|系列|周边/.test(line)) {
      const j = lines.findIndex((s,k)=>k>i && k<=i+6 && /联动|联名/.test(s) && /新品|系列|套餐|周边/.test(s))
      if (j<0) continue
      refs.push(j+1)
    }
    hits.push(['合作',names,refs])
  }
  return hits.length===1 ? hits[0] : null
}

export function supplement(lines, facts) {
  for (const [i,line] of lines.entries()) {
    const text = line.replace(/\s/g,'')
    if (/去年|曾经|此前|上次|往年|猜测|游戏内|抽奖|赠送|可能|希望|愿望|未确定|如果|有望|计划中|售罄|预计|暂未|取消|尚未|不适用|不参与|不在|不会|未在|不发售|假设|网传|传闻|虚拟|已结束|停止销售|仅限展示|非卖品/.test(text)) continue
    const add = (type,subject,amount='',start=i) => {
      if (facts.some(f=>!f.warning && f.type===type && f.refs.includes(i+1))) return
      const refs = start===i ? [i+1] : [start+1,i+1]
      facts.push({type,subject,amount,refs,evidence:refs.map(n=>lines[n-1]),warning:'',literal:true})
    }
    const name = lines[i-1]?.match(/^(?:商品名|商品名称)[：:]\s*([^：:]{2,45})$/)?.[1]
    const table = line.match(/^(?:価格|售价)[：:]\s*([¥￥£$]\s*\d{1,3}(?:,\d{3})+|[¥￥£$]\s*\d+|\d[\d,]*円)\s*[（(](?:税込み?|税別|含税)[）)]$/)
    if (name && table && !/赠|加价|换购|特典|プレゼント|送料|抽選/.test(name)) add('单品价',name,table[1],i-1)
    const price = line.match(/^([^，。]{2,50}?)(?:，统一零售价|定价|售价)(?:为)?\s*([£$¥￥]\s*\d+(?:,\d{3})*(?:\.\d+)?)(?:。|$|，现已)/)
    if (price && !/优惠|价值|运费|加购|赠|折合|换购|虚拟|原价|约|满|折扣|起|订金|定金/.test(text)) add('单品价',price[1],price[2])
    if (line.includes('套餐') && /(?:此次|本次|全新|推出|带来).{0,15}套餐(?:内含|包含|包括)/.test(text)) add('商品','套餐')
    const shop = text.match(/官方渠道|指定(?:店铺|门店)|快闪店|官网|旗舰店/)?.[0]
    if (shop && line.includes(shop) && /发售/.test(text) && !/抽|预约|仅供|氛围|海报|展示/.test(text)) {
      add('渠道',shop)
      const date = line.match(/\d{1,2}\s*月\s*\d{1,2}\s*日/)?.[0]
      if (date) add('时间',date)
    }
  }
}
