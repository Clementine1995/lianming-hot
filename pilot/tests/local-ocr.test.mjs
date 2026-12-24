import {test} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {join} from 'node:path'
import {readPoster} from '../local-ocr.mjs'

test('海报识别只接收有大小限制的图片字节',async ()=>{
  const large=Buffer.alloc(12*1024*1024+1)
  large.write('ffd8ff',0,'hex')
  for (const value of [null,'a.jpg','https://example.org/poster',Buffer.from('not a poster'),large]) {
    assert.equal(await readPoster(value),'')
  }
})

test('本机中文 OCR 保留行分隔，损坏的图片返回空串',{
  skip:process.platform!=='win32' || process.env.TEST_LOCAL_OCR!=='1'
},async ()=>{
  const exe=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
  const image=execFileSync(exe,['-NoLogo','-NoProfile','-NonInteractive','-Command',`
    $ErrorActionPreference='Stop'
    Add-Type -AssemblyName System.Drawing
    $bitmap=[System.Drawing.Bitmap]::new(990,196)
    $graphics=[System.Drawing.Graphics]::FromImage($bitmap)
    $font=[System.Drawing.Font]::new('Microsoft YaHei',32)
    $graphics.Clear([System.Drawing.Color]::White)
    $graphics.DrawString('联名速递 12月20日 99元',$font,[System.Drawing.Brushes]::Black,20,17)
    $graphics.DrawString('2026年10月28日',$font,[System.Drawing.Brushes]::Black,20,90)
    $stream=[System.IO.MemoryStream]::new()
    $bitmap.Save($stream,[System.Drawing.Imaging.ImageFormat]::Png)
    $stream.WriteTo([Console]::OpenStandardOutput())
  `],{windowsHide:true,timeout:10000})
  assert.match(await readPoster(image),/联名速递.*12月20日.*\n2026年/)
  assert.equal(await readPoster(image.subarray(0,16)),'')
})
