# 联名速递（lianming-hot）

**2.0 上线准备**　使用 Node.js 24。日常界面改动运行 `npm test` 和 `npm run release:build`。涉及迁移时运行 `npm run release:prepare`，只读云端，在内存 PostgreSQL 演练，生成独立发布目录。详见 [WorkBuddy 上线与回退手册](guide/RELEASE.md)。正式发布只选指定静态目录，禁止上传整个仓库。

轻量的「品牌 × IP 联名 / 周边」信息采集站。每天自动收集最新的联名信息（茶饮咖啡、游戏、动漫、潮玩卡通等年轻人喜欢的 IP），过滤掉「传闻 / 未定」和过期旧文，写入云数据库，通过一个静态网页展示，按 IP 类型分类 + 国内 / 海外分区。

## 核心特点

- **只收官方已确认**：标题须含「× / 联名 / 联动 / 携手 / 周边」，剔除「传闻 / 网传 / 或将 / 疑似 / 据传 / 爆料」等未定内容，另剔除评论 / 盘点 / 八卦 / 闭店新闻类噪声文
- **时效看活动期，不只看发文日**：采集层 90 天发文窗口，但活动未结束 / 尚未开始的条目一律放行；展示层默认「活动期相交」窗口（可切近 7 / 30 / 90 天官宣 / 全部）
- **事件驱动、不写死 IP 名单**：新游戏、新动漫 IP 自动进来
- **跨源去重**：url 去重之外按指纹（品牌+IP+开始日；无开始日退品牌+IP+发文年月；再缺退归一化标题）合并同一联名的多家报道，保留溯源
- **brand/ip 方向查表不猜**：IP 词表与品牌词表分开（`src/dicts.js`），只有「左侧命中 IP 表 + 右侧命中品牌表」这种角色冲突才调换方向；缩写别名（柯南→名侦探柯南、EVA→新世纪福音战士）统一归一

## 快速开始

环境：**Node.js 22+**（采集脚本用原生 fetch；报 `fetch is not defined` 就是 Node 太旧）。预览服务 `npm run preview` 不挑 Node 版本。

```bash
npm install

# 1) 采集：抓取信源 → 过滤 / 去重 / 打标 → 写 data/lianming.json + coverage.json
npm run collect

# 2) 生成本地预览数据（data/lianming.json → assets/preview-data.js）
node src/make-preview.js

# 3) 起本地预览服务（127.0.0.1:8321，PORT 环境变量可改端口）
npm run preview

# 4) 未知 IP / 品牌候选（不写词表，只出 data/candidates.json + .md 供人工确认）
npm run candidates            # 可加 -- --min=2 --top=20；--strict 恢复「含已知实体直接丢」的旧口径
```

打开 <http://127.0.0.1:8321/index.html?preview=1> 即可看到五视图（雷达 / 日历 / IP 图谱 / 采集台 / 收藏夹）。

**只想看页面、不想起服务**：直接双击 `index.html` 也行——`file://` 打开时自动使用本地预览数据。

预览数据说明：

- `assets/preview-data.js` 仅在 `file://`、URL 带 `?preview=1`、或云 SDK 缺失时使用；**线上页面读云数据库**，与预览数据无关
- 改了采集字段 / 重跑 collect 后记得重跑 `node src/make-preview.js`，否则本地预览与线上口径不一致
- 判断「漏没漏」看 `data/coverage.json`（各源 raw/kept、过滤计数、缺字段统计）和网页采集台，别靠感觉

## 架构

```
每天早 8 点定时自动化（或本地 npm run collect）
        ▼
采集：SocialBeta 8 入口 + 游民星空搜索 + 游研社上新 + 新创华 15 IP + 360资讯定向 + 搜索兜底
        ▼
过滤：传闻/噪声剔除 → 官方已确认 → 时效（发文窗口 或 活动未结束/未开始）→ url 去重 → 指纹合并
        ▼
enrich：brand/ip 拆分 → 活动期抽取（标题优先，缺日期抓正文补抽）→ 10 类 IP + 品牌赛道
        ▼
写库：collabs 表（ON CONFLICT(url) DO NOTHING）；本地另写 data/*.json
        ▼
展示：index.html + assets/app.js 全量分页读库 → 客户端筛选
```

## 信源

| 信源 | 说明 |
|---|---|
| SocialBeta 8 入口 | 案例总索引 + 7 标签（跨界联名 / 联名产品 / IP联名 / 游戏IP / 动漫IP / 品牌周边 / 跨界营销），主力 |
| 游民星空搜索 | 游戏联名，all + shouyou 双频道（只搜手游会漏网游 / 单机 / 硬件联名） |
| 游研社「游研上新」 | IP 授权 / 官方周边上新（补充，低频） |
| 新创华「品牌授权」 | 日漫授权动态，遍历 15 个 IP × 国内海外 × 3 页（柯南 / EVA / 初音未来 / 奥特曼 / 假面骑士 / 哥斯拉 等） |
| 搜索兜底 | 品类词扫描（「国漫 联名」「日漫 联名」「动漫 周边 上新」等）+ 动态时间扫，不依赖枚举 IP 名单 |
| 360资讯·定向扫描 | 本地 search 型源：品类词 + 季节词（圣诞/跨年/春节）扫近 7 天资讯，补未来联名预告；时效靠客户端时间戳硬过滤 |

固定源配置在 `sources.json`，加信源只改配置不改代码（新信源类型才需要加 parse 函数）。

## 目录结构

```
lianming-hot/
├── index.html             # 展示网页骨架（五视图容器）
├── assets/
│   ├── app.js             # 前端逻辑（全量拉取 + 客户端筛选/排序/搜索/收藏/日历/采集台）
│   ├── app.css            # 样式（含响应式）
│   └── preview-data.js    # 本地预览数据（make-preview.js 生成）
├── sources.json           # 信源配置
├── db/migration.sql       # collabs 表升级 DDL + 回填（云侧执行，见下）
├── data/                  # 采集输出（gitignore）：lianming.json / coverage.json / period-cache.json
└── src/
    ├── collect.js         # 采集脚本（抓取 + 过滤 + 去重 + enrich + 正文补抽）
    ├── dicts.js           # 词表：IP 表 / 品牌表 / 角色不明 + 缩写别名（方向判定查表用）
    ├── split.js           # brand / ip_name 拆分（《》>英文>词典>动词切分 + 方向查表校正）
    ├── candidates.js      # 未知 IP / 品牌候选探测（npm run candidates，只提示不写词表）
    ├── categorize.js      # 10 类 IP 分类 + 品牌赛道（只打标，不决定采集范围）
    ├── period.js          # 活动期抽取（标题 / 正文两层，只认明写日期）+ 阶段推断
    ├── make-preview.js    # 采集结果 → 预览数据
    └── serve.js           # 本地静态预览服务（npm run preview）
```

## 技术栈

- Node.js 22+（原生 fetch + cheerio，无构建步骤）、ESM（`"type": "module"`）
- WorkBuddy Cloud：云数据库 `collabs` 表 + 静态网页发布 + 每日定时自动化

## 云侧操作（需在 WorkBuddy 会话执行）

本地 Qoder / CLI 会话没有 genie-baas 工具，以下步骤见 [AGENTS.md](AGENTS.md) 第四、七、八章：

1. `mode:"migrate"` 执行 `db/migration.sql`（新增活动期 / 赛道 / 指纹等列，全部 IF NOT EXISTS 可重复执行）
2. 采集结果写库（空日期写 NULL，不能写空字符串）
3. 重新发布网页：`index.html` 与 `assets/` 一起发；**只改数据不用重新发布**
4. 每日自动化 prompt 与 `collect.js` 口径保持同步（过滤 / 新列 / 时效 / 合并 / 正文补抽）

## 约定

- **不写死 IP 名单**：信源按「联名事件」收录，新 IP 自动进来；词典只用于打标
- **去重**：`ON CONFLICT (url) DO NOTHING`（url UNIQUE）+ 指纹部分唯一索引跨源合并
- **日期不猜**：start/end_date 只认标题 / 正文明写的日期（含空格 / 括号 / 活动动词格式容错）；两类推断都在 date_source 标注：明说「现已发售」→ 官宣日下界，「X月底 / 初 / 中旬」→ 近似日期
- **预告不堆积**：纯预告（upcoming 且无活动期）发文窗口收紧到 30 天，其余 90 天；活动未结束 / 尚未开始的条目一律放行
- **海外分区**：`region` 字段；新创华由 tab 决定（1=cn、2=overseas），已知海外活动即使标题没写地区也手动标 overseas
- 更完整的踩坑约定（前端 data-on/data-open、窄屏 sticky、相对日期解析等）见 [AGENTS.md](AGENTS.md) 第五章
