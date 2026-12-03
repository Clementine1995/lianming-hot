# 联名速递（lianming-hot）

轻量的「品牌 × IP 联名 / 周边」信息采集站。每天自动收集最新的联名信息（茶饮咖啡、游戏、动漫、潮玩卡通等年轻人喜欢的 IP），过滤掉「传闻 / 未定」和过期旧文，写入云数据库，通过一个静态网页展示，按 IP 类型分类 + 国内 / 海外分区。

## 核心特点

- **只收官方已确认**：标题须含「× / 联名 / 联动 / 携手 / 周边」，剔除「传闻 / 网传 / 或将 / 疑似 / 据传 / 爆料」等未定内容
- **时效性**：采集层 90 天窗口，展示层默认 30 天（可切 7 天 / 30 天 / 全部）
- **事件驱动、不写死 IP 名单**：新游戏、新动漫 IP 自动进来

## 架构

```
定时采集（每天早 8 点） → 过滤 → 云数据库 → 静态网页展示
```

## 信源

| 信源 | 说明 |
|---|---|
| SocialBeta 5 标签 | 品牌 × IP 联名（主力） |
| 游民星空搜索 | 游戏联名（游戏主力） |
| 游研社「游研上新」 | IP 授权 / 官方周边上新（补充） |
| 新创华「品牌授权」 | 日漫授权动态，遍历 15 个 IP（柯南 / EVA / 初音未来 / 奥特曼 / 假面骑士 / 哥斯拉 等） |
| 搜索兜底 | 品类词扫描（「国漫 联名」「日漫 联名」「动漫 周边 上新」等），不依赖枚举 IP 名单 |

## 本地运行

```bash
npm install
npm run collect   # 采集并写入 data/lianming.json
```

## 目录结构

```
lianming-hot/
├── index.html          # 展示网页（静态，读云数据库渲染）
├── sources.json        # 信源配置（加信源只改这里，不改代码）
├── package.json        # type: module；scripts: { collect: node src/collect.js }
└── src/
    ├── collect.js      # 采集脚本（抓取 + 过滤 + 去重）
    ├── split.js        # brand / ip_name 拆分（《》>英文>词典>动词切分）
    └── categorize.js   # 分类规则（game/anime/toy/other）
```

## 技术栈

- Node.js 22（原生 fetch + cheerio，无构建步骤）
- ESM（`"type": "module"`）
- 云数据库 + 静态网页（WorkBuddy Cloud）

## 约定

- **不写死 IP 名单**：信源按「联名事件」收录，新 IP 自动进来
- **去重**：`ON CONFLICT (url) DO NOTHING`，`url` 列 UNIQUE
- **海外分区**：`region` 字段，新创华「海外消息」tab 直接归 `overseas`
