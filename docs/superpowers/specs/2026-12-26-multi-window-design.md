# Hypora 多窗口设计（2026-12-26）

## 背景与目标

Typora 支持多窗口，每个窗口有独立的编辑区；用户希望 Hypora 也支持多窗口，并明确要求：**每个窗口各开各的文件夹**。此前还提出“新打开一个窗口时，侧边栏中的文件树也常驻”，本设计通过“新窗口继承创建者当前文件夹并默认显示文件树，之后各窗口独立切换文件夹”同时满足两个诉求。

目标：

- `文件 → 新建窗口`（`Ctrl+Shift+N` / macOS `Cmd+Shift+N`）打开一个独立窗口；原有 `Ctrl+N` 仍在当前窗口新建标签页。
- **每个窗口有独立的文件夹、文件树、搜索、文件操作、标签页、当前文档、编辑状态、撤销历史和滚动位置。**
- 新窗口创建时继承创建者窗口当前打开的文件夹作为初始文件夹；新窗口的侧边栏文件树默认可见（即使全局首选项里侧边栏上次是隐藏的），之后可在该窗口内切换为其他文件夹或隐藏侧边栏。
- 全局设置（主题、字号、内容最大宽度、行距、代码字体、自动保存、后台标签保留数、侧边栏宽度、默认侧边栏设置等）在所有窗口间保持同步；在一个窗口修改首选项后其他窗口即时更新。
- 每个窗口独立关闭；关闭一个窗口不影响其他窗口；所有窗口都关闭才退出应用（沿用现有生命周期）。有未保存修改的窗口关闭时仍逐个确认。
- 不破坏现有单窗口行为、会话恢复、恢复副本、外部修改检测、图片/媒体协议安全边界和导出。

非目标（本轮不做）：

- 文件树或标签页的“在新窗口中打开”右键入口（后续可基于同一窗口创建接口增加）。
- 重启后恢复所有打开的窗口布局与每个次级窗口的标签页；仅主窗口沿用现有会话恢复。
- 窗口拖拽合并、分屏、多显示器布局记忆、跨窗口拖放标签页。
- 修改 Markdown 格式、文件读写规则或导出逻辑。

反目标：

- 一个窗口打开文件夹导致其他窗口的文件树也被替换。
- 新窗口启动时重复恢复主窗口会话，或把主题/字号设置改回默认。
- 两个窗口编辑同一文件时互相覆盖；关闭一个窗口后另一个窗口丢失文件监听或图片权限。
- 为了多窗口把文件操作权限扩大到所有文件夹之外。

## 约束

- 沿用现有 Windows 优先、UTF-8、保留 BOM、拒绝非 UTF-8、数据安全优先等约束；不新增 npm 依赖，不运行 `npm install`。
- 不修改真实笔记库 `D:\Learning\github\knight-boy.github.io`；不终止用户从 `D:\MySoftware\Hypora\Hypora.exe` 启动的旧进程。
- 直接在主分支工作，推送 `origin/main` 已授权；提交消息英文、前缀 `feat:`/`fix:`/`test:`/`docs:`。
- 界面中文；新增的窗口/侧边栏/文件夹状态只在当前运行会话中存在，不写入 Markdown。

## 方案选择

- **方案 A（保留现状）**：单窗口 + 多标签。不满足多窗口诉求。
- **方案 B（全局共享文件夹）**：所有窗口共享一个当前文件夹与文件树，只隔离标签页。实现较小，但与用户明确选择的“每个窗口各开各的文件夹”冲突。
- **方案 C（独立进程）**：每次新建窗口启动新的 Electron 进程。隔离最彻底，但设置同步、外部修改提示、恢复/版本历史和单实例语义都要跨进程协调，成本高且不符合 Electron 现有单主进程架构。
- **方案 D（单主进程、多 BrowserWindow、每窗口独立文件夹与编辑状态）**：采用。共享主进程中的全局设置、恢复/版本存储和媒体协议基础设施；窗口维度隔离文件夹、文件树、文档监听、当前文档、标签、会话与侧边栏显示状态。

## 详细设计

### 1. 主进程窗口上下文

新增 `src/main/windows.ts`（或等效的窗口管理模块），维护 `Map<webContentsId, WindowContext>`：

```
type WindowContext = {
  webContentsId: number
  window: BrowserWindow
  isPrimary: boolean
  folderPath: string | null
  vaultWatcher: FSWatcher | null
  vaultChangeTimer: NodeJS.Timeout | null
  vaultInitialization: Promise<void>
  activeDocumentPath: string | null
  documentWatchers: DocumentWatchers
}
```

- 所有 IPC 处理通过 `event.sender.id` 取对应上下文；不存在的上下文（窗口已销毁）直接拒绝或返回空结果。
- `createAppWindow(options)` 统一创建主/次窗口：`initialFile`、`initialFolder`、`isPrimary`、可选 `cascadeFrom`。
- 主窗口：启动逻辑与现在一致，读取 `settings.lastFolder` 恢复文件夹、读取会话；外部传入文件参数仍在主窗口打开。
- 新窗口（次级）：
  - 由渲染进程 `window:new` IPC（菜单/快捷键/未来入口）创建；`initialFolder` 取发起窗口的 `folderPath`（若没有文件夹则为 `null`）。
  - 不恢复全局会话，不打开主窗口的 `lastFile`；初始界面显示欢迎页，若继承了文件夹则侧边栏文件树立刻可见，用户可点击文件树或新建文档。
  - 窗口大小从创建者窗口位置/大小偏移约 24px 打开，并约束到可见显示器工作区；不写回主窗口的 `windowBounds` 设置。
- 窗口关闭时清理该窗口的文件夹监听、文档监听、媒体根目录，并从上下文表移除；主窗口关闭但还有其他窗口时应用不退出，主窗口角色不自动转移（其他窗口继续运行，只是不再恢复主窗口状态）。
- 窗口 bounds：`trackWindowBounds` 只为主窗口持久化；各窗口实际位置互相独立，不互相覆盖。

### 2. 每窗口文件夹、文件树与文件操作

- 将 `src/main/vault.ts` 的模块级 `currentFolder`、`watcher`、`changeTimer`、`initialization` 移到 `WindowContext`：
  - `pickFolder`、`listVault`、`searchVault`、`createVaultNote`、`renameVaultEntry`、`moveVaultEntry`、`deleteVaultEntry` 都使用发送方窗口的 `folderPath`。
  - 文件夹变化/文件操作完成后的 `vaultChanged` 只发给所属窗口；其他窗口的文件树不受影响。
  - 每个窗口拥有自己的文件夹监听器；即使两个窗口打开同一文件夹，也各自维护监听与刷新。关闭窗口停止对应监听。
  - `searchVault` 的文本索引按窗口/文件夹隔离或改为多文件夹缓存，避免窗口 A 搜索导致窗口 B 缓存失效。
- `openFolder`：
  - 主窗口打开文件夹时继续更新 `settings.lastFolder`，用于下次启动恢复主窗口文件夹。
  - 次级窗口打开文件夹只更新自身 `WindowContext.folderPath` 与监听，**不覆盖** `settings.lastFolder`；`lastFileByFolder`（按文件夹记录上次打开的文件）仍可在任意窗口更新。
- `noteOpenedFile(filePath)` 基于发送方窗口当前文件夹记录 `lastFileByFolder`，不跨窗口污染。
- 新窗口继承文件夹：创建上下文时直接设置 `folderPath = creator.folderPath` 并启动监听，不需要 `settings.lastFolder` 变化；`listVault` 立即能返回文件树。
- 保留现有路径校验（所有文件操作必须位于当前窗口的 `folderPath` 内）。
- 唯一全局主进程保留的状态：`settings`、`recovery`、`versions`、`search index`（按文件夹隔离）、媒体协议注册。

### 3. 每窗口文档监听、当前文档与媒体协议

- `src/main/documents.ts`：
  - `readDocument` / `writeDocument` / `unwatchDocument` / `activateDocument` 使用发送方窗口的 `DocumentWatchers` 与 `activeDocumentPath`。
  - 外部修改/删除通知只发给该窗口；同一文件在两个窗口同时打开时，每个窗口有独立监听器与基线，A 窗口保存后 B 窗口会收到外部修改（干净则平滑重载，有未保存修改则弹出冲突提示，沿用现有保存前冲突校验，不丢数据）。
  - 窗口关闭时销毁其所有文档监听器。
- `src/main/images.ts`：
  - `documentDirectory`、`vaultDirectory` 改为按窗口记录（`WindowContext.activeDocumentPath` 与 `folderPath`）。
  - `saveImage` / `importImage` / `clearCurrentDocument` 根据发送方窗口决定写入该窗口当前文档的 `assets/`，没有当前文档时仍落到共享 `pending-assets`（文件名唯一，不冲突）。
  - `hypora-file` 媒体协议的允许根目录改为当前所有存活窗口的文档目录/文件夹目录 + pending 目录的并集，并按窗口关闭/切换文件夹动态更新；仍拒绝所有窗口目录之外的路径。根相对资源回退查找同样使用这些活跃根目录。
- 导出/打印与版本历史继续使用共享主进程基础设施；文件路径决定各自目录，不依赖当前窗口。
- 恢复副本（按窗口归属隔离）：
  - 每个窗口创建时获得运行期唯一 owner 标识（主进程生成，随窗口上下文保存）；`writeRecovery` 由主进程自动把条目归属到发送方窗口，写入侧车与索引。
  - 文件恢复条目的 ID 使用 owner + 规范化文件路径计算（仍符合现有 `file-<16位hex>` 格式），同一文件在两个窗口同时有未保存修改时各有独立恢复条目，不会互相覆盖；未命名文档已经按标签唯一 ID。
  - `listRecoveries` 只返回：当前窗口 owner 的条目，加上“无人认领”的条目（owner 不属于当前存活的任何窗口，例如上次崩溃遗留）。无人认领条目只展示给主窗口，避免新建次级窗口时重复弹出主窗口正在使用的恢复提示。
  - `deleteRecovery` 只允许删除当前窗口 owner 的条目；主窗口可删除无人认领条目。次级窗口保存/关闭/清理标签不会删除其他窗口的恢复副本。
  - 恢复条目仍保存在共享 `recovery/` 目录；应用重启后旧 owner 全部成为无人认领条目，由主窗口列出并恢复，覆盖次级窗口的崩溃恢复。
  - 若同一文件确实存在多条无人认领恢复副本，恢复时沿用现有文件恢复流程逐条处理；这是崩溃后保留两个窗口未保存版本的必要代价。

### 4. 设置同步与每窗口侧边栏

- 全局设置继续保存在 `settings.json`：主题、字号、内容最大宽度、行距、代码字体、自动保存、延迟、后台标签保留数、侧边栏宽度、默认侧边栏可见性、最近文档、`lastFolder` 等。
- `updateSettings` 成功后：
  - 主进程向除发起窗口以外的所有窗口广播 `settingsChanged`；发起窗口继续使用 IPC 返回值。
  - 渲染进程新增 `onSettingsChanged` 监听，应用共享设置；保留窗口级的侧边栏可见状态（见下）。
  - 主进程菜单的勾选状态（主题、自动保存等）按最新设置同步；菜单动作始终发给当前聚焦窗口（无聚焦窗口时回退第一个存活窗口）。
- 侧边栏可见性：
  - 主窗口沿用 `settings.sidebarVisible` 持久化；切换时更新设置并广播给其他窗口更新其“默认值”但不强制覆盖其他窗口当前状态。
  - 次级窗口拥有独立的 `sidebarVisible` 状态：继承文件夹时初始为 `true`（保证新窗口文件树常驻），用户可在该窗口用 `Ctrl+Shift+L`/菜单隐藏/显示，但次级窗口的切换不写回全局 `settings.sidebarVisible`，不影响主窗口或其他窗口。
  - 侧边栏宽度仍为全局设置（与现有行为一致），修改后同步到所有窗口。
- `vaultExpandedByFolder` 继续按文件夹路径持久化；同文件夹多窗口共享展开状态，不同文件夹互不影响。

### 5. 菜单、快捷键与 IPC

- `MenuAction` 增加 `'newWindow'`；菜单“文件”增加“新建窗口”，加速键 `CommandOrControl+Shift+N`，点击发送给聚焦窗口；预加载快捷键映射增加 `Ctrl+Shift+N` -> `newWindow`（注意输入法组词期间仍忽略）。
- 新增 IPC：
  - `IPC.newWindow = 'window:new'`：preload `newWindow(): Promise<void>`，主进程用发送方窗口的 `folderPath` 创建新窗口。
  - `IPC.windowRole` 或 preload 暴露 `isPrimaryWindow: boolean`（创建窗口时通过 `additionalArguments` 注入，如 `--hypora-window-role=primary|secondary`）。
  - `IPC.settingsChanged = 'settings:changed'`：主进程广播设置；preload `onSettingsChanged(callback): () => void`，`env.d.ts` 同步类型。
- 应用菜单改为安装一次（或重建时点击始终发给聚焦窗口），避免每开一个窗口重建菜单导致其他窗口菜单状态丢失；主窗口/次级窗口共用同一菜单模板；窗口获得焦点时同步菜单勾选状态可随后续实现，至少 `toggle-sidebar` 与 `autoSave` 勾选不能因全局设置影响次级窗口独立状态。

### 6. 渲染进程初始化与会话

- `useDocument` 通过 `window.hypora.isPrimaryWindow` 区分角色：
  - 主窗口：保持现有启动逻辑（参数文件 → 打开；否则恢复 `settings.session`；再按 `lastFolder` 恢复文件夹与上次文件）。
  - 次级窗口：加载设置后只 `refreshVault()` 取得主进程已设置的继承文件夹，若存在文件夹则将本地 `sidebarVisible` 设为 `true`；不调用 `restoreSession`、不打开 `lastFileByFolder`、不主动改变主窗口会话。
  - 次级窗口 `persistSessionNow` / `schedulePersistSession` 不写 `settings.session`；关闭时只保留正常的脏文档确认与恢复副本逻辑。主窗口关闭时仍按现有逻辑保存主窗口会话。
  - 次级窗口修改设置（主题、字号、内容宽度等）仍正常调用 `updateSettings`，全局生效并同步到其他窗口。
- 新窗口创建后由主进程加载相同的 renderer 页面；窗口标题、标签栏、编辑器实例池（每个窗口自己的 React 实例）、撤销历史、查找状态天然独立。
- 打开文件夹/关闭标签/外部变更监听、图片插入、保存、导出等沿用现有回调，仅通过窗口上下文隔离主进程状态。
- `onVaultChanged` 只收到本窗口事件；`onExternalChanged` 只收到本窗口的文档监听事件；`onSettingsChanged` 应用共享设置。
- `MenuAction` 的 `newWindow` 由 `useDocument` 调 `window.hypora.newWindow()` 完成；失败时显示错误提示而不崩溃。

### 7. 安全与兼容性

- 所有文件操作仍以**当前窗口的文件夹**为边界，不能通过另一个窗口的文件夹访问越权路径。
- 媒体协议允许根目录取所有存活窗口根目录的并集，窗口关闭/切换文件夹后立即收回旧根目录；保留目录穿越拒绝和扩展名白名单。
- 同一文件的保存前 `expectedContent` 冲突检查继续生效；两窗口并发保存不会静默覆盖磁盘新内容。
- 关闭一个有未保存修改的窗口只弹出该窗口的确认框；其他窗口不受影响。
- 不改变 Markdown 读写、导出、PlantUML 运行时、内容宽度设置等已有行为。
- 次级窗口不恢复会话，避免重启后重复打开主窗口标签；主窗口会话恢复与现有测试完全兼容。

## 验证计划

- 单元测试（先失败后通过）：
  - 窗口/文件夹上下文解析：按 sender 隔离文件夹、文件夹监听启停、关闭清理；主/次窗口 `lastFolder` 更新规则。
  - 文档监听：两个窗口独立基线、保存后另一窗口收到外部变更；窗口关闭解除监听。
  - 媒体根目录管理：多窗口根目录并集、窗口关闭/切换文件夹后失效、越权路径拒绝、各窗口图片写入目标目录正确。
  - 恢复副本归属：同文件双窗口写入不同 owner 条目、`listRecoveries` 过滤其他存活窗口条目、次级窗口不能删除主窗口条目、主窗口可列出/清理无人认领条目、同文件恢复条目互不覆盖。
  - 设置合并/广播、`newWindow` 参数解析、`isPrimaryWindow` 标记解析。
- Playwright e2e：
  - 菜单/`Ctrl+Shift+N` 新建窗口：窗口数变为 2；新窗口继承当前文件夹并显示文件树/欢迎页；主窗口文件夹/标签不受影响。
  - 各窗口独立文件夹：窗口 A 打开文件夹 A，窗口 B 打开文件夹 B；A/B 的文件树、新建/重命名/删除/搜索仅影响各自文件夹；窗口 B 不覆盖主窗口 `lastFolder`。
  - 独立编辑状态：同一/不同文件在窗口 A/B 打开编辑、切换、保存互不干扰；A 修改全局主题/字号/内容宽度后 B 即时同步；次级窗口侧边栏可独立隐藏/显示。
  - 外部修改：同一文件在两个窗口打开，A 保存后 B 干净文档自动重载、B 有修改时提示冲突且不丢内容。
  - 生命周期：关闭次级窗口不影响主窗口；关闭有未保存修改的窗口只提示该窗口；关闭主窗口次级窗口继续运行；全部关闭后退出；重启只恢复主窗口会话。
  - 回归：现有单窗口 e2e 全量、单测、构建、`npm run dist`、packaged smoke 通过。
- 文档：更新 README 多窗口说明与快捷键；设计文档与实现计划提交；本机 ledger 记录验证结果与打包安装包大小/SHA256。

## 留给构建者的决定

- `WindowContext` 具体文件拆分（`windows.ts` 与 `vault.ts`/`documents.ts` 的依赖方向），避免循环依赖。
- 次级窗口初始 bounds 的具体偏移与工作区约束算法。
- 菜单勾选状态同步实现细节，以及是否抽取共享窗口/文件夹状态管理模块。
- 测试中模拟新窗口打开文件夹、同文件双窗口外部修改的具体 Playwright helper 形式。
- 无人认领恢复副本在同一文件存在多条时，恢复列表展示顺序与恢复后的提示文案（沿用现有机制即可）。
