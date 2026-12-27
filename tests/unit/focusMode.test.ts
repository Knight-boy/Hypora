import { expect, test } from 'vitest'
import { findTopLevelBlockRange } from '../../src/renderer/src/editor/focusBlock'

function fakeDoc(sizes: number[]) {
  return {
    childCount: sizes.length,
    child(index: number) {
      return { nodeSize: sizes[index] }
    },
  }
}

test('定位光标所在的顶层块范围', () => {
  const doc = fakeDoc([10, 20, 15])
  expect(findTopLevelBlockRange(doc, 0)).toEqual({ from: 0, to: 10 })
  expect(findTopLevelBlockRange(doc, 9)).toEqual({ from: 0, to: 10 })
  expect(findTopLevelBlockRange(doc, 10)).toEqual({ from: 10, to: 30 })
  expect(findTopLevelBlockRange(doc, 29)).toEqual({ from: 10, to: 30 })
  expect(findTopLevelBlockRange(doc, 30)).toEqual({ from: 30, to: 45 })
  expect(findTopLevelBlockRange(doc, 45)).toEqual({ from: 30, to: 45 })
  expect(findTopLevelBlockRange(doc, 999)).toEqual({ from: 30, to: 45 })
  expect(findTopLevelBlockRange(doc, -5)).toEqual({ from: 0, to: 10 })
  expect(findTopLevelBlockRange(fakeDoc([]), 0)).toBeNull()
})
