# 表格可视化编辑设计（2026-12-22）

## 意图

在所见即所得编辑器中直接操作表格，不必记住 Markdown 表格语法或依赖键盘技巧。用户是唯一最终用户，优先保证不丢内容、中文输入流畅、交互轻快。

## 现状（本轮开始前）

- GFM 表格可渲染、单元格可直接编辑；`@milkdown/kit/preset/gfm` 已启用 `tableEditing` 与 `columnResizing`（可拖拽列宽）。
- 「插入 → 表格」弹窗可按行列数插入。
- 键盘：表格内 Enter 在下方加行；最后一格 Tab 加列；Ctrl+Enter 退出表格。

## 目标 / 非目标

目标：

- 光标在表格内时出现浮动工具条，提供插行/插列、删行/删列/删表、表头行切换、整列对齐。
- 工具条不抢焦点、不污染文档内容，离开表格立即隐藏。
- 操作结果立即写回 Markdown 并保持原表格结构。

非目标：

- 合并/拆分单元格：GFM 表格无法表达 `colspan`/`rowspan`，写回会丢结构。
- 列宽持久化：GFM 语法没有列宽，拖拽宽度仅当前视图有效。
- 从 HTML 粘贴复杂表格的规范化（另议）。

## 方案

考虑过三种：

1. **React 浮层**：编辑器把表格选区状态回调给 `useDocument`，由 `App` 渲染 React 工具条。与现有查找状态回调一致，但要新增 IPC 式状态管道，每次光标移动都会触发 React 重渲染。
2. **ProseMirror PluginView（选用）**：插件自己创建原生 DOM 工具条，挂在 `.markdown-editor` 容器内，随编辑器选区更新定位。零 React 状态，随编辑器实例创建/销毁，源码模式下自动消失。
3. **自定义表格 NodeView**：完全接管表格渲染。改动面最大，容易破坏现有表格编辑与列宽拖拽，收益有限。

选 2：改动集中在一个插件文件，复用 `prosemirror-tables` 已有的命令与 `selectedRect`，不触碰文档模型。

## 实现要点

- `src/renderer/src/editor/plugins/tableToolbar.ts`
  - `$prose` + `Plugin.view` 创建 `.hypora-table-toolbar`，`mousedown` 时 `preventDefault` 以保留选区。
  - 命令：`addRowBefore/After`、`addColumnBefore/After`、`deleteRow`、`deleteColumn`、`deleteTable`、`toggleHeaderRow`。
  - 对齐：对当前列逐行 `setNodeMarkup(..., { alignment })`。GFM 按列序列化对齐，只改当前单元格不会写回 Markdown。
  - 定位：相对 `.markdown-editor` 计算表格矩形，优先放在表格上方，空间不足时放下方；窗口 resize 时重算。
- `src/renderer/src/editor/index.css`：工具条样式，使用主题变量，支持深色模式。
- `MarkdownEditor.tsx`：`.use(tableToolbarPlugin)`。

## 测试

- e2e：工具条在表格内可见、离开表格隐藏；插入行/列改变行列数；居中对齐后 Markdown 出现 `:-:`；删除行/表格后 DOM 与工具条状态正确。
- 回归：全量单测与全量 e2e。

## 已知限制

- 列宽、单元格合并无法写回 Markdown。
- 对齐作用于当前列；不同列可分别设置。
