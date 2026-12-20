// 开发时直接读取原图。正式打包时填入 WebP 路径和各自的缓存版本。
export const picks = ['29117','29096','29131','29152','29081','29143','16.html','1796385872129289.html','29151','29100','28961','18.html','29055','28996','29178','29190','29194']
const paths = {}

export function mediaUrl(name) {
  return new URL(paths[name] || name, import.meta.url).href
}
