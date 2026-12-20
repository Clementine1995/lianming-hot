import { execFile } from 'node:child_process'
import { availableParallelism } from 'node:os'

// 页面上的邮票和空状态插画最长只有 180 CSS 像素。详情大图可放大，保留更高分辨率。
function encode(name, input) {
  const mascot = name.endsWith('.png')
  const edge = mascot ? (name === 'courier-reach.png' ? 640 : 512) : 1600
  const quality = mascot ? 92 : name.startsWith('covers/feature-') ? 90 : 86
  const scale = `scale='min(iw,${edge})':'min(ih,${edge})':force_original_aspect_ratio=decrease:flags=lanczos`
  const args = [
    '-nostdin', '-hide_banner', '-loglevel', 'error', '-xerror', '-filter_threads', '1',
    '-f', 'image2pipe', '-c:v', mascot ? 'png' : 'mjpeg', '-threads', '1', '-i', 'pipe:0',
    '-frames:v', '1', '-vf', scale, '-pix_fmt', mascot ? 'bgra' : 'yuv420p',
    '-c:v', 'libwebp', '-quality', String(quality), '-compression_level', '4',
    '-f', 'image2pipe', 'pipe:1'
  ]
  return new Promise((resolve,reject)=>{
    const proc = execFile('ffmpeg',args,{
      encoding:'buffer', windowsHide:true, timeout:30000, maxBuffer:16*1024*1024
    }, (error, webp, stderr)=>{
      if (error) {
        const reason = error.code==='ENOENT' ? '请安装支持 libwebp 的 FFmpeg 并加入 PATH' :
          stderr.toString().trim().slice(0,240) || error.message
        return reject(new Error('发布图片转换失败 '+name+'，'+reason))
      }
      if (webp.length<30 || webp.toString('ascii',0,4)!=='RIFF' || webp.readUInt32LE(4)+8!==webp.length ||
          webp.toString('ascii',8,12)!=='WEBP') return reject(new Error('WebP 数据不完整 '+name))
      if (mascot && (webp.toString('ascii',12,16)!=='VP8X' || !(webp[20]&0x10)))
        return reject(new Error('吉祥物透明通道丢失 '+name))
      resolve(webp)
    })
    proc.stdin.on('error',err=>{if (err.code!=='EPIPE') reject(err)})
    proc.stdin.end(input)
  })
}

// 用内存管道转换，避免覆盖原图和产生临时文件。结果沿用输入顺序，保证清单稳定。
export async function optimizeReleaseImages(images) {
  const names = Object.keys(images)
  const converted = new Array(names.length)
  let next = 0
  async function worker() {
    while (next<names.length) {
      const i = next++, name = names[i]
      converted[i] = [name, await encode(name,images[name])]
    }
  }
  await Promise.all(Array.from({length:Math.min(4,availableParallelism(),names.length)},worker))
  return Object.fromEntries(converted)
}
