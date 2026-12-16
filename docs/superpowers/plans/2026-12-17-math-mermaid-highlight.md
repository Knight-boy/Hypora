# Hypora 公式、Mermaid 与代码高亮 实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 补齐设计文档中的渲染类语法：`$...$` 行内公式与 `$$...$$` 块级公式（KaTeX）、`mermaid` 代码块渲染为图表、代码块语法高亮；三个体积大的库都按需加载（文档里出现对应内容时才加载），渲染失败不崩溃。

**Architecture:** 公式用 `remark-math` 提供 mdast `inlineMath` / `math` 节点与读写，Milkdown 用 atom 节点 + `$view` node view 渲染 KaTeX；选中公式节点时 node view 显示输入框/文本域编辑源码，提交时用事务更新节点属性。代码块用 `$view` 替换 `codeBlockSchema` 的视图（源码区 + 展示区），语法高亮用 `lowlight` 产出 hast 再转 ProseMirror 行内 decoration，异步加载完成后刷新 decoration。Mermaid 复用代码块视图的展示区：语言为 `mermaid` 且光标不在块内时显示渲染的 SVG，光标在块内时显示源码；渲染通过动态 `import('mermaid')` 与串行队列完成，用代数令牌丢弃过期结果。

**Tech Stack:** Electron、electron-vite、React、TypeScript、Milkdown kit（`@milkdown/kit` 7.25）、remark-math、KaTeX、lowlight/lowlight（highlight.js）、mermaid、Vitest、Playwright Electron。

**Spec:** `docs/superpowers/specs/2026-12-16-hypora-design.md`

这是拆分后的第二份剩余计划（4），覆盖设计文档的“数学公式”“Mermaid 渲染”“代码块语法高亮”“启动性能（大库按需加载）”。后续计划：5 主题、字号与导出（HTML/PDF，含 Mermaid 内嵌 SVG、数学转 HTML、`<script>`/事件属性净化）；6 崩溃恢复与打包。

## Global Constraints

- 平台：Windows。
- 打开文件后不做任何修改就保存，文件字节保持不变；未修改时保存不写文件。修改一处后保存：其余内容含义不变。
- 界面文字用中文，代码和提交信息用英文。提交信息用 `feat:`、`fix:`、`test:`、`chore:` 前缀。
- 每个任务结束时 `npm run test` 必须通过，`npm run test:e2e` 也必须通过。现有 74 个单元测试与 69 个端到端测试必须保持通过，除非本计划明确修改它们。
- 安全设置不变：`contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`。
- 新增依赖只在对应任务安装，必须带 `--ignore-scripts`（禁止不带该参数的 `npm install`，Electron 二进制是手工下载的）：
  - 任务 1：`npm install --ignore-scripts remark-math@6.0.0 katex@0.19.1`
  - 任务 2：`npm install --ignore-scripts lowlight@3.3.0`
  - 任务 3：`npm install --ignore-scripts mermaid@12.4.1`
  除此之外不新增依赖。
- 按需加载是硬要求：`katex`、`mermaid`、`lowlight`（含 highlight.js）只能在对应内容出现时通过动态 `import()` 加载，禁止在模块顶层静态 `import` 这些库（`import type` 除外）。
- Mermaid 渲染使用 `securityLevel: 'strict'`，不联网；渲染出错时在图表位置显示错误信息，不能让程序崩溃或卡死。
- 编辑器 DOM 结构变更后，现有端到端测试必须保持通过（尤其 `tests/e2e/editor.spec.ts`、`tests/e2e/roundtrip.spec.ts`）。
- 用 `<input>` / `<textarea>` 编辑公式源码时，`keydown` 等事件要 `stopPropagation()`，并且 `event.isComposing` 为真时不提交（保护中文输入法组字）。

## Review Focus

设计文档没有逐一说明、但真实使用中很容易遇到的情况。每一条都在对应任务里有测试。

1. 正文里的单个 `$`（价格、命令行提示符）或未闭合的 `$$` 不能被误判成公式，必须按普通文本原样保留。→ 任务 1
2. 公式 LaTeX 语法错误（如 `$\frac{1$`）时显示 KaTeX 错误标记，程序不崩溃，用户仍能进入编辑并改对。→ 任务 1
3. 代码块语言未知（` ```foo `）或没写语言时，高亮不能抛错，代码内容原样显示、可编辑、写回不变。→ 任务 2
4. Mermaid 语法错误时在图表位置显示错误信息，不崩溃；错误图元不能残留在页面其他位置；`<script>`、事件属性等危险内容不执行。→ 任务 3
5. 光标在 Mermaid 代码块内时显示源码、离开后恢复图表；快速连续修改源码或切换文档时只显示最新源码对应的图，过期结果被丢弃。→ 任务 3
6. 没有公式、Mermaid、代码块的文档启动时不加载这三个大库；有对应内容时才加载。→ 任务 1–4

---

### Task 1: 数学公式与 KaTeX 按需加载

**Files:**
- Create: `src/renderer/src/editor/mathLoader.ts`
- Create: `src/renderer/src/editor/plugins/math.ts`
- Modify: `src/renderer/src/editor/MarkdownEditor.tsx`, `src/renderer/src/editor/index.css`
- Modify: `tests/fixtures/kitchen-sink.md`, `tests/e2e/roundtrip.spec.ts`
- Create: `tests/fixtures/math.md`
- Test: `tests/unit/mathMarkdown.test.ts`, `tests/e2e/math.spec.ts`

**Interfaces:**
- Consumes: 任务 1 安装的 `remark-math`、`katex`；Milkdown 的 `$nodeSchema`、`$view`、`$remark`；`@milkdown/kit/prose/state` 的 `TextSelection`。
- Produces（`mathLoader.ts`）：
  - `export function loadKatex(): Promise<typeof import('katex').default>` — 单例懒加载：第一次调用时执行 `Promise.all([import('katex'), import('katex/dist/katex.min.css')]).then(([mod]) => mod.default ?? mod)`（若 Vite 构建不接受动态 import CSS，可改为在动态 import 的同一模块里静态 import CSS，或退化为静态 import `katex/dist/katex.min.css` 并在报告里记录，但 `katex` JS 必须动态 import）。
  - `export async function renderMathHtml(source: string, displayMode: boolean): Promise<string>` — `const katex = await loadKatex(); return katex.renderToString(source, { displayMode, throwOnError: false })`。空源码返回 `''`。
- Produces（`plugins/math.ts`）：
  - `export const remarkMathPlugin = $remark('remarkMath', () => remarkMath)`（`remarkMath` 为 `remark-math` 默认导出）。
  - `export const mathInlineSchema = $nodeSchema('math_inline', ...)`：`inline: true`、`group: 'inline'`、`atom: true`、`attrs: { value: { default: '', validate: 'string' } }`；`parseDOM: [{ tag: 'span[data-type="math_inline"]', getAttrs: (dom) => ({ value: (dom as HTMLElement).dataset.value ?? '' }) }]`；`toDOM: (node) => ['span', { 'data-type': 'math_inline', 'data-value': node.attrs.value }]`；`parseMarkdown` 匹配 `type === 'inlineMath'` 并 `state.addNode(type, { value: node.value })`；`toMarkdown` 匹配 `node.type.name === 'math_inline'` 并 `state.addNode('inlineMath', void 0, node.attrs.value)`。
  - `export const mathBlockSchema = $nodeSchema('math_block', ...)`：`group: 'block'`、`atom: true`、同样的 `value` attr；`parseDOM: [{ tag: 'div[data-type="math_block"]', ... }]`；`toDOM: (node) => ['div', { 'data-type': 'math_block', 'data-value': node.attrs.value }]`；`parseMarkdown` 匹配 `type === 'math'`，`state.addNode(type, { value: node.value })`；`toMarkdown` 匹配 `node.type.name === 'math_block'`，`state.addNode('math', void 0, node.attrs.value)`。
  - `export function createMathNodeViews(): MilkdownPlugin[]` 返回两个 `$view` 插件（类型断言为 `MilkdownPlugin[]`，沿用前一份计划的做法）：
    - 行内公式 node view：`dom` 为 `<span class="hypora-math-inline" contenteditable="false">`，内部 `<span class="hypora-math-render">` 放渲染结果。`render(value)` 用自增令牌调用 `renderMathHtml(value, false)`，`token !== current || destroyed` 时丢弃结果，否则 `renderHost.innerHTML = html`。`selectNode()` 进入编辑：创建 `<input class="hypora-math-input" type="text">`，`value = currentNode.attrs.value`；监听 `keydown`（先 `stopPropagation()`；`event.isComposing` 时 return；`Enter` → `preventDefault()` 后提交；`Escape` → 取消）、`mousedown`/`click`（`stopPropagation()`）、`blur`（提交）。提交：值相同则只恢复渲染并 `view.focus()`；值变化则 `const pos = getPos()`（非数字则放弃），派发 `const tr = view.state.tr.setNodeMarkup(pos, undefined, { ...currentNode.attrs, value: next })`，`tr.setSelection(TextSelection.near(tr.doc.resolve(pos + 1)))`，`view.dispatch(tr)`，`view.focus()`。取消：移除输入框、恢复渲染、`view.focus()`。`deselectNode()` 在仍在编辑时提交。`update(updated)` 类型不同返回 false，否则更新并重渲染。`ignoreMutation: () => true`，`destroy()` 置 `destroyed = true`。
    - 块级公式 node view：`dom` 为 `<div class="hypora-math-block" contenteditable="false">`，内部 `<div class="hypora-math-render">`；编辑用 `<textarea class="hypora-math-textarea">`，`Ctrl+Enter`（`event.ctrlKey || event.metaKey` 且 `Enter`）提交，`Escape` 取消，`blur` 提交；`render` 用 `renderMathHtml(value, true)`；提交后光标移到节点之后：`TextSelection.near(tr.doc.resolve(pos + currentNode.nodeSize))`。
- 决策：公式节点是 atom；渲染失败由 KaTeX 的 `throwOnError: false` 输出 `.katex-error`，不抛异常。公式源码的录入通过选中节点后出现的输入框/文本域完成。

- [ ] **Step 1: 安装依赖**

Run：

```powershell
npm install --ignore-scripts remark-math@6.0.0 katex@0.19.1
```

Expected：`package.json`/`package-lock.json` 变化，`node_modules/electron/dist/electron.exe` 仍存在。

- [ ] **Step 2: 写失败的单元测试（固定 remark-math 读写契约）**

Create `tests/unit/mathMarkdown.test.ts`：

```ts
import { expect, test } from 'vitest'
import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import remarkStringify from 'remark-stringify'

function parse(markdown: string): any {
  return unified().use(remarkParse).use(remarkGfm).use(remarkMath).parse(markdown)
}

function roundtrip(markdown: string): string {
  return unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkMath)
    .use(remarkStringify)
    .processSync(markdown)
    .toString()
}

test('行内公式解析为 inlineMath 并写回 $...$', () => {
  const paragraph = parse('前文 $a^2 + b^2$ 后文\n').children[0]
  const types = paragraph.children.map((n: any) => n.type)
  expect(types).toContain('inlineMath')
  expect(roundtrip('前文 $a^2 + b^2$ 后文\n')).toBe('前文 $a^2 + b^2$ 后文\n')
})

test('块级公式解析为 math 并规范写回为多行 $$ 块', () => {
  const tree = parse('$$\nE = mc^2\n$$\n')
  expect(tree.children[0].type).toBe('math')
  expect(tree.children[0].value).toBe('E = mc^2')
  expect(roundtrip('$$E = mc^2$$\n')).toBe('$$\nE = mc^2\n$$\n')
})

test('单个 $ 与未闭合的 $$ 保持普通文本', () => {
  const tree = parse('价格 $5 和 $10，命令 $ echo 结束。\n\n$$ 未闭合\n')
  expect(JSON.stringify(tree)).not.toContain('inlineMath')
  expect(JSON.stringify(tree)).not.toContain('"math"')
})
```

- [ ] **Step 3: 运行测试确认失败**

Run: `npx vitest run tests/unit/mathMarkdown.test.ts`
Expected: FAIL，找不到模块 `remark-math`（安装后第三/第二个断言若与库实际行为不符，以库实际行为为准修正断言并在报告说明）。

- [ ] **Step 4: 运行测试确认通过**

Run: `npx vitest run tests/unit/mathMarkdown.test.ts`
Expected: PASS（3 passed）。

- [ ] **Step 5: 实现 `mathLoader.ts` 与 `plugins/math.ts`**

按 Interfaces 实现。注意 `katex` 只能用动态 `import()`。

- [ ] **Step 6: 接入 Milkdown 并加样式**

在 `MarkdownEditor.tsx` 的 `.use(gfm)` 之后追加：

```ts
.use(remarkMathPlugin)
.use(mathInlineSchema)
.use(mathBlockSchema)
.use(createMathNodeViews())
```

在 `index.css` 末尾追加：

```css
.markdown-editor .ProseMirror .hypora-math-inline {
  display: inline;
  cursor: pointer;
}

.markdown-editor .ProseMirror .hypora-math-block {
  margin: 0 0 1em;
  overflow-x: auto;
  cursor: pointer;
}

.markdown-editor .ProseMirror .hypora-math-input {
  min-width: 80px;
  font-family: Consolas, 'Courier New', monospace;
  font-size: 0.9em;
}

.markdown-editor .ProseMirror .hypora-math-textarea {
  display: block;
  box-sizing: border-box;
  width: 100%;
  min-height: 64px;
  padding: 8px 10px;
  border: 1px solid #0969da;
  border-radius: 4px;
  font-family: Consolas, 'Courier New', monospace;
  font-size: 0.9em;
  line-height: 1.5;
  resize: vertical;
}

.markdown-editor .ProseMirror .katex-error {
  color: #cf222e;
}
```

- [ ] **Step 7: 更新综合样例中的块级公式写法**

`tests/fixtures/kitchen-sink.md`：把 `$$E = mc^2$$` 这一行改为：

```markdown
$$
E = mc^2
$$
```

`tests/e2e/roundtrip.spec.ts`：期望列表里把 `'$$E = mc^2$$'` 改为 `'$$\nE = mc^2\n$$'`。

- [ ] **Step 8: 写端到端测试**

Create `tests/fixtures/math.md`：

```markdown
行内公式 $a^2 + b^2 = c^2$ 结束。

错误公式 $\frac{1$ 结束。

$$
E = mc^2
$$
```

Create `tests/e2e/math.spec.ts`：

```ts
import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { copyFixture, launchApp } from './helpers'

test('打开含公式的文件时渲染 KaTeX，语法错误显示错误标记', async () => {
  const filePath = await copyFixture('math.md')
  const app = await launchApp(filePath)
  const page = await app.firstWindow()
  const editor = page.locator('#app .ProseMirror')
  await expect(editor.locator('.hypora-math-inline .katex')).toBeVisible()
  await expect(editor.locator('.hypora-math-block .katex-display')).toBeVisible()
  await expect(editor.locator('.katex-error')).toBeVisible()
  await expect(editor).not.toContainText('$a^2')
  await app.close()
})

test('点击行内公式进入源码编辑，回车提交后写回 Markdown', async () => {
  const filePath = await copyFixture('math.md')
  const app = await launchApp(filePath)
  const page = await app.firstWindow()
  const inline = page.locator('#app .ProseMirror .hypora-math-inline').first()
  await expect(inline.locator('.katex')).toBeVisible()
  await inline.click()
  const input = page.locator('#app .ProseMirror .hypora-math-input')
  await expect(input).toBeVisible()
  await expect(input).toHaveValue('a^2 + b^2 = c^2')
  await input.fill('x^2 + y^2 = z^2')
  await input.press('Enter')
  await expect(page.locator('#app .ProseMirror .hypora-math-input')).toHaveCount(0)
  await expect(inline.locator('.katex')).toBeVisible()
  const markdown = await page.evaluate(() => (window as any).__editor.getMarkdown() as string)
  expect(markdown).toContain('$x^2 + y^2 = z^2$')
  await page.keyboard.press('Control+S')
  await expect.poll(() => readFileSync(filePath, 'utf8')).toContain('$x^2 + y^2 = z^2$')
  await app.close()
})

test('点击块级公式进入文本域编辑，失焦提交后写回规范形式', async () => {
  const filePath = await copyFixture('math.md')
  const app = await launchApp(filePath)
  const page = await app.firstWindow()
  const block = page.locator('#app .ProseMirror .hypora-math-block')
  await expect(block.locator('.katex-display')).toBeVisible()
  await block.click()
  const textarea = page.locator('#app .ProseMirror .hypora-math-textarea')
  await expect(textarea).toBeVisible()
  await expect(textarea).toHaveValue('E = mc^2')
  await textarea.fill('E = mc^2 + 1')
  await page.locator('#app .ProseMirror p').filter({ hasText: '行内公式' }).click()
  await expect(page.locator('#app .ProseMirror .hypora-math-textarea')).toHaveCount(0)
  await page.keyboard.press('Control+S')
  await expect.poll(() => readFileSync(filePath, 'utf8')).toContain('E = mc^2 + 1')
  const saved = readFileSync(filePath, 'utf8')
  expect(saved).toContain('$$\nE = mc^2 + 1\n$$')
  await app.close()
})
```

- [ ] **Step 9: 构建并运行端到端测试**

Run: `npm run build; npx playwright test tests/e2e/math.spec.ts tests/e2e/roundtrip.spec.ts`
Expected: math 3 passed + roundtrip 3 passed。若 `katex` 动态 import CSS 构建报错，按 Interfaces 中的备选方案处理并记录。

- [ ] **Step 10: 运行全部测试并提交**

Run: `npm run test; npm run test:e2e`
Expected: 全部通过。

```powershell
git add package.json package-lock.json src/renderer/src/editor tests/unit/mathMarkdown.test.ts tests/e2e/math.spec.ts tests/fixtures/math.md tests/fixtures/kitchen-sink.md tests/e2e/roundtrip.spec.ts
git commit -m "feat: render math with katex and edit formulas in place"
```

---

### Task 2: 代码块视图与语法高亮（lowlight 按需加载）

**Files:**
- Create: `src/renderer/src/editor/highlightTokens.ts`
- Create: `src/renderer/src/editor/highlightLoader.ts`
- Create: `src/renderer/src/editor/plugins/codeBlock.ts`
- Modify: `src/renderer/src/editor/MarkdownEditor.tsx`, `src/renderer/src/editor/index.css`
- Create: `tests/fixtures/code.md`
- Test: `tests/unit/highlightTokens.test.ts`, `tests/e2e/code-highlight.spec.ts`

**Interfaces:**
- Consumes: `codeBlockSchema`（`@milkdown/kit/preset/commonmark` 导出）；Milkdown `$view`、`$prose`；ProseMirror `Plugin`、`PluginKey`、`TextSelection`、`Decoration`、`DecorationSet`、`EditorView`；任务 2 安装的 `lowlight`。
- Produces（`highlightTokens.ts`）：
  - `export type HighlightSpan = { start: number; end: number; className: string }`
  - `export function collectHighlightSpans(tree: unknown): HighlightSpan[]` — 递归遍历 hast 风格树（`{ type: 'root' | 'element' | 'text', value?, properties?: { className?: string[] }, children? }`）：按顺序累加 `text` 节点 `value.length` 得到偏移；遇到 `element` 且 `properties.className` 为非空数组时，对其子节点覆盖的 `[start, end)` 每个文本片段生成 `{ start, end, className: className.join(' ') }`（同一元素内的多个文本子节点分别生成 span，偏移连续）；忽略没有 className 的元素（仍继续递归其子节点并推进偏移）。
- Produces（`highlightLoader.ts`）：
  - `export async function highlightCode(language: string, code: string): Promise<HighlightSpan[]>` — 懒加载单例：第一次调用 `const mod = await import('lowlight')`，用 `mod.createLowlight(mod.common)` 创建实例并缓存；`normalized = language.trim().toLowerCase()`；若 `normalized !== '' && hl.registered(normalized)` 则 `hl.highlight(normalized, code)`，否则 `hl.highlightAuto(code)`；把结果交给 `collectHighlightSpans`；任何异常 catch 后返回 `[]`（不得影响编辑）。
- Produces（`plugins/codeBlock.ts`）：
  - `export type CodeBlockContext = { refreshers: Set<() => void> }`
  - `export function createCodeBlockPlugins(context: CodeBlockContext): MilkdownPlugin[]` 返回三个插件：
    1. `$view(codeBlockSchema.node, () => (node, view, getPos) => …)`：`dom` 为 `<div class="hypora-code-block">`（`dataset.language = language`）；内部 `<pre class="hypora-code-source"><code></code></pre>`，其中 `<code>` 作为 `contentDOM`；另有一个 `<div class="hypora-code-display" contenteditable="false">`。`update(updated)` 类型不同返回 false，否则更新 `dataset.language` 并返回 true；`ignoreMutation: () => true`。向 `context.refreshers` 注册 `refresh`：用 `getPos()` 与 `view.state.selection` 判断选区是否在块内——`const sel = view.state.selection; const focused = sel.empty ? sel.from > pos && sel.from < pos + node.nodeSize : sel.from < pos + node.nodeSize && sel.to > pos`，切换 wrapper 的 `hypora-code-focused` 类；`destroy()` 从 `refreshers` 移除。暴露当前节点文本 `node.textContent` 供任务 3 使用（任务 2 只需维护节点引用）。
    2. 高亮插件 `$prose(() => new Plugin({ key: codeHighlightKey, state: { init: (_, state) => buildCodeDecorations(state.doc), apply: (tr, prev, _old, newState) => { if (!tr.docChanged && !tr.getMeta(codeHighlightKey)) return prev; return buildCodeDecorations(newState.doc) } }, props: { decorations: (state) => codeHighlightKey.getState(state) ?? null }, view: (editorView) => { views.add(editorView); return { destroy: () => { views.delete(editorView) } } } }))`：
       - 模块内维护 `const spansCache = new Map<string, HighlightSpan[]>()`（key 为 `${language}\u0000${code}`）、`const pending = new Set<string>()`、`const views = new Set<EditorView>()`。
       - `buildCodeDecorations(doc)`：遍历 `code_block` 节点（`doc.descendants((node, pos) => …)`）；`code = node.textContent`、`language = node.attrs.language`；key 已缓存则用 `collectHighlightSpans` 结果生成 `Decoration.inline(pos + 1 + span.start, pos + 1 + span.end, { class: span.className })`；未缓存则若不在 `pending` 中则 `pending.add(key)` 并 `void highlightCode(language, code).then((spans) => { pending.delete(key); spansCache.set(key, spans); for (const v of views) { try { v.dispatch(v.state.tr.setMeta(codeHighlightKey, 'refresh')) } catch { /* view 已销毁 */ } } })`，本次先用空结果。空代码块不请求。
       - `DecorationSet.create(doc, decos)` 返回。
    3. `$prose(() => new Plugin({ key: codeRefreshKey, view: () => ({ update() { for (const refresh of context.refreshers) refresh() } }) }))` — 选区或文档变化时让所有代码块刷新 `hypora-code-focused` 类。
  - 注意：`createCodeBlockPlugins` 返回数组需断言为 `MilkdownPlugin[]`（与任务 2/4 相同类型问题）。
- 决策：高亮用 ProseMirror 行内 decoration 实现，源码始终可编辑；未知语言退化到 `highlightAuto`，再出错则不高亮。`mermaid` 代码块在本任务中按普通代码块显示源码，任务 3 再接管。

- [ ] **Step 1: 安装依赖**

Run：

```powershell
npm install --ignore-scripts lowlight@3.3.0
```

Expected：`package.json`/`package-lock.json` 变化，新增 `lowlight`（及其 `highlight.js` 依赖），Electron 二进制不受影响。

- [ ] **Step 2: 写失败的单元测试**

Create `tests/unit/highlightTokens.test.ts`：

```ts
import { expect, test } from 'vitest'
import { collectHighlightSpans } from '../../src/renderer/src/editor/highlightTokens'

test('把 hast 语法树转换为文本偏移区间', () => {
  const tree = {
    type: 'root',
    children: [
      {
        type: 'element',
        properties: { className: ['hljs-keyword'] },
        children: [{ type: 'text', value: 'const' }],
      },
      { type: 'text', value: ' x = ' },
      {
        type: 'element',
        properties: { className: ['hljs-number'] },
        children: [{ type: 'text', value: '1' }],
      },
    ],
  }
  expect(collectHighlightSpans(tree)).toEqual([
    { start: 0, end: 5, className: 'hljs-keyword' },
    { start: 10, end: 11, className: 'hljs-number' },
  ])
})

test('嵌套元素与无 class 元素正确累计偏移', () => {
  const tree = {
    type: 'root',
    children: [
      { type: 'text', value: 'ab' },
      {
        type: 'element',
        properties: {},
        children: [
          { type: 'text', value: 'c' },
          {
            type: 'element',
            properties: { className: ['hljs-string', 'hljs-addition'] },
            children: [{ type: 'text', value: 'de' }],
          },
        ],
      },
      { type: 'text', value: 'f' },
    ],
  }
  expect(collectHighlightSpans(tree)).toEqual([
    { start: 3, end: 5, className: 'hljs-string hljs-addition' },
  ])
})

test('空树返回空数组', () => {
  expect(collectHighlightSpans({ type: 'root', children: [] })).toEqual([])
})
```

- [ ] **Step 3: 运行测试确认失败**

Run: `npx vitest run tests/unit/highlightTokens.test.ts`
Expected: FAIL，找不到模块。

- [ ] **Step 4: 实现 `highlightTokens.ts`**

按 Interfaces 实现。

- [ ] **Step 5: 运行单元测试确认通过**

Run: `npx vitest run tests/unit/highlightTokens.test.ts`
Expected: PASS（3 passed）。

- [ ] **Step 6: 实现 `highlightLoader.ts` 与 `plugins/codeBlock.ts`，接入 Milkdown 并加样式**

按 Interfaces 实现（`highlightLoader.ts` 里 `lowlight` 只能动态 `import('lowlight')`）。

在 `MarkdownEditor.tsx`：

```ts
const codeBlockRefreshersRef = useRef<Set<() => void>>(new Set())
```

在 `.use(createFootnotePlugins(...))` 之后追加：

```ts
.use(createCodeBlockPlugins({ refreshers: codeBlockRefreshersRef.current }))
```

在 `index.css` 末尾追加（并确保原有 `.ProseMirror pre` 规则的 margin 不叠加：给 `.hypora-code-block pre` 设 `margin: 0`，margin 由 `.hypora-code-block` 承担）：

```css
.markdown-editor .ProseMirror .hypora-code-block {
  margin: 0 0 1em;
}

.markdown-editor .ProseMirror .hypora-code-block pre {
  margin: 0;
}

.markdown-editor .ProseMirror .hypora-code-display {
  display: none;
}

.markdown-editor .ProseMirror .hypora-code-focused .hypora-code-source {
  outline: 2px solid #0969da;
  outline-offset: 1px;
}

.markdown-editor .ProseMirror .hljs-comment,
.markdown-editor .ProseMirror .hljs-quote {
  color: #6e7781;
  font-style: italic;
}

.markdown-editor .ProseMirror .hljs-keyword,
.markdown-editor .ProseMirror .hljs-selector-tag,
.markdown-editor .ProseMirror .hljs-literal,
.markdown-editor .ProseMirror .hljs-section,
.markdown-editor .ProseMirror .hljs-doctag,
.markdown-editor .ProseMirror .hljs-type,
.markdown-editor .ProseMirror .hljs-name,
.markdown-editor .ProseMirror .hljs-strong {
  color: #cf222e;
}

.markdown-editor .ProseMirror .hljs-string,
.markdown-editor .ProseMirror .hljs-regexp,
.markdown-editor .ProseMirror .hljs-attr,
.markdown-editor .ProseMirror .hljs-attribute,
.markdown-editor .ProseMirror .hljs-code,
.markdown-editor .ProseMirror .hljs-selector-class,
.markdown-editor .ProseMirror .hljs-selector-id,
.markdown-editor .ProseMirror .hljs-template-tag,
.markdown-editor .ProseMirror .hljs-template-variable {
  color: #0a3069;
}

.markdown-editor .ProseMirror .hljs-number,
.markdown-editor .ProseMirror .hljs-variable,
.markdown-editor .ProseMirror .hljs-symbol,
.markdown-editor .ProseMirror .hljs-bullet,
.markdown-editor .ProseMirror .hljs-built_in,
.markdown-editor .ProseMirror .hljs-title {
  color: #8250df;
}
```

- [ ] **Step 7: 写端到端测试**

Create `tests/fixtures/code.md`：

````markdown
```js
const x = 1
```

```foo
未知语言内容
```

后面的段落
````

Create `tests/e2e/code-highlight.spec.ts`：

```ts
import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { copyFixture, launchApp } from './helpers'

test('代码块按语言高亮，未知语言不报错且源码可编辑保存', async () => {
  const filePath = await copyFixture('code.md')
  const app = await launchApp(filePath)
  const page = await app.firstWindow()
  const editor = page.locator('#app .ProseMirror')
  const keyword = editor.locator('.hypora-code-block pre code .hljs-keyword').first()
  await expect(keyword).toHaveText('const')
  await expect(editor.locator('.hypora-code-block pre code .hljs-number').first()).toHaveText('1')

  const blocks = editor.locator('.hypora-code-block')
  await expect(blocks).toHaveCount(2)
  await expect(blocks.nth(1)).toContainText('未知语言内容')
  await expect(blocks.nth(0).locator('pre')).toBeVisible()

  await blocks.nth(1).locator('pre code').click()
  await page.keyboard.press('End')
  await page.keyboard.type('追加')
  await page.keyboard.press('Control+S')
  await expect.poll(() => readFileSync(filePath, 'utf8')).toContain('未知语言内容追加')
  const saved = readFileSync(filePath, 'utf8')
  expect(saved).toContain('const x = 1')
  expect(saved).toContain('```foo')
  await app.close()
})
```

- [ ] **Step 8: 构建并运行端到端测试**

Run: `npm run build; npx playwright test tests/e2e/code-highlight.spec.ts tests/e2e/roundtrip.spec.ts tests/e2e/editor.spec.ts`
Expected: code-highlight 1 passed + roundtrip 3 passed + editor 原有全部通过。

- [ ] **Step 9: 运行全部测试并提交**

Run: `npm run test; npm run test:e2e`
Expected: 全部通过。

```powershell
git add package.json package-lock.json src/renderer/src/editor tests/unit/highlightTokens.test.ts tests/e2e/code-highlight.spec.ts tests/fixtures/code.md
git commit -m "feat: highlight code blocks with lazy lowlight"
```

---

### Task 3: Mermaid 图表渲染

**Files:**
- Create: `src/renderer/src/editor/mermaidLoader.ts`
- Modify: `src/renderer/src/editor/plugins/codeBlock.ts`, `src/renderer/src/editor/index.css`
- Create: `tests/fixtures/mermaid.md`
- Test: `tests/unit/mermaidQueue.test.ts`, `tests/e2e/mermaid.spec.ts`

**Interfaces:**
- Consumes: 任务 2 的 `createCodeBlockPlugins(context)` 与代码块 node view；任务 3 安装的 `mermaid`（只能动态 `import()`）。
- Produces（`mermaidLoader.ts`）：
  - `export function createSerialQueue(): <T>(task: () => Promise<T>) => Promise<T>` — 内部维护 `let tail: Promise<unknown> = Promise.resolve()`；每次调用返回 `const run = tail.then(task, task)`（前一个任务失败不阻塞后续任务）；`tail = run.then(() => undefined, () => undefined)`；返回 `run`。
  - `export type MermaidRenderResult = { ok: true; svg: string } | { ok: false; message: string }`
  - `export async function renderMermaid(source: string, id: string): Promise<MermaidRenderResult>` — 懒加载单例：第一次调用 `const mod = await import('mermaid')`，`const mermaid = mod.default ?? mod`，调用 `mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', suppressErrorRendering: true })`；渲染经全局 `createSerialQueue()` 串行执行：`try { const parsed = await mermaid.parse(source); if (parsed === false) return { ok: false, message: '语法错误' }; const { svg } = await mermaid.render(id, source); return { ok: true, svg } } catch (error) { try { document.getElementById(id)?.remove() } catch {} ; return { ok: false, message: error instanceof Error ? error.message : String(error) } }`。若 `mermaid` v12 的 `parse` 在语法错误时抛异常而不是返回 false，以抛异常路径为准（catch 捕获）。
- Modify（`plugins/codeBlock.ts`）：
  - node view 增加 mermaid 分支：
    - `const language = (node.attrs.language ?? '').trim().toLowerCase()`；`isMermaid = language === 'mermaid'`；wrapper 切换 `is-mermaid` 类。
    - 每个 node view 维护 `let renderToken = 0`、`let lastSource: string | null = null`、`let destroyed = false`、模块级递增 `let renderSeq = 0`。
    - `scheduleMermaid(source: string)`：若 `!isMermaid` 清空展示区并把 `renderToken++`、`lastSource = null` 后返回；令 `const token = ++renderToken`、`const id = \`hypora-mermaid-${++renderSeq}\``；调用 `renderMermaid(source, id).then((result) => { if (destroyed || token !== renderToken) return; if (result.ok) { display.classList.remove('hypora-mermaid-error'); display.innerHTML = result.svg } else { display.classList.add('hypora-mermaid-error'); display.textContent = \`Mermaid 渲染失败：${result.message}\` } })`。
    - `refresh()`（在任务 2 的选区刷新里追加）：用 `getPos()` 取当前节点 `const currentNode = view.state.doc.nodeAt(pos)`；若类型不是 `code_block` 则返回；更新 wrapper 的 `dataset.language` 与 `is-mermaid` 类；若 `isMermaid` 且 `currentNode.textContent !== lastSource`，更新 `lastSource` 并 `scheduleMermaid(currentNode.textContent)`；同时切换 `hypora-code-focused`。创建时也调用一次 `refresh()`（初始渲染图表）。
    - 展示区 `mousedown` 监听：`event.preventDefault(); event.stopPropagation();` 用 `getPos()` 把选区放到代码块内容起点：`const tr = view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(pos + 1))).scrollIntoView(); view.dispatch(tr); view.focus()`（触发 `refresh()` → 显示源码）。
    - `destroy()`：`destroyed = true`，从 `refreshers` 移除，并移除展示区监听。
- 决策：Mermaid 源码在光标进入时显示的源码区是任务 2 的可编辑代码块源码（`highlightAuto` 对 mermaid 语法不适用，可能只是纯文本）；Mermaid 专有语法的语法高亮不在本版实现（写进报告的 deferred minor）。Mermaid 图以 `securityLevel: 'strict'` 渲染，禁止脚本与事件属性。

- [ ] **Step 1: 安装依赖**

Run：

```powershell
npm install --ignore-scripts mermaid@12.4.1
```

Expected：`package.json`/`package-lock.json` 变化，`mermaid` 安装成功，Electron 二进制不受影响。

- [ ] **Step 2: 写失败的单元测试（串行队列）**

Create `tests/unit/mermaidQueue.test.ts`：

```ts
import { expect, test } from 'vitest'
import { createSerialQueue } from '../../src/renderer/src/editor/mermaidLoader'

test('任务按调用顺序串行执行', async () => {
  const run = createSerialQueue()
  const log: string[] = []
  const first = run(async () => {
    log.push('start1')
    await new Promise((resolve) => setTimeout(resolve, 30))
    log.push('end1')
    return 1
  })
  const second = run(async () => {
    log.push('start2')
    log.push('end2')
    return 2
  })
  expect(await Promise.all([first, second])).toEqual([1, 2])
  expect(log).toEqual(['start1', 'end1', 'start2', 'end2'])
})

test('前一个任务失败不阻塞后续任务', async () => {
  const run = createSerialQueue()
  const failing = run(async () => {
    throw new Error('boom')
  })
  await expect(failing).rejects.toThrow('boom')
  const next = run(async () => 'ok')
  expect(await next).toBe('ok')
})
```

- [ ] **Step 3: 运行测试确认失败**

Run: `npx vitest run tests/unit/mermaidQueue.test.ts`
Expected: FAIL，找不到模块（`mermaidLoader.ts` 尚不存在）。

- [ ] **Step 4: 实现 `mermaidLoader.ts` 并运行单元测试**

Run: `npx vitest run tests/unit/mermaidQueue.test.ts`
Expected: PASS（2 passed）。

- [ ] **Step 5: 扩展代码块 node view 支持 Mermaid 并加样式**

按 Interfaces 修改 `plugins/codeBlock.ts`，在 `index.css` 末尾追加：

```css
.markdown-editor .ProseMirror .hypora-code-block.is-mermaid:not(.hypora-code-focused) .hypora-code-source {
  display: none;
}

.markdown-editor .ProseMirror .hypora-code-block.is-mermaid:not(.hypora-code-focused) .hypora-code-display {
  display: block;
}

.markdown-editor .ProseMirror .hypora-code-block.is-mermaid.hypora-code-focused .hypora-code-display {
  display: none;
}

.markdown-editor .ProseMirror .hypora-code-block.is-mermaid .hypora-code-display {
  padding: 12px 16px;
  border: 1px solid #e5e7eb;
  border-radius: 6px;
  background: #ffffff;
  overflow-x: auto;
  cursor: pointer;
}

.markdown-editor .ProseMirror .hypora-code-block.is-mermaid .hypora-code-display svg {
  display: block;
  max-width: 100%;
  height: auto;
  margin: 0 auto;
}

.markdown-editor .ProseMirror .hypora-code-block.is-mermaid .hypora-code-display.hypora-mermaid-error {
  border-color: #ffcecb;
  background: #ffebe9;
  color: #cf222e;
  font-family: Consolas, 'Courier New', monospace;
  font-size: 0.9em;
  white-space: pre-wrap;
}
```

- [ ] **Step 6: 写端到端测试**

Create `tests/fixtures/mermaid.md`：

````markdown
```mermaid
graph TD
  A[开始] --> B[结束]
```

```mermaid
graph TD
  A --> 
```

```js
const x = 1
```

后面的段落
````

Create `tests/e2e/mermaid.spec.ts`：

```ts
import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { copyFixture, launchApp } from './helpers'

test('Mermaid 代码块渲染为图表，语法错误显示错误信息，点图表切换源码并可编辑', async () => {
  const filePath = await copyFixture('mermaid.md')
  const app = await launchApp(filePath)
  const page = await app.firstWindow()
  const editor = page.locator('#app .ProseMirror')
  const mermaidBlocks = editor.locator('.hypora-code-block.is-mermaid')
  await expect(mermaidBlocks).toHaveCount(2)

  const valid = mermaidBlocks.nth(0)
  await expect(valid.locator('.hypora-code-display svg')).toBeVisible()
  await expect(valid.locator('.hypora-code-source')).toBeHidden()

  const invalid = mermaidBlocks.nth(1)
  await expect(invalid.locator('.hypora-code-display.hypora-mermaid-error')).toBeVisible()
  await expect(invalid.locator('.hypora-code-display')).toContainText('Mermaid 渲染失败')

  await expect(editor.locator('pre code .hljs-keyword').first()).toHaveText('const')

  await valid.locator('.hypora-code-display').click()
  await expect(valid.locator('.hypora-code-source')).toBeVisible()
  await expect(valid.locator('.hypora-code-source code')).toContainText('graph TD')
  await expect(valid.locator('.hypora-code-display')).toBeHidden()

  await editor.getByText('B[结束]').click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('  B --> C')
  await editor.locator('p').filter({ hasText: '后面的段落' }).click()
  await expect(valid.locator('.hypora-code-display svg')).toBeVisible()
  await expect(valid.locator('.hypora-code-display')).toContainText('C')
  await page.keyboard.press('Control+S')
  await expect.poll(() => readFileSync(filePath, 'utf8')).toContain('B --> C')
  const saved = readFileSync(filePath, 'utf8')
  expect(saved).toContain('```mermaid')
  expect(saved).toContain('A[开始] --> B[结束]')
  await app.close()
})
```

- [ ] **Step 7: 构建并运行端到端测试**

Run: `npm run build; npx playwright test tests/e2e/mermaid.spec.ts tests/e2e/code-highlight.spec.ts tests/e2e/roundtrip.spec.ts`
Expected: mermaid 1 passed + code-highlight 1 passed + roundtrip 3 passed。Mermaid 渲染依赖 DOM 尺寸，svg 内容断言 `C` 若在 svg 文本节点中找不到，可改为断言图内文本包含新标签或用 `evaluate` 检查 svg 文本内容，并在报告说明。

- [ ] **Step 8: 运行全部测试并提交**

Run: `npm run test; npm run test:e2e`
Expected: 全部通过。

```powershell
git add package.json package-lock.json src/renderer/src/editor tests/unit/mermaidQueue.test.ts tests/e2e/mermaid.spec.ts tests/fixtures/mermaid.md
git commit -m "feat: render mermaid code blocks as diagrams"
```

---

### Task 4: 按需加载验证与综合样例

**Files:**
- Modify: `tests/fixtures/kitchen-sink.md`, `tests/e2e/roundtrip.spec.ts`
- Test: `tests/e2e/lazy-load.spec.ts`

**Interfaces:**
- Consumes: 任务 1–3 的公式、代码高亮、Mermaid；现有 `tests/fixtures/basic.md`、`tests/fixtures/math.md`（无代码块与 Mermaid）。

- [ ] **Step 1: 扩展综合样例**

`tests/fixtures/kitchen-sink.md`：在“普通段落”那一行末尾（`==高亮文字==。` 之前或之后）加入行内公式，使该行包含 `==高亮文字==` 与 `$a^2 + b^2 = c^2$`；保持块级公式为多行 `$$` 形式（任务 1 已改）、`js` 与 `mermaid` 代码块保留。

`tests/e2e/roundtrip.spec.ts`：
- 期望列表加入 `'$a^2 + b^2 = c^2$'`（沿用任务 1 改过的 `'$$\nE = mc^2\n$$'`）。
- 第三个测试（重新打开）追加断言：
  - `await expect(reopened.locator('.hypora-math-inline .katex')).toBeVisible()`
  - `await expect(reopened.locator('.hypora-math-block .katex-display')).toBeVisible()`
  - `await expect(reopened.locator('.hypora-code-block.is-mermaid .hypora-code-display svg')).toBeVisible()`
  - `await expect(reopened.locator('.hypora-code-block pre code .hljs-keyword').first()).toHaveText('const')`

- [ ] **Step 2: 写按需加载端到端测试**

Create `tests/e2e/lazy-load.spec.ts`：

```ts
import { expect, test } from '@playwright/test'
import { copyFixture, launchApp } from './helpers'

async function loadedAssets(page: import('playwright').Page): Promise<string[]> {
  return page.evaluate(() =>
    performance
      .getEntriesByType('resource')
      .map((entry) => entry.name)
      .filter((name) => /\/assets\//.test(name)),
  )
}

test('没有公式、Mermaid、代码块的文档不加载大库，综合样例才加载', async () => {
  const plain = await launchApp(await copyFixture('basic.md'))
  const plainPage = await plain.firstWindow()
  await expect(plainPage.locator('#app .ProseMirror table')).toBeVisible()
  await plainPage.waitForTimeout(500)
  const plainAssets = await loadedAssets(plainPage)
  await plain.close()

  const math = await launchApp(await copyFixture('math.md'))
  const mathPage = await math.firstWindow()
  await expect(mathPage.locator('#app .ProseMirror .hypora-math-inline .katex')).toBeVisible()
  await mathPage.waitForTimeout(500)
  const mathAssets = await loadedAssets(mathPage)
  await math.close()

  const sink = await launchApp(await copyFixture('kitchen-sink.md'))
  const sinkPage = await sink.firstWindow()
  await expect(sinkPage.locator('#app .ProseMirror .hypora-math-inline .katex')).toBeVisible()
  await expect(sinkPage.locator('#app .ProseMirror .hypora-code-block.is-mermaid .hypora-code-display svg')).toBeVisible()
  await expect(sinkPage.locator('#app .ProseMirror .hypora-code-block pre code .hljs-keyword').first()).toHaveText('const')
  await sinkPage.waitForTimeout(500)
  const sinkAssets = await loadedAssets(sinkPage)
  await sink.close()

  const extra = (assets: string[], base: string[]): string[] => assets.filter((asset) => !base.includes(asset))
  const mathExtra = extra(mathAssets, plainAssets)
  const sinkExtra = extra(sinkAssets, plainAssets)
  expect(mathExtra.length).toBeGreaterThanOrEqual(1)
  expect(sinkExtra.length).toBeGreaterThan(mathExtra.length)
})
```

Expected：PASS。若构建产物的动态 chunk 含多个文件，`mathExtra.length >= 1` 与 `sinkExtra.length > mathExtra.length` 仍然成立；若 `basic.md` 因浏览器预加载策略额外加载了 chunk，先看 `npm run build` 的 chunk 列表，把断言改为按实际 chunk 名（如 `katex`、`mermaid`、`lowlight`）精确判断，并在报告说明。

- [ ] **Step 3: 构建并运行相关端到端测试**

Run: `npm run build; npx playwright test tests/e2e/lazy-load.spec.ts tests/e2e/roundtrip.spec.ts`
Expected: lazy-load 1 passed + roundtrip 3 passed。

- [ ] **Step 4: 运行全部测试并提交**

Run: `npm run test; npm run test:e2e`
Expected: 全部通过。

```powershell
git add tests/fixtures/kitchen-sink.md tests/e2e/roundtrip.spec.ts tests/e2e/lazy-load.spec.ts
git commit -m "test: verify lazy-loaded renderers and kitchen-sink rendering"
```

---

## 完成标准

- `npm run test` 全部通过；`npm run test:e2e` 全部通过（现有 74 单元 + 69 端到端保持通过，新增本计划的单元/端到端测试）。
- 新依赖只有：`remark-math@6.0.0`、`katex@0.19.1`、`lowlight@3.3.0`、`mermaid@12.4.1`（以及它们自带的传递依赖），全部用 `--ignore-scripts` 安装。
- `$...$` 行内公式、`$$...$$` 块级公式以 KaTeX 渲染；点击公式可编辑源码；语法错误显示错误标记不崩溃；KaTeX JS 仅在出现公式时加载。
- 代码块有语法高亮（lowlight），未知语言不报错；lowlight 仅在有代码块时加载。
- `mermaid` 代码块在光标不在块内时显示 SVG 图，光标在块内时显示可编辑源码；语法错误在图表位置显示错误信息；渲染串行、过期结果丢弃；Mermaid 仅在出现 `mermaid` 代码块时加载。
- 综合样例：修改一处保存后公式、Mermaid、高亮等其余内容不丢失；重新打开渲染正常。
- 仍需人工确认（无法自动化）：中文输入法在公式输入框/文本域、代码块内输入的流畅性；真实笔记副本里 Mermaid 图在常用尺寸下的显示效果；`katex`/`mermaid` 字体与 SVG 在浅色背景下的观感。
