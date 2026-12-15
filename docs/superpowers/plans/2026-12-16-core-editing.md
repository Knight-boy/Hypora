# Hypora 核心编辑 实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 做出 Hypora 的第一个可用版本：一个 Electron 应用，能所见即所得地编辑 Markdown 文件（包括表格），能打开、保存、新建文档，不改动用户没改过的内容。

**Architecture:** 标准 Electron 三层结构。主进程负责文件读写、系统对话框和设置存储，预加载脚本通过 `contextBridge` 暴露固定接口，渲染进程是 React 界面加 Milkdown 编辑器。文档状态用一个纯函数 reducer 管理。主进程里不依赖 Electron 的逻辑放在 `src/main/lib/`，可以直接用 Vitest 测试。

**Tech Stack:** Electron、electron-vite、React、TypeScript、Milkdown（`@milkdown/kit` 的 Crepe）、Vitest、Playwright（Electron 模式）。

**Spec:** `docs/superpowers/specs/2026-12-16-hypora-design.md`

本计划是三份计划中的第一份。文件树、自动保存、外部修改处理、图片、大纲在第二份；Mermaid、脚注、高亮、文件头、内嵌 HTML、导出、主题、崩溃恢复、打包在第三份。

## Global Constraints

- 平台：Windows。
- 文件格式：纯文本 `.md`，UTF-8，不使用私有格式，不写隐藏元数据。
- 安全设置固定为：`contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`。渲染进程不能直接使用 Node.js 或文件系统。
- 打开文件后不做任何修改就保存，文件字节保持不变。
- 按 UTF-8 读写。带 BOM 的 UTF-8 文件按正常文件处理，保存时 BOM 原样保留。其他编码（如 GBK）的文件不打开，只提示用户。
- 表格：通过命令菜单插入；可在行尾用 Tab 新建列、在末行用 Enter 新建行。表格有外边框和表头，单元格内可以正常使用粗体、斜体、行内代码和链接。
- 撤销和重做使用编辑器内置的 history，不另做。
- 界面文字用中文，代码和提交信息用英文。提交信息用 `feat:`、`fix:`、`test:`、`chore:` 前缀。
- 每个任务结束时 `npm run test` 必须通过；涉及界面或主进程的任务，`npm run test:e2e` 也必须通过。
- 每轮改动后，人工检查中文输入法下在标题、列表、粗体、表格单元格位置连续输入，确认无重复字、无丢字、光标不跳。这项检查无法自动化。

## Review Focus

以下是设计文档没有逐一说明、但真实使用中很容易遇到的情况。每一条都在对应任务里有测试。

1. 文件使用 Windows 换行（CRLF）。用户改一处后保存，整个文件不应变成 CRLF 和 LF 混杂。保存时按原文件的换行风格写回。→ 任务 2
2. 文件路径里有中文和空格（例如 `D:\我的笔记\第一 篇.md`）。打开和保存都应正常。→ 任务 2
3. 保存失败（文件只读、被其他程序占用）。界面要显示错误，文档仍然标记为未保存。→ 任务 3、任务 5
4. 空文件，或末尾没有换行符的文件。应能正常打开。→ 任务 2
5. 窗口关闭时文档有未保存的修改。必须先询问，用户取消则不关闭。→ 任务 3、任务 5
6. 单元格里没有内容、或者表格紧贴着上一个段落（中间没有空行）。表格应正常渲染，不应并入上一段。→ 任务 4

---

### Task 1: 项目骨架

**Files:**
- Create: `package.json`, `electron.vite.config.ts`, `tsconfig.json`, `tsconfig.node.json`, `tsconfig.web.json`, `.gitignore`
- Create: `src/main/index.ts`, `src/preload/index.ts`, `src/renderer/index.html`
- Create: `src/renderer/src/main.tsx`, `src/renderer/src/App.tsx`
- Create: `tests/e2e/helpers.ts`, `tests/e2e/app.spec.ts`, `playwright.config.ts`

**Interfaces:**
- Produces: 命令 `npm run dev`、`npm run build`（输出到 `out/`）、`npm run test`（Vitest，查找 `tests/unit/**/*.test.ts`）、`npm run test:e2e`（先构建，再运行 Playwright）。
- Produces（`tests/e2e/helpers.ts`）:

```ts
export async function launchApp(...args: string[]): Promise<ElectronApplication>
export async function copyFixture(name: string): Promise<string>   // 把 tests/fixtures/<name> 复制到临时目录，返回新路径
export function tmpDir(): string                                   // 返回本测试专用的临时目录
```

`launchApp` 用 Playwright 的 `_electron.launch` 启动 `out/main/index.js`，`args` 作为命令行参数接在后面。

- [ ] **Step 1: 初始化仓库并搭建项目**

在 `D:\Learning\Hypora` 执行 `git init`。用 electron-vite、React、TypeScript 建立项目（可以使用 `npm create @quick-start/electron` 的 React + TypeScript 模板）。加入开发依赖 `vitest`、`@playwright/test`，加入运行依赖 `@milkdown/kit`。Playwright 的 Electron 支持由 `playwright` 包提供，按其文档安装 Electron 测试所需的运行文件。`.gitignore` 至少包含 `node_modules/` 和 `out/`。

- [ ] **Step 2: 写主进程、预加载脚本和空界面**

`src/main/index.ts` 创建一个 BrowserWindow，设置 `contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`，加载渲染进程页面，窗口标题为 `Hypora`。

`src/preload/index.ts` 调用 `contextBridge.exposeInMainWorld('hypora', {})`。`src/renderer/src/env.d.ts` 声明 `window.hypora` 的类型，本任务为空对象。

`src/renderer/src/App.tsx` 渲染一个 `id` 为 `app` 的空容器。

- [ ] **Step 3: 写失败的端到端测试 `tests/e2e/app.spec.ts`**

```ts
test('应用启动后显示主窗口', async () => {
  const app = await launchApp()
  const page = await app.firstWindow()
  await expect(page).toHaveTitle('Hypora')
  await expect(page.locator('#app')).toBeVisible()
  await app.close()
})
```

- [ ] **Step 4: 运行端到端测试，确认失败**

Run: `npm run test:e2e`
Expected: FAIL。

- [ ] **Step 5: 运行端到端测试，确认通过**

Run: `npm run test:e2e`
Expected: PASS

- [ ] **Step 6: 提交**

```bash
git add -A
git commit -m "chore: scaffold electron app with react, vitest and playwright"
```

---

### Task 2: 文件读写与编码处理

**Files:**
- Create: `src/shared/ipc.ts`
- Create: `src/main/lib/encoding.ts`
- Create: `src/main/lib/documentFile.ts`
- Create: `src/main/documents.ts`
- Modify: `src/main/index.ts`, `src/preload/index.ts`, `src/renderer/src/env.d.ts`
- Test: `tests/unit/encoding.test.ts`, `tests/unit/documentFile.test.ts`

**Interfaces:**
- Produces（`src/shared/ipc.ts`，主进程和渲染进程共用）:

```ts
export type TextEncoding = 'utf8' | 'utf8-bom'
export type LineEnding = 'lf' | 'crlf'

export type ReadDocumentResult =
  | { ok: true; content: string; encoding: TextEncoding; lineEnding: LineEnding }
  | { ok: false; code: 'not-found' | 'not-utf8' | 'io'; message: string }

export type WriteDocumentResult = { ok: true } | { ok: false; code: 'io'; message: string }

export const IPC = {
  readDocument: 'document:read',
  writeDocument: 'document:write',
} as const
```

- Produces（`src/main/lib/encoding.ts`）:

```ts
export function decodeDocument(buf: Buffer): { text: string; encoding: TextEncoding } | null
export function encodeDocument(text: string, encoding: TextEncoding, lineEnding: LineEnding): Buffer
export function detectLineEnding(text: string): LineEnding
```

`decodeDocument` 在内容不是合法 UTF-8 时返回 `null`。返回的 `text` 不含 BOM，换行统一为 LF。

- Produces（`src/main/lib/documentFile.ts`）:

```ts
export async function readDocumentFile(filePath: string): Promise<ReadDocumentResult>
export async function writeDocumentFile(
  filePath: string,
  content: string,
  options: { encoding: TextEncoding; lineEnding: LineEnding },
): Promise<WriteDocumentResult>
```

- Produces（`src/main/documents.ts`）: `export function registerDocumentIpc(): void`，注册 `IPC.readDocument` 和 `IPC.writeDocument` 的 `ipcMain.handle` 处理器。
- Produces（预加载接口）:

```ts
window.hypora.readDocument(filePath: string): Promise<ReadDocumentResult>
window.hypora.writeDocument(filePath: string, content: string, options: { encoding: TextEncoding; lineEnding: LineEnding }): Promise<WriteDocumentResult>
```

- [ ] **Step 1: 写失败的单元测试 `tests/unit/encoding.test.ts`**

```ts
test('解码不带 BOM 的 UTF-8', () => {
  expect(decodeDocument(Buffer.from('# 你好', 'utf8'))).toEqual({ text: '# 你好', encoding: 'utf8' })
})

test('解码带 BOM 的 UTF-8，返回的文本不含 BOM', () => {
  const buf = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('正文', 'utf8')])
  expect(decodeDocument(buf)).toEqual({ text: '正文', encoding: 'utf8-bom' })
})

test('GBK 编码的中文不是合法 UTF-8，返回 null', () => {
  expect(decodeDocument(Buffer.from([0xd6, 0xd0, 0xce, 0xc4]))).toBeNull()
})

test('解码空文件', () => {
  expect(decodeDocument(Buffer.alloc(0))).toEqual({ text: '', encoding: 'utf8' })
})

test('编码时原样保留 BOM', () => {
  const buf = encodeDocument('正文', 'utf8-bom', 'lf')
  expect([...buf.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
  expect(buf.subarray(3).toString('utf8')).toBe('正文')
})

test('检测换行风格：含 CRLF 则为 crlf，否则为 lf', () => {
  expect(detectLineEnding('a\r\nb')).toBe('crlf')
  expect(detectLineEnding('a\nb')).toBe('lf')
  expect(detectLineEnding('')).toBe('lf')
})

test('按 crlf 写回时把 LF 换成 CRLF', () => {
  expect(encodeDocument('a\nb\n', 'utf8', 'crlf').toString('utf8')).toBe('a\r\nb\r\n')
})
```

- [ ] **Step 2: 运行测试，确认失败**

Run: `npm run test`
Expected: FAIL，原因是 `encoding` 模块不存在。

- [ ] **Step 3: 实现 `src/main/lib/encoding.ts`**

用 `new TextDecoder('utf-8', { fatal: true })` 判断是否合法 UTF-8，不合法时返回 `null`。

- [ ] **Step 4: 运行测试，确认通过**

Run: `npm run test`
Expected: PASS

- [ ] **Step 5: 写失败的单元测试 `tests/unit/documentFile.test.ts`**

测试用 `fs.mkdtemp` 建临时目录。

```ts
test('写入后读回，路径含中文和空格', async () => {
  const file = path.join(dir, '我的 笔记.md')
  await writeDocumentFile(file, '# 标题\n', { encoding: 'utf8', lineEnding: 'lf' })
  expect(await readDocumentFile(file)).toEqual({ ok: true, content: '# 标题\n', encoding: 'utf8', lineEnding: 'lf' })
})

test('读回带 BOM 和 CRLF 的文件时，还原编码和换行风格', async () => {
  const file = path.join(dir, 'a.md')
  await fs.writeFile(file, Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('a\r\nb\r\n', 'utf8')]))
  expect(await readDocumentFile(file)).toEqual({ ok: true, content: 'a\nb\n', encoding: 'utf8-bom', lineEnding: 'crlf' })
})

test('读回末尾没有换行符的文件', async () => {
  const file = path.join(dir, 'no-newline.md')
  await fs.writeFile(file, '最后一行', 'utf8')
  expect(await readDocumentFile(file)).toMatchObject({ ok: true, content: '最后一行' })
})

test('文件不存在时返回 not-found', async () => {
  expect(await readDocumentFile(path.join(dir, 'missing.md'))).toMatchObject({ ok: false, code: 'not-found' })
})

test('非 UTF-8 文件返回 not-utf8', async () => {
  const file = path.join(dir, 'gbk.md')
  await fs.writeFile(file, Buffer.from([0xd6, 0xd0, 0xce, 0xc4]))
  expect(await readDocumentFile(file)).toMatchObject({ ok: false, code: 'not-utf8' })
})

test('写入失败时返回 io 错误而不是抛出异常', async () => {
  const result = await writeDocumentFile(path.join(dir, 'no-such-dir', 'a.md'), 'x', { encoding: 'utf8', lineEnding: 'lf' })
  expect(result).toMatchObject({ ok: false, code: 'io' })
})
```

- [ ] **Step 6: 运行测试，确认失败**

Run: `npm run test`
Expected: FAIL，原因是 `documentFile` 模块不存在。

- [ ] **Step 7: 实现 `documentFile.ts`、`documents.ts`，更新预加载脚本和类型声明**

`readDocumentFile` 把“文件不存在”和其他读写错误分别映射为 `not-found` 与 `io`，不向调用方抛异常。

- [ ] **Step 8: 运行测试，确认通过**

Run: `npm run test`
Expected: PASS

- [ ] **Step 9: 提交**

```bash
git add -A
git commit -m "feat: add document read and write with utf8 and line ending handling"
```

---

### Task 3: 文档状态

**Files:**
- Create: `src/renderer/src/state/documentStore.ts`
- Test: `tests/unit/documentStore.test.ts`

**Interfaces:**
- Consumes: 任务 2 的 `TextEncoding`、`LineEnding`。
- Produces（`src/renderer/src/state/documentStore.ts`）:

```ts
export type DocumentState =
  | { kind: 'empty' }
  | {
      kind: 'doc'
      filePath: string | null     // null 表示未命名文档
      dirty: boolean
      encoding: TextEncoding
      lineEnding: LineEnding
      saveError: string | null
    }

export type DocumentAction =
  | { type: 'create' }
  | { type: 'loaded'; filePath: string; encoding: TextEncoding; lineEnding: LineEnding }
  | { type: 'edited' }
  | { type: 'saveSucceeded'; filePath: string; encoding: TextEncoding; lineEnding: LineEnding }
  | { type: 'saveFailed'; message: string }
  | { type: 'closed' }

export function documentReducer(state: DocumentState, action: DocumentAction): DocumentState
export function shouldSave(state: DocumentState): boolean
export function shouldConfirmClose(state: DocumentState): boolean
export function documentTitle(state: DocumentState): string
```

`documentTitle` 的规则：`empty` 时为 `Hypora`；未命名文档为 `未命名 - Hypora`；有路径的文档为 `<不带扩展名的文件名> - Hypora`；有未保存修改时在文件名后加 ` *`。

- [ ] **Step 1: 写失败的单元测试 `tests/unit/documentStore.test.ts`**

```ts
const loaded = documentReducer({ kind: 'empty' }, { type: 'loaded', filePath: 'D:\\notes\\a.md', encoding: 'utf8', lineEnding: 'lf' })

test('新建的文档没有路径，且未修改', () => {
  expect(documentReducer({ kind: 'empty' }, { type: 'create' })).toMatchObject({ kind: 'doc', filePath: null, dirty: false })
})

test('载入后的文档不标记为已修改', () => {
  expect(loaded).toMatchObject({ filePath: 'D:\\notes\\a.md', dirty: false })
})

test('未修改的文档不需要保存', () => {
  expect(shouldSave(loaded)).toBe(false)
})

test('修改后需要保存，保存成功后不再需要', () => {
  const edited = documentReducer(loaded, { type: 'edited' })
  expect(shouldSave(edited)).toBe(true)
  const saved = documentReducer(edited, { type: 'saveSucceeded', filePath: 'D:\\notes\\a.md', encoding: 'utf8', lineEnding: 'lf' })
  expect(shouldSave(saved)).toBe(false)
})

test('保存失败时仍然标记为已修改并记录错误信息', () => {
  const failed = documentReducer(documentReducer(loaded, { type: 'edited' }), { type: 'saveFailed', message: '拒绝访问' })
  expect(failed).toMatchObject({ dirty: true, saveError: '拒绝访问' })
  expect(shouldSave(failed)).toBe(true)
})

test('未命名文档首次保存后获得路径', () => {
  const created = documentReducer({ kind: 'empty' }, { type: 'create' })
  const saved = documentReducer(created, { type: 'saveSucceeded', filePath: 'D:\\新.md', encoding: 'utf8', lineEnding: 'lf' })
  expect(saved).toMatchObject({ filePath: 'D:\\新.md', dirty: false })
})

test('有未保存修改时关闭前需要确认，否则不需要', () => {
  expect(shouldConfirmClose(loaded)).toBe(false)
  expect(shouldConfirmClose(documentReducer(loaded, { type: 'edited' }))).toBe(true)
  expect(shouldConfirmClose({ kind: 'empty' })).toBe(false)
})

test('窗口标题反映文件名和未保存状态', () => {
  expect(documentTitle({ kind: 'empty' })).toBe('Hypora')
  expect(documentTitle(loaded)).toBe('a - Hypora')
  expect(documentTitle(documentReducer(loaded, { type: 'edited' }))).toBe('a * - Hypora')
  expect(documentTitle(documentReducer({ kind: 'empty' }, { type: 'create' }))).toBe('未命名 - Hypora')
})
```

- [ ] **Step 2: 运行测试，确认失败**

Run: `npm run test`
Expected: FAIL，原因是 `documentStore` 模块不存在。

- [ ] **Step 3: 实现 `src/renderer/src/state/documentStore.ts`**

`documentTitle` 取文件名时同时兼容 `\` 和 `/` 两种分隔符。

- [ ] **Step 4: 运行测试，确认通过**

Run: `npm run test`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add -A
git commit -m "feat: add document state reducer"
```

---

### Task 4: Markdown 编辑器组件与表格

**Files:**
- Create: `src/renderer/src/editor/MarkdownEditor.tsx`
- Create: `src/renderer/src/editor/index.css`
- Modify: `src/renderer/src/App.tsx`（挂载编辑器供测试，任务 5 会重写）
- Create: `tests/fixtures/basic.md`, `tests/fixtures/table.md`
- Test: `tests/e2e/editor.spec.ts`

**Interfaces:**
- Produces（`src/renderer/src/editor/MarkdownEditor.tsx`）:

```ts
export type MarkdownEditorHandle = { getMarkdown(): string }
export type MarkdownEditorProps = {
  markdown: string       // 初始内容
  onChange: () => void   // 用户的编辑导致内容变化时调用
}
export const MarkdownEditor = forwardRef<MarkdownEditorHandle, MarkdownEditorProps>(...)
```

组件挂载时用 `markdown` 初始化编辑器，卸载时销毁。`onChange` 只在用户的编辑导致内容变化时调用，初始化载入内容的那一次不算。`getMarkdown` 返回编辑器当前的 Markdown 文本。

**固定样例文件的内容**（端到端测试依赖，不要改动）:

`tests/fixtures/basic.md`，刻意使用会被规范化的写法，以及紧贴上一段的表格:

````md
__粗体__
* 列表项

表格上一段
| 列一 | 列二 |
|---|---|
| 较长的内容 | x |
|  |
````

`tests/fixtures/table.md`:

```md
| 名称 | 数量 |
| --- | --- |
| 苹果 | 3 |
| 香蕉 | **5** |
```

- [ ] **Step 1: 写失败的端到端测试 `tests/e2e/editor.spec.ts`**

```ts
test('输入 Markdown 语法后立即渲染', async () => {
  const app = await launchApp()
  const page = await app.firstWindow()
  await page.locator('#app .ProseMirror').click()
  await page.keyboard.type('# 你好')
  await expect(page.locator('#app h1')).toHaveText('你好')
  await app.close()
})

test('打开含表格的文件时渲染为表格，单元格内的粗体正常显示', async () => {
  const app = await launchApp(await copyFixture('table.md'))
  const page = await app.firstWindow()
  const table = page.locator('#app table')
  await expect(table).toBeVisible()
  await expect(table.locator('tr')).toHaveCount(3)
  await expect(table.locator('tr').nth(2).locator('td')).toHaveText(['香蕉', '5'])
  await expect(table.locator('strong')).toHaveText('5')
  await app.close()
})

test('表格紧贴上一段、含空单元格时仍渲染为表格', async () => {
  const app = await launchApp(await copyFixture('basic.md'))
  const page = await app.firstWindow()
  await expect(page.locator('#app table tr')).toHaveCount(3)
  await expect(page.locator('#app table tr').nth(2).locator('td').first()).toHaveText('')
  await app.close()
})

test('在表格末行按 Enter 新建一行，内容写回为 Markdown 表格', async () => {
  const app = await launchApp(await copyFixture('table.md'))
  const page = await app.firstWindow()
  await page.locator('#app table tr').nth(2).locator('td').nth(1).click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('新的一行')
  const markdown = await page.evaluate(() => (window as any).__editor.getMarkdown() as string)
  expect(markdown).toContain('新的一行')
  // 原表格 3 行 × 3 个竖线 = 9；新增一行后至少 12
  expect(markdown.match(/\|/g)?.length).toBeGreaterThanOrEqual(12)
  await app.close()
})
```

为了让测试能取到内容，`App.tsx` 把编辑器的 handle 挂到 `window.__editor`。

- [ ] **Step 2: 运行端到端测试，确认失败**

Run: `npm run test:e2e`
Expected: FAIL，原因是页面上没有 `.ProseMirror`。

- [ ] **Step 3: 实现 `MarkdownEditor` 并启用表格**

用 `new Crepe({ root, defaultValue: markdown })` 创建编辑器。启用的特性为：表格、撤销重做、光标、占位文字。以安装版本的类型定义为准核对特性名称。引入 Crepe 的主题样式表。

`index.css` 里为表格设置可见的边框和表头底色，并设置正文字号、行高和最大内容宽度，使编辑区看起来像一页文档。

- [ ] **Step 4: 人工检查中文输入法**

`npm run dev` 启动应用，用微软拼音在标题、列表项、粗体文字、表格单元格四个位置各连续输入一句话，确认没有重复字、丢字和光标跳动。

- [ ] **Step 5: 运行端到端测试，确认通过**

Run: `npm run test:e2e`
Expected: PASS

- [ ] **Step 6: 提交**

```bash
git add -A
git commit -m "feat: add milkdown editor component with table support"
```

---

### Task 5: 打开、保存、新建与关闭确认

**Files:**
- Create: `src/main/lib/dialogs.ts`, `src/main/dialogs.ts`, `src/main/menu.ts`
- Modify: `src/shared/ipc.ts`, `src/main/index.ts`, `src/preload/index.ts`, `src/renderer/src/env.d.ts`
- Create: `src/renderer/src/useDocument.ts`
- Rewrite: `src/renderer/src/App.tsx`
- Test: `tests/unit/dialogs.test.ts`, `tests/e2e/document.spec.ts`

**Interfaces:**
- Consumes: 任务 2 的 `window.hypora.readDocument`、`writeDocument`；任务 3 的 `documentReducer`、`shouldSave`、`shouldConfirmClose`、`documentTitle`；任务 4 的 `MarkdownEditor`、`MarkdownEditorHandle`。
- Produces（追加到 `src/shared/ipc.ts`）:

```ts
export type MenuAction = 'new' | 'open' | 'save'
export type PickDocumentResult = { canceled: true } | { canceled: false; filePath: string }
export type PickSavePathResult = { canceled: true } | { canceled: false; filePath: string }

// 追加到 IPC 对象
pickDocument: 'dialog:pick-document'
pickSavePath: 'dialog:pick-save-path'
menu: 'app:menu'
```

- Produces（`src/main/lib/dialogs.ts`，纯函数）:

```ts
export function saveDialogOptions(defaultName: string, directory?: string): Electron.SaveDialogOptions
```

`filters` 只包含一个过滤器：名称 `Markdown`，扩展名 `['md']`，以及名称 `所有文件`、扩展名 `['*']`。`defaultPath` 为 `directory`（有则用）加文件名；`defaultName` 不以 `.md` 结尾时补上扩展名。

- Produces（`src/main/dialogs.ts`）: `export function registerDialogIpc(): void`。
- Produces（`src/main/menu.ts`）: `export function installMenu(win: BrowserWindow): void`。菜单包含“文件”下的新建（Ctrl+N）、打开（Ctrl+O）、保存（Ctrl+S）。点击时通过 `IPC.menu` 向渲染进程发送对应的 `MenuAction`。
- Produces（预加载接口）:

```ts
window.hypora.pickDocument(): Promise<PickDocumentResult>
window.hypora.pickSavePath(defaultName: string, directory?: string): Promise<PickSavePathResult>
window.hypora.onMenu(callback: (action: MenuAction) => void): () => void   // 返回取消订阅的函数
```

- Produces（`src/renderer/src/useDocument.ts`）:

```ts
export type UseDocument = {
  state: DocumentState
  editorRef: RefObject<MarkdownEditorHandle>
  openPath: (filePath: string) => void
  openDialog: () => void
  createNew: () => void
  save: () => Promise<void>
}
export function useDocument(): UseDocument
```

`openPath` 读取文件，成功后派发 `loaded` 并把内容载入编辑器，界面显示读取失败的原因；读取失败时不改变当前文档。`save` 在 `shouldSave(state)` 为 `false` 时直接返回，不进行任何写入。未命名文档保存时先调用 `pickSavePath`。

- [ ] **Step 1: 写失败的单元测试 `tests/unit/dialogs.test.ts`**

```ts
test('保存对话框只列出 Markdown 和所有文件两个过滤器', () => {
  const options = saveDialogOptions('未命名')
  expect(options.filters?.[0]).toEqual({ name: 'Markdown', extensions: ['md'] })
  expect(options.filters?.[1]).toEqual({ name: '所有文件', extensions: ['*'] })
})

test('默认文件名补上 .md 扩展名', () => {
  expect(saveDialogOptions('未命名').defaultPath).toMatch(/未命名\.md$/)
  expect(saveDialogOptions('已有.md').defaultPath).toMatch(/已有\.md$/)
})

test('给出目录时默认路径在目录之下', () => {
  expect(saveDialogOptions('未命名', 'D:\\notes').defaultPath).toBe('D:\\notes\\未命名.md')
})
```

- [ ] **Step 2: 运行测试，确认失败**

Run: `npm run test`
Expected: FAIL，原因是 `dialogs` 模块不存在。

- [ ] **Step 3: 实现 `dialogs.ts`、`menu.ts`、对应的 IPC 注册和预加载接口**

- [ ] **Step 4: 运行测试，确认通过**

Run: `npm run test`
Expected: PASS

- [ ] **Step 5: 写失败的端到端测试 `tests/e2e/document.spec.ts`**

```ts
test('打开后不做修改直接保存，文件字节不变', async () => {
  const file = await copyFixture('basic.md')
  const before = await fs.readFile(file)
  const app = await launchApp(file)
  const page = await app.firstWindow()
  await expect(page).toHaveTitle('basic - Hypora')
  await page.keyboard.press('Control+S')
  await page.waitForTimeout(1000)
  expect(await fs.readFile(file)).toEqual(before)
  await app.close()
})

test('修改后保存，文件内容更新，未保存标记消失', async () => {
  const file = await copyFixture('basic.md')
  const app = await launchApp(file)
  const page = await app.firstWindow()
  await expect(page.locator('#app .ProseMirror')).toBeVisible()
  await page.locator('#app .ProseMirror').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('新增的一段')
  await expect(page).toHaveTitle('basic * - Hypora')
  await page.keyboard.press('Control+S')
  await expect(page).toHaveTitle('basic - Hypora')
  expect(await fs.readFile(file, 'utf8')).toContain('新增的一段')
  await app.close()
})

test('保存 CRLF 文件后不会出现混合换行', async () => {
  const file = path.join(tmpDir(), 'crlf.md')
  await fs.writeFile(file, '第一行\r\n第二行\r\n', 'utf8')
  const app = await launchApp(file)
  const page = await app.firstWindow()
  await page.locator('#app .ProseMirror').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('第三行')
  await page.keyboard.press('Control+S')
  await expect(page).toHaveTitle('crlf - Hypora')
  const text = await fs.readFile(file, 'utf8')
  expect(text).toContain('第三行')
  expect(text.replace(/\r\n/g, '')).not.toContain('\n')
  await app.close()
})

test('保存失败时显示错误并保持未保存标记', async () => {
  const file = await copyFixture('basic.md')
  const app = await launchApp(file)
  const page = await app.firstWindow()
  await app.evaluate(({ ipcMain }, f) => {
    ipcMain.removeHandler('document:write')
    ipcMain.handle('document:write', () => ({ ok: false, code: 'io', message: '文件被占用' }))
  }, file)
  await page.locator('#app .ProseMirror').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.type('改动')
  await page.keyboard.press('Control+S')
  await expect(page.locator('#app')).toContainText('保存失败：文件被占用')
  await expect(page).toHaveTitle('basic * - Hypora')
  await app.close()
})

test('新建文档并首次保存', async () => {
  const app = await launchApp()
  const page = await app.firstWindow()
  const target = path.join(tmpDir(), '新建.md')
  await app.evaluate(({ dialog }, t) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: t }) }, target)
  await page.keyboard.press('Control+N')
  await expect(page).toHaveTitle('未命名 - Hypora')
  await page.locator('#app .ProseMirror').click()
  await page.keyboard.type('第一篇')
  await page.keyboard.press('Control+S')
  await expect(page).toHaveTitle('新建 - Hypora')
  expect(await fs.readFile(target, 'utf8')).toContain('第一篇')
  await app.close()
})

test('打开非 UTF-8 文件时显示提示', async () => {
  const file = path.join(tmpDir(), 'gbk.md')
  await fs.writeFile(file, Buffer.from([0xd6, 0xd0]))
  const app = await launchApp(file)
  const page = await app.firstWindow()
  await expect(page.locator('#app')).toContainText('不是 UTF-8')
  await app.close()
})

test('有未保存修改时关闭窗口会先询问', async () => {
  const app = await launchApp()
  const page = await app.firstWindow()
  await page.keyboard.press('Control+N')
  await page.locator('#app .ProseMirror').click()
  await page.keyboard.type('没保存的内容')
  await page.evaluate(() => { window.confirm = () => false })
  await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].close() })
  await expect(page.locator('#app .ProseMirror')).toBeVisible()
  await app.close()
})
```

- [ ] **Step 6: 运行端到端测试，确认失败**

Run: `npm run test:e2e`
Expected: FAIL。

- [ ] **Step 7: 实现 `useDocument` 和应用界面**

界面结构:

```
┌──────────────────────────────────────┐
│ 菜单：文件（新建、打开、保存）        │
├──────────────────────────────────────┤
│ 状态栏：文件名、未保存标记、错误信息  │
├──────────────────────────────────────┤
│                                      │
│          编辑区（居中，限宽）         │
│                                      │
└──────────────────────────────────────┘
```

要点:

- 启动时命令行参数里有文件路径就自动打开；没有时编辑区显示一行提示“按 Ctrl+O 打开文件，或按 Ctrl+N 新建文档”。
- 读取失败时编辑区显示: `not-utf8` 为“这个文件不是 UTF-8 编码，Hypora 暂不支持打开。”，其他为“无法打开文件：<message>”。
- 保存失败时状态栏显示“保存失败：<message>”。
- 关闭确认: 渲染进程在 `window.onbeforeunload` 里判断 `shouldConfirmClose(state)`，需要确认时调用 `window.confirm('文档尚未保存，确定要关闭吗？')`，用户取消则阻止关闭。状态用 `useRef` 保存最新值，供这个回调读取。

- [ ] **Step 8: 运行全部测试，确认通过**

Run: `npm run test`，然后 `npm run test:e2e`
Expected: 全部 PASS

- [ ] **Step 9: 人工检查**

`npm run dev`，打开一份自己的笔记，修改并保存，再用其他编辑器打开确认显示正常。用中文输入法在表格单元格里输入一句话。

- [ ] **Step 10: 提交**

```bash
git add -A
git commit -m "feat: open, save and create documents with close confirmation"
```

---

### Task 6: 欢迎页与最近文件

**Files:**
- Create: `src/shared/settings.ts`, `src/main/settings.ts`
- Create: `src/renderer/src/welcome/WelcomePage.tsx`
- Modify: `src/shared/ipc.ts`, `src/main/index.ts`, `src/preload/index.ts`, `src/renderer/src/env.d.ts`
- Modify: `src/renderer/src/useDocument.ts`, `src/renderer/src/App.tsx`
- Test: `tests/unit/settings.test.ts`, `tests/e2e/welcome.spec.ts`

**Interfaces:**
- Consumes: 任务 5 的 `useDocument`。
- Produces（`src/shared/settings.ts`）:

```ts
export type Settings = { recentDocuments: string[] }
export const DEFAULT_SETTINGS: Settings = { recentDocuments: [] }
export function addRecentDocument(settings: Settings, filePath: string): Settings
```

`addRecentDocument` 把路径放到列表第一位，去掉重复项，最多保留 10 项。

- Produces（`src/main/settings.ts`）: `export function registerSettingsIpc(): void`。设置保存在用户数据目录下的 `settings.json`，读写都在主进程完成。
- Produces（追加到 `IPC`）: `getSettings: 'settings:get'`，`updateSettings: 'settings:update'`。
- Produces（预加载接口）:

```ts
window.hypora.getSettings(): Promise<Settings>
window.hypora.updateSettings(patch: Partial<Settings>): Promise<Settings>
```

- [ ] **Step 1: 写失败的单元测试 `tests/unit/settings.test.ts`**

```ts
test('最近文件放在最前，去重，最多 10 项', () => {
  let s = DEFAULT_SETTINGS
  for (const n of Array.from({ length: 12 }, (_, i) => `D:\\${i}.md`)) s = addRecentDocument(s, n)
  s = addRecentDocument(s, 'D:\\5.md')
  expect(s.recentDocuments).toHaveLength(10)
  expect(s.recentDocuments[0]).toBe('D:\\5.md')
  expect(new Set(s.recentDocuments).size).toBe(10)
})
```

- [ ] **Step 2: 运行测试，确认失败**

Run: `npm run test`
Expected: FAIL，原因是 `settings` 模块不存在。

- [ ] **Step 3: 实现 `settings.ts`、IPC 注册和预加载接口**

- [ ] **Step 4: 运行测试，确认通过**

Run: `npm run test`
Expected: PASS

- [ ] **Step 5: 写失败的端到端测试 `tests/e2e/welcome.spec.ts`**

```ts
test('没有打开文档时显示欢迎页', async () => {
  const app = await launchApp()
  const page = await app.firstWindow()
  await expect(page.locator('#app')).toContainText('新建文档')
  await expect(page.locator('#app')).toContainText('打开文件')
  await app.close()
})

test('保存过的文件出现在最近列表，点击可以打开', async () => {
  const file = await copyFixture('table.md')
  const app = await launchApp()
  const page = await app.firstWindow()
  await page.evaluate((f) => window.hypora.updateSettings({ recentDocuments: [f] }), file)
  await page.keyboard.press('Control+R')
  await page.getByText('table.md').click()
  await expect(page).toHaveTitle('table - Hypora')
  await app.close()
})
```

- [ ] **Step 6: 运行端到端测试，确认失败**

Run: `npm run test:e2e`
Expected: FAIL。

- [ ] **Step 7: 实现欢迎页并接入最近文件**

`WelcomePage` 显示标题 `Hypora`、按钮“新建文档”“打开文件”，以及“最近打开”列表（每项显示不带扩展名的文件名）。没有打开文档（`state.kind === 'empty'`）时显示欢迎页代替编辑区。文档保存成功或打开成功后，调用 `updateSettings({ recentDocuments: addRecentDocument(current, filePath).recentDocuments })`。

- [ ] **Step 8: 运行全部测试，确认通过**

Run: `npm run test`，然后 `npm run test:e2e`
Expected: 全部 PASS

- [ ] **Step 9: 提交**

```bash
git add -A
git commit -m "feat: add welcome page with recent documents"
```

---

## 完成标准

- `npm run test` 和 `npm run test:e2e` 全部通过。
- 用 `npm run dev` 打开一份包含标题、列表、表格、代码块的真实笔记，修改并保存后，用其他编辑器打开显示正常。
- 不做修改直接保存，文件字节不变。
