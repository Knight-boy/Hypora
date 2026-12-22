# 表格合并/拆分、字数增强与冒烟脚本归档设计（2026-12-23）

## 意图

继续打磨表格编辑与字数统计，并把打包冒烟脚本变成仓库里可复用的资产。

## 一、表格合并/拆分与右键菜单

### 约束

GFM 表格不能表达 `colspan`/`rowspan`。若把合并后的表格直接序列化，会丢单元格或写坏表格。

### 方案

- 工具条新增「合并」「拆分」，直接复用 `prosemirror-tables` 的 `mergeCells`/`splitCell`；仅在命令可用时启用（普通光标下合并不可用，需先拖选多个单元格）。
- 右键单元格弹出 `.hypora-table-menu`，包含与工具条相同的命令，禁用状态实时计算。
- 安全性：包装 Milkdown 的 `documentSerializerCtx`，序列化前用 `expandMergedTables(doc)` 把合并单元格展开成矩形网格（内容留在左上角、覆盖格补空段落）。所有保存/导出路径都走 `MarkdownEditorHandle.getMarkdown()`，因此不会写入坏 Markdown。
- 合并只在内存中可见；保存后重新打开会恢复为展开后的普通表格（已知限制，界面上以文档说明）。

### 测试

- e2e：右键菜单插入行；拖选两个表头单元格 → 合并 → 首行只剩 1 格 → `getMarkdown()` 首行仍为 2 列且包含两格文字 → 拆分恢复 2 格。

## 二、字数统计增强

- 纯函数 `selectionStats(prefix, selectedText)`：选中字数/词数与光标行列（1 基）。
- 纯函数 `readingMinutes(words)`：每 300 字一分钟，向上取整。
- 编辑器插件在选区变化时上报 `SelectionStats`；源码模式由 textarea 的 select/keyup/click 事件上报。
- 右下角显示：`字数 · 字符 · 约 N 分钟 · 选中 K 字 · 行:列 · UTF-8/BOM · LF/CRLF`。

### 测试

- 单测：选区统计（含 CRLF）、阅读时间边界。
- e2e：阅读时间、编码、行列、Shift 选择后出现“选中”，继续输入后字数增加。

## 三、打包冒烟脚本

把 `.superpowers`（被 gitignore）里的 `packaged-smoke.mjs` 移到 `scripts/packaged-smoke.mjs`，README 开发章节说明用法：先 `npm run dist`，再 `node scripts/packaged-smoke.mjs`。

## 已知限制

- 合并单元格不会持久化到 Markdown。
- 阅读时间按 300 字/分钟估算。
- 行列是文档坐标（按文本位置），不是屏幕上的视觉行。
