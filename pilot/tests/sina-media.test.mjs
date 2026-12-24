import test from 'node:test'
import assert from 'node:assert/strict'
import {parseMediaList,parseMediaPost,mediaSignal} from '../../src/sina-media.js'

const a={id:'1234567890',name:'晴空百货',cert:'上海晴空文化有限公司',role:'brand'}
const at=Date.parse('2026-12-20T21:00:00+08:00')
const time='2026-12-11 19:00'
const id='5123456789012345'
const path='/news/detail/'+id+'.html'
const url='https://www.sina.cn'+path
const title='官宣 | 弯月家族暖冬系列毛绒公仔挂件'
const text=title+'  线上发售时间为12月17日，线下次日发售'
const list=(s=text,ts=time)=>'<div class="shell"><div class="profile"><i class="verify blue-v"></i>'+
  '<div class="name-row"><span class="name">'+a.name+'</span></div><div class="tags"><span>'+a.cert+'</span></div></div>'+
  '<div class="feed"><a class="post-link" href="'+path+'"><article class="post"><div class="post-head">'+
  '<i class="ava-verify blue-v"></i><div class="meta"><div class="uname">'+a.name+'</div>'+
  '<div class="time">'+ts+'<span class="src">来自 微博网页版</span></div></div></div>'+
  '<div class="post-text">'+s+'</div></article></a></div></div>'
const article={'@type':'NewsArticle',url,datePublished:time,author:{url:'https://weibo.com/u/'+a.id,name:a.name},
  mainEntityOfPage:{'@id':url}}
const post=(s=text,meta=article)=>'<head><link rel="canonical" href="'+url+'"><meta property="contentid" content="'+id+'">'+
  '<script type="application/ld+json">'+JSON.stringify({'@graph':[meta]})+'</script></head>'+
  '<div class="main-content"><div class="user-info"><i class="verified-badge blue-v"></i><div class="username"><span>'+a.name+
  '</span></div><div class="user-meta"><span class="pub-time">26-12-11 19:00</span> 微博认证：'+a.cert+'</div></div>'+
  '<div class="article-content"><p>'+s.replaceAll('  ','<br><br>')+'。仅限指定门店。</p>'+
  '<div class="publish-info">发布于 北京</div></div></div><aside>另一个品牌的联名已取消</aside>'
const rows=(s=list())=>parseMediaList(s,a,at)

test('公开账号列表核对认证、时间及正文前缀，详情仅取当前原帖并保留换行',()=>{
  const [row]=rows()
  assert.equal(row.title,title)
  assert.equal(row.mediaPriority,0)
  assert.equal(row.url,url)
  assert.equal(row.date,'2026-12-11')
  assert.ok(!JSON.stringify(row).includes('线上发售时间'))
  const doc=parseMediaPost(post(),row,a)
  assert.equal(doc.title,title)
  assert.equal(doc.cert,a.cert)
  assert.equal(doc.accountId,a.id)
  assert.equal(doc.body,text.replace('  ','\n')+'。仅限指定门店。')
})

test('发现授权、官宣实物和渠道上新，跳过无关广告与传闻，不用标签或网址作标题',()=>{
  for (const sample of [text,'弯月官方正版授权的联名暖手宝正式上线','手表盲盒新品上线！','弯月手办，新品正式开售'])
    assert.equal(rows(list(sample))[0].mediaPriority,0)
  assert.equal(rows(list('弯月 × 晴空  合作系列盲盒'))[0].mediaPriority,1)
  assert.equal(rows(list('暖冬装饰挂件  新款亮相'))[0].mediaPriority,2)
  for (const sample of ['转发抽奖领优惠券','今日上新福利','联名信已发布','网传联名手办即将发售']) {
    assert.equal(mediaSignal(sample),false)
    assert.deepEqual(rows(list(sample)),[])
  }
  const sample='#晴空[超话]#  https://t.cn/example  '+text
  const [row]=rows(list(sample))
  assert.equal(row.title,title)
  assert.equal(parseMediaPost(post(sample),row,a).title,title)
})

test('列表拒绝认证错位、过期、未来或无效日期、站外及带参数链接',()=>{
  for (const s of [list().replace(a.cert,'其他公司'),list().replace('verify blue-v','verify'),
    list().replace(a.name,'另一个帐号')]) assert.throws(()=>rows(s))
  for (const ts of ['2026-12-05 23:59','2026-12-20 21:01','2026-11-31 10:00','2026-12-12 24:00'])
    assert.deepEqual(rows(list(text,ts)),[])
  assert.equal(rows(list(text,'2026-12-06 00:00')).length,1)
  for (const bad of ['//example.org'+path,path+'?via=1',path+'#detail','/news/detail/12.html'])
    assert.deepEqual(rows(list().replace(path,bad)),[])
  assert.deepEqual(rows(list().replace('ava-verify blue-v','ava-verify')),[])
})

test('同名异号、时间冲突、认证或原文变动、站外规范链接一律拒绝',()=>{
  const [row]=rows()
  for (const html of [post(text,{...article,author:{...article.author,url:'https://weibo.com/u/9988776655'}}),
    post(text,{...article,datePublished:'2026-12-11 18:00'}),post().replace(a.cert,'认证主体已更改'),
    post().replace('26-12-11 19:00</span>','26-12-11 18:00</span>'),post().replace('17日','18日'),
    post().replace('verified-badge blue-v','verified-badge'),post().replace(url,'https://example.org'+path),
    post().replace('线上','<script>坏脚本</script>线上'),post().replace('application/ld+json','text/javascript')])
    assert.throws(()=>parseMediaPost(html,row,a))
  assert.throws(()=>parseMediaPost(post(),{...row,accountId:'9988776655'},a))
})
