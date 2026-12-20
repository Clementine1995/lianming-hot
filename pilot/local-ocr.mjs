// 海报识别只能提供待复核的线索。直接使用已下载的图片字节，不另取链接或落盘。
import {execFile} from 'node:child_process'
import {isAbsolute,join} from 'node:path'
import {fileURLToPath} from 'node:url'

const script=fileURLToPath(new URL('./local-ocr.ps1',import.meta.url))
const png=Buffer.from('89504e470d0a1a0a','hex')
const jpeg=Buffer.from('ffd8ff','hex')

export async function readPoster(buffer) {
  const root=process.env.SystemRoot
  if (process.platform!=='win32' || !root || !isAbsolute(root) ||
      !Buffer.isBuffer(buffer) || buffer.length<12 || buffer.length>12*1024*1024) return ''
  if (!buffer.subarray(0,8).equals(png) && !buffer.subarray(0,3).equals(jpeg) &&
      !(buffer.toString('latin1',0,4)==='RIFF' && buffer.toString('latin1',8,12)==='WEBP')) return ''

  const exe=join(root,'System32','WindowsPowerShell','v1.0','powershell.exe')
  return new Promise(resolve=>{
    const child=execFile(exe,['-NoLogo','-NonInteractive','-NoProfile','-File',script],
      {windowsHide:true,timeout:12000,maxBuffer:32768,encoding:'utf8'},(error,out)=>{
        if (error || out.includes('\uFFFD')) return resolve('')
        // 中文引擎常在汉字之间插入空格。单独保留数字、英文单词之间的分隔。
        resolve(out.trim().replace(/\r\n/g,'\n').replace(/(?<=\p{Script=Han}) +| +(?=\p{Script=Han})/gu,''))
      })
    // 缺少中文语言包或执行策略阻止脚本时，子进程可能在读完输入前结束。
    child.stdin?.on('error',()=>resolve(''))
    child.stdin?.end(buffer)
  }).catch(()=>'')
}
