# 表格列宽拖动调整实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在所见即所得编辑器中支持拖动表格列边框调整列宽，仅影响当前会话显示，不写入 Markdown。

**Architecture:** 启用 `prosemirror-tables` 的 `columnResizing` 插件和 `TableView`（由 Milkdown 现有依赖导出），列宽保存在单元格 `colwidth` 属性中；用 CSS 保持未调整表格的现有自动布局，调整后切为固定布局并允许容器横向滚动；现有 GFM 序列化器忽略 `colwidth`，文件内容保持不变。

**Tech Stack:** Electron + React + TypeScript + Milkdown/ProseMirror（`prosemirror-tables`）+ Vitest + Playwright；不新增依赖。

**Spec:** `docs/superpowers/specs/2026-12-24-table-column-resize-design.md`

## Global Constraints

- 仅 UTF-8、保留 BOM、拒绝非 UTF-8、“不动就不变”：拖动列宽不得改变 Markdown 输出或把未编辑的文件标脏。
- 代码与提交英文；提交前缀 `feat:`/`fix:`/`test:`/`chore:`/`docs:`；不合并分支；直接在主分支工作；推送 `origin/main` 已授权。
- 未经允许不运行 `npm install`；本批不新增依赖。
- 界面中文；每任务先写失败测试并确认失败，再实现、验证、提交。
- 完成后更新 README / 设计记录 / 进度 ledger，运行 `npm run build`、单测、全量 Playwright e2e、`npm run dist` 和 `node scripts/packaged-smoke.mjs`。
- 非目标：把列宽写入 Markdown、跨重启/跨源码模式持久化列宽、改动保存逻辑、改变默认表格外观或现有表格编辑功能。

## Review Focus

1. 拖动列宽改变 Markdown 输出、把文档标脏，或 Ctrl+S 改写未触碰文件 → Task 1 Test 1 断言 `getMarkdown()` 不变、标题无 `*`、Ctrl+S 后文件字节不变。
2. 调整列宽后继续编辑表格，保存写坏表格或把列宽编进 Markdown → Task 1 Test 1 拖动后输入文字并保存，断言保存内容含新文字且无列宽语法。
3. 插件顺序/CSS 冲突导致拖动手柄不出现、光标不变或拖动无效 → Task 1 Test 1 断言悬停出现 `resize-cursor` 和 `.column-resize-handle`，拖动后单元格宽度和 `data-colwidth` 增大；并回归现有表格 e2e。
4. 拖到最小宽度或拉得比编辑区更宽时布局被破坏 → Task 1 Test 2 断言最小列宽为 40px，超宽时 `.tableWrapper` 内部横向滚动且页面本身不横向滚动。
5. 列宽跨标签串到其他文档，或切换标签后丢失 → Task 1 Test 3 断言另一标签表格无 `data-colwidth`，切回后保留列宽。

---

### Task 1: 启用列宽拖动并补充 e2e

**Files:**
- Create: `src/renderer/src/editor/plugins/tableResize.ts`
- Modify: `src/renderer/src/editor/MarkdownEditor.tsx`（import 并在 `buildEditor` 注册插件）
- Modify: `src/renderer/src/editor/index.css`（表格布局、最小宽度、拖动手柄样式）
- Modify: `docs/superpowers/specs/2026-12-24-table-column-resize-design.md`（记录默认最小列宽 80px、最终实现参数，并修正会话保留范围：编辑器实例被复用，切换标签与未改内容的源码模式来回切换会保留列宽，重新打开文档后重置）
- Test: `tests/e2e/editor.spec.ts`

**Interfaces:**
- Produces（`src/renderer/src/editor/plugins/tableResize.ts`）:
  - `export const TABLE_CELL_MIN_WIDTH = 40`
  - `export const TABLE_DEFAULT_CELL_MIN_WIDTH = 80`
  - `export const tableResizePlugin = $prose(() => columnResizing({ cellMinWidth: TABLE_CELL_MIN_WIDTH, defaultCellMinWidth: TABLE_DEFAULT_CELL_MIN_WIDTH }))`
  - `export const documentEdgeKeymapPlugin = $prose(() => keymap({ 'Mod-End': ..., 'Mod-Home': ... }))`：文档首/尾允许 gap cursor 时设置 `GapCursor`（复用 `cursor` 插件自带的 `gapCursor()`），否则使用 `TextSelection.atEnd/atStart`，避免 `TableView` 的 `.tableWrapper` 吞掉 `Ctrl+End`/`Ctrl+Home` 后的输入。
  - 依赖 `@milkdown/kit/utils` 的 `$prose`、`@milkdown/kit/prose/tables` 的 `columnResizing`（自带 `TableView` nodeView，渲染 `.tableWrapper > table > (colgroup, tbody)` 并把列宽存到单元格 `colwidth`/`data-colwidth`）、`@milkdown/kit/prose/keymap` 的 `keymap` 与 `@milkdown/kit/prose/gapcursor` 的 `GapCursor`。
- Consumes：Milkdown GFM 表格 schema 已有 `colwidth` 属性；现有 `tables.ts` 的合并展开逻辑已把 `colwidth` 清空；现有 GFM 序列化器不输出列宽；`cursor` 插件已注册 gap cursor 插件。
- Modify（`MarkdownEditor.tsx`）：`import { documentEdgeKeymapPlugin, tableResizePlugin } from './plugins/tableResize'`，在 `buildEditor` 中 `.use(tableToolbarPlugin)` 之前 `.use(tableResizePlugin)` 与 `.use(documentEdgeKeymapPlugin)`。
- Modify（`index.css`，放在 `.markdown-editor .ProseMirror th` 规则之后）:
  - `.markdown-editor .ProseMirror table:has(td[data-colwidth], th[data-colwidth], .column-resize-dragging) { table-layout: fixed; }`（未调整表格保持现有 `table-layout: auto; width: 100%`）
  - `.markdown-editor .ProseMirror td[data-colwidth], .markdown-editor .ProseMirror th[data-colwidth], .markdown-editor .ProseMirror .column-resize-dragging { min-width: 0; }`（覆盖 `index.css` 的 80px min-width，允许缩到 40px）
  - `.markdown-editor .ProseMirror .column-resize-handle { background-color: var(--hypora-accent); opacity: 0.6; }`
- 注意：`@milkdown/kit/prose/tables/style/tables.css` 已在 `index.css` 之前导入，提供 `.tableWrapper { overflow-x: auto }`、`.resize-cursor` 光标、`.column-resize-handle` 定位和未设 `data-colwidth` 单元格的 `min-width: var(--default-cell-min-width)`；`defaultCellMinWidth: 80` 与现有 `--default-cell-min-width: 80px` 一致。

- [x] **Step 1: 写失败的 e2e**

在 `tests/e2e/editor.spec.ts` 末尾追加三个用例（文件已导入 `readFileSync`、`writeFileSync`、`path`、`copyFixture`、`launchApp`、`tmpDir`）；实现过程中另补两个文档首尾导航用例（表格末尾 `Ctrl+End`、表格开头 `Ctrl+Home`，先用默认 `TableView` 确认 `Ctrl+End` 用例失败），共五个新用例：

```ts
test('拖动表格列边框调整列宽且不改变 Markdown 与保存内容', async () => {
  const file = await copyFixture('table.md')
  const beforeBytes = readFileSync(file)
  const app = await launchApp(file)
  const page = await app.firstWindow()
  const editor = page.locator('#app .ProseMirror')
  const table = editor.locator('table')
  const firstHeader = table.locator('tr').first().locator('th').first()
  const markdownBefore = await page.evaluate(() => (window as any).__editor.getMarkdown() as string)
  const before = await firstHeader.boundingBox()
  expect(before).not.toBeNull()

  await page.mouse.move(before!.x + before!.width - 2, before!.y + before!.height / 2)
  await expect(editor).toHaveClass(/resize-cursor/)
  await expect(editor.locator('.column-resize-handle').first()).toBeVisible()

  await page.mouse.down()
  await page.mouse.move(before!.x + before!.width - 2 + 80, before!.y + before!.height / 2, { steps: 5 })
  await page.mouse.up()

  const after = await firstHeader.boundingBox()
  expect(after!.width).toBeGreaterThan(before!.width + 60)
  const colwidth = Number(await firstHeader.getAttribute('data-colwidth'))
  expect(colwidth).toBeGreaterThan(before!.width + 60)
  const markdownAfter = await page.evaluate(() => (window as any).__editor.getMarkdown() as string)
  expect(markdownAfter).toBe(markdownBefore)
  await expect(page).toHaveTitle('table - Hypora')
  await page.keyboard.press('Control+S')
  await page.waitForTimeout(500)
  expect(readFileSync(file)).toEqual(beforeBytes)

  await page.mouse.move(before!.x + 5, before!.y - 30)
  await expect(editor).not.toHaveClass(/resize-cursor/)
  await editor.locator('td').nth(1).click()
  await page.keyboard.press('End')
  await page.keyboard.type('新')
  await expect(page).toHaveTitle('table * - Hypora')
  await page.keyboard.press('Control+S')
  await expect(page).toHaveTitle('table - Hypora')
  const saved = readFileSync(file, 'utf8')
  expect(saved).toContain('新')
  expect(saved).not.toMatch(/colwidth|data-colwidth/)
  await app.close()
})

test('表格列宽下限为 40px，超宽时在表格容器内横向滚动', async () => {
  const app = await launchApp(await copyFixture('table.md'))
  const page = await app.firstWindow()
  const editor = page.locator('#app .ProseMirror')
  const firstHeader = editor.locator('table tr').first().locator('th').first()
  const before = await firstHeader.boundingBox()
  expect(before).not.toBeNull()

  await page.mouse.move(before!.x + before!.width - 2, before!.y + before!.height / 2)
  await expect(editor).toHaveClass(/resize-cursor/)
  await page.mouse.down()
  await page.mouse.move(-400, before!.y + before!.height / 2, { steps: 5 })
  await page.mouse.up()
  expect(Number(await firstHeader.getAttribute('data-colwidth'))).toBe(40)
  const shrunk = await firstHeader.boundingBox()
  expect(shrunk!.width).toBeLessThan(50)

  await page.mouse.move(shrunk!.x + shrunk!.width - 2, shrunk!.y + shrunk!.height / 2)
  await expect(editor).toHaveClass(/resize-cursor/)
  await page.mouse.down()
  await page.mouse.move(shrunk!.x + shrunk!.width + 900, shrunk!.y + shrunk!.height / 2, { steps: 10 })
  await page.mouse.up()
  const wrapper = editor.locator('.tableWrapper')
  const scroll = await wrapper.evaluate((el) => ({ scrollWidth: el.scrollWidth, clientWidth: el.clientWidth }))
  expect(scroll.scrollWidth).toBeGreaterThan(scroll.clientWidth)
  const pageOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(pageOverflow).toBeLessThanOrEqual(0)
  await app.close()
})

test('表格列宽随标签保留且不影响其他文档', async () => {
  const first = await copyFixture('table.md')
  const second = path.join(tmpDir(), '另一表格.md')
  writeFileSync(second, readFileSync(first))
  const app = await launchApp(first)
  const page = await app.firstWindow()
  const editor = page.locator('#app .ProseMirror')
  const firstHeader = editor.locator('table tr').first().locator('th').first()
  const before = await firstHeader.boundingBox()
  expect(before).not.toBeNull()
  await page.mouse.move(before!.x + before!.width - 2, before!.y + before!.height / 2)
  await expect(editor).toHaveClass(/resize-cursor/)
  await page.mouse.down()
  await page.mouse.move(before!.x + before!.width + 58, before!.y + before!.height / 2, { steps: 5 })
  await page.mouse.up()
  const resized = Number(await firstHeader.getAttribute('data-colwidth'))
  expect(resized).toBeGreaterThan(before!.width + 40)

  await app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] })
  }, second)
  await page.keyboard.press('Control+O')
  await expect(page.locator('.tab')).toHaveCount(2)
  await expect(page).toHaveTitle('另一表格 - Hypora')
  expect(await page.locator('#app table th').first().getAttribute('data-colwidth')).toBeNull()

  await page.locator('.tab', { hasText: 'table' }).click()
  await expect(page).toHaveTitle('table - Hypora')
  await expect(page.locator('#app table th').first()).toHaveAttribute('data-colwidth', String(resized))
  const width = await page.locator('#app table th').first().boundingBox()
  expect(width!.width).toBeGreaterThan(before!.width + 40)
  await app.close()
})
```

- [x] **Step 2: 运行确认失败**

Run: `npm run build`，然后 `npx playwright test tests/e2e/editor.spec.ts -g "列宽" --reporter=line`
Expected: 三个新用例失败（无 `.column-resize-handle`、无 `resize-cursor`、`data-colwidth` 为空/为 NaN）。

- [x] **Step 3: 实现**

1. 新建 `src/renderer/src/editor/plugins/tableResize.ts`，实现 Interfaces 中的四个导出。
2. `MarkdownEditor.tsx` 引入并注册 `tableResizePlugin` 与 `documentEdgeKeymapPlugin`。
3. `index.css` 添加 Interfaces 中的三组规则。
4. 更新设计记录：把 `defaultCellMinWidth` 写为 80，补一句 `[data-colwidth]`/`.column-resize-dragging` 单元格 `min-width: 0` 的实现说明，并把“切换源码模式后恢复默认列宽”改为实际行为：编辑器实例被复用时（切换标签、未改内容的源码模式来回切换）列宽保留，重新打开文档或实例重建后重置；记录 `.tableWrapper` 影响 `Ctrl+End`/`Ctrl+Home` 的根因与键位修复。

- [x] **Step 4: 验证**

Run: `npm run build`；`npx playwright test tests/e2e/editor.spec.ts -g "列宽" --reporter=line`
Expected: 3 个新用例通过；若 Playwright 不接受负坐标，改用可视区域内能到达 40px 下限的拖动方式（例如先调整窗口宽度或分两次向左拖）并保持断言不变。

Run: `npx playwright test tests/e2e/editor.spec.ts tests/e2e/tabs.spec.ts tests/e2e/roundtrip.spec.ts --reporter=line`
Expected: 全部通过，尤其现有表格工具条、合并/拆分、粘贴表格与表格内键盘操作用例。

- [x] **Step 5: 提交**

```bash
git add src/renderer/src/editor/plugins/tableResize.ts src/renderer/src/editor/MarkdownEditor.tsx src/renderer/src/editor/index.css tests/e2e/editor.spec.ts docs/superpowers/specs/2026-12-24-table-column-resize-design.md
git commit -m "feat: resize table columns by dragging"
```

---

### Task 2: 文档、全量验证、打包冒烟与推送

**Files:**
- Modify: `README.md`（核对第 24 行表格描述与第 226 行已知限制，补充“仅当前会话/不写入 Markdown”表述）
- Modify: `docs/superpowers/plans/2026-12-24-table-column-resize.md`（勾选复选框）
- Modify（本机、gitignore）: `.superpowers/sdd/2026-12-24-table-column-resize/progress.md`

- [x] **Step 1: 更新文档与 ledger**

- README 第 24 行确认包含“拖拽列边框调整列宽（仅当前视图，不写入 Markdown）”；第 226 行确认说明列宽无法写入 Markdown、只影响当前视图。
- ledger 新增 `## Table column resize (2026-12-24)` 小节：设计/计划路径、实现要点（`columnResizing` + `TableView`、40px/80px、CSS 固定布局切换）、TDD 失败与通过记录、单测/e2e/打包/冒烟结果及 installer 大小与 SHA256。

- [x] **Step 2: 全量验证**

Run: `npm run build`；`npx vitest run`；`npx playwright test --reporter=line --global-timeout=1500000`
Expected: 构建成功；单测 57 files / 245 tests 通过；全量 e2e 227 tests 通过（原 222 + 新 5）。

- [x] **Step 3: 打包与冒烟**

Run:
```powershell
$env:ELECTRON_MIRROR='https://npmmirror.com/mirrors/electron/'
$env:ELECTRON_BUILDER_BINARIES_MIRROR='https://npmmirror.com/mirrors/electron-builder-binaries/'
npm run dist
```
记录 `dist\Hypora-Setup-0.1.0.exe` 字节数与 SHA256；Run: `node scripts/packaged-smoke.mjs`，Expected: `PACKAGED SMOKE PASSED`。

- [x] **Step 4: 提交文档并推送**

```bash
git add README.md docs/superpowers/plans/2026-12-24-table-column-resize.md
git commit -m "docs: document table column resizing"
git push origin main
git rev-parse HEAD origin/main
```
Expected: 本地与 `origin/main` 相同；网络重置时重试推送。
