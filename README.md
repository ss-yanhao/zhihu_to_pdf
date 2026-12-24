# 知乎回答转 PDF

一个 Chrome / Edge Manifest V3 扩展。它会提取知乎回答正文，生成干净的独立预览页，再调用浏览器打印功能保存为 PDF。

## v0.5.0 新增

预览页新增「下载 MD 文件」，与打印导出 PDF 用同一份内容、同一个文件名，一键下载 .md。「存入 ima 知识库」改为文件直传，逻辑拆成两步：①把目标内容生成 md 文件（`buildMarkdownFile`）②把文件上传到 ima 目标位置（`uploadFileToIma`：`check_repeated_names` 重名检查 → `create_media` 取 COS 临时凭证 → 浏览器直传腾讯云 COS → `add_knowledge` 挂 `media_type=7` 文件条目）。知识库里以 .md 文件形式存在（title = 文件名含扩展名），同名文件自动追加时间戳保留两份；MD 超过 10MB 在本地拦截。

## v0.4.0 新增

预览页新增「存入 ima 知识库」：走 ima OpenAPI（Agent 接口）两步直写——`import_doc` 建 Markdown 笔记 → `add_knowledge` 挂到默认知识库。扩展选项页（弹窗内「ima 转存设置」按钮或右键扩展图标 → 选项）配置 Client ID / Api Key / 默认知识库，支持一键拉取知识库列表与测试连接；凭证仅存本机 chrome.storage.local，不进代码与仓库。配套新增 `md.js`（回答 → Markdown，公式还原为 TeX 源码），转换依赖 MIT 协议的 turndown。

## v0.3.0 新增

预览页工具栏新增“标题”和“文件名”输入框，导出前可编辑：标题实时更新 PDF 首页大标题；文件名用于“另存为 PDF”的默认文件名和下载 HTML，默认格式为「标题-作者名的回答」（多回答为「标题-第一作者等的回答」，无作者信息回退「标题 - 知乎回答」），留空按默认格式；文件名跟随标题实时更新，手动编辑过文件名后停止跟随。

标题取值同步修复：自动读取回答所属的问题，来源优先级为问题页标题 → 回答卡片自身的问题标题链接（首页信息流等页面）→ JSON-LD 结构化数据 → 带问题链接的 h1 → og:title → 页面标题；并拒绝“知乎 - 有问题就会有答案”等网站默认标题与侧边栏噪声。

## v0.2.1 修复

修复 MathJax 公式同时出现“可见 SVG + 带滚动条的 MathML 副本”的问题。新版会在渲染器实际启动后关闭 Assistive MathML，并在插入公式、生成独立 HTML 和 CSS 三个层面清理或隐藏遗留副本。

## 功能

- 导出当前回答：适合具体回答页，也会优先选择当前视口中的回答。
- 导出本页已加载回答：适合问题页批量导出；只导出已经滚动加载到 DOM 中的回答。
- 保留常见正文结构、图片、普通链接、代码块和表格。
- 修复知乎直答、引用标记等带小图标的行内链接，不再因为 SVG / 图片样式而强制换行。
- 内置 MathJax SVG 渲染器，可从知乎常见的 `data-tex`、`.ztext-math`、KaTeX annotation 和旧式 equation 图片链接中恢复并重新渲染公式。
- 公式只保留一份可见 SVG；移除 MathJax 的辅助 MathML 副本，避免重复公式和原生滚动条。
- 可选 A4 / Letter、字号、是否保留图片和来源链接。
- 导出前可编辑 PDF 首页标题与保存文件名。
- 一键下载 Markdown 文件，或把 .md 文件直传 ima 知识库（OpenAPI 直连，默认知识库可配置）。
- 可额外下载独立 HTML；公式会以自包含 SVG 保留。
- 不上传回答内容；提取和预览都在本地浏览器内完成。

## 安装

1. 解压本项目。
2. 在 Chrome 打开 `chrome://extensions/`；Edge 打开 `edge://extensions/`。
3. 打开右上角“开发者模式”。
4. 点击“加载已解压的扩展程序”。
5. 选择本项目根目录，也就是包含 `manifest.json` 的目录。

已经加载过旧版本时，先在扩展页点击一次“重新加载”，或者删除旧版本后重新加载新目录。

## 使用

1. 打开知乎的具体回答页，或滚动到问题页中要导出的回答。
2. 等页面中的正文和公式显示完成。
3. 点击工具栏中的“知乎回答转 PDF”。
4. 选择“导出当前回答”或“导出本页已加载回答”。
5. 在预览页调整纸张、字号、图片等设置，按需编辑“标题”和“文件名”。
6. 点击“打印 / 保存 PDF”，在打印窗口中选择“另存为 PDF”。按钮会等待公式和图片处理完成后再打开打印窗口。

## 公式处理

提取器会把知乎页面中不同年代的公式标记统一转换成带 TeX 源码的占位节点，包括：

- `span.ztext-math[data-tex]`
- 任意带 `data-tex`、`data-formula` 或 `data-latex` 的节点
- KaTeX 的 `annotation[encoding="application/x-tex"]`
- `img[eeimg]`
- `/equation?tex=...` 和 `/equation/tex=...` 形式的旧式公式图片

预览页随后使用本地内置的 MathJax 将其重新渲染成 SVG。公式渲染不需要联网，也不会依赖知乎原页面的专用 CSS。导出器会保留公式节点上的 TeX `aria-label`，并删除 MathJax 生成的辅助 MathML 副本，防止它在缺少配套隐藏样式时变成第二份带滚动条的公式。

## 已知限制

- 知乎可能调整 DOM 结构；主要选择器集中在 `extractor.js`，后续可按页面变化更新。
- 问题页中的未加载回答不会被导出，需要先向下滚动加载。
- 视频、音频和 iframe 不会嵌入 PDF，而会替换为原内容链接或提示。
- 极少数使用自定义宏、非标准 TeX 命令或完全不含 TeX 源码的交互公式，可能回退显示为源码或原始 MathML / SVG。
- 浏览器不允许普通扩展静默保存任意 PDF，因此仍需在系统打印窗口中确认保存。

## 项目结构

- `manifest.json`：Manifest V3 配置。
- `extractor.js`：知乎 DOM 定位、正文清洗、行内链接修复和公式源码提取。
- `content.js`：扩展消息桥接。
- `popup.*`：扩展弹窗。
- `preview.*`：PDF 预览、公式渲染、页面设置、打印、MD 下载与 ima 文件直传。
- `md.js`：回答数据 → Markdown（ima 转存用）。
- `options.*`：ima 凭证与默认知识库设置页。
- `vendor/mathjax/`：本地公式渲染器及其许可证。
- `vendor/turndown/`：HTML → Markdown 转换器及其 MIT 许可证。
- `test/mock-answer.html`：离线提取器测试页。
- `test/mathjax-test.html`：离线公式渲染测试页。
- `test/md-test.html`：Markdown 生成浏览器测试页。

## 开发测试

```bash
node --check extractor.js
node --check content.js
node --check popup.js
node --check preview.js
node --check vendor/mathjax/config.js
node test/preview-naming.test.js
node test/title-extraction.test.js
bash test/run_test.sh
```

浏览器测试需要本机 Chrome/Chromium（macOS 自动探测 `/Applications/Google Chrome.app`，
无 GNU `timeout` 时用内置看门狗）；找不到浏览器时自动跳过。

## 许可证

扩展自身代码使用 MIT License。`vendor/mathjax/` 中的 MathJax 使用 Apache License 2.0，`vendor/turndown/` 中的 turndown 使用 MIT License，许可证全文分别见各目录中的 `LICENSE`。
