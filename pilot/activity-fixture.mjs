// B7 合成演练。所有网络、存储和模型接口都由本地数据替代。
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { execute } from './daily.mjs'
import { discover } from './discover.mjs'
import { planMigration, migrateCollection, collectionSnapshot } from './collection-migration.mjs'

export const now = Date.parse('2026-12-23T12:00:00Z')
export const rights = { baseInsert:true, baseUpdate:true, relations:true, products:true }
export const batch = '2026-12-23-b7'
const sql = name => readFileSync(new URL('../db/'+name+'.sql',import.meta.url),'utf8')
export async function database(t) {
  const db = new PGlite()
  t.after(()=>db.close())
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated;
    CREATE TABLE collabs (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, title text NOT NULL, url text NOT NULL UNIQUE,
      brand text, ip_name text, product text, source text, pub_date date, created_at timestamptz DEFAULT '2026-12-23T12:00:00Z',
      category text, region text DEFAULT 'cn', image_url text, collab_type text DEFAULT 'collab', tier text);
    ALTER TABLE collabs ENABLE ROW LEVEL SECURITY;
    GRANT SELECT ON collabs TO anon,authenticated;
    CREATE POLICY public_read ON collabs FOR SELECT TO anon,authenticated USING (true);
    ${sql('migration').split('-- 回填：')[0]}
    ${sql('details')}
    INSERT INTO collabs(title,url,brand,ip_name,source,pub_date,region,collab_type,fingerprint,tier)
      VALUES ('喜茶 × 原神 联名','https://example.test/old','喜茶','原神','测试报','2026-12-20','cn','collab','bi:old','archive'),
      ('合成品牌 × 星光剧场 联名','https://example.test/hidden','合成品牌','星光剧场','测试报','2026-12-20','cn','collab','bi:hidden','archive');
    INSERT INTO collab_details(collab_id,state,revision,import_batch) VALUES (2,'withheld',2,NULL)`)
  await migrateCollection(db,await planMigration(db,now),now)
  await db.exec("UPDATE collection_activities SET wave='第二波' WHERE collab_id=1")
  return db
}
// 冻结合成信源：列表 + 详情 + discover 适配器。三模式对照共用同一份输入。
export function syntheticSource(count=2){
  const site='https://socialbeta.com/campaign/',sourceId='socialbeta-index',date='2026-12-23'
  const docs=[['喜茶','原神'],['夏日茶社','晨星快车'],['小河工坊','星河游记']].slice(0,count)
    .map(([brand,ip],i)=>({brand,ip,url:site+(10001+i),title:brand+' × 《'+ip+'》冬雪系列第二波联名官宣',
      body:brand+'今日官宣携手《'+ip+'》推出冬雪系列第二波。上海门店开售冬雪礼盒，售价29元。'}))
  const read=async url=>{
    if (url===site.slice(0,-1)) return docs.map(d=>'<li><div class="tit"><a href="'+d.url+'">'+d.title+'</a></div><div class="date">'+date+'</div></li>').join('')
    const d=docs.find(d=>d.url===url)
    if (!d) throw Error('无此合成页面')
    return '<title>'+d.title+'｜SocialBeta</title><div class="info_cam">'+date+'</div><div class="cont_cam"><div class="content">'+d.body+'</div></div>'
  }
  const collect=opts=>discover({...opts,sourceIds:[sourceId],read,delayMs:0})
  return {site,sourceId,date,docs,read,collect}
}
export async function rehearsal(t, { count=2, permissions=rights, db, atomic=true, id=batch, recognize=true, maxCalls, scope, source, model:customModel, approvals, images, scenePatch }={}) {
  db ??= await database(t)
  const before=await collectionSnapshot(db,now)
  const {sourceId,docs,read,collect}=source ?? syntheticSource(count)
  // 免费模式＝本机付费开关关闭：不读密钥、不发请求，scan 后直接 plan。
  const data={'ledger.json':{_meta:{historicalReserved:488440}},
    'deepseek.json':recognize?{collect:true,recognition:scope??{titles:[sourceId],bodies:[sourceId]}}:{collect:false}}
  const storage={read:(k,f)=>structuredClone(data[k]??f),save:(k,v)=>{data[k]=JSON.parse(JSON.stringify(v))}}
  const model=customModel ?? {key:()=>'fake',send:async (_,p)=>{
    if (!p) return 2000000
    const {stage,documents,recheck}=JSON.parse(JSON.parse(p).messages[1].content)
    const results=documents.map(d=>{
      const {brand,ip}=docs.find(x=>JSON.stringify(d).includes(x.brand))
      const refs=stage==='title'?[0]:[1]
      const base={docId:d.docId,type:'collab',participants:[{name:brand,role:'brand',refs},{name:ip,role:'ip',refs}],announcement:'claimed',market:'cn',missing:[]}
      return stage==='title'?{...base,needsBody:true}:{...base,...scenePatch?.(base,recheck),fragmentId:'s1',issuer:{name:brand,refs},theme:{text:'冬雪系列',refs},
        wave:'第二波',marketEvidence:[{scope:'上海门店',refs:[2]}],products:[{name:'冬雪礼盒',priceText:'29元',channel:'上海门店',limits:[],refs:[2]}],events:[],conflicts:[]}
    })
    return {usage:{input:100,hit:0,output:50},rows:[{schemaVersion:1,stage,results}]}
  }}
  const path='daily/'+id+'/'
  const get=k=>data[path+k+'.json']
  const activityWrite={db,permissions,atomic,approvals}
  const run=(mode,...extra)=>execute(['--'+mode,'--batch',id,...extra],{storage,clock:()=>now,collect,readArticle:read,
    delayMs:0,model,images,load:()=>before,activityWrite})
  await run('scan','--managed','x')
  if (recognize) await run('recognize',...maxCalls==null?[]:['--max-calls',String(maxCalls)])
  await run('plan',...images?[]:['--no-images'])
  return {db,before,data,get,run,path,activityWrite}
}

export function material(get) {
  return {batch:get('raw').batch,...Object.fromEntries(['before','raw','scan','recognition','checks','covers','decisions','evidence','matches','changes'].map(k=>[k,get(k)])),review:get('review-plan'),
    pin:get('recognition-pin'),queue:get('recognition-queue')}
}
export function authorization(get,permissions=rights,approvals) {
  return {now,permissions,approvals,input:material(get),after:get('change-after'),check:get('change-check'),receipts:get('change-receipts')}
}
