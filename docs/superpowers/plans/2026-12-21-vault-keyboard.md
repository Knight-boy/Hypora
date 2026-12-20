# 文件树键盘导航与名称过滤实施计划（第四批 D）

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 文件树支持方向键/Home/End 导航与按名称过滤，鼠标行为不变。

**Architecture:** 纯逻辑放进 `vaultNavigation.ts`（可见列表扁平化、过滤、按键结果）；`VaultTree` 只负责 roving tabindex、焦点移动、筛选输入与渲染。

**Tech Stack:** Electron + React + TypeScript + Vitest + Playwright。

**Spec:** `docs/superpowers/specs/2026-12-21-vault-keyboard-design.md`

## Global Constraints

- 仅 UTF-8，保留 BOM；非 UTF-8 拒绝；“不动就不变”。
- 唯一最终用户；不丢数据优先；界面中文；代码、注释、提交英文。
- 提交前缀 `feat:`/`fix:`/`test:`/`chore:`/`docs:`；不合并分支；推送 `origin/main` 已获授权。
- 未经允许不运行 `npm install`；本批不新增依赖。
- 输入法组词期间不拦截按键。
- 每项先写失败测试并确认失败，再实现、验证、提交。
- 非目标：多选、剪切/粘贴、正则、筛选持久化、大纲键盘导航。

## Review Focus

1. 过滤后祖先目录被删掉，匹配文件不可见。
2. 过滤期间调用 `onExpandedChange`，清空后用户原有展开状态被改写。
3. 焦点落在被过滤/折叠隐藏的条目，方向键“卡死”。
4. roving tabindex 让鼠标点击或右键菜单失效。
5. 输入法组词时方向键/回车被树拦截。

---

### Task 1: 文件树导航纯逻辑

**Files:**
- Create: `src/renderer/src/vault/vaultNavigation.ts`
- Test: `tests/unit/vaultNavigation.test.ts`

**Interfaces:**
- Produces:
  - `export type FlatVaultEntry = { path: string; name: string; type: 'dir' | 'file'; depth: number; parentPath: string | null }`
  - `export function flattenVisibleEntries(entries: VaultEntry[], isExpanded: (dirPath: string) => boolean): FlatVaultEntry[]`
  - `export function filterVaultTree(entries: VaultEntry[], query: string): VaultEntry[]`
  - `export type VaultNavKey = 'ArrowDown' | 'ArrowUp' | 'ArrowLeft' | 'ArrowRight' | 'Home' | 'End'`
  - `export function navigateVault(flat: FlatVaultEntry[], currentPath: string | null, key: VaultNavKey, isExpanded: (dirPath: string) => boolean): { focus: string | null; toggle?: { path: string; expand: boolean } } | null`

- [x] **Step 1: 写失败的单测**

```ts
const tree: VaultEntry[] = [
  { name: 'a.md', path: 'C:\\v\\a.md', type: 'file' },
  {
    name: '子目录', path: 'C:\\v\\子目录', type: 'dir',
    children: [
      { name: 'b.md', path: 'C:\\v\\子目录\\b.md', type: 'file' },
      { name: '深层', path: 'C:\\v\\子目录\\深层', type: 'dir', children: [{ name: 'c.md', path: 'C:\\v\\子目录\\深层\\c.md', type: 'file' }] },
    ],
  },
]

test('flattenVisibleEntries 只包含展开目录的子项', () => {
  const collapsed = flattenVisibleEntries(tree, () => false)
  expect(collapsed.map((e) => e.path)).toEqual(['C:\\v\\a.md', 'C:\\v\\子目录'])
  const all = flattenVisibleEntries(tree, () => true)
  expect(all.map((e) => [e.name, e.depth, e.parentPath])).toEqual([
    ['a.md', 0, null],
    ['子目录', 0, null],
    ['b.md', 1, 'C:\\v\\子目录'],
    ['深层', 1, 'C:\\v\\子目录'],
    ['c.md', 2, 'C:\\v\\子目录\\深层'],
  ])
})

test('filterVaultTree 保留祖先，目录名匹配保留其下文件，空查询原样', () => {
  expect(filterVaultTree(tree, '')).toBe(tree)
  expect(filterVaultTree(tree, 'b').map((e) => e.name)).toEqual(['子目录'])
  expect(filterVaultTree(tree, 'b')[0].children?.map((e) => e.name)).toEqual(['b.md'])
  expect(filterVaultTree(tree, '深层')[0].children?.map((e) => e.name)).toEqual(['深层'])
  expect(filterVaultTree(tree, 'zzz')).toEqual([])
  expect(tree[1].children).toHaveLength(2) // 不修改输入
})

test('navigateVault 方向键规则', () => {
  const flat = flattenVisibleEntries(tree, () => true)
  const expanded = () => true
  expect(navigateVault(flat, 'C:\\v\\a.md', 'ArrowDown', expanded)?.focus).toBe('C:\\v\\子目录')
  expect(navigateVault(flat, 'C:\\v\\a.md', 'ArrowUp', expanded)?.focus).toBe('C:\\v\\a.md')
  expect(navigateVault(flat, 'C:\\v\\a.md', 'End', expanded)?.focus).toBe('C:\\v\\子目录\\深层\\c.md')
  expect(navigateVault(flat, 'C:\\v\\子目录', 'ArrowLeft', expanded)?.toggle).toEqual({ path: 'C:\\v\\子目录', expand: false })
  expect(navigateVault(flat, 'C:\\v\\子目录', 'ArrowRight', expanded)?.focus).toBe('C:\\v\\子目录\\b.md')
  expect(navigateVault(flat, 'C:\\v\\子目录\\b.md', 'ArrowLeft', expanded)?.focus).toBe('C:\\v\\子目录')
  expect(navigateVault(flat, 'C:\\v\\子目录', 'ArrowRight', () => false)?.toggle).toEqual({ path: 'C:\\v\\子目录', expand: true })
  expect(navigateVault(flat, 'missing', 'Home', expanded)?.focus).toBe('C:\\v\\a.md')
})
```

- [x] **Step 2: 运行确认失败**：`npx vitest run tests/unit/vaultNavigation.test.ts`
- [x] **Step 3: 实现**：按设计文档规则实现三个纯函数；过滤克隆目录节点，不修改输入。
- [x] **Step 4: 运行确认通过**
- [x] **Step 5: 提交** `feat: add vault navigation helpers`

---

### Task 2: 键盘导航集成

**Files:**
- Modify: `src/renderer/src/vault/VaultTree.tsx`
- Test: `tests/e2e/vault-navigation.spec.ts`

**Interfaces:**
- Consumes: Task 1 的 `flattenVisibleEntries`、`navigateVault`、`FlatVaultEntry`。

- [x] **Step 1: 写失败的 e2e**

```ts
test('方向键在文件树中移动焦点并展开/折叠目录', async () => {
  // 打开 vault；点击 笔记一.md 聚焦
  // ArrowDown：焦点移到下一个可见条目
  // 聚焦 子目录：ArrowRight 展开（aria-expanded=true），再 ArrowRight 进入子项
  // ArrowLeft 回到 子目录，再 ArrowLeft 折叠
})
```

- [x] **Step 2: 运行确认失败**
- [x] **Step 3: 实现**：
  - `VaultNode` 按钮加 `data-vault-path`、`role="treeitem"`、`tabIndex`；目录 `aria-expanded` 已有。
  - `ul` 加 `role="tree"`、`ref`、`onKeyDown`（IME 组合态直接返回）。
  - `toggle` 改为接收绝对路径，内部 `relativeDirOf` 转相对 key。
  - `focusedPath` 状态与回退；`onFocus` 更新；`navigateVault` 结果执行 toggle 与 `focus()`。
- [x] **Step 4: 运行确认通过**
- [x] **Step 5: 提交** `feat: add keyboard navigation to the vault tree`

---

### Task 3: 名称过滤

**Files:**
- Modify: `src/renderer/src/vault/VaultTree.tsx`
- Modify: `src/renderer/src/vault/vault.css`
- Test: `tests/e2e/vault-navigation.spec.ts`

- [x] **Step 1: 写失败的 e2e**

```ts
test('筛选文件只显示匹配项与祖先目录，Esc 恢复', async () => {
  // 在筛选框输入“笔记二”
  // 断言：笔记二.md 可见，笔记一.md 不可见，子目录仍可见
  // Esc：全部恢复
})

test('筛选无匹配时显示空树', async () => {
  // 输入“不存在”
  // 断言：没有任何 .vault-file / .vault-dir
})
```

- [x] **Step 2: 运行确认失败**
- [x] **Step 3: 实现**：
  - 筛选输入框（`.vault-filter-input`，`aria-label="筛选文件"`）位于树顶部；`Esc` 清空，`Enter` 聚焦第一条。
  - `filterVaultTree` 渲染；过滤时强制展开且不调用 `onExpandedChange`。
- [x] **Step 4: 运行确认通过**
- [x] **Step 5: 提交** `feat: filter vault entries by name`

---

### Task 4: 文档、全量验证与打包

**Files:** `README.md`、设计文档、本计划。

- [x] **Step 1: README** 文件树特性补充键盘导航与筛选。
- [x] **Step 2: 全量验证** `npm run build`、`npm test`、`npx playwright test`。
- [x] **Step 3: 打包** `npm run dist`，记录大小与 SHA256。
- [x] **Step 4: 打包版冒烟** 启动、筛选、方向键。
- [x] **Step 5: 提交并推送** `docs: document vault keyboard navigation` + `git push origin main`。
