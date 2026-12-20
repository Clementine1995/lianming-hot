// 独立测试发布转码器，不生成发布包，也不改写原图。
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import { optimizeReleaseImages } from '../src/release-images.js'
import { stampImages } from '../guide/info.js'

const file = name=>new URL('../guide/'+name,import.meta.url)
const covers = readdirSync(file('covers/')).filter(name=>name.endsWith('.jpg')).map(name=>'covers/'+name)
const mascots = ['courier.png','courier-full.png','courier-reach.png',...stampImages]
const names = [...mascots,...covers]
const input = Object.fromEntries(names.map(name=>[name,readFileSync(file(name))]))
const output = await optimizeReleaseImages(input)
assert.deepEqual(Object.keys(output),names)
for (const name of names) {
  const b=output[name]
  assert.equal(b.toString('ascii',8,12),'WEBP',name)
  assert.equal(b.readUInt32LE(4)+8,b.length,name)
  if (name.endsWith('.png')) {
    assert.equal(b.toString('ascii',12,16),'VP8X',name)
    assert.ok(b[20]&16,name)
    const w=b.readUIntLE(24,3)+1,h=b.readUIntLE(27,3)+1
    const iw=input[name].readUInt32BE(16),ih=input[name].readUInt32BE(20)
    assert.ok(w<=iw && h<=ih && Math.max(w,h)<=(name==='courier-reach.png'?640:512),name)
    assert.ok(Math.abs(w*ih-h*iw)<=Math.max(iw,ih),name)
  } else {
    assert.equal(b.toString('ascii',12,16),'VP8 ',name)
    const w=b.readUInt16LE(26),h=b.readUInt16LE(28)
    assert.ok(w>0 && h>0 && Math.max(w,h)<=1600,name)
  }
  assert(input[name].equals(readFileSync(file(name))),name)
}
// 解码抽查实际 alpha 值，包含全透明和近不透明区域。
for (const name of ['courier.png','courier-reach.png',stampImages[0]]) {
  const alpha=execFileSync('ffmpeg',['-nostdin','-loglevel','error','-i','pipe:0','-vf','alphaextract',
    '-frames:v','1','-f','rawvideo','pipe:1'],{input:output[name],windowsHide:true})
  assert.ok(alpha.includes(0)&&alpha.includes(255),name)
}
const sample=['courier.png',covers.find(name=>name.startsWith('covers/feature-'))||covers[0]]
const second=await optimizeReleaseImages(Object.fromEntries(sample.map(name=>[name,input[name]])))
for (const name of sample) assert.ok(second[name].equals(output[name]),name)
// 抽看轮播图的亮度误差。将原图和发布图解码到相同尺寸，避免把尺寸缩放当成编码损失。
const hero=sample[1]
const gray = input=>execFileSync('ffmpeg',['-nostdin','-loglevel','error','-i','pipe:0',
  '-vf',"scale='min(iw,1600)':'min(ih,1600)':force_original_aspect_ratio=decrease:flags=lanczos",
  '-frames:v','1','-pix_fmt','gray','-f','rawvideo','pipe:1'],{input,windowsHide:true,maxBuffer:4*1024*1024})
const a=gray(input[hero]),b=gray(output[hero])
assert.equal(a.length,b.length)
const mse=a.reduce((sum,value,i)=>sum+(value-b[i])**2,0)/a.length
const psnr=10*Math.log10(255**2/mse)
console.log(hero,'亮度 PSNR',psnr.toFixed(2),'dB')
assert.ok(psnr>=30)
const mib=(rows,assets)=> (rows.reduce((sum,name)=>sum+assets[name].length,0)/1048576).toFixed(2)
for (const rows of [mascots,covers,names]) console.log(rows.length+' 张，'+mib(rows,input)+' → '+mib(rows,output)+' MiB')
