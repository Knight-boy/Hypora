# 表格列宽拖动调整设计（2026-12-24）

## 目标与范围

- 鼠标移到表格列边框时显示拖动手柄/调整光标，按住左右拖动即可调整该列宽度，只影响当前编辑会话的显示。
- 不写入 Markdown：GFM 语法无法表达列宽；重新打开文档（或编辑器实例重建）后恢复默认列宽。
- 保持现有行为：默认（未调整前）表格仍为 100% 宽、按内容自动分配列宽；行列增删、对齐、表头、合并/拆分、删表、右键菜单和快捷键不变。
- 不新增依赖，不改变文件读写与保存逻辑；未调整列宽的文件保存后字节不变，调整列宽本身不把文档标记为未保存。

## 方案

- 启用 `prosemirror-tables` 自带的列宽调整能力（Milkdown 已依赖并导出 `columnResizing` / `TableView`）：
  - `columnResizing({ cellMinWidth: 40, defaultCellMinWidth: 80 })` 注册拖动手柄、鼠标事件和 `colwidth` 单元格属性（默认最小列宽 80px 与现有表格样式一致，调整下限 40px）；
  - `TableView` 负责渲染 `<colgroup>` 与实时拖动预览，表格被 `.tableWrapper` 包裹；
  - 列宽仅存于 ProseMirror 文档状态的 `colwidth` 属性，现有 GFM 序列化器忽略它（合并单元格展开时已将其清空）。
- 交互与布局：
  - 拖动预览实时更新列宽，松开鼠标提交到文档状态；拖动范围下限 40px；
  - 未调整过的表格保持 `table-layout: auto` 和 `width: 100%`，避免初始列宽跳变；
  - 存在 `colwidth` 或正在拖动时切换为 `table-layout: fixed`，尊重设定列宽；所有列均有宽度后表宽等于列宽之和，超出容器时由 `.tableWrapper` 横向滚动；
  - 已调整列（`[data-colwidth]`）和正在拖动的单元格覆盖为 `min-width: 0`，避免现有 80px 最小宽度阻止缩到 40px；
  - 拖动手柄为细主题色竖条，悬停/拖动时显示 `col-resize` 光标。
- 文档首尾快捷键修复：`TableView` 的 `.tableWrapper` 位于 `contentDOM` 之外；表格处于文档末尾/开头时，Chromium 原生的 `Ctrl+End`/`Ctrl+Home`（macOS 为 `Cmd`）可能把 DOM 选区放进 `.tableWrapper`，随后输入的文字落在 `contentDOM` 之外而被丢弃或落到错误位置。注册 `Mod-End`/`Mod-Home` 键位映射：当文档首/尾是表格等隔离节点时使用现有 `cursor` 插件提供的 gap cursor，否则使用 `TextSelection.atEnd/atStart`；在表格后/前输入会新增段落，输入法组词走 `prosemirror-gapcursor` 的 `beforeinput` 处理，不破坏中文输入。
- 切换标签时编辑器实例被保留，列宽随实例保留；未修改内容的源码模式来回切换会复用同一编辑器实例，列宽同样保留；重新打开文档或实例重建后重置。

## 验证

- 新增 Playwright e2e：打开表格 fixture，拖动列边框后列宽改变且内容/结构不变、`getMarkdown()` 不变；拖动手柄与光标状态出现/消失；后续文字编辑保存不包含列宽信息。
- 新增 Playwright e2e：表格位于文档末尾时 `Ctrl+End` 后输入在表格后新增段落；表格位于文档开头时 `Ctrl+Home` 后输入在表格前新增段落。
- 回归：表格工具条、行列操作、合并/拆分、粘贴表格、查找、源码模式、标签切换、全量单测与 e2e、构建、打包与 packaged smoke。
