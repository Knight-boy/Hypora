# 标签增强实施计划（第四批 C）

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 标签支持拖拽排序、中键关闭、关闭其他/右侧、固定，并在重启后保留顺序与固定状态。

**Architecture:** 顺序与固定的不变量放在 `tabsStore` reducer；固定状态随现有 session 设置持久化；`useDocument` 把关闭流程抽成可等待的 `closeTabNow` 以支持批量关闭；`TabBar` 只负责拖拽指示、图钉与右键菜单。

**Tech Stack:** Electron + React + TypeScript + Vitest + Playwright。

**Spec:** `docs/superpowers/specs/2026-12-20-tab-enhancements-design.md`

## Global Constraints

- 仅 UTF-8，保留 BOM；非 UTF-8 拒绝；“不动就不变”。
- 唯一最终用户；不丢数据优先；界面中文；代码、注释、提交英文。
- 提交前缀 `feat:`/`fix:`/`test:`/`chore:`/`docs:`；不合并分支；推送 `origin/main` 已获授权。
- 未经允许不运行 `npm install`；本批不新增依赖。
- 中文输入法：不在组合输入期间改写内容或拦截按键。
- 每项先写失败测试并确认失败，再实现、验证、提交。
- 非目标：跨分组拖拽、溢出菜单增强、标签分组/颜色、文件树键盘导航、`Ctrl+P`、全库搜索。

## Review Focus

1. 固定标签被“关闭其他/右侧”批量关闭，或拖拽后出现在未固定标签之后 —— `tabsStore` 分区单测 + e2e（Task 1/3/4）。
2. 旧会话没有 `pinnedFiles` 时无法恢复，或非法值导致 session 被整体丢弃 —— `settings` 单测（Task 2）。
3. 批量关闭绕过未保存确认，或在保存失败/写入中强关标签 —— e2e 脏标签用例（Task 3）。
4. 拖拽插入位置与看到的不一致（尤其含溢出隐藏标签时）—— 使用完整 `tabs` 下标 + e2e（Task 4）。
5. 中键关闭被标签与关闭按钮重复触发 —— 现有事件路径只保留一处 + e2e（Task 4）。

---

### Task 1: 标签状态：固定与排序

**Files:**
- Modify: `src/renderer/src/state/tabsStore.ts`
- Test: `tests/unit/tabsStore.test.ts`

**Interfaces:**
- Produces: `Tab.pinned: boolean`
- Produces: `{ type: 'move'; id: string; toIndex: number }`、`{ type: 'setPinned'; id: string; pinned: boolean }`
- Produces: `sessionFromState` 的 `pinnedFiles: string[]`（`files` 顺序不变）

- [x] **Step 1: 写失败的单测**

```ts
test('move 重排标签，固定标签始终在前', () => {
  const state = opened(makeTab({ id: 'a' }), makeTab({ id: 'b' }), makeTab({ id: 'c' }))
  const moved = tabsReducer(state, { type: 'move', id: 'c', toIndex: 0 })
  if (moved.kind !== 'tabs') throw new Error('expected tabs')
  expect(moved.tabs.map((t) => t.id)).toEqual(['c', 'a', 'b'])
  const pinned = tabsReducer(moved, { type: 'setPinned', id: 'b', pinned: true })
  if (pinned.kind !== 'tabs') throw new Error('expected tabs')
  expect(pinned.tabs.map((t) => t.id)).toEqual(['b', 'c', 'a'])
  expect(tabsReducer(pinned, { type: 'move', id: 'a', toIndex: 0 }).kind).toBe('tabs')
  const cross = tabsReducer(pinned, { type: 'move', id: 'a', toIndex: 0 })
  if (cross.kind !== 'tabs') throw new Error('expected tabs')
  expect(cross.tabs.map((t) => t.id)).toEqual(['b', 'c', 'a'])
})

test('sessionFromState 记录固定标签的文件路径', () => {
  const state = opened(makeTab({ id: 'a', filePath: 'D:\\a.md', pinned: true }), makeTab({ id: 'b', filePath: 'D:\\b.md' }))
  expect(sessionFromState(state)).toEqual({ files: ['D:\\a.md', 'D:\\b.md'], activeFile: 'D:\\b.md', pinnedFiles: ['D:\\a.md'] })
})
```

同时覆盖：不存在的 id、`toIndex` 越界夹取、`setPinned` 重复设置不改变引用。

- [x] **Step 2: 运行确认失败**

Run: `npx vitest run tests/unit/tabsStore.test.ts`
Expected: FAIL，`pinned` 未知字段或 `move` 未处理。

- [x] **Step 3: 实现**

- `Tab` 增加 `pinned: boolean`；`makeTab` 测试工厂补默认 `false`。
- `normalizePinned(tabs)`：稳定分区，只有顺序变化时返回新数组。
- `move`：移除后把 `toIndex` 夹取到 `[0, rest.length]`，插入，再分区。
- `setPinned`：更新后分区。
- `sessionFromState`：`pinnedFiles` 取有路径且固定的标签。

- [x] **Step 4: 运行确认通过**

Run: `npx vitest run tests/unit/tabsStore.test.ts`
Expected: 全部通过。

- [x] **Step 5: 提交**

```powershell
git add src/renderer/src/state/tabsStore.ts tests/unit/tabsStore.test.ts
git commit -m "feat: support pinned and reordered tabs"
```

---

### Task 2: 会话设置持久化固定标签

**Files:**
- Modify: `src/shared/settings.ts`
- Test: `tests/unit/settings.test.ts`

**Interfaces:**
- Consumes: Task 1 的 `pinnedFiles` 形状。
- Produces: `Settings['session'] = { files: string[]; activeFile: string | null; pinnedFiles: string[] }`

- [x] **Step 1: 写失败的单测**

```ts
test('session.pinnedFiles 可选、去重并过滤非字符串', () => {
  const base = DEFAULT_SETTINGS
  expect(mergeSettings(base, { session: { files: ['D:\\a.md'], activeFile: null, pinnedFiles: ['D:\\a.md', 'D:\\a.md', 3] } }).session)
    .toEqual({ files: ['D:\\a.md'], activeFile: null, pinnedFiles: ['D:\\a.md'] })
  expect(mergeSettings(base, { session: { files: ['D:\\a.md'], activeFile: null } }).session)
    .toEqual({ files: ['D:\\a.md'], activeFile: null, pinnedFiles: [] })
  expect(mergeSettings(base, { session: { files: ['D:\\a.md'], activeFile: null, pinnedFiles: 'x' } }).session)
    .toEqual({ files: ['D:\\a.md'], activeFile: null, pinnedFiles: [] })
})
```

- [x] **Step 2: 运行确认失败**

Run: `npx vitest run tests/unit/settings.test.ts`
Expected: FAIL，pinnedFiles 未校验/未归一化。

- [x] **Step 3: 实现**

在 `mergeSettings` 的 session 校验里：`pinnedFiles` 非数组时用 `[]`；过滤字符串并去重；输出总是包含 `pinnedFiles`。

- [x] **Step 4: 运行确认通过**

Run: `npx vitest run tests/unit/settings.test.ts`
Expected: 全部通过。

- [x] **Step 5: 提交**

```powershell
git add src/shared/settings.ts tests/unit/settings.test.ts
git commit -m "feat: persist pinned tabs in the session"
```

---

### Task 3: 可等待的关闭与批量关闭

**Files:**
- Modify: `src/renderer/src/useDocument.ts`
- Test: `tests/e2e/tab-enhancements.spec.ts`

**Interfaces:**
- Consumes: Task 1/2 的状态与设置。
- Produces（`useDocument` 返回）:
  - `moveTab: (id: string, toIndex: number) => void`
  - `togglePinTab: (id: string) => void`
  - `closeOtherTabs: (id: string) => void`
  - `closeTabsToRight: (id: string) => void`

- [x] **Step 1: 写失败的 e2e**

新建 `tests/e2e/tab-enhancements.spec.ts`：

```ts
test('关闭其他标签只留下目标标签', async () => {
  // 打开 3 个文件，右键中间标签 → 关闭其他标签
  // 断言只剩中间标签
})

test('关闭右侧标签保留左侧与固定标签', async () => {
  // 打开 3 个文件，固定最后一个，右键第一个 → 关闭右侧
  // 断言只剩第一个与固定的那个
})

test('关闭其他时拒绝确认则保留未保存标签', async () => {
  // 关闭自动保存，编辑其中一个标签，stub window.confirm 返回 false
  // 右键另一个标签 → 关闭其他标签
  // 断言未保存标签仍在
})
```

- [x] **Step 2: 运行确认失败**

Run: `npm run build && npx playwright test tests/e2e/tab-enhancements.spec.ts`
Expected: FAIL，菜单项不存在。

- [x] **Step 3: 实现**

- 把 `closeTab` 的内层异步流程改为 `closeTabNow(id): Promise<boolean>`；`closeTab` 为 `void closeTabNow(id)`。
- `moveTab`、`togglePinTab`：`apply` 对应动作并 `schedulePersistSession()`。
- `closeOtherTabs(id)` / `closeTabsToRight(id)`：快照目标 id 列表（排除目标与固定标签），串行 `await closeTabNow`。
- `restoreSession`：恢复标签后按 `session.pinnedFiles`（大小写不敏感）应用 `setPinned`。
- 返回对象与 `UseDocument` 类型补上四个方法。

- [x] **Step 4: 运行确认通过**

Run: `npm run build && npx playwright test tests/e2e/tab-enhancements.spec.ts`
Expected: 通过。

- [x] **Step 5: 提交**

```powershell
git add src/renderer/src/useDocument.ts tests/e2e/tab-enhancements.spec.ts
git commit -m "feat: add batch tab closing and pinning"
```

---

### Task 4: 标签栏拖拽、图钉与右键菜单

**Files:**
- Modify: `src/renderer/src/tabs/TabBar.tsx`
- Modify: `src/renderer/src/tabs/tabs.css`
- Modify: `src/renderer/src/App.tsx`
- Test: `tests/e2e/tab-enhancements.spec.ts`

**Interfaces:**
- Consumes: Task 3 的 `moveTab`、`togglePinTab`、`closeOtherTabs`、`closeTabsToRight`。
- Produces: `TabBarProps` 新增 `onMove`、`onTogglePin`、`onCloseOthers`、`onCloseRight`。

- [x] **Step 1: 写失败的 e2e**

在 `tab-enhancements.spec.ts` 增加：

```ts
test('拖拽标签排序并在重启后保留', async () => {
  // 3 个标签，把第三个拖到第一个左半边
  // 断言 .tab-title 顺序变化；重启后顺序一致
})

test('中键关闭标签', async () => {
  // 2 个标签，中键点击第一个
  // 断言只剩第二个
})

test('固定标签排到最前、显示图钉并在重启后保留', async () => {
  // 右键第二个标签 → 固定标签
  // 断言它成为第一个、有 .tab-pin；重启后仍固定
})
```

- [x] **Step 2: 运行确认失败**

Run: `npm run build && npx playwright test tests/e2e/tab-enhancements.spec.ts -g "拖拽|中键|固定"`
Expected: FAIL。

- [x] **Step 3: 实现**

- `TabBarProps` 增加四个回调；`App.tsx` 从 `doc` 传入。
- `.tab` 增加 `draggable`、`onDragStart`、`onDragOver`、`onDragLeave`、`onDrop`、`onDragEnd`；`dragover` 只在同一固定分组时 `preventDefault`，按 `clientX` 相对中心决定插入到左/右并加 `.tab-drop-left`/`.tab-drop-right`。
- 插入下标 = 目标标签在完整 `tabs` 数组中的下标 +（右侧 ? 1 : 0）。
- 固定标签标题前渲染 `.tab-pin`（`aria-label="已固定"`），测量元素同步。
- 右键菜单状态改为 `{ tabId, filePath: string | null, x, y }`；菜单项按设计文档顺序渲染。
- CSS：图钉大小、拖拽指示（左侧/右侧 2px 强调色边框）。

- [x] **Step 4: 运行确认通过**

Run: `npm run build && npx playwright test tests/e2e/tab-enhancements.spec.ts`
Expected: 全部通过。

- [x] **Step 5: 提交**

```powershell
git add src/renderer/src/tabs/TabBar.tsx src/renderer/src/tabs/tabs.css src/renderer/src/App.tsx tests/e2e/tab-enhancements.spec.ts
git commit -m "feat: reorder, pin and batch-close tabs from the tab bar"
```

---

### Task 5: 文档、全量验证与打包

**Files:**
- Modify: `README.md`
- Modify: `docs/superpowers/specs/2026-12-20-tab-enhancements-design.md`（如实现有偏差）
- Modify: `docs/superpowers/plans/2026-12-20-tab-enhancements.md`（勾选完成项）

- [x] **Step 1: 更新 README**

多标签特性补充：拖拽排序、中键关闭、关闭其他/右侧、固定标签，顺序与固定状态重启后保留。

- [x] **Step 2: 全量验证**

Run: `npm run build`
Run: `npm test`
Run: `npx playwright test`
Expected: 全部通过。

- [x] **Step 3: 重新打包**

Run: `npm run dist`
记录安装包大小与 SHA256。

- [x] **Step 4: 打包版冒烟**

至少验证：启动、拖拽排序、固定、关闭其他、重启后顺序与固定状态保留。

- [x] **Step 5: 提交并推送**

```powershell
git add README.md docs/superpowers/specs/2026-12-20-tab-enhancements-design.md docs/superpowers/plans/2026-12-20-tab-enhancements.md
git commit -m "docs: document tab enhancements"
git push origin main
```
