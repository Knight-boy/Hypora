import { expect, test } from 'vitest'
import type { RecoveryEntry } from '../../src/shared/ipc'
import {
  isRecoveryId,
  parseRecoveryIndex,
  parseRecoveryMeta,
  parseRecoveryWritePayload,
  recoveryIdForFile,
  removeRecoveryEntry,
  sameRecoveryMeta,
  shouldOfferRecovery,
  upsertRecoveryEntry,
} from '../../src/main/lib/recoveryStore'

test('文件恢复副本 id 对路径大小写与分隔符稳定', () => {
  const a = recoveryIdForFile('C:\\Notes\\a.md')
  const b = recoveryIdForFile('c:/notes/a.md')
  expect(a).toBe(b)
  expect(a).toMatch(/^file-[0-9a-f]{16}$/)
  expect(recoveryIdForFile('C:\\Notes\\b.md')).not.toBe(a)
})

test('isRecoveryId 拒绝路径穿越等非法 id', () => {
  expect(isRecoveryId('file-0123456789abcdef')).toBe(true)
  expect(isRecoveryId('untitled-abc-123')).toBe(true)
  expect(isRecoveryId('../index')).toBe(false)
  expect(isRecoveryId('file-zzzz')).toBe(false)
  expect(isRecoveryId('untitled-')).toBe(false)
  expect(isRecoveryId(42)).toBe(false)
})

test('shouldOfferRecovery：磁盘不存在或副本更新才提示', () => {
  expect(shouldOfferRecovery(100, null)).toBe(true)
  expect(shouldOfferRecovery(200, 100)).toBe(true)
  expect(shouldOfferRecovery(100, 200)).toBe(false)
  expect(shouldOfferRecovery(100, 100)).toBe(false)
})

test('parseRecoveryWritePayload 校验字段', () => {
  const file = parseRecoveryWritePayload({
    kind: 'file',
    filePath: 'C:\\a.md',
    title: 'a.md',
    markdown: '# x',
    encoding: 'utf8',
    lineEnding: 'lf',
  })
  expect(file).toMatchObject({ kind: 'file', filePath: 'C:\\a.md', encoding: 'utf8', lineEnding: 'lf' })
  const untitled = parseRecoveryWritePayload({
    kind: 'untitled',
    filePath: null,
    untitledId: 'untitled-abc-123',
    title: '未命名',
    markdown: 'x',
    encoding: 'utf8-bom',
    lineEnding: 'crlf',
  })
  expect(untitled).toMatchObject({ kind: 'untitled', filePath: null, untitledId: 'untitled-abc-123' })
  expect(parseRecoveryWritePayload({ ...file, filePath: '' })).toBeNull()
  expect(
    parseRecoveryWritePayload({ kind: 'untitled', untitledId: '../evil', title: 'x', markdown: 'x', encoding: 'utf8', lineEnding: 'lf' }),
  ).toBeNull()
  expect(parseRecoveryWritePayload({ ...file, encoding: 'gbk' })).toBeNull()
  expect(parseRecoveryWritePayload({ ...file, lineEnding: 'cr' })).toBeNull()
  expect(parseRecoveryWritePayload({ ...file, markdown: 1 })).toBeNull()
  expect(parseRecoveryWritePayload(null)).toBeNull()
})

test('parseRecoveryIndex 过滤非法条目与损坏数据', () => {
  const good: RecoveryEntry = {
    id: 'file-0123456789abcdef',
    kind: 'file',
    filePath: 'C:\\a.md',
    title: 'a.md',
    encoding: 'utf8',
    lineEnding: 'lf',
    updatedAt: 123,
  }
  expect(parseRecoveryIndex({ entries: [good, { id: '../x' }, 'bad', { ...good, id: 'untitled-abc-123' }] })).toEqual([good])
  expect(parseRecoveryIndex(null)).toEqual([])
  expect(parseRecoveryIndex({})).toEqual([])
  expect(parseRecoveryIndex('bad')).toEqual([])
})

test('parseRecoveryMeta 校验 sidecar 元数据', () => {
  const meta = {
    id: 'file-0123456789abcdef',
    kind: 'file',
    filePath: 'C:\\a.md',
    title: 'a.md',
    encoding: 'utf8',
    lineEnding: 'lf',
  }
  expect(parseRecoveryMeta(meta)).toEqual(meta)
  expect(parseRecoveryMeta({ ...meta, id: '../evil' })).toBeNull()
  expect(parseRecoveryMeta({ ...meta, filePath: '' })).toBeNull()
  expect(parseRecoveryMeta({ ...meta, encoding: 'gbk' })).toBeNull()
  expect(parseRecoveryMeta({ ...meta, updatedAt: 1 })).toEqual(meta)
  expect(parseRecoveryMeta(null)).toBeNull()
})

test('sameRecoveryMeta 忽略 updatedAt', () => {
  const a = {
    id: 'file-0123456789abcdef',
    kind: 'file' as const,
    filePath: 'C:\\a.md',
    title: 'a.md',
    encoding: 'utf8' as const,
    lineEnding: 'lf' as const,
  }
  expect(sameRecoveryMeta(a, { ...a })).toBe(true)
  expect(sameRecoveryMeta(a, { ...a, title: 'b.md' })).toBe(false)
})

test('upsert 与 remove 返回新数组', () => {
  const base: RecoveryEntry = {
    id: 'file-0123456789abcdef',
    kind: 'file',
    filePath: 'C:\\a.md',
    title: 'a.md',
    encoding: 'utf8',
    lineEnding: 'lf',
    updatedAt: 1,
  }
  const added = upsertRecoveryEntry([], base)
  expect(added).toEqual([base])
  const updated = upsertRecoveryEntry(added, { ...base, updatedAt: 2 })
  expect(updated).toHaveLength(1)
  expect(updated[0].updatedAt).toBe(2)
  expect(updated).not.toBe(added)
  expect(removeRecoveryEntry(updated, base.id)).toEqual([])
  expect(updated).toHaveLength(1)
})
