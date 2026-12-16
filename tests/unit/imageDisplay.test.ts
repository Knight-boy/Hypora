import { expect, test } from 'vitest'
import { imageDisplayFor, resolveRelativeImagePath } from '../../src/renderer/src/editor/imageDisplay'

test('相对路径解析支持 ./、../、反斜杠、中文和百分号编码', () => {
  expect(resolveRelativeImagePath('D:\\notes\\sub\\a.md', '../assets/p.png')).toBe('D:/notes/assets/p.png')
  expect(resolveRelativeImagePath('D:\\notes\\a.md', './assets/p.png')).toBe('D:/notes/assets/p.png')
  expect(resolveRelativeImagePath('D:\\notes\\a.md', 'assets\\p.png')).toBe('D:/notes/assets/p.png')
  expect(resolveRelativeImagePath('D:\\notes\\a.md', 'assets/图片.png')).toBe('D:/notes/assets/图片.png')
  expect(resolveRelativeImagePath('D:\\notes\\a.md', 'assets/my%20pic.png')).toBe('D:/notes/assets/my pic.png')
  expect(resolveRelativeImagePath('D:\\notes\\a.md', 'assets/%E5%9B%BE%E7%89%87.png')).toBe(
    'D:/notes/assets/图片.png',
  )
  expect(resolveRelativeImagePath('D:\\notes\\a.md', 'assets/100%25.png')).toBe('D:/notes/assets/100%.png')
  // 不是合法百分号编码时保持原样。
  expect(resolveRelativeImagePath('D:\\notes\\a.md', 'assets/100%.png')).toBe('D:/notes/assets/100%.png')
})

test('imageDisplayFor 生成受控的 hypora-file URL，并拒绝绝对路径和外链', () => {
  expect(imageDisplayFor('../shared/p.png', 'D:\\notes\\sub\\a.md', null)).toEqual({
    kind: 'image',
    url: `hypora-file://local/${encodeURIComponent('D:/notes/shared/p.png')}`,
  })
  expect(imageDisplayFor('assets/my%20pic.png', 'D:\\notes\\a.md', null)).toEqual({
    kind: 'image',
    url: `hypora-file://local/${encodeURIComponent('D:/notes/assets/my pic.png')}`,
  })
  expect(imageDisplayFor('pending-assets/a.png', null, 'C:\\pending')).toEqual({
    kind: 'image',
    url: `hypora-file://local/${encodeURIComponent('C:/pending/a.png')}`,
  })
  expect(imageDisplayFor('C:/x.png', 'D:\\notes\\a.md', null)).toEqual({ kind: 'placeholder', text: 'C:/x.png' })
  expect(imageDisplayFor('C%3A/x.png', 'D:\\notes\\a.md', null)).toEqual({ kind: 'placeholder', text: 'C%3A/x.png' })
  expect(imageDisplayFor('https://x/a.png', 'D:\\notes\\a.md', null).kind).toBe('placeholder')
  expect(imageDisplayFor('', 'D:\\notes\\a.md', null)).toEqual({ kind: 'placeholder', text: '' })
  expect(imageDisplayFor('assets/p.png', null, null)).toEqual({ kind: 'placeholder', text: 'assets/p.png' })
})
