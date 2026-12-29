import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
export const root=fileURLToPath(new URL('../../',import.meta.url))
export const out=path.join(root,'pilot/local/audit/auto-intake-baseline-1226-1228')
export const batches=['2026-12-26-daily210056','2026-12-27-daily210105','2026-12-28-daily210050']
export const read=p=>JSON.parse(fs.readFileSync(p,'utf8'))
export const sha=b=>createHash('sha256').update(b).digest('hex')
// Git can rewrite line endings during checkout. Only use this for tracked
// UTF-8 code and sources.json. Frozen fixtures and seals always use raw bytes.
export function dependencyMatches(bytes,expected){
  if(sha(bytes)===expected)return true
  const text=bytes.toString('utf8')
  if(!Buffer.from(text).equals(bytes))return false
  const lf=text.replaceAll('\r\n','\n')
  return sha(lf)===expected||sha(lf.replaceAll('\n','\r\n'))===expected
}
export function save(p,value,sealed=false){
  const bytes=Buffer.from(JSON.stringify(value,null,2)+'\n')
  fs.mkdirSync(path.dirname(p),{recursive:true})
  if(sealed && fs.existsSync(p)) assert.equal(sha(fs.readFileSync(p)),sha(bytes),'冻结文件不同 '+p)
  else fs.writeFileSync(p,bytes)
  return sha(bytes)
}
export const result=name=>path.join(out,name+'.json')
export function runFile(name){
  const i=process.argv.indexOf('--candidate')
  if(i<0)return result(name)
  const tag=process.argv[i+1]
  assert(/^[A-Za-z0-9_-]{1,48}$/.test(tag??''),'需要独立的对照运行名')
  return path.join(out,'candidates',tag,name+'.json')
}
export function reader(){
  const manifest=read(result('baseline-manifest'))
  const entries=new Map(manifest.files.map(f=>[f.path,f]))
  return function get(name){
    const entry=entries.get(name)
    assert(entry,'清单缺少 '+name)
    const bytes=fs.readFileSync(path.join(out,'frozen',name))
    assert.equal(sha(bytes),entry.sha256,'冻结材料摘要不符 '+name)
    return JSON.parse(bytes)
  }
}
export const article=url=>url?.split('#')[0]?.replace(/\/$/,'')
