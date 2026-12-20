# 文件管理实施计划（第四批 A）

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 在文件树中完成新建、重命名、删除（回收站）与拖拽移动，并让打开中的标签、恢复副本和 watcher 始终与磁盘路径一致。

**Architecture:** 名称与路径规则放进共享纯函数 `src/shared/vaultOperations.ts`；文件操作作为受限 IPC 放在 `src/main/vault.ts`；`tabsStore` 增加 `relocate` 动作，`useDocument` 负责脏标签/外部修改拦截、标签重定位与删除同步；`VaultTree` 只负责右键菜单、内联输入与拖拽交互。

**Tech Stack:** Electron + React + TypeScript + Vitest + Playwright。

**Spec:** `docs/superpowers/specs/2026-12-20-file-management-design.md`

## Global Constraints

- 仅 UTF-8，保留 BOM；非 UTF-8 拒绝；“不动就不变”。
- 唯一最终用户；不丢数据优先；界面中文；代码、注释、提交英文。
- 提交前缀 `feat:`/`fix:`/`test:`/`chore:`/`docs:`；不合并分支；推送 `origin/main` 已获授权。
- 未经允许不运行 `npm install`；本批不新增依赖。
- 中文输入法：不在组合输入期间改写内容或拦截按键。
- 每项先写失败测试并确认失败，再实现、验证、提交。
- 非目标：目录操作时迁移其下标签、目录拖拽、永久删除、撤销文件操作、文件树键盘导航、`Ctrl+P`、全库搜索。

## Review Focus

1. 大小写不同的同名文件（Windows 同一个文件）被误判为可重命名/可移动，导致覆盖或无限提示 —— `vaultOperations` 的 `isPathInside` 大小写用例 + 主进程存在性检查（Task 1/2）。
2. `C:\vault2` 被当成 `C:\vault` 的子路径，或用 `..` 逃出笔记库 —— `isPathInside` 单测（Task 1）。
3. 有未保存修改的标签对应文件被重命名/移动/删除，崩溃后恢复副本写回旧路径 —— e2e 脏标签拒绝用例（Task 4/5/6）。
4. 重命名打开中的文件后，旧路径恢复副本和 watcher 未清理，外部修改提示仍指向旧文件 —— 标签重定位实现 + e2e（Task 3/5）。
5. 重命名/移动时目标已存在，Windows `rename` 覆盖目标文件造成数据丢失 —— 主进程先检查目标存在（Task 2）。

---

### Task 1: 共享名称与路径规则

**Files:**
- Create: `src/shared/vaultOperations.ts`
- Test: `tests/unit/vaultOperations.test.ts`

**Interfaces:**
- Produces:
  - `normalizeNoteName(input: string): string`
  - `validateEntryName(name: string): string | null`（返回中文错误或 `null`）
  - `isPathInside(parent: string, child: string): boolean`

- [x] **Step 1: 写失败的单测**

```ts
import { expect, test } from 'vitest'
import { isPathInside, normalizeNoteName, validateEntryName } from '../../src/shared/vaultOperations'

test('normalizeNoteName 去空白并补 .md', () => {
  expect(normalizeNoteName('  笔记 ')).toBe('笔记.md')
  expect(normalizeNoteName('a.MD')).toBe('a.MD')
  expect(normalizeNoteName('   ')).toBe('')
})

test('validateEntryName 拒绝 Windows 非法名称', () => {
  expect(validateEntryName('笔记.md')).toBeNull()
  expect(validateEntryName('我的 笔记-2.md')).toBeNull()
  expect(validateEntryName('')).not.toBeNull()
  expect(validateEntryName('.')).not.toBeNull()
  expect(validateEntryName('..')).not.toBeNull()
  expect(validateEntryName('.hidden.md')).not.toBeNull()
  expect(validateEntryName('a/b.md')).not.toBeNull()
  expect(validateEntryName('a\\b.md')).not.toBeNull()
  expect(validateEntryName('a:b.md')).not.toBeNull()
  expect(validateEntryName('a?.md')).not.toBeNull()
  expect(validateEntryName('a\u0000b.md')).not.toBeNull()
  expect(validateEntryName('trailing.')).not.toBeNull()
  expect(validateEntryName('trailing ')).not.toBeNull()
  expect(validateEntryName('CON')).not.toBeNull()
  expect(validateEntryName('con.md')).not.toBeNull()
  expect(validateEntryName('LPT9')).not.toBeNull()
  expect(validateEntryName('CONSOLE.md')).toBeNull()
})

test('isPathInside 处理大小写、分隔符与 ..', () => {
  expect(isPathInside('C:\\vault', 'C:\\vault\\a.md')).toBe(true)
  expect(isPathInside('C:\\vault', 'c:/VAULT/子目录/a.md')).toBe(true)
  expect(isPathInside('C:\\vault', 'C:\\vault\\..\\vault\\a.md')).toBe(true)
  expect(isPathInside('C:\\vault', 'C:\\vault2\\a.md')).toBe(false)
  expect(isPathInside('C:\\vault', 'C:\\vault\\..\\other\\a.md')).toBe(false)
  expect(isPathInside('C:\\vault', 'C:\\vault')).toBe(false)
  expect(isPathInside('C:\\vault', 'C:\\Vault')).toBe(false)
})
```

- [x] **Step 2: 运行单测确认失败**

Run: `npx vitest run tests/unit/vaultOperations.test.ts`
Expected: FAIL，找不到模块。

- [x] **Step 3: 实现 `src/shared/vaultOperations.ts`**

要点：用 `/` 统一分隔符并折叠 `.`/`..` 段；比较时小写；按 `parent/` 前缀且长度更大判断包含。`validateEntryName` 检查空、`.`/`..`、以点开头、非法字符 `<>:"/\|?*` 与控制字符、结尾点/空格、Windows 保留名（`CON`、`PRN`、`AUX`、`NUL`、`COM1-9`、`LPT1-9`，忽略扩展名与大小写）。

- [x] **Step 4: 运行单测确认通过**

Run: `npx vitest run tests/unit/vaultOperations.test.ts`
Expected: 3 passed。

- [x] **Step 5: 提交**

```powershell
git add src/shared/vaultOperations.ts tests/unit/vaultOperations.test.ts
git commit -m "feat: add shared vault name and path rules"
```

---

### Task 2: 主进程文件操作 IPC

**Files:**
- Modify: `src/shared/ipc.ts`
- Modify: `src/main/vault.ts`
- Modify: `src/preload/index.ts`
- Modify: `src/renderer/src/env.d.ts`

**Interfaces:**
- Consumes: `normalizeNoteName`、`validateEntryName`、`isPathInside`（Task 1）。
- Produces:
  - `export type VaultMutationResult = { ok: true; path: string } | { ok: false; message: string }`
  - `IPC.createVaultNote = 'vault:create-note'`、`IPC.renameVaultEntry`、`IPC.deleteVaultEntry`、`IPC.moveVaultEntry`
  - `window.hypora.createVaultNote(dirPath: string, name: string): Promise<VaultMutationResult>`
  - `window.hypora.renameVaultEntry(entryPath: string, newName: string): Promise<VaultMutationResult>`
  - `window.hypora.deleteVaultEntry(entryPath: string): Promise<VaultMutationResult>`
  - `window.hypora.moveVaultEntry(entryPath: string, targetDir: string): Promise<VaultMutationResult>`

- [x] **Step 1: 类型与 preload 接线**

在 `ipc.ts` 增加结果类型与 4 个 IPC 键；preload 与 `env.d.ts` 暴露对应方法，参数和返回值如上。

- [x] **Step 2: 实现主进程处理器（`registerVaultIpc` 内）**

公共校验：`currentFolder !== null`；`resolve(target)` 必须 `isPathInside(currentFolder, target)`（根目录本身只允许作为创建/移动的目标目录）。错误转换：`ENOENT` → 文件不存在；`EEXIST`/`EPERM`/`EACCES`/`EBUSY` → 已存在、被占用或没有权限；其它 → `操作失败：<message>`。

- 创建：`normalizeNoteName` + `validateEntryName`；目标目录必须是库内目录；`open(target, 'wx')` 后关闭，绝不覆盖。
- 重命名：`stat` 源判断文件/目录；文件强制 `.md`；目标已存在则拒绝；仅大小写不同的重命名用临时名两步完成，失败回滚原名；成功后广播刷新。
- 移动：源与目标目录都在库内；目标不是源自身或源的子目录；同目录移动视为成功；目标同名存在则拒绝；`rename` 后广播。
- 删除：拒绝根目录；`shell.trashItem(source)`；成功后广播。

- [x] **Step 3: 构建验证**

Run: `npm run build`
Expected: 类型检查与构建通过。

- [x] **Step 4: 提交**

```powershell
git add src/shared/ipc.ts src/main/vault.ts src/preload/index.ts src/renderer/src/env.d.ts
git commit -m "feat: add vault file operation ipc"
```

---

### Task 3: 标签重定位与删除同步

**Files:**
- Modify: `src/renderer/src/state/tabsStore.ts`
- Modify: `src/renderer/src/useDocument.ts`
- Test: `tests/unit/tabsStore.test.ts`

**Interfaces:**
- Consumes: Task 2 的 4 个 `window.hypora` 方法。
- Produces（`tabsStore`）: `{ type: 'relocate'; id: string; filePath: string }`
- Produces（`useDocument` 返回）:
  - `vaultCreateNote: (dirPath: string, name: string) => Promise<string | null>`
  - `vaultRenameEntry: (entryPath: string, name: string, isDirectory: boolean) => Promise<string | null>`
  - `vaultDeleteEntry: (entryPath: string, isDirectory: boolean) => Promise<string | null>`
  - `vaultMoveEntry: (entryPath: string, targetDir: string) => Promise<string | null>`
  - 返回 `null` 表示成功，字符串为可内联显示的错误。

- [x] **Step 1: 写失败的 reducer 单测**

在 `tests/unit/tabsStore.test.ts` 增加：`relocate` 只更新指定标签的 `filePath`，内容、`dirty`、`savedMarkdown`、`diskBaseline` 不变；不存在的 id 不改变状态。

- [x] **Step 2: 运行确认失败**

Run: `npx vitest run tests/unit/tabsStore.test.ts`
Expected: FAIL，未知 action 或路径未更新。

- [x] **Step 3: 实现 reducer 与 `useDocument` 动作**

- `relocate` 分支：`updateTab(state, action.id, (tab) => ({ ...tab, filePath: action.filePath }))`。
- `vaultPathBlocked(targetPath, isDirectory)`（内部）：目标或其下（目录）有标签时：
  - 目录且不是精确匹配 → `'目录中有打开的文件，请先关闭'`；
  - 标签 `dirty` 或 `externalChange !== null` → `'该文件有未保存的修改，请先保存或关闭'`；
  - 被拦截时显示 notice。
- `relocateTab(oldPath, newPath)`：大小写不敏感匹配标签；`apply({ type: 'relocate', ... })`；`unwatchDocument(oldPath)`；删除旧恢复副本；`readDocument(newPath)` 重新挂 watcher；当前标签 `activateDocument(newPath)`；`recordRecentDocument(newPath)`；`schedulePersistSession()`；从恢复列表移除旧路径条目。
- 四个动作：守卫 → IPC → 失败 `showNotice(message)` 并返回 message → 成功时 `relocateTab`/`closeTab` → `await refreshVault()` → 返回 `null`。
- 删除成功后对有标签的路径调用 `closeTab(tab.id)`（守卫保证干净）。

- [x] **Step 4: 运行单测与类型检查**

Run: `npx vitest run tests/unit/tabsStore.test.ts` 和 `npm run typecheck`
Expected: 全部通过。

- [x] **Step 5: 提交**

```powershell
git add src/renderer/src/state/tabsStore.ts src/renderer/src/useDocument.ts tests/unit/tabsStore.test.ts
git commit -m "feat: sync open tabs with vault file operations"
```

---

### Task 4: 文件树右键菜单与内联新建/重命名

**Files:**
- Modify: `src/renderer/src/vault/VaultTree.tsx`
- Modify: `src/renderer/src/App.tsx`
- Modify: `src/renderer/src/sidebar.css`
- Test: `tests/e2e/file-management.spec.ts`

**Interfaces:**
- Consumes: Task 3 的 4 个动作。
- Produces: `VaultTreeProps` 新增 `onCreateNote`、`onRenameEntry`、`onRevealDir` 可复用 `onReveal`。

- [x] **Step 1: 写失败的 e2e（新建与重命名）**

新建 `tests/e2e/file-management.spec.ts`：

```ts
test('右键目录新建笔记并打开', async () => {
  // 打开 vault，右键子目录 → 新建笔记 → 输入“新笔记” → Enter
  // 断言：树中出现“新笔记.md”，标题为“新笔记 - Hypora”，磁盘文件存在
})

test('重命名打开中的文件，标签与路径同步', async () => {
  // 打开 笔记一.md，右键 → 重命名 → 输入“改名后” → Enter
  // 断言：旧路径不存在，新路径存在，标签标题为“改名后”，标题栏同步
})

test('重命名有未保存修改的文件被拒绝', async () => {
  // 关闭自动保存，编辑，右键重命名
  // 断言：提示“该文件有未保存的修改”，文件名不变
})
```

- [x] **Step 2: 运行确认失败**

Run: `npm run build && npx playwright test tests/e2e/file-management.spec.ts`
Expected: FAIL，菜单项不存在。

- [x] **Step 3: 实现交互**

- `VaultTree` 增加编辑状态：
  - `{ mode: 'create'; dirPath: string }` 或 `{ mode: 'rename'; targetPath: string; isDirectory: boolean; initial: string }`。
  - 目录右键：新建笔记、重命名、删除、在文件夹中显示。
  - 文件右键保留现有项，加：重命名、删除。
- `VaultNode` 渲染内联 `<input className="vault-edit-input">`：
  - 新建时作为目录的第一个子项（并自动展开该目录）。
  - 重命名时替换目标条目的按钮。
  - Enter 提交、Esc 取消、失焦取消；提交中禁用重复提交。
  - 提交前本地校验：新建 `normalizeNoteName` + `validateEntryName`；重命名文件同样补 `.md`，目录原样校验。错误显示在输入框旁的 `.vault-edit-error`。
- `App.tsx` 把 `doc.vaultCreateNote` 等传给 `VaultTree`。
- `sidebar.css` 增加输入框、错误文字、拖拽高亮样式。

- [x] **Step 4: 运行 e2e 确认通过**

Run: `npm run build && npx playwright test tests/e2e/file-management.spec.ts`
Expected: 通过。

- [x] **Step 5: 提交**

```powershell
git add src/renderer/src/vault/VaultTree.tsx src/renderer/src/App.tsx src/renderer/src/sidebar.css tests/e2e/file-management.spec.ts
git commit -m "feat: create and rename files from the vault tree"
```

---

### Task 5: 删除到回收站并同步标签

**Files:**
- Modify: `src/renderer/src/vault/VaultTree.tsx`
- Test: `tests/e2e/file-management.spec.ts`

- [x] **Step 1: 写失败的 e2e**

在 `file-management.spec.ts` 增加：

```ts
test('删除文件后文件树与标签同步', async () => {
  // 打开 笔记一.md，右键 → 删除，window.confirm 返回 true
  // 断言：文件不存在、标签关闭、树中不再显示
})

test('删除有未保存修改的文件被拒绝', async () => {
  // 关闭自动保存，编辑，右键 → 删除
  // 断言：提示未保存、文件仍存在、标签仍在
})
```

- [x] **Step 2: 运行确认失败**

Run: `npm run build && npx playwright test tests/e2e/file-management.spec.ts -g "删除"`
Expected: FAIL。

- [x] **Step 3: 实现删除**

- 菜单项“删除…”调用 `window.confirm(\`确定删除“${name}”吗？文件会移到回收站。\`)`。
- 确认后调用 `vaultDeleteEntry(path, isDirectory)`；失败显示 notice，不关闭标签。
- 目录删除同样二次确认。

- [x] **Step 4: 运行 e2e 确认通过**

Run: `npm run build && npx playwright test tests/e2e/file-management.spec.ts -g "删除"`
Expected: 通过。

- [x] **Step 5: 提交**

```powershell
git add src/renderer/src/vault/VaultTree.tsx tests/e2e/file-management.spec.ts
git commit -m "feat: delete vault entries to the recycle bin"
```

---

### Task 6: 拖拽移动

**Files:**
- Modify: `src/renderer/src/vault/VaultTree.tsx`
- Modify: `src/renderer/src/sidebar.css`
- Test: `tests/e2e/file-management.spec.ts`

- [x] **Step 1: 写失败的 e2e**

```ts
test('拖拽文件到目录完成移动并同步标签', async () => {
  // 打开 笔记一.md，拖动到“子目录”节点
  // 断言：新位置存在、旧位置不存在、标签标题不变、标题栏路径仍指向新文件
})
```

若 `dragTo` 不触发 HTML5 事件，则在测试中用 `page.evaluate` 构造 `DataTransfer` 与 `dragstart/dragover/drop` 事件，验证同一处理器。

- [x] **Step 2: 运行确认失败**

Run: `npm run build && npx playwright test tests/e2e/file-management.spec.ts -g "拖拽"`
Expected: FAIL。

- [x] **Step 3: 实现拖拽**

- 文件按钮：`draggable`，`dragstart` 写入 `application/x-hypora-vault-path` 与纯文本路径。
- 目录按钮：`dragover`（仅当携带该类型时 `preventDefault` 并高亮）、`dragleave`、`drop`。
- 文件树空白区域：作为根目录放置目标。
- `drop` 调用 `vaultMoveEntry(path, targetDir)`；失败提示。

- [x] **Step 4: 运行 e2e 确认通过**

Run: `npm run build && npx playwright test tests/e2e/file-management.spec.ts -g "拖拽"`
Expected: 通过。

- [x] **Step 5: 提交**

```powershell
git add src/renderer/src/vault/VaultTree.tsx src/renderer/src/sidebar.css tests/e2e/file-management.spec.ts
git commit -m "feat: move vault files by drag and drop"
```

---

### Task 7: 文档、全量验证与打包

**Files:**
- Modify: `README.md`
- Modify: `docs/superpowers/specs/2026-12-20-file-management-design.md`（如实现有偏差）
- Modify: `docs/superpowers/plans/2026-12-20-file-management.md`（勾选完成项）

- [x] **Step 1: 更新 README**

特性中补充：文件树新建/重命名/删除（回收站）/拖拽移动，标签路径同步与未保存保护。

- [x] **Step 2: 全量验证**

Run: `npm run build`
Run: `npm test`
Run: `npx playwright test`
Expected: 全部通过。

- [x] **Step 3: 重新打包**

Run: `npm run dist`
记录安装包大小与 SHA256。

- [x] **Step 4: 打包版冒烟**

至少验证：启动、新建笔记、重命名打开中的文件、删除、拖拽移动、重启后标签恢复。

- [x] **Step 5: 提交并推送**

```powershell
git add README.md docs/superpowers/specs/2026-12-20-file-management-design.md docs/superpowers/plans/2026-12-20-file-management.md
git commit -m "docs: document vault file management"
git push origin main
```
