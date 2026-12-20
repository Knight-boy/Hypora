# 启动、恢复与光标连续性优化实施计划（第二批）

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 并行恢复会话、增量且更及时地写恢复副本、切换标签保留正文光标、设置与恢复文件原子写入。

**Architecture:** 纯逻辑分别放进可单测的独立模块（`main/lib/atomicWrite.ts`、`renderer/src/session/loadSessionDocuments.ts`、`renderer/src/state/recoveryTracker.ts`、`renderer/src/editor/selection.ts`）；`useDocument.ts` 只负责接线、失效与定时；`MarkdownEditor` 暴露/恢复 ProseMirror 选区；主进程文件写入统一走临时文件 + rename。

**Tech Stack:** Electron + React + TypeScript + Milkdown（ProseMirror）+ Vitest + Playwright。

**Spec:** `docs/superpowers/specs/2026-12-20-startup-recovery-design.md`

## 全局约束

- 仅 UTF-8，保留 BOM；非 UTF-8 拒绝；“不动就不变”。
- 唯一最终用户；不丢数据优先；界面中文；代码、注释、提交英文。
- 提交前缀 `feat:`/`fix:`/`test:`/`chore:`/`docs:`；不合并分支；推送 `origin/main` 已获授权。
- 未经允许不运行 `npm install`；本批不新增依赖。
- 中文输入法：不在组合输入期间改写内容或拦截按键。
- 非目标不做：撤销历史保留、源码模式/文件头光标记忆、后台标签懒加载、新文件操作、源码模式查找。

## Review Focus

1. 处于脏状态的标签保存成功后立刻撤销回完全相同的 Markdown：恢复副本不能因缓存被跳过，必须重新写入 —— `tests/unit/recoveryTracker.test.ts` 的 forget 用例（Task 3）。
2. 同一 Markdown 但编码、换行符或目标文件/未命名 id 变化：必须视为新快照重写 —— `recoveryTracker` 字段比较用例（Task 3）。
3. 旧恢复写入迟到失败时，不能清掉同一标签更新内容的已记录标识 —— `recoveryTracker` 迟到失败用例（Task 3）。
4. 会话文件列表含大小写不同的重复路径、损坏/不存在文件或 `readDocument` 抛异常：只读一次、跳过失败项、保持原顺序且真正并行 —— `tests/unit/sessionRestore.test.ts`（Task 2）。
5. 保存的选区大于当前文档或为负/非整数：夹取到合法范围，构造失败回退默认，不崩溃且不重置滚动位置 —— `tests/unit/editorSelection.test.ts` + `tests/e2e/tabs.spec.ts` 光标用例（Task 4）。
6. 原子写入的目标是目录或重命名失败：原文件不被破坏、临时文件被清理、错误向上抛出 —— `tests/unit/atomicWrite.test.ts`（Task 1）。

---

### Task 1: 原子写入工具

**Files:**
- Create: `src/main/lib/atomicWrite.ts`
- Modify: `src/main/settings.ts`
- Modify: `src/main/recovery.ts`
- Test: `tests/unit/atomicWrite.test.ts`

**Interfaces:**
- Produces: `export async function writeFileAtomic(filePath: string, content: string): Promise<void>`（UTF-8，自动创建父目录，失败时清理临时文件并抛出）。

- [ ] **Step 1: 写失败的单测**

```ts
// tests/unit/atomicWrite.test.ts
import { mkdtemp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { writeFileAtomic } from '../../src/main/lib/atomicWrite'

test('创建父目录并写入内容', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'hypora-atomic-'))
  const target = join(dir, 'nested', 'settings.json')
  await writeFileAtomic(target, '{"a":1}')
  expect(await readFile(target, 'utf8')).toBe('{"a":1}')
  expect(await readdir(join(dir, 'nested'))).toEqual(['settings.json'])
})

test('覆盖已有文件且不留下临时文件', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'hypora-atomic-'))
  const target = join(dir, 'settings.json')
  await writeFile(target, 'old', 'utf8')
  await writeFileAtomic(target, 'new')
  expect(await readFile(target, 'utf8')).toBe('new')
  expect(await readdir(dir)).toEqual(['settings.json'])
})

test('重命名失败时抛出错误并清理临时文件', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'hypora-atomic-'))
  const target = join(dir, 'target')
  await mkdir(target)
  await expect(writeFileAtomic(target, 'x')).rejects.toThrow()
  expect(await readdir(dir)).toEqual(['target'])
})
```

- [ ] **Step 2: 运行单测确认失败**

Run: `npx vitest run tests/unit/atomicWrite.test.ts`
Expected: FAIL，找不到模块 `src/main/lib/atomicWrite`。

- [ ] **Step 3: 实现 `writeFileAtomic` 并接入设置与恢复写入**

`src/main/lib/atomicWrite.ts`：`mkdir(dirname(filePath), { recursive: true })`；临时名为 `${filePath}.${process.pid}.${randomUUID()}.tmp`；`writeFile(temp, content, 'utf8')` 后 `rename(temp, filePath)`；catch 中 `unlink(temp).catch(() => undefined)` 再重新抛出。

`settings.ts` 的 `writeSettings` 改为 `await writeFileAtomic(filePath, JSON.stringify(settings, null, 2))`；`recovery.ts` 的 `writeIndex` 与 `writeRecovery` 的内容写入改用 `writeFileAtomic`（移除不再使用的 `writeFile` 导入）。

- [ ] **Step 4: 运行单测确认通过**

Run: `npx vitest run tests/unit/atomicWrite.test.ts`
Expected: 3 passed。

- [ ] **Step 5: 提交**

```powershell
git add src/main/lib/atomicWrite.ts src/main/settings.ts src/main/recovery.ts tests/unit/atomicWrite.test.ts
git commit -m "fix: write settings and recovery files atomically"
```

---

### Task 2: 会话恢复并行读取

**Files:**
- Create: `src/renderer/src/session/loadSessionDocuments.ts`
- Modify: `src/renderer/src/useDocument.ts`
- Test: `tests/unit/sessionRestore.test.ts`

**Interfaces:**
- Consumes: `ReadDocumentResult`、`TextEncoding`、`LineEnding`（`src/shared/ipc.ts`）。
- Produces:
  - `export type RestoredDocument = { filePath: string; content: string; encoding: TextEncoding; lineEnding: LineEnding }`
  - `export async function loadSessionDocuments(filePaths: readonly string[], read: (filePath: string) => Promise<ReadDocumentResult>): Promise<RestoredDocument[]>`

- [ ] **Step 1: 写失败的单测**

```ts
// tests/unit/sessionRestore.test.ts
import { expect, test } from 'vitest'
import type { ReadDocumentResult } from '../../src/shared/ipc'
import { loadSessionDocuments } from '../../src/renderer/src/session/loadSessionDocuments'

const ok = (content: string): ReadDocumentResult => ({ ok: true, content, encoding: 'utf8', lineEnding: 'lf' })

test('并行读取且保持输入顺序，大小写不同的重复路径只读一次', async () => {
  const resolvers = new Map<string, (r: ReadDocumentResult) => void>()
  const calls: string[] = []
  const read = (filePath: string) =>
    new Promise<ReadDocumentResult>((resolve) => {
      calls.push(filePath)
      resolvers.set(filePath, resolve)
    })
  const pending = loadSessionDocuments(['D:\\a.md', 'D:\\B.md', 'd:\\A.MD', 'D:\\c.md'], read)
  expect(calls).toEqual(['D:\\a.md', 'D:\\B.md', 'D:\\c.md'])
  resolvers.get('D:\\c.md')!(ok('C'))
  resolvers.get('D:\\a.md')!(ok('A'))
  resolvers.get('D:\\B.md')!(ok('B'))
  await expect(pending).resolves.toEqual([
    { filePath: 'D:\\a.md', content: 'A', encoding: 'utf8', lineEnding: 'lf' },
    { filePath: 'D:\\B.md', content: 'B', encoding: 'utf8', lineEnding: 'lf' },
    { filePath: 'D:\\c.md', content: 'C', encoding: 'utf8', lineEnding: 'lf' },
  ])
})

test('失败结果、抛异常与空输入被跳过', async () => {
  const read = async (filePath: string): Promise<ReadDocumentResult> => {
    if (filePath.endsWith('bad.md')) return { ok: false, code: 'not-utf8', message: 'x' }
    if (filePath.endsWith('boom.md')) throw new Error('io')
    return ok(filePath)
  }
  await expect(loadSessionDocuments(['D:\\ok.md', 'D:\\bad.md', 'D:\\boom.md'], read)).resolves.toEqual([
    { filePath: 'D:\\ok.md', content: 'D:\\ok.md', encoding: 'utf8', lineEnding: 'lf' },
  ])
  await expect(loadSessionDocuments([], read)).resolves.toEqual([])
})
```

- [ ] **Step 2: 运行单测确认失败**

Run: `npx vitest run tests/unit/sessionRestore.test.ts`
Expected: FAIL，找不到模块。

- [ ] **Step 3: 实现 `loadSessionDocuments` 并接入 `restoreSession`**

纯模块：先用 `toLowerCase()` 的 `Set` 去重并保留首次路径；`Promise.all(uniquePaths.map(async ...))` 内 `try { const result = await read(filePath); if (!result.ok) return null; return {...} } catch { return null }`；过滤 `null` 后返回。错误日志由调用方传入的 `read` 包装处理。

`useDocument.ts` 的 `restoreSession`：用 `loadSessionDocuments(session.files, (filePath) => window.hypora.readDocument(filePath).catch((error) => { console.error('[Hypora] 读取会话文件失败', error); throw error }))` 替换串行 `for` 循环；按返回顺序 `buildTab`，其余激活/挂载/清空会话逻辑不变。

- [ ] **Step 4: 运行单测并构建**

Run: `npx vitest run tests/unit/sessionRestore.test.ts` → 2 passed；`npm run build` → 无错误。

- [ ] **Step 5: 提交**

```powershell
git add src/renderer/src/session/loadSessionDocuments.ts src/renderer/src/useDocument.ts tests/unit/sessionRestore.test.ts
git commit -m "perf: restore session tabs in parallel"
```

---

### Task 3: 恢复副本增量写入与快速快照

**Files:**
- Create: `src/renderer/src/state/recoveryTracker.ts`
- Modify: `src/renderer/src/useDocument.ts`
- Modify: `tests/e2e/recovery.spec.ts`
- Test: `tests/unit/recoveryTracker.test.ts`

**Interfaces:**
- Produces:
  - `export type RecoverySnapshot = { target: string; encoding: TextEncoding; lineEnding: LineEnding; markdown: string }`
  - `export type RecoveryTracker = { shouldWrite(tabId: string, snapshot: RecoverySnapshot): boolean; markAttempt(tabId: string, snapshot: RecoverySnapshot): void; markFailed(tabId: string, snapshot: RecoverySnapshot): void; forget(tabId: string): void; retain(tabIds: ReadonlySet<string>): void }`
  - `export function createRecoveryTracker(): RecoveryTracker`

- [ ] **Step 1: 写失败的单测**

```ts
// tests/unit/recoveryTracker.test.ts
import { expect, test } from 'vitest'
import { createRecoveryTracker, type RecoverySnapshot } from '../../src/renderer/src/state/recoveryTracker'

const snap = (overrides: Partial<RecoverySnapshot> = {}): RecoverySnapshot => ({
  target: 'D:\\a.md',
  encoding: 'utf8',
  lineEnding: 'lf',
  markdown: 'A',
  ...overrides,
})

test('相同快照跳过，内容/编码/换行/目标变化后重写', () => {
  const tracker = createRecoveryTracker()
  expect(tracker.shouldWrite('t1', snap())).toBe(true)
  tracker.markAttempt('t1', snap())
  expect(tracker.shouldWrite('t1', snap())).toBe(false)
  expect(tracker.shouldWrite('t1', snap({ markdown: 'B' }))).toBe(true)
  expect(tracker.shouldWrite('t1', snap({ encoding: 'utf8-bom' }))).toBe(true)
  expect(tracker.shouldWrite('t1', snap({ lineEnding: 'crlf' }))).toBe(true)
  expect(tracker.shouldWrite('t1', snap({ target: 'other' }))).toBe(true)
})

test('失败只清除匹配该次尝试的记录，旧失败不误清新记录', () => {
  const tracker = createRecoveryTracker()
  const first = snap()
  const second = snap({ markdown: 'B' })
  tracker.markAttempt('t1', first)
  tracker.markFailed('t1', first)
  expect(tracker.shouldWrite('t1', first)).toBe(true)
  tracker.markAttempt('t1', second)
  tracker.markFailed('t1', first)
  expect(tracker.shouldWrite('t1', second)).toBe(false)
})

test('forget 后相同内容重写，retain 移除不在集合的标签', () => {
  const tracker = createRecoveryTracker()
  tracker.markAttempt('t1', snap())
  tracker.markAttempt('t2', snap({ target: 'D:\\b.md' }))
  tracker.forget('t1')
  expect(tracker.shouldWrite('t1', snap())).toBe(true)
  tracker.retain(new Set(['t2']))
  expect(tracker.shouldWrite('t1', snap())).toBe(true)
  expect(tracker.shouldWrite('t2', snap({ target: 'D:\\b.md' }))).toBe(false)
})
```

- [ ] **Step 2: 运行单测确认失败**

Run: `npx vitest run tests/unit/recoveryTracker.test.ts`
Expected: FAIL，找不到模块。

- [ ] **Step 3: 实现 tracker 并接入 `useDocument.ts`**

`recoveryTracker.ts`：内部 `Map<string, RecoverySnapshot>`；比较四个字段是否严格相等；`markAttempt` 存快照对象；`markFailed` 仅当 `same(当前记录, snapshot)` 时删除；`retain` 删除不在 `tabIds` 的键。

`useDocument.ts`：
- `const recoveryTrackerRef = useRef(createRecoveryTracker())`；新增 `RECOVERY_DEBOUNCE_MS = 1000` 与 `recoveryTimerRef`。
- `writeRecoverySnapshot`：先 `const dirtyIds = new Set(current.tabs.filter(t => t.dirty).map(t => t.id)); tracker.retain(dirtyIds)`；对每个脏标签先确定 `untitledId`（必要时 `apply setUntitledRecoveryId`），构造 `snapshot = { target: tab.filePath ?? untitledId, encoding: tab.encoding, lineEnding: tab.lineEnding, markdown }`；`if (!tracker.shouldWrite(tab.id, snapshot)) continue`；`tracker.markAttempt(tab.id, snapshot)`；调用 `window.hypora.writeRecovery(payload).then((ok) => { if (!ok) tracker.markFailed(tab.id, snapshot) }).catch((error) => { tracker.markFailed(tab.id, snapshot); console.error(...) })`。payload 与现有字段一致。
- 新增 `scheduleRecoverySnapshot`：清旧 `recoveryTimerRef`，设 1000ms 后 `writeRecoverySnapshot()`；在 `markEdited`、`onEditorChange`、`onSourceChange` 末尾调用；卸载清理 effect 清除该定时器。
- 失效点：`clearRecoveryForTab` 开头 `tracker.forget(tab.id)`；`performSave` 删除恢复副本处 `tracker.forget(targetId)`；`applyDiskVersion` 开头 `tracker.forget(tabId)`；`discardRecovery` 里对匹配 `entry` 的当前标签逐个 `forget`（文件路径大小写不敏感 / untitled id 相同）；`restoreRecovery` 对待替换的已有标签 `forget(tab.id)`（新标签无缓存）。

- [ ] **Step 4: 补 e2e 并验证**

在 `tests/e2e/recovery.spec.ts` 增加“恢复副本写入及时、静置不重复写且只更新变化的脏标签”，使用 `autoSave: false` 打开两个文件各输入一处，验证：
1. 停止输入后 3 秒内 `listRecoveries()` 返回 2 项；
2. 记录两项 `updatedAt`，等待 5.5 秒后两项 `updatedAt` 都不变（跨过一个 5 秒周期）；
3. 再只编辑当前标签，3 秒内当前项 `updatedAt` 变大，另一项不变。

Run: `npm run build`；`npx vitest run tests/unit/recoveryTracker.test.ts` → 3 passed；`npx playwright test tests/e2e/recovery.spec.ts tests/e2e/tabs.spec.ts` → 全部通过。

- [ ] **Step 5: 提交**

```powershell
git add src/renderer/src/state/recoveryTracker.ts src/renderer/src/useDocument.ts tests/unit/recoveryTracker.test.ts tests/e2e/recovery.spec.ts
git commit -m "fix: write recovery snapshots incrementally and sooner"
```

---

### Task 4: 切换标签保留正文光标

**Files:**
- Create: `src/renderer/src/editor/selection.ts`
- Modify: `src/renderer/src/state/tabsStore.ts`
- Modify: `src/renderer/src/editor/MarkdownEditor.tsx`
- Modify: `src/renderer/src/useDocument.ts`
- Modify: `src/renderer/src/App.tsx`
- Test: `tests/unit/editorSelection.test.ts`
- Test: `tests/unit/tabsStore.test.ts`
- Test: `tests/e2e/tabs.spec.ts`

**Interfaces:**
- Produces:
  - `export type EditorSelection = { anchor: number; head: number }`
  - `export function sameEditorSelection(a: EditorSelection | null, b: EditorSelection | null): boolean`
  - `export function clampEditorSelection(selection: EditorSelection, maxPos: number): EditorSelection`
  - `Tab.selection: EditorSelection | null`；`TabsAction` 的 `snapshot` 增加可选 `selection?: EditorSelection | null`；`EditorSession = { key: number; markdown: string; selection: EditorSelection | null }`
  - `MarkdownEditorHandle.getSelection(): EditorSelection | null`；`MarkdownEditorProps.initialSelection?: EditorSelection | null`

- [ ] **Step 1: 写失败的单测**

`tests/unit/editorSelection.test.ts`：

```ts
import { expect, test } from 'vitest'
import { clampEditorSelection, sameEditorSelection } from '../../src/renderer/src/editor/selection'

test('选区比较与边界夹取', () => {
  expect(sameEditorSelection({ anchor: 2, head: 4 }, { anchor: 2, head: 4 })).toBe(true)
  expect(sameEditorSelection({ anchor: 2, head: 4 }, { anchor: 4, head: 2 })).toBe(false)
  expect(sameEditorSelection(null, undefined as never)).toBe(false)
  expect(clampEditorSelection({ anchor: -3, head: 99 }, 10)).toEqual({ anchor: 0, head: 10 })
  expect(clampEditorSelection({ anchor: 3.9, head: Number.NaN }, 10)).toEqual({ anchor: 3, head: 0 })
  expect(clampEditorSelection({ anchor: 2, head: 4 }, 0)).toEqual({ anchor: 0, head: 0 })
})
```

`tests/unit/tabsStore.test.ts` 增设用例：`snapshot` 带 `selection` 时更新 `selection`，不带时保留原值；`replaceContent` 后 `selection` 为 `null`；`makeTab` 增加 `selection: null`。

- [ ] **Step 2: 运行单测确认失败**

Run: `npx vitest run tests/unit/editorSelection.test.ts tests/unit/tabsStore.test.ts`
Expected: FAIL（模块不存在 / `selection` 字段与行为缺失）。

- [ ] **Step 3: 实现类型、存储与编辑器选区**

- `editor/selection.ts`：`sameEditorSelection` 两边都为 `null` 时返回 `true`，否则对应字段相等；`clampEditorSelection` 将每个值先 `Number.isFinite(v) ? Math.trunc(v) : 0`，再夹取到 `[0, Math.max(0, maxPos)]`。
- `tabsStore.ts`：`Tab` 增加 `selection: EditorSelection | null`；`snapshot` 动作增加可选 `selection`，reducer 仅在 `action.selection !== undefined` 时写入；`replaceContent` 把 `selection` 置 `null`。
- `MarkdownEditor.tsx`：新增 `initialSelection?: EditorSelection | null` prop 并用 ref 保存；句柄实现 `getSelection()`（编辑器未就绪返回 `null`，否则返回 `{anchor: sel.anchor, head: sel.head}`）；`create().then` 中在挂载监听后：若 `initialSelectionRef.current !== null`，用 `clampEditorSelection(..., view.state.doc.content.size)` 夹取，`TextSelection.between(doc.resolve(anchor), doc.resolve(head))` 构造选区并派发带 `addToHistory: false` 的选区事务（构造抛错则忽略，保持默认选区），随后 `view.focus()`；再按现有逻辑恢复 `scrollTop` 与待处理查找。
- `useDocument.ts`：`buildTab` 增加 `selection: null`；`EditorSession` 增加 `selection`；`mountTab(markdown, editorKey, selection = null)` 写入 `selection`；`remountTab(tabId, markdown, selection = null)` 传递；`snapshotActive` 在非源码模式读取 `selection = editorRef.current?.getSelection() ?? active.selection`，若 `markdown`、`scrollTop` 或 `sameEditorSelection(selection, active.selection)` 有变化则把 `selection` 随 `snapshot` 传入（源码模式不传 `selection` 字段）；`switchToTab`、`closeTab` 激活邻居、`toggleSourceMode` 退回所见即所得时调用 `remountTab(..., tab.selection)`；`applyDiskVersion`、`restoreSession`、`openPath` 等 `mountTab` 保持默认 `null`。
- `App.tsx`：`MarkdownEditor` 传 `initialSelection={doc.editorSession.selection}`。

- [ ] **Step 4: 补 e2e 并验证**

`tests/e2e/tabs.spec.ts` 新增“切换标签后光标位置保留并可直接继续输入”：
- 打开 `basic.md` 与第二篇；在第二篇编辑器点击后按 `Control+End`，输入 `X`；点击 `basic` 标签，再点击第二篇标签；不点击编辑区，直接 `page.keyboard.type('Y')`；断言第二篇正文包含 `正文XY`（光标在 X 之后且编辑器已聚焦）。

Run: `npm run build`；`npx vitest run tests/unit/editorSelection.test.ts tests/unit/tabsStore.test.ts`；`npx playwright test tests/e2e/tabs.spec.ts`；相关回归 `npx playwright test tests/e2e/editor.spec.ts tests/e2e/find.spec.ts`。

- [ ] **Step 5: 提交**

```powershell
git add src/renderer/src/editor/selection.ts src/renderer/src/state/tabsStore.ts src/renderer/src/editor/MarkdownEditor.tsx src/renderer/src/useDocument.ts src/renderer/src/App.tsx tests/unit/editorSelection.test.ts tests/unit/tabsStore.test.ts tests/e2e/tabs.spec.ts
git commit -m "feat: keep cursor position when switching tabs"
```

---

### Task 5: 文档、全量验证与打包

**Files:**
- Modify: `README.md`

- [ ] **Step 1: 更新 README**

在“多标签与笔记库”写明切标签保留光标位置；在“文件与图片”恢复副本条目写明停止输入约 1 秒及定期写入有变化的未保存内容。不改无关章节。

- [ ] **Step 2: 全量验证**

Run: `npm run build` → 无错误。
Run: `npm test` → 全部单测通过。
Run: `npx playwright test` → 全量 e2e 通过；已知偶发用例单独复跑确认。
如修改后出现新的稳定失败，先修复再继续。

- [ ] **Step 3: 提交文档**

```powershell
git add README.md docs/superpowers/specs/2026-12-20-startup-recovery-design.md docs/superpowers/plans/2026-12-20-startup-recovery.md
git commit -m "docs: document startup recovery and cursor improvements"
```

- [ ] **Step 4: 推送并重新打包**

Run: `git push origin main`
设置 `ELECTRON_MIRROR` 与 `ELECTRON_BUILDER_BINARIES_MIRROR` 后运行 `npm run dist`；记录安装包大小与 SHA256，并对 `dist/win-unpacked/Hypora.exe` 做冒烟（启动、恢复 2 个标签、切标签继续输入、恢复副本生成）。
