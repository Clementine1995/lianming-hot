// 只去掉独立末行或句尾带标签的联系邮箱，原文过长时不缩短。其余内容仍须过完整隐私检查。
export function cleanBody(body) {
  if (!body || body.length>5200) return body
  return body.replace(/(?<=[。！？；\n])\s*(?:媒体|商务)?联系邮箱\s*[：:]\s*[\w.+-]+@[\w.-]+\.[a-z]{2,}[。.]?\s*$/i,'').trimEnd()
}
