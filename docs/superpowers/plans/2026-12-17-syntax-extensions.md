# Hypora Markdown 语法扩展 实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 补齐用户日常写作大量使用、当前编辑器尚不支持的 Markdown 语法（高亮 `==文字==`、内嵌 HTML、折叠块 `<details>`、脚注、YAML 文件头），并保证修改一处保存后其余内容不丢失、文件头整段不变。

**Architecture:** 沿用前两份计划的 Electron + Milkdown 结构。语法层用 `$remark` 插件扩展 Milkdown 的 unified/remark/micromark 管线（解析进 mdast、写回标准 Markdown）；Milkdown 侧用 `$markSchema`/`$nodeSchema` 声明 ProseMirror schema；脚注编号用 `$view` node view 加文档更新插件刷新；文件头不进入 ProseMirror，在编辑器顶部作为独立 textarea 源码块，`getMarkdown()` 时与正文拼接，保证整段原样保留。纯逻辑（highlight 解析、HTML 配对、details 转换、脚注编号、文件头拆分）用 Vitest 直接测试。

**Tech Stack:** Electron、electron-vite、React、TypeScript、Milkdown kit（`@milkdown/kit` 7.25）、unified/remark/micromark、Vitest、Playwright Electron。

**Spec:** `docs/superpowers/specs/2026-12-16-hypora-design.md`

这是原“第三份计划”拆分后的第一份（3A），只覆盖“编辑”一节里尚未实现的语法与内容保留验收。后续计划：4 公式（KaTeX）、Mermaid 与代码高亮；5 主题、字号与导出；6 崩溃恢复与打包。

## Global Constraints

- 平台：Windows。
- 文件格式：纯文本 `.md`，UTF-8，不使用私有格式，不写隐藏元数据。
- 打开文件后不做任何修改就保存，文件字节保持不变；未修改时保存不写文件。
- 修改一处后保存：除修改处外内容含义不变、没有内容丢失；文件头整段不变；脚注标签不变；高亮仍写回 `==…==`；允许的内嵌 HTML 写回同样的标签；不支持的 HTML 按源码文字显示并原样写回。
- 安全设置不变：`contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`。渲染进程只能通过 `window.hypora` 访问文件系统。
- 界面文字用中文，代码和提交信息用英文。提交信息用 `feat:`、`fix:`、`test:`、`chore:` 前缀。
- 每个任务结束时 `npm run test` 必须通过，`npm run test:e2e` 也必须通过。现有 56 个单元测试与 59 个端到端测试必须保持通过，除非本计划明确修改它们。
- 新增依赖只在任务 1 统一安装，必须带 `--ignore-scripts`（禁止不带该参数的 `npm install`，Electron 二进制是手工下载的，安装脚本会重新下载导致失败）：
  `npm install --ignore-scripts micromark-util-chunked@2.0.1 micromark-util-classify-character@2.0.1 micromark-util-resolve-all@2.0.1 unist-util-visit@5.2.0`
  `npm install --ignore-scripts -D unified@11.0.5 remark-parse@11.0.0 remark-stringify@11.0.0 remark-gfm@4.0.1 micromark-util-types@2.0.3`
  除此之外不新增依赖。
- 编辑器构建方式保持现状：`MarkdownEditor.tsx` 用 `Editor.make().use(commonmark).use(gfm)...`，在 `commonmark`/`gfm` 之后追加本计划的插件。

## Review Focus

设计文档没有逐一说明、但真实使用中很容易遇到的情况。每一条都在对应任务里有测试。

1. 高亮 `==` 出现在行内代码、代码块或转义写法里不能被误解析；`== 文字 ==` 这类两侧带空格的写法不构成高亮。→ 任务 1
2. 内嵌 HTML 开闭标签不成对、带属性或大小写不同（`<U>`、`<u class="x">`、孤立 `</u>`）时不能吞掉或错配内容，必须按源码文字保留。→ 任务 2
3. `<br>` 与编辑器用于空行的 `<br />` 占位：单独成段的 `<br />` 不能被当成换行节点，否则空行结构被破坏。→ 任务 2
4. 文件头分隔线未闭合、或正文中间的 `---`（分割线）不能被误判为文件头；文件头里的 `#` 行不出现在大纲里。→ 任务 5
5. 脚注引用没有对应定义、重复引用同一标签、定义顺序与引用顺序不一致时：编号按首次引用顺序稳定排列，悬停显示定义文本，保存后标签不变。→ 任务 4
6. `<details>` 缺少 `<summary>` 时仍能渲染；缺少 `</details>` 时不能吞掉后面的正文。→ 任务 3

---

### Task 1: 高亮语法 `==文字==`

**Files:**
- Create: `src/renderer/src/editor/remark/highlight.ts`
- Create: `src/renderer/src/editor/plugins/highlight.ts`
- Modify: `src/renderer/src/editor/MarkdownEditor.tsx`
- Modify: `src/renderer/src/editor/index.css`
- Create: `tests/fixtures/highlight.md`
- Test: `tests/unit/highlight.test.ts`, `tests/e2e/highlight.spec.ts`

**Interfaces:**
- Consumes: Milkdown 的 `@milkdown/kit/utils`（`$markSchema`、`$inputRule`、`$remark`）与 `@milkdown/kit/prose` 的 `markRule`；unified/remark 类型。
- Produces（`remark/highlight.ts`）：
  - mdast 节点 `{ type: 'highlight', children: PhrasingContent[] }`，定界符恰好是两个等号 `==`。
  - `export function micromarkExtensionHighlight(): Extension` — 写法以 `node_modules/micromark-extension-gfm-strikethrough/lib/syntax.js` 为模板，把 `126`（`~`）换成 `61`（`=`），只接受恰好 2 个等号（`size !== 2` 与不支持的单/三波浪线一样按普通文本处理），token 名用 `highlight` / `highlightSequence` / `highlightText`。
  - `export function highlightFromMarkdown(): FromMarkdownExtension` — 以 `node_modules/mdast-util-gfm-strikethrough/lib/index.js` 为模板，`strikethrough` 换成 `highlight`，产出 mdast `highlight` 节点。
  - `export function highlightToMarkdown(): ToMarkdownExtension` — `handlers: { highlight }`，参照 `handleDelete` 写法输出 `==` + `state.containerPhrasing(node, …)` + `==`，并在 `unsafe` 里把 `=` 在 phrasing 中标记为不安全字符（`character: '='`）。
  - `export function remarkHighlight(this: Processor): void` — unified 插件函数（单元测试里 `.use(remarkHighlight)` 传函数本身），把上面三项推进 `this.data()` 的 `micromarkExtensions`、`fromMarkdownExtensions`、`toMarkdownExtensions`。
- Produces（`plugins/highlight.ts`）：
  - `export const highlightSchema = $markSchema('highlight', ...)`：`toDOM: () => ['mark', { 'data-type': 'highlight' }, 0]`，`parseDOM: [{ tag: 'mark[data-type="highlight"]' }]`，`parseMarkdown` 匹配 `type === 'highlight'`（`openMark`/`next`/`closeMark`），`toMarkdown` 匹配 `mark.type.name === 'highlight'`（`state.withMark(mark, 'highlight')`）。
  - `export const highlightInputRule = $inputRule(...)`：`markRule(/(==)([^=\s](?:[^=]*?[^=\s])?)\1$/, highlightSchema.type(ctx))`（`markRule` 取最后一个捕获组作为高亮文字，所以正则最后一个组是内容）。
  - `export const remarkHighlightPlugin = $remark('remarkHighlight', () => remarkHighlight)`。

- [ ] **Step 1: 安装依赖**

Run（两条命令都要 `--ignore-scripts`）：

```powershell
npm install --ignore-scripts micromark-util-chunked@2.0.1 micromark-util-classify-character@2.0.1 micromark-util-resolve-all@2.0.1 unist-util-visit@5.2.0
npm install --ignore-scripts -D unified@11.0.5 remark-parse@11.0.0 remark-stringify@11.0.0 remark-gfm@4.0.1 micromark-util-types@2.0.3
```

Expected：`package.json` 与 `package-lock.json` 变化，`node_modules/electron` 二进制不受影响（随后 `npm run build` 仍能通过）。

- [ ] **Step 2: 写失败的单元测试**

Create `tests/unit/highlight.test.ts`：

```ts
import { describe, expect, test } from 'vitest'
import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkGfm from 'remark-gfm'
import remarkStringify from 'remark-stringify'
import { remarkHighlight } from '../../src/renderer/src/editor/remark/highlight'

function parse(markdown: string): any {
  return unified().use(remarkParse).use(remarkGfm).use(remarkHighlight).parse(markdown)
}

function roundtrip(markdown: string): string {
  return unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkHighlight)
    .use(remarkStringify)
    .processSync(markdown)
    .toString()
}

describe('highlight', () => {
  test('解析 ==文字== 为 highlight 节点', () => {
    const tree = parse('前文 ==重点== 后文\n')
    const paragraph = tree.children[0]
    expect(paragraph.type).toBe('paragraph')
    expect(paragraph.children.map((n: any) => n.type)).toEqual(['text', 'highlight', 'text'])
    expect(paragraph.children[1].children).toEqual([{ type: 'text', value: '重点' }])
  })

  test('写回为 ==文字==，并保留内部行内格式', () => {
    expect(roundtrip('前文 ==**重点**== 后文\n')).toBe('前文 ==**重点**== 后文\n')
  })

  test('不满足边界条件时不解析为高亮', () => {
    for (const markdown of ['== 重点 ==\n', 'a == b == c\n', '====\n', '\\==重点\\==\n']) {
      expect(JSON.stringify(parse(markdown))).not.toContain('"highlight"')
    }
  })

  test('行内代码和代码块里的等号不受影响', () => {
    expect(roundtrip('`==a==`\n\n```\n==b==\n```\n')).toBe('`==a==`\n\n```\n==b==\n```\n')
  })
})
```

- [ ] **Step 3: 运行测试确认失败**

Run: `npx vitest run tests/unit/highlight.test.ts`
Expected: FAIL，报找不到模块 `remark/highlight`。

- [ ] **Step 4: 实现 `remark/highlight.ts`**

按 Interfaces 中的签名实现。micromark 扩展复制 `micromark-extension-gfm-strikethrough/lib/syntax.js` 的 `resolveAll`（配对要求等长序列）与 tokenizer（只在 `size === 2` 时保留 `_open`/`_close`，否则作为 data；`more` 状态里遇到第 3 个 `=` 直接 `nok`）。fromMarkdown 扩展的 `enter`/`exit` 用 `this.enter({ type: 'highlight', children: [], position: undefined }, token)` 与 `this.exit(token)`，并声明 `canContainEols: ['highlight']`。toMarkdown 的 handler 可参考 `mdast-util-gfm-strikethrough` 的 `handleDelete`（用 `state.createTracker(info)`、`tracker.move('==')`、`state.containerPhrasing(node, { ...tracker.current(), before: value, after: '=' })`、再 `tracker.move('==')`）。

- [ ] **Step 5: 运行单元测试确认通过**

Run: `npx vitest run tests/unit/highlight.test.ts`
Expected: PASS（4 passed）。

- [ ] **Step 6: 接入 Milkdown 并加样式**

Create `plugins/highlight.ts`（按 Interfaces）；在 `MarkdownEditor.tsx` 的 `.use(gfm)` 之后追加：

```ts
.use(highlightSchema)
.use(highlightInputRule)
.use(remarkHighlightPlugin)
```

在 `index.css` 末尾追加：

```css
.markdown-editor .ProseMirror mark[data-type='highlight'] {
  padding: 0 1px;
  border-radius: 2px;
  background: #fff3a3;
  color: inherit;
}
```

- [ ] **Step 7: 写端到端测试**

Create `tests/fixtures/highlight.md`（UTF-8，末尾换行）：

```markdown
这是==重点内容==的句子。
```

Create `tests/e2e/highlight.spec.ts`：

```ts
import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { copyFixture, launchApp } from './helpers'

test('打开含 ==高亮== 的文件时渲染为高亮，修改后写回同样语法', async () => {
  const filePath = await copyFixture('highlight.md')
  const app = await launchApp(filePath)
  const page = await app.firstWindow()
  const mark = page.locator('#app .ProseMirror mark[data-type="highlight"]')
  await expect(mark).toHaveText('重点内容')
  await expect(page.locator('#app .ProseMirror')).not.toContainText('==')

  await page.locator('#app .ProseMirror p').click()
  await page.keyboard.press('End')
  await page.keyboard.type('补充')
  await page.keyboard.press('Control+S')
  await expect.poll(() => readFileSync(filePath, 'utf8')).toContain('补充')
  const saved = readFileSync(filePath, 'utf8')
  expect(saved).toContain('==重点内容==')
  await app.close()
})

test('输入 ==文字== 后立即转换为高亮', async () => {
  const app = await launchApp()
  const page = await app.firstWindow()
  await page.keyboard.press('Control+N')
  await page.locator('#app .ProseMirror').click()
  await page.keyboard.type('前文 ==重点==')
  await expect(page.locator('#app .ProseMirror mark[data-type="highlight"]')).toHaveText('重点')
  const markdown = await page.evaluate(() => (window as any).__editor.getMarkdown() as string)
  expect(markdown).toContain('==重点==')
  await app.close()
})
```

- [ ] **Step 8: 构建并运行端到端测试**

Run: `npm run build; npx playwright test tests/e2e/highlight.spec.ts`
Expected: 2 passed。若 `==重点==` 输入规则未触发，检查 `markRule` 的最后一个捕获组是否为高亮文字。

- [ ] **Step 9: 运行全部测试并提交**

Run: `npm run test; npm run test:e2e`
Expected: 全部通过。

```powershell
git add package.json package-lock.json src/renderer/src/editor tests/unit/highlight.test.ts tests/e2e/highlight.spec.ts tests/fixtures/highlight.md
git commit -m "feat: add ==highlight== markdown syntax"
```

---

### Task 2: 内嵌 HTML 行内标签

允许渲染并写回同样标签：`<br>`、`<u>`、`<sub>`、`<sup>`、`<kbd>`、`<mark>`。其他标签保持 Milkdown 现有的 `html` 源码节点（显示为源码文字、原样写回）。

**Files:**
- Create: `src/renderer/src/editor/remark/htmlTags.ts`
- Create: `src/renderer/src/editor/plugins/htmlTags.ts`
- Modify: `src/renderer/src/editor/MarkdownEditor.tsx`, `src/renderer/src/editor/index.css`
- Create: `tests/fixtures/html-inline.md`
- Test: `tests/unit/htmlTags.test.ts`, `tests/e2e/html.spec.ts`

**Interfaces:**
- Consumes: 任务 1 安装的 `unist-util-visit`；`remarkParse`/`remarkGfm`/`remarkStringify`（仅测试）。
- Produces（`remark/htmlTags.ts`）：
  - `export const INLINE_HTML_TAGS = { u: 'html_u', sub: 'html_sub', sup: 'html_sup', kbd: 'html_kbd', mark: 'html_mark' } as const`
  - `export function remarkInlineHtml(this: Processor): (tree: Root) => void` — unified 插件函数（单元测试里 `.use(remarkInlineHtml)` 直接使用，注意是传函数本身而不是调用它）；在函数体里用 `this.data()` 注册 `toMarkdownExtensions` 的 handlers：5 个标签节点各输出 `<tag>` + `state.containerPhrasing(node, …)` + `</tag>`（参照 `mdast-util-gfm-strikethrough` 的 `handleDelete` 用 tracker 包住前后标签），`html_br` 输出 `<br>`；并返回 transformer `transformInlineHtml(tree)`。
  - `transformInlineHtml(tree)` 规则（自底向上/递归处理每个带 `children` 数组的节点）：
    - 在同一个父节点的 children 数组内从左到右扫描。`html` 节点 trim 后（必须是小写、无属性）恰好等于 `<u>`、`<sub>`、`<sup>`、`<kbd>`、`<mark>` 之一时，向后找同一标签的关闭节点 `</tag>`，支持同名标签嵌套（遇到同标签开启节点深度 +1，遇到关闭 -1，回到 0 时配对）；找到则把中间 children 递归处理后替换成 `{ type: 'html_u' | …, children: inner }`；找不到关闭标签则保持原 `html` 节点不动。
    - 不在不同父节点之间配对（例如跨段落不配对）。
    - `html` 节点 trim 后匹配 `/^<br\s*\/?>$/i` 且父节点 `children.length > 1` 时，替换为 `{ type: 'html_br' }`。单独成段的 `<br />`（父节点只有这一个孩子，通常是编辑器空行占位）保持不变。
    - 其他 `html` 节点（`<div>`、带属性标签、大写标签、孤立关闭标签等）一律不动。
- Produces（`plugins/htmlTags.ts`）：
  - `export const htmlTagMarks`：由 `INLINE_HTML_TAGS` 生成的 5 个 `$markSchema`，名称分别为 `html_u`、`html_sub`、`html_sup`、`html_kbd`、`html_mark`。`toDOM` 分别为 `['u', 0]`、`['sub', 0]`、`['sup', 0]`、`['kbd', 0]`、`['mark', { 'data-type': 'html-mark' }, 0]`；`parseDOM` 对应 `u`、`sub`、`sup`、`kbd`、`mark[data-type="html-mark"]`；`parseMarkdown` 匹配同名 mdast 类型（`openMark`/`next`/`closeMark`）；`toMarkdown` 用 `state.withMark(mark, 同名 mdast 类型)`。
  - `export const htmlBrSchema = $nodeSchema('html_br', ...)`：`inline: true`、`atom: true`、`group: 'inline'`，`toDOM: () => ['br']`，`parseDOM: [{ tag: 'br' }]`，`parseMarkdown` 匹配 `html_br` 并 `state.addNode(type)`，`toMarkdown` 匹配 `html_br` 并 `state.addNode('html_br')`。
  - `export const remarkInlineHtmlPlugin = $remark('remarkInlineHtml', () => remarkInlineHtml)`（参照 preset 里 `$remark('remarkGFM', () => function() { … })` 的写法：`$remark` 的第二个参数返回一个 unified 插件函数，由 unified 以 processor 为 `this` 调用）。
  - 注意：高亮 mark（任务 1）的 `parseDOM` 只认 `mark[data-type="highlight"]`，与本任务的 `mark[data-type="html-mark"]` 不冲突。

- [ ] **Step 1: 写失败的单元测试**

Create `tests/unit/htmlTags.test.ts`：

```ts
import { expect, test } from 'vitest'
import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkGfm from 'remark-gfm'
import remarkStringify from 'remark-stringify'
import { remarkInlineHtml } from '../../src/renderer/src/editor/remark/htmlTags'

function parse(markdown: string): any {
  return unified().use(remarkParse).use(remarkGfm).use(remarkInlineHtml).parse(markdown)
}

function roundtrip(markdown: string): string {
  return unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkInlineHtml)
    .use(remarkStringify)
    .processSync(markdown)
    .toString()
}

test('允许的行内标签解析为对应节点并写回同样的标签', () => {
  const source = '这是<u>下划线</u>、H<sub>2</sub>O、x<sup>2</sup>、<kbd>Ctrl</kbd>、<mark>标记</mark>。\n'
  const types = parse(source).children[0].children.map((n: any) => n.type)
  for (const type of ['html_u', 'html_sub', 'html_sup', 'html_kbd', 'html_mark']) {
    expect(types).toContain(type)
  }
  expect(roundtrip(source)).toBe(source)
})

test('嵌套的允许标签按层配对', () => {
  const source = '<u><kbd>Ctrl</kbd></u>\n'
  expect(parse(source).children[0].children).toEqual([
    { type: 'html_u', children: [{ type: 'html_kbd', children: [{ type: 'text', value: 'Ctrl' }] }] },
  ])
  expect(roundtrip(source)).toBe(source)
})

test('不支持的标签、带属性的标签和不成对的标签保持源码文字', () => {
  for (const source of [
    '<div>保留</div>\n',
    '<u class="x">a</u>\n',
    'a <u>b\n',
    'a </u>b\n',
    '<U>大写</U>\n',
  ]) {
    expect(JSON.stringify(parse(source))).not.toContain('html_u')
    expect(roundtrip(source)).toBe(source)
  }
})

test('<br> 解析为换行节点并写回 <br>，单独成段的 <br /> 保持不变', () => {
  const source = '第一行<br>第二行\n'
  expect(parse(source).children[0].children).toContainEqual({ type: 'html_br' })
  expect(roundtrip(source)).toBe(source)
  expect(roundtrip('<br />\n')).toBe('<br />\n')
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/unit/htmlTags.test.ts`
Expected: FAIL，找不到模块。

- [ ] **Step 3: 实现 `remark/htmlTags.ts`**

按 Interfaces 实现。提示：遍历用 `unist-util-visit` 的父节点访问或自己写递归，注意替换 children 数组时要在原父节点上赋值；处理子节点前先递归处理子节点，使嵌套标签自底向上配对。`<u class="x">a</u>` 中的开启标签不匹配允许标签，保持 `html` 节点；`</u>` 单独出现时找不到开启节点，保持 `html` 节点。

- [ ] **Step 4: 运行单元测试确认通过**

Run: `npx vitest run tests/unit/htmlTags.test.ts`
Expected: PASS（4 passed）。

- [ ] **Step 5: 接入 Milkdown 并加样式**

Create `plugins/htmlTags.ts`（按 Interfaces）。在 `MarkdownEditor.tsx` 里 `.use(remarkHighlightPlugin)` 之后追加（`htmlTagMarks` 是数组）：

```ts
.use(htmlTagMarks)
.use(htmlBrSchema)
.use(remarkInlineHtmlPlugin)
```

在 `index.css` 末尾追加：

```css
.markdown-editor .ProseMirror u {
  text-decoration: underline;
}

.markdown-editor .ProseMirror sub,
.markdown-editor .ProseMirror sup {
  font-size: 0.75em;
  line-height: 0;
}

.markdown-editor .ProseMirror kbd {
  padding: 0.1em 0.4em;
  border: 1px solid #d0d7de;
  border-radius: 4px;
  background: #f6f8fa;
  font-family: Consolas, 'Courier New', monospace;
  font-size: 0.85em;
}

.markdown-editor .ProseMirror mark[data-type='html-mark'] {
  padding: 0 1px;
  border-radius: 2px;
  background: #fff3a3;
  color: inherit;
}
```

- [ ] **Step 6: 写端到端测试**

Create `tests/fixtures/html-inline.md`：

```markdown
行内标签：<u>下划线</u>、H<sub>2</sub>O、x<sup>2</sup>、<kbd>Ctrl</kbd>、<mark>标记</mark>。
第一行<br>第二行
<div>这段 HTML 按源码显示</div>
```

Create `tests/e2e/html.spec.ts`：

```ts
import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { copyFixture, launchApp } from './helpers'

test('打开含内嵌 HTML 的文件时渲染允许的标签，未知标签按源码显示并原样写回', async () => {
  const filePath = await copyFixture('html-inline.md')
  const app = await launchApp(filePath)
  const page = await app.firstWindow()
  const editor = page.locator('#app .ProseMirror')
  await expect(editor.locator('u')).toHaveText('下划线')
  await expect(editor.locator('sub')).toHaveText('2')
  await expect(editor.locator('sup')).toHaveText('2')
  await expect(editor.locator('kbd')).toHaveText('Ctrl')
  await expect(editor.locator('mark[data-type="html-mark"]')).toHaveText('标记')
  await expect(editor.locator('br:not(.ProseMirror-trailingBreak)')).toHaveCount(1)
  await expect(editor).toContainText('<div>这段 HTML 按源码显示</div>')
  await expect(editor).not.toContainText('</u>')

  await editor.locator('p').filter({ hasText: '行内标签' }).click()
  await page.keyboard.press('End')
  await page.keyboard.type('改动')
  await page.keyboard.press('Control+S')
  await expect.poll(() => readFileSync(filePath, 'utf8')).toContain('改动')
  const saved = readFileSync(filePath, 'utf8')
  expect(saved).toContain('<u>下划线</u>')
  expect(saved).toContain('H<sub>2</sub>O')
  expect(saved).toContain('x<sup>2</sup>')
  expect(saved).toContain('<kbd>Ctrl</kbd>')
  expect(saved).toContain('<mark>标记</mark>')
  expect(saved).toContain('第一行<br>第二行')
  expect(saved).toContain('<div>这段 HTML 按源码显示</div>')
  await app.close()
})
```

- [ ] **Step 7: 构建并运行端到端测试**

Run: `npm run build; npx playwright test tests/e2e/html.spec.ts`
Expected: 1 passed。

- [ ] **Step 8: 运行全部测试并提交**

Run: `npm run test; npm run test:e2e`
Expected: 全部通过。

```powershell
git add src/renderer/src/editor tests/unit/htmlTags.test.ts tests/e2e/html.spec.ts tests/fixtures/html-inline.md
git commit -m "feat: render allowed inline HTML tags and keep others as source"
```

---

### Task 3: 折叠块 `<details>` / `<summary>`

支持的 Markdown 写法（规范形式，另存后按规范形式写回）：

```markdown
<details>
<summary>摘要文字</summary>

正文块

</details>
```

**Files:**
- Create: `src/renderer/src/editor/remark/details.ts`
- Create: `src/renderer/src/editor/plugins/details.ts`
- Modify: `src/renderer/src/editor/MarkdownEditor.tsx`, `src/renderer/src/editor/index.css`
- Create: `tests/fixtures/details.md`
- Test: `tests/unit/details.test.ts`, `tests/e2e/details.spec.ts`

**Interfaces:**
- Consumes: `unist-util-visit`；Milkdown `$nodeSchema`、`$remark`。
- Produces（`remark/details.ts`）：
  - mdast 节点：`html_details` 的 `children` 形如 `[html_summary, ...BlockContent[]]`；`html_summary` 的 `children` 是行内节点（可为空数组）。
  - `export function remarkDetails(this: Processor): (tree: Root) => void` — unified 插件函数（单元测试里 `.use(remarkDetails)` 传函数本身）；在函数体里用 `this.data()` 注册 `toMarkdownExtensions` handlers（`html_details`）并返回 transformer `transformDetails(tree)`。
  - `transformDetails` 规则（只处理有 `children` 数组的节点，自底向上先处理子节点）：从左到右找 `html` 节点，其 `value` 满足：第一行 trim 后严格等于 `<details>`（小写、无属性）；同一 `value` 的后续行里若出现 `<summary>（无 `<` 的文本）</summary>` 则记为摘要。然后向后扫兄弟节点，直到找到 trim 后等于 `</details>` 的 `html` 节点；若中途遇到包含 `<details` 的 `html` 节点则放弃（不动原文）。若紧邻的第一个内部节点是 trim 后匹配 `/^<summary>([\s\S]*?)<\/summary>$/i`（中间无 `<`）的 `html` 节点且尚未取到摘要，则取其内容为摘要并移除该节点。摘要缺省为空字符串。把开闭节点之间的节点（移除摘要节点后）递归处理，替换整段为 `{ type: 'html_details', children: [{ type: 'html_summary', children: summary === '' ? [] : [{ type: 'text', value: summary }] }, ...inner] }`。找不到 `</details>` 则不替换（`<details>` 与后续正文保持原样）。
  - handler `html_details` 输出规范形式：`<details>\n<summary>` + 摘要子节点序列化 + `</summary>` + （正文非空时 `\n\n` + 正文块序列化）+ `\n</details>`。序列化子节点用 `state.containerPhrasing(summaryNode, { ...tracker.current() })` 与 `state.containerFlow({ type: 'root', children: body }, tracker.current())`（可参照 `mdast-util-to-markdown/lib/handle/blockquote.js` 的 tracker 用法；测试固定了期望字符串）。
- Produces（`plugins/details.ts`）：
  - `export const htmlSummarySchema = $nodeSchema('html_summary', ...)`：`content: 'inline*'`，`toDOM: () => ['summary', 0]`，`parseDOM: [{ tag: 'summary' }]`，`parseMarkdown` 匹配 `html_summary`（`openNode`/`next(children)`/`closeNode`），`toMarkdown` 匹配 `html_summary`（`openNode('html_summary')`/`next(node.content)`/`closeNode`）。
  - `export const htmlDetailsSchema = $nodeSchema('html_details', ...)`：`group: 'block'`，`content: 'html_summary block*'`，`toDOM: () => ['details', { open: '' }, 0]`（编辑器中默认展开，方便编辑；点击 summary 仍可折叠），`parseDOM: [{ tag: 'details' }]`，`parseMarkdown` 匹配 `html_details`（`openNode`/`next(children)`/`closeNode`），`toMarkdown` 匹配 `html_details`（`openNode('html_details')`/`next(node.content)`/`closeNode`）。
  - `export const remarkDetailsPlugin = $remark('remarkDetails', () => remarkDetails)`。
- 决策：编辑器 DOM 渲染 `<details open>`，Markdown 写回不带 `open` 属性；`<details open>` 这类带属性写法不在支持范围，保持源码文字显示。

- [ ] **Step 1: 写失败的单元测试**

Create `tests/unit/details.test.ts`：

```ts
import { expect, test } from 'vitest'
import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkGfm from 'remark-gfm'
import remarkStringify from 'remark-stringify'
import { remarkDetails } from '../../src/renderer/src/editor/remark/details'

function parse(markdown: string): any {
  return unified().use(remarkParse).use(remarkGfm).use(remarkDetails).parse(markdown)
}

function roundtrip(markdown: string): string {
  return unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkDetails)
    .use(remarkStringify)
    .processSync(markdown)
    .toString()
}

const source = '<details>\n<summary>点击展开</summary>\n\n隐藏的内容\n\n</details>\n'

test('规范形式的 details 解析为 html_details 并原样写回', () => {
  const node = parse(source).children[0]
  expect(node.type).toBe('html_details')
  expect(node.children[0].type).toBe('html_summary')
  expect(node.children[0].children).toEqual([{ type: 'text', value: '点击展开' }])
  expect(node.children[1].type).toBe('paragraph')
  expect(roundtrip(source)).toBe(source)
})

test('缺少 summary 时生成空的 summary 节点', () => {
  const input = '<details>\n\n内容\n\n</details>\n'
  const node = parse(input).children[0]
  expect(node.type).toBe('html_details')
  expect(node.children[0]).toEqual({ type: 'html_summary', children: [] })
  expect(roundtrip(input)).toBe('<details>\n<summary></summary>\n\n内容\n\n</details>\n')
})

test('缺少结束标签时保持源码并保留后面的正文', () => {
  const input = '<details>\n<summary>x</summary>\n\n正文\n'
  const tree = parse(input)
  expect(JSON.stringify(tree)).not.toContain('html_details')
  expect(tree.children.some((n: any) => n.type === 'paragraph')).toBe(true)
  expect(roundtrip(input)).toBe(input)
})

test('details 后面的正文不受影响', () => {
  const input = source + '\n后面的正文\n'
  const tree = parse(input)
  expect(tree.children.map((n: any) => n.type)).toEqual(['html_details', 'paragraph'])
  expect(roundtrip(input)).toBe(input)
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/unit/details.test.ts`
Expected: FAIL，找不到模块。

- [ ] **Step 3: 实现 `remark/details.ts`**

按 Interfaces 实现。注意 remark 解析规范形式时，开头的 `<details>\n<summary>点击展开</summary>` 是**同一个** `html` 节点（HTML 块直到空行才结束），摘要要从该节点的 `value` 里提取，不能只找后面的兄弟节点。

- [ ] **Step 4: 运行单元测试确认通过**

Run: `npx vitest run tests/unit/details.test.ts`
Expected: PASS（4 passed）。

- [ ] **Step 5: 接入 Milkdown 并加样式**

Create `plugins/details.ts`（按 Interfaces）。在 `MarkdownEditor.tsx` 里 `.use(remarkInlineHtmlPlugin)` 之后追加：

```ts
.use(htmlSummarySchema)
.use(htmlDetailsSchema)
.use(remarkDetailsPlugin)
```

在 `index.css` 末尾追加：

```css
.markdown-editor .ProseMirror details {
  margin: 0 0 1em;
  padding: 8px 14px;
  border: 1px solid #d0d7de;
  border-radius: 6px;
  background: #fafbfc;
}

.markdown-editor .ProseMirror details summary {
  cursor: pointer;
  font-weight: 600;
}
```

- [ ] **Step 6: 写端到端测试**

Create `tests/fixtures/details.md`：

```markdown
<details>
<summary>点击展开</summary>

折叠的内容

</details>

后面的正文
```

Create `tests/e2e/details.spec.ts`：

```ts
import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { copyFixture, launchApp } from './helpers'

test('打开含 details 的文件时渲染折叠块，修改后写回规范形式', async () => {
  const filePath = await copyFixture('details.md')
  const app = await launchApp(filePath)
  const page = await app.firstWindow()
  const editor = page.locator('#app .ProseMirror')
  const details = editor.locator('details')
  await expect(details).toBeVisible()
  await expect(details.locator('summary')).toHaveText('点击展开')
  await expect(details).toContainText('折叠的内容')
  await expect(editor.locator('p').filter({ hasText: '后面的正文' })).toBeVisible()

  await editor.locator('p').filter({ hasText: '后面的正文' }).click()
  await page.keyboard.press('End')
  await page.keyboard.type('改动')
  await page.keyboard.press('Control+S')
  await expect.poll(() => readFileSync(filePath, 'utf8')).toContain('后面的正文改动')
  const saved = readFileSync(filePath, 'utf8')
  expect(saved).toContain('<details>\n<summary>点击展开</summary>')
  expect(saved).toContain('折叠的内容')
  const open = saved.indexOf('<details>')
  const summary = saved.indexOf('<summary>点击展开</summary>')
  const body = saved.indexOf('折叠的内容')
  const close = saved.indexOf('</details>')
  const after = saved.indexOf('后面的正文改动')
  expect(open).toBeGreaterThanOrEqual(0)
  expect(open).toBeLessThan(summary)
  expect(summary).toBeLessThan(body)
  expect(body).toBeLessThan(close)
  expect(close).toBeLessThan(after)
  await app.close()
})
```

- [ ] **Step 7: 构建并运行端到端测试**

Run: `npm run build; npx playwright test tests/e2e/details.spec.ts`
Expected: 1 passed。如果点击 summary 意外收起块，测试仍应通过（第 6 步没有点击 summary，只点击正文段落）。

- [ ] **Step 8: 运行全部测试并提交**

Run: `npm run test; npm run test:e2e`
Expected: 全部通过。

```powershell
git add src/renderer/src/editor tests/unit/details.test.ts tests/e2e/details.spec.ts tests/fixtures/details.md
git commit -m "feat: render details and summary blocks"
```

---

### Task 4: 脚注编号、悬停与样式

`@milkdown/preset-gfm` 已自带 `footnote_reference` 与 `footnote_definition` 节点和 GFM 脚注读写。本任务只做展示增强：正文引用按首次出现顺序显示上标编号、鼠标悬停显示定义内容、定义块样式，并确保标签写回不变。

**Files:**
- Create: `src/renderer/src/editor/plugins/footnoteNumbering.ts`
- Create: `src/renderer/src/editor/plugins/footnotes.ts`
- Modify: `src/renderer/src/editor/MarkdownEditor.tsx`, `src/renderer/src/editor/index.css`
- Create: `tests/fixtures/footnotes.md`
- Test: `tests/unit/footnoteNumbering.test.ts`, `tests/e2e/footnotes.spec.ts`

**Interfaces:**
- Consumes: `footnoteReferenceSchema`（`@milkdown/kit/preset/gfm` 导出）；`$view`、`$prose`、`Plugin`、`PluginKey`（`@milkdown/kit/prose/state`）；ProseMirror `Node` 类型（`@milkdown/kit/prose/model`）。
- Produces（`footnoteNumbering.ts`）：
  - `export function numberFootnotes(labels: readonly string[]): Map<string, number>` — 按首次出现顺序赋 1、2、3…，重复标签返回同一个编号。
- Produces（`footnotes.ts`）：
  - `export type FootnoteContext = { refreshers: Set<() => void> }`
  - `export function buildFootnoteIndex(doc: Node): { numbers: Map<string, number>; titles: Map<string, string> }` — `doc.descendants` 按文档顺序收集 `footnote_reference` 的 `attrs.label`，用 `numberFootnotes` 得编号；收集 `footnote_definition` 的 `attrs.label`，其显示文本为 `node.textContent.replace(/\s+/g, ' ').trim()`。
  - `export function createFootnotePlugins(context: FootnoteContext): Plugin[]` 返回两个插件：
    1. `$view(footnoteReferenceSchema.node, () => (node, view) => …)`：`dom` 为 `document.createElement('sup')`，`className = 'hypora-footnote-ref'`，`contentEditable = 'false'`；`render()` 用 `buildFootnoteIndex(view.state.doc)` 设置 `dom.textContent = String(numbers.get(label) ?? '?')`、`dom.title = titles.get(label) ?? ''`、`dom.dataset.label = label`；把 `render` 加入 `context.refreshers` 并立即调用；`update(updated)` 类型不同返回 false，否则更新当前节点、`render()`、返回 true；`ignoreMutation: () => true`；`destroy()` 从 `refreshers` 移除。
    2. `$prose(() => new Plugin({ key: PluginKey('hypora-footnote-refresh'), view: () => ({ update(editorView, prevState) { if (!prevState.doc.eq(editorView.state.doc)) for (const refresh of context.refreshers) refresh() } }) }))`。
- 悬停展示用 `title` 属性（浏览器原生提示），不做自定义浮层。

- [ ] **Step 1: 写失败的单元测试**

Create `tests/unit/footnoteNumbering.test.ts`：

```ts
import { expect, test } from 'vitest'
import { numberFootnotes } from '../../src/renderer/src/editor/plugins/footnoteNumbering'

test('按首次出现顺序编号，重复标签复用编号', () => {
  expect(Array.from(numberFootnotes(['b', 'a', 'b', 'c', 'a']).entries())).toEqual([
    ['b', 1],
    ['a', 2],
    ['c', 3],
  ])
})

test('空列表返回空映射', () => {
  expect(numberFootnotes([]).size).toBe(0)
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/unit/footnoteNumbering.test.ts`
Expected: FAIL，找不到模块。

- [ ] **Step 3: 实现 `footnoteNumbering.ts` 与 `footnotes.ts`**

按 Interfaces 实现。

- [ ] **Step 4: 运行单元测试确认通过**

Run: `npx vitest run tests/unit/footnoteNumbering.test.ts`
Expected: PASS（2 passed）。

- [ ] **Step 5: 接入 Milkdown 并加样式**

在 `MarkdownEditor.tsx`：

```ts
const footnoteRefreshersRef = useRef<Set<() => void>>(new Set())
```

在 `.use(remarkDetailsPlugin)` 之后追加：

```ts
.use(createFootnotePlugins({ refreshers: footnoteRefreshersRef.current }))
```

在 `index.css` 末尾追加：

```css
.markdown-editor .ProseMirror sup.hypora-footnote-ref {
  padding: 0 1px;
  color: #0969da;
  font-size: 0.75em;
  vertical-align: super;
  cursor: default;
}

.markdown-editor .ProseMirror dl[data-type='footnote_definition'] {
  margin: 1.4em 0 0;
  padding-top: 0.6em;
  border-top: 1px solid #e5e7eb;
  color: #57606a;
  font-size: 0.9em;
}

.markdown-editor .ProseMirror dl[data-type='footnote_definition'] dt {
  float: left;
  margin-right: 0.5em;
  font-weight: 600;
}

.markdown-editor .ProseMirror dl[data-type='footnote_definition'] dd {
  margin: 0 0 0.4em;
}
```

- [ ] **Step 6: 写端到端测试**

Create `tests/fixtures/footnotes.md`：

```markdown
正文引用[^b]和[^a]，重复引用[^b]。

[^a]: 脚注甲的内容

[^b]: 脚注乙的内容
```

Create `tests/e2e/footnotes.spec.ts`：

```ts
import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { copyFixture, launchApp } from './helpers'

test('脚注引用按首次出现顺序显示编号并悬停显示定义内容，标签写回不变', async () => {
  const filePath = await copyFixture('footnotes.md')
  const app = await launchApp(filePath)
  const page = await app.firstWindow()
  const refs = page.locator('#app .ProseMirror sup.hypora-footnote-ref')
  await expect(refs).toHaveCount(3)
  await expect(refs.nth(0)).toHaveText('1')
  await expect(refs.nth(1)).toHaveText('2')
  await expect(refs.nth(2)).toHaveText('1')
  await expect(refs.nth(0)).toHaveAttribute('title', '脚注乙的内容')
  await expect(refs.nth(1)).toHaveAttribute('title', '脚注甲的内容')
  await expect(refs.nth(0)).toHaveAttribute('data-label', 'b')
  const definitions = page.locator('#app .ProseMirror dl[data-type="footnote_definition"]')
  await expect(definitions).toHaveCount(2)
  await expect(definitions.nth(0)).toContainText('脚注甲的内容')
  await expect(definitions.nth(1)).toContainText('脚注乙的内容')

  const paragraph = page.locator('#app .ProseMirror p').filter({ hasText: '正文引用' })
  await paragraph.click()
  await page.keyboard.press('End')
  await page.keyboard.type('补充')
  await page.keyboard.press('Control+S')
  await expect.poll(() => readFileSync(filePath, 'utf8')).toContain('补充')
  const saved = readFileSync(filePath, 'utf8')
  expect(saved).toContain('[^b]')
  expect(saved).toContain('[^a]')
  expect(saved).toContain('脚注甲的内容')
  expect(saved).toContain('脚注乙的内容')
  await app.close()
})
```

- [ ] **Step 7: 构建并运行端到端测试**

Run: `npm run build; npx playwright test tests/e2e/footnotes.spec.ts`
Expected: 1 passed。

- [ ] **Step 8: 运行全部测试并提交**

Run: `npm run test; npm run test:e2e`
Expected: 全部通过。

```powershell
git add src/renderer/src/editor tests/unit/footnoteNumbering.test.ts tests/e2e/footnotes.spec.ts tests/fixtures/footnotes.md
git commit -m "feat: number footnote references and show definition on hover"
```

---

### Task 5: YAML 文件头源码块

文件头不进入 ProseMirror：打开时把文件开头两行 `---` 之间的部分（含结束分隔线及其后的换行）拆出来，在编辑器顶部用一个独立 textarea 源码块显示和编辑；`getMarkdown()` 把文件头原文与正文拼接。这样整段原样保留，不解析字段。

**Files:**
- Create: `src/renderer/src/frontMatter.ts`
- Modify: `src/renderer/src/editor/MarkdownEditor.tsx`, `src/renderer/src/editor/index.css`
- Create: `tests/fixtures/frontmatter.md`
- Test: `tests/unit/frontMatter.test.ts`, `tests/e2e/frontmatter.spec.ts`

**Interfaces:**
- Produces（`frontMatter.ts`）：
  - `export type FrontMatterSplit = { frontMatter: string | null; body: string }`
  - `export function splitFrontMatter(markdown: string): FrontMatterSplit` — 按 `\n` 切行；`lines.length >= 2` 且 `lines[0].trim() === '---'` 时，从第 1 行起找第一个 `trim()` 为 `---` 或 `...` 的行 `end`；找到则 `frontMatter = lines.slice(0, end + 1).join('\n') + (end < lines.length - 1 ? '\n' : '')`，`body = lines.slice(end + 1).join('\n')`；否则 `{ frontMatter: null, body: markdown }`。
  - `export function joinFrontMatter(frontMatter: string | null, body: string): string` — `frontMatter === null ? body : frontMatter + body`。对任意输入必须满足 `joinFrontMatter(...splitFrontMatter(x)) === x`。
- 修改 `MarkdownEditor.tsx`：
  - 组件挂载时（`markdown` prop 固定，文档切换通过 `key` 重新挂载）：`const split = splitFrontMatter(markdown)`。
  - 用 `frontMatterRef = useRef(split.frontMatter)` 与 `const [frontMatter, setFrontMatter] = useState(split.frontMatter)`；`initialBodyRef = useRef(split.body)` 替代原来的 `initialMarkdownRef`（`defaultValueCtx` 用 `split.body`）。
  - `getMarkdown()`：编辑器就绪时返回 `joinFrontMatter(frontMatterRef.current, editor.action(getMarkdown()))`，否则 `joinFrontMatter(frontMatterRef.current, initialBodyRef.current)`。
  - 渲染结构改为：

```tsx
<div className="hypora-editor-scroll">
  {frontMatter !== null && (
    <textarea
      className="hypora-frontmatter"
      aria-label="文件头信息"
      spellCheck={false}
      value={frontMatter}
      onChange={(event) => {
        setFrontMatter(event.target.value)
        frontMatterRef.current = event.target.value
        onChangeRef.current()
      }}
    />
  )}
  <div ref={rootRef} className="markdown-editor" />
</div>
```

  - 现有对 `rootRef` 的 paste/drop 事件监听保持不变。
  - `useDocument` 无需改动：`onEditorChange` 通过 `editorRef.current?.getMarkdown()` 取到含文件头的完整 Markdown，`extractHeadings` 已经跳过开头 `---` 包裹的文件头。

- [ ] **Step 1: 写失败的单元测试**

Create `tests/unit/frontMatter.test.ts`：

```ts
import { expect, test } from 'vitest'
import { joinFrontMatter, splitFrontMatter } from '../../src/renderer/src/frontMatter'

test('拆分与合并保持原文不变', () => {
  for (const source of [
    '',
    '普通正文\n',
    '---\ntitle: x\n---\n\n正文\n',
    '---\ntitle: x\n...\n正文',
    '---\n未闭合\n\n正文\n',
    '正文\n---\nkey: v\n---\n',
    '---\n---\n',
    '---\ntitle: x\n---',
  ]) {
    const split = splitFrontMatter(source)
    expect(joinFrontMatter(split.frontMatter, split.body)).toBe(source)
  }
})

test('识别开头的 YAML 文件头，整段保留分隔线', () => {
  const split = splitFrontMatter('---\ntitle: x\n---\n\n正文\n')
  expect(split.frontMatter).toBe('---\ntitle: x\n---\n')
  expect(split.body).toBe('\n正文\n')
})

test('以 ... 结束的文件头', () => {
  const split = splitFrontMatter('---\na: 1\n...\n正文')
  expect(split.frontMatter).toBe('---\na: 1\n...\n')
  expect(split.body).toBe('正文')
})

test('未闭合或不在开头时不当作文件头', () => {
  expect(splitFrontMatter('---\n未闭合\n').frontMatter).toBeNull()
  expect(splitFrontMatter('正文\n---\na: 1\n---\n').frontMatter).toBeNull()
  expect(splitFrontMatter('---\n').frontMatter).toBeNull()
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/unit/frontMatter.test.ts`
Expected: FAIL，找不到模块。

- [ ] **Step 3: 实现 `frontMatter.ts`**

按 Interfaces 实现。

- [ ] **Step 4: 运行单元测试确认通过**

Run: `npx vitest run tests/unit/frontMatter.test.ts`
Expected: PASS（4 passed）。

- [ ] **Step 5: 修改 `MarkdownEditor.tsx` 与样式**

按 Interfaces 修改。CSS 调整：

```css
.hypora-editor-scroll {
  height: 100%;
  overflow-y: auto;
  background: #ffffff;
}

.markdown-editor {
  height: auto;
  min-height: 100%;
  overflow: visible;
  color: #24292f;
  font-family:
    -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Microsoft YaHei', 'PingFang SC', 'Hiragino Sans GB',
    'Noto Sans CJK SC', sans-serif;
  font-size: 16px;
  line-height: 1.75;
}

.markdown-editor .milkdown {
  height: auto;
  min-height: 100%;
}

.hypora-frontmatter {
  display: block;
  box-sizing: border-box;
  width: calc(100% - 112px);
  max-width: 860px;
  margin: 24px auto 0;
  padding: 12px 16px;
  border: 1px solid #d0d7de;
  border-radius: 6px;
  background: #f6f8fa;
  color: #24292f;
  font-family: Consolas, 'Courier New', monospace;
  font-size: 14px;
  line-height: 1.6;
  resize: none;
  field-sizing: content;
  outline: none;
  tab-size: 2;
}

.hypora-frontmatter:focus {
  border-color: #0969da;
}
```

（原 `.markdown-editor` 规则里的 `overflow-y: auto; height: 100%; background: #ffffff;` 移给 `.hypora-editor-scroll`；`.markdown-editor .ProseMirror` 等其他规则不变。跑现有端到端测试确认滚动相关用例仍通过，例如 `outline.spec.ts`。）

- [ ] **Step 6: 写端到端测试**

Create `tests/fixtures/frontmatter.md`：

```markdown
---
title: 测试文档
tags:
  - 随笔
---

# 正文标题

正文内容
```

Create `tests/e2e/frontmatter.spec.ts`：

```ts
import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { copyFixture, launchApp } from './helpers'

const FRONT_MATTER = '---\ntitle: 测试文档\ntags:\n  - 随笔\n---\n'

test('文件头显示为独立源码块，正文正常编辑，保存时文件头整段不变', async () => {
  const filePath = await copyFixture('frontmatter.md')
  const app = await launchApp(filePath)
  const page = await app.firstWindow()
  const frontMatter = page.locator('#app textarea.hypora-frontmatter')
  await expect(frontMatter).toBeVisible()
  await expect(frontMatter).toHaveValue(FRONT_MATTER)
  await expect(page.locator('#app .ProseMirror')).not.toContainText('测试文档')
  await expect(page.locator('#app h1')).toHaveText('正文标题')
  await expect(page.locator('#outline .outline-item')).toHaveCount(1)
  await expect(page.locator('#outline .outline-item')).toHaveText('正文标题')

  await page.locator('#app .ProseMirror p').filter({ hasText: '正文内容' }).click()
  await page.keyboard.press('End')
  await page.keyboard.type('补充')
  await page.keyboard.press('Control+S')
  await expect.poll(() => readFileSync(filePath, 'utf8')).toContain('正文内容补充')
  let saved = readFileSync(filePath, 'utf8')
  expect(saved.startsWith(FRONT_MATTER)).toBe(true)
  await expect(frontMatter).toHaveValue(FRONT_MATTER)

  await frontMatter.fill('---\ntitle: 新标题\n---\n')
  await page.keyboard.press('Control+S')
  await expect.poll(() => readFileSync(filePath, 'utf8')).toContain('title: 新标题')
  saved = readFileSync(filePath, 'utf8')
  expect(saved.startsWith('---\ntitle: 新标题\n---\n')).toBe(true)
  expect(saved).toContain('正文内容补充')
  await app.close()
})

test('没有文件头的文档不显示文件头源码块', async () => {
  const app = await launchApp(await copyFixture('basic.md'))
  const page = await app.firstWindow()
  await expect(page.locator('#app .ProseMirror table')).toBeVisible()
  await expect(page.locator('#app textarea.hypora-frontmatter')).toHaveCount(0)
  await app.close()
})
```

- [ ] **Step 7: 构建并运行端到端测试**

Run: `npm run build; npx playwright test tests/e2e/frontmatter.spec.ts tests/e2e/outline.spec.ts`
Expected: 3 passed（frontmatter 2 个 + outline 原有全部）。如果 `frontMatter.fill` 后 `Control+S` 没触发保存，改用点击菜单保存项（`app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById(...)?.click())`，先看 `src/main/menu.ts` 里保存项的 id），并在测试报告里说明。

- [ ] **Step 8: 运行全部测试并提交**

Run: `npm run test; npm run test:e2e`
Expected: 全部通过。

```powershell
git add src/renderer/src tests/unit/frontMatter.test.ts tests/e2e/frontmatter.spec.ts tests/fixtures/frontmatter.md
git commit -m "feat: edit YAML front matter as a verbatim source block"
```

---

### Task 6: 综合样例回写验收

用一份包含本计划与现有全部语法的样例文件，验证设计文档的“内容保留验收”：打开不做修改直接保存字节不变；修改一处后保存，文件头整段不变、其余内容不丢失。

**Files:**
- Create: `tests/fixtures/kitchen-sink.md`
- Test: `tests/e2e/roundtrip.spec.ts`
- 如果本任务暴露前面任务的回写缺陷，在同一任务内修复并提交，提交信息说明原因。

**Interfaces:**
- Consumes: 任务 1–5 的全部语法支持；现有保存流程（未修改时不写文件，`Ctrl+S` 保存）。

- [ ] **Step 1: 创建综合样例**

Create `tests/fixtures/kitchen-sink.md`（UTF-8 无 BOM，末尾一个换行）：

````markdown
---
title: 完整样例
tags: [a, b]
---

# 一级标题

## 二级标题

普通段落，包含**粗体**、*斜体*、~~删除线~~、`行内代码`、[链接](https://example.com)和==高亮文字==。

行内 HTML：<u>下划线</u>、H<sub>2</sub>O、x<sup>2</sup>、<kbd>Ctrl</kbd>、<mark>标记</mark>、第一行<br>第二行。

<div>这段 HTML 按源码显示</div>

<details>
<summary>点击展开</summary>

折叠的内容

</details>

- 无序项
- [ ] 未完成任务
- [x] 已完成任务

1. 有序一
2. 有序二

> 引用内容

---

| 名称 | 数量 |
| --- | ---: |
| 苹果 | 3 |

```js
const x = 1
```

```mermaid
graph TD
  A --> B
```

$$E = mc^2$$

正文引用[^b]和[^a]。

[^a]: 脚注甲
[^b]: 脚注乙
````

- [ ] **Step 2: 写端到端测试**

Create `tests/e2e/roundtrip.spec.ts`：

```ts
import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { copyFixture, launchApp } from './helpers'

const FRONT_MATTER = '---\ntitle: 完整样例\ntags: [a, b]\n---\n'

test('打开综合样例不做修改直接保存，文件字节不变', async () => {
  const filePath = await copyFixture('kitchen-sink.md')
  const original = readFileSync(filePath)
  const app = await launchApp(filePath)
  const page = await app.firstWindow()
  await expect(page.locator('#app .ProseMirror h1')).toHaveText('一级标题')
  await page.keyboard.press('Control+S')
  await page.waitForTimeout(500)
  expect(readFileSync(filePath).equals(original)).toBe(true)
  await app.close()
})

test('修改一处后保存：文件头整段不变，其余内容不丢失', async () => {
  const filePath = await copyFixture('kitchen-sink.md')
  const app = await launchApp(filePath)
  const page = await app.firstWindow()
  const editor = page.locator('#app .ProseMirror')
  await expect(editor.locator('h1')).toHaveText('一级标题')

  await editor.locator('p').filter({ hasText: '普通段落' }).click()
  await page.keyboard.press('End')
  await page.keyboard.type('新增的句子。')
  await page.keyboard.press('Control+S')
  await expect.poll(() => readFileSync(filePath, 'utf8')).toContain('新增的句子。')
  const saved = readFileSync(filePath, 'utf8')

  expect(saved.startsWith(FRONT_MATTER)).toBe(true)
  expect(saved.match(/新增的句子。/g)).toHaveLength(1)
  for (const expected of [
    '# 一级标题',
    '## 二级标题',
    '**粗体**',
    '*斜体*',
    '~~删除线~~',
    '`行内代码`',
    '[链接](https://example.com)',
    '==高亮文字==',
    '<u>下划线</u>',
    'H<sub>2</sub>O',
    'x<sup>2</sup>',
    '<kbd>Ctrl</kbd>',
    '<mark>标记</mark>',
    '第一行<br>第二行',
    '<div>这段 HTML 按源码显示</div>',
    '<summary>点击展开</summary>',
    '折叠的内容',
    '</details>',
    '未完成任务',
    '已完成任务',
    '> 引用内容',
    '| 苹果 | 3 |',
    '```js',
    '```mermaid',
    '$$E = mc^2$$',
    '[^b]',
    '[^a]',
    '[^a]: 脚注甲',
    '[^b]: 脚注乙',
  ]) {
    expect(saved).toContain(expected)
  }
  await app.close()
})

test('保存后的文件重新打开仍能正常渲染', async () => {
  const filePath = await copyFixture('kitchen-sink.md')
  const first = await launchApp(filePath)
  const firstPage = await first.firstWindow()
  const editor = firstPage.locator('#app .ProseMirror')
  await expect(editor.locator('h1')).toHaveText('一级标题')
  await editor.locator('p').filter({ hasText: '普通段落' }).click()
  await firstPage.keyboard.press('End')
  await firstPage.keyboard.type('新增的句子。')
  await firstPage.keyboard.press('Control+S')
  await expect.poll(() => readFileSync(filePath, 'utf8')).toContain('新增的句子。')
  await first.close()

  const second = await launchApp(filePath)
  const page = await second.firstWindow()
  const reopened = page.locator('#app .ProseMirror')
  await expect(reopened.locator('h1')).toHaveText('一级标题')
  await expect(reopened.locator('table')).toBeVisible()
  await expect(reopened.locator('details summary')).toHaveText('点击展开')
  await expect(reopened.locator('sup.hypora-footnote-ref')).toHaveCount(2)
  await expect(reopened.locator('mark[data-type="highlight"]')).toHaveText('高亮文字')
  await expect(reopened).toContainText('新增的句子。')
  await second.close()
})
```

- [ ] **Step 3: 构建并运行端到端测试**

Run: `npm run build; npx playwright test tests/e2e/roundtrip.spec.ts`
Expected: 3 passed。若有断言失败，先确认是序列化器输出差异还是内容真的丢失：内容丢失必须修；仅写法归一（例如列表标记、表格对齐空格）但与样例断言不一致时，把断言的期望值改成实际写回的标准 Markdown 写法并确认含义一致，不要放宽到只检查关键词存在。

- [ ] **Step 4: 运行全部测试并提交**

Run: `npm run test; npm run test:e2e`
Expected: 全部通过。

```powershell
git add tests/fixtures/kitchen-sink.md tests/e2e/roundtrip.spec.ts
git commit -m "test: verify kitchen-sink roundtrip preserves content"
```

---

## 完成标准

- `npm run test` 全部通过（现有 56 个 + 本计划新增的单元测试）。
- `npm run test:e2e` 全部通过（现有 59 个 + 本计划新增的端到端测试）。
- 新依赖只有任务 1 列出的包，且通过 `--ignore-scripts` 安装。
- 综合样例 `kitchen-sink.md`：打开不修改直接保存字节不变；修改一处后文件头整段不变、其余语法写回后不丢失、重新打开渲染正常。
- 仍需人工确认（无法自动化）：用真实笔记副本打开、修改一处后保存并对比差异；中文输入法下在高亮、文件头、脚注、details 内输入的流畅性。
