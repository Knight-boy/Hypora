import { expect, test } from 'vitest'
import type { RecoveryEntry } from '../../src/shared/ipc'
import {
  isRecoveryId,
  metaOfEntry,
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

test('文件恢复副本 id 提供 owner 时随 owner 区分且稳定，空 owner 沿用旧格式', () => {
  const legacy = recoveryIdForFile('C:\\Notes\\a.md')
  expect(recoveryIdForFile('C:\\Notes\\a.md', '')).toBe(legacy)
  expect(recoveryIdForFile('C:\\Notes\\a.md', undefined)).toBe(legacy)
  const ownerA = recoveryIdForFile('C:\\Notes\\a.md', 'owner-a')
  const ownerB = recoveryIdForFile('C:\\Notes\\a.md', 'owner-b')
  expect(ownerA).toMatch(/^file-[0-9a-f]{16}$/)
  expect(ownerB).toMatch(/^file-[0-9a-f]{16}$/)
  expect(ownerA).not.toBe(ownerB)
  expect(ownerA).not.toBe(legacy)
  expect(recoveryIdForFile('c:/notes/a.md', 'owner-a')).toBe(ownerA)
  expect(recoveryIdForFile('C:\\Notes\\b.md', 'owner-a')).not.toBe(ownerA)
  expect(recoveryIdForFile('C:\\Notes\\a.md', 'owner-b')).not.toBe(ownerA)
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
  const parsed = parseRecoveryMeta(meta)
  expect(parsed).toEqual(meta)
  expect(parsed).not.toHaveProperty('owner')
  expect(parseRecoveryMeta({ ...meta, id: '../evil' })).toBeNull()
  expect(parseRecoveryMeta({ ...meta, filePath: '' })).toBeNull()
  expect(parseRecoveryMeta({ ...meta, encoding: 'gbk' })).toBeNull()
  expect(parseRecoveryMeta({ ...meta, updatedAt: 1 })).toEqual(meta)
  expect(parseRecoveryMeta(null)).toBeNull()
})

test('parseRecoveryMeta 接受合法 owner 并拒绝非法 owner', () => {
  const meta = {
    id: 'untitled-abc-123',
    kind: 'untitled',
    filePath: null,
    title: '未命名',
    encoding: 'utf8',
    lineEnding: 'lf',
  }
  expect(parseRecoveryMeta({ ...meta, owner: 'owner-a' })).toEqual({ ...meta, owner: 'owner-a' })
  const maxLength = 'a'.repeat(128)
  expect(parseRecoveryMeta({ ...meta, owner: maxLength })).toEqual({ ...meta, owner: maxLength })
  expect(parseRecoveryMeta({ ...meta, owner: '' })).toBeNull()
  expect(parseRecoveryMeta({ ...meta, owner: 'a'.repeat(129) })).toBeNull()
  expect(parseRecoveryMeta({ ...meta, owner: 'bad\nowner' })).toBeNull()
  expect(parseRecoveryMeta({ ...meta, owner: 'bad\u0000owner' })).toBeNull()
  expect(parseRecoveryMeta({ ...meta, owner: 'bad\u007fowner' })).toBeNull()
  expect(parseRecoveryMeta({ ...meta, owner: 42 })).toBeNull()
  expect(parseRecoveryMeta({ ...meta, owner: null })).toBeNull()
})

test('parseRecoveryIndex 保留合法 owner 并过滤非法 owner 条目', () => {
  const legacy: RecoveryEntry = {
    id: 'file-0123456789abcdef',
    kind: 'file',
    filePath: 'C:\\a.md',
    title: 'a.md',
    encoding: 'utf8',
    lineEnding: 'lf',
    updatedAt: 123,
  }
  const owned: RecoveryEntry = { ...legacy, id: 'file-fedcba9876543210', owner: 'owner-a' }
  const untitled: RecoveryEntry = {
    id: 'untitled-abc-123',
    kind: 'untitled',
    filePath: null,
    title: '未命名',
    encoding: 'utf8-bom',
    lineEnding: 'crlf',
    updatedAt: 456,
    owner: 'owner-b',
  }
  const invalid = [
    { ...legacy, id: 'file-1111111111111111', owner: '' },
    { ...legacy, id: 'file-2222222222222222', owner: 'x'.repeat(129) },
    { ...legacy, id: 'file-3333333333333333', owner: 'bad\nowner' },
    { ...legacy, id: 'file-4444444444444444', owner: 1 },
  ]
  expect(parseRecoveryIndex({ entries: [legacy, owned, untitled, ...invalid] })).toEqual([legacy, owned, untitled])
})

test('sameRecoveryMeta 与 metaOfEntry 包含 owner', () => {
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
  expect(sameRecoveryMeta(a, { ...a, owner: 'owner-a' })).toBe(false)
  const withOwner = { ...a, owner: 'owner-a' }
  expect(metaOfEntry({ ...withOwner, updatedAt: 1 })).toEqual(withOwner)
  expect(sameRecoveryMeta(withOwner, { ...a, owner: 'owner-b' })).toBe(false)
  expect(metaOfEntry({ ...a, updatedAt: 1 })).not.toHaveProperty('owner')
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
