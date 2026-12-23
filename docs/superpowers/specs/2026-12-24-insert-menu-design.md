# 插入菜单扩展设计（2026-12-24）

## 意图

「插入」菜单原来只有表格。希望像 Typora 一样，可以直接插入段落、代码块、引用、列表、任务列表、公式块、分隔线等常见 Markdown 块。

## 方案

考虑过：

1. **菜单 → 编辑器命令**（选用）：每个菜单项发送一个 `MenuAction`，`useDocument` 在有所见即所得标签时调用 `MarkdownEditorHandle.insertBlock(kind)`；编辑器用 ProseMirror 命令完成插入。
2. **菜单 → 直接改 Markdown 文本**：在光标处拼 Markdown 再重新解析。会重置选区、破坏撤销粒度，且源码模式与所见即所得行为不一致。
3. **工具条按钮**：与现有表格工具条类似，但块级插入更适合菜单。

选 1：复用现有菜单动作管道，插入是原子的 ProseMirror 事务，可撤销。

## 实现

- `src/renderer/src/editor/insertBlock.ts`：`insertBlockCommand(kind)`。
  - 段落/代码块/公式块/分隔线：在光标所在顶层块后插入新节点并把光标放到新块（空段落转代码块时直接 `setBlockType`）。
  - 引用：`wrapIn(blockquote)`；无序/有序列表：`wrapInList`。
  - 任务列表：先包成无序列表，再把列表项的 `checked` 设为 `false`。
- `MarkdownEditorHandle.insertBlock` 通过 `editor.action` 执行并聚焦。
- `menu.ts` 新增菜单项（`insert-paragraph` 等 id）；`MenuAction` 增加对应字符串；`useDocument` 用映射表分发。源码模式下忽略（与插入表格一致）。

## 测试

- e2e 参数化 8 个用例：点击菜单后出现对应的 `p`/`pre`/`blockquote`/`ul`/`ol`/任务复选框/公式块/`hr`。
- 回归：全量单测、全量 e2e、打包冒烟。

## 已知限制

- 只在所见即所得模式生效；源码模式仍直接编辑 Markdown。
- 插入位置是当前顶层块之后（列表/引用为包裹当前块）。
