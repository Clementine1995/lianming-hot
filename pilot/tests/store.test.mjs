import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {save} from '../store.mjs'

function fixture(t) {
  const dir=fs.mkdtempSync(join(tmpdir(),'lianming-store-'))
  t.after(()=>{
    for (const name of fs.readdirSync(dir)) fs.unlinkSync(join(dir,name))
    fs.rmdirSync(dir)
  })
  const file=pathToFileURL(join(dir,'ledger.json')).href
  fs.writeFileSync(new URL(file),'old')
  fs.writeFileSync(new URL(file+'.tmp'),'prior')
  return file
}

test('账本短暂占用后仅重试原子替换，原临时文件不受影响',t=>{
  const file=fixture(t)
  const rename=fs.renameSync
  const writes=t.mock.method(fs,'writeFileSync')
  const moves=t.mock.method(fs,'renameSync',(src,dst)=>{
    if (!moves.mock.callCount()) throw Object.assign(Error('busy'),{code:'EPERM'})
    return rename(src,dst)
  })
  save(file,{paid:1})
  assert.equal(writes.mock.callCount(),1)
  assert.equal(moves.mock.callCount(),2)
  assert.deepEqual(moves.mock.calls[0].arguments,moves.mock.calls[1].arguments)
  assert.deepEqual(JSON.parse(fs.readFileSync(new URL(file),'utf8')),{paid:1})
  assert.equal(fs.readFileSync(new URL(file+'.tmp'),'utf8'),'prior')
})

test('持续占用时有限退避，保留原账本和新旧临时文件，其他错误立即抛出',t=>{
  const file=fixture(t)
  const wait=t.mock.method(Atomics,'wait',()=> 'timed-out')
  const error=Object.assign(Error('busy'),{code:'EBUSY'})
  const moves=t.mock.method(fs,'renameSync',()=>{throw error})
  assert.throws(()=>save(file,'new'),e=>e===error)
  assert.equal(moves.mock.callCount(),6)
  assert.deepEqual(wait.mock.calls.map(c=>c.arguments[3]),[20,50,100,200,400])
  const [tmp]=moves.mock.calls[0].arguments
  error.code='ENOSPC'
  assert.throws(()=>save(file,'next'),e=>e===error)
  assert.equal(moves.mock.callCount(),7)
  assert.equal(fs.readFileSync(new URL(file),'utf8'),'old')
  assert.equal(fs.readFileSync(new URL(file+'.tmp'),'utf8'),'prior')
  assert.equal(fs.readFileSync(tmp,'utf8'),'new\n')
})
