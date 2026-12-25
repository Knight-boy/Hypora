# Hypora

一个轻量的本地 Markdown 桌面编辑器：边写边渲染，类 Typora 的所见即所得体验。基于 Electron、React、TypeScript 与 Milkdown 构建，面向 Windows 日常中文写作。

本地优先：笔记始终是磁盘上的普通 Markdown 文件，应用不上传内容，也没有遥测。

## 截图

| 浅色主题                                                      | 深色主题                                                           |
| --------------------------------------------------------- | -------------------------------------------------------------- |
| ![浅色主题：所见即所得编辑与笔记库文件树](docs/screenshots/editor-light.png) | ![深色主题：公式、代码块、Mermaid 图表与脚注](docs/screenshots/editor-dark.png) |

| 快速打开                                            | 全库搜索                                         | 文件树菜单                                       |
| ----------------------------------------------- | -------------------------------------------- | ------------------------------------------- |
| ![Ctrl+P 快速打开](docs/screenshots/quick-open.png) | ![全库内容搜索](docs/screenshots/vault-search.png) | ![文件树右键菜单](docs/screenshots/vault-menu.png) |

## 特性

### 编辑

- **所见即所得**：输入 Markdown 语法后立即渲染；光标移入元素时显示对应源码（行内标记的分隔符、标题/列表/引用前缀），移出后恢复渲染；输入法组词期间不切换，避免打断中文输入。
- **常用语法**：标题、粗体、斜体、删除线、行内代码、链接、有序/无序列表、引用、分割线、表格、图片。
- **插入菜单**：段落、代码块、引用、无序/有序/任务列表、公式块、分隔线、表格。
- **表格可视化编辑**：光标在表格内时显示浮动工具条，可插入/删除行与列、合并/拆分单元格、切换表头行、整列左/中/右对齐；右键菜单提供同一组操作，拖拽列边框调整列宽（仅当前视图，不写入 Markdown，重新打开后恢复默认），Tab / Enter / Ctrl+Enter 快捷操作。合并单元格保存为 Markdown 时会自动展开（内容保留在左上角）。
- **粘贴表格**：从网页或 Excel 粘贴 HTML 表格时展开合并单元格、保留单元格内的多段文字与嵌套表格内容。
- **任务列表**：`- [ ]` / `- [x]` 渲染为复选框，点击或聚焦后按空格切换，并写回 `- [x]` / `- [ ]`。
- **扩展语法**：脚注（自动编号、悬停预览）、`==高亮==`、YAML 文件头（独立源码块，整段原样保留）。
- **数学公式**：行内 `$...$`、`\(...\)` 与块级 `$$...$$`、`\[...\]`，KaTeX 渲染。
- **Mermaid 图表**：语言为 `mermaid` 的代码块自动渲染；光标进入时可编辑源码。
- **PlantUML 图表**：语言为 `plantuml` 的代码块自动离线渲染为图表；点击图表切回源码编辑，离开代码块后重新渲染；中文标签与注释可直接使用；安装包内置 PlantUML 1.2026.10 原生运行时，无需安装 Java；`!include`、`!includeurl`、`!import`、`!importurl` 等读取本机文件或网络的能力被禁用；每个代码块只支持一张图，`newpage` 多页或多个 `@startuml` 图会提示拆分为多个代码块；统一使用 PlantUML 内置的 Smetana 布局引擎（不捆绑 Graphviz），其他 `!pragma layout` 取值会被拒绝。
- **代码块**：lowlight 语法高亮；大体积依赖（KaTeX、Mermaid、ELK 等）按需懒加载，加快启动。
- **内嵌 HTML**：`<br>`、`<u>`、`<sub>`、`<sup>`、`<kbd>`、`<mark>`、`<details>`/`<summary>`，以及原生 `<video>`/`<audio>`/`<source>`/`<track>`/`poster` 媒体标签；其余标签按源码显示并原样保留。
- **中文输入法友好**：CJK 紧邻加粗/斜体等标点时，输入与保存后保持稳定；组词期间不拦截按键。
- **源码模式**：`Ctrl+/` 在所见即所得与 Markdown 源码之间切换。
- **查找与替换**：`Ctrl+F` 查找、`Ctrl+H` 替换；高亮当前匹配与全部匹配，支持区分大小写与全部替换（所见即所得模式）。
- **链接**：`Ctrl+点击` 打开链接；`http(s)` / `mailto` 用系统默认程序打开，相对路径的 `.md` 在新标签打开；窗口内不会被导航到外部页面。
- **撤销/重做**：切换标签后仍保留各标签自己的撤销历史（最多保留 8 个后台标签的编辑器实例）。

### 多标签与窗口

- **单窗口多标签**：文件树单击在新标签打开，右键可在当前标签打开；重复打开同一文件只激活已有标签。
- **溢出收纳**：标签过多时收进右侧 `N ▾` 下拉菜单，不出现横向滚动条；当前标签始终可见。下拉支持方向键 / Home / End / Esc，每项可单独关闭。
- **标签整理**：拖拽排序、中键关闭、右键关闭其他/右侧、固定标签；固定标签始终排在最前，顺序与固定状态重启后保留。
- **每个标签独立**：内容、滚动位置、正文光标与选区、未保存状态、撤销/重做历史；切回后可继续输入或撤销。切标签不弹提示、不丢内容，关闭有未保存修改的标签时才询问。
- **会话恢复**：退出后重启恢复上次打开的标签与当前标签，文件并行读取；缺失文件自动跳过。
- **菜单定位**：标签右键菜单、溢出下拉与文件树菜单自动避开窗口边缘，不被裁切。
- **窗口记忆**：窗口大小与位置保存在设置中，下次启动恢复。

### 笔记库与导航

- **笔记库（文件夹）**：可打开任意文件夹；左侧文件树只显示 Markdown 文件与目录，外部增删改自动刷新。
- **文件树整理**：右键新建笔记、重命名、删除（移到回收站），拖拽文件到目录完成移动；空白处右键可在根目录新建。打开中的标签同步新路径；有未保存修改或待处理外部修改时拒绝操作并提示。
- **自动展开**：打开文件时展开所在目录，并记住各目录的展开状态；手动折叠的目录不会被文件树刷新强行展开。
- **键盘与筛选**：文件树支持方向键移动、`→`/`←` 展开/折叠或进入/返回、`Home`/`End`、回车打开；顶部筛选框按名称过滤（目录名匹配时包含其下文件），`Esc` 清空。
- **大纲面板**：按标题层级生成，点击跳转到对应位置。
- **快速导航**：
  - `Ctrl+P` 模糊匹配文件名/路径，上下键选择，回车打开；
  - `Ctrl+Shift+F` 全库搜索内容，结果显示文件、行号与命中高亮；回车打开并在查找栏高亮同一查询。
- **侧边栏**：可拖动调整宽度并记忆（160–480 px），可隐藏。

### 文件与数据安全

- **仅支持 UTF-8**：带 BOM 的 UTF-8 原样保留 BOM；非 UTF-8（如 GBK）文件拒绝打开并提示，不静默转码。
- **不修改就不改写**：打开后不做修改直接保存，文件内容保持不变。
- **外部修改检测**：文件被其他程序改动时，没有未保存修改则自动重载；有未保存修改则让用户选择“载入磁盘版本 / 保留我的版本”，不静默覆盖任何一方。
- **保存冲突检测**：保存前核对磁盘内容；刚被外部改过的文件不会被 `Ctrl+S` 覆盖，而是提示后由用户决定。
- **自动保存**：默认开启，停止输入约 1 秒后保存；可在菜单中关闭。
- **崩溃恢复**：停止输入约 1 秒后及之后定期，仅写入有变化的未保存内容作为恢复副本；异常退出后下次启动可恢复。索引损坏时从元数据 sidecar 自动重建；另存为后旧路径的恢复副本会被清理。
- **原子写入**：设置、恢复副本及其索引都先写临时文件、刷盘再重命名；Windows 上重命名被短暂占用时自动重试。连续修改设置会合并落盘。
- **版本备份**：每次覆盖保存前保留旧版本（每文件最多 20 份、相同内容去重），标签右键“历史版本…”可预览并恢复；恢复只载入标签并标记未保存，保存后才写入磁盘。
- **图片**：粘贴剪贴板图片或拖入图片文件，自动保存到文档目录的 `assets/` 并插入相对路径引用。
- **受限媒体协议**：图片与媒体只允许访问当前文档目录与笔记库目录，其余路径拒绝。
- **路径支持**：相对路径与根相对路径（`/assets/...`，从文档目录逐级向上查找并回退到上级站点根目录）；视频/音频支持 HTTP Range 流式播放与跳转。

### 导出与界面

- **导出 HTML**：独立单文件，样式内嵌、图片转 Data URI、Mermaid 以 SVG 内嵌、PlantUML 以 SVG data URL 图片内嵌，可离线查看；页面最大宽度沿用当前“内容最大宽度”设置并随视口自适应。
- **导出 PDF**：复用同一套导出排版，表格与 Mermaid/PlantUML 图不会被分页切断。
- **导出 Word**：生成真正的 `.docx`（零新增依赖），保留标题、段落格式、列表与任务项、表格、引用、代码高亮、链接与图片；公式、Mermaid 与 PlantUML 以渲染后的图片嵌入；相同图片只存储一次，快照复用同一个隐藏渲染窗口。
- **打印**：`Ctrl+Shift+P` 或“文件 → 打印…”，复用 PDF 导出的排版与内容，打开系统打印对话框并打印背景色。
- **干净的顶部**：不显示文章名；状态栏在干净状态下完全不占位，只在源码模式、未保存、保存失败或提示时出现。
- **定位文件**：右键标签页或文件树中的文件 → “在文件夹中显示”。
- **外观**：浅色 / 深色 / 跟随系统主题；字号 12–24 可调。
- **宽屏布局**：正文与源码编辑区的最大宽度随窗口自适应（窄屏 860px，宽屏默认最宽 1600px），可在首选项“内容最大宽度”中调整（860–2400px），导出 HTML 同步使用该上限。
- **首选项面板**：`Ctrl+,` 或“文件 → 首选项…”，集中调整主题、字号、内容最大宽度、行距、代码字体、自动保存与延迟、后台标签保留数、侧边栏宽度、导出目录、打印超时，改动即时生效。
- **字数统计**：编辑器右下角实时显示当前文档的“字数 · 字符数 · 预计阅读时间”，并显示选区字数、光标行列与文件编码/换行符（中日韩文字按字、英文按词）。
- **设置存储**：窗口位置大小、最近文档、上次打开的文件夹与文档、主题、字号、内容最大宽度、行距、代码字体、自动保存、侧边栏宽度、会话、文件树展开状态等保存在本机用户数据目录。

## 快捷键

| 快捷键                           | 功能                              |
| ----------------------------- | :------------------------------ |
| `Ctrl+N`                      | 新建标签页（当前标签为空未命名时复用）             |
| `Ctrl+O`                      | 打开文件                            |
| `Ctrl+Shift+O`                | 打开文件夹                           |
| `Ctrl+S`                      | 保存                              |
| `Ctrl+F`                      | 在当前文档中查找（所见即所得模式）               |
| `Ctrl+H`                      | 在当前文档中查找并替换（所见即所得模式）            |
| `Ctrl+P`                      | 快速打开笔记库文件                       |
| `Ctrl+Shift+P`                | 打印当前文档（系统打印对话框）                 |
| `Ctrl+Shift+F`                | 在文件夹中搜索内容                       |
| `Ctrl+点击`                     | 打开链接（外链用系统程序打开，相对 `.md` 在新标签打开） |
| `Ctrl+W`                      | 关闭当前标签页                         |
| `Ctrl+Z` / `Ctrl+Y`           | 撤销 / 重做（切换标签后仍保留）               |
| `Ctrl+Tab` / `Ctrl+Shift+Tab` | 循环切换标签页                         |
| `Ctrl+/`                      | 切换源码模式                          |
| `Ctrl+,`                      | 打开首选项                           |
| `Ctrl+Shift+L`                | 显示/隐藏侧边栏                        |

## 技术栈

- **运行时**：Electron 45（`contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`）
- **界面**：React 19 + TypeScript 5.9 + Vite 8（electron-vite）
- **编辑器**：Milkdown 7（ProseMirror）
- **Markdown / 导出**：remark、rehype、unified、DOMPurify
- **扩展渲染**：KaTeX、Mermaid、lowlight、PlantUML 1.2026.10（随包原生运行时）
- **测试**：Vitest（单元测试）、Playwright（Electron 端到端测试）
- **打包**：electron-builder（Windows NSIS，`.md` 文件关联）

## 架构

- **主进程**（`src/main`）：窗口与菜单、文件读写、笔记库监听、设置、恢复副本、图片与媒体协议、HTML/PDF/Word 导出与打印、PlantUML 离线渲染（按需启动内置原生运行时，中文安装路径自动使用校验过的 ASCII 缓存）。
- **预加载**（`src/preload`）：通过 `contextBridge` 暴露受限的 IPC 接口和快捷键分发，渲染进程不能直接访问 Node。
- **渲染进程**（`src/renderer`）：React 界面与 Milkdown 编辑器；标签、文件树、大纲、查找、快速打开、全库搜索等都在这里。
- **编辑器实例池**：切换标签时把编辑器 DOM 摘下保存（LRU 上限 8），切回时重新挂载，因此撤销/重做、输入分组和选区历史都是 Milkdown/ProseMirror 的原生行为。
- **安全边界**：窗口导航被限制在应用自身页面；媒体协议只放行文档与笔记库目录；笔记库的新建/重命名/删除/移动在主进程校验路径必须位于当前笔记库内。

## 开发

环境要求：Windows 10/11 x64、Node.js（本机使用 v24）与 npm。

```powershell
# 安装依赖
npm install

# 启动开发模式（Electron + 热更新）
npm run dev

# 类型检查
npm run typecheck

# 单元测试（Vitest）
npm test

# 端到端测试（会先构建，再用 Playwright 启动 Electron）
npm run test:e2e

# 仅构建
npm run build
```

打包 Windows 安装包：

```powershell
npm run dist
```

若下载 Electron 二进制较慢，可先设置镜像：

```powershell
$env:ELECTRON_MIRROR='https://npmmirror.com/mirrors/electron/'
$env:ELECTRON_BUILDER_BINARIES_MIRROR='https://npmmirror.com/mirrors/electron-builder-binaries/'
npm run dist
```

产物位于 `dist/Hypora-Setup-<version>.exe`（默认未做代码签名，Windows SmartScreen 可能提示）。

`npm run dev`、`npm run build` 与 `npm run dist` 会先自动执行 `prepare:plantuml`：首次会下载约 50 MB 的固定版本 PlantUML 1.2026.10 原生运行时（校验 SHA256）到 `.cache/plantuml/`，并解压到 `resources/plantuml/`（两者均不入库），已准备好时自动跳过。环境变量 `HYPORA_PLANTUML_CACHE_ROOT` 仅用于测试隔离，覆盖中文安装路径下复制运行时的缓存根目录（默认 `%ProgramData%\Hypora\plantuml`），普通使用无需设置。PlantUML 以 GPL-3.0-or-later 授权随包分发，详见 [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md)。

### 代码签名

设置证书环境变量后，electron-builder 会在打包时自动签名：

```powershell
$env:CSC_LINK='C:\path\to\certificate.pfx'   # 也可以是 base64 或 https 地址
$env:CSC_KEY_PASSWORD='证书密码'
npm run dist
```

GitHub Actions 的 `Release` 工作流（手动触发）读取仓库 secrets `WINDOWS_CSC_LINK` 与 `WINDOWS_CSC_KEY_PASSWORD`，签名后上传安装包；没有配置密钥时仍会产出未签名安装包。证书可从 CA 购买，开源项目也可考虑 SignPath Foundation 或 Azure Trusted Signing。

打包后冒烟测试（先 `npm run dist`，验证 PlantUML 图表渲染、Word 导出与打印）：

```powershell
node scripts/packaged-smoke.mjs
```

默认测试 `dist/win-unpacked/Hypora.exe`；可用环境变量 `HYPORA_SMOKE_EXE` 指定其他待测可执行文件（例如复制到含中文路径的 `win-unpacked`），用 `HYPORA_PLANTUML_CACHE_ROOT` 指定中文路径验证时使用的 ASCII 缓存目录。

持续集成：推送或 PR 时 GitHub Actions 在 `windows-latest` 上执行构建与单元测试（`.github/workflows/ci.yml`）；完整 Playwright e2e 通过手动触发的 `e2e.yml` 分 3 片并行运行。

## 目录结构

```text
src/
  main/            主进程：窗口、菜单、文件读写、笔记库监听、图片与媒体协议、设置、导出、恢复
    lib/           纯函数模块（编码、文件读写、外部变更、目录树、恢复存储、搜索、窗口位置等）
  preload/         预加载脚本：通过 contextBridge 暴露受限 IPC 接口
  renderer/
    src/
      editor/      编辑器内核、扩展插件（图片、图表、公式、脚注、高亮、原始 HTML 等）与后台实例池
      find/        查找替换栏
      menu/        右键菜单定位
      quickopen/   Ctrl+P 快速打开
      search/      全库搜索弹窗
      session/     会话恢复
      tabs/        标签栏与溢出下拉菜单
      vault/       笔记库文件树
      outline/     大纲
      source/      源码模式编辑器
      welcome/     欢迎页
      export/      HTML / PDF / Word 导出与打印
      state/       标签页状态
  shared/          主进程与渲染进程共享的类型和工具
tests/
  unit/            单元测试（无窗口，Vitest）
  e2e/             端到端测试（Playwright + Electron）
  fixtures/        测试用 Markdown 样例
docs/
  screenshots/     界面截图
  superpowers/     设计文档与实现计划
```

## 已知限制

- 仅 Windows 打包；界面与文件路径逻辑针对 Windows。
- 只支持 UTF-8 文本文件；不支持 GBK、UTF-16 等编码。
- 导出支持 HTML、PDF 与 Word（`.docx`）；Word 中的公式、Mermaid 与 PlantUML 是嵌入的图片，不是可编辑公式/图表；暂不支持 LaTeX/ePub 导出与导入，也不支持导入 docx。
- 撤销历史只在本次运行内、且仅对最近 8 个后台标签保留（数量可在首选项调整）；源码模式的撤销历史不跨标签。
- 全库搜索在本次运行内使用增量文本索引（按 mtime/大小只重读变化的文件），不跨重启持久化；单文件超过 2 MiB 或非 UTF-8 会被跳过，结果有数量上限。
- 没有插件系统、自定义主题 CSS。
- 表格的列宽与合并单元格无法写入 Markdown：保存时会展开合并单元格；列宽只影响当前视图（切换标签保留，重新打开文档后恢复默认）。
- PlantUML 首次渲染需要启动内置原生进程，会有短暂开销；不捆绑 Graphviz，仅支持内置 Smetana 布局（`!pragma layout` 的其他取值会被拒绝），复杂图形布局可能与 Graphviz 不同；一个 `plantuml` 代码块只支持一张图，`newpage` 多页或多个 `@startuml` 图需拆分为多个代码块；渲染结果不写回 Markdown（源码仍保存在代码块中），也不支持引用外部 `.puml` 文件或主题 URL。
- PlantUML 使用 GraalVM 原生运行时，枚举系统字体时可能失败：设置 `skinparam defaultFontName "Microsoft YaHei"`、`"SimSun"` 等系统字体名会报 `NoClassDefFoundError`；请移除该设置或改用默认/硬编码字体。
- 内置 PlantUML 原生运行时使安装包体积增加约 40 MB。
- 安装包未签名。

## 许可证

Hypora 本身以 [GPL-3.0](LICENSE) 发布。随包分发的 PlantUML 1.2026.10 以 GPL-3.0-or-later 授权，详见 [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) 与 [`resources/licenses/PlantUML-GPL-3.0.txt`](resources/licenses/PlantUML-GPL-3.0.txt)（安装包内位于 `resources/licenses/`）；`THIRD_PARTY_NOTICES.md` 本身随安装包分发在 `resources/THIRD_PARTY_NOTICES.md`。
