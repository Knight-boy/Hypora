import { expect, test } from 'vitest'
import { clampMenuPosition } from '../../src/renderer/src/menu/clampMenuPosition'

const base = { menuWidth: 160, menuHeight: 120, viewportWidth: 1000, viewportHeight: 700 }

test('正常位置不偏移', () => {
  expect(clampMenuPosition({ ...base, x: 100, y: 100 })).toEqual({ left: 100, top: 100 })
})

test('四角与超界都夹在 8px 边距内', () => {
  expect(clampMenuPosition({ ...base, x: 990, y: 690 })).toEqual({ left: 832, top: 572 })
  expect(clampMenuPosition({ ...base, x: -50, y: -20 })).toEqual({ left: 8, top: 8 })
  expect(clampMenuPosition({ ...base, x: 832, y: 572 })).toEqual({ left: 832, top: 572 })
})

test('菜单比视口还大时贴左边距', () => {
  expect(clampMenuPosition({ ...base, x: 100, y: 100, menuWidth: 1200, menuHeight: 900 })).toEqual({ left: 8, top: 8 })
  expect(clampMenuPosition({ ...base, x: 100, y: 100, margin: 16 })).toEqual({ left: 100, top: 100 })
})
