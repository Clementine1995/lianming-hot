# 封面实测与复核

同批流程、`src/collect.js` 和 `src/backfill-images.js` 都通过 `src/cover.js` 定位正文、核实来源、试取直链。直链通过只说明图片能加载。自动核验范围以外的图片，推荐前要由受信审核者核对双方、商品、市场、波次、门店和活动范围，排除频道图、广告、无关商品和共用标志。不要让网页或模型填写审核结论。

## 自动核对的图片

新创华品牌动态只用已核官方公告列表中与同篇链接直接绑定的专属卡片图。复测时要求详情标题、发布日期、正文图地址列表、首张海报和卡片图摘要未变。登记品牌官网的分享图若也出现在同一条已核公告正文内，可用其 SHA-256 与报道正文实测图精确比对。只有内容一致的同场图可自动采用。自动核验都要防止同图跨稿，存量封面不自动替换。

自采 SocialBeta 和游民星空单篇报道通过官宣转述审核时，首句须为核实的官宣原句。只取紧接这段导语的首张正文图，核对来源图床、正文版本与首图链接，排除广告、资料图、占位图和跨稿共用图，再实测直链。正文或日期变更暂停新增，未通过图片检查则保留无图基础报道。此规则依靠图文位置和原稿一致性判断，不做图像语义识别。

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
