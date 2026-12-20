# 跨标签撤销历史实施计划（保留编辑器实例）

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 切换标签时不销毁 Milkdown 编辑器，把 DOM 摘下保存并在切回时重新挂载，从而保留原生撤销/重做历史。

**Architecture:** 纯 LRU 池 `editorPool.ts` 管理实例生命周期；`MarkdownEditor` 内的插件闭包改为读取与实例同寿命的 `runtime` 对象；`useDocument` 在标签切换时使用稳定的 `editorKey`（`attachTab`），并在标签关闭/重命名时清理实例。

**Tech Stack:** Electron + React + TypeScript + Milkdown（ProseMirror）+ Vitest + Playwright。

**Spec:** `docs/superpowers/specs/2026-12-21-cross-tab-undo-design.md`

## Global Constraints

- 仅 UTF-8，保留 BOM；非 UTF-8 拒绝；“不动就不变”。
- 唯一最终用户；不丢数据优先；界面中文；代码、注释、提交英文。
- 提交前缀 `feat:`/`fix:`/`test:`/`chore:`/`docs:`；不合并分支；推送 `origin/main` 已获授权。
- 未经允许不运行 `npm install`；本批不新增依赖。
- 中文输入法：不在组合输入期间改写内容或拦截按键。
- 每项先写失败测试并确认失败，再实现、验证、提交。
- 非目标：跨重启撤销、源码模式历史、多编辑器同时挂载、文件树键盘导航。

## Review Focus

1. 复用实例后 `onChange`/查找状态回调仍指向已卸载标签的旧 ref，输入被记到错误标签。
2. 外部重载或重命名后复用旧实例，显示旧内容或按旧目录解析图片。
3. 关闭标签后实例未销毁，池无限增长；或超过上限仍不淘汰。
4. 源码模式与所见即所得来回切换后内容丢失/重复。
5. 摘下/挂上 DOM 时丢失事件监听、选区或滚动位置。

---

### Task 1: 编辑器实例池

**Files:**
- Create: `src/renderer/src/editor/editorPool.ts`
- Test: `tests/unit/editorPool.test.ts`

**Interfaces:**
- Produces:
  - `export type PoolOptions<T> = { limit: number; dispose: (value: T) => void }`
  - `export type EditorPool<T> = { get(key: string): T | undefined; put(key: string, value: T): void; drop(key: string): void; retain(keys: ReadonlySet<string>): void; size(): number }`
  - `export function createEditorPool<T>(options: PoolOptions<T>): EditorPool<T>`

- [x] **Step 1: 写失败的单测**

```ts
test('超过上限时淘汰最久未使用的条目并销毁', () => {
  const disposed: string[] = []
  const pool = createEditorPool<string>({ limit: 2, dispose: (v) => disposed.push(v) })
  pool.put('a', 'A')
  pool.put('b', 'B')
  pool.get('a') // a 变成最近使用
  pool.put('c', 'C') // 淘汰 b
  expect(pool.get('b')).toBeUndefined()
  expect(pool.get('a')).toBe('A')
  expect(disposed).toEqual(['B'])
})

test('put 同 key 先销毁旧值，retain 清理不在集合中的条目', () => {
  const disposed: string[] = []
  const pool = createEditorPool<string>({ limit: 3, dispose: (v) => disposed.push(v) })
  pool.put('a', 'A1')
  pool.put('a', 'A2')
  expect(disposed).toEqual(['A1'])
  pool.put('b', 'B')
  pool.retain(new Set(['a']))
  expect(disposed).toEqual(['A1', 'B'])
  expect(pool.size()).toBe(1)
})

test('drop 销毁并移除，limit 为 1 时只保留最新', () => {
  const disposed: string[] = []
  const pool = createEditorPool<string>({ limit: 1, dispose: (v) => disposed.push(v) })
  pool.put('a', 'A')
  pool.put('b', 'B')
  expect(disposed).toEqual(['A'])
  pool.drop('b')
  expect(disposed).toEqual(['A', 'B'])
  expect(pool.size()).toBe(0)
})
```

- [x] **Step 2: 运行确认失败**：`npx vitest run tests/unit/editorPool.test.ts`
- [x] **Step 3: 实现**：`Map` 保持插入顺序；`get` 命中时删除再写入；`put`/`drop`/`retain` 按设计调用 `dispose`。
- [x] **Step 4: 运行确认通过**
- [x] **Step 5: 提交** `feat: add editor instance pool`

---

### Task 2: 稳定运行状态（行为不变的重构）

**Files:**
- Modify: `src/renderer/src/editor/MarkdownEditor.tsx`

**Interfaces:**
- Produces（模块内）:
  - `type EditorRuntime = { documentPathRef: { current: string | null }; callbacks: { onChange: () => void; onFindStatusChange?: (status: FindStatus) => void }; imageRefreshers: Set<() => void>; footnoteRefreshers: Set<() => void>; codeBlockRefreshers: Set<() => void> }`
- 现有组件属性与导出不变。

- [x] **Step 1: 基线验证**

Run: `npm run build && npx playwright test tests/e2e/editor.spec.ts tests/e2e/find.spec.ts tests/e2e/images.spec.ts`
Expected: 全部通过（重构前基线）。

- [x] **Step 2: 重构**

- 在组件内创建 `runtimeRef = useRef<EditorRuntime>({...})`（每次挂载新建）。
- `createFindPlugin((status) => runtime.callbacks.onFindStatusChange?.(status))`。
- `markdownUpdated` 回调调用 `runtime.callbacks.onChange()`。
- `mediaContext.getDocumentPath` 读 `runtime.documentPathRef.current`；`refreshers` 用 runtime 的集合；脚注/代码块插件同样。
- 每次渲染更新 `runtime.callbacks` 与 `runtime.documentPathRef.current`；`documentPath` 变化的 effect 刷新图片。
- 删除不再需要的组件级 ref（`onChangeRef`、`onFindStatusChangeRef`、`imageRefreshersRef` 等）。

- [x] **Step 3: 回归验证**

Run: `npm run build && npx playwright test tests/e2e/editor.spec.ts tests/e2e/find.spec.ts tests/e2e/images.spec.ts tests/e2e/tabs.spec.ts`
Expected: 全部通过，行为不变。

- [x] **Step 4: 提交** `refactor: share stable editor runtime state`

---

### Task 3: 实例复用与标签挂载

**Files:**
- Modify: `src/renderer/src/editor/MarkdownEditor.tsx`
- Modify: `src/renderer/src/App.tsx`
- Modify: `src/renderer/src/useDocument.ts`

**Interfaces:**
- Consumes: Task 1 的 `createEditorPool`、Task 2 的 `EditorRuntime`。
- Produces:
  - `MarkdownEditorProps` 新增 `tabId: string`、`editorKey: number`。
  - `src/renderer/src/editor/editorInstances.ts`：模块级 `editorPool`、`retainEditorInstances(ids)`、`dropEditorInstance(tabId)`。
  - `useDocument` 内部 `attachTab(tabId, markdown, selection, focus)`：用标签现有 `editorKey` 挂载，不分配新 key。

- [x] **Step 1: 失败用例先留给 Task 4 的 e2e；本任务以现有全量回归为门禁**

本任务是生命周期改造，行为正确性由 Task 4 的撤销 e2e 与现有套件共同验证。

- [x] **Step 2: 实现**

- `editorInstances.ts`：`createEditorPool<StashedEditor>({ limit: 8, dispose: (item) => void item.editor.destroy().catch(...) })`。
- `MarkdownEditor`：
  - 属性增加 `tabId`、`editorKey`。
  - 挂载 effect：先查池，满足 `editorKey` 与正文一致则复用；否则 `drop` 并按现有流程创建。
  - 创建完成后记录 `editorKey`、`runtime`、DOM 节点。
  - cleanup：已创建则摘下 `root.childNodes`、记录正文（`editor.action(getMarkdown())`）并 `pool.put(tabId, ...)`；未创建完则维持销毁。
  - 复用分支：更新 runtime、把节点 append 到新 root、恢复滚动、按需聚焦。
- `App.tsx`：传 `tabId={activeTab.id}`、`editorKey={activeTab.editorKey}`；`useEffect` 在 `doc.tabs` 变化时 `retainEditorInstances(new Set(ids))`。
- `useDocument`：
  - 新增 `attachTab`，把 `switchToTab`、`closeTabNow` 的邻居激活、`toggleSourceMode` 退出路径从 `remountTab` 改为 `attachTab`。
  - `relocateTab` 中 `dropEditorInstance(tab.id)`。

- [x] **Step 3: 回归与类型检查**

Run: `npm run build && npx playwright test tests/e2e/tabs.spec.ts tests/e2e/editor.spec.ts tests/e2e/view.spec.ts tests/e2e/images.spec.ts tests/e2e/find.spec.ts`
Expected: 全部通过。

- [x] **Step 4: 提交** `feat: keep editor instances alive across tabs`

---

### Task 4: 撤销历史 e2e

**Files:**
- Create: `tests/e2e/undo-history.spec.ts`

- [x] **Step 1: 写 e2e（期望失败，若 R3 已完成则用于防回归）**

```ts
test('切回标签后 Ctrl+Z 撤销该标签的输入', async () => {
  // 打开 basic.md 与 table.md
  // 在 basic 末尾输入“撤销我”
  // 切到 table，再切回 basic
  // Ctrl+Z：编辑器中不再包含“撤销我”
  // Ctrl+Shift+Z：重新出现
})

test('切回标签后撤销不影响另一个标签', async () => {
  // A 输入，切 B 输入，切 A 撤销，B 内容不变
})

test('源码模式来回切换后仍可撤销', async () => {
  // 输入，Ctrl+/ 进源码模式，再 Ctrl+/ 回来，Ctrl+Z 撤销
})
```

- [x] **Step 2: 运行并按结果处理**

Run: `npm run build && npx playwright test tests/e2e/undo-history.spec.ts`
Expected: 通过（Task 3 已实现）。若失败，用 systematic-debugging 定位，不允许改测试来掩盖。

- [x] **Step 3: 提交** `test: cover undo history across tabs`

---

### Task 5: 文档、全量验证与打包

**Files:** `README.md`、设计文档、本计划。

- [x] **Step 1: README** 标签特性补充“跨标签保留撤销/重做历史”。
- [x] **Step 2: 全量验证** `npm run build`、`npm test`、`npx playwright test`。
- [x] **Step 3: 打包** `npm run dist`，记录大小与 SHA256。
- [x] **Step 4: 打包版冒烟** 启动、两个标签、切回后撤销、重启正常。
- [x] **Step 5: 提交并推送** `docs: document cross-tab undo history` + `git push origin main`。
