import { expect, test } from 'vitest'
import type { VaultEntry } from '../../src/shared/ipc'
import { filterVaultTree, flattenVisibleEntries, navigateVault } from '../../src/renderer/src/vault/vaultNavigation'

const tree: VaultEntry[] = [
  { name: 'a.md', path: 'C:\\v\\a.md', type: 'file' },
  {
    name: '子目录',
    path: 'C:\\v\\子目录',
    type: 'dir',
    children: [
      { name: 'b.md', path: 'C:\\v\\子目录\\b.md', type: 'file' },
      {
        name: '深层',
        path: 'C:\\v\\子目录\\深层',
        type: 'dir',
        children: [{ name: 'c.md', path: 'C:\\v\\子目录\\深层\\c.md', type: 'file' }],
      },
    ],
  },
]

test('flattenVisibleEntries 只包含展开目录的子项', () => {
  const collapsed = flattenVisibleEntries(tree, () => false)
  expect(collapsed.map((entry) => entry.path)).toEqual(['C:\\v\\a.md', 'C:\\v\\子目录'])
  const all = flattenVisibleEntries(tree, () => true)
  expect(all.map((entry) => [entry.name, entry.depth, entry.parentPath])).toEqual([
    ['a.md', 0, null],
    ['子目录', 0, null],
    ['b.md', 1, 'C:\\v\\子目录'],
    ['深层', 1, 'C:\\v\\子目录'],
    ['c.md', 2, 'C:\\v\\子目录\\深层'],
  ])
})

test('filterVaultTree 保留祖先，目录名匹配保留其下文件，空查询原样', () => {
  expect(filterVaultTree(tree, '')).toBe(tree)
  const filtered = filterVaultTree(tree, 'b')
  expect(filtered.map((entry) => entry.name)).toEqual(['子目录'])
  expect(filtered[0].children?.map((entry) => entry.name)).toEqual(['b.md'])
  expect(filterVaultTree(tree, '深层')[0].children?.map((entry) => entry.name)).toEqual(['深层'])
  expect(filterVaultTree(tree, 'zzz')).toEqual([])
  expect(tree[1].children).toHaveLength(2)
})

test('navigateVault 方向键规则', () => {
  const flat = flattenVisibleEntries(tree, () => true)
  const expanded = (): boolean => true
  expect(navigateVault(flat, 'C:\\v\\a.md', 'ArrowDown', expanded)?.focus).toBe('C:\\v\\子目录')
  expect(navigateVault(flat, 'C:\\v\\a.md', 'ArrowUp', expanded)?.focus).toBe('C:\\v\\a.md')
  expect(navigateVault(flat, 'C:\\v\\a.md', 'End', expanded)?.focus).toBe('C:\\v\\子目录\\深层\\c.md')
  expect(navigateVault(flat, 'C:\\v\\子目录', 'ArrowLeft', expanded)?.toggle).toEqual({
    path: 'C:\\v\\子目录',
    expand: false,
  })
  expect(navigateVault(flat, 'C:\\v\\子目录', 'ArrowRight', expanded)?.focus).toBe('C:\\v\\子目录\\b.md')
  expect(navigateVault(flat, 'C:\\v\\子目录\\b.md', 'ArrowLeft', expanded)?.focus).toBe('C:\\v\\子目录')
  expect(navigateVault(flat, 'C:\\v\\子目录', 'ArrowRight', () => false)?.toggle).toEqual({
    path: 'C:\\v\\子目录',
    expand: true,
  })
  expect(navigateVault(flat, 'missing', 'Home', expanded)?.focus).toBe('C:\\v\\a.md')
  expect(navigateVault([], 'missing', 'ArrowDown', expanded)).toBeNull()
})
