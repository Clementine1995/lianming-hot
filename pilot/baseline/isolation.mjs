// CLI preload for replay only. Fail on access to scoring data, later-day inputs or live local state.
import fs from 'node:fs'
import net from 'node:net'
import tls from 'node:tls'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {syncBuiltinESMExports} from 'node:module'
import {out,root,batches} from './files.mjs'
const original=fs.readFileSync
const local=path.resolve(root,'pilot/local')
let last=-1
function check(file){
  if(typeof file!=='string' && !(file instanceof URL))return
  const abs=path.resolve(file instanceof URL?fileURLToPath(file):file)
  const rel=path.relative(root,abs).replaceAll('\\','/')
  if(rel.startsWith('pilot/reports/')||rel.endsWith('AUTO-INTAKE-PRD.md')||rel.endsWith('scoring-events.json'))
    throw Error('回放禁止访问评分材料 '+rel)
  if(!abs.startsWith(local+path.sep))return
  const audit=path.relative(out,abs).replaceAll('\\','/')
  if(audit==='baseline-manifest.json'||/^(?:candidates\/[\w-]+\/)?(?:baseline-results|test-repeat|test-remove)(?:-seal|-io)?\.json$/.test(audit))return
  if(!audit.startsWith('frozen/input/'))throw Error('回放禁止访问 '+audit)
  const dir=audit.split('/')[2],idx=batches.indexOf(dir)
  if(idx>=0){
    if(idx>last+1 || idx<last)throw Error('回放输入跨日乱序 '+dir)
    last=Math.max(last,idx)
  }
}
fs.readFileSync=function(file,...args){check(file);return original.call(this,file,...args)}
const reject=()=>{throw Error('离线回放禁止向外部建立连接')}
net.Socket.prototype.connect=reject
tls.connect=reject
globalThis.fetch=reject
syncBuiltinESMExports()
