// 兼容历史调用方。命令行与其他调度器始终进入相同的本地程序。
import {fileURLToPath} from 'node:url'
export { dailyBatch, historyIndex, processBatch } from './batch.mjs'

if (process.argv[1]===fileURLToPath(import.meta.url)) {
  const {main}=await import('./daily.mjs')
  await main()
}
