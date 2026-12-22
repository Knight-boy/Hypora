import { expect, test } from 'vitest'
import { createEditorPool } from '../../src/renderer/src/editor/editorPool'

test('超过上限时淘汰最久未使用的条目并销毁', () => {
  const disposed: string[] = []
  const pool = createEditorPool<string>({ limit: 2, dispose: (value) => disposed.push(value) })
  pool.put('a', 'A')
  pool.put('b', 'B')
  pool.get('a') // a 变成最近使用
  pool.put('c', 'C') // 淘汰 b
  expect(pool.get('b')).toBeUndefined()
  expect(pool.get('a')).toBe('A')
  expect(disposed).toEqual(['B'])
})

test('put 同 key 先销毁旧值，retain 清理不在集合中的条目', () => {
  const disposed: string[] = []
  const pool = createEditorPool<string>({ limit: 3, dispose: (value) => disposed.push(value) })
  pool.put('a', 'A1')
  pool.put('a', 'A2')
  expect(disposed).toEqual(['A1'])
  pool.put('b', 'B')
  pool.retain(new Set(['a']))
  expect(disposed).toEqual(['A1', 'B'])
  expect(pool.size()).toBe(1)
})

test('take 取出并移除条目，不销毁', () => {
  const disposed: string[] = []
  const pool = createEditorPool<string>({ limit: 3, dispose: (value) => disposed.push(value) })
  pool.put('a', 'A')
  expect(pool.take('a')).toBe('A')
  expect(pool.take('a')).toBeUndefined()
  expect(pool.size()).toBe(0)
  expect(disposed).toEqual([])
})

test('take 带条件时不满足会销毁并返回 undefined', () => {
  const disposed: string[] = []
  const pool = createEditorPool<string>({ limit: 3, dispose: (value) => disposed.push(value) })
  pool.put('a', 'A')
  expect(pool.take('a', (value) => value === 'B')).toBeUndefined()
  expect(disposed).toEqual(['A'])
  expect(pool.size()).toBe(0)
})

test('drop 销毁并移除，limit 为 1 时只保留最新', () => {
  const disposed: string[] = []
  const pool = createEditorPool<string>({ limit: 1, dispose: (value) => disposed.push(value) })
  pool.put('a', 'A')
  pool.put('b', 'B')
  expect(disposed).toEqual(['A'])
  pool.drop('b')
  expect(disposed).toEqual(['A', 'B'])
  expect(pool.size()).toBe(0)
})

test('setLimit 调大后保留更多，调小立即淘汰最久未使用', () => {
  const disposed: string[] = []
  const pool = createEditorPool<string>({ limit: 2, dispose: (value) => disposed.push(value) })
  pool.put('a', 'A')
  pool.put('b', 'B')
  pool.setLimit(4)
  pool.put('c', 'C')
  pool.put('d', 'D')
  expect(pool.size()).toBe(4)
  expect(disposed).toEqual([])
  pool.setLimit(2)
  expect(disposed).toEqual(['A', 'B'])
  expect(pool.size()).toBe(2)
})
