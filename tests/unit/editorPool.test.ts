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
