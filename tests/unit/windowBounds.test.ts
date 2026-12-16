import { expect, test } from 'vitest'
import { isBoundsVisible } from '../../src/main/lib/windowBounds'

const display = { x: 0, y: 0, width: 1920, height: 1080 }

test('窗口与显示器工作区有足够重叠才算可见', () => {
  expect(isBoundsVisible({ x: 100, y: 100, width: 800, height: 600 }, [display])).toBe(true)
  expect(isBoundsVisible({ x: 2000, y: 100, width: 800, height: 600 }, [display])).toBe(false)
  expect(isBoundsVisible({ x: 1900, y: 100, width: 800, height: 600 }, [display])).toBe(false)
  expect(isBoundsVisible({ x: 1850, y: 100, width: 800, height: 600 }, [display])).toBe(false)
  expect(isBoundsVisible({ x: 1800, y: 100, width: 800, height: 600 }, [display])).toBe(true)
  expect(isBoundsVisible({ x: -700, y: 100, width: 800, height: 600 }, [display])).toBe(true)
  expect(
    isBoundsVisible({ x: 2100, y: 100, width: 800, height: 600 }, [
      display,
      { x: 2000, y: 0, width: 1280, height: 1024 },
    ]),
  ).toBe(true)
})
