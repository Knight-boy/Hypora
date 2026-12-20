import { expect, test } from 'vitest'
import { ancestorDirsOf, foldDirKey } from '../../src/shared/vaultExpansion'

test('返回从顶层到父目录的祖先，/ 分隔', () => {
  expect(ancestorDirsOf('D:\\vault\\a\\b\\c.md', 'D:\\vault')).toEqual(['a', 'a/b'])
  expect(ancestorDirsOf('D:\\vault\\note.md', 'D:\\vault')).toEqual([])
  expect(ancestorDirsOf('/home/u/vault/x/y/z.md', '/home/u/vault/')).toEqual(['x', 'x/y'])
})

test('库外文件与相似前缀不展开', () => {
  expect(ancestorDirsOf('D:\\vault2\\x.md', 'D:\\vault')).toEqual([])
  expect(ancestorDirsOf('E:\\other\\a\\x.md', 'D:\\vault')).toEqual([])
  expect(ancestorDirsOf('D:\\Vault\\A\\x.md', 'd:\\vault')).toEqual(['A'])
})

test('Windows 路径的目录键折叠大小写，类 Unix 保留大小写', () => {
  expect(foldDirKey('SubDir', 'D:\\vault')).toBe('subdir')
  expect(foldDirKey('SubDir', 'd:/vault')).toBe('subdir')
  expect(foldDirKey('子目录', 'D:\\vault')).toBe('子目录')
  expect(foldDirKey('SubDir', '/home/u/vault')).toBe('SubDir')
})
