// 只做本地静态打包。与 README 共用发版提示词，不把操作说明放入 live。
import { execSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { releaseFiles } from './serve-release.js'
import { retiredFiles } from './release-retired.js'
import { hash, revisionOf } from './release-layout.js'

process.chdir(resolve(import.meta.dirname, '..'))
const handoff = resolve('data/releases/workbuddy-publish.txt')

async function pack() {
  mkdirSync('data/releases', { recursive: true })
  // release:build 在校验前就会更新 latest.json，先让上次的发版指令失效。
  writeFileSync(handoff, '本次打包尚未通过全部校验，请勿发布。\n')
  if (Number(process.versions.node.split('.')[0]) < 24) throw Error('请安装 Node.js 24。')
  if (!existsSync('node_modules/cheerio')) throw Error('请先在项目根目录运行 npm ci。')
  for (const file of ['data/cloud-snapshot.json', 'data/migration/latest.json']) {
    if (!existsSync(file)) throw Error('缺少 ' + file + '，请按 README 恢复同批校验资料。')
  }
  const readme = readFileSync('README.md', 'utf8')
  const prompt = readme.match(/<!-- workbuddy-publish -->\s*```text\r?\n([\s\S]+?)\r?\n```/)?.[1]
  if (!prompt) throw Error('README.md 中缺少 WorkBuddy 发版提示词。')

  for (const command of ['npm test', 'npm run release:build', 'npm run release:check']) {
    console.log('\n正在运行 ' + command)
    execSync(command, { stdio: 'inherit' })
  }

  // 只有通过正式预览的逐文件校验后，才归档清单并生成交接材料。
  const { revision, assets } = await releaseFiles()
  const root = resolve('data/releases')
  const live = resolve(root, revision, 'live')
  const manifest = JSON.parse(readFileSync(resolve(root,'latest.json'),'utf8'))
  if (manifest.revision !== revision || revisionOf(manifest.files) !== revision) throw Error('发布清单已变化')
  const retired = retiredFiles(root,manifest)
  const history = resolve(root,'manifests')
  mkdirSync(history,{recursive:true})
  const archive = resolve(history,revision+'.json')
  if (!existsSync(archive)) writeFileSync(archive,JSON.stringify(manifest,null,2),{flag:'wx'})
  else if (revisionOf(JSON.parse(readFileSync(archive,'utf8')).files) !== revision) throw Error('存档清单不符')
  const checklist = JSON.stringify(retired,null,2)
  writeFileSync(resolve(root,'workbuddy-retired.json'),checklist)
  const size = [...assets.values()].reduce((sum,file)=>sum+file.body.length,0) / 1048576
  const summary = [
    '项目目录  ' + process.cwd(),
    '本次指定版本  ' + revision + '（已通过本地校验，正式包共 ' + assets.size + ' 个文件，' + size.toFixed(2) + ' MiB）',
    '正式包目录  ' + live,
    '待核对清单  data/releases/workbuddy-retired.json  SHA-256 ' + hash(checklist),
  ].join('\n')
  writeFileSync(handoff, summary + '\n\n' + prompt + '\n')
  console.log('\n打包成功，尚未上线。\n' + summary + '\n请复制以下文件的全文发给 WorkBuddy\n' + handoff)
}

pack().catch(error => {
  console.error('\n打包失败，请勿发布。' + error.message)
  process.exitCode = 1
})
