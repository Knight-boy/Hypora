# 光标处显示源码设计（2026-12-24）

## 意图

像 Typora 一样：光标进入某个元素时显示它的 Markdown 源码，光标离开后恢复渲染。用户选择了方案 A（行内标记 + 块级前缀，表格保持网格编辑）。

## 现状

只有公式、代码块、Mermaid、原始 HTML 有各自的源码编辑模式；普通行内标记和标题/列表/引用始终是渲染态。

## 方案

考虑过：

1. **装饰器 + 只读 widget**（选用）：用 ProseMirror `Decoration.widget` 在标记边界插入分隔符文本，文档模型不变，撤销/保存/IME 全部不受影响。
2. **可编辑分隔符**（完整 Typora 式）：需要把分隔符变成文档内容或自定义 node view，改动大，容易破坏 IME 与撤销。
3. **每个元素一个 node view**：接管渲染，范围过大。

## 实现（`src/renderer/src/editor/plugins/sourceAtCursor.ts`）

- 只在当前文本块内收集每种标记的连续区间（`Mark` 相同的相邻内联节点合并）。
- 选区与区间相交（含边界）时，在区间两端插入 `.hypora-markdown-source` widget：
  - `emphasis` → `*`，`strong` → `**`，`inlineCode` → `` ` ``，`strike_through` → `~~`，`highlight` → `==`，`link` → `[` … `](url)`。
- 块级前缀：标题 `#`×级别、引用 `> `×层数、列表 `- ` 或 `起始序号+索引. `，可组合。
- widget 为 `contenteditable=false`、`aria-hidden`、不可选中，只做展示。
- 分隔符文本放在 `data-source` 属性里、由 CSS `::before` 显示：不会进入 `textContent`，复制、查找和字数统计都不受影响。
- 只有编辑器获得焦点时才显示；失焦（如点进查找栏）立即恢复纯渲染。
- 输入法组词期间（`compositionstart`→`compositionend`）返回空装饰集，不增删 DOM。

## 测试

- e2e（`source-cursor.md` 样例）：加粗显示两个 `**`；移到引用后 `**` 消失、出现 `> `；标题 `# `；无序 `- `；有序 `1. `；链接 `[` 与 `](https://example.com)`；移到普通段落后全部消失。
- 回归：全量单测、全量 e2e、打包冒烟。

## 已知限制

- 分隔符只读，不能直接点击编辑（可正常删除/输入文本）。
- 只显示 GFM 核心标记；HTML 标记（`<u>`、`<sub>`、`<sup>`）不显示源码。
- 表格仍是网格编辑；代码块/公式/Mermaid 仍用原有源码编辑模式。
