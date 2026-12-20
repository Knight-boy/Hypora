import { expect, test } from 'vitest'
import type { VaultEntry } from '../../src/shared/ipc'
import { filterQuickOpen, flattenVaultFiles, quickOpenItems } from '../../src/renderer/src/quickopen/quickOpen'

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

test('flattenVaultFiles 展开嵌套目录并记录相对目录', () => {
  expect(flattenVaultFiles(tree).map((item) => [item.name, item.dir])).toEqual([
    ['a.md', ''],
    ['b.md', '子目录'],
    ['c.md', '子目录/深层'],
  ])
})

test('quickOpenItems 去重大小写不同的路径并追加库外标签', () => {
  const items = quickOpenItems(tree, [{ filePath: 'c:\\V\\A.md' }, { filePath: 'D:\\other.md' }, { filePath: null }])
  expect(items.map((item) => item.filePath)).toEqual([
    'C:\\v\\a.md',
    'C:\\v\\子目录\\b.md',
    'C:\\v\\子目录\\深层\\c.md',
    'D:\\other.md',
  ])
  expect(quickOpenItems(null, [{ filePath: 'D:\\only.md' }]).map((item) => item.name)).toEqual(['only.md'])
})

test('filterQuickOpen 子序列匹配、文件名优先、空查询与无匹配', () => {
  const items = [
    { filePath: 'C:\\v\\deep\\abc.md', name: 'abc.md', dir: 'deep' },
    { filePath: 'C:\\v\\a\\b\\c.md', name: 'c.md', dir: 'a/b' },
    { filePath: 'C:\\v\\xyz.md', name: 'xyz.md', dir: '' },
  ]
  expect(filterQuickOpen('', items)).toHaveLength(3)
  expect(filterQuickOpen('abc', items)[0].name).toBe('abc.md')
  expect(filterQuickOpen('ABC', items).map((item) => item.name)).toEqual(['abc.md', 'c.md'])
  expect(filterQuickOpen('zzz', items)).toEqual([])
  expect(filterQuickOpen('', items, 2)).toHaveLength(2)
})
