import * as path from 'node:path'
import { expect, test } from 'vitest'
import { buildVaultTree } from '../../src/main/lib/vaultTree'

test('构建嵌套树，文件夹在前，按名称排序', () => {
  const tree = buildVaultTree('D:\\vault', ['b.md', 'a.md', 'sub/c.md'])
  expect(tree.map((e) => e.name)).toEqual(['sub', 'a.md', 'b.md'])
  expect(tree[0]).toMatchObject({ type: 'dir', children: [{ name: 'c.md', type: 'file' }] })
})

test('忽略隐藏目录和隐藏文件，只保留 .md', () => {
  const tree = buildVaultTree('D:\\vault', ['.git/x.md', '.hidden.md', 'a.md', 'a.txt'])
  expect(tree.map((e) => e.name)).toEqual(['a.md'])
})

test('路径拼接使用 root', () => {
  const [sub] = buildVaultTree('D:\\vault', ['sub/c.md'])
  expect(sub.path).toBe(path.join('D:\\vault', 'sub'))
  expect(sub.children?.[0].path).toBe(path.join('D:\\vault', 'sub', 'c.md'))
})
