import { expect, test } from 'vitest'
import { clampEditorSelection, sameEditorSelection } from '../../src/renderer/src/editor/selection'

test('选区比较与边界夹取', () => {
  expect(sameEditorSelection({ anchor: 2, head: 4 }, { anchor: 2, head: 4 })).toBe(true)
  expect(sameEditorSelection({ anchor: 2, head: 4 }, { anchor: 4, head: 2 })).toBe(false)
  expect(sameEditorSelection(null, undefined as never)).toBe(false)
  expect(sameEditorSelection(null, null)).toBe(true)
  expect(clampEditorSelection({ anchor: -3, head: 99 }, 10)).toEqual({ anchor: 0, head: 10 })
  expect(clampEditorSelection({ anchor: 3.9, head: Number.NaN }, 10)).toEqual({ anchor: 3, head: 0 })
  expect(clampEditorSelection({ anchor: 2, head: 4 }, 0)).toEqual({ anchor: 0, head: 0 })
})
