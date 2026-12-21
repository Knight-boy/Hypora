# Word 导出与打印设计

日期：2026-12-22

Hypora 目前可导出独立 HTML 与 PDF。本批增加 **导出为 Word（.docx）** 与 **打印**（`Ctrl+Shift+P`），沿用现有“Markdown → 导出 HTML”管线，保持离线、无新依赖、不拖慢启动。

## 意图

把写得好的 Markdown 笔记直接交给 Word/WPS 编辑或打印，不必经过“导出 HTML/PDF 再转换”或另装 Pandoc。

## 范围

1. **导出 Word**：
   - 文件菜单新增“导出为 Word…”，保存对话框默认扩展名 `.docx`。
   - 生成真正的 OOXML 包（ZIP），可在 Word / WPS 中打开编辑。
   - 保留：标题、段落、粗体/斜体/下划线/删除线/行内代码/高亮/上下标、链接、引用、有序/无序/任务列表、表格（含表头与对齐）、代码块（保留等宽与基础高亮色）、分隔线、图片、脚注文本、HTML 媒体（能映射的映射，不能的保留文字）。
   - 数学公式与 Mermaid 图：用隐藏窗口按导出版式栅格化为 PNG 后嵌入（用户已确认）。
   - 取消保存对话框：不写临时/目标文件、不提示错误。
2. **打印**：
   - 文件菜单新增“打印…”（`Ctrl+Shift+P`）；`Ctrl+P` 仍为“快速打开”，不改变已有快捷键。
   - 复用与 PDF 导出相同的独立 HTML（图片、公式、Mermaid 按导出版式渲染），在隐藏窗口加载后调用系统打印对话框，带背景色。
   - 打印的是当前标签内容（含未保存修改），不改动文件与标签状态。

## 非目标（本批不做）

- 导出 Word 时生成 Word 原生公式（OMML）、原生图表或可编辑的目录域。
- `[TOC]`、交叉引用、题注编号。
- 导出 `.doc`（旧格式）、RTF、ePub、LaTeX；导入 docx。
- 调用 Pandoc 或任何外部程序。
- 打印预览窗口（使用系统打印对话框）。
- 页眉页脚、页码、自定义纸张设置界面。
- 打印整库或批量导出。

## 反面目标

- 引入新的 npm 依赖，或把 Word 生成逻辑放进启动关键路径导致启动变慢。
- 导出文件是改了后缀的 HTML，Word 打不开或提示修复。
- 导出失败却提示成功，或留下半截目标文件。
- 丢失图片/公式/Mermaid 且不告知（渲染失败应让导出失败并提示，而不是静默留空）。
- 打印/导出过程留下未销毁的隐藏窗口。
- 打印或导出直接改写源文档。

## 选定方案

**A. 内置生成 `.docx`，零新依赖**（已由用户选定）。不选 B（引入 `html-to-docx` 等库，需要安装依赖且样式/表格可控性弱）和 C（调用 Pandoc，需要外部程序）。

## 架构

### 数据流

```
Markdown
  └─ buildExportDocument（现有：解析、图片转 Data URL、KaTeX、Mermaid、HTML）
       ├─ 独立 HTML → 导出 HTML / 导出 PDF（现有）
       │            └─ 打印：隐藏窗口 + webContents.print
       └─ htmlToDocxModel（新，渲染进程 DOM 遍历）
            └─ DocxModel（可结构化克隆的纯数据）
                 └─ IPC exportDocx → 主进程：
                      ├─ 快照栅格化（math / mermaid / svg 图片）→ PNG
                      ├─ OOXML 组装（document.xml / styles.xml / numbering.xml / rels / media）
                      ├─ ZIP 打包（node:zlib）
                      └─ 保存对话框 → 写文件
```

### 共享模型（`src/shared/docx.ts`）

纯类型 + 纯函数，主进程与渲染进程共用、可在 Vitest 直接测：

- `DocxRun`：`{ type: 'text'; text: string; bold?; italic?; underline?; strike?; code?; highlight?; sup?; sub?; link?: string; color?: string }`。
- `DocxInline`：`DocxRun | { type: 'image'; dataUrl; alt? } | { type: 'snapshot'; kind: 'math' | 'mathBlock' | 'mermaid' | 'raster'; html: string; alt: string }`。行内公式、行内图片、标题/列表项/表格单元格里的图片都以行内元素保留在原有文字流中，不拆成块、不丢失位置。
- `DocxBlock`：
  - `paragraph`（`style?: 'normal' | 'quote' | 'footnote'`、`inlines: DocxInline[]`）
  - `heading`（`level: 1..6`、`inlines: DocxInline[]`）
  - `code`（`text`，可选按高亮 span 着色）
  - `list`（`ordered`、`start?`、`items: { inlines: DocxInline[]; checked?: boolean; level?: number }[]`；嵌套列表展开为 `level` 缩进）
  - `table`（`align`、`rows: { header, cells: DocxInline[][] }[]`）
  - `image`（`dataUrl`、`alt?`；独立成块的图片，居中并按比例缩放）
  - `snapshot`（独立成块的公式 / Mermaid / 其他需栅格化的图片，居中）
  - `hr`
- `DOCX_SNAPSHOT_SCALE = 2`：快照按 2 倍像素栅格化，写入 Word 时按 1/2 像素换算显示尺寸，保证打印清晰又不过大。
- 不允许任意 HTML 进入模型；渲染进程与主进程都不执行文档里的脚本。

### 渲染进程

- `src/renderer/src/export/docxModel.ts`：`htmlToDocxModel(html: string, css: string): DocxModel`
  - 用 `DOMParser` 遍历 `renderExportBody` 产出的 HTML。
  - 标题/段落/强调/链接/代码/引用/列表/任务项/表格/高亮/上下标/脚注区域分别映射。
  - `<img>`：`data:image/png|jpeg|gif` 直接作为 `image`；`data:image/svg+xml`、`webp` 等其他图片作为 `snapshot`（`kind: 'raster'`）。块级元素下的图片成为块级 `image`/`snapshot`，段落、标题、列表项、表格单元格等行内上下文中的图片成为 `DocxInline` 保留在原文字流中。
  - `<math>`、`.math-block`、`.mermaid-diagram`：块级的作为块级 `snapshot`，行内公式（`<math>` 在段落内）作为行内 `DocxInline`；`html` 为对应元素内联样式后的独立片段，附带导出 CSS，供主进程栅格化；`alt` 为公式/图表类型描述。
  - `.image-placeholder`、`.mermaid-error`：作为普通文字段落保留。
  - 原始 HTML 的 `u/sub/sup/kbd/mark/br/details/summary` 映射为等价 Word 字符格式或文字。
  - 文件头已被现有流程剥离，不导出。
- `buildExportDocument` 拆出可复用的“构建正文 HTML”函数，Word 导出：正文 HTML → `htmlToDocxModel` → `window.hypora.exportDocx(model, defaultName, directory)`。
- 导出/打印仍动态 import 导出模块，不增加启动负担。

### 主进程

- `src/main/lib/zip.ts`：`createZip(entries: { name, data }[]): Buffer`
  - 使用 `node:zlib.deflateRawSync` 与自实现 CRC32、本地文件头、中央目录、EOCD；UTF-8 文件名标志；条目名固定为 ASCII。
- `src/main/lib/imageSize.ts`：从 PNG / JPEG / GIF / WebP 字节解析尺寸；解析失败则使用默认宽高。
- `src/main/lib/docxWriter.ts`：`buildDocxEntries(model, media): ZipEntry[]`
  - 主进程栅格化所有 `snapshot`（块级与行内），输出按出现顺序编号的 PNG，再组装 XML。
  - 生成 `[Content_Types].xml`、`_rels/.rels`、`word/document.xml`、`word/styles.xml`、`word/numbering.xml`、`word/_rels/document.xml.rels`、`word/media/imageN.*`。
  - 样式：正文 Microsoft YaHei / Calibri 11pt、1.4 倍行距；Heading 1–6 分级；代码 Consolas + 浅灰底；引用左缩进 + 灰色；表格细边框 + 表头底纹加粗；链接蓝色下划线；高亮黄色底纹；脚注小号灰色；任务列表用 ☐/☒ 文字（不依赖复选框控件）。
  - 列表用 `numbering.xml` 的 bullet 与 decimal 两套 `abstractNum`；有序列表 start 作为 `w:start`。
  - 内联图片：`w:drawing` + `wp:inline`，按图片像素比换算 EMU；宽超过版心（约 6.5 英寸）按比例缩小。
  - 超链接：外部链接生成关系项 `w:hyperlink r:id`；文档内锚点（如脚注引用）作为普通文字。
  - 代码高亮：把既有 `hljs-*` 类按导出 CSS 的配色映射为文字颜色。
- `src/main/lib/snapshot.ts`：`rasterizeSnapshot(snapshot: DocxSnapshot, options?: { timeoutMs?: number }): Promise<Buffer>`
  - 复用 PDF 导出的隐藏窗口模式（`show: false`、`sandbox: true`）；快照是已净化的静态 HTML（主进程校验拒绝脚本与事件属性），测量尺寸时使用 `executeJavaScript`，不加载任何远程资源。
  - 按 2 倍缩放（`DOCX_SNAPSHOT_SCALE`）渲染，加载完成后取 `#docx-snapshot` 元素矩形并 `capturePage` 得到 PNG；空图或尺寸为 0 视为失败。
  - 超时保护（如 10 秒）；任何失败都销毁窗口并让导出失败、在界面提示，不写目标文件。
- `export.ts` 按 `collectSnapshots(model)` 的顺序逐个调用 `rasterizeSnapshot`，把结果放入 `Map<DocxSnapshot, Buffer>` 交给 `buildDocxEntries`；同一批里每个快照按出现顺序消耗对应 PNG。
- `src/main/export.ts`
  - 新增 `IPC.exportDocx`：校验 `DocxModel` 结构（字段类型、数量上限、`data:` 图片前缀、snapshot HTML 不含 `<script`/事件属性），弹保存对话框（Word 文档过滤），栅格化 → 组装 → 写目标文件（先构建完整 Buffer 再写）。
  - 新增 `IPC.printDocument`：校验 HTML 字符串；在隐藏窗口加载后调用 `webContents.print({ silent: false, printBackground: true })`；回调 `true` 视为成功，`failureReason === 'cancelled'` 视为取消，其余报错；`finally` 销毁窗口并清理临时目录。
  - 与 `printPdf` 共享隐藏导出窗口与临时 HTML 工具。
- 菜单与桥接：`MenuAction` 增加 `exportWord`、`printDocument`；菜单“文件”中增加“导出为 Word…”“打印…”（`Ctrl+Shift+P`）；`preload` 与 `env.d.ts` 暴露 `exportDocx`、`printDocument`。

### 失败提示

- 导出失败（含快照失败、写文件失败）：状态栏提示错误信息，不写/不保留半截目标文件。
- 打印取消：静默；打印失败：状态栏提示。

## 测试与验证

- 单元测试（Vitest）：
  - `zip.test.ts`：生成包能被独立读取器解出同样的文件名与内容（含中文内容与空文件）。
  - `imageSize.test.ts`：PNG/JPEG/GIF 尺寸解析与非法输入回退。
  - `docxModel.test.ts`（jsdom）：导出 HTML → 模型的映射：标题/粗斜体/删除线/行内代码/高亮/上下标/链接、列表/任务项、表格表头对齐、代码块、引用、图片、快照（math/mermaid/svg）、脚注文本、HTML 标签、占位文字。
  - `docxWriter.test.ts`：解包后检查 document.xml 关键结构（标题样式、粗体 run、超链接关系、表格、编号、图片关系与媒体文件、快照媒体、XML 转义）；`parseExportDocxRequest` 拒绝非法模型/超限/非 data 图片/带脚本的快照。
- 端到端（Playwright）：
  - 菜单“导出为 Word…”后用现有 `export` fixture 导出：目标文件以 `PK` 开头、能解包、`word/document.xml` 含标题/表格/任务/链接等文字，`word/media/` 含图片与公式/Mermaid 快照的 PNG；完成后无残留隐藏窗口。
  - 取消保存对话框不写文件、不出现错误提示。
  - 打印：拦截主进程 `webContents.print` 记录调用参数并返回成功；菜单/`Ctrl+Shift+P` 触发一次打印，带 `printBackground`，完成后无残留窗口；拦截返回失败时状态栏出现提示；拦截取消时不提示错误；`Ctrl+P` 仍打开快速打开。
  - 欢迎页无文档时触发不崩溃。
- 打包与冒烟：全量 `npm run build`、`npm test`、`npx playwright test`；`npm run dist`；打包版冒烟：导出 docx 存在且含正文与图片、打印被调用且无残留窗口。
- 手工检查：用本机 Word/WPS 打开导出的 `.docx` 确认无“修复”提示、标题/表格/图片/公式/Mermaid 正常。

## 风险与缓释

- **Word 兼容性**：OOXML 结构最小化、严格按 schema 顺序生成；用 Word/WPS 实际打开验证；测试检查关系项与内容类型完整。
- **栅格化依赖隐藏窗口**：沿用 PDF 导出已验证的隐藏窗口方式；加超时与 `finally` 清理；快照页面禁用脚本。
- **大文档耗时**：同步 ZIP 压缩对小笔记很快；快照逐个渲染，数量多时导出变慢但可接受；不引入启动期开销。
- **字体差异**：Word 端使用系统常见中文字体（Microsoft YaHei），缺失时由 Word 回退。
- **安全**：模型经过主进程结构校验；图片只接受 `data:` URL；快照 HTML 不执行脚本；导出不改变源文件。
