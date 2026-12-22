# 粘贴 HTML 表格与首选项扩展设计（2026-12-23）

## 意图

1. 从网页或 Excel 复制表格粘贴进编辑器时不丢内容。
2. 首选项面板覆盖更多常用设置，减少翻菜单。

用户是唯一最终用户：不丢数据第一，中文输入流畅第二。

## 一、粘贴 HTML 表格

### 问题

GFM 表格模型只支持矩形、无合并单元格、单元格内为块级段落（Markdown 序列化时压成一行）。剪贴板 HTML 里的 `colspan`/`rowspan`、单元格内的 `<p>`/`<ul>`、嵌套表格、`caption` 会被 ProseMirror 解析器丢弃或拆成多个表格。

### 方案

在 `transformPastedHTML` 钩子里、ProseMirror 解析之前规范化（`src/renderer/src/editor/paste/normalizeTables.ts`）：

- 按 `thead/tbody/tfoot/tr` 顺序读取行，按 `colspan`/`rowspan` 放入网格；被覆盖的位置留空，内容保留在左上角单元格。
- 单元格内容压平为行内 HTML：块级边界变成 `<br>`，保留 `strong/em/code/a/mark/...` 等行内标签（只保留 `a` 的 `href`），图片保留 `src/alt/title`，嵌套表格取文本，丢弃脚本/样式/表单控件。
- 重建为单一 `<table><tbody>`，每行等宽；只有第 0 行允许 `<th>`（GFM 只有表头行，后续行出现 `th` 会让 ProseMirror 把表格拆开）。
- `caption` 移到表格前的段落；`align` 属性在合法时保留。
- 上限：5000 行、200 列、20 万单元格；超限时保持原样交给默认解析，避免内存爆炸。

非表格 HTML 原样返回。表格以外的粘贴行为不变。

### 测试

- 单测（jsdom）：非表格不变、span 展开且内容唯一、块级压平、嵌套表格与 caption、thead 表头与参差行、实体与脚本/事件清理。
- e2e：粘贴含 `rowspan`/`colspan`/多段落的 HTML 表格，断言 4 行 × 2 列且所有文字都在。

## 二、首选项扩展

### 新增设置（`src/shared/settings.ts`）

| 字段 | 范围/默认 | 作用 |
| --- | --- | --- |
| `autoSaveDelayMs` | 300–10000，默认 1000 | 自动保存延迟 |
| `lineHeight` | 1.2–2.4，默认 1.75 | 编辑器行距（CSS 变量） |
| `codeFontFamily` | 安全字符、≤120，默认 `Consolas` | 代码字体（CSS 变量） |
| `exportDirectory` | 路径或 `null` | 导出默认目录，优先于文档目录 |

`sidebarWidth` 复用已有设置，在面板里用滑块显示。

所有字段经 `mergeSettings` 校验，非法值回退旧值；`resolveExportDirectory` 是纯函数，单独测试优先级。

### 交互

- 面板新增：侧边栏宽度、行距、代码字体、自动保存延迟、导出目录（可浏览/清除）。
- 滑块即时生效并合并落盘；文本输入失焦或回车才提交，Esc 撤销草稿。
- 导出目录通过 `pickFolder` 选择。

### 测试

- 单测：`mergeSettings` 对新字段的接受/拒绝、`resolveExportDirectory` 优先级。
- e2e：修改各项后检查设置已持久化、行距/代码字体的 CSS 变量即时生效。

## 已知限制

- 合并单元格展开后内容只出现在左上角，其余格子为空（GFM 无法表达合并）。
- 代码字体必须是本机已安装字体，否则回退到等宽字体。
- 导出目录只影响导出/打印保存对话框，不影响普通保存。
