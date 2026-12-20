# 文件树键盘导航与名称过滤设计（第四批 D）

日期：2026-12-21

第 4 类只剩文件树的键盘操作与过滤。目标是不用鼠标就能在文件树里移动、展开、打开文件，并能按名称快速缩小范围。

## 意图

键盘用户在文件树中：上下移动、左右展开/折叠、回车打开；输入筛选词时只显示匹配的文件及其祖先目录。鼠标行为完全不变。

## 范围

1. **键盘导航**（文件树获得焦点时）：
   - `↑` / `↓`：上一个/下一个可见条目。
   - `→`：目录折叠时展开；已展开时进入第一个子项；文件无操作。
   - `←`：目录展开时折叠；否则跳到父目录；文件跳到父目录。
   - `Home` / `End`：第一个/最后一个可见条目。
   - `Enter` / `Space`：按钮原生行为（目录展开/折叠，文件打开）。
   - 采用 roving tabindex：树中只有一个条目 `tabIndex=0`，其余为 `-1`。
2. **名称过滤**：
   - 文件树顶部增加筛选输入框；大小写不敏感，按“相对路径”匹配（目录名匹配时其下文件也匹配）。
   - 过滤时只保留匹配文件及其祖先目录，并强制展开所有目录。
   - `Esc` 清空筛选；`Enter` 把焦点移到第一个可见条目。
   - 筛选不写设置，仅当前会话有效。
3. **无障碍语义**：文件树 `role="tree"`，条目 `role="treeitem"`，目录带 `aria-expanded`。

## 非目标（本批不做）

- 多选、剪切/复制/粘贴、批量操作。
- 搜索框内的高亮或正则。
- 大纲面板的键盘导航（它已是按钮列表，Tab 可用）。
- 跨标签的焦点记忆（切标签后文件树焦点重置为第一条）。

## 反面目标

- 键盘移动后焦点丢失、跑到隐藏或被过滤掉的条目。
- 过滤后祖先目录消失，导致匹配文件不可见。
- 展开/折叠状态被过滤永久改写（清空筛选后应恢复用户原来的展开状态）。
- 输入法组词期间方向键/回车被树拦截。
- 鼠标点击、右键菜单行为因 roving tabindex 改变。

## 1. 纯逻辑

`src/renderer/src/vault/vaultNavigation.ts`：

```ts
export type FlatVaultEntry = { path: string; name: string; type: 'dir' | 'file'; depth: number; parentPath: string | null }
export function flattenVisibleEntries(entries: VaultEntry[], isExpanded: (dirPath: string) => boolean): FlatVaultEntry[]
export function filterVaultTree(entries: VaultEntry[], query: string): VaultEntry[]
export type VaultNavKey = 'ArrowDown' | 'ArrowUp' | 'ArrowLeft' | 'ArrowRight' | 'Home' | 'End'
export function navigateVault(
  flat: FlatVaultEntry[],
  currentPath: string | null,
  key: VaultNavKey,
  isExpanded: (dirPath: string) => boolean,
): { focus: string | null; toggle?: { path: string; expand: boolean } } | null
```

- `flattenVisibleEntries`：深度优先，展开的目录才进入其子项；`parentPath` 记录最近祖先目录。
- `filterVaultTree`：空查询返回原数组；否则递归，文件按 `相对路径` 包含匹配，目录仅在保留子项时保留（克隆节点）。
- `navigateVault`：`currentPath` 不存在时从第一条开始；`→` 对已展开目录返回第一个子项的 focus，对折叠目录返回 `toggle expand`；`←` 对展开目录返回 `toggle collapse`，否则 focus 父目录；两端夹取。

## 2. 组件集成

`VaultTree`：

- `filter` 状态；`filtering = filter.trim().length > 0`；渲染树使用 `filterVaultTree(tree, filter)`。
- `isExpandedForRender(dirPath)`：过滤时恒为 `true`，否则查现有展开集合。
- `focusedPath` 状态；渲染时若该路径不在可见列表，回退到第一条。
- `VaultNode` 的按钮增加 `data-vault-path`、`role="treeitem"`、`tabIndex`。
- `ul` 上 `role="tree"`、`onKeyDown`：读取事件目标的 `data-vault-path`，调用 `navigateVault`，执行 toggle/focus；输入法组词期间直接返回。
- `toggle` 改为接受绝对目录路径，内部再转成相对 key（现有相对 key 存储不变）。
- 顶部筛选输入框：`onChange` 更新；`onKeyDown` 处理 `Esc`（清空）与 `Enter`（聚焦第一条）。
- 过滤只影响渲染，不调用 `onExpandedChange`，因此清空后恢复原展开状态。

## 3. 测试与验证

- 单元测试（Vitest）：
  - `flattenVisibleEntries`：折叠目录不含子项、展开包含、`parentPath` 正确、空树。
  - `filterVaultTree`：空查询原样、文件名匹配保留祖先、目录名匹配保留其下文件、无匹配为空、不修改输入。
  - `navigateVault`：上下与两端夹取、Home/End、右展开/进入子项、左折叠/回父目录、文件左右行为、当前路径不存在时回退。
- 端到端（Playwright）：
  - 点击文件树条目后按 `↓`/`↑`，焦点在可见条目间移动。
  - `→` 展开目录，`←` 折叠。
  - 筛选“笔记二”只显示对应文件与祖先目录；`Esc` 清空后恢复。
  - 无匹配时显示空树且不崩溃。
- 构建与打包：`npm run build`、`npm test`、全量 `npx playwright test`、`npm run dist`，并对打包版做筛选/键盘冒烟。

## 风险与缓释

- **roving tabindex 与鼠标**：点击仍会正常触发 `onClick`；`onFocus` 更新 `focusedPath`。
- **过滤时键盘导航**：可见列表来自过滤后的树，与渲染一致。
- **展开状态不被污染**：过滤期间 `isExpandedForRender` 恒为真，且不调用 `onExpandedChange`。
