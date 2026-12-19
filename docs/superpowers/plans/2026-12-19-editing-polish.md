# 第一批编辑体验优化实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**目标：** 实现已批准的编辑体验第一批优化：当前文档查找替换、`Ctrl+点击` 打开链接与导航加固、文件树自动展开并记忆、菜单边界夹取与溢出下拉细节、任务列表复选框。

**架构：** 纯算法与纯校验逻辑放在可单测的独立模块（`editor/find/match.ts`、`shared/links.ts`、`shared/vaultExpansion.ts`、`menu/clampMenuPosition.ts`、`shared/settings.ts`）；渲染进程交互通过 ProseMirror 插件、React 组件与 IPC 接入；主进程只做协议白名单与导航拦截。每个任务自带单测与 e2e。

**技术栈：** Electron + React + TypeScript + Milkdown（ProseMirror）+ Vitest + Playwright。

**设计文档：** `docs/superpowers/specs/2026-12-18-editing-polish-design.md`

## 全局约束

- 仅 UTF-8，保留 BOM；非 UTF-8 拒绝；“不动就不变”：未修改内容保存后字节不变。
- 唯一最终用户；不丢数据优先；界面中文；代码、注释、提交英文。
- 提交前缀 `feat:`/`fix:`/`test:`/`chore:`/`docs:`；不合并分支；推送 `origin/main` 已获授权。
- 未经用户允许不运行 `npm install`；本批不新增任何依赖。
- 中文输入法：`event.isComposing`/`keyCode === 229` 期间不拦截快捷键、不扰动组合输入。
- 顶部状态栏不显示文章名；干净时完全不占位；标签过多用 `N ▾` 下拉，禁止横向滚动条。
- 非目标不做：全库搜索、`Ctrl+P`、正则/全词/跨块匹配、源码模式查找、`#锚点`、文件增删改、标签拖拽、切标签保留撤销历史/光标。
- 所有新 UI 需可键盘操作，并沿用现有 CSS 变量支持浅色/深色主题。

## Review Focus

1. 查找词含正则元字符（`.*`、`(`、`\`）时必须按字面匹配，不能当正则或崩溃 → `tests/unit/find.test.ts` 的“正则元字符按字面匹配”用例（Task 1）。
2. 匹配跨不同格式文本节点（如半段加粗）时，替换后匹配外格式不变、替换文本为纯文本 → Task 1 位置映射用例 + `tests/e2e/find.spec.ts` 的跨格式替换用例（Task 2）。
3. 链接 href 含百分比编码、大小写混合协议（`JavaScript:`）、带 `?`/`#` 的相对路径 → `tests/unit/links.test.ts` 用例（Task 3）。
4. 菜单比可视区还大或靠近四角时必须留在 8px 边距内且完整可见 → `tests/unit/menuPosition.test.ts` 边界用例（Task 5）。
5. 嵌套/缩进任务项、普通列表与任务列表混排时，切换复选框不能改动其它行或丢失 `[ ]`/`[x]` → `tests/e2e/tasks.spec.ts` 的混排与字节 roundtrip 用例（Task 6）。

---

### Task 1: 查找匹配纯函数

**Files:**
- Create: `src/renderer/src/editor/find/match.ts`
- Test: `tests/unit/find.test.ts`

**Interfaces:**
- Produces:
  - `export type FindSegment = { text: string; startPos: number }`（`startPos` 为文本段第一个字符在 ProseMirror 文档中的位置）
  - `export type FindMatch = { segmentIndex: number; start: number; end: number; from: number; to: number }`（`start`/`end` 为段内偏移，`from`/`to` 为文档位置）
  - `export function findMatches(segments: readonly FindSegment[], query: string, caseSensitive: boolean): FindMatch[]`
  - `export function findAdjacentIndex(matches: readonly FindMatch[], preferredFrom: number): number`（优先取 `from >= preferredFrom` 的第一个，否则最后一个；空数组返回 `-1`）

- [ ] **Step 1: 写失败的单测**

```ts
// tests/unit/find.test.ts
import { expect, test } from 'vitest'
import { findAdjacentIndex, findMatches } from '../../src/renderer/src/editor/find/match'

const seg = (text: string, startPos = 10) => [{ text, startPos }]

test('中文与普通英文匹配，位置映射正确', () => {
  expect(findMatches(seg('你好世界 hello world'), '世界', true)).toEqual([
    { segmentIndex: 0, start: 2, end: 4, from: 12, to: 14 },
  ])
  expect(findMatches(seg('Hello hello'), 'hello', false)).toHaveLength(2)
  expect(findMatches(seg('Hello hello'), 'hello', true)).toHaveLength(1)
})

test('正则元字符按字面匹配', () => {
  expect(findMatches(seg('a.*b (x) \\'), '.*', true)).toEqual([
    { segmentIndex: 0, start: 1, end: 3, from: 11, to: 13 },
  ])
  expect(findMatches(seg('a.*b (x) \\'), '(', true)).toHaveLength(1)
  expect(findMatches(seg('a.*b (x) \\'), '\\', true)).toHaveLength(1)
})

test('空查询、无匹配、重复匹配不重叠', () => {
  expect(findMatches(seg('abc'), '', true)).toEqual([])
  expect(findMatches(seg('abc'), 'z', false)).toEqual([])
  expect(findMatches(seg('aaaa'), 'aa', true).map((m) => m.start)).toEqual([0, 2])
})

test('多个文本段之间不跨段匹配，段索引与位置正确', () => {
  const segments = [
    { text: 'foo', startPos: 5 },
    { text: 'bar', startPos: 20 },
  ]
  expect(findMatches(segments, 'foobar', true)).toEqual([])
  expect(findMatches(segments, 'bar', true)).toEqual([
    { segmentIndex: 1, start: 0, end: 3, from: 20, to: 23 },
  ])
})

test('findAdjacentIndex 保持相邻位置', () => {
  const matches = findMatches(seg('a a a'), 'a', true) // from 10, 12, 14
  expect(findAdjacentIndex(matches, 12)).toBe(1)
  expect(findAdjacentIndex(matches, 13)).toBe(2)
  expect(findAdjacentIndex(matches, 99)).toBe(2)
  expect(findAdjacentIndex([], 0)).toBe(-1)
})
```

- [ ] **Step 2: 运行确认失败**

Run: `npx vitest run tests/unit/find.test.ts`
Expected: FAIL，模块 `find/match` 不存在。

- [ ] **Step 3: 实现 `findMatches` 与 `findAdjacentIndex`**

- `findMatches`：`query` 为空直接返回 `[]`；对每段文本，非大小写敏感时同时 `toLowerCase()`；用 `indexOf` 循环查找，命中后 `end = start + query.length`，推进位置为 `end`（至少前进 1，避免空查询死循环）；`from = startPos + start`，`to = startPos + end`。
- `findAdjacentIndex`：遍历找第一个 `match.from >= preferredFrom` 的索引；没有则返回 `matches.length - 1`；空数组返回 `-1`。

- [ ] **Step 4: 运行确认通过**

Run: `npx vitest run tests/unit/find.test.ts`
Expected: PASS（5 个用例）。

- [ ] **Step 5: 提交**

```powershell
git add tests/unit/find.test.ts src/renderer/src/editor/find/match.ts
git commit -m "feat: add pure find matching helpers"
```

---

### Task 2: 查找替换插件、查找条与菜单快捷键

**Files:**
- Create: `src/renderer/src/editor/find/plugin.ts`
- Create: `src/renderer/src/find/FindBar.tsx`、`src/renderer/src/find/find.css`
- Modify: `src/renderer/src/editor/MarkdownEditor.tsx`（导入、`MarkdownEditorHandle`、`.use(createFindPlugin())`、链接见 Task 3）
- Modify: `src/renderer/src/editor/index.css`（查找高亮样式 + `.editor-area` 由 App 内联定位）
- Modify: `src/renderer/src/App.tsx`（`editorAreaStyle.position: 'relative'`、查找状态、挂载 `FindBar`）
- Modify: `src/renderer/src/useDocument.ts`（`runMenuAction` 处理 `find`/`replace`，暴露 `openFind` 信号或回调；源码模式忽略）
- Modify: `src/main/menu.ts`（新增“编辑”菜单：role `undo/redo/cut/copy/paste/selectAll` + 查找/替换）
- Modify: `src/shared/ipc.ts`（`MenuAction` 增加 `'find' | 'replace'`）
- Modify: `src/preload/index.ts`（`menuActionForKey`：`f -> 'find'`、`h -> 'replace'`，仍受 `isComposing`/`repeat` 保护）
- Test: `tests/e2e/find.spec.ts`

**Interfaces:**
- Produces（`editor/find/plugin.ts`）：
  - `export type FindStatus = { total: number; current: number }`（`current` 为 0 起始索引，无匹配为 `-1`）
  - `export function createFindPlugin()` 返回 `$prose` 插件
  - `export function setFindQuery(view: EditorView, query: string, caseSensitive: boolean): FindStatus`
  - `export function stepFind(view: EditorView, direction: 'next' | 'prev'): FindStatus`
  - `export function clearFind(view: EditorView): void`
  - `export function replaceCurrentMatch(view: EditorView, replacement: string): FindStatus`
  - `export function replaceAllMatches(view: EditorView, replacement: string): FindStatus`
  - 插件收集文本段：对每个 `node.isTextblock`，遍历直接子节点；`node.isText` 连续累积为一个 `FindSegment`（`startPos = 父内容起始位置 + 子节点偏移`），遇到非文本行内节点（图片、行内数学等）或块结束就切段；`return false` 不再深入 textblock。
  - 状态：`{ active: boolean; query: string; caseSensitive: boolean; matches: FindMatch[]; current: number }`；`docChanged` 或设置 query/case 时用 `findMatches` 重算；`current` 用「旧当前匹配的 `from`」作为 `preferredFrom` 调 `findAdjacentIndex`；`docChanged` 若来自替换 meta 则用 meta 的 `preferredFrom`。
  - Decoration：所有匹配 `Decoration.inline(from, to, { class: 'hypora-find-match' })`，当前匹配追加 `{ class: 'hypora-find-match hypora-find-current' }`；查询/活动状态变化后由命令函数调 `view.dom.querySelector('.hypora-find-current')?.scrollIntoView({ block: 'center' })`。
  - `replaceCurrentMatch`：无匹配返回当前状态；`tr.replaceWith(from, to, replacement === '' ? [] : schema.text(replacement))`（纯文本、不继承格式）；meta `{ type: 'replaced', preferredFrom: match.from + replacement.length }`；`dispatch` 后滚动。
  - `replaceAllMatches`：按 `matches` 倒序对同一个 `tr` 逐个替换，单次 `dispatch`（不带 `addToHistory: false`，因此一次 `Ctrl+Z` 全撤销），返回替换后状态。
  - 查询/大小写变化、清空、匹配计数变化都不得 dispatch 文档事务（不得让文档变脏）。
- Produces（`MarkdownEditorHandle` 新增）：
  - `setFindQuery(query: string, caseSensitive: boolean): FindStatus`
  - `stepFind(direction: 'next' | 'prev'): FindStatus`
  - `clearFind(): void`
  - `focus(): void`（`view.focus()`）
  - `replaceCurrentMatch(replacement: string): FindStatus`
  - `replaceAllMatches(replacement: string): FindStatus`
  - 编辑器未创建时返回 `{ total: 0, current: -1 }`。
- Produces（`FindBar` props）：
  - `{ replaceMode: boolean; query: string; caseSensitive: boolean; status: FindStatus; onQueryChange(query: string, caseSensitive: boolean): void; onStep(direction: 'next' | 'prev'): void; onReplace(replacement: string): void; onReplaceAll(replacement: string): void; onClose(): void }`
  - 结构：`<div className="find-bar" role="search">`，查找输入 `aria-label="查找"`、计数 `.find-count` 显示 `status.total === 0 ? '无匹配' : \`${status.current + 1} / ${status.total}\``、按钮 `上一个`、`下一个`、`Aa`（`aria-pressed={caseSensitive}`，title `区分大小写`）、`关闭`（`aria-label="关闭查找"`）；`replaceMode` 时第二行：替换输入 `aria-label="替换为"`、按钮 `替换`（`.find-replace-one`）、`全部替换`（`.find-replace-all`）。
  - 按键：输入框 `Enter` → `onStep('next')`（`Shift+Enter` → `'prev'`），`Escape` → `onClose()`，全部 `preventDefault()` + `stopPropagation()`；`replaceMode` 挂载/切换为 true 时聚焦替换输入，否则聚焦查找输入；关闭按钮点击后焦点由 App 交还编辑器。
  - 输入变化即时触发 `onQueryChange`；`onReplace` 用替换输入当前值。
- App 集成：
  - `useDocument` 新增 `findRequest: { replace: boolean; seq: number } | null` 状态与 `requestFind(replace: boolean)`：`runMenuAction` 收到 `find` → `requestFind(false)`、`replace` → `requestFind(true)`；`sourceModeRef.current` 为 true 或没有当前标签时 `requestFind` 直接 return，不更新状态。每次请求 `seq` 自增，`UseDocument` 暴露 `findRequest`。
  - App 用 `useEffect` 监听 `doc.findRequest?.seq`，变化且 `!doc.sourceMode && activeTab !== null` 时打开查找条并设置 `replace = findRequest.replace`（已打开且点“查找”时仍把 `replace` 设为 false，“替换”设为 true）。
  - `findState: { open: boolean; replace: boolean; query: string; caseSensitive: boolean; status: FindStatus }`，初始关闭。
  - 关闭查找条：`editorRef.current?.clearFind()`、`editorRef.current?.focus()`、重置状态。
  - 切标签（`activeTab?.id` 变化）、切源码模式（`doc.sourceMode`）、关闭最后一个标签时：若查找条打开则 `editorRef.current?.clearFind()` 并关闭状态，不抢焦点。
  - 菜单/快捷键 `find` 打开且 `replace=false`；`replace` 打开且 `replace=true`（已打开时切到替换行）；`sourceMode` 或无当前标签时忽略。
  - `onQueryChange`：保存 query/case，调用 `editorRef.current?.setFindQuery` 得 status；若编辑器未就绪 status 为 `{ total: 0, current: -1 }`。
  - `onStep`/`onReplace`/`onReplaceAll` 调用对应 handle 方法更新 status。
  - 关闭查找条：`editorRef.current?.clearFind()`、`editorRef.current?.focus()`、重置状态。
  - 切标签（`activeTab?.id` 变化）、切源码模式（`doc.sourceMode`）、关闭最后一个标签时：若查找条打开则 `clearFind()` 并关闭状态，不抢焦点。
  - `editorRef.current` 就绪后若查找条已打开，重新 `setFindQuery(query, caseSensitive)`（防止打开时编辑器还在创建）。
- 样式：`.find-bar` 绝对定位在当前编辑区右上角（`top: 8px; right: 16px; z-index: 20`），白/深色背景、边框、圆角、阴影使用现有 CSS 变量；`.hypora-find-match { background: var(--hypora-find-bg); }`、`.hypora-find-current { background: var(--hypora-find-current-bg); outline: 1px solid var(--hypora-find-current-border); }`，在 `:root` 与 `[data-theme='dark']` 定义变量。

- [ ] **Step 1: 写 e2e 测试（先失败）**

`tests/e2e/find.spec.ts`（使用 `copyFixture`/`launchApp`/`tmpDir`）：
1. `Ctrl+F 高亮匹配、显示计数、Enter/Shift+Enter 跳转、Esc 清除且不脏`：打开含 `alpha Alpha alpha 中文中文` 的临时 md；`page.keyboard.press('Control+F')` 后 `.find-bar` 可见、`input[aria-label="查找"]` 聚焦；输入 `alpha` 断言 `.find-count` 为 `1 / 3`、`.hypora-find-match` 数为 3、`.hypora-find-current` 数为 1；按 `Enter` 计数 `2 / 3`，按 `Shift+Enter` 回 `1 / 3`；点 `Aa` 后计数 `1 / 2`（或按实际剩余匹配断言 `total` 为 2）；按 `Escape` 后 `.find-bar` 数为 0、`.hypora-find-match` 数为 0、标题仍为 `note - Hypora`（无 `*` 脏标记）、文件内容字节不变。
2. `Ctrl+H 替换当前、全部替换可一次撤销`：内容 `foo foo foo`；`Control+H` 打开且替换输入聚焦；查找 `foo`，替换输入 `bar`，点 `.find-replace-one` 后 ProseMirror 文本为 `bar foo foo`、计数更新、标题带 `*`；撤销（`Control+Z`）恢复 `foo foo foo`（撤销一次回退单次替换）；重新打开替换，点 `.find-replace-all` 后文本为 `bar bar bar`，一次 `Control+Z` 恢复 `foo foo foo`。
3. `跨格式匹配替换保持匹配外格式`：内容 `**粗体**普通`，查找 `体普`，替换 `X`，全部替换后保存，读文件断言包含 `**粗` 与 `X` 与 `通`，且不出现 `体普`；匹配外的 `**` 仍在。
4. `切换标签、源码模式与关闭标签清除查找`：两个文件；打开查找后点另一个标签，`.find-bar` 数 0 且 `.hypora-find-match` 数 0；`Control+/` 进源码模式后按 `Control+F` 不出现 `.find-bar`、无报错；回所见即所得重新打开查找再 `Control+W` 关闭标签后 `.find-bar` 数 0。
5. `编辑菜单里有查找与替换`：通过 `app.evaluate` 在 `Menu.getApplicationMenu()` 的 `编辑` 子菜单找 `查找`、`替换` 并 `item.click()`，断言 `.find-bar` 出现及对应替换行出现。

- [ ] **Step 2: 运行确认失败**

Run: `npm run build; npx playwright test tests/e2e/find.spec.ts`
Expected: FAIL（`.find-bar` 不存在；构建若因新 IPC 类型先补齐）。

- [ ] **Step 3: 实现插件、FindBar、菜单与 App/useDocument 集成**

按上述 Interfaces 实现。`useDocument` 通过 `findRequest`/`requestFind` 转发菜单动作，源码模式直接忽略；所有查询操作不修改文档。

- [ ] **Step 4: 运行单元与目标 e2e**

Run: `npx vitest run tests/unit/find.test.ts`，然后 `npm run build; npx playwright test tests/e2e/find.spec.ts`
Expected: 全部 PASS，5 个 e2e 通过。

- [ ] **Step 5: 提交**

```powershell
git add src/renderer/src/editor/find src/renderer/src/find src/renderer/src/editor/MarkdownEditor.tsx src/renderer/src/editor/index.css src/renderer/src/App.tsx src/renderer/src/useDocument.ts src/main/menu.ts src/shared/ipc.ts src/preload/index.ts tests/e2e/find.spec.ts
git commit -m "feat: add in-document find and replace"
```

---

### Task 3: 链接分类、`Ctrl+点击` 打开与导航加固

**Files:**
- Create: `src/shared/links.ts`
- Create: `src/main/links.ts`（`registerLinkIpc()`、`hardenWindowNavigation(win, allowedUrl)`）
- Modify: `src/shared/ipc.ts`（`IPC.openExternal: 'shell:open-external'`）
- Modify: `src/preload/index.ts`、`src/renderer/src/env.d.ts`（`openExternal(url: string): Promise<boolean>`）
- Modify: `src/main/index.ts`（注册 IPC、调用 `hardenWindowNavigation`）
- Modify: `src/renderer/src/editor/MarkdownEditor.tsx`（`onOpenLink` prop + root click 捕获监听）
- Modify: `src/renderer/src/useDocument.ts`（`openLink(target)`）、`src/renderer/src/App.tsx`（传 `onOpenLink`）
- Test: `tests/unit/links.test.ts`、`tests/e2e/links.spec.ts`

**Interfaces:**
- Produces（`src/shared/links.ts`）：
  - `export type LinkTarget = { kind: 'external'; url: string } | { kind: 'markdown'; filePath: string } | { kind: 'unsupported' }`
  - `export function isAllowedExternalUrl(url: string): boolean`（仅 `http:`、`https:`、`mailto:`，协议大小写不敏感，必须能 `new URL` 解析）
  - `export function classifyLink(rawHref: string, documentPath: string | null): LinkTarget`
    - `trim()` 后为空 → `unsupported`；
    - 以 `^[a-zA-Z][a-zA-Z0-9+.-]*:` 开头：`http/https/mailto` → `{ kind:'external', url }`，其它协议（`file:`、`javascript:`、`data:` 等，大小写不敏感）→ `unsupported`；
    - 以 `#` 或 `/` 开头 → `unsupported`；
    - `decodeURIComponent`（失败则 `unsupported`）；解码后含 `?` 或 `#` → `unsupported`；不以 `.md`（大小写不敏感）结尾 → `unsupported`；`documentPath === null` → `unsupported`；
    - 相对当前文件目录解析：目录取 `documentPath` 最后一个 `/` 或 `\` 之前的部分；段按 `/` 与 `\` 拆分，`.` 忽略、`..` 弹出一级（越过盘符/根则 `unsupported`）；输出沿用 `documentPath` 含 `\` 则 `\` 连接、否则 `/` 连接；返回 `{ kind:'markdown', filePath }`。
- `registerLinkIpc()`：`ipcMain.handle(IPC.openExternal, async (_e, url: unknown) => { if (typeof url !== 'string' || !isAllowedExternalUrl(url)) return false; try { await shell.openExternal(url); return true } catch { return false } })`。
- `hardenWindowNavigation(win, allowedUrl)`：
  - 允许的应用地址：`process.env['ELECTRON_RENDERER_URL']` 存在时允许同 origin；否则 `pathToFileURL(join(__dirname, '../renderer/index.html')).href` 去掉 hash 比较。
  - `win.webContents.on('will-navigate', (event, url) => { if (!isAllowedAppUrl(url, allowedUrl)) event.preventDefault() })`
  - `win.webContents.setWindowOpenHandler(({ url }) => { if (isAllowedExternalUrl(url)) void shell.openExternal(url); return { action: 'deny' } })`
- `MarkdownEditorProps` 新增 `onOpenLink: (target: LinkTarget) => void`（用 ref 存最新回调，不进创建依赖）。
- 编辑器 root 上 `click` capture 监听：`(event.target as Element | null)?.closest('a[href]')`，若无 `event.ctrlKey || event.metaKey` 则直接返回（普通点击仍由 ProseMirror 放光标）；有则 `event.preventDefault(); event.stopPropagation()`，`const href = anchor.getAttribute('href') ?? ''`，调用 `onOpenLink(classifyLink(href, documentPathRef.current))`。
- `useDocument.openLink(target)`：
  - `external`：`void window.hypora.openExternal(target.url).then((ok) => { if (!ok) showNotice('无法打开该链接') }).catch(...)`；
  - `markdown`：调用 `openPath(target.filePath)`（文件不存在走现有 `openError`）；
  - `unsupported`：`showNotice('仅支持打开 http、https、mailto 链接或相对路径的 Markdown 文件')`。
- `UseDocument` 暴露 `openLink: (target: LinkTarget) => void`。

- [ ] **Step 1: 写失败的单测**

```ts
// tests/unit/links.test.ts
import { expect, test } from 'vitest'
import { classifyLink, isAllowedExternalUrl } from '../../src/shared/links'

test('允许的外部协议大小写不敏感，其余拒绝', () => {
  expect(isAllowedExternalUrl('https://example.com/a?b=1')).toBe(true)
  expect(isAllowedExternalUrl('HTTP://example.com')).toBe(true)
  expect(isAllowedExternalUrl('mailto:a@b.com')).toBe(true)
  for (const bad of ['javascript:alert(1)', 'JavaScript:alert(1)', 'file:///C:/x', 'data:text/html,x', 'ftp://x', 'not a url']) {
    expect(isAllowedExternalUrl(bad)).toBe(false)
  }
})

test('外链分类与不支持的协议/锚点', () => {
  expect(classifyLink('https://example.com', 'D:\\n\\a.md')).toEqual({ kind: 'external', url: 'https://example.com' })
  expect(classifyLink('mailto:x@y.com', null)).toEqual({ kind: 'external', url: 'mailto:x@y.com' })
  expect(classifyLink('javascript:alert(1)', 'D:\\n\\a.md')).toEqual({ kind: 'unsupported' })
  expect(classifyLink('#标题', 'D:\\n\\a.md')).toEqual({ kind: 'unsupported' })
  expect(classifyLink('/abs/a.md', 'D:\\n\\a.md')).toEqual({ kind: 'unsupported' })
  expect(classifyLink('a.txt', 'D:\\n\\a.md')).toEqual({ kind: 'unsupported' })
  expect(classifyLink('a.md?x=1', 'D:\\n\\a.md')).toEqual({ kind: 'unsupported' })
  expect(classifyLink('a.md#s', 'D:\\n\\a.md')).toEqual({ kind: 'unsupported' })
  expect(classifyLink('a.md', null)).toEqual({ kind: 'unsupported' })
  expect(classifyLink('', 'D:\\n\\a.md')).toEqual({ kind: 'unsupported' })
  expect(classifyLink('%E0%A4%A.md', 'D:\\n\\a.md')).toEqual({ kind: 'unsupported' })
})

test('相对 Markdown 路径解析 Windows 与 POSIX', () => {
  expect(classifyLink('./a.md', 'D:\\notes\\doc.md')).toEqual({ kind: 'markdown', filePath: 'D:\\notes\\a.md' })
  expect(classifyLink('../目录/b%20c.MD', 'D:\\notes\\sub\\doc.md')).toEqual({
    kind: 'markdown',
    filePath: 'D:\\notes\\目录\\b c.MD',
  })
  expect(classifyLink('a/b.md', '/home/u/doc.md')).toEqual({ kind: 'markdown', filePath: '/home/u/a/b.md' })
  expect(classifyLink('../../../x.md', 'D:\\notes\\doc.md')).toEqual({ kind: 'unsupported' })
})
```

- [ ] **Step 2: 运行确认失败**

Run: `npx vitest run tests/unit/links.test.ts`
Expected: FAIL，`shared/links` 不存在。

- [ ] **Step 3: 实现 `src/shared/links.ts` 并使单测通过**

Run: `npx vitest run tests/unit/links.test.ts`
Expected: PASS（3 个用例）。

- [ ] **Step 4: 写失败的 e2e**

`tests/e2e/links.spec.ts`：临时目录写入 `note.md`（含 `[外链](https://example.com/path)`、`[邮件](mailto:a@b.com)`、`[坏](javascript:alert(1))`、`[缺](missing.md)`、`[目标](./子/目标.md)` 与一个普通 `[纯](./子/目标.md)` 链接）与 `子/目标.md`（内容 `# 目标`），打开 `note.md`，并在 `app.evaluate` 里把 `shell.openExternal` 替换为记录到 `globalThis.__opened` 的假函数。
1. `Ctrl+点击外链与 mailto 调用 shell.openExternal，不导航应用`：按住 Control 点击外链 → `__opened` 为 `['https://example.com/path']`；点击邮件 → 追加 `'mailto:a@b.com'`；`page.evaluate(() => window.open('https://example.com'))` 返回被拒且 `__opened` 追加该地址、应用窗口数量仍 1；`page.evaluate(() => { location.href = 'https://example.com' })` 后等待 300ms，`page.url()` 仍是原应用地址、编辑器仍可见。
2. `Ctrl+点击非法协议不调用且给出提示`：Control+点击 `javascript:` 链接 → `__opened` 不变，`.status-notice` 含 `仅支持打开`，窗口仍 1 个、页面未导航。
3. `Ctrl+点击相对 md 在新标签打开，缺失文件报错`：Control+点击 `./子/目标.md` → 标签数 2、标题 `目标 - Hypora`；回到 `note` 标签，Control+点击 `missing.md` → `.open-error` 可见且含 `无法打开`（或 `不存在`），标签数仍 2。
4. `普通点击不触发打开`：回到 `note` 标签，不加修饰键点击任一链接 → `__opened` 不再增加、标签数不变、页面无导航；点击后可在编辑器继续输入。

Run: `npm run build; npx playwright test tests/e2e/links.spec.ts`
Expected: FAIL。

- [ ] **Step 5: 实现 IPC、主进程加固与编辑器点击处理**

按 Interfaces 实现 `src/main/links.ts`、`src/main/index.ts`（创建窗口后调用 `hardenWindowNavigation(mainWindow, process.env['ELECTRON_RENDERER_URL'] ?? pathToFileURL(join(__dirname, '../renderer/index.html')).href)`）、preload/env 类型、`MarkdownEditor` 监听、`useDocument.openLink` 与 App 传参。`allowedUrl` 为 dev URL 时比较 origin，为 file URL 时比较去掉 hash 的完整 URL。

- [ ] **Step 6: 运行单测、构建与目标 e2e**

Run: `npx vitest run tests/unit/links.test.ts; npm run build; npx playwright test tests/e2e/links.spec.ts`
Expected: 全部 PASS。

- [ ] **Step 7: 提交**

```powershell
git add src/shared/links.ts src/main/links.ts src/main/index.ts src/shared/ipc.ts src/preload/index.ts src/renderer/src/env.d.ts src/renderer/src/editor/MarkdownEditor.tsx src/renderer/src/useDocument.ts src/renderer/src/App.tsx tests/unit/links.test.ts tests/e2e/links.spec.ts
git commit -m "feat: open links with ctrl-click and harden navigation"
```

---

### Task 4: 文件树自动展开与展开记忆

**Files:**
- Create: `src/shared/vaultExpansion.ts`、`tests/unit/vaultExpansion.test.ts`
- Modify: `src/shared/settings.ts`、`tests/unit/settings.test.ts`
- Modify: `src/renderer/src/useDocument.ts`、`src/renderer/src/App.tsx`、`src/renderer/src/vault/VaultTree.tsx`
- Test: `tests/e2e/vault.spec.ts`（追加用例）

**Interfaces:**
- Produces（`src/shared/vaultExpansion.ts`）：
  - `export function ancestorDirsOf(filePath: string, folderPath: string): string[]`：统一 `/` 分隔并在 Windows 路径下大小写不敏感地判断前缀；文件不在库内或直接位于库根 → `[]`；否则返回从顶层到直接父目录的相对目录数组，如库 `D:\vault`、文件 `D:\vault\a\b\c.md` → `['a', 'a/b']`；防止 `D:\vault2\x.md` 误判为 `D:\vault` 内。目录分隔符重复/末尾斜杠需容错。
- Settings（`src/shared/settings.ts`）：
  - `Settings` 增加 `vaultExpandedByFolder: Record<string, string[]>`；`DEFAULT_SETTINGS.vaultExpandedByFolder = {}`。
  - `export function normalizeVaultExpanded(value: unknown): Record<string, string[]> | null`：非普通对象（null、数组、原始值）返回 `null`；遍历键值，值为字符串数组的键保留并去重（保持首次出现顺序），非法键值忽略；返回新对象/新数组。
  - `mergeSettings`：`merged.vaultExpandedByFolder` 从 `base` 深拷贝；若 patch 含该字段且 `normalizeVaultExpanded` 非 `null` 则替换；否则保留 base。
- `useDocument`：
  - 状态 `vaultExpandedByFolder`（初始 `{}`），`ensureSettingsLoaded` 时同步；设置加载后 `settingsRef.current` 同步。
  - `setVaultExpanded(folderPath: string, dirs: string[]): void`：立即更新 `settingsRef.current.vaultExpandedByFolder` 与 state（新对象），再 `ensureSettingsLoaded().then(() => window.hypora.updateSettings({ vaultExpandedByFolder: next }))`，成功用返回设置同步，失败仅 `console.error('[Hypora] 保存文件树展开状态失败', error)` 不阻断界面；注意不要在 `updateSettings` 前等待导致界面折叠延迟。
  - 暴露 `vaultExpandedByFolder` 与 `setVaultExpanded`。
- `VaultTreeProps` 改为（替换内部 `expanded` state）：
  - `tree: VaultEntry[]`
  - `folderPath: string`
  - `currentPath: string | null`
  - `expandedDirs: string[]`
  - `onExpandedChange: (dirs: string[]) => void`
  - `onOpen`、`onOpenInCurrent`、`onReveal` 保持不变。
  - 内部 `expanded = new Set(expandedDirs)`；`toggle(dirPath)` 计算新数组（切换顺序保持稳定或按插入，去重）调用 `onExpandedChange`。
  - 自动展开 `useEffect` 依赖 `[currentPath, tree, folderPath, onExpandedChange]`（不依赖 `expandedDirs`，用 ref 读最新值）：`currentPath !== null` 时 `ancestors = ancestorDirsOf(currentPath, folderPath)`，将缺失项追加到当前展开集合后调用 `onExpandedChange`（一次）。手动折叠只改变 `expandedDirs`，不触发该 effect；切标签/打开文件/文件树刷新（`tree` 新引用）时触发。

- [ ] **Step 1: 写失败的单测**

```ts
// tests/unit/vaultExpansion.test.ts
import { expect, test } from 'vitest'
import { ancestorDirsOf } from '../../src/shared/vaultExpansion'

test('返回从顶层到父目录的祖先，/ 分隔', () => {
  expect(ancestorDirsOf('D:\\vault\\a\\b\\c.md', 'D:\\vault')).toEqual(['a', 'a/b'])
  expect(ancestorDirsOf('D:\\vault\\note.md', 'D:\\vault')).toEqual([])
  expect(ancestorDirsOf('/home/u/vault/x/y/z.md', '/home/u/vault/')).toEqual(['x', 'x/y'])
})

test('库外文件与相似前缀不展开', () => {
  expect(ancestorDirsOf('D:\\vault2\\x.md', 'D:\\vault')).toEqual([])
  expect(ancestorDirsOf('E:\\other\\a\\x.md', 'D:\\vault')).toEqual([])
  expect(ancestorDirsOf('D:\\Vault\\A\\x.md', 'd:\\vault')).toEqual(['A'])
})
```

`tests/unit/settings.test.ts` 追加：
```ts
test('vaultExpandedByFolder 默认空对象，校验字符串数组并去重', () => {
  expect(DEFAULT_SETTINGS.vaultExpandedByFolder).toEqual({})
  const base = DEFAULT_SETTINGS
  expect(mergeSettings(base, { vaultExpandedByFolder: { 'D:\\vault': ['a', 'a/b', 'a'] } }).vaultExpandedByFolder).toEqual({
    'D:\\vault': ['a', 'a/b'],
  })
  expect(mergeSettings(base, { vaultExpandedByFolder: { 'D:\\vault': 'a' } }).vaultExpandedByFolder).toEqual({})
  expect(mergeSettings(base, { vaultExpandedByFolder: { 'D:\\vault': ['a', 1] } }).vaultExpandedByFolder).toEqual({})
  expect(mergeSettings(base, { vaultExpandedByFolder: [] }).vaultExpandedByFolder).toEqual({})
  expect(mergeSettings(base, { vaultExpandedByFolder: null }).vaultExpandedByFolder).toEqual({})
  const custom = { ...base, vaultExpandedByFolder: { 'D:\\vault': ['a'] } }
  const merged = mergeSettings(custom, null)
  expect(merged.vaultExpandedByFolder).toEqual(custom.vaultExpandedByFolder)
  expect(merged.vaultExpandedByFolder['D:\\vault']).not.toBe(custom.vaultExpandedByFolder['D:\\vault'])
  expect(normalizeVaultExpanded({ x: ['b', 'b'], y: ['ok'], z: [2] })).toEqual({ x: ['b'], y: ['ok'] })
})
```
（从 `settings.ts` 额外导入 `normalizeVaultExpanded`。）

- [ ] **Step 2: 运行确认失败**

Run: `npx vitest run tests/unit/vaultExpansion.test.ts tests/unit/settings.test.ts`
Expected: FAIL。

- [ ] **Step 3: 实现纯函数与设置合并，运行单测通过**

Run: `npx vitest run tests/unit/vaultExpansion.test.ts tests/unit/settings.test.ts`
Expected: PASS。

- [ ] **Step 4: 写失败的 e2e（追加 `tests/e2e/vault.spec.ts`）**

1. `打开子目录深层文件后，文件树自动展开祖先且切换标签保持正确`：用 `copyFixtureDir('vault')` 后 `fs.mkdir(path.join(dir, '子目录', '深层'), { recursive: true })` 写入 `笔记三.md`（内容 `# 笔记三`），打开文件夹后断言 `子目录` 默认折叠（`aria-expanded="false"`）且 `笔记三.md` 不可见；手动逐级展开点击 `笔记三.md` 打开它；再点击 `笔记一.md` 打开新标签（此时 `笔记三.md` 标签仍在后台），断言 `子目录`、`深层` 祖先目录保持/变为展开且 `笔记三.md` 可见；切回 `笔记三` 标签同样可见。
2. `手动折叠含当前文件的目录不会被强行展开`：当前打开 `笔记三.md`，点击 `深层` 折叠（`aria-expanded="false"`），等待 300ms 仍为折叠且 `笔记三.md` 不可见；切到另一个标签再切回（或重新打开该文件）后自动重新展开。另断言手动展开一个无关目录后，折叠状态不会被自动展开覆盖。
3. `展开状态写入设置并在重启后恢复`：用 `launchAppWithUserData(userData)` 打开 fixture 库，展开 `子目录`（不打开文件），等待 `page.evaluate(() => window.hypora.getSettings())` 中 `vaultExpandedByFolder[dir]` 包含 `'子目录'`；`app.close()` 后用同一 `userData` 再启动，等待文件树显示并断言 `子目录` 的 `aria-expanded="true"` 且子文件可见。清理目录前设置只保留该库键。
4. `设置写入失败时不阻断展开`：在 `page.evaluate` 里移除并替换 `settings:update` handler 返回 reject（或抛错），点击折叠/展开仍立即改变界面 `aria-expanded`，不崩溃。

Run: `npm run build; npx playwright test tests/e2e/vault.spec.ts`
Expected: 新用例 FAIL。

- [ ] **Step 5: 接入 useDocument / App / VaultTree**

按 Interfaces 实现；App 传入 `folderPath={doc.vault.folderPath}`、`expandedDirs={doc.vaultExpandedByFolder[doc.vault.folderPath] ?? []}`、`onExpandedChange={(dirs) => doc.setVaultExpanded(doc.vault.folderPath, dirs)}`。注意 `ensureSettingsLoaded` 的 `setVaultExpandedByFolder(settings.vaultExpandedByFolder)` 与其它设置字段一致；非当前库的展开数据不得丢失。

- [ ] **Step 6: 运行单测与目标 e2e**

Run: `npx vitest run tests/unit/vaultExpansion.test.ts tests/unit/settings.test.ts; npm run build; npx playwright test tests/e2e/vault.spec.ts`
Expected: PASS。

- [ ] **Step 7: 提交**

```powershell
git add src/shared/vaultExpansion.ts src/shared/settings.ts src/renderer/src/useDocument.ts src/renderer/src/App.tsx src/renderer/src/vault/VaultTree.tsx tests/unit/vaultExpansion.test.ts tests/unit/settings.test.ts tests/e2e/vault.spec.ts
git commit -m "feat: auto-expand and remember vault tree folders"
```

---

### Task 5: 菜单边界夹取与溢出下拉交互

**Files:**
- Create: `src/renderer/src/menu/clampMenuPosition.ts`、`src/renderer/src/menu/useMenuPosition.ts`
- Test: `tests/unit/menuPosition.test.ts`
- Modify: `src/renderer/src/tabs/TabBar.tsx`、`src/renderer/src/tabs/tabs.css`
- Modify: `src/renderer/src/vault/VaultTree.tsx`（菜单定位改用 hook）
- Test: `tests/e2e/tabs.spec.ts`、`tests/e2e/vault.spec.ts`（追加用例）

**Interfaces:**
- Produces（`clampMenuPosition.ts`）：
  - `export type MenuPositionInput = { x: number; y: number; menuWidth: number; menuHeight: number; viewportWidth: number; viewportHeight: number; margin?: number }`
  - `export function clampMenuPosition(input: MenuPositionInput): { left: number; top: number }`：`margin` 默认 `8`；`left = min(max(x, margin), max(margin, viewportWidth - margin - menuWidth))`；`top` 同理；当菜单大于可用空间时贴 `margin`。
- Produces（`useMenuPosition.ts`）：
  - `export function useMenuPosition(anchor: { x: number; y: number } | null): { ref: RefObject<HTMLDivElement | null>; style: CSSProperties }`
  - 首次渲染菜单用 `visibility: hidden; position: fixed; left: 0; top: 0`；`useLayoutEffect` 中若 `anchor` 与 `ref.current` 存在，读 `getBoundingClientRect()` 得宽高，用 `clampMenuPosition({ ...anchor, menuWidth, menuHeight, viewportWidth: window.innerWidth, viewportHeight: window.innerHeight })` 计算，更新 state 后设置 `visibility: visible`；状态值相同不重复 set。`anchor === null` 时重置为隐藏状态。菜单内容变化（如溢出项减少）时布局 effect 会重新量高。
- `TabBar` 改动：
  - 溢出按钮点击：若已开则关闭；否则 `setMenu(null)`、设置锚点 `{ x: rect.right - 220, y: rect.bottom + 2 }`（左侧期望位置保持原右对齐意图，水平夹取由纯函数完成）、`setOverflowOpen(true)`。
  - 溢出菜单用 `useMenuPosition(overflowOpen ? overflowAnchor : null)`；移除旧的 `overflowPosition` state 与手算 `Math.max(8, ...)`。
  - 溢出项结构：外层 `<div className="tab-overflow-item-row" role="none">`，内含 `<button type="button" role="menuitem" className="tab-overflow-item">`（标题 `.tab-overflow-item-title` + 可选 `.tab-overflow-item-dirty`，点击关闭下拉并 `onActivate(tab.id)`）和 `<button type="button" className="tab-overflow-close" aria-label="关闭标签页" title="关闭标签页">×</button>`（`onClick` 停止冒泡并 `onClose(tab.id)`，**不激活**该标签；关闭当前激活的脏标签仍走 `onClose` 现有确认/保存流程；下拉保持打开直到没有溢出项或用户关闭）。
  - 打开后焦点到第一项（`useEffect` 在 `overflowOpen` 变 true 且菜单挂载后 `querySelector<HTMLButtonElement>('.tab-overflow-menu button')?.focus()`）。
  - 菜单 `onKeyDown`：`ArrowDown`/`ArrowUp`/`Home`/`End` 在菜单内所有 `button` 间移动焦点并 `preventDefault()`（循环）；`Escape` 关闭并把焦点还给 `overflowButtonRef.current`；`Enter`/空格不拦截（原生按钮触发）。
  - 窗口 `Escape` 监听（现有）关闭时也把焦点还给溢出按钮；点击外部、窗口 resize 关闭行为保持。
  - 标签右键 `onContextMenu`：同时 `setOverflowOpen(false)`，有 `filePath` 时 `setMenu({ filePath, x: event.clientX, y: event.clientY })`；点击溢出按钮打开时 `setMenu(null)`，实现互斥。
  - 标签右键菜单 `.tab-menu` 用 `useMenuPosition(menu)`，`style={style}`；VaultTree 的 `.vault-menu` 同样改为 `useMenuPosition(menu)`。
  - `tabs.css`：`.tab-overflow-item-row { display: flex; align-items: stretch; }`，`.tab-overflow-item { flex: 1; min-width: 0; }`，`.tab-overflow-close` 独立按钮样式（hover 背景、危险色可选），深色主题沿用 CSS 变量；确保 `.tab-overflow-item-title` 仍省略号截断。
- VaultTree：现有 `openContextMenu` 设置 `menu` 坐标；仅替换渲染时的定位方式，不改右键行为。

- [ ] **Step 1: 写失败的单测**

```ts
// tests/unit/menuPosition.test.ts
import { expect, test } from 'vitest'
import { clampMenuPosition } from '../../src/renderer/src/menu/clampMenuPosition'

const base = { menuWidth: 160, menuHeight: 120, viewportWidth: 1000, viewportHeight: 700 }

test('正常位置不偏移', () => {
  expect(clampMenuPosition({ ...base, x: 100, y: 100 })).toEqual({ left: 100, top: 100 })
})

test('四角与超界都夹在 8px 边距内', () => {
  expect(clampMenuPosition({ ...base, x: 990, y: 690 })).toEqual({ left: 832, top: 572 })
  expect(clampMenuPosition({ ...base, x: -50, y: -20 })).toEqual({ left: 8, top: 8 })
  expect(clampMenuPosition({ ...base, x: 832, y: 572 })).toEqual({ left: 832, top: 572 })
})

test('菜单比视口还大时贴左边距', () => {
  expect(clampMenuPosition({ ...base, x: 100, y: 100, menuWidth: 1200, menuHeight: 900 })).toEqual({ left: 8, top: 8 })
  expect(clampMenuPosition({ ...base, x: 100, y: 100, margin: 16 })).toEqual({ left: 100, top: 100 })
})
```

- [ ] **Step 2: 运行确认失败**

Run: `npx vitest run tests/unit/menuPosition.test.ts`
Expected: FAIL。

- [ ] **Step 3: 实现纯函数与 hook，运行单测通过**

Run: `npx vitest run tests/unit/menuPosition.test.ts`
Expected: PASS。

- [ ] **Step 4: 写失败的 e2e（追加 `tests/e2e/tabs.spec.ts` 与 `tests/e2e/vault.spec.ts`）**

辅助：在 tabs.spec 复用“打开 10 个长文件名标签产生溢出”的准备。
1. `溢出下拉支持键盘导航与 Esc 回焦`：点击 `.tab-overflow`，断言焦点在第一个 `.tab-overflow-menu button`；按 `ArrowDown` 焦点移到下一个按钮，按 `End` 到最后一个按钮，`Home` 回第一个；按 `Escape` 后 `.tab-overflow-menu` 数为 0 且 `document.activeElement` 是 `.tab-overflow`；重新打开后聚焦第一项并 `Enter` 激活该标签（标题变化、下拉关闭）。
2. `溢出项 × 直接关闭而不切换标签`：当前激活标题记为 A；打开溢出，点某一非当前项行的 `.tab-overflow-close`（`getByRole('button', { name: '关闭标签页' })` 限定在该行），断言该标签从总标签中消失（`.tab` 数 + 溢出计数减 1）、页面标题仍为 A、`.tab-overflow-menu` 仍可见（若仍有溢出项）。
3. `溢出下拉与标签右键菜单互斥`：打开溢出后右键任一可见 `.tab` → `.tab-menu` 可见且 `.tab-overflow-menu` 数为 0；关闭右键菜单后打开溢出，再点击 `.tab-overflow` 之外的标签右键（或先右键开菜单再点溢出按钮）→ 只有溢出菜单可见、`.tab-menu` 数为 0。
4. `靠右/靠下的菜单完整留在视口内`：把窗口缩小到 500×300（`BrowserWindow.getAllWindows()[0].setSize(500, 300)` 并等待 200ms），打开 10 标签产生溢出后打开溢出下拉，量 `.tab-overflow-menu` 的 `boundingBox()` 满足 `x >= 8`、`y >= 8`、`x + width <= innerWidth - 8`、`y + height <= innerHeight - 8`；右键最右侧可见标签靠近其右下角（`position` 为元素宽高减 2），量 `.tab-menu` 框同样满足四边 8px 内；对文件树在 `vault.spec.ts` 追加：窗口 500×300、打开含多个文件的 vault，在 `.vault-file` 上派发 `new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: window.innerWidth - 2, clientY: window.innerHeight - 2 })`，断言 `.vault-menu` 框满足四边 8px 内。

Run: `npm run build; npx playwright test tests/e2e/tabs.spec.ts tests/e2e/vault.spec.ts`
Expected: 新用例 FAIL。

- [ ] **Step 5: 实现 hook 并改 TabBar / VaultTree**

按 Interfaces 实现，确保既有 `.tab-overflow-item`、`.tab-overflow-item-title` 类名与 `role="menuitem"` 保留（现有用例仍通过）。

- [ ] **Step 6: 运行单测与目标 e2e**

Run: `npx vitest run tests/unit/menuPosition.test.ts; npm run build; npx playwright test tests/e2e/tabs.spec.ts tests/e2e/vault.spec.ts`
Expected: PASS。

- [ ] **Step 7: 提交**

```powershell
git add src/renderer/src/menu src/renderer/src/tabs/TabBar.tsx src/renderer/src/tabs/tabs.css src/renderer/src/vault/VaultTree.tsx tests/unit/menuPosition.test.ts tests/e2e/tabs.spec.ts tests/e2e/vault.spec.ts
git commit -m "feat: clamp menus and refine overflow tab menu"
```

---

### Task 6: 任务列表复选框

**Files:**
- Modify: `src/renderer/src/editor/MarkdownEditor.tsx`（从 `@milkdown/kit/preset/gfm` 导入 `taskCheckboxPlugin`，在 `.use(gfm)` 之后 `.use(taskCheckboxPlugin)`）
- Modify: `src/renderer/src/editor/index.css`（任务列表样式）
- Test: `tests/e2e/tasks.spec.ts`

**Interfaces:**
- 不新增自定义插件；`taskCheckboxPlugin` 由 GFM 预设导出（已确认是 `$prose` 实例，渲染 `input[type=checkbox].milkdown-task-checkbox`，点击 dispatch `setNodeAttribute(pos, 'checked', !checked)`）。
- CSS 只限定任务项：`.ProseMirror ul li[data-item-type='task'], .ProseMirror ol li[data-item-type='task']` 隐藏默认 marker（`list-style: none`；包含嵌套 `ul` 时正确继承缩进），`.ProseMirror input.milkdown-task-checkbox` 设置与文字基线对齐（`vertical-align: middle; margin: 0 0.35em 0 0; width: 1em; height: 1em; cursor: pointer; accent-color: var(--hypora-accent, #3b82f6);`），暗色主题下 `color-scheme: dark` 或显式 `accent-color` 保证可辨认；只做装饰不影响段落行高；不修改普通列表 `li`。
- 任务项切换后由现有 listener 触发 `onChange` → 标签变脏 → 自动保存写回 `- [x]`/`- [ ]`；序列化由 GFM 预设负责。

- [ ] **Step 1: 写失败的 e2e**

`tests/e2e/tasks.spec.ts`：
1. `任务列表渲染复选框，普通列表项不受影响`：临时文件 `tasks.md`：
   ```md
   # 任务
   
   - [ ] 未完成
   - [x] 已完成
   - 普通项
   
   - [ ] 父任务
     - [x] 子任务
   ```
   打开后断言 `.ProseMirror li[data-item-type='task']` 数为 4、`input[type=checkbox].milkdown-task-checkbox` 数为 4；依序 checked 为 `false,true,false,true`；普通项 `li` 不含 checkbox；嵌套子任务相对父任务有缩进（子项 `offsetLeft` 大于父项）。
2. `点击复选框切换并保存为 [x]/[ ]，其它内容不变`：点击第一个复选框 → 断言 checked 为 true、标题 `tasks * - Hypora`；等自动保存（`expect.poll(() => fs.readFile(..., 'utf8'))`）断言文件出现 `- [x] 未完成`、第二行仍 `- [x] 已完成`、普通项仍 `- 普通项`、子任务仍缩进 `  - [x] 子任务`，其余行（标题、空行）不变；再点击第二个复选框取消勾选并等待保存，断言文件出现 `- [ ] 已完成`。
3. `键盘空格可切换复选框`：聚焦第一个任务复选框（`locator.focus()` 或 Tab 导航），按 `Space`，断言 checked 翻转并触发保存（或脏标记）。
4. `未触碰的任务文件保存后字节不变`：新文件含 `- [ ] 甲\n- [x] 乙\n`，打开后 `Control+S`，`readFileSync` 与原始字节 `equals` 为 true。

Run: `npm run build; npx playwright test tests/e2e/tasks.spec.ts`
Expected: FAIL（无 checkbox）。

- [ ] **Step 2: 启用插件并加样式**

在 `MarkdownEditor.tsx` 导入并 `.use(taskCheckboxPlugin)`；在 `editor/index.css` 按 Interfaces 加样式（必要时对照浏览器实际 DOM 调整选择器，但保持只命中 `li[data-item-type='task']` 与 `.milkdown-task-checkbox`）。

- [ ] **Step 3: 运行目标 e2e 与既有 roundtrip**

Run: `npm run build; npx playwright test tests/e2e/tasks.spec.ts tests/e2e/roundtrip.spec.ts`
Expected: 新用例 PASS，roundtrip 仍 PASS。

- [ ] **Step 4: 提交**

```powershell
git add src/renderer/src/editor/MarkdownEditor.tsx src/renderer/src/editor/index.css tests/e2e/tasks.spec.ts
git commit -m "feat: render clickable task list checkboxes"
```

---

### Task 7: 文档更新与整体验证

**Files:**
- Modify: `README.md`（快捷键表加入 `Ctrl+F` 查找、`Ctrl+H` 替换、`Ctrl+点击` 打开链接；功能列表补充查找替换、任务列表复选框可点击、文件树展开记忆；确认截图仍准确，如需重拍则更新 `docs/screenshots/`）
- Modify: `docs/superpowers/specs/2026-12-18-editing-polish-design.md` 无需改动（记录已实现状态可写在提交信息）。

**Interfaces:**
- Consumes：Tasks 1–6 的全部产物。

- [ ] **Step 1: 更新 README**

用中文简洁写明新功能与快捷键，不改动无关章节。

- [ ] **Step 2: 全量验证**

Run: `npm run build`（含 typecheck）
Expected: 无错误退出。

Run: `npm test`
Expected: 全部单元测试 PASS。

Run: `npx playwright test`
Expected: 全量 e2e PASS；已知偶发（`autosave.spec.ts:17/29`、`view.spec.ts:6`、`document.spec.ts:68`、`export.spec.ts:61`）单独复跑确认，不掩盖新的稳定失败。

- [ ] **Step 3: 提交文档**

```powershell
git add README.md docs/screenshots
git commit -m "docs: document editing polish features and shortcuts"
```

- [ ] **Step 4: 推送并重新打包（按既有授权）**

```powershell
git push origin main
$env:ELECTRON_MIRROR='https://npmmirror.com/mirrors/electron/'
$env:ELECTRON_BUILDER_BINARIES_MIRROR='https://npmmirror.com/mirrors/electron-builder-binaries/'
npm run dist
```
Expected: 生成 `dist\Hypora-Setup-0.1.0.exe`；记录大小与 SHA256；用打包版手工冒烟查找条、`Ctrl+点击` 外链与相对 md、任务复选框、菜单边界与文件树展开记忆。覆盖安装前提醒用户先关闭正在运行的 `D:\MySoftware\Hypora\Hypora.exe`。
