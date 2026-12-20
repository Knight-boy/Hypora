# 跨标签撤销历史设计（保留编辑器实例）

日期：2026-12-21

用户选择“保留编辑器实例”的方案：切换标签时不销毁 Milkdown/ProseMirror 编辑器，而是把它的 DOM 摘下保存，切回时重新挂上。这样撤销/重做、输入分组和选区历史都是原生行为，无需近似实现。

## 意图

在多个标签之间来回切换后，`Ctrl+Z` 仍能撤销在该标签里做过的修改；不改变编辑器内部的任何编辑语义。

## 范围

1. **编辑器实例池**：按标签 id 保存已创建但未挂载的编辑器实例，LRU 上限 8；被淘汰、标签关闭或路径变化时销毁。
2. **重新挂载**：切回标签时，把保存的 DOM 节点重新挂到新的容器，跳过 Milkdown 创建。
3. **共享运行状态**：编辑器的插件闭包（变更回调、查找状态、图片上下文、脚注/代码块刷新器）改为读取每个实例的稳定状态对象，挂载时更新其字段，避免闭包指向已卸载组件的旧 ref。
4. **失效规则**：
   - 文件被重命名/移动：销毁该标签的实例（图片目录已变化）。
   - 内容被外部重载、恢复副本载入、丢弃修改等替换：编辑器 key 变化，实例不匹配即销毁重建。
   - 标签关闭：实例随 `retain` 清理。
   - 源码模式切换：进入时摘下，退出时若内容未变则复用。
5. **容量**：最多保留 8 个后台实例；超出按最久未使用淘汰并 `destroy()`。

## 非目标（本批不做）

- 撤销历史跨应用重启持久化。
- 源码模式 textarea 的撤销历史跨标签保留（仍是浏览器原生、切换即丢）。
- 标签实例的内存占用可视化或设置项。
- 同时挂载多个编辑器（始终只有一个在 DOM 中）。
- 第 4 类 D（文件树键盘导航/过滤）。

## 反面目标

- 切回标签后编辑器显示旧内容，或图片按上一个标签的目录解析。
- 旧标签的 `onChange` 在新标签输入时被触发（闭包指向旧 ref）。
- 关闭标签后实例仍留在池中不释放，或超过上限仍无限增长。
- 重命名文件后复用旧实例，图片/链接仍指向旧目录。
- 撤销历史保留的代价是编辑器出现重复的 DOM、重复的事件监听或重复的插件。
- 源码模式与所见即所得来回切换后内容丢失或重复。

## 1. 编辑器实例池

### 行为

纯模块 `src/renderer/src/editor/editorPool.ts`：

```ts
export type PoolOptions<T> = { limit: number; dispose: (value: T) => void }
export type EditorPool<T> = {
  get(key: string): T | undefined
  put(key: string, value: T): void
  drop(key: string): void
  retain(keys: ReadonlySet<string>): void
  size(): number
}
export function createEditorPool<T>(options: PoolOptions<T>): EditorPool<T>
```

- `get`：命中时标记为最近使用。
- `put`：写入并标记最近使用；已存在同 key 时先 `dispose` 旧值；超过 `limit` 时淘汰最久未使用的并 `dispose`。
- `drop`：存在则移除并 `dispose`。
- `retain`：移除不在集合中的条目并 `dispose`。

### 方案与取舍

- **方案 A（选定）**：独立的 LRU 池，`dispose` 注入，可单测且与 Milkdown 无关。
- **方案 B（放弃）**：在 `MarkdownEditor` 里用一个 `Map` 直接实现。无法独立测试淘汰与销毁顺序，容易泄漏。

## 2. 编辑器实例与稳定运行状态

### 行为

```ts
type EditorCallbacks = {
  onChange: () => void
  onFindStatusChange?: (status: FindStatus) => void
}

type EditorRuntime = {
  documentPathRef: { current: string | null }
  callbacks: EditorCallbacks
  imageRefreshers: Set<() => void>
  footnoteRefreshers: Set<() => void>
  codeBlockRefreshers: Set<() => void>
}

type StashedEditor = {
  editor: Editor
  nodes: ChildNode[]      // 从容器摘下的编辑器 DOM
  runtime: EditorRuntime // 插件闭包持有的稳定对象
  editorKey: number
  bodyMarkdown: string   // 摘下时的正文，用于判断能否复用
}
```

- `MarkdownEditor` 的插件闭包不再直接捕获 `onChangeRef` 等组件级 ref，而是捕获 `runtime.callbacks` 与 `runtime.documentPathRef`。
- 每次挂载（新建或复用）时：
  - `runtime.callbacks.onChange = onChange`、`onFindStatusChange = onFindStatusChange`；
  - `runtime.documentPathRef.current = documentPath` 并触发图片刷新。
- 复用实例时跳过 `Editor.make()`/`create()`，只把 `nodes` 重新 append 到新容器，并恢复滚动位置、按需聚焦。

### 方案与取舍

- **方案 A（选定）**：运行时对象与实例同寿命，组件只更新其字段。插件闭包永远读到当前值。
- **方案 B（放弃）**：每次挂载重新注册 listener。Milkdown 的 listener 注册没有反注册接口，旧回调仍会执行。

## 3. 标签挂载生命周期

### 行为

- `MarkdownEditor` 新增属性 `tabId: string`、`editorKey: number`。
- 挂载时：

```ts
const candidate = pool.get(tabId)
const reusable =
  candidate !== undefined &&
  candidate.editorKey === editorKey &&
  candidate.bodyMarkdown === splitFrontMatter(markdown).body
if (candidate !== undefined && !reusable) pool.drop(tabId)
```

- 可复用时：更新 runtime、重新挂载 DOM、恢复滚动、聚焦；不创建新编辑器。
- 不可复用时：按现有流程创建；创建完成后把 `nodes`、`runtime` 与 `editorKey` 记入实例记录。
- 卸载（React cleanup）时：
  - 若编辑器已创建：把容器子节点取出、记录正文与 `editorKey`，`pool.put(tabId, stashed)`；**不**调用 `destroy()`。
  - 若尚未创建完成：保持现有的销毁逻辑。
- `useDocument` 在标签集合变化时调用 `pool.retain(当前标签 id 集合)`；在 `relocateTab` 中 `pool.drop(tabId)`。
- `editorKey` 稳定：切换标签、关闭邻居、退出源码模式时使用标签已有的 `editorKey`（新增 `attachTab`），不再分配新 key；只有内容替换路径继续 `setEditorKey` 分配新 key。

### 方案与取舍

- **方案 A（选定）**：以 `(tabId, editorKey, bodyMarkdown)` 三者判断复用。覆盖“切回同一标签”“外部内容替换”“重命名失效”三种情况。
- **方案 B（放弃）**：只按 `tabId` 复用。外部重载后会显示旧内容。

### 风险与缓解

- **React key 与实例 key 混用**：React key 仍是 `editorKey`，保证切换标签时组件重新挂载；实例池按 `tabId` 查找。
- **DOM 摘挂**：只移动子节点，编辑器 view 的 DOM 不变；`rootCtx` 指向旧容器的问题通过在新容器上重新 append 规避（不在创建后读取 `rootCtx`）。
- **滚动位置**：复用路径显式设置 `scrollTop = initialScrollTop`。

## 4. 标签集成与失效

### 行为

- `relocateTab`：`pool.drop(tabId)`，下次挂载按新路径重建。
- 内容替换（`applyDiskVersion`、`restoreRecovery`、丢弃修改）：`editorKey` 变化，下次挂载自动重建。
- 关闭标签：`retain` 在下一轮渲染清理。
- 源码模式：`MarkdownEditor` 卸载 → 入池；退出源码模式 → `attachTab` 复用（若源码模式下改过内容，正文不同则重建，历史丢弃）。

## 5. 测试与验证

- 单元测试（Vitest）：
  - `editorPool`：容量淘汰最久未使用、`get` 提升顺序、`put` 替换旧值并销毁、`drop`、`retain`、`limit` 为 0 或 1 的边界。
- 端到端（Playwright）：
  - 在标签 A 输入，切到 B，再切回 A，`Ctrl+Z` 撤销 A 中刚才的输入；`Ctrl+Shift+Z` 重做。
  - 在 A 输入后切到 B，B 的输入不受 A 的回调影响（B 的标题/内容正确）。
  - 源码模式来回切换后 `Ctrl+Z` 仍可撤销切换前的输入。
  - 关闭标签后再次打开同一文件，历史从头开始（不崩溃、内容正确）。
  - 重命名打开中的文件后继续输入并撤销，内容与路径正确。
  - 现有全部标签、编辑、查找、图片测试回归。
- 构建与打包：`npm run build`、`npm test`、全量 `npx playwright test`、`npm run dist`，并对打包版做“切标签后撤销”冒烟。

## 风险与缓释

- **内存**：上限 8 + 关闭即清理；大文档时单实例较大，必要时后续把上限做成设置项。
- **回归面大**：先做“共享运行状态”的纯重构（行为不变），让现有测试绿灯，再接入实例池；每一步单独提交。
- **插件闭包遗漏**：逐个检查所有传入了 ref 的插件（listener、find、图片、脚注、代码块、链接点击），统一改为 runtime。
- **销毁时机**：池的 `dispose` 统一调用 `editor.destroy()`；`retain` 在标签状态变化后执行，避免关闭后复活的条目。
