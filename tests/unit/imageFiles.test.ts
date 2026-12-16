import path from 'node:path'
import { expect, test } from 'vitest'
import { imageFileName, resolveRelativeImagePath } from '../../src/main/lib/imageFiles'

test('图片文件名包含时间与随机后缀', () => {
  expect(imageFileName('png', new Date(2026, 11, 16, 1, 2, 3), 'a1b2')).toBe('20261216-010203-a1b2.png')
})

test('同一时刻不同随机后缀不会冲突', () => {
  const d = new Date(2026, 11, 16, 1, 2, 3)
  expect(imageFileName('png', d, 'aaaa')).not.toBe(imageFileName('png', d, 'bbbb'))
})

test('相对路径按文档目录解析，绝对路径和 URL 返回 null', () => {
  expect(resolveRelativeImagePath('D:\\notes', 'assets/a.png')).toBe(path.join('D:\\notes', 'assets', 'a.png'))
  expect(resolveRelativeImagePath('D:\\notes', 'D:\\x.png')).toBeNull()
  expect(resolveRelativeImagePath('D:\\notes', 'https://x/a.png')).toBeNull()
})
