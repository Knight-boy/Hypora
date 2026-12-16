# Hypora 崩溃恢复、窗口状态与打包 实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 补齐设计文档最后三项：未保存内容的定时恢复副本与启动恢复提示、窗口大小和位置持久化（此前计划留待本计划）、electron-builder NSIS 安装包配置与 `.md` 文件关联。

**Architecture:** 恢复副本放在用户数据目录 `recovery/`（`index.json` 元数据 + `<id>.md` 内容），主进程负责读写/清理/启动筛选（磁盘文件 mtime 晚于副本则丢弃，文件已删除或未命名则仍可恢复），IPC 暴露写入、删除、列出、读取、丢弃；渲染进程在文档处于未保存状态时每 5 秒写一次快照（与自动保存开关无关、未命名也写），保存成功或明确丢弃/切换离开后清理副本；启动时把可恢复项列成横幅，用户选择“恢复”或“丢弃”。窗口大小位置存进现有 `Settings.windowBounds`，创建窗口时同步读取并校验（必须在某个显示器工作区内可见），变化防抖保存、关闭时立即保存并等写入完成再退出。打包用 electron-builder 配置写在 `package.json` 的 `build` 字段，目标 NSIS（非一键、可选安装目录）并注册 `.md` 关联，配置本身用单元测试固定。

**Tech Stack:** Electron、electron-vite、React、TypeScript、Vitest、Playwright Electron、electron-builder（新增 devDependency）。

**Spec:** `docs/superpowers/specs/2026-12-16-hypora-design.md`

这是最后一份计划（6），覆盖“错误恢复”“外观和设置”中遗留的窗口大小位置、以及“约束”中的 Windows NSIS 安装包。

## Global Constraints

- 平台：Windows。文件格式 UTF-8，不写隐藏元数据；“不动就不变”。
- 界面文字用中文，代码和提交信息用英文。提交信息用 `feat:`、`fix:`、`test:`、`chore:` 前缀。
- 每个任务结束时 `npm run test` 必须通过，`npm run test:e2e` 也必须通过。现有 92 个单元测试与 82 个端到端测试必须保持通过，除非本计划明确修改它们。
- 安全设置不变：`contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`。
- 恢复副本只能写在用户数据目录（`app.getPath('userData')/recovery/`），不得写进用户的笔记目录，不得写隐藏元数据到 `.md` 文件。
- 恢复副本的 id 在主进程必须严格校验格式（防路径穿越）；`index.json` 损坏时回退为空列表，不崩溃。
- 新增依赖只有任务 4 的 `electron-builder`（devDependency），必须带 `--ignore-scripts` 安装：`npm install --ignore-scripts -D electron-builder@26.18.0`。除此之外不新增依赖。
- 打包产物目录 `dist/` 已在 `.gitignore` 中，不提交安装包。

## Review Focus

1. 崩溃时文档有未保存修改：重启后提示恢复，恢复内容为崩溃前最近一次周期写入，恢复后的文档处于未保存状态，保存后清除恢复副本，再次启动不再提示。→ 任务 2
2. 未命名文档崩溃恢复：重启后可恢复为未命名文档并首次保存（保存后副本清除）；选择丢弃后不再提示。→ 任务 2
3. 崩溃前但磁盘文件比恢复副本更新（文件 mtime 晚于副本 updatedAt）：不提示恢复并清理过期副本；文件已被删除时仍可恢复。→ 任务 1
4. 恢复副本 id 被构造为 `../` 路径穿越时主进程拒绝读取/删除；`index.json` 损坏或条目字段非法时忽略坏数据不崩溃。→ 任务 1
5. 保存成功、切换文档、关闭文档或确认丢弃后恢复副本被清理，不会下次误提示；取消切换/关闭确认时当前文档、恢复副本和横幅都保留。→ 任务 2
6. 窗口位置在副屏或已断开显示器上不可见（与所有显示器工作区重叠不足）时回退默认大小位置，不把窗口放到屏幕外；非法最小尺寸被忽略。→ 任务 3
7. 打包配置：NSIS、可选安装目录、`.md` 关联、产物名；`dist` 目录不进版本库。→ 任务 4

---

### Task 1: 恢复副本存储与主进程 IPC

**Files:**
- Modify: `src/shared/ipc.ts`
- Create: `src/main/lib/recoveryStore.ts`
- Create: `src/main/recovery.ts`
- Modify: `src/main/index.ts`
- Modify: `src/preload/index.ts`, `src/renderer/src/env.d.ts`
- Test: `tests/unit/recoveryStore.test.ts`
- Modify: `tests/unit/indexStartup.test.ts`（按既有模式 mock 新模块）

**Interfaces:**
- Produces（`src/shared/ipc.ts`）：
  - `export type RecoveryKind = 'file' | 'untitled'`
  - `export type RecoveryEntry = { id: string; kind: RecoveryKind; filePath: string | null; title: string; encoding: TextEncoding; lineEnding: LineEnding; updatedAt: number }`
  - `export type RecoveryContent = RecoveryEntry & { markdown: string }`
  - `export type RecoveryWritePayload = { kind: RecoveryKind; filePath: string | null; untitledId?: string; title: string; markdown: string; encoding: TextEncoding; lineEnding: LineEnding }`
  - `export type RecoveryDeletePayload = { kind: RecoveryKind; filePath?: string | null; untitledId?: string }`
  - `IPC` 追加：`writeRecovery: 'recovery:write'`、`deleteRecovery: 'recovery:delete'`、`listRecoveries: 'recovery:list'`、`readRecovery: 'recovery:read'`、`discardRecovery: 'recovery:discard'`。
- Produces（`src/main/lib/recoveryStore.ts`，纯逻辑可单测）：
  - `export function recoveryIdForFile(filePath: string): string` — 把路径中的 `\` 换成 `/` 并转小写后做 sha1，返回 `file-` + 前 16 位十六进制。
  - `export const RECOVERY_FILE_ID = /^file-[0-9a-f]{16}$/`、`export const RECOVERY_UNTITLED_ID = /^untitled-[A-Za-z0-9-]+$/`
  - `export function isRecoveryId(value: unknown): value is string` — 匹配上面任一正则。
  - `export function shouldOfferRecovery(updatedAt: number, diskMtimeMs: number | null): boolean` — `diskMtimeMs === null` 返回 true，否则 `updatedAt > diskMtimeMs`。
  - `export function parseRecoveryWritePayload(value: unknown): RecoveryWritePayload | null` — 校验对象：`kind` 为 `file|untitled`；`markdown`/`title` 为字符串；`encoding` 为 `utf8|utf8-bom`；`lineEnding` 为 `lf|crlf`；`kind === 'file'` 时 `filePath` 为非空字符串且返回 `filePath`、`untitledId: undefined`；`kind === 'untitled'` 时 `untitledId` 匹配 `RECOVERY_UNTITLED_ID`、返回 `filePath: null` 与该 `untitledId`。
  - `export function parseRecoveryIndex(raw: unknown): RecoveryEntry[]` — 读取 `{ entries: unknown[] }` 形式；逐条校验字段（`id` 通过 `isRecoveryId` 且 file 条目 id 匹配 `RECOVERY_FILE_ID`、untitled 条目 id 匹配 `RECOVERY_UNTITLED_ID`；`kind`、`filePath`（file 为非空字符串，untitled 为 null）、`title` 字符串、`encoding`/`lineEnding` 合法、`updatedAt` 为有限数字），非法条目丢弃；整体格式不对返回 `[]`。
  - `export function upsertRecoveryEntry(entries: RecoveryEntry[], entry: RecoveryEntry): RecoveryEntry[]`（同 id 替换否则追加，返回新数组）；`export function removeRecoveryEntry(entries: RecoveryEntry[], id: string): RecoveryEntry[]`。
- Produces（`src/main/recovery.ts`）：
  - 目录 `join(app.getPath('userData'), 'recovery')`，索引 `index.json`（`{ version: 1, entries }`），内容文件 `<id>.md`。
  - 所有文件/索引操作经一个串行队列（`let queue: Promise<void> = Promise.resolve()` 的串行封装）执行，避免并发写坏索引。
  - `writeRecovery(payload: unknown): Promise<boolean>`：校验 → 计算 id（file 用 `recoveryIdForFile(filePath)`，untitled 用 `untitledId`）→ 写 `<id>.md`（UTF-8）→ 读索引、`upsertRecoveryEntry` 写入 `updatedAt: Date.now()` 的条目 → 写索引；失败 `console.error` 并返回 false。
  - `deleteRecovery(payload: unknown): Promise<void>`：解析 `kind` + `filePath`（file）或 `untitledId`（untitled，需 `isRecoveryId` 且以 `untitled-` 开头）→ 从索引移除并 `unlink` 内容文件（忽略不存在）。
  - `listRecoveries(): Promise<RecoveryEntry[]>`：读索引；对每个条目：内容文件不存在则丢弃条目；`kind === 'file'` 且 `filePath` 非空时用 `stat(filePath).mtimeMs`（ENOENT 或其他失败按 `null` 处理，视为可恢复），若 `!shouldOfferRecovery(entry.updatedAt, diskMtimeMs)` 则删除该条目及其内容文件（过期副本）；其余保留；有变化时回写索引；返回按 `updatedAt` 降序排列的条目。
  - `readRecovery(id: unknown): Promise<RecoveryContent | null>`：`isRecoveryId` 不通过返回 null；在索引中找到条目并读 `<id>.md`；读不到返回 null；返回 `{ ...entry, markdown }`。
  - `discardRecovery(id: unknown): Promise<void>`：`isRecoveryId` 不通过直接返回；移除索引条目并删除内容文件。
  - `registerRecoveryIpc(): void`：注册 5 个 `ipcMain.handle`：`writeRecovery` → `writeRecovery(payload)`；`deleteRecovery` → `deleteRecovery(payload)` 返回 undefined；`listRecoveries` → `listRecoveries()`；`readRecovery` → `readRecovery(id)`；`discardRecovery` → `discardRecovery(id)` 返回 undefined。
- Produces（`src/main/index.ts`）：`registerRecoveryIpc()` 在 `app.whenReady` 中调用。
- Produces（`src/preload/index.ts` / `env.d.ts`）：
  - `writeRecovery(payload: RecoveryWritePayload): Promise<boolean>`
  - `deleteRecovery(payload: RecoveryDeletePayload): Promise<void>`
  - `listRecoveries(): Promise<RecoveryEntry[]>`
  - `readRecovery(id: string): Promise<RecoveryContent | null>`
  - `discardRecovery(id: string): Promise<void>`
- `tests/unit/indexStartup.test.ts` 追加 `vi.mock('../../src/main/recovery', () => ({ registerRecoveryIpc: vi.fn() }))`（与 documents/dialogs/export 等模块既有 mock 方式一致）。

- [ ] **Step 1: 写失败的单元测试**

Create `tests/unit/recoveryStore.test.ts`：

```ts
import { expect, test } from 'vitest'
import type { RecoveryEntry } from '../../src/shared/ipc'
import {
  isRecoveryId,
  parseRecoveryIndex,
  parseRecoveryWritePayload,
  recoveryIdForFile,
  removeRecoveryEntry,
  shouldOfferRecovery,
  upsertRecoveryEntry,
} from '../../src/main/lib/recoveryStore'

test('文件恢复副本 id 对路径大小写与分隔符稳定', () => {
  const a = recoveryIdForFile('C:\\Notes\\a.md')
  const b = recoveryIdForFile('c:/notes/a.md')
  expect(a).toBe(b)
  expect(a).toMatch(/^file-[0-9a-f]{16}$/)
  expect(recoveryIdForFile('C:\\Notes\\b.md')).not.toBe(a)
})

test('isRecoveryId 拒绝路径穿越等非法 id', () => {
  expect(isRecoveryId('file-0123456789abcdef')).toBe(true)
  expect(isRecoveryId('untitled-abc-123')).toBe(true)
  expect(isRecoveryId('../index')).toBe(false)
  expect(isRecoveryId('file-zzzz')).toBe(false)
  expect(isRecoveryId('untitled-')).toBe(false)
  expect(isRecoveryId(42)).toBe(false)
})

test('shouldOfferRecovery：磁盘不存在或副本更新才提示', () => {
  expect(shouldOfferRecovery(100, null)).toBe(true)
  expect(shouldOfferRecovery(200, 100)).toBe(true)
  expect(shouldOfferRecovery(100, 200)).toBe(false)
  expect(shouldOfferRecovery(100, 100)).toBe(false)
})

test('parseRecoveryWritePayload 校验字段', () => {
  const file = parseRecoveryWritePayload({
    kind: 'file',
    filePath: 'C:\\a.md',
    title: 'a.md',
    markdown: '# x',
    encoding: 'utf8',
    lineEnding: 'lf',
  })
  expect(file).toMatchObject({ kind: 'file', filePath: 'C:\\a.md', encoding: 'utf8', lineEnding: 'lf' })
  const untitled = parseRecoveryWritePayload({
    kind: 'untitled',
    filePath: null,
    untitledId: 'untitled-abc-123',
    title: '未命名',
    markdown: 'x',
    encoding: 'utf8-bom',
    lineEnding: 'crlf',
  })
  expect(untitled).toMatchObject({ kind: 'untitled', filePath: null, untitledId: 'untitled-abc-123' })
  expect(parseRecoveryWritePayload({ ...file, filePath: '' })).toBeNull()
  expect(parseRecoveryWritePayload({ kind: 'untitled', untitledId: '../evil', title: 'x', markdown: 'x', encoding: 'utf8', lineEnding: 'lf' })).toBeNull()
  expect(parseRecoveryWritePayload({ ...file, encoding: 'gbk' })).toBeNull()
  expect(parseRecoveryWritePayload({ ...file, lineEnding: 'cr' })).toBeNull()
  expect(parseRecoveryWritePayload({ ...file, markdown: 1 })).toBeNull()
  expect(parseRecoveryWritePayload(null)).toBeNull()
})

test('parseRecoveryIndex 过滤非法条目与损坏数据', () => {
  const good: RecoveryEntry = {
    id: 'file-0123456789abcdef',
    kind: 'file',
    filePath: 'C:\\a.md',
    title: 'a.md',
    encoding: 'utf8',
    lineEnding: 'lf',
    updatedAt: 123,
  }
  expect(parseRecoveryIndex({ entries: [good, { id: '../x' }, 'bad', { ...good, id: 'untitled-abc-123' }] })).toEqual([good])
  expect(parseRecoveryIndex(null)).toEqual([])
  expect(parseRecoveryIndex({})).toEqual([])
  expect(parseRecoveryIndex('bad')).toEqual([])
})

test('upsert 与 remove 返回新数组', () => {
  const base: RecoveryEntry = {
    id: 'file-0123456789abcdef',
    kind: 'file',
    filePath: 'C:\\a.md',
    title: 'a.md',
    encoding: 'utf8',
    lineEnding: 'lf',
    updatedAt: 1,
  }
  const added = upsertRecoveryEntry([], base)
  expect(added).toEqual([base])
  const updated = upsertRecoveryEntry(added, { ...base, updatedAt: 2 })
  expect(updated).toHaveLength(1)
  expect(updated[0].updatedAt).toBe(2)
  expect(updated).not.toBe(added)
  expect(removeRecoveryEntry(updated, base.id)).toEqual([])
  expect(updated).toHaveLength(1)
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/unit/recoveryStore.test.ts`
Expected: FAIL，找不到模块 `main/lib/recoveryStore`。

- [ ] **Step 3: 实现共享类型、`recoveryStore.ts`、`recovery.ts`、preload/env 与主进程注册**

按 Interfaces 实现；在 `src/main/index.ts` 的 `app.whenReady` 中调用 `registerRecoveryIpc()`，并更新 `tests/unit/indexStartup.test.ts` 的 mock。

- [ ] **Step 4: 运行测试确认通过**

Run: `npx vitest run tests/unit/recoveryStore.test.ts tests/unit/indexStartup.test.ts`
Expected: PASS（全部通过）。再运行 `npm run build` 确认类型检查通过。

- [ ] **Step 5: 运行全部测试并提交**

Run: `npm run test; npm run test:e2e`
Expected: 全部通过。

```powershell
git add src/shared/ipc.ts src/main/lib/recoveryStore.ts src/main/recovery.ts src/main/index.ts src/preload/index.ts src/renderer/src/env.d.ts tests/unit/recoveryStore.test.ts tests/unit/indexStartup.test.ts
git commit -m "feat: store and expose crash recovery copies"
```

---

### Task 2: 渲染进程周期写入与启动恢复提示

**Files:**
- Modify: `src/renderer/src/state/documentStore.ts`
- Modify: `src/renderer/src/useDocument.ts`, `src/renderer/src/App.tsx`
- Modify: `tests/unit/documentStore.test.ts`（追加）
- Modify: `tests/e2e/helpers.ts`（新增 `launchAppWithUserData`）
- Test: `tests/e2e/recovery.spec.ts`

**Interfaces:**
- Consumes: 任务 1 的 `window.hypora.writeRecovery/deleteRecovery/listRecoveries/readRecovery/discardRecovery`、`RecoveryEntry` 类型；现有 `mountContent`、`prepareToLeaveDocument`、`stateRef`、`savedMarkdownRef`、`diskBaselineRef`、`recordRecentDocument`、`clearAutosaveTimer`、`updateExternalChange`、`showNotice`。
- Produces（`documentStore.ts`）：`DocumentAction` 追加 `{ type: 'recovered'; filePath: string | null; encoding: TextEncoding; lineEnding: LineEnding }`，reducer 返回 `{ kind: 'doc', filePath, dirty: true, encoding, lineEnding, saveError: null }`。
- Produces（`useDocument.ts`）：
  - `const RECOVERY_INTERVAL_MS = 5000`。
  - `UseDocument` 新增：`recoveries: RecoveryEntry[]`、`restoreRecovery(entry: RecoveryEntry): Promise<void>`、`discardRecovery(entry: RecoveryEntry): Promise<void>`。
  - 状态与 ref：`const [recoveries, setRecoveries] = useState<RecoveryEntry[]>([])`；`const recoveryUntitledIdRef = useRef<string | null>(null)`。
  - `clearRecoveryForState(current: DocumentState): void`（`useCallback([])`）：`current.kind !== 'doc'` 直接返回；`current.filePath !== null` → `void window.hypora.deleteRecovery({ kind: 'file', filePath: current.filePath }).catch(console.error)`；否则若 `recoveryUntitledIdRef.current !== null` → 取该 id 置空 ref 后 `void window.hypora.deleteRecovery({ kind: 'untitled', untitledId }).catch(console.error)`。
  - `writeRecoverySnapshot = useCallback((): void => { … }, [])`：`current = stateRef.current`；非 doc 或 `!current.dirty` 返回；`editor = editorRef.current` 为空返回；`markdown = editor.getMarkdown()`；`current.filePath !== null` → `writeRecovery({ kind: 'file', filePath: current.filePath, title: baseNameOf(current.filePath), markdown, encoding: current.encoding, lineEnding: current.lineEnding })`；否则 `recoveryUntitledIdRef.current ??= \`untitled-${crypto.randomUUID()}\`` 并 `writeRecovery({ kind: 'untitled', filePath: null, untitledId, title: '未命名', markdown, encoding: current.encoding, lineEnding: current.lineEnding })`；都 `.catch((error) => console.error('[Hypora] 写入恢复副本失败', error))`。注意恢复副本与 `autoSave` 开关无关，未命名文档也写。
  - 定时器 `useEffect`：`setInterval(() => writeRecoverySnapshot(), RECOVERY_INTERVAL_MS)`，清理时 `clearInterval`。
  - 启动加载 `useEffect`：`window.hypora.listRecoveries().then(setRecoveries).catch(console.error)`（组件卸载后不 setState，用局部 `disposed` 标志）。
  - 保存成功清理：`performSave` 中写入成功后（`recordRecentDocument(filePath)` 附近）：若保存前 `current.filePath === null`（未命名首次保存）且有 `recoveryUntitledIdRef.current` → `deleteRecovery({ kind: 'untitled', untitledId })` 并置空 ref；对最终 `filePath` 调用 `deleteRecovery({ kind: 'file', filePath })`；同时从 `recoveries` 状态里移除 `kind === 'file'` 且 `filePath` 与保存路径不区分大小写相等的条目，以及刚才删除的 untitled id 条目。所有清理 `.catch(console.error)`。
  - 切换/关闭清理：`openPath`、`createNew`、`closeDocument` 在 `prepareToLeaveDocument()` 返回 true 之后，先对离开前的 `stateRef.current` 调用 `clearRecoveryForState(...)` 并 `recoveryUntitledIdRef.current = null`（对 `createNew` 之后的新未命名文档，首次写快照时会生成新 id）；`applyDiskVersion`（载入磁盘版本）同样清理该文件恢复副本并清空 untitled ref。
  - `restoreRecovery(entry)`：`if (!(await prepareToLeaveDocument())) return`；对离开前文档执行 `clearRecoveryForState` 并清空 untitled ref；`const content = await window.hypora.readRecovery(entry.id).catch(console.error → null)`；为 null 时从 `recoveries` 移除该条目并返回；`clearAutosaveTimer()`、`openRequestRef.current += 1`、`docSessionRef.current += 1`、清 `openError`/`notice`/`externalChange`；`try { await window.hypora.clearCurrentDocument() } catch {}`；
    - file 条目（`entry.kind === 'file' && entry.filePath !== null`）：尝试 `const disk = await window.hypora.readDocument(entry.filePath)`（成功则取 `disk.content`、`disk.encoding`、`disk.lineEnding`，并借此让主进程武装文件监听；失败用条目自带的 encoding/lineEnding、磁盘基线为 ''）；`savedMarkdownRef.current = diskBaselineRef.current = diskContent ?? ''`；`mountContent(content.markdown)`；`dispatch({ type: 'recovered', filePath: entry.filePath, encoding, lineEnding })`；`recordRecentDocument(entry.filePath)`。
    - untitled 条目：`recoveryUntitledIdRef.current = entry.id`；`savedMarkdownRef.current = ''`、`diskBaselineRef.current = ''`；`mountContent(content.markdown)`；`dispatch({ type: 'recovered', filePath: null, encoding: entry.encoding, lineEnding: entry.lineEnding })`。
    - 最后 `setRecoveries((list) => list.filter((item) => item.id !== entry.id))`。
  - `discardRecovery(entry)`：`await window.hypora.discardRecovery(entry.id).catch(console.error)`；`setRecoveries((list) => list.filter((item) => item.id !== entry.id))`。
  - `runMenuAction` 无新增分支。返回值加入 `recoveries`、`restoreRecovery`、`discardRecovery`。
- Produces（`App.tsx`）：在状态栏下方（external-banner 附近）当 `doc.recoveries.length > 0` 时渲染 `div.recovery-banner`（`role="alert"`），使用警告色 CSS 变量做内联样式；内部每个 `entry` 渲染 `span.recovery-item`，包含 `span.recovery-title`（文本 `entry.title`）和两个按钮“恢复”“丢弃”（分别调用 `void doc.restoreRecovery(entry)`、`void doc.discardRecovery(entry)`）。
- Produces（`tests/e2e/helpers.ts`）：
  - `export async function launchAppWithUserData(userDataDir: string, ...args: string[]): Promise<ElectronApplication>` — 与现有 `launchApp` 相同，但 `--user-data-dir` 用传入目录。
  - `export async function launchApp(...args: string[]): Promise<ElectronApplication> { return launchAppWithUserData(tmpDir(), ...args) }`。

- [ ] **Step 1: 写失败的单元测试**

在 `tests/unit/documentStore.test.ts` 追加：

```ts
test('recovered 动作把文档标记为未保存并保留文件身份', () => {
  const named = documentReducer({ kind: 'empty' }, {
    type: 'recovered',
    filePath: 'D:\\notes\\a.md',
    encoding: 'utf8-bom',
    lineEnding: 'crlf',
  })
  expect(named).toEqual({
    kind: 'doc',
    filePath: 'D:\\notes\\a.md',
    dirty: true,
    encoding: 'utf8-bom',
    lineEnding: 'crlf',
    saveError: null,
  })
  const untitled = documentReducer({ kind: 'empty' }, {
    type: 'recovered',
    filePath: null,
    encoding: 'utf8',
    lineEnding: 'lf',
  })
  expect(untitled).toMatchObject({ kind: 'doc', filePath: null, dirty: true })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/unit/documentStore.test.ts`
Expected: FAIL：reducer 不识别 `recovered` 动作（返回值不是预期文档状态）。

- [ ] **Step 3: 实现 reducer 动作、`useDocument` 恢复逻辑与 `App.tsx` 横幅**

按 Interfaces 实现。注意所有 IPC 清理调用用 `.catch(() => console.error(...))`，不要让清理失败打断保存/切换流程。

- [ ] **Step 4: 更新 e2e helpers 并写恢复端到端测试**

按 Interfaces 修改 `tests/e2e/helpers.ts`。

Create `tests/e2e/recovery.spec.ts`：

```ts
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { copyFixture, launchAppWithUserData, tmpDir } from './helpers'

test.setTimeout(90000)

test('文件文档崩溃后可恢复，保存后清除恢复副本且不再提示', async () => {
  const userData = tmpDir()
  const file = await copyFixture('basic.md')
  const app1 = await launchAppWithUserData(userData, file)
  const page1 = await app1.firstWindow()
  await expect(page1.locator('#app .ProseMirror table')).toBeVisible()
  await page1.evaluate(() => window.hypora.updateSettings({ autoSave: false }))
  await page1.reload()
  await expect(page1.locator('#app .ProseMirror table')).toBeVisible()
  await page1.locator('#app .ProseMirror').click()
  await page1.keyboard.press('Control+End')
  await page1.keyboard.insertText('崩溃前的内容')
  await expect
    .poll(() => page1.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)), { timeout: 15000 })
    .toBe(1)
  expect(readFileSync(file, 'utf8')).not.toContain('崩溃前的内容')
  app1.process().kill()
  await app1.close().catch(() => undefined)

  const app2 = await launchAppWithUserData(userData)
  const page2 = await app2.firstWindow()
  await expect(page2.locator('.recovery-item')).toHaveCount(1)
  await expect(page2.locator('.recovery-item')).toContainText('basic')
  await page2.locator('.recovery-item button', { hasText: '恢复' }).click()
  await expect(page2.locator('#app .ProseMirror')).toContainText('崩溃前的内容')
  await expect(page2.locator('#app .status-dirty')).toBeVisible()
  await expect(page2.locator('.recovery-banner')).toHaveCount(0)
  await page2.keyboard.press('Control+S')
  await expect.poll(() => readFileSync(file, 'utf8')).toContain('崩溃前的内容')
  await expect
    .poll(() => page2.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)))
    .toBe(0)
  await app2.close()

  const app3 = await launchAppWithUserData(userData)
  const page3 = await app3.firstWindow()
  await expect(page3.getByRole('heading', { name: 'Hypora' })).toBeVisible()
  await expect(page3.locator('.recovery-banner')).toHaveCount(0)
  await app3.close()
})

test('未命名文档崩溃后可恢复并首次保存；丢弃后清除恢复副本', async () => {
  const userData = tmpDir()
  const app1 = await launchAppWithUserData(userData)
  const page1 = await app1.firstWindow()
  await expect(page1.locator('#app')).toBeVisible()
  await page1.keyboard.press('Control+N')
  await expect(page1.locator('#app .ProseMirror')).toBeVisible()
  await page1.locator('#app .ProseMirror').click()
  await page1.keyboard.type('未命名恢复内容')
  await expect
    .poll(() => page1.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)), { timeout: 15000 })
    .toBe(1)
  app1.process().kill()
  await app1.close().catch(() => undefined)

  const app2 = await launchAppWithUserData(userData)
  const page2 = await app2.firstWindow()
  await expect(page2.locator('.recovery-item')).toHaveCount(1)
  await page2.locator('.recovery-item button', { hasText: '恢复' }).click()
  await expect(page2.locator('#app .ProseMirror')).toContainText('未命名恢复内容')
  await expect(page2.locator('#app .status-file')).toHaveText('未命名')
  const target = join(tmpDir(), 'recovered.md')
  await app2.evaluate(({ dialog }, t) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: t })
  }, target)
  await page2.keyboard.press('Control+S')
  await expect.poll(() => readFileSync(target, 'utf8')).toContain('未命名恢复内容')
  await expect
    .poll(() => page2.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)))
    .toBe(0)
  await app2.close()

  const app3 = await launchAppWithUserData(userData)
  const page3 = await app3.firstWindow()
  await expect(page3.locator('#app')).toBeVisible()
  await page3.keyboard.press('Control+N')
  await expect(page3.locator('#app .ProseMirror')).toBeVisible()
  await page3.locator('#app .ProseMirror').click()
  await page3.keyboard.type('应被丢弃的内容')
  await expect
    .poll(() => page3.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)), { timeout: 15000 })
    .toBe(1)
  app3.process().kill()
  await app3.close().catch(() => undefined)

  const app4 = await launchAppWithUserData(userData)
  const page4 = await app4.firstWindow()
  await expect(page4.locator('.recovery-item')).toHaveCount(1)
  await page4.locator('.recovery-item button', { hasText: '丢弃' }).click()
  await expect(page4.locator('.recovery-item')).toHaveCount(0)
  await expect
    .poll(() => page4.evaluate(() => window.hypora.listRecoveries().then((list) => list.length)))
    .toBe(0)
  await app4.close()
})
```

- [ ] **Step 5: 运行单元测试**

Run: `npx vitest run tests/unit/documentStore.test.ts`
Expected: PASS。

- [ ] **Step 6: 构建并运行端到端测试**

Run: `npm run build; npx playwright test tests/e2e/recovery.spec.ts`
Expected: 2 passed。说明：测试依赖 5 秒恢复周期，单个测试约 10–20 秒；`app.process().kill()` 模拟崩溃。若 `app.close()` 在进程已杀死后抛错/卡住，捕获后继续（`await app.close().catch(() => undefined)`），必要时在报告说明。

- [ ] **Step 7: 运行全部测试并提交**

Run: `npm run test; npm run test:e2e`
Expected: 全部通过。

```powershell
git add src/renderer/src/state/documentStore.ts src/renderer/src/useDocument.ts src/renderer/src/App.tsx tests/unit/documentStore.test.ts tests/e2e/helpers.ts tests/e2e/recovery.spec.ts
git commit -m "feat: write recovery snapshots periodically and offer restore on startup"
```

---

### Task 3: 窗口大小和位置持久化

**Files:**
- Modify: `src/shared/settings.ts`
- Create: `src/main/lib/windowBounds.ts`
- Create: `src/main/windowBounds.ts`
- Modify: `src/main/index.ts`
- Modify: `tests/unit/settings.test.ts`（追加）, `tests/unit/indexStartup.test.ts`
- Create: `tests/unit/windowBounds.test.ts`, `tests/e2e/window-bounds.spec.ts`

**Interfaces:**
- Produces（`src/shared/settings.ts`）：
  - `export type WindowBounds = { x: number; y: number; width: number; height: number; maximized: boolean }`
  - `export const MIN_WINDOW_WIDTH = 400`、`export const MIN_WINDOW_HEIGHT = 300`
  - `export function normalizeWindowBounds(value: unknown): WindowBounds | null`：对象且 `x`/`y` 为有限整数、`width`/`height` 为整数且 `width >= MIN_WINDOW_WIDTH`、`height >= MIN_WINDOW_HEIGHT`、`maximized` 为 boolean，返回只含这些字段的对象；否则 null。
  - `Settings` 新增 `windowBounds: WindowBounds | null`；`DEFAULT_SETTINGS.windowBounds = null`；`mergeSettings` 校验：patch 中 `windowBounds === null` 时接受 null；`normalizeWindowBounds(patch.windowBounds)` 非空时接受；否则保持原值。
- Produces（`src/main/lib/windowBounds.ts`，纯逻辑可单测）：
  - `export type Rect = { x: number; y: number; width: number; height: number }`
  - `export function isBoundsVisible(bounds: Rect, workAreas: readonly Rect[]): boolean` — 与任一工作区区域的水平交集宽度 `>= 100` 且垂直交集高度 `>= 100` 返回 true，否则 false。
- Produces（`src/main/windowBounds.ts`，Electron 胶水层）：
  - `export function initialWindowBounds(): WindowBounds | null`：同步读 `join(app.getPath('userData'), 'settings.json')`（异常返回 null），取 `windowBounds` 经 `normalizeWindowBounds` 后，再用 `screen.getAllDisplays().map((d) => d.workArea)` 检查 `isBoundsVisible`，不可见返回 null。
  - `export function trackWindowBounds(win: BrowserWindow): void`：监听 `resize`/`move`，400ms 防抖后保存；监听 `close` 立即取消定时器并保存。保存内容为 `{ ...win.getNormalBounds(), maximized: win.isMaximized() }`，经 `updateSettings({ windowBounds })` 串行写入（把 promise 串到模块级 `pending` 链，失败只 `console.error`）。
  - `export function flushPendingBounds(): Promise<void>`：返回当前 `pending` 链，供退出前等待。
- Produces（`src/main/index.ts`）：
  - `createWindow` 开头 `const bounds = initialWindowBounds()`；`BrowserWindow` 选项 `width: bounds?.width ?? 1000`、`height: bounds?.height ?? 700`，有 bounds 时加 `x: bounds.x, y: bounds.y`；创建后 `if (bounds?.maximized) mainWindow.maximize()`；`trackWindowBounds(mainWindow)`。
  - `app.on('window-all-closed', () => { void flushPendingBounds().finally(() => { app.quit() }) })`。
  - `tests/unit/indexStartup.test.ts` 追加 mock：`vi.mock('../../src/main/windowBounds', () => ({ initialWindowBounds: () => null, trackWindowBounds: vi.fn(), flushPendingBounds: () => Promise.resolve() }))`（mock 的 BrowserWindow 类没有 `on` 方法，所以必须 mock 此模块）。

- [ ] **Step 1: 写失败的单元测试**

在 `tests/unit/settings.test.ts` 追加：

```ts
test('合并设置校验 windowBounds', () => {
  const base = { ...DEFAULT_SETTINGS }
  const bounds = { x: 10, y: 20, width: 800, height: 600, maximized: false }
  expect(mergeSettings(base, { windowBounds: bounds })).toMatchObject({ windowBounds: bounds })
  expect(mergeSettings({ ...base, windowBounds: bounds }, { windowBounds: null })).toMatchObject({ windowBounds: null })
  expect(mergeSettings({ ...base, windowBounds: bounds }, { windowBounds: { x: 0, y: 0, width: 100, height: 100, maximized: false } })).toMatchObject({ windowBounds: bounds })
  expect(mergeSettings({ ...base, windowBounds: bounds }, { windowBounds: { x: 0.5, y: 0, width: 800, height: 600, maximized: false } })).toMatchObject({ windowBounds: bounds })
  expect(normalizeWindowBounds(null)).toBeNull()
  expect(normalizeWindowBounds({ x: 0, y: 0, width: 400, height: 300, maximized: true, extra: 1 })).toEqual({ x: 0, y: 0, width: 400, height: 300, maximized: true })
})
```

Create `tests/unit/windowBounds.test.ts`：

```ts
import { expect, test } from 'vitest'
import { isBoundsVisible } from '../../src/main/lib/windowBounds'

const display = { x: 0, y: 0, width: 1920, height: 1080 }

test('窗口与显示器工作区有足够重叠才算可见', () => {
  expect(isBoundsVisible({ x: 100, y: 100, width: 800, height: 600 }, [display])).toBe(true)
  expect(isBoundsVisible({ x: 2000, y: 100, width: 800, height: 600 }, [display])).toBe(false)
  expect(isBoundsVisible({ x: 1900, y: 100, width: 800, height: 600 }, [display])).toBe(false)
  expect(isBoundsVisible({ x: 1850, y: 100, width: 800, height: 600 }, [display])).toBe(true)
  expect(isBoundsVisible({ x: -700, y: 100, width: 800, height: 600 }, [display])).toBe(true)
  expect(isBoundsVisible({ x: 2100, y: 100, width: 800, height: 600 }, [display, { x: 2000, y: 0, width: 1280, height: 1024 }])).toBe(true)
})
```

注意 `settings.test.ts` 顶部导入需补 `normalizeWindowBounds`。

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/unit/settings.test.ts tests/unit/windowBounds.test.ts`
Expected: FAIL（字段/函数不存在）。

- [ ] **Step 3: 实现设置校验与窗口边界模块**

按 Interfaces 实现 `shared/settings.ts`、`main/lib/windowBounds.ts`、`main/windowBounds.ts`、`main/index.ts`，并更新 `tests/unit/indexStartup.test.ts` mock。

- [ ] **Step 4: 运行单元测试确认通过**

Run: `npx vitest run tests/unit/settings.test.ts tests/unit/windowBounds.test.ts tests/unit/indexStartup.test.ts`
Expected: PASS。再运行 `npm run build` 确认类型检查通过。

- [ ] **Step 5: 写端到端测试**

Create `tests/e2e/window-bounds.spec.ts`：

```ts
import { expect, test } from '@playwright/test'
import { launchAppWithUserData, tmpDir } from './helpers'

test('窗口大小与位置保存并在下次启动时恢复', async () => {
  const userData = tmpDir()
  const target = { x: 60, y: 60, width: 800, height: 560 }
  const app1 = await launchAppWithUserData(userData)
  const page1 = await app1.firstWindow()
  await expect(page1.locator('#app')).toBeVisible()
  await app1.evaluate(({ BrowserWindow }, rect) => {
    const win = BrowserWindow.getAllWindows()[0]
    win.unmaximize()
    win.setBounds(rect)
  }, target)
  await page1.waitForTimeout(900)
  const saved = await page1.evaluate(() => window.hypora.getSettings().then((s) => s.windowBounds))
  expect(saved).toMatchObject(target)
  await app1.close()

  const app2 = await launchAppWithUserData(userData)
  const page2 = await app2.firstWindow()
  await expect(page2.locator('#app')).toBeVisible()
  const restored = await app2.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getNormalBounds())
  expect(restored).toMatchObject(target)
  await app2.close()
})
```

- [ ] **Step 6: 构建并运行端到端测试**

Run: `npm run build; npx playwright test tests/e2e/window-bounds.spec.ts`
Expected: 1 passed。若 Windows DPI 缩放导致恢复后的坐标/尺寸有 1–4 像素差异，把断言改为逐个字段在 ±4 内（`expect(Math.abs(restored.x - target.x)).toBeLessThanOrEqual(4)` 等）并在报告说明。

- [ ] **Step 7: 运行全部测试并提交**

Run: `npm run test; npm run test:e2e`
Expected: 全部通过。

```powershell
git add src/shared/settings.ts src/main/lib/windowBounds.ts src/main/windowBounds.ts src/main/index.ts tests/unit/settings.test.ts tests/unit/windowBounds.test.ts tests/unit/indexStartup.test.ts tests/e2e/window-bounds.spec.ts
git commit -m "feat: persist and restore window bounds"
```

---

### Task 4: NSIS 打包配置与 `.md` 关联

**Files:**
- Modify: `package.json`, `package-lock.json`
- Test: `tests/unit/packagingConfig.test.ts`

**Interfaces:**
- Consumes: 现有 `out/main/index.js`、`out/preload/index.js`、`out/renderer/index.html` 构建产物（主进程/预加载/渲染进程均已由 electron-vite 打包，运行时不需要额外 node_modules）。
- Produces（`package.json`）：
  - `scripts.dist`: `"npm run build && electron-builder --win nsis"`
  - `devDependencies.electron-builder`: `"^26.18.0"`
  - `build` 配置对象：

```json
{
  "appId": "com.hypora.app",
  "productName": "Hypora",
  "directories": { "output": "dist" },
  "files": ["out/**/*", "package.json"],
  "win": {
    "target": [{ "target": "nsis", "arch": ["x64"] }],
    "artifactName": "Hypora-Setup-${version}.${ext}"
  },
  "nsis": {
    "oneClick": false,
    "perMachine": false,
    "allowToChangeInstallationDirectory": true,
    "createDesktopShortcut": true,
    "createStartMenuShortcut": true,
    "shortcutName": "Hypora"
  },
  "fileAssociations": [
    { "ext": "md", "name": "Markdown", "description": "Markdown 文档", "role": "Editor" }
  ]
}
```

- 决策：`.md` 关联由安装程序注册 Hypora 为处理程序（右键“打开方式”可见）；不在安装程序里强制把 Hypora 设为默认编辑器，用户可在 Windows 设置里自行选择。图标暂用 Electron 默认图标（无自定义图标素材）。

- [ ] **Step 1: 写失败的单元测试**

Create `tests/unit/packagingConfig.test.ts`：

```ts
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'

const pkg = JSON.parse(readFileSync(join(__dirname, '../../package.json'), 'utf8')) as {
  main: string
  scripts: Record<string, string>
  devDependencies: Record<string, string>
  build?: Record<string, any>
}

test('打包配置：NSIS 安装包、可选安装目录与 .md 文件关联', () => {
  expect(pkg.main).toBe('./out/main/index.js')
  expect(pkg.scripts.dist).toContain('electron-builder')
  expect(pkg.scripts.dist).toContain('--win nsis')
  expect(pkg.devDependencies['electron-builder']).toBeTruthy()
  expect(pkg.build).toBeDefined()
  const build = pkg.build!
  expect(build.productName).toBe('Hypora')
  expect(build.appId).toBe('com.hypora.app')
  expect(build.directories?.output).toBe('dist')
  expect(build.files).toContain('out/**/*')
  expect(build.win?.target).toEqual([{ target: 'nsis', arch: ['x64'] }])
  expect(build.win?.artifactName).toBe('Hypora-Setup-${version}.${ext}')
  expect(build.nsis?.oneClick).toBe(false)
  expect(build.nsis?.allowToChangeInstallationDirectory).toBe(true)
  expect(build.fileAssociations).toEqual(expect.arrayContaining([expect.objectContaining({ ext: 'md' })]))
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/unit/packagingConfig.test.ts`
Expected: FAIL：`pkg.build` 未定义、`scripts.dist` 不存在。

- [ ] **Step 3: 安装 electron-builder 并写入打包配置**

Run：

```powershell
npm install --ignore-scripts -D electron-builder@26.18.0
```

按 Interfaces 修改 `package.json`（`scripts.dist`、`build` 对象；electron-builder 由安装命令自动加入 devDependencies）。确认 `node_modules/electron/dist/electron.exe` 仍存在。

- [ ] **Step 4: 运行单元测试确认通过**

Run: `npx vitest run tests/unit/packagingConfig.test.ts`
Expected: PASS。

- [ ] **Step 5: 尝试真实打包（受网络限制时记录）**

Run: `npm run dist`（可能耗时数分钟；若在本环境因下载 winCodeSign/nsis 工具或 Electron 压缩包失败，把完整错误输出记入报告，视为环境限制，不阻塞配置任务，但要在最终消息中明确写出安装包尚未实际生成、需在可联网环境手工复验）。

Expected：若成功，`dist/` 下生成 `Hypora-Setup-0.1.0.exe`，`Test-Path 'dist\Hypora-Setup-0.1.0.exe'` 为 True（`dist/` 已在 `.gitignore` 中，不提交）。

- [ ] **Step 6: 运行全部测试并提交**

Run: `npm run test; npm run test:e2e`
Expected: 全部通过。

```powershell
git add package.json package-lock.json tests/unit/packagingConfig.test.ts
git commit -m "chore: configure NSIS packaging and markdown file association"
```

---

## 完成标准

- `npm run test` 全部通过；`npm run test:e2e` 全部通过（现有 92 单元 + 82 端到端保持通过，并新增本计划测试）。
- 新依赖只有 devDependency `electron-builder@26.18.0`（及其传递依赖），用 `--ignore-scripts` 安装。
- 恢复副本：文档有未保存修改时每 5 秒写入 `userData/recovery/`（与自动保存开关无关、未命名也写）；正常保存/切换/关闭丢弃后清理；崩溃重启后列出可恢复项（磁盘文件更新的过期副本自动清理、文件删除仍可恢复），可恢复（文件保持未保存状态或恢复为未命名）或丢弃；坏 id / 损坏索引不崩溃。
- 窗口大小和位置保存进 `settings.json` 的 `windowBounds`，下次启动恢复，不可见位置回退默认；退出前等待保存完成。
- `package.json` 含 NSIS 打包配置与 `.md` 文件关联，单元测试固定；`npm run dist` 在可联网环境生成安装包（本环境若网络受限须如实说明）。
- 仍需人工确认（无法自动化）：真实死亡（任务管理器结束进程/断电）后恢复副本与提示；恢复未命名文档含待处理图片时的表现；安装包在干净 Windows 机器上的安装/卸载、“打开方式”与双击 `.md` 打开、桌面/开始菜单快捷方式；实际安装包体积与启动速度。
