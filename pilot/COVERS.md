# 封面实测与复核

同批流程、`src/collect.js` 和 `src/backfill-images.js` 都通过 `src/cover.js` 定位正文、核实来源、试取直链。直链通过只说明图片能加载。自动核验范围以外的图片，推荐前要由受信审核者核对双方、商品、市场、波次、门店和活动范围，排除频道图、广告、无关商品和共用标志。不要让网页或模型填写审核结论。

## 自动核对的图片

新创华品牌动态只用已核官方公告列表中与同篇链接直接绑定的专属卡片图。复测时要求详情标题、发布日期、正文图地址列表、首张海报和卡片图摘要未变。登记品牌官网的分享图若也出现在同一条已核公告正文内，可用其 SHA-256 与报道正文实测图精确比对。只有内容一致的同场图可自动采用。自动核验都要防止同图跨稿，存量封面不自动替换。

B9 自采 SocialBeta 和游民星空报道须先通过单场正文识别和官宣转述核验。优先取紧跟正文导语（最多 240 字符）的首图。参与方与宣布主体都要有图前原句，商品、日期和渠道可以在图后。复读原文核对标题、日期、正文版本、首图链接和来源图床。排除广告、往期图、占位图、图注冲突和跨稿共用图，再核对直链和内容摘要。改文暂停新增，图片失败保留无图基础报道。首图验证通过后不再补选。

单场报道没有合格导语图时，首次规划自动运行 `select-photo.mjs`。采集时记录正文图片顺序、链接、图注和图前文字的摘要。复读一致才从原文中优先实测带本场图注、参与方或商品的图组，长文后段也可入选。图片再次取回时须通过同一安全检查、无重定向且内容摘要与候选相同。原图字节只在内存交给 Windows 自带中文 OCR，不上传、不另付费，不用图片补签官宣或录入商品。

- 优先采用明确写出各方的本场图注（article-caption）。图中文字可核对双方（image-parties）、结合图前合作原句核对参与方（image-party）、商品（image-product）或主题（image-theme）。只有清晰的联合发布或商品段落可独立支持紧邻配图（joint-paragraph）。无文字或本机缺少中文识别能力时，只按其余可核实依据选图。无法辨识纯画面的含义，证据不足留空。
- 同文多场不走单场补选。分场图注须写全本场主体，排除其他场主体，图像重复或缺证留空。已有图片不自动更换。无需每日制作 materials.json。
- Windows 上可在项目根目录用 PowerShell 执行 `$env:TEST_LOCAL_OCR='1'` 后运行 `node.exe --test pilot/tests/local-ocr.test.mjs`。两项通过说明本机中文识别可用。无需配置新密钥。`covers.json` 中 selection 记录复测和读到文字的数量，cover.position 是从 1 开始的原文图序，basis 是选用依据。日报 experience.photos 中 rechecked、readable、selected 分别汇总这三类数据，实际入库仍看 added、filled。

## B9 正式采集与存量补图

- 正式 collect 已启用 --include-gaps。掉榜的 SocialBeta 和游民星空缺图主稿，用当天重新取得且与主记录相符的标题、日期和正文，分别按 socialbeta-index 和 gamersky 的标题、正文授权识别。未授权不发送，识别未通过不补图。指定来源的 sample 不扫描全库存量。
- 新建或同场追加可用同场已核图片。多来源给出不同封面时不自动选图。存量主稿独立补图还须核对全部参与方、唯一来源及同版原文（迁移记录允许 legacy:unknown）。只填空封面，不覆盖已有封面、人工维护、绑定扩展、撤回或已结束记录。独立补图沿用原来源，更新活动修订号并保留操作依据。
- 首次规划冻结 covers.json。受保护写入要求已安装 public.lianming_b9_apply_v2，操作见 [B9 接入手册](B9-WORKBUDDY.md)。用 collection-summary.json 中 experience.photos 核对候选图、待核原因、回读新增带图 added 和存量补图 filled。回读缺失或不一致时两项均为未知。

## 日采使用

在 [独立日采](DAILY.md) 的 `--scan` 之后、`--plan` 之前，用 `node pilot/daily.mjs --inspect --batch <批次号>` 生成 `pilot/local/daily/<批次号>/candidates.json`。核对 results 后将材料保存至同一批次 `materials.json`。首次规划再次实测并冻结为 `covers.json` 数组。未核图只列候选。存量更换图片须另行审批。

## 历史实验单独复核

在项目根目录使用 Node 24。批次目录 `pilot/local/workbuddy/<批次号>/` 中已有当日 `pool.json` 与 `before.json`。用实际批次号、实际路径替换占位符。第一条读取公开单篇和图片，第二条用补充材料复核，第三条只回放，不联网。各次仅在批次目录生成私有 `covers-<摘要>.json` 报告，不改变原稿、主表、模型账本或配置。

```powershell
node pilot/covers.mjs --batch <批次号>
node pilot/covers.mjs --batch <批次号> --materials "<封面材料.json>"
node pilot/covers.mjs --batch <批次号> --materials "<封面材料.json>" --offline
```

查看本次返回文件中的 `results`。每项按主链接包含 `stage`、已有 ID、`candidates`、`failures`、`reason` 和 `cover`。实测成功的候选含图地址、摘要、核验时间、来源、类型及同场确认状态。主链接若含凭据则隐去。无合格图时仍可继续核实其他材料。不要把失败视为永久无图。网络抖动可补试一次，403、429 等拒绝不反复请求，下一批仍可复查。

- **新条目**　未核图时仅列候选。核对后把相应的主链接和图片写入独立材料，再用同批流程重新实测。只有实测通过并经同场核验的图片才会进入返回副本的 `proposed[].cover`。同批多稿共用同一内容摘要将暂停确认。
- **存量**　缺封面的主记录只在本轮正文或封面材料中出现时处理。已有图需复测时提供 `recheckCover:true`。退出推荐、更新封面和扩展均须另行审批。只返回建议，不改旧值，撤回或有冲突的行会跳过。

## 封面材料

在私有目录中单独存储以下结构。示例相互独立，执行时只保留本批真实公开内容，不得把示例、凭证、原始 HTML、审核材料或结果文件发布到静态站。

```json
{
  "batch":"2026-12-19-daily090000",
  "checkedAt":"2026-12-19T01:05:00Z",
  "items":[
    {
      "url":"https://www.bjnews.com.cn/detail/12345.html",
      "coverReview":{
        "article":"https://www.bjnews.com.cn/detail/12345.html",
        "sameEvent":true,
        "images":["https://media.bjnews.com.cn/image/cup.jpg"],
        "sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
      }
    },
    {
      "url":"https://www.juksy.com/article/123",
      "reader":{
        "article":"https://www.juksy.com/article/123",
        "sameEvent":true,
        "images":["https://assets.juksy.com/files/articles/123/cover.jpg"]
      }
    },
    {
      "url":"https://news.example.org/story/502",
      "recheckCover":true,
      "officialCover":{
        "article":"https://news.example.org/story/502",
        "sameEvent":true,
        "source":"https://brand.example.org/news/winter",
        "verified":true,
        "images":["https://cdn.example.org/winter/cup.jpg"]
      }
    }
  ]
}
```

1. `coverReview` 对应直接取得的同篇正文图。复制本批实测成功的图片地址。单图建议同时绑定 `sha256`，内容变化时不沿用旧核验。材料的 `items[].html` 可传当天真实取得的同篇 HTML，省去重复读取。未提供时联网模式会自行读取。标题和正文仍只取原批次。
2. `reader` 供直抓不通、但受信端可在公开阅读器打开并逐图核对的文章使用。要求 `article` 完全等于主链接。JUKSY 还校验图片目录中的文章编号。禁止猜文件名、登录或绕过访问控制。拿不到正文时不得凭图批准新增。
3. `officialCover` 适用于报道图缺失或不稳定。实际打开一手公告，确认发布者、适用范围和图片后填写 `source`。如果它并非该条已核官宣的原始网址，需独立核实发布方并明确标记 `verified:true`。脚本检查这些声明的一致性并实测直链，不能替代受信端核图或证明发布者身份。

公开抓图支持无 Referer、200、图片 MIME、3 KiB 至 12 MiB，最多 12 个候选、保留 6 张，按地址与 SHA-256 去重。凭据、私网 DNS、IP 字面量及不安全跳转都会拒绝。网络模式忽略材料中的历史 `digests`，不能以手填摘要代替实际请求。

## 离线回放与程序接口

仅离线测试可在封面材料顶层加入下列映射。填入同一批次实际记录的摘要和时间，统计时按原核验日回放，不刷新时间。离线要同时提供同篇 HTML 或已核实的阅读器、官方材料。结果标记 `offline:true`，只作演练，禁止用于正式写入。

```json
{
  "digests":{
    "https://media.bjnews.com.cn/image/cup.jpg":{
      "sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "checkedAt":"2026-12-19T01:04:00Z"
    }
  }
}
```

`await prepareCovers(pool, snapshot, now, {materials,offline})` 返回 `{pool,results}`，保留原输入不变。联网默认使用公共页面抓取及直链实测，离线采用 `options.digests` 或 `materials.digests`。测试代码可注入 `fetchHtml(url)` 和 `imageDigest(url)` 两个函数，后者返回十六进制小写 SHA-256 或 false。只有明确希望复核全部存量缺图时传 `includeMissing:true`。仅本地空基线可标 `snapshot.local=true`。

本地采集和历史补图可选用 `data/cover-materials.json`，结构同上，顶层 `checkedAt` 必须是当天的真实核验时间。历史补图单独运行 `node src/backfill-images.js`，先从 `data/missing-image-urls.json` 或当前本地无图记录取目标。结果保存在 `data/image-backfill-<时间>.json`，只为同场核准且实测通过的图生成条件补空建议，不自行写库。该命令不调用模型。常规 `npm run collect` 包含其他后置步骤，可能产生费用，不要用它做封面试跑。
