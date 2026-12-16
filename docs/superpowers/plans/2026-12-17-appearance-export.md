# Hypora 外观设置与导出 实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 补齐设计文档的“外观和设置”与“导出”两节：浅色/深色/跟随系统主题、可调字号并持久化；导出独立 HTML（样式内嵌、图片内嵌 data URL、Mermaid 内嵌 SVG、数学用 MathML）与 PDF（不显示窗口 + 打印到 PDF，表格与图表不被分页切断）；导出不含文件头、不含编辑器界面元素、不执行任意 HTML。

**Architecture:** 主题用 `html[data-theme]` + CSS 变量实现，主进程 `nativeTheme.themeSource` 跟随设置，菜单项经现有“菜单动作 → 渲染进程 → updateSettings → 主进程同步”通道更新。字号用 CSS 变量 `--hypora-editor-font-size` 应用到 `.ProseMirror`。导出渲染管线完全在渲染进程：复用编辑器的 remark 插件解析 Markdown，预转换数学（KaTeX `output: 'mathml'`）、Mermaid（复用 `renderMermaid`）、代码（`highlightCode`）、图片（注入 `resolveImage`），再用 `remark-rehype` + `rehype-stringify` 生成正文 HTML，包进内嵌 `<style>` 的独立 HTML；主进程 IPC 负责保存对话框、写 HTML、以及把 HTML 写到临时文件后载入隐藏 `BrowserWindow` 调 `printToPDF`。导出模块在渲染进程按需动态 import，避免把导出专用依赖打进启动主包。

**Tech Stack:** Electron、electron-vite、React、TypeScript、Milkdown kit 7.25、unified/remark/rehype、remark-rehype、rehype-stringify、KaTeX、lowlight、mermaid、Vitest、Playwright Electron。

**Spec:** `docs/superpowers/specs/2026-12-16-hypora-design.md`

这是剩余工作的第三份计划（5），覆盖“外观和设置”“导出”。最后一份计划（6）是崩溃恢复副本与 NSIS 打包。说明：设计文档设置清单里的“窗口大小和位置”持久化此前计划未实现，也不在本计划，留待计划 6 一并处理。

## Global Constraints

- 平台：Windows。文件格式 UTF-8，不写隐藏元数据；“不动就不变”。
- 界面文字用中文，代码和提交信息用英文。提交信息用 `feat:`、`fix:`、`test:`、`chore:` 前缀。
- 每个任务结束时 `npm run test` 必须通过，`npm run test:e2e` 也必须通过。现有 82 个单元测试与 77 个端到端测试必须保持通过，除非本计划明确修改它们。
- 安全设置不变：`contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`。
- 新增依赖只在任务 2 安装，必须带 `--ignore-scripts`（禁止不带该参数的 `npm install`）：
  `npm install --ignore-scripts remark-rehype@11.1.2 rehype-stringify@10.0.1`
  除此之外不新增依赖。
- 主题只影响编辑界面；**导出固定浅色**。导出不含文件头、不含编辑器界面元素（光标、大纲、状态栏等）。
- 导出前必须询问保存位置；取消对话框不写文件、不报错。
- 导出 HTML 必须是独立文件：`<style>` 内嵌、图片转 data URL、Mermaid 为内嵌 SVG、数学为内嵌 MathML，不引用外部脚本/样式/图片/字体。
- 导出中的任意 HTML 不得被渲染成元素：只允许白名单标签（`br u sub sup kbd mark details summary`）由解析插件转换为元素；`<script>`、`<style>` 整段丢弃；其他未知 HTML 标签按源码文字转义输出；输出中不得出现来自原文的标签或事件属性。
- 导出模块（`src/renderer/src/export/buildExportDocument.ts`）必须通过动态 `import()` 加载，不得静态进入渲染进程启动主包。

## Review Focus

1. 深色主题下状态栏、外部修改横幅、打开错误提示、文件头源码块、代码高亮 token、脚注/引用/表格/详情块、欢迎页/文件树/大纲都可读，不出现浅底浅字或不可见控件。→ 任务 1
2. 主题设为“跟随系统”时，系统深浅色变化（`prefers-color-scheme` 变化）界面立即跟随；刷新/重启后主题与字号从设置恢复。→ 任务 1
3. 导出源里出现 `<script>`、`<style>`、`<img onerror>`、`<div onclick>`：输出中不得存在可执行标签或事件属性，白名单标签仍正常渲染。→ 任务 2
4. 导出时图片相对路径缺失、或引用库外绝对路径：不能崩溃、不能读取库外文件，显示占位文本。→ 任务 2
5. 导出 Mermaid 或公式语法错误：导出仍成功，错误以文字显示，不崩溃、不产生空白文档。→ 任务 2
6. 导出的 PDF 中表格与 Mermaid 图不被分页切断（CSS 分页规则）；导出内容不含文件头与编辑器 UI。→ 任务 2、4
7. 取消导出对话框不写文件、不报错；欢迎页（无文档）触发导出菜单不崩溃。→ 任务 3、4

---

### Task 1: 设置扩展、主题与字号

**Files:**
- Modify: `src/shared/settings.ts`, `src/shared/ipc.ts`
- Modify: `src/main/menu.ts`, `src/main/settings.ts`
- Create: `src/renderer/src/theme.css`
- Modify: `src/renderer/src/main.tsx`, `src/renderer/src/App.tsx`, `src/renderer/src/useDocument.ts`
- Modify: `src/renderer/src/editor/index.css`, `src/renderer/src/outline/outline.css`, `src/renderer/src/vault/vault.css`, `src/renderer/src/welcome/welcome.css`
- Test: `tests/unit/settings.test.ts`（追加）, `tests/e2e/appearance.spec.ts`

**Interfaces:**
- Consumes: 现有 `Settings` 持久化、`MenuAction` 菜单动作通道、`updateSettings`/`getSettings` IPC、现有 `toggle-autosave` 菜单同步方式。
- Produces（`src/shared/settings.ts`）：
  - `export type ThemeSetting = 'light' | 'dark' | 'system'`
  - `export const FONT_SIZE_MIN = 12`、`export const FONT_SIZE_MAX = 24`、`export const FONT_SIZE_DEFAULT = 16`
  - `Settings` 新增 `theme: ThemeSetting`、`fontSize: number`；`DEFAULT_SETTINGS` 新增 `theme: 'light'`、`fontSize: FONT_SIZE_DEFAULT`。
  - `mergeSettings` 校验：`theme` 只接受 `'light'|'dark'|'system'`；`fontSize` 只接受 `Number.isInteger` 且在 `[FONT_SIZE_MIN, FONT_SIZE_MAX]` 的数字；非法值保持原值。
- Produces（`src/shared/ipc.ts`）：`MenuAction` 追加 `'themeLight' | 'themeDark' | 'themeSystem' | 'fontSizeIncrease' | 'fontSizeDecrease' | 'fontSizeReset'`。
- Produces（`src/main/menu.ts`）：新增“视图”顶级菜单（放在“插入”之后）：
  - 主题子菜单，单选（`type: 'radio'`）：`浅色`（id `theme-light`）、`深色`（id `theme-dark`）、`跟随系统`（id `theme-system`），点击分别 `sendMenuAction(win, 'themeLight' | 'themeDark' | 'themeSystem')`。
  - 字号子菜单：`增大字号`（id `font-increase`）、`减小字号`（id `font-decrease`）、`恢复默认字号`（id `font-reset`），点击分别 `sendMenuAction(win, 'fontSizeIncrease' | 'fontSizeDecrease' | 'fontSizeReset')`。
- Produces（`src/main/settings.ts`）：`syncAppearance(settings: Settings)`：`nativeTheme.themeSource = settings.theme`，并同步三个主题菜单项的 `checked`（`theme-light`/`theme-dark`/`theme-system` 中与 `settings.theme` 对应的一项为 true）。在 `loadSettings` 与 `updateSettings` 写入后都调用它。
- Produces（`src/renderer/src/useDocument.ts`）：
  - 返回值新增 `theme: ThemeSetting`、`fontSize: number`；初始值为 `DEFAULT_SETTINGS.theme`/`DEFAULT_SETTINGS.fontSize`，`ensureSettingsLoaded` 完成后从设置更新。
  - 菜单动作处理：`themeLight/themeDark/themeSystem` → 计算新主题、更新 `settingsRef`、`setTheme`、`window.hypora.updateSettings({ theme })` 成功后再用返回的 settings 同步；`fontSizeIncrease/fontSizeDecrease/fontSizeReset` → 基于 `settingsRef.current.fontSize` 计算（+1 不超过 `FONT_SIZE_MAX`、−1 不低于 `FONT_SIZE_MIN`、重置为 `FONT_SIZE_DEFAULT`），同样更新并持久化。`runMenuAction` 末尾原来的 `else editorRef.current?.insertTable()` 改为显式 `else if (action === 'insertTable') editorRef.current?.insertTable()`。
- Produces（`src/renderer/src/App.tsx`）：
  - 用 `doc.theme`/`doc.fontSize` 的两个 `useEffect`：
    - 主题：`const media = window.matchMedia('(prefers-color-scheme: dark)')`；`apply()` 计算 `resolved = theme === 'system' ? (media.matches ? 'dark' : 'light') : theme` 并设置 `document.documentElement.dataset.theme = resolved`；`theme === 'system'` 时监听 `media.addEventListener('change', apply)` 并在清理时移除。
    - 字号：`document.documentElement.style.setProperty('--hypora-editor-font-size', `${doc.fontSize}px`)`。
- Produces（`src/renderer/src/theme.css`，在 `main.tsx` 中 `import './theme.css'`，放在 App 样式前）：
  - `:root` 定义浅色 CSS 变量；`html[data-theme='dark']` 覆盖为深色；`html, body { margin: 0; background: var(--hypora-bg); color: var(--hypora-fg); }`。
  - 变量与取值（浅色/深色）：

| 变量 | 浅色 | 深色 |
|---|---|---|
| `--hypora-bg` | `#ffffff` | `#1e1f22` |
| `--hypora-fg` | `#24292f` | `#e6edf3` |
| `--hypora-muted` | `#57606a` | `#9198a1` |
| `--hypora-subtle` | `#8c959f` | `#6e7681` |
| `--hypora-border` | `#e5e7eb` | `#3d444d` |
| `--hypora-border-strong` | `#d0d7de` | `#545d68` |
| `--hypora-surface` | `#f8f9fa` | `#22262c` |
| `--hypora-surface-hover` | `#eaeef2` | `#30363d` |
| `--hypora-surface-hover-soft` | `#f3f4f6` | `#2a2f36` |
| `--hypora-code-bg` | `#f6f8fa` | `#2a2f36` |
| `--hypora-accent` | `#0969da` | `#4493f8` |
| `--hypora-accent-hover` | `#0860ca` | `#58a6ff` |
| `--hypora-accent-bg` | `#ddf4ff` | `#1f3a5f` |
| `--hypora-danger` | `#cf222e` | `#f85149` |
| `--hypora-danger-bg` | `#ffebe9` | `#3c1618` |
| `--hypora-danger-border` | `#ffcecb` | `#7a2a2e` |
| `--hypora-warning-fg` | `#7d4e00` | `#e3b341` |
| `--hypora-warning-bg` | `#fff8c5` | `#3b2e00` |
| `--hypora-warning-border` | `#f0d58c` | `#6b5200` |
| `--hypora-quote-border` | `#d0d7de` | `#484f58` |
| `--hypora-table-border` | `#cfd6de` | `#484f58` |
| `--hypora-th-bg` | `#f2f4f7` | `#2d333b` |
| `--hypora-details-bg` | `#fafbfc` | `#22262c` |
| `--hypora-highlight-bg` | `#fff3a3` | `#5d5312` |
| `--hypora-code-keyword` | `#cf222e` | `#ff7b72` |
| `--hypora-code-string` | `#0a3069` | `#a5d6ff` |
| `--hypora-code-number` | `#8250df` | `#d2a8ff` |
| `--hypora-code-comment` | `#6e7781` | `#8b949e` |
| `--hypora-diagram-bg` | `#ffffff` | `#ffffff` |
| `--hypora-diagram-border` | `#e5e7eb` | `#3d444d` |

  - 把 `index.css`、`outline.css`、`vault.css`、`welcome.css` 与 `App.tsx` 内联样式里的硬编码颜色替换为对应的 `var(--hypora-*)`（浅色下视觉与现在一致）。`index.css` 中 `.markdown-editor .ProseMirror` 的 `font-size: 16px` 改为 `font-size: var(--hypora-editor-font-size, 16px)`；`.hypora-diagram-bg`/`--hypora-diagram-border` 用于 `.is-mermaid .hypora-code-display`（深色下 Mermaid 图仍是白底卡片，保证默认主题 SVG 可读）；`.hljs-*` 颜色改用 `--hypora-code-*` 变量；`.katex-error` 用 `--hypora-danger`。
- 决策：默认主题为 `light`（保持现有外观），字号默认 16、范围 12–24、步长 1。主题菜单项的勾选由主进程在加载/更新设置时同步。

- [ ] **Step 1: 写设置合并的失败单元测试**

在 `tests/unit/settings.test.ts` 末尾追加：

```ts
test('合并设置校验 theme 与 fontSize', () => {
  const base = { ...DEFAULT_SETTINGS }
  expect(mergeSettings(base, { theme: 'dark', fontSize: 18 })).toMatchObject({ theme: 'dark', fontSize: 18 })
  expect(mergeSettings(base, { theme: 'system', fontSize: 12 })).toMatchObject({ theme: 'system', fontSize: 12 })
  expect(mergeSettings(base, { theme: 'blue', fontSize: 99 })).toMatchObject({ theme: 'light', fontSize: 16 })
  expect(mergeSettings(base, { theme: 1, fontSize: '18' })).toMatchObject({ theme: 'light', fontSize: 16 })
  expect(mergeSettings(base, { fontSize: 16.5 })).toMatchObject({ fontSize: 16 })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/unit/settings.test.ts`
Expected: FAIL：`DEFAULT_SETTINGS.theme`/`fontSize` 不存在或合并结果缺少字段。

- [ ] **Step 3: 扩展 `settings.ts` 与 `ipc.ts`，更新主进程菜单与设置同步**

按 Interfaces 修改 `src/shared/settings.ts`、`src/shared/ipc.ts`、`src/main/menu.ts`、`src/main/settings.ts`。

- [ ] **Step 4: 运行单元测试确认通过**

Run: `npx vitest run tests/unit/settings.test.ts`
Expected: PASS（含新增测试全部通过）。

- [ ] **Step 5: 实现主题变量与字号应用**

按 Interfaces 创建 `theme.css`，在 `main.tsx` 导入；替换四个 CSS 文件与 `App.tsx` 内联样式中的颜色为变量；`useDocument.ts` 增加 `theme`/`fontSize` 状态、菜单处理与返回值；`App.tsx` 增加两个 `useEffect` 应用 `data-theme` 与 `--hypora-editor-font-size`。

- [ ] **Step 6: 写端到端测试**

Create `tests/e2e/appearance.spec.ts`：

```ts
import { expect, test } from '@playwright/test'
import { copyFixture, launchApp } from './helpers'

test('菜单切换主题与字号立即生效并保存设置，重载后恢复', async () => {
  const app = await launchApp(await copyFixture('basic.md'))
  const page = await app.firstWindow()
  await expect(page.locator('#app .ProseMirror table')).toBeVisible()

  await app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('theme-dark')?.click())
  await expect.poll(() => page.evaluate(() => window.hypora.getSettings().then((s) => s.theme))).toBe('dark')
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark')
  const bg = await page.locator('.hypora-editor-scroll').evaluate((el) => getComputedStyle(el).backgroundColor)
  expect(bg).toBe('rgb(30, 31, 34)')
  await expect.poll(() => app.evaluate(({ nativeTheme }) => nativeTheme.themeSource)).toBe('dark')

  await app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('theme-light')?.click())
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe('light')
  const lightBg = await page.locator('.hypora-editor-scroll').evaluate((el) => getComputedStyle(el).backgroundColor)
  expect(lightBg).toBe('rgb(255, 255, 255)')

  await app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('theme-system')?.click())
  await expect.poll(() => app.evaluate(({ nativeTheme }) => nativeTheme.themeSource)).toBe('system')
  const expectedSystem = await page.evaluate(() =>
    window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
  )
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe(expectedSystem)

  await app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('font-increase')?.click())
  await expect.poll(() => page.evaluate(() => window.hypora.getSettings().then((s) => s.fontSize))).toBe(17)
  await expect(page.locator('#app .ProseMirror')).toHaveCSS('font-size', '17px')
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('font-decrease')?.click())
  await expect(page.locator('#app .ProseMirror')).toHaveCSS('font-size', '16px')
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('font-increase')?.click())
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('font-reset')?.click())
  await expect(page.locator('#app .ProseMirror')).toHaveCSS('font-size', '16px')

  await app.evaluate(({ Menu }) => {
    Menu.getApplicationMenu()?.getMenuItemById('theme-dark')?.click()
  })
  await app.evaluate(({ Menu }) => {
    Menu.getApplicationMenu()?.getMenuItemById('font-increase')?.click()
  })
  await app.evaluate(({ Menu }) => {
    Menu.getApplicationMenu()?.getMenuItemById('font-increase')?.click()
  })
  await expect.poll(() => page.evaluate(() => window.hypora.getSettings().then((s) => s.fontSize))).toBe(18)
  await page.reload()
  await expect(page.locator('#app .ProseMirror')).toHaveCSS('font-size', '18px')
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark')
  await app.close()
})
```

- [ ] **Step 7: 构建并运行端到端测试**

Run: `npm run build; npx playwright test tests/e2e/appearance.spec.ts tests/e2e/welcome.spec.ts`
Expected: appearance 1 passed + welcome 原有全部通过。若 `page.reload()` 后当前文档没有恢复（初始文件参数丢失），改为只断言主题/字号 DOM 已应用（欢迎页 `.welcome-page` 背景为深色、根变量字号为 18px），并在报告说明。

- [ ] **Step 8: 运行全部测试并提交**

Run: `npm run test; npm run test:e2e`
Expected: 全部通过。

```powershell
git add src/shared src/main/menu.ts src/main/settings.ts src/renderer/src tests/unit/settings.test.ts tests/e2e/appearance.spec.ts
git commit -m "feat: add light/dark theme and adjustable editor font size"
```

---

### Task 2: 导出渲染管线（Markdown → 独立 HTML）

**Files:**
- Create: `src/renderer/src/export/standaloneHtml.ts`
- Create: `src/renderer/src/export/markdownToHtml.ts`
- Test: `tests/unit/exportHtml.test.ts`

**Interfaces:**
- Consumes: 任务 2 安装的 `remark-rehype`、`rehype-stringify`；现有 `remarkParse`/`remarkGfm`/`remarkMath`（remark-math）与编辑器的 remark 插件 `remarkHighlight`、`remarkInlineHtml`、`remarkDetails`；`highlightCode`（`editor/highlightLoader`）；动态 `import('katex')`；`mermaidLoader` 的 `MermaidRenderResult` 类型。
- Produces（`standaloneHtml.ts`）：
  - `export function escapeHtml(value: string): string`：转义 `& < > " '`（`&amp; &lt; &gt; &quot; &#39;`）。
  - `export const EXPORT_CSS: string`：固定浅色导出样式，包含：正文排版（系统字体 + 中文族、`max-width: 860px`、`margin: 0 auto`、`padding: 40px 24px`、行高 1.75、`color: #24292f`、`background: #ffffff`）；h1–h6、p、blockquote、ul/ol、table（`border-collapse: collapse`，th/td 边框、th 背景 `#f2f4f7`）、pre/code（`#f6f8fa` 背景）、`mark.hypora-highlight`/`mark.hypora-html-mark`（`#fff3a3`）、`kbd`、`sub/sup`、`details`（边框、背景 `#fafbfc`，`summary` 加粗）、`.mermaid-diagram`（居中、svg `max-width: 100%`、`height: auto`）、`.mermaid-error`（红色错误文本）、`.math-block`（`margin: 1em 0`）、`math[display='block'] { display: block; margin: 1em 0; }`、`.image-placeholder`（虚线框灰色文本）、hljs token 颜色（keyword `#cf222e`、string `#0a3069`、number/title `#8250df`、comment `#6e7781` 斜体）、脚注区样式；`@page { size: A4; margin: 18mm 16mm; }`；`@media print` 中 `table, pre, .mermaid-diagram, details, blockquote, img, tr, th, td { break-inside: avoid; page-break-inside: avoid; }` 与 `h1, h2, h3, h4, h5, h6 { break-after: avoid; page-break-after: avoid; }`。
  - `export function buildStandaloneHtml(input: { title: string; bodyHtml: string }): string`：输出 `<!doctype html>`、`<html lang="zh-CN">`、`<meta charset="utf-8">`、`<title>${escapeHtml(title)}</title>`、`<style>${EXPORT_CSS}</style>`、`<body><article class="markdown-body">${bodyHtml}</article></body></html>`。
- Produces（`markdownToHtml.ts`）：
  - `export type ExportAssets = { resolveImage(src: string, alt: string): Promise<string | null>; renderMermaid(source: string, id: string): Promise<MermaidRenderResult> }`
  - `export async function renderExportBody(markdown: string, assets: ExportAssets): Promise<string>`，步骤：
    1. 解析与语法转换：`const processor = unified().use(remarkParse).use(remarkGfm).use(remarkMath).use(remarkHighlight).use(remarkInlineHtml).use(remarkDetails)`；`const tree = await processor.run(processor.parse(markdown))`。
    2. 异步预转换 mdast（遍历所有节点的 `children`，替换节点）：
       - `code` 节点：`lang = (node.lang ?? '').trim().toLowerCase()`；若 `lang === 'mermaid'` 则 `const result = await assets.renderMermaid(node.value, \`hypora-export-mermaid-${++seq}\`)`，成功替换为 `{ type: 'export_raw_html', value: \`<div class="mermaid-diagram">${result.svg}</div>\` }`，失败替换为 `{ type: 'export_raw_html', value: \`<pre class="mermaid-error">${escapeHtml(\`Mermaid 渲染失败：${result.message}\`)}</pre>\` }`；否则调用 `highlightCode(lang, node.value)` 得到 spans，用 `escapeHtml` 与 `export_code_html` 辅助函数按序生成 `<pre><code class="hljs${lang ? \` language-${escapeHtml(lang)}\` : ''}">…</code></pre>`（span 用 `<span class="...">` 包裹，类名只保留 `hljs-*` 安全字符，重叠 span 跳过），替换为 `export_raw_html`。
       - `inlineMath`：`(await import('katex')).default.renderToString(node.value, { displayMode: false, output: 'mathml', throwOnError: false })` → `export_raw_html` 值 `<span class="math-inline">${html}</span>`；`math`：同样 `displayMode: true` → `<div class="math-block">${html}</div>`。
       - `image`：`const src = typeof node.url === 'string' ? node.url : ''`；`const dataUrl = src === '' ? null : await assets.resolveImage(src, node.alt ?? '')`；替换为 `{ type: 'export_image', src: dataUrl, alt: node.alt ?? '', title: node.title ?? '', placeholder: node.alt ? \`${node.alt}（${src}）\` : src }`。
    3. 转 HTML：`const html = unified().use(remarkRehype, { allowDangerousHtml: true, handlers }).use(rehypeStringify, { allowDangerousHtml: true })`；`const hast = await html.run(tree)`；`return html.stringify(hast)`。
       `handlers`（键为 mdast `type`，处理器签名 `(state, node)`）：
       - `export_raw_html` → `{ type: 'raw', value: node.value }`
       - `export_image` → `node.src` 非空时 `{ type: 'element', tagName: 'img', properties: { src: node.src, alt: node.alt, ...(node.title ? { title: node.title } : {}) }, children: [] }`；否则 `{ type: 'element', tagName: 'span', properties: { className: ['image-placeholder'] }, children: [{ type: 'text', value: node.placeholder }] }`
       - `highlight` → `{ type: 'element', tagName: 'mark', properties: { className: ['hypora-highlight'] }, children: state.all(node) }`
       - `html_u`/`html_sub`/`html_sup`/`html_kbd` → 对应标签元素，子节点 `state.all(node)`；`html_mark` → `mark` 带 `className: ['hypora-html-mark']`；`html_br` → `{ type: 'element', tagName: 'br', properties: {}, children: [] }`
       - `html_summary` → `summary` 元素；`html_details` → `details` 元素，`properties: { open: '' }`（导出时默认展开，避免 PDF/阅读器隐藏内容），子节点 `state.all(node)`
       - `html`：`value = node.value ?? ''`；若 `/^\s*<\s*\/?\s*(script|style)\b/i.test(value)` 返回 `{ type: 'text', value: '' }`（丢弃脚本/样式标签）；否则返回 `{ type: 'text', value }`（未知 HTML 按源码文字转义输出）。
    4. 注意：`allowDangerousHtml: true` 只用于我们生成的 `raw` 节点（KaTeX/Mermaid/高亮）；输入 Markdown 的原始 HTML 从不进入 `raw`。

- [ ] **Step 1: 安装依赖**

Run：

```powershell
npm install --ignore-scripts remark-rehype@11.1.2 rehype-stringify@10.0.1
```

Expected：`package.json`/`package-lock.json` 变化，Electron 二进制不受影响。

- [ ] **Step 2: 写失败的单元测试**

Create `tests/unit/exportHtml.test.ts`：

```ts
import { expect, test } from 'vitest'
import { renderExportBody, type ExportAssets } from '../../src/renderer/src/export/markdownToHtml'
import { buildStandaloneHtml, escapeHtml } from '../../src/renderer/src/export/standaloneHtml'

const stubAssets: ExportAssets = {
  resolveImage: async (src) =>
    src === 'assets/a.png' ? 'data:image/png;base64,AAAA' : null,
  renderMermaid: async (source) =>
    source.includes('bad')
      ? { ok: false, message: 'Parse error' }
      : { ok: true, svg: '<svg id="m"></svg>' },
}

test('导出正文：标题、行内格式、列表、引用、表格、分割线', async () => {
  const html = await renderExportBody(
    '# 标题\n\n段落**粗体**、~~删~~、`code`、[链接](https://example.com)\n\n> 引用\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n- 项\n\n---\n',
    stubAssets,
  )
  expect(html).toContain('<h1>标题</h1>')
  expect(html).toContain('<strong>粗体</strong>')
  expect(html).toContain('<del>删</del>')
  expect(html).toContain('<code>code</code>')
  expect(html).toContain('<a href="https://example.com">链接</a>')
  expect(html).toContain('<blockquote>')
  expect(html).toContain('<table>')
  expect(html).toContain('<td>1</td>')
  expect(html).toContain('<li>项</li>')
  expect(html).toContain('<hr>')
})

test('导出正文：高亮、白名单内嵌 HTML 与 details 展开', async () => {
  const html = await renderExportBody(
    '==高亮==、<u>下</u>、H<sub>2</sub>O、x<sup>2</sup>、<kbd>Ctrl</kbd>、<mark>记</mark>、第一行<br>第二行\n\n<details>\n<summary>点击展开</summary>\n\n折叠内容\n\n</details>\n',
    stubAssets,
  )
  expect(html).toContain('<mark class="hypora-highlight">高亮</mark>')
  expect(html).toContain('<u>下</u>')
  expect(html).toContain('H<sub>2</sub>O')
  expect(html).toContain('x<sup>2</sup>')
  expect(html).toContain('<kbd>Ctrl</kbd>')
  expect(html).toContain('<mark class="hypora-html-mark">记</mark>')
  expect(html).toContain('<br>')
  expect(html).toContain('<details open>')
  expect(html).toContain('<summary>点击展开</summary>')
  expect(html).toContain('折叠内容')
})

test('导出正文：代码块按语言高亮，未知语言不抛错', async () => {
  const html = await renderExportBody('```js\nconst x = 1\n```\n\n```foo\n未知内容\n```\n', stubAssets)
  expect(html).toContain('<pre><code class="hljs language-js">')
  expect(html).toContain('hljs-keyword')
  expect(html).toContain('const')
  expect(html).toContain('未知内容')
})

test('导出正文：公式转 MathML，Mermaid 转 SVG 或错误文本，图片内嵌或占位', async () => {
  const html = await renderExportBody(
    '行内 $a^2$ 结束。\n\n$$\nE = mc^2\n$$\n\n```mermaid\ngraph TD\n  A --> B\n```\n\n```mermaid\nbad graph\n```\n\n![图](assets/a.png)\n\n![缺](assets/missing.png)\n',
    stubAssets,
  )
  expect(html).toContain('<math')
  expect(html).toMatch(/<math[^>]*display="block"/)
  expect(html).toContain('<div class="mermaid-diagram"><svg id="m"></svg></div>')
  expect(html).toContain('Mermaid 渲染失败：Parse error')
  expect(html).toContain('<img src="data:image/png;base64,AAAA" alt="图"')
  expect(html).not.toContain('<img src="assets/missing.png"')
  expect(html).toContain('image-placeholder')
  expect(html).toContain('assets/missing.png')
})

test('导出正文：不再渲染任意 HTML，script/style 被丢弃，白名单仍渲染', async () => {
  const html = await renderExportBody(
    '<script>alert(1)</script>\n\n<style>body{color:red}</style>\n\n<div onclick="x">块</div>\n\n<img src=x onerror="alert(2)">\n\n<u>安全</u>\n',
    stubAssets,
  )
  expect(html).not.toMatch(/<script|<style|<div|<img/i)
  expect(html).not.toMatch(/<[^>]*\son[a-z]+\s*=/i)
  expect(html).not.toContain('alert(1)')
  expect(html).toContain('&lt;div onclick')
  expect(html).toContain('<u>安全</u>')
})

test('导出正文：脚注编号引用并把定义放在文末', async () => {
  const html = await renderExportBody('正文引用[^a]。\n\n[^a]: 脚注甲的内容\n', stubAssets)
  expect(html).toMatch(/<sup[^>]*>.*1.*<\/sup>/s)
  expect(html).toContain('脚注甲的内容')
  expect(html.indexOf('脚注甲的内容')).toBeGreaterThan(html.indexOf('正文引用'))
})

test('独立 HTML 文档：标题转义、样式内嵌与打印分页规则', () => {
  const html = buildStandaloneHtml({ title: 'A <B>', bodyHtml: '<p>x</p>' })
  expect(html.startsWith('<!doctype html>')).toBe(true)
  expect(html).toContain('<title>A &lt;B&gt;</title>')
  expect(html).toContain('<style>')
  expect(html).toContain('<article class="markdown-body">')
  expect(html).toContain('@media print')
  expect(html).toContain('break-inside: avoid')
  expect(html).toContain('.mermaid-diagram')
  expect(html).toContain('@page')
  expect(escapeHtml(`<a href="x">&'`)).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&#39;')
})
```

- [ ] **Step 3: 运行测试确认失败**

Run: `npx vitest run tests/unit/exportHtml.test.ts`
Expected: FAIL，找不到模块 `export/markdownToHtml`。

- [ ] **Step 4: 实现 `standaloneHtml.ts` 与 `markdownToHtml.ts`**

按 Interfaces 实现。脚注结构由 `remark-rehype` 的默认 GFM 脚注处理（`mdast-util-to-hast`）生成；测试里脚注断言若与库实际输出（例如 `data-footnote-ref`、`user-content-fn-1` 前缀）有差异，按实际输出修正断言但保持“上标编号可定位到文末定义”的语义，并在报告说明。

- [ ] **Step 5: 运行单元测试确认通过**

Run: `npx vitest run tests/unit/exportHtml.test.ts`
Expected: PASS（7 passed）。

- [ ] **Step 6: 提交**

Run: `npm run test`
Expected: 全部通过。

```powershell
git add package.json package-lock.json src/renderer/src/export tests/unit/exportHtml.test.ts
git commit -m "feat: render markdown to a standalone HTML document for export"
```

---

### Task 3: 导出菜单、IPC 与 PDF/HTML 写出

**Files:**
- Modify: `src/shared/ipc.ts`
- Modify: `src/main/menu.ts`, `src/main/index.ts`
- Create: `src/main/export.ts`
- Modify: `src/preload/index.ts`, `src/renderer/src/env.d.ts`
- Create: `src/renderer/src/export/buildExportDocument.ts`
- Modify: `src/renderer/src/useDocument.ts`

**Interfaces:**
- Consumes: 任务 2 的 `renderExportBody`、`buildStandaloneHtml`；现有 `splitFrontMatter`、`imageDisplayFor`、`renderMermaid`、`showNotice`、`dialog.showSaveDialog`、`atomic`（不必）写文件。
- Produces（`src/shared/ipc.ts`）：
  - `export type ExportFormat = 'html' | 'pdf'`
  - `export type ExportResult = { canceled: true } | { ok: true; filePath: string } | { ok: false; message: string }`
  - `IPC.exportDocument: 'export:document'`
  - `MenuAction` 追加 `'exportHtml' | 'exportPdf'`
- Produces（`src/main/menu.ts`）：文件菜单“保存”之后插入分隔线与两个菜单项：`导出为 HTML…`（id `export-html`，click → `sendMenuAction(win, 'exportHtml')`）、`导出为 PDF…`（id `export-pdf`，click → `sendMenuAction(win, 'exportPdf')`）。
- Produces（`src/main/export.ts`）：
  - `export type ExportRequest = { format: ExportFormat; html: string; defaultName: string; directory?: string }`
  - `export function parseExportRequest(value: unknown): ExportRequest | null`（校验对象、`format` 为 `'html'|'pdf'`、`html` 为字符串、`defaultName` 为非空字符串、`directory` 为 `undefined` 或字符串；不合法返回 `null`）。
  - `export function registerExportIpc(): void`：`ipcMain.handle(IPC.exportDocument, async (event, payload: unknown): Promise<ExportResult> => …)`：
    1. `const request = parseExportRequest(payload)`；为 null 返回 `{ ok: false, message: '无效的导出请求' }`。
    2. 计算默认文件名：若 `defaultName` 不区分大小写地以 `.${format}` 结尾则原样，否则追加 `.${format}`；`parent = BrowserWindow.getFocusedWindow() ?? BrowserWindow.fromWebContents(event.sender) ?? undefined`；`options = { title: format === 'html' ? '导出为 HTML' : '导出为 PDF', defaultPath: request.directory ? join(request.directory, fileName) : fileName, filters: [{ name: format === 'html' ? 'HTML' : 'PDF', extensions: [format] }, { name: '所有文件', extensions: ['*'] }] }`；调用 `dialog.showSaveDialog(parent, options)`（没有 parent 时不传）；`canceled` 或无路径返回 `{ canceled: true }`。
    3. `format === 'html'`：`writeFile(filePath, request.html, 'utf8')`，成功返回 `{ ok: true, filePath }`，失败返回 `{ ok: false, message }`（错误信息用 `error instanceof Error ? error.message : String(error)`）。
    4. `format === 'pdf'`：调用 `printPdf(request.html, filePath)`：
       - `const tempDir = await mkdtemp(join(app.getPath('temp'), 'hypora-export-'))`；`tempFile = join(tempDir, 'export.html')`；`await writeFile(tempFile, html, 'utf8')`。
       - `win = new BrowserWindow({ show: false, width: 900, height: 1200, webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, javascript: false } })`；`await win.loadFile(tempFile)`；`const pdf = await win.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true })`；`await writeFile(filePath, pdf)`；成功返回 `{ ok: true, filePath }`。
       - 任何异常返回 `{ ok: false, message }`；`finally` 中销毁窗口（`!win.isDestroyed()` 时 `win.destroy()`）并 `rm(tempDir, { recursive: true, force: true })`（清理失败忽略）。
- Produces（`src/main/index.ts`）：`app.whenReady` 中调用 `registerExportIpc()`。
- Produces（`src/preload/index.ts` 与 `src/renderer/src/env.d.ts`）：
  `exportDocument(format: ExportFormat, html: string, defaultName: string, directory?: string): Promise<ExportResult>` → `ipcRenderer.invoke(IPC.exportDocument, { format, html, defaultName, directory })`。
- Produces（`src/renderer/src/export/buildExportDocument.ts`）：
  - `export type BuildExportOptions = { markdown: string; title: string; documentPath: string | null; pendingAssetsDir: string | null }`
  - `export async function buildExportDocument(options: BuildExportOptions): Promise<string>`：
    - `const body = splitFrontMatter(options.markdown).body`（导出不含文件头）；
    - `assets: ExportAssets = { resolveImage: async (src) => … , renderMermaid: (source, id) => renderMermaid(source, id) }`；`resolveImage`：`const display = imageDisplayFor(src, options.documentPath, options.pendingAssetsDir)`；`display.kind !== 'image'` 返回 `null`；否则 `fetch(display.url)`，`!response.ok` 返回 `null`，把 `await response.blob()` 用 `FileReader.readAsDataURL` 转成 data URL 字符串返回；任何异常返回 `null`。
    - `const bodyHtml = await renderExportBody(body, assets)`；`return buildStandaloneHtml({ title: options.title, bodyHtml })`。
- Produces（`src/renderer/src/useDocument.ts`）：
  - `exportDocument(format: ExportFormat): Promise<void>`：当前不是 `doc` 状态时直接返回；取 `markdown = editorRef.current?.getMarkdown() ?? ''`、`filePath = current.filePath`；`name = filePath ? filePath.split(/[\\/]/).pop() ?? '' : ''`；`title = filePath ? name.replace(/\.md$/i, '') : '未命名'`；`defaultName = \`${title}.${format}\``；`directory = filePath && /[\\/]/.test(filePath) ? filePath.replace(/[\\/][^\\/]*$/, '') : undefined`。
  - 导入方式必须是动态的：`const { buildExportDocument } = await import('./export/buildExportDocument')`。
  - 调用 `buildExportDocument({ markdown, title, documentPath: filePath, pendingAssetsDir: window.hypora.pendingAssetsDir })` 得 `html`，再 `const result = await window.hypora.exportDocument(format, html, defaultName, directory)`；`result.canceled` 直接返回；`result.ok` → `showNotice(\`已导出：${result.filePath}\`)`；否则 `showNotice(\`导出失败：${result.message}\`)`；整段包 try/catch，捕获时 `console.error('[Hypora] 导出失败', error)` 并 `showNotice('导出失败')`。
  - `runMenuAction` 增加 `exportHtml`/`exportPdf` 分支调用 `exportDocument`，并加入依赖数组。

- [ ] **Step 1: 实现 IPC、主进程导出模块、菜单与 preload**

按 Interfaces 修改/创建。先用 `npm run build` 确认类型检查通过。

- [ ] **Step 2: 实现 `buildExportDocument.ts` 与 `useDocument` 导出编排**

按 Interfaces 实现。注意 `useDocument.ts` 里对 `export/buildExportDocument` 只能动态 import，且 `showNotice` 已存在（自动 3 秒隐藏）。

- [ ] **Step 3: 构建**

Run: `npm run build`
Expected: 通过；构建输出中应出现独立的导出相关动态 chunk（index 主包不包含 remark-rehype/rehype-stringify 的静态引用；体积可接受的差异即可）。

- [ ] **Step 4: 运行全部测试并提交**

Run: `npm run test; npm run test:e2e`
Expected: 全部通过（现有 82 单元 + 77 端到端，不新增测试；导出流程的端到端验收在任务 4 补齐）。

```powershell
git add src/shared/ipc.ts src/main/menu.ts src/main/index.ts src/main/export.ts src/preload/index.ts src/renderer/src/env.d.ts src/renderer/src/export/buildExportDocument.ts src/renderer/src/useDocument.ts
git commit -m "feat: export documents to HTML and PDF from the menu"
```

---

### Task 4: 导出端到端验收

**Files:**
- Create: `tests/fixtures/export/note.md`、`tests/fixtures/export/assets/dot.png`
- Test: `tests/e2e/export.spec.ts`

**Interfaces:**
- Consumes: 任务 1–3 的主题/导出实现、`copyFixtureDir`/`tmpDir`/`launchApp` 测试辅助、`dialog.showSaveDialog` stub 方式（参考 `tests/e2e/document.spec.ts`）。

- [ ] **Step 1: 创建导出样例**

Create `tests/fixtures/export/note.md`：

```markdown
---
title: 不应出现在导出里
---

# 导出标题

正文包含==高亮==、<u>下划线</u>、<span onclick="x">源码HTML</span>、脚注[^a]和行内公式 $a^2$。

![点](assets/dot.png)

<script>alert('xss')</script>

```mermaid
graph TD
  A --> B
```

$$
E = mc^2
$$

| 名称 | 数量 |
| --- | ---: |
| 苹果 | 3 |

[^a]: 脚注内容
```

创建 1×1 PNG `tests/fixtures/export/assets/dot.png`：内容为 Base64 `iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==` 解码后的字节（可用 PowerShell：`[IO.File]::WriteAllBytes('tests/fixtures/export/assets/dot.png', [Convert]::FromBase64String('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='))`）。

- [ ] **Step 2: 写端到端测试**

Create `tests/e2e/export.spec.ts`：

```ts
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { copyFixtureDir, launchApp, tmpDir } from './helpers'

test('导出 HTML：独立文件、内嵌样式与图片、渲染公式图表、不含文件头与脚本', async () => {
  const dir = await copyFixtureDir('export')
  const notePath = join(dir, 'note.md')
  const target = join(tmpDir(), 'export.html')
  const app = await launchApp(notePath)
  const page = await app.firstWindow()
  await expect(page.locator('#app .ProseMirror h1')).toHaveText('导出标题')
  await app.evaluate(({ dialog }, t) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: t })
  }, target)
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('export-html')?.click())
  await expect.poll(() => existsSync(target), { timeout: 15000 }).toBe(true)
  const html = readFileSync(target, 'utf8')
  expect(html.startsWith('<!doctype html>')).toBe(true)
  expect(html).toContain('<title>note</title>')
  expect(html).toContain('<style>')
  expect(html).toContain('<h1>导出标题</h1>')
  expect(html).toContain('<mark class="hypora-highlight">高亮</mark>')
  expect(html).toContain('<u>下划线</u>')
  expect(html).toContain('&lt;span onclick')
  expect(html).not.toMatch(/<span[^>]*onclick/i)
  expect(html).not.toMatch(/<script/i)
  expect(html).not.toContain("alert('xss')")
  expect(html).not.toContain('不应出现在导出里')
  expect(html).toContain('<img src="data:image/png;base64,')
  expect(html).not.toContain('hypora-file://')
  expect(html).toContain('<div class="mermaid-diagram"><svg')
  expect(html).toContain('<math')
  expect(html).toContain('<table>')
  expect(html).toContain('脚注内容')
  expect(html).toContain('break-inside: avoid')
  expect(html).not.toMatch(/<link[^>]+href=/i)
  expect(html).not.toMatch(/src="http/i)
  await app.close()
})

test('导出 PDF：通过不显示窗口生成有效 PDF，完成后没有残留窗口', async () => {
  const dir = await copyFixtureDir('export')
  const notePath = join(dir, 'note.md')
  const target = join(tmpDir(), 'export.pdf')
  const app = await launchApp(notePath)
  const page = await app.firstWindow()
  await expect(page.locator('#app .ProseMirror h1')).toHaveText('导出标题')
  await app.evaluate(({ dialog }, t) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: t })
  }, target)
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('export-pdf')?.click())
  await expect.poll(() => existsSync(target), { timeout: 30000 }).toBe(true)
  const pdf = readFileSync(target)
  expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-')
  expect(pdf.length).toBeGreaterThan(1000)
  await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1)
  await app.close()
})

test('取消导出保存对话框不写文件也不报错', async () => {
  const dir = await copyFixtureDir('export')
  const notePath = join(dir, 'note.md')
  const app = await launchApp(notePath)
  const page = await app.firstWindow()
  await expect(page.locator('#app .ProseMirror h1')).toHaveText('导出标题')
  await app.evaluate(({ dialog }) => {
    dialog.showSaveDialog = async () => ({ canceled: true, filePath: undefined })
  })
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('export-html')?.click())
  await page.waitForTimeout(800)
  await expect(page.locator('#app .ProseMirror h1')).toHaveText('导出标题')
  const notice = await page.locator('#app .status-notice').count()
  expect(notice).toBe(0)
  await app.close()
})

test('欢迎页没有打开文档时触发导出菜单不崩溃', async () => {
  const app = await launchApp()
  const page = await app.firstWindow()
  await expect(page.getByRole('heading', { name: 'Hypora' })).toBeVisible()
  await app.evaluate(({ Menu }) => {
    Menu.getApplicationMenu()?.getMenuItemById('export-html')?.click()
    Menu.getApplicationMenu()?.getMenuItemById('export-pdf')?.click()
  })
  await page.waitForTimeout(300)
  await expect(page.getByRole('heading', { name: 'Hypora' })).toBeVisible()
  await app.close()
})
```

- [ ] **Step 3: 构建并运行端到端测试**

Run: `npm run build; npx playwright test tests/e2e/export.spec.ts`
Expected: 4 passed。若 PDF 生成时间较长导致 `existsSync` 超时，可把超时调到 45000 并在报告说明；若 `dialog.showSaveDialog` stub 签名导致取消用例异常，按 `document.spec.ts` 的 stub 写法调整。

- [ ] **Step 4: 运行全部测试并提交**

Run: `npm run test; npm run test:e2e`
Expected: 全部通过。

```powershell
git add tests/fixtures/export tests/e2e/export.spec.ts
git commit -m "test: verify HTML and PDF export end to end"
```

---

## 完成标准

- `npm run test` 全部通过；`npm run test:e2e` 全部通过（现有 82 单元 + 77 端到端保持通过，并新增本计划测试）。
- 新依赖只有 `remark-rehype@11.1.2`、`rehype-stringify@10.0.1`（及其传递依赖），用 `--ignore-scripts` 安装。
- 主题三档（浅色/深色/跟随系统）可从菜单切换并持久化；`nativeTheme.themeSource` 与菜单勾选同步；深色下各界面组件可读；字号 12–24 可调并持久化并立即作用于编辑器。
- 导出 HTML 为单文件：内嵌样式、图片 data URL、Mermaid SVG、MathML 公式、代码高亮、脚注文末编号；无文件头、无脚本、无未知 HTML 元素/事件属性、无外部资源引用。
- 导出 PDF 经隐藏窗口 `printToPDF` 生成有效 PDF；表格与 Mermaid 图带分页保护；导出结束无残留窗口/临时文件。
- 取消保存对话框不写文件不报错；欢迎页触发导出菜单无副作用。
- 仍需人工确认（无法自动化）：深色主题下逐页视觉检查（欢迎页、文件树、大纲、状态栏、外部修改横幅、文件头、代码高亮、脚注、详情块）；导出的 HTML 在 Edge/Chrome 打开后的排版与 Mermaid 图观感；导出的 PDF 在阅读器中的分页、字体与表格/图表完整性。
