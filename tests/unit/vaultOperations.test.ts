import { expect, test } from 'vitest'
import { isPathInside, normalizeNoteName, validateEntryName } from '../../src/shared/vaultOperations'

test('normalizeNoteName 去空白并补 .md', () => {
  expect(normalizeNoteName('  笔记 ')).toBe('笔记.md')
  expect(normalizeNoteName('a.MD')).toBe('a.MD')
  expect(normalizeNoteName('   ')).toBe('')
})

test('validateEntryName 拒绝 Windows 非法名称', () => {
  expect(validateEntryName('笔记.md')).toBeNull()
  expect(validateEntryName('我的 笔记-2.md')).toBeNull()
  expect(validateEntryName('')).not.toBeNull()
  expect(validateEntryName('.')).not.toBeNull()
  expect(validateEntryName('..')).not.toBeNull()
  expect(validateEntryName('.hidden.md')).not.toBeNull()
  expect(validateEntryName('a/b.md')).not.toBeNull()
  expect(validateEntryName('a\\b.md')).not.toBeNull()
  expect(validateEntryName('a:b.md')).not.toBeNull()
  expect(validateEntryName('a?.md')).not.toBeNull()
  expect(validateEntryName('a\u0000b.md')).not.toBeNull()
  expect(validateEntryName('trailing.')).not.toBeNull()
  expect(validateEntryName('trailing ')).not.toBeNull()
  expect(validateEntryName('CON')).not.toBeNull()
  expect(validateEntryName('con.md')).not.toBeNull()
  expect(validateEntryName('LPT9')).not.toBeNull()
  expect(validateEntryName('CONSOLE.md')).toBeNull()
})

test('isPathInside 处理大小写、分隔符与 ..', () => {
  expect(isPathInside('C:\\vault', 'C:\\vault\\a.md')).toBe(true)
  expect(isPathInside('C:\\vault', 'c:/VAULT/子目录/a.md')).toBe(true)
  expect(isPathInside('C:\\vault', 'C:\\vault\\..\\vault\\a.md')).toBe(true)
  expect(isPathInside('C:\\vault', 'C:\\vault2\\a.md')).toBe(false)
  expect(isPathInside('C:\\vault', 'C:\\vault\\..\\other\\a.md')).toBe(false)
  expect(isPathInside('C:\\vault', 'C:\\vault')).toBe(false)
  expect(isPathInside('C:\\vault', 'C:\\Vault')).toBe(false)
})
