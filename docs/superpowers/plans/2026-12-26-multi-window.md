# Hypora 多窗口 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 为 Hypora 增加多窗口能力：每个窗口独立打开自己的文件夹、文件树、标签页和编辑状态，同时同步全局设置并保持单窗口既有行为与数据安全。

**Architecture:** 主进程维护按 `webContents.id` 索引的 `WindowContext`（主/次角色、ownerId、文件夹、当前文档等），`createAppWindow` 统一创建窗口；`vault`/`documents`/`images`/`recovery`/`settings` IPC 通过发送方窗口上下文隔离或广播。渲染进程通过 preload 暴露的 `isPrimaryWindow` 区分主/次窗口初始化，主窗口保留会话恢复与窗口位置持久化，次级窗口继承创建者文件夹并直接显示文件树，但不写主窗口会话与 `lastFolder`。

**Tech Stack:** Electron 多 BrowserWindow、React 19、TypeScript、现有 IPC/preload 架构、Vitest、Playwright（Electron）。

**Spec:** `docs/superpowers/specs/2026-12-26-multi-window-design.md`

## Global Constraints

- 仅 UTF-8，保留 BOM，拒绝非 UTF-8；“不动就不变”，不丢数据。
- 界面中文，代码与提交英文；提交前缀只用 `feat:` / `fix:` / `test:` / `chore:` / `docs:`；不合并分支，直接在主分支工作；推送 `origin/main` 已授权。
- 不运行 `npm install`，不新增任何 npm 依赖。
- 不修改真实笔记库 `D:\Learning\github\knight-boy.github.io`；不终止用户从 `D:\MySoftware\Hypora\Hypora.exe` 启动的旧进程。
- 仅 Windows x64；保留现有单窗口行为、Markdown 读写、PlantUML 运行时、内容宽度设置与导出逻辑。
- 新窗口继承创建者当前文件夹并默认显示文件树；之后每个窗口各开各的文件夹，互不影响。
- 全局设置（主题、字号、内容最大宽度、行距、代码字体、自动保存、延迟、后台标签保留数、侧边栏宽度等）跨窗口同步；次级窗口不覆盖主窗口 `lastFolder`、`session`、`windowBounds`。
- 每个任务先写失败测试并确认失败，再实现、验证、提交；完成后更新 README、进度 ledger，并运行 build、单测、全量 Playwright e2e、`npm run dist` 与 packaged smoke。

## Review Focus

1. 新开次级窗口不得重复恢复或覆盖主窗口 `settings.session`，也不得覆盖主窗口 `lastFolder`；重启后只恢复主窗口会话（Task 1/Task 2/Task 6 测试）。
2. 两个窗口打开不同文件夹时，文件树、文件夹监听、全库搜索、新建/重命名/移动/删除和路径校验必须各用各自文件夹；关闭一个窗口不影响另一个窗口（Task 2 e2e）。
3. 同一文件在两个窗口同时打开：A 保存后 B 干净标签自动重载、B 脏标签提示冲突；关闭 B 不解除 A 的文件监听；各窗口插图写入各自当前文档目录且媒体协议拒绝所有活动根目录之外的路径（Task 3 e2e）。
4. 恢复副本按窗口归属隔离：次级窗口看不到/删不掉其他存活窗口的恢复副本；同文件两个窗口的未保存副本使用不同条目不互相覆盖；重启后主窗口能列出并清理无人认领副本（Task 5 单元 + e2e）。
5. 设置与菜单：一个窗口修改主题/字号/内容宽度/侧边栏宽度后其他窗口即时同步；次级窗口侧边栏显隐独立且不写回全局默认；菜单/快捷键动作发给当前聚焦窗口（Task 1/Task 4 e2e）。

## File Structure

- 新建 `src/shared/window.ts`：窗口角色参数解析/构造（`primary`/`secondary`）纯函数。
- 新建 `src/main/windowState.ts`：`WindowContext` 注册表、ownerId、主/次角色、文件夹/当前文档字段、窗口关闭 disposer 清理、查询工具。
- 新建 `src/main/windows.ts`：`createAppWindow(options)`、窗口角色参数、次级窗口位置级联、`BrowserWindow` 配置与 `will-prevent-unload` 确认。
- 修改 `src/main/index.ts`、`src/main/menu.ts`、`src/main/windowBounds.ts`：使用窗口工厂；全局菜单一次安装、新建窗口动作、仅主窗口持久化 bounds。
- 修改 `src/shared/ipc.ts`、`src/preload/index.ts`、`src/renderer/src/env.d.ts`：`newWindow` IPC / MenuAction、`isPrimaryWindow`、`newWindow()`、`settingsChanged`/`onSettingsChanged`、恢复条目 owner 可选字段。
- 修改 `src/main/vault.ts`、`src/main/lib/vaultSearchIndex.ts`：按窗口隔离文件夹状态、监听、搜索索引；主窗口才写 `lastFolder`。
- 修改 `src/main/documents.ts`、`src/main/images.ts`：每窗口文档监听/当前文档/媒体根目录管理、按发送方窗口保存图片与授权媒体读取。
- 修改 `src/main/settings.ts`、`src/renderer/src/useDocument.ts`：设置变更广播、次级窗口初始化和会话/侧边栏隔离。
- 修改 `src/main/lib/recoveryStore.ts`、`src/main/recovery.ts`：恢复副本 owner 归属、过滤、授权读写/删除。
- 新建/修改测试：`tests/unit/window.test.ts`、`tests/unit/windowBounds.test.ts`（如需）、`tests/unit/vaultSearchIndex.test.ts`（新增/扩展）、`tests/unit/recoveryStore.test.ts`、`tests/e2e/multi-window.spec.ts`，以及相关单测/e2e 回归。
- 文档：`README.md`、设计 spec、本计划。

---

### Task 1: 窗口上下文、新建窗口入口与次级窗口初始化

**Files:**
- Create: `src/shared/window.ts`
- Create: `src/main/windowState.ts`
- Create: `src/main/windows.ts`
- Create: `tests/unit/window.test.ts`
- Create: `tests/e2e/multi-window.spec.ts`
- Modify: `src/shared/ipc.ts`、`src/preload/index.ts`、`src/renderer/src/env.d.ts`
- Modify: `src/main/index.ts`、`src/main/menu.ts`、`src/main/windowBounds.ts`
- Modify: `src/renderer/src/useDocument.ts`、`src/renderer/src/App.tsx`（仅必要处）

**Interfaces:**
- `src/shared/window.ts`:
  - `export type WindowRole = 'primary' | 'secondary'`
  - `export const WINDOW_ROLE_ARG = '--hypora-window-role='`
  - `export function parseWindowRole(argv: string[]): WindowRole`：找到该参数返回 `primary`/`secondary`，无法识别或缺失时回退 `'primary'`。
  - `export function windowRoleArg(role: WindowRole): string`：`${WINDOW_ROLE_ARG}${role}`。
- `src/main/windowState.ts`:
  - `export type WindowContext = { id: number; window: BrowserWindow; isPrimary: boolean; ownerId: string; folderPath: string | null; activeDocumentPath: string | null }`
  - `export function registerWindowContext(win: BrowserWindow, options: { isPrimary: boolean; initialFolder: string | null }): WindowContext`：注册 `win.webContents.id`，生成 `ownerId = randomUUID()`，挂接 `win.on('closed')` 运行 disposers 并删除 context。
  - `export function getWindowContextByWebContents(sender: WebContents): WindowContext | null`
  - `export function getWindowContextByWindow(win: BrowserWindow): WindowContext | null`
  - `export function getPrimaryWindowContext(): WindowContext | null`
  - `export function getWindowContexts(): WindowContext[]`
  - `export function getLiveWindowOwnerIds(): ReadonlySet<string>`
  - `export function onWindowContextDispose(context: WindowContext, dispose: () => void): void`
- `src/main/windows.ts`:
  - `export type CreateWindowOptions = { isPrimary?: boolean; initialFile?: string | null; initialFolder?: string | null; cascadeFrom?: BrowserWindow | null }`
  - `export function createAppWindow(options?: CreateWindowOptions): BrowserWindow`：构造 `additionalArguments`（`--hypora-pending-assets=`、可选 `--hypora-initial-file=`、`windowRoleArg`），主窗口从 `initialWindowBounds()` 取 bounds，次级窗口从 `cascadeFrom` 取偏移约 24px 并 clamp 到工作区；`registerWindowContext`；`trackWindowBounds(win, { persist: isPrimary })`；加载 preload/renderer 与导航硬化（从 `main/index.ts` 迁入）。
  - 次级窗口继承文件夹：Task 1 先传 `initialFolder: null`（Task 2 接通创建者文件夹）；主窗口 `initialFolder: null`。
- `src/main/windowBounds.ts`:
  - `trackWindowBounds(win: BrowserWindow, options?: { persist?: boolean }): void`，默认 `persist = true`；`persist === false` 时不写 `settings.windowBounds`（只保留窗口关闭监听/清理）。
- `src/shared/ipc.ts` / preload / `env.d.ts`:
  - `MenuAction` 增加 `'newWindow'`；`IPC.newWindow = 'window:new'`。
  - preload 读取角色参数并暴露 `isPrimaryWindow: boolean`；`newWindow(): Promise<void>` 调用 `ipcRenderer.invoke(IPC.newWindow)`。
- `src/main/menu.ts`：
  - 菜单在应用启动时安装一次（`installApplicationMenu()`，由 `main/index.ts` 在创建主窗口前/后调用一次），点击回调通过 `BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]` 发送动作，不再为新窗口重建菜单。
  - “文件”菜单在“新建”后增加“新建窗口”，加速键 `CommandOrControl+Shift+N`，动作 `'newWindow'`。
- `src/main/index.ts`：删掉内联 `createWindow` 细节，调用 `createAppWindow({ isPrimary: true, initialFile: initialFileFromArgv(process.argv) })`；`registerNewWindowIpc` 可放 `windows.ts`/`index.ts`：`ipcMain.handle(IPC.newWindow, async (event) => { const creator = getWindowContextByWebContents(event.sender); createAppWindow({ isPrimary: false, cascadeFrom: BrowserWindow.fromWebContents(event.sender), initialFolder: creator?.folderPath ?? null }) })`。
- `src/preload/index.ts`：`menuActionForKey` 增加 `Shift+N -> 'newWindow'`；保留输入法组词过滤。
- `src/renderer/src/useDocument.ts`：
  - 从 `window.hypora.isPrimaryWindow` 读取角色。
  - 次级窗口初始化：完成设置加载后只 `refreshVault()`，若有返回文件夹则把本地 `sidebarVisible` 设为 `true`；不调用 `restoreSession`、不调用 `restoreLastFolder` 自动打开上次文件、不清空主窗口 `settings.session`。
  - 次级窗口 `persistSessionNow` / `schedulePersistSession` 直接返回（不写 `settings.session`）；`beforeunload` 仍保留 dirty 阻止卸载与恢复副本逻辑。
  - 次级窗口侧边栏显隐为窗口本地状态：`toggleSidebar` 只改本地状态、不调用 `updateSettings`；`applySettings` 对次级窗口不覆盖本地 `sidebarVisible`。主窗口保持现有持久化行为。
  - `runMenuAction` 处理 `'newWindow'`：调用 `window.hypora.newWindow()`，异常时 `showNotice('无法新建窗口')` 或对应错误。
- `src/main/windowBounds.ts` 现有 `initialWindowBounds()` 供主窗口使用；次级窗口位置级联算法可作为纯函数放 `src/main/lib/windowPlacement.ts` 并单元测试（或放 `windows.ts` 由 e2e 覆盖，构建者自行决定）。

- [x] **Step 1: Write failing unit + e2e tests**

`tests/unit/window.test.ts`:
```ts
test('parseWindowRole 解析角色参数并默认 primary', () => {
  expect(parseWindowRole(['electron', '--hypora-window-role=secondary'])).toBe('secondary')
  expect(parseWindowRole(['electron', '--hypora-window-role=primary'])).toBe('primary')
  expect(parseWindowRole(['electron'])).toBe('primary')
  expect(windowRoleArg('secondary')).toBe('--hypora-window-role=secondary')
})
```

`tests/e2e/multi-window.spec.ts` 首个用例：
- 用临时目录创建文件夹 A（含 `A.md`），启动主窗口并 mock `dialog.showOpenDialog` 打开 A；关闭主窗口侧边栏（点击菜单 `toggle-sidebar` 或模拟）或保持可见；按 `Control+Shift+N` 或菜单点击 `new-window`；
- 使用 `app.waitForEvent('window')` 等待第二个 page；断言 `app.windows().length === 2`；
- 断言新窗口显示欢迎页（没有主窗口标签），侧边栏文件树可见并包含 `A.md`（即使主窗口侧边栏隐藏，新窗口也应显示文件树；需要主窗口先关侧边栏验证“常驻”）；
- 断言主窗口仍只有自己的标签/文件树；关闭新窗口后主窗口仍存活且 `app.windows().length === 1`；
- 第三个测试：主窗口有未保存会话时新建次级窗口，不复制主标签，也不把 `settings.session` 改写成次级窗口空状态（通过 `window.hypora.getSettings()` 断言 session 仍是主窗口；次级窗口创建后通过 `window.hypora.newWindow` 返回成功）。

- [x] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/unit/window.test.ts`；`npm run build` 后 `npx playwright test tests/e2e/multi-window.spec.ts --reporter=line`
Expected: FAIL（模块/IPC/MenuAction/新窗口均不存在或新窗口复制主会话/侧边栏缺失）。

- [x] **Step 3: Implement window registry, window factory, menu/preload entry and secondary initialization**

按 Interfaces 实现。注意 `installMenu` 名称变化同步 `tests/unit/indexStartup.test.ts` 的 mock（若现有测试 mock `installMenu`）；`createAppWindow` 将现有 `will-prevent-unload`、导航硬化、bounds/maximized 逻辑迁入；窗口创建后主进程索引与渲染准备顺序保证 `isPrimaryWindow` 参数可读。

- [x] **Step 4: Build and run focused tests**

Run: `npm run build`；`npx vitest run tests/unit/window.test.ts tests/unit/indexStartup.test.ts`；`npx playwright test tests/e2e/multi-window.spec.ts tests/e2e/app.spec.ts tests/e2e/tabs.spec.ts --reporter=line`
Expected: PASS（Task 1 新增用例 + 既有启动/标签回归）。

- [x] **Step 5: Commit**

```bash
git add src/shared/window.ts src/main/windowState.ts src/main/windows.ts src/shared/ipc.ts src/preload/index.ts src/renderer/src/env.d.ts src/main/index.ts src/main/menu.ts src/main/windowBounds.ts src/renderer/src/useDocument.ts tests/unit/window.test.ts tests/e2e/multi-window.spec.ts
git commit -m "feat: support multiple editor windows"
```

---

### Task 2: 每窗口文件夹、文件树与搜索隔离

**Files:**
- Modify: `src/main/vault.ts`、`src/main/lib/vaultSearchIndex.ts`、`src/main/windows.ts`（newWindow 继承创建者文件夹）
- Test: `tests/e2e/multi-window.spec.ts`（追加文件夹隔离用例）、`tests/unit/vaultSearchIndex.test.ts`（新增/扩展）

**Interfaces:**
- `vault.ts` 内部按 `context.id` 维护 `VaultWindowState`：`initialization: Promise<void>`、`watcher`、`changeTimer`、`searchIndex`；提供 `getVaultState(context)`，首次访问时：
  - 若 `context.isPrimary`：从 `settings.lastFolder` 异步恢复（校验目录存在；不存在则清 `lastFolder`），设置 `context.folderPath`，启动监听；任何 IPC 调用先 `await state.initialization`。
  - 若非主窗口：`context.folderPath` 已在 `createAppWindow` 传入（继承创建者文件夹或 null）；初始化 Promise 立即 resolve；若文件夹非空则启动监听。
  - 提供 `export async function openFolderForWindow(context: WindowContext, folderPath: string, options: { persistLastFolder: boolean }): Promise<void>`：停止旧监听、设置 `context.folderPath`、启动新监听；`persistLastFolder` 为 true 时更新 `settings.lastFolder`。（媒体根目录通知在 Task 3 接入 `noteVaultRoot`。）
  - `broadcastVaultChanged(context, folderPath)` 只向 `context.window.webContents.send(IPC.vaultChanged, folderPath)`。
  - 所有 `vault.ts` IPC handler（`pickFolder`/`listVault`/`searchVault`/`createVaultNote`/`renameVaultEntry`/`moveVaultEntry`/`deleteVaultEntry`）通过 `getWindowContextByWebContents(event.sender)` 取 context；无 context 返回安全失败/空结果；所有路径/操作边界使用 context 的文件夹。
  - `pickFolder`：主窗口打开文件夹时 `persistLastFolder: true`；次级窗口 `persistLastFolder: false`；`lastFileForFolder` 仍按文件夹路径读全局 map。
  - `noteOpenedFile(filePath, context)` 使用 context.folderPath 记录 `lastFileByFolder`（无文件夹时不记录）。
  - 窗口关闭 disposer 停止 watcher/timer。
- `windows.ts` `newWindow` handler：在创建次级窗口前 `await` 创建者窗口的 vault 初始化（可导出 `ensureVaultInitialized(context)` from `vault.ts`），取 `creator.folderPath` 传入 `initialFolder`；若创建者无文件夹则 null。
- `vaultSearchIndex.ts`：支持多文件夹缓存（内部 `Map<folder, entries>`，`files(folder)` 按 folder 独立维护，`clear()` 清空全部）；保持现有 API 签名。
- `lastFolder`：仅主窗口 `pickFolder`/启动恢复写入/清理；次级窗口打开文件夹不改 `settings.lastFolder`。

- [x] **Step 1: Write failing tests**

`tests/unit/vaultSearchIndex.test.ts`：两个不同文件夹交替搜索，各自缓存不互相清空/串数据；文件变化后只重读变化文件；`clear()` 清空。
`tests/e2e/multi-window.spec.ts` 追加：
- 主窗口打开文件夹 A（含 `A.md`），新建窗口继承 A 并显示 `A.md`；在次级窗口通过 mock `dialog.showOpenDialog` 打开文件夹 B（含 `B.md`），断言次级窗口文件树变为 B、主窗口文件树仍是 A；主窗口点击 `A.md`、次级窗口点击 `B.md` 可独立打开；
- 在次级窗口右键新建笔记/重命名/删除只影响 B 的文件树与磁盘，主窗口 A 文件树不变；次级窗口 `Ctrl+Shift+F` 搜索只返回 B 内容，主窗口搜索只返回 A；
- 关闭并重启应用：主窗口恢复文件夹 A（`settings.lastFolder` 仍 A），而不是次级窗口打开的 B；次级窗口文件夹不覆盖主窗口。

- [x] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/unit/vaultSearchIndex.test.ts`；`npm run build` 后 `npx playwright test tests/e2e/multi-window.spec.ts tests/e2e/vault.spec.ts --reporter=line`
Expected: FAIL（当前文件夹全局，B 会替换 A；lastFolder 被次级窗口覆盖）。

- [x] **Step 3: Implement per-window vault state and inherited folder**

实现上述接口，保持现有 vault 错误文案、路径校验与 mutation 行为；更新 `tests/unit/indexStartup.test.ts` 若新增模块 mock。

- [x] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/unit/vaultSearchIndex.test.ts`；`npm run build`；`npx playwright test tests/e2e/multi-window.spec.ts tests/e2e/vault.spec.ts tests/e2e/file-management.spec.ts tests/e2e/quick-navigation.spec.ts --reporter=line`
Expected: PASS。

- [x] **Step 5: Commit**

```bash
git add src/main/vault.ts src/main/lib/vaultSearchIndex.ts src/main/windows.ts tests/e2e/multi-window.spec.ts tests/unit/vaultSearchIndex.test.ts tests/unit/indexStartup.test.ts
git commit -m "feat: isolate vault folders per window"
```

---

### Task 3: 每窗口文档监听、当前文档与媒体权限

**Files:**
- Modify: `src/main/documents.ts`、`src/main/images.ts`、`src/main/vault.ts`（文件夹切换时通知媒体根目录）（必要时新增 `src/main/lib/mediaRoots.ts` 纯函数）
- Test: `tests/e2e/multi-window.spec.ts`（追加同文件同步与图片/媒体用例）、`tests/unit/media.test.ts` 或新增 `tests/unit/mediaRoots.test.ts`

**Interfaces:**
- `documents.ts`：
  - 按 `context.id` 为每个窗口创建 `DocumentWatchers`（`createDocumentWatchers(listener)`），`listener` 只向该窗口 `webContents.send(IPC.externalChanged, change)`；首次通过 `getWindowContextByWebContents(event.sender)` 获取/创建；`onWindowContextDispose` 清理。
  - `readDocument`/`writeDocument`/`unwatchDocument`/`activateDocument` 都使用发送方 context 的 watchers/current document；`writeDocument` 成功后 `noteDocumentRoot(context, filePath)`、`documentWatchers.arm(...)`；`clearCurrentDocument` 调用 `clearDocumentRoot(context)` 只清该窗口当前文档路径；`activateDocument` 设置 `context.activeDocumentPath` 并调用 `setActiveDocument(context, filePath)` 与 `noteOpenedFile(filePath, context)`。
  - 无 context 时返回安全错误/忽略（保持类型契约）。
- `images.ts`：
  - 每窗口记录 `documentDirectory`/`vaultDirectory`，精确接口：
    - `export function noteDocumentRoot(context: WindowContext, filePath: string): void`
    - `export function setActiveDocument(context: WindowContext, filePath: string | null): void`
    - `export function clearDocumentRoot(context: WindowContext): void`
    - `export function noteVaultRoot(context: WindowContext, folderPath: string | null): void`
  - `vault.ts` 的 `openFolderForWindow` 与启动恢复设置文件夹后调用 `noteVaultRoot(context, folderPath)`；窗口关闭 disposer 移除该窗口的媒体根目录。
  - `saveImage` / `importImage` 用发送方 context 的 documentDirectory 决定写入该文档 `assets/` 或共享 `pending-assets/`；`pending-assets` 仍共享目录、文件名唯一。
  - `writeDocument` 的 `prepareImagesForDocumentWrite` 仍使用共享 pending 目录和显式 `filePath` 的目录，不需要窗口目录状态。
  - 媒体协议允许根目录：维护活跃窗口根目录的并集（文档目录 + 文件夹目录 + pending 目录），窗口切换文件夹/关闭时同步更新；`isAllowedMediaPath`、`handleRootRelativeMediaRequest`、`findMediaInRoots` 使用该并集；保留扩展名白名单、目录穿越拒绝、不存在返回 404、越界 403。可在 `src/main/lib/mediaRoots.ts` 提取纯函数并单元测试。
- 恢复/版本/导出无需变更（Task 5 处理恢复 owner）。

- [x] **Step 1: Write failing tests**

- `tests/unit/mediaRoots.test.ts`（或 `media.test.ts` 扩展）：多窗口根目录并集允许各自目录、窗口移除根后拒绝、`../` 越界拒绝、非媒体扩展名拒绝。
- `tests/e2e/multi-window.spec.ts` 追加：
  1. 两个窗口同时打开同一文件 `shared.md`；A 修改并 `Ctrl+S` 保存；B（干净）自动重新载入新内容且不提示丢内容；随后 B 修改但不保存，A 再保存，B 显示外部修改冲突提示且内容未丢（选择保留本地）；关闭 B 后 A 再编辑保存仍正常，A 的文件监听未随 B 关闭失效。
  2. 两个窗口分别打开不同文件夹文档；通过编辑器/图片插入或调用 `window.hypora.saveImage` 保存图片，断言 A 文档图片落到文件夹 A 的 `assets/`、B 落到 B 的 `assets/`；各窗口相对路径图片正常显示；在文档中引用所有活动窗口根目录之外的路径显示占位/被协议拒绝（沿用/扩展现有媒体协议测试）。

- [x] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/unit/mediaRoots.test.ts`（或对应文件）；`npm run build` 后 `npx playwright test tests/e2e/multi-window.spec.ts tests/e2e/external.spec.ts tests/e2e/images.spec.ts --reporter=line`
Expected: FAIL（全局 watcher 广播/关闭互相影响；图片写入错误目录或协议根目录全局）。

- [x] **Step 3: Implement per-window watchers, active documents and media roots**

实现上述接口；保持现有外部修改、图片保存、媒体协议错误语义；窗口关闭 disposer 清理 watcher 与媒体根目录。

- [x] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/unit/mediaRoots.test.ts tests/unit/externalChange.test.ts`；`npm run build`；`npx playwright test tests/e2e/multi-window.spec.ts tests/e2e/external.spec.ts tests/e2e/images.spec.ts tests/e2e/tabs.spec.ts --reporter=line`
Expected: PASS。

- [x] **Step 5: Commit**

```bash
git add src/main/documents.ts src/main/images.ts src/main/vault.ts src/main/lib/mediaRoots.ts tests/unit/mediaRoots.test.ts tests/e2e/multi-window.spec.ts
git commit -m "feat: isolate document watchers and media per window"
```

---

### Task 4: 共享设置广播、聚焦窗口菜单与独立侧边栏

**Files:**
- Modify: `src/shared/ipc.ts`、`src/preload/index.ts`、`src/renderer/src/env.d.ts`
- Modify: `src/main/settings.ts`、`src/main/menu.ts`（聚焦窗口菜单勾选状态如需要）
- Modify: `src/renderer/src/useDocument.ts`
- Test: `tests/e2e/multi-window.spec.ts`（追加设置同步/菜单/侧边栏用例）

**Interfaces:**
- `shared/ipc.ts` / preload / env.d.ts：
  - `IPC.settingsChanged = 'settings:changed'`；preload `onSettingsChanged(callback: (settings: Settings) => void): () => void`；`env.d.ts` 同步类型。
- `main/settings.ts`：
  - `registerSettingsIpc` 的 `IPC.updateSettings` 处理：`const updated = await updateSettings(patch)` 后向除发送方 `event.sender.id` 外的所有存活窗口发送 `IPC.settingsChanged, updated`（用 `BrowserWindow.getAllWindows()`）。
  - 主进程其他设置更新（如菜单触发的主题/自动保存由渲染进程 `updateSettings` 完成）沿用；`app.on('browser-window-focus')` 可同步 `toggle-sidebar`/`toggle-autosave` 等菜单勾选状态，至少避免新窗口导致全局菜单失效。
- `renderer/useDocument.ts`：
  - 监听 `window.hypora.onSettingsChanged` 并应用共享设置；次级窗口 `applySettings` 不覆盖本地 `sidebarVisible`（主窗口保持持久化同步）。
  - 次级窗口通过 `updatePreferences` 修改设置仍写全局并广播；`sidebarVisible` 的 `toggleSidebar` 在次级窗口只改本地，主窗口写 `updateSettings({ sidebarVisible })`。
  - 确认侧边栏宽度、主题、字号、内容最大宽度、行距、代码字体等在窗口间同步；避免 `settingsChanged` 与本地版本 gate 冲突（可用 `applySettings` 直接应用广播的完整 Settings，并保留窗口本地 sidebar 状态）。
- `menu.ts`：`sendMenuAction` 已发给聚焦窗口；补 `newWindow` 动作在 Task 1 完成；确保从任一窗口触发 `Ctrl+N`/`Ctrl+S`/首选项等作用于聚焦窗口。

- [x] **Step 1: Write failing tests**

`tests/e2e/multi-window.spec.ts` 追加：
- 打开两个窗口；在窗口 A 打开首选项把主题切换为深色、字号增大、内容最大宽度设为 1200；断言窗口 B 的 `document.documentElement.dataset.theme`、`--hypora-editor-font-size`、`--hypora-editor-content-width` 即时更新；
- 窗口 A 隐藏侧边栏，窗口 B 仍显示自己的文件树；窗口 B 隐藏侧边栏后窗口 A 不受影响，且 `settings.sidebarVisible` 只反映主窗口状态；
- 聚焦窗口 B 按 `Ctrl+N` 新建标签，只作用于 B；聚焦窗口 A 同理；`Ctrl+,` 在聚焦窗口打开首选项。

- [x] **Step 2: Run tests to verify they fail**

Run: `npm run build`；`npx playwright test tests/e2e/multi-window.spec.ts tests/e2e/preferences.spec.ts --reporter=line`
Expected: FAIL（其他窗口不更新设置；菜单/侧边栏/快捷键行为不符）。

- [x] **Step 3: Implement settings broadcast and per-window sidebar behavior**

按 Interfaces 实现；保持现有 `onMenu` 排队与快捷键去重逻辑；新增 `onSettingsChanged` 监听在组件卸载时解除。

- [x] **Step 4: Run tests to verify they pass**

Run: `npm run build`；`npx playwright test tests/e2e/multi-window.spec.ts tests/e2e/preferences.spec.ts tests/e2e/appearance.spec.ts tests/e2e/tabs.spec.ts --reporter=line`
Expected: PASS。

- [x] **Step 5: Commit**

```bash
git add src/shared/ipc.ts src/preload/index.ts src/renderer/src/env.d.ts src/main/settings.ts src/main/menu.ts src/renderer/src/useDocument.ts tests/e2e/multi-window.spec.ts
git commit -m "feat: sync settings and menus across windows"
```

---

### Task 5: 恢复副本按窗口归属隔离

**Files:**
- Modify: `src/shared/ipc.ts`（`RecoveryEntry` 可选 `owner?: string`）
- Modify: `src/main/lib/recoveryStore.ts`、`src/main/recovery.ts`
- Modify: `src/main/windowState.ts`（已提供 ownerId/live owners）
- Test: `tests/unit/recoveryStore.test.ts`、`tests/e2e/multi-window.spec.ts`（恢复隔离用例）

**Interfaces:**
- `RecoveryEntry` 增加可选 `owner?: string`（不暴露到 UI 逻辑也可；解析/序列化保留）；`RecoveryMeta` 同步。
- `recoveryStore.ts`：
  - `recoveryIdForFile(filePath: string, owner?: string): string`：`owner` 为空/undefined 时沿用现有 hash（兼容旧条目）；提供 owner 时对 `${owner}\0${normalizedFilePath}` 哈希，仍输出 `file-<16位hex>`。
  - `parseRecoveryMeta`/`parseRecoveryIndex` 接受并保留可选合法 `owner` 字符串（长度上限 128，拒绝控制字符）；无 owner 的旧条目合法；`sameRecoveryMeta`/`metaOfEntry` 包含 owner。
- `recovery.ts`：
  - `export type RecoveryRequester = { ownerId: string; isPrimary: boolean; liveOwnerIds: ReadonlySet<string> }`。
  - `writeRecovery(payload, owner: string | null = null): Promise<boolean>`：IPC handler 传入 `context.ownerId`；文件 ID 使用 owner；untitled 仍用标签自带 untitledId 但 entry.owner 记录 owner；sidecar/index 写入 owner。
  - `listRecoveriesForWindow(requester)`（或 `listRecoveries(requester)`）：现有过期/缺失清理后只返回 `entry.owner === requester.ownerId || (requester.isPrimary && !requester.liveOwnerIds.has(entry.owner ?? ''))` 的条目；主窗口隐藏属于其他存活窗口的条目；无人认领条目只给主窗口。
  - `deleteRecoveryForWindow(payload, requester)`：次级窗口只能删自己 owner 的条目；主窗口可删自己或无人认领条目；文件条目匹配 owner+路径对应 ID（主窗口删除无人认领同路径条目时清理匹配的无人认领条目）；untitled 条目按 ID 查找并校验可见性。任何其他情况静默 no-op。
  - `readRecoveryForWindow(id, requester)` / `discardRecoveryForWindow(id, requester)` 同样校验可见性；`registerRecoveryIpc` 的 handlers 从 `event.sender` 取 `WindowContext` 构造 requester，无 context 返回空/no-op。
  - 旧导出 `writeRecovery`/`deleteRecovery`/`listRecoveries`/`readRecovery`/`discardRecovery` 若被现有测试引用则保留兼容包装，IPC 必须使用窗口作用域版本。
- `windowState.ts`：`getLiveWindowOwnerIds()` 返回当前存活 context 的 ownerId 集合。

- [x] **Step 1: Write failing tests**

`tests/unit/recoveryStore.test.ts` 扩展：
- 同文件不同 owner 的 `recoveryIdForFile` 不同，无 owner 旧格式保持；owner 校验/保留；`sameRecoveryMeta` 比较 owner；旧 entries 无 owner 仍解析。
`tests/e2e/multi-window.spec.ts` 追加：
- 两个窗口分别调用/触发恢复副本写入（可在页面 evaluate `writeRecovery` 写不同文件/untitled 或通过编辑器修改触发）；断言各自 `listRecoveries()` 只看到自己的条目，B 删除/清理不影响 A；
- 同文件在两窗口都有未保存修改时写入的恢复条目 ID 不同、互不覆盖；
- 重启后主窗口 `listRecoveries()` 能看到上次遗留的无人认领条目，次级窗口不重复显示（可只断言主窗口恢复列表包含遗留条目、次级窗口为空）。

- [x] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/unit/recoveryStore.test.ts`；`npm run build` 后 `npx playwright test tests/e2e/multi-window.spec.ts tests/e2e/recovery.spec.ts --reporter=line`
Expected: FAIL（共享 id/owner 不隔离，次级窗口可见/可删其他窗口恢复副本）。

- [x] **Step 3: Implement recovery ownership scoping**

按 Interfaces 实现；保持现有恢复副本过期/自愈/原子写逻辑与单窗口恢复行为（旧无 owner 条目在主窗口可见）。

- [x] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/unit/recoveryStore.test.ts`；`npm run build`；`npx playwright test tests/e2e/multi-window.spec.ts tests/e2e/recovery.spec.ts --reporter=line`
Expected: PASS。

- [x] **Step 5: Commit**

```bash
git add src/shared/ipc.ts src/main/lib/recoveryStore.ts src/main/recovery.ts tests/unit/recoveryStore.test.ts tests/e2e/multi-window.spec.ts
git commit -m "feat: scope recovery copies per window"
```

---

### Task 6: 多窗口生命周期测试、文档、全量验证、打包与推送

**Files:**
- Modify: `tests/e2e/multi-window.spec.ts`（补关闭/重启/窗口位置与边界用例）
- Modify: `README.md`
- Modify: `docs/superpowers/plans/2026-12-26-multi-window.md`（勾选）
- Modify（本机、gitignore）: `.superpowers/sdd/2026-12-26-multi-window/progress.md`

**Interfaces / 验证要求：**
- 追加 Playwright e2e：
  - 有未保存修改的次级窗口关闭时只确认该窗口；取消关闭保留窗口、确认后关闭且主窗口不受影响；有未保存修改的主窗口关闭时仍提示。
  - 关闭主窗口后次级窗口仍可继续使用与保存；全部窗口关闭应用退出。
  - 主窗口有标签会话 + 次级窗口有不同标签时，重启应用只恢复主窗口会话，不恢复次级窗口标签；主窗口 `windowBounds` 保持主窗口保存值，次级窗口移动/缩放不覆盖它。
- `README.md`：特性补充多窗口（`文件 → 新建窗口`、`Ctrl+Shift+N`）；说明每窗口独立文件夹/文件树/标签、新窗口继承当前文件夹并显示文件树、全局设置共享、主窗口会话/窗口位置恢复、次级窗口不自动恢复、同文件双窗口冲突提示与恢复副本按窗口隔离；快捷键表增加 `Ctrl+Shift+N`。
- 全量验证：
  - `npm run build`；`npx vitest run`（记录实际文件/用例数；现有 62 文件/302 用例 + 本计划新增单测全部通过）。
  - `npx playwright test --reporter=line --global-timeout=1500000`（记录实际总数：现有 233 用例 + 本计划新增多窗口 e2e 全部通过；若系统剪贴板占用阻塞粘贴用例，确认剪贴板恢复后重跑）。
  - mirrors 环境变量下 `npm run dist`；记录 `dist\Hypora-Setup-0.1.0.exe` 大小与 SHA256；`node scripts/packaged-smoke.mjs` 通过（可同时做中文路径 smoke）。
  - 更新本机 `.superpowers/sdd/2026-12-26-multi-window/progress.md`，勾选本计划复选框；提交文档并推送 `origin/main`（DNS 连接失败时用之前验证过的 per-command curloptResolve 方案，不修改持久 git 配置），验证 `HEAD == origin/main` 与工作区干净。

- [x] **Step 1: Add remaining lifecycle e2e**

按上述清单写测试并运行确认（必要时在实现前先让新用例失败，再补齐发现的问题）。

- [x] **Step 2: Update README and docs**

更新 README 多窗口说明、快捷键表、已知限制（次级窗口不跨重启恢复、同文件冲突/恢复副本归属等）；保持原有 PlantUML/宽度/导出文档准确。

- [ ] **Step 3: Run full validation and package**

Run: `npm run build`；`npx vitest run`；`npx playwright test --reporter=line --global-timeout=1500000`；mirrors 下 `npm run dist`；`node scripts/packaged-smoke.mjs`。
Expected: 全部通过；记录安装包大小/SHA256。

- [ ] **Step 4: Commit docs and push**

```bash
git add README.md docs/superpowers/plans/2026-12-26-multi-window.md
git commit -m "docs: document multi-window support"
git push origin main
git rev-parse HEAD origin/main
```
Expected: 本地与 `origin/main` 一致、工作区干净；将实际验证数字记录到本机 ledger。
