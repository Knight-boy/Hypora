import { expect, test } from 'vitest'
import { parseVersionTimestamp, selectExpiredVersions, versionDirName } from '../../src/main/lib/versionStore'

test('versionDirName 对大小写和分隔符稳定，并清理非法字符', () => {
  expect(versionDirName('C:\\Notes\\a.md')).toBe(versionDirName('c:/notes/A.md'))
  expect(versionDirName('C:\\Notes\\a.md')).toMatch(/^a-[0-9a-f]{16}$/)
  expect(versionDirName('C:\\Notes\\b.md')).not.toBe(versionDirName('C:\\Notes\\a.md'))
  expect(versionDirName('C:\\x\\<bad>:name?.md')).not.toMatch(/[<>:"/\\|?*]/)
})

test('parseVersionTimestamp 只接受合法版本文件名', () => {
  expect(parseVersionTimestamp('1700000000000-abcd1234.md')).toBe(1700000000000)
  expect(parseVersionTimestamp('meta.json')).toBeNull()
  expect(parseVersionTimestamp('not-a-time.md')).toBeNull()
})

test('selectExpiredVersions 保留最新 N 份', () => {
  const names = ['1000000000000-a.md', '3000000000000-a.md', '2000000000000-a.md', 'meta.json', 'bad.md']
  expect(selectExpiredVersions(names, 2)).toEqual(['1000000000000-a.md'])
  expect(selectExpiredVersions(names, 0)).toEqual([
    '3000000000000-a.md',
    '2000000000000-a.md',
    '1000000000000-a.md',
  ])
  expect(selectExpiredVersions([], 5)).toEqual([])
})
