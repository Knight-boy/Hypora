import { expect, test } from 'vitest'
import { findAdjacentIndex, findMatches } from '../../src/renderer/src/editor/find/match'

const seg = (text: string, startPos = 10) => [{ text, startPos }]

test('中文与普通英文匹配，位置映射正确', () => {
  expect(findMatches(seg('你好世界 hello world'), '世界', true)).toEqual([
    { segmentIndex: 0, start: 2, end: 4, from: 12, to: 14 },
  ])
  expect(findMatches(seg('Hello hello'), 'hello', false)).toHaveLength(2)
  expect(findMatches(seg('Hello hello'), 'hello', true)).toHaveLength(1)
})

test('正则元字符按字面匹配', () => {
  expect(findMatches(seg('a.*b (x) \\'), '.*', true)).toEqual([
    { segmentIndex: 0, start: 1, end: 3, from: 11, to: 13 },
  ])
  expect(findMatches(seg('a.*b (x) \\'), '(', true)).toHaveLength(1)
  expect(findMatches(seg('a.*b (x) \\'), '\\', true)).toHaveLength(1)
})

test('空查询、无匹配、重复匹配不重叠', () => {
  expect(findMatches(seg('abc'), '', true)).toEqual([])
  expect(findMatches(seg('abc'), 'z', false)).toEqual([])
  expect(findMatches(seg('aaaa'), 'aa', true).map((m) => m.start)).toEqual([0, 2])
})

test('多个文本段之间不跨段匹配，段索引与位置正确', () => {
  const segments = [
    { text: 'foo', startPos: 5 },
    { text: 'bar', startPos: 20 },
  ]
  expect(findMatches(segments, 'foobar', true)).toEqual([])
  expect(findMatches(segments, 'bar', true)).toEqual([
    { segmentIndex: 1, start: 0, end: 3, from: 20, to: 23 },
  ])
})

test('findAdjacentIndex 保持相邻位置', () => {
  const matches = findMatches(seg('a a a'), 'a', true) // from 10, 12, 14
  expect(findAdjacentIndex(matches, 12)).toBe(1)
  expect(findAdjacentIndex(matches, 13)).toBe(2)
  expect(findAdjacentIndex(matches, 99)).toBe(2)
  expect(findAdjacentIndex([], 0)).toBe(-1)
})

test('大小写不敏感匹配不因字符小写展开而错位', () => {
  expect(findMatches(seg('İx'), 'x', false)).toEqual([
    { segmentIndex: 0, start: 1, end: 2, from: 11, to: 12 },
  ])
})
