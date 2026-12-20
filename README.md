# Hypora

一个轻量的本地 Markdown 桌面编辑器：边写边渲染，类 Typora 的所见即所得体验。基于 Electron、React、TypeScript 与 Milkdown 构建，面向 Windows 日常中文写作。

## 截图

| 浅色主题 | 深色主题 |
| --- | --- |
| ![浅色主题：所见即所得编辑与笔记库文件树](docs/screenshots/editor-light.png) | ![深色主题：公式、代码块、Mermaid 图表与脚注](docs/screenshots/editor-dark.png) |

| 快速打开 | 全库搜索 | 文件树菜单 |
| --- | --- | --- |
| ![Ctrl+P 快速打开](docs/screenshots/quick-open.png) | ![全库内容搜索](docs/screenshots/vault-search.png) | ![文件树右键菜单](docs/screenshots/vault-menu.png) |

## 特性

### 编辑

- 所见即所得：输入 Markdown 语法后立即渲染，光标移入时显示对应源码。
- 常用语法：标题、粗体、斜体、删除线、行内代码、链接、有序/无序列表、引用、分割线、表格、图片；任务列表 `- [ ]` / `- [x]` 渲染为可点击复选框，点击或聚焦后按空格切换并写回 `- [x]` / `- [ ]`。
- 扩展语法：脚注（自动编号、悬停预览）、`==高亮==`、YAML 文件头（独立源码块，整段原样保留）。
- 数学公式：行内 `$...$` 与块级 `$$...$$`，KaTeX 渲染。
- Mermaid 图表：语言为 `mermaid` 的代码块自动渲染，光标进入可编辑源码。
- 代码块语法高亮（lowlight），大体积依赖按需懒加载，启动更快。
- 内嵌 HTML：`<br>`、`<u>`、`<sub>`、`<sup>`、`<kbd>`、`<mark>`、`<details>`/`<summary>` 以及原生 `<video>`/`<audio>`/`<source>`/`<track>`/`poster` 媒体标签；其余标签按源码显示并原样保留。
- 中文输入法友好：CJK 紧邻加粗/斜体等标点在输入和保存后保持稳定。
- 源码模式：`Ctrl+/` 在所见即所得与 Markdown 源码之间切换。
- 查找与替换：`Ctrl+F` 查找、`Ctrl+H` 替换，高亮当前匹配与全部匹配，支持区分大小写与全部替换（所见即所得模式）。
- 链接：`Ctrl+点击` 打开链接；`http(s)` / `mailto` 用系统默认程序打开，相对路径的 `.md` 在新标签打开，窗口内不会被导航到外部页面。

### 多标签与笔记库

- 单窗口多标签：文件树单击在新标签打开，右键可在当前标签打开；重复打开同一文件只激活已有标签。
- 标签页过多时自动收纳为右侧 `N ▾` 下拉菜单，不出现横向滚动条；切换后的当前标签始终可见。下拉菜单支持方向键 / Home / End / Esc 键盘操作，每项可单独关闭。
- 标签整理：拖拽排序、中键关闭、右键关闭其他/右侧、固定标签；固定标签始终排在最前，顺序与固定状态重启后保留。
- 标签右键菜单、溢出下拉菜单与文件树菜单自动避开窗口边缘，不被裁切。
- 每个标签独立保留内容、滚动位置、正文光标与选区、未保存状态，以及撤销/重做历史；切回标签后可直接继续输入或撤销，切换标签不弹提示、不丢内容，关闭有未保存修改的标签时才询问。
- 退出后重启恢复上次打开的标签与当前标签，标签文件并行读取；缺失的文件自动跳过。
- 笔记库（文件夹）：可打开任意文件夹作为笔记库，左侧文件树只显示 Markdown 文件与目录，外部增删改自动刷新；打开文件时自动展开所在目录，并记住各目录的展开状态。
- 文件树整理：右键新建笔记、重命名、删除（移到回收站），拖拽文件到目录完成移动；打开中的标签会同步新路径，有未保存修改或待处理外部修改时拒绝操作并提示。
- 大纲面板：按标题层级生成，点击跳转。
- 快速导航：`Ctrl+P` 模糊查找并打开笔记库文件；`Ctrl+Shift+F` 全库搜索内容，结果显示文件、行号与高亮，回车打开并在查找栏高亮同一查询。
- 侧边栏可拖动调整宽度并记忆（160–480 px），可隐藏。

### 文件与图片

- 仅支持 UTF-8：带 BOM 的 UTF-8 原样保留 BOM；非 UTF-8（如 GBK）文件拒绝打开并提示，不静默转码。
- 不修改就不改写：打开文件后不做修改直接保存，文件内容保持不变。
- 外部修改检测：文件被其他程序改动时，没有未保存修改则自动重载；有未保存修改则让用户选择，不静默覆盖任何一方。保存前还会核对磁盘内容，刚被外部改过的文件不会被 `Ctrl+S` 覆盖。
- 自动保存：默认开启，停止输入约 1 秒后保存到磁盘；可在设置中关闭。
- 崩溃恢复：停止输入约 1 秒后及之后定期仅写入有变化的未保存内容作为恢复副本，异常退出后下次启动可恢复；索引损坏时从元数据自动重建，另存为后旧路径的恢复副本会被清理；设置与恢复文件采用原子写入，连续修改设置时合并落盘。
- 图片：粘贴剪贴板图片或拖入图片文件，自动保存到文档目录的 `assets/` 文件夹并插入相对路径引用。
- 图片与媒体加载通过受限的自定义协议，只允许访问当前文档目录与笔记库目录，其余路径拒绝。
- 相对路径、根相对路径（`/assets/...`，由文档目录逐级向上查找并回退到上级站点根目录）均支持；视频/音频支持 HTTP Range 流式播放与跳转。

### 导出与界面

- 导出为独立 HTML：样式内嵌、图片转 Data URI、Mermaid 以 SVG 内嵌，单文件可离线查看。
- 导出为 PDF：复用同一套导出排版，表格与 Mermaid 图不会被分页切断。
- 顶部不显示文章名；干净状态下不占位显示空状态栏，仅在源码模式、未保存、保存失败或提示时出现。
- 右键标签页或右键文件树中的文件 → “在文件夹中显示”，打开资源管理器并定位该文件。
- 浅色 / 深色 / 跟随系统主题；字号 12–24 可调。
- 设置（窗口位置大小、最近文档、上次打开的文件夹与文档、主题、字号、自动保存、侧边栏宽度等）保存在本机用户数据目录。

## 快捷键

| 快捷键 | 功能 |
|--------|------|
| `Ctrl+N` | 新建标签页（当前标签为空未命名时复用） |
| `Ctrl+O` | 打开文件 |
| `Ctrl+Shift+O` | 打开文件夹 |
| `Ctrl+S` | 保存 |
| `Ctrl+F` | 在当前文档中查找（所见即所得模式） |
| `Ctrl+H` | 在当前文档中查找并替换（所见即所得模式） |
| `Ctrl+P` | 快速打开笔记库文件 |
| `Ctrl+Shift+F` | 在文件夹中搜索内容 |
| `Ctrl+点击` | 打开链接（外链用系统程序打开，相对 `.md` 在新标签打开） |
| `Ctrl+W` | 关闭当前标签页 |
| `Ctrl+Z` / `Ctrl+Y` | 撤销 / 重做（切换标签后仍保留） |
| `Ctrl+Tab` / `Ctrl+Shift+Tab` | 循环切换标签页 |
| `Ctrl+/` | 切换源码模式 |
| `Ctrl+Shift+L` | 显示/隐藏侧边栏 |

## 技术栈

- 运行时：Electron 45（`contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`）
- 界面：React 19 + TypeScript + Vite（electron-vite）
- 编辑器：Milkdown（ProseMirror）
- Markdown / 导出：remark、rehype、unified、DOMPurify
- 扩展渲染：KaTeX、Mermaid、lowlight
- 测试：Vitest（单元测试）、Playwright（Electron 端到端测试）
- 打包：electron-builder（Windows NSIS，`.md` 文件关联）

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

产物位于 `dist/Hypora-Setup-<version>.exe`。

## 目录结构

```text
src/
  main/            主进程：窗口、菜单、文件读写、笔记库监听、图片与媒体协议、设置、导出、恢复
    lib/           纯函数模块（编码、文件读写、外部变更、目录树、恢复存储、窗口位置等）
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
      export/      HTML / PDF 导出
      state/       标签页状态
  shared/          主进程与渲染进程共享的类型和工具
tests/
  unit/            单元测试（无窗口，Vitest）
  e2e/             端到端测试（Playwright + Electron）
  fixtures/        测试用 Markdown 样例
docs/              设计文档与实现计划
```

## 许可证

[GPL-3.0](LICENSE)
