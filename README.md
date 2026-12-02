# Record Card to Canvas

Convert Markdown record cards into compact text cards on an Obsidian Canvas, sorted into colored groups by type.

> 中文说明：把「书 / 电影 / 剧集 / 播客 / 旅行 / 技术」等记录卡片 md，自动转换成 Canvas 上的紧凑文字卡，并按类型放进对应颜色的分组框。适合做书影音墙、旅行地图墙、技术笔记墙。

## Effect / 效果预览

Canvas 卡片墙（居中标题 + 创作者 + 封面 + 一句话描述）：

![Canvas 卡片墙效果](images/canvas-preview.png)

在 md 里填好字段、勾选开关即可生成新卡：

![记录卡片编辑效果](images/record-card-preview.png)

Complete sample files are in [`example/`](example/): a canvas with six group frames and a filled-in record card template.

## Why / 用途

Obsidian Canvas 原生拖入 md 只会生成一个 **file 节点**——显示整篇笔记的阅读视图，带属性表、没有固定尺寸，无法形成整齐的卡片墙。而且官方 Canvas 不支持把 md 自动转成文字卡、更不会按类型分类摆放。

这个插件补上这一环：以 md 作为唯一数据源，生成**内容快照式的文字卡**（`type: text`），自动按类型归入对应分组框。改 md、再触发一次，就得到一张新的独立卡片，旧卡不受影响。

## How it works / 基于什么

- **Obsidian 插件 API**：用公开的 `Plugin`、`TFile`、`Vault.read/modify`、`addCommand`、`addSettingTab` 等接口，不依赖任何内部（undeclared）API。
- **JSON Canvas 1.0 格式**：`.canvas` 文件本质是标准 JSON。插件直接读写其中的 `nodes` 数组，新建 `type: "text"` 节点、自动排布坐标、必要时扩展分组框尺寸。这是它不依赖 Canvas 内部 API 的关键，Obsidian 升级不易失效。
- **纯 frontmatter 驱动**：类型、名称、创作者、完成日期、封面、一句话等全部读自笔记顶部的 YAML，不解析正文结构。
- **纯前端**：不使用 Node.js / Electron API，`isDesktopOnly: false`，桌面端和移动端都可运行。

## Prerequisites / 前置条件

| 条件                 | 说明                                                                       |
| ------------------ | ------------------------------------------------------------------------ |
| Obsidian 1.4.0+    | 需要原生 Canvas 功能（核心插件）                                                     |
| **Canvas 核心插件已启用** | 设置 → 核心插件 → Canvas。Canvas 是 Obsidian **内置**核心插件，**不需要**安装任何第三方 Canvas 插件 |
| 一个 `.canvas` 文件    | 里面事先建好分组框（group 节点），分组标题含类型关键词，例如 `2026 Movies · 电影区`                    |
| 记录卡片 md            | 按下方字段规范写的笔记                                                              |

> 注意：插件**不会**自动创建分组框。画布里必须先有对应类型的 group 节点，卡片才有去处。找不到匹配分组时会在右下角提示并跳过。

## Installation / 安装

### 手动安装

1. 从 [Releases](https://github.com/keonholuv/record-card-to-canvas-source/releases) 下载 `main.js`、`manifest.json`
2. 在 vault 下新建目录 `.obsidian/plugins/record-card-to-canvas/`
3. 把两个文件放进去
4. 重启 Obsidian → 设置 → 第三方插件 → 关闭安全模式 → 启用 **Record Card to Canvas**

### BRAT（跟随仓库更新）

安装 [BRAT](https://github.com/TfTHacker/obsidian42-brat) 插件，添加本仓库地址 `keonholuv/record-card-to-canvas-source`，即可自动获取最新版本。

## Usage / 用法

### 1. 准备画布分组框

在 Canvas 上新建一个分组框，标题里带上类型关键词。默认识别规则：

| `类型` 字段值 | 分组标题需包含（不区分大小写）  |
| -------- | ---------------- |
| 书        | `Books` 或 `书籍`   |
| 电影       | `Movies` 或 `电影`  |
| 剧集       | `剧集` 或 `TV`      |
| 音乐       | `音乐` 或 `Music`   |
| 旅行       | `旅行` 或 `Travel`  |
| 技术       | `技术` 或 `Tech`    |
| 播客       | `Podcast` 或 `播客` |

分组框的颜色会被新卡继承。卡片从该组最后一张之后开始排，满行自动换行，分组框自动长高。

### 2. 写一张记录卡片

复制 [`example/记录卡片.md`](example/记录卡片.md)，填入字段：

```yaml
---
类型: 电影
名称: 沙丘
创作者: 丹尼斯·维伦纽瓦
完成日期: 2026-01-17
评分: "9"
状态: 完成
封面: 封面/电影/沙丘.jpg
加入画布: false
---

<h2 align="center">2026 沙丘</h2>

<p align="center">丹尼斯·维伦纽瓦</p>

![](封面/电影/沙丘.jpg)

> 三小时的沉浸
```

生成的卡面从上到下四段：**居中加粗的「年份 + 名称」标题 → 居中常规字号的创作者 → 封面 → 引用块描述**。没有创作者的条目（如城市、技术分类）省略第二段。

### 3. 生成卡片（三种方式，任选）

**方式 A · 勾选开关（推荐，可反复使用）**

把 `加入画布` 改成 `true` 并保存 → 自动生成一张新卡 → 开关自动复位为 `false`。改掉 md 内容再勾一次，就生成下一张新卡。卡片是内容快照，旧卡不会被后续修改影响。

**方式 B · 拖拽**

把 md 从文件列表拖进 Canvas → 生成的 file 节点会自动被替换成文字卡并归入对应分组。注意：拖到已有卡片上会变成嵌入引用，要拖到空白处。

**方式 C · 命令 / 按钮**

命令面板运行 `立即把当前记录卡片生成一张新卡`，或点左侧边栏的网格图标。另有 `重新扫描当前画布` 用于手动触发拖拽转换。

## Fields / 字段说明

| 字段     | 用途                         | 示例                    |
| ------ | -------------------------- | --------------------- |
| `类型`   | 决定进哪个分组框（必填）               | `电影`                  |
| `名称`   | 标题主文字；留空则取文件名              | `沙丘`                  |
| `创作者`  | 标题下方的居中文字；书=作者、影视=导演、播客=主播 | `丹尼斯·维伦纽瓦`            |
| `完成日期` | 只取年份数字显示在标题里               | `2026-01-17` → `2026` |
| `封面`   | 三种写法见下表                    | `封面/电影/沙丘.jpg`        |
| `一句话`  | 卡面描述；留空则自动抓正文第一个引用块        | `三小时的沉浸`              |
| `加入画布` | 生成开关，布尔值                   | `false`               |

`封面` 支持的三种写法：

- 在线图片：`https://example.com/cover.jpg`
- vault 相对路径：`封面/电影/沙丘.jpg`
- wiki 嵌入：`![[封面/电影/沙丘.jpg]]`

没有封面时显示 `【封面】` 占位符。    

## Settings / 设置

设置 → 第三方插件 → Record Card to Canvas：

| 设置项       | 说明                              |
| --------- | ------------------------------- |
| 勾选字段自动生成  | 关闭后，勾选 md 开关不再触发                |
| 触发字段名     | 默认 `加入画布`；想用 `公开` 等其他布尔字段触发可在此改 |
| 拖拽自动转换    | 关闭后，拖进画布的 md 不再自动转文字卡           |
| 类型字段名     | 默认 `类型`                         |
| 卡片宽度 / 高度 | 默认 240 × 310                    |
| 分组匹配规则    | JSON，类型 → 分组标题关键词数组，可自由增删类型     |

改设置后重启 Obsidian 生效。

## Limitations / 已知限制

- 插件改的是磁盘上的 `.canvas` 文件。生成新卡后若画布标签页还开着且没刷新，关掉重开即可看到。
- `findTargetCanvas` 会优先写入当前打开的画布，否则扫描 vault 中第一个含匹配分组的画布；多画布场景请确认目标。
- 卡片是**快照**，不会随 md 后续编辑自动同步——这是刻意设计，保证同一模板可反复生成不同记录。
- frontmatter 解析支持简单标量（字符串、布尔值、带引号的值），不支持复杂嵌套 YAML。
- 生成的新卡会放在该分组现有卡片之后；如需插入到中间，请在 Canvas 里手动拖动。

## License / 许可证

[MIT](LICENSE) © 2026 keonholuv
