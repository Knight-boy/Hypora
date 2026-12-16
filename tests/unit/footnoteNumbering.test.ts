import { expect, test } from 'vitest'
import { numberFootnotes } from '../../src/renderer/src/editor/plugins/footnoteNumbering'

test('按首次出现顺序编号，重复标签复用编号', () => {
  expect(Array.from(numberFootnotes(['b', 'a', 'b', 'c', 'a']).entries())).toEqual([
    ['b', 1],
    ['a', 2],
    ['c', 3],
  ])
})

test('空列表返回空映射', () => {
  expect(numberFootnotes([]).size).toBe(0)
})
