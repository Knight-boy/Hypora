# 快速导航实施计划（第四批 B）

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** `Ctrl+P` 模糊快速打开笔记库文件，`Ctrl+Shift+F` 全库内容搜索并把结果打开到查找栏高亮。

**Architecture:** 两个纯逻辑模块（`renderer/src/quickopen/quickOpen.ts`、`main/lib/vaultSearch.ts`）承载匹配规则；主进程新增 `vault:search` IPC；`useDocument` 管理导航弹窗状态与菜单动作；`QuickOpen`/`VaultSearch` 组件只负责输入、键盘与结果渲染。

**Tech Stack:** Electron + React + TypeScript + Vitest + Playwright。

**Spec:** `docs/superpowers/specs/2026-12-20-quick-navigation-design.md`

## Global Constraints

- 仅 UTF-8，保留 BOM；非 UTF-8 拒绝；“不动就不变”。
- 唯一最终用户；不丢数据优先；界面中文；代码、注释、提交英文。
- 提交前缀 `feat:`/`fix:`/`test:`/`chore:`/`docs:`；不合并分支；推送 `origin/main` 已获授权。
- 未经允许不运行 `npm install`；本批不新增依赖。
- 中文输入法：不在组合输入期间拦截 Enter/Escape。
- 每项先写失败测试并确认失败，再实现、验证、提交。
- 非目标：持久索引、正则、区分大小写/全词、替换、搜索历史、精确行号跳转、文件树键盘导航。

## Review Focus

1. 同一文件因路径大小写不同在快速打开中出现两次，或列出笔记库之外的文件。
2. 搜索请求乱序，旧查询结果覆盖新查询。
3. 大文件、非 UTF-8 文件、超长单行导致搜索卡住、报错或 IPC 负载过大。
4. `Ctrl+P` 同时被菜单加速器和 preload 键盘映射触发，弹窗开关两次。
5. 输入法组词时按 Enter 直接打开结果而不是确认候选词。

---

### Task 1: 快速打开纯逻辑

**Files:**
- Create: `src/renderer/src/quickopen/quickOpen.ts`
- Test: `tests/unit/quickOpen.test.ts`

**Interfaces:**
- Produces:
  - `export type QuickOpenItem = { filePath: string; name: string; dir: string }`
  - `flattenVaultFiles(entries: VaultEntry[]): QuickOpenItem[]`
  - `quickOpenItems(vaultEntries: VaultEntry[] | null, openTabs: { filePath: string | null }[]): QuickOpenItem[]`
  - `filterQuickOpen(query: string, items: QuickOpenItem[], limit?: number): QuickOpenItem[]`

- [x] **Step 1: 写失败的单测**

```ts
test('flattenVaultFiles 展开嵌套目录并记录相对目录', () => {
  // tree: a.md, 子目录/b.md, 子目录/深层/c.md
  expect(flattenVaultFiles(tree).map((i) => [i.name, i.dir])).toEqual([
    ['a.md', ''], ['b.md', '子目录'], ['c.md', '子目录/深层'],
  ])
})

test('quickOpenItems 去重大小写不同的路径并追加库外标签', () => {
  // vault 有 C:\v\a.md；标签有 c:\V\A.md 与 D:\other.md
  expect(quickOpenItems(tree, tabs).map((i) => i.filePath)).toEqual(['C:\\v\\a.md', 'D:\\other.md'])
})

test('filterQuickOpen 子序列匹配、文件名优先、空查询与无匹配', () => {
  const items = [
    { filePath: 'C:\\v\\deep\\abc.md', name: 'abc.md', dir: 'deep' },
    { filePath: 'C:\\v\\a\\b\\c.md', name: 'c.md', dir: 'a/b' },
    { filePath: 'C:\\v\\xyz.md', name: 'xyz.md', dir: '' },
  ]
  expect(filterQuickOpen('', items)).toHaveLength(3)
  expect(filterQuickOpen('abc', items)[0].name).toBe('abc.md')
  expect(filterQuickOpen('ABC', items).map((i) => i.name)).toEqual(['abc.md', 'c.md'])
  expect(filterQuickOpen('zzz', items)).toEqual([])
})
```

- [x] **Step 2: 运行确认失败**：`npx vitest run tests/unit/quickOpen.test.ts`
- [x] **Step 3: 实现**：递归扁平化；路径小写去重；子序列匹配（小写）；评分 = 起始位置 + gap 总和，文件名中包含完整匹配时减分；稳定排序后截断（默认 50）。
- [x] **Step 4: 运行确认通过**
- [x] **Step 5: 提交** `feat: add quick open matching`

---

### Task 2: 搜索行匹配纯逻辑

**Files:**
- Create: `src/main/lib/vaultSearch.ts`
- Test: `tests/unit/vaultSearch.test.ts`

**Interfaces:**
- Produces:
  - `export type SearchLineMatch = { line: number; text: string; start: number; end: number }`
  - `findMatchesInText(text: string, query: string, limits: { perFile: number; totalRemaining: number }): { matches: SearchLineMatch[]; truncated: boolean }`

- [x] **Step 1: 写失败的单测**

```ts
test('逐行大小写不敏感匹配，行号从 1 开始', () => {
  expect(findMatchesInText('Hello\nworld HELLO\n', 'hello', { perFile: 10, totalRemaining: 10 })).toEqual({
    matches: [
      { line: 1, text: 'Hello', start: 0, end: 5 },
      { line: 2, text: 'world HELLO', start: 6, end: 11 },
    ],
    truncated: false,
  })
})

test('空查询、中文与每文件上限', () => {
  expect(findMatchesInText('x', '', { perFile: 10, totalRemaining: 10 }).matches).toEqual([])
  expect(findMatchesInText('中文笔记\n', '笔记', { perFile: 10, totalRemaining: 10 }).matches[0]).toMatchObject({ line: 1, start: 2, end: 4 })
  expect(findMatchesInText('a\na\na\n', 'a', { perFile: 2, totalRemaining: 10 })).toMatchObject({ truncated: true })
})

test('总数上限与超长行窗口', () => {
  const result = findMatchesInText('a\nb\nc\n', 'a', { perFile: 10, totalRemaining: 1 })
  expect(result.matches).toHaveLength(1)
  expect(result.truncated).toBe(true)
  const long = `${'x'.repeat(500)}needle${'y'.repeat(500)}`
  const match = findMatchesInText(long, 'needle', { perFile: 10, totalRemaining: 10 }).matches[0]
  expect(match.text.length).toBeLessThanOrEqual(400)
  expect(match.text.slice(match.start, match.end)).toBe('needle')
})
```

- [x] **Step 2: 运行确认失败**
- [x] **Step 3: 实现**：按 `\n` 拆行；小写 `indexOf`；每行只取第一个匹配；达到 `perFile` 或 `totalRemaining` 时置 `truncated` 并停止；行超过 400 字符时以匹配为中心截取窗口，同步调整偏移。
- [x] **Step 4: 运行确认通过**
- [x] **Step 5: 提交** `feat: add vault search line matching`

---

### Task 3: 搜索 IPC 与菜单动作

**Files:**
- Modify: `src/shared/ipc.ts`
- Modify: `src/main/vault.ts`
- Modify: `src/preload/index.ts`
- Modify: `src/renderer/src/env.d.ts`
- Modify: `src/main/menu.ts`

**Interfaces:**
- Consumes: `findMatchesInText`（Task 2）。
- Produces:
  - `VaultSearchFileResult = { filePath: string; matches: SearchLineMatch[] }`
  - `VaultSearchResult = { ok: true; files: VaultSearchFileResult[]; truncated: boolean } | { ok: false; message: string }`
  - `IPC.searchVault = 'vault:search'`、`MenuAction` 增加 `'quickOpen' | 'searchVault'`
  - `window.hypora.searchVault(query: string): Promise<VaultSearchResult>`

- [x] **Step 1: 类型与 IPC**

`shared/ipc.ts` 增加结果类型、IPC 键与两个菜单动作；preload 增加 `searchVault`，键盘映射 `Ctrl+P → quickOpen`、`Ctrl+Shift+F → searchVault`；`env.d.ts` 同步；`menu.ts` 在文件菜单加“快速打开…”（`CommandOrControl+P`），编辑菜单加“在文件夹中搜索…”（`CommandOrControl+Shift+F`）。

- [x] **Step 2: 主进程处理器**

在 `registerVaultIpc` 中：校验查询字符串；无笔记库返回 `{ ok: false, message: '请先打开一个文件夹' }`；遍历 `.md` 文件，`readDocumentFile` 失败或 `stat` 超过 2 MiB 跳过；累计 `findMatchesInText`（每文件 20、总 200），达到总上限后截断。返回相对笔记库的文件路径（绝对路径）与匹配。

- [x] **Step 3: 构建验证**：`npm run build`
- [x] **Step 4: 提交** `feat: add vault search ipc`

---

### Task 4: 快速打开弹窗

**Files:**
- Create: `src/renderer/src/quickopen/QuickOpen.tsx`
- Create: `src/renderer/src/quickopen/quickopen.css`
- Modify: `src/renderer/src/useDocument.ts`
- Modify: `src/renderer/src/App.tsx`
- Test: `tests/e2e/quick-navigation.spec.ts`

**Interfaces:**
- Consumes: Task 1 的 `quickOpenItems`/`filterQuickOpen`、Task 3 的菜单动作。
- Produces（`useDocument`）: `navigationDialog: 'quick-open' | 'search' | null`、`closeNavigationDialog: () => void`

- [x] **Step 1: 写失败的 e2e**

```ts
test('Ctrl+P 搜索文件名并回车打开', async () => {
  // 打开含 3 个文件的 vault，按 Ctrl+P，输入部分文件名，ArrowDown，Enter
  // 断言对应标签被激活/打开
})

test('Ctrl+P 只打开一次弹窗', async () => {
  // 按一次 Ctrl+P，弹窗可见且 300ms 后仍可见（没有被菜单加速器再次切换）
})
```

- [x] **Step 2: 运行确认失败**
- [x] **Step 3: 实现**：`useDocument` 增加弹窗状态与 `quickOpen` 菜单动作；App 计算 `quickOpenItems(doc.vault?.entries ?? null, doc.tabs)` 并渲染 `QuickOpen`（覆盖层、输入框、`role="listbox"`、上下键、Enter、Esc、点击、选中项 `scrollIntoView`）。打开文件用 `doc.openPath`，然后关闭。
- [x] **Step 4: 运行确认通过**
- [x] **Step 5: 提交** `feat: add quick open dialog`

---

### Task 5: 全库搜索弹窗

**Files:**
- Create: `src/renderer/src/search/VaultSearch.tsx`
- Create: `src/renderer/src/search/search.css`
- Modify: `src/renderer/src/useDocument.ts`
- Modify: `src/renderer/src/App.tsx`
- Test: `tests/e2e/quick-navigation.spec.ts`

**Interfaces:**
- Consumes: `window.hypora.searchVault`（Task 3）。
- Produces: `useDocument` 的 `navigationDialog === 'search'` 分支。

- [x] **Step 1: 写失败的 e2e**

```ts
test('Ctrl+Shift+F 搜索内容并在打开后高亮', async () => {
  // vault 中 笔记一.md 含“列表项”
  // Ctrl+Shift+F，输入“列表项”，等结果显示文件与行号
  // Enter 打开第一项，断言当前标签为该文件且查找栏显示计数
})

test('没有打开文件夹时搜索给出提示', async () => {
  // 不打开 vault，Ctrl+Shift+F → 提示“请先打开一个文件夹”
})
```

- [x] **Step 2: 运行确认失败**
- [x] **Step 3: 实现**：

`VaultSearch`：输入框（IME 组合期间不处理 Enter/Escape）、250ms 防抖、请求 id、结果分组渲染（文件名 + 相对目录、匹配行号与高亮 `<mark>`）、扁平选中列表、上下键/Enter/Esc/点击、加载与空状态。

`App`：`onSelect` 记录待处理的 `{ filePath, query }`，`doc.openPath(filePath)`；当当前标签路径匹配且非源码模式时，打开查找栏并 `editorRef.current?.setFindQuery(query, false)`，然后清除待处理项。

`useDocument`：`searchVault` 菜单动作打开弹窗；无笔记库时 `showNotice('请先打开一个文件夹')`。

- [x] **Step 4: 运行确认通过**
- [x] **Step 5: 提交** `feat: add vault content search dialog`

---

### Task 6: 文档、全量验证与打包

**Files:** `README.md`、设计文档、本计划。

- [x] **Step 1: README** 补充 `Ctrl+P` 与 `Ctrl+Shift+F`（快捷键表与特性）。
- [x] **Step 2: 全量验证** `npm run build`、`npm test`、`npx playwright test`。
- [x] **Step 3: 打包** `npm run dist`，记录大小与 SHA256。
- [x] **Step 4: 打包版冒烟** 启动、快速打开、搜索并打开结果。
- [x] **Step 5: 提交并推送** `docs: document quick navigation` + `git push origin main`。
