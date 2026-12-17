import { expect, test } from 'vitest'
import { imageDisplayFor, resolveRelativeImagePath } from '../../src/renderer/src/editor/imageDisplay'
import { normalizeRootRelativeImagePath } from '../../src/shared/images'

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
    url:
      `hypora-file://local/${encodeURIComponent('D:/notes/shared/p.png')}` +
      `?base=${encodeURIComponent('D:\\notes\\sub')}&fallback=${encodeURIComponent('shared/p.png')}`,
  })
  expect(imageDisplayFor('assets/my%20pic.png', 'D:\\notes\\a.md', null)).toEqual({
    kind: 'image',
    url:
      `hypora-file://local/${encodeURIComponent('D:/notes/assets/my pic.png')}` +
      `?base=${encodeURIComponent('D:\\notes')}&fallback=${encodeURIComponent('assets/my pic.png')}`,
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

test('imageDisplayFor 为文档相对路径附带去掉 ../ 与 ./ 的站根回退路径', () => {
  const back = imageDisplayFor('../assets/img/blog/fail1.png', 'D:\\blog\\master\\_posts\\a.md', null)
  expect(back.kind).toBe('image')
  if (back.kind !== 'image') return
  const backUrl = new URL(back.url)
  expect(backUrl.searchParams.get('fallback')).toBe('assets/img/blog/fail1.png')
  expect(backUrl.searchParams.get('base')).toBe('D:\\blog\\master\\_posts')

  const local = imageDisplayFor('./assets/img/blog/fail2.png', 'D:\\blog\\master\\_posts\\a.md', null)
  expect(local.kind).toBe('image')
  if (local.kind === 'image') {
    expect(new URL(local.url).searchParams.get('fallback')).toBe('assets/img/blog/fail2.png')
  }
})

test('以 / 开头的根相对路径生成带文档目录的 local-root URL', () => {
  const display = imageDisplayFor('/assets/img/blog/docker_login.png', 'D:\\blog\\master\\_posts\\a.md', null)
  expect(display.kind).toBe('image')
  if (display.kind !== 'image') return
  const url = new URL(display.url)
  expect(url.hostname).toBe('local-root')
  expect(decodeURIComponent(url.pathname.slice(1))).toBe('assets/img/blog/docker_login.png')
  expect(url.searchParams.get('base')).toBe('D:\\blog\\master\\_posts')

  const encoded = imageDisplayFor('/assets/my%20pic.png', 'D:\\blog\\docs\\a.md', null)
  expect(encoded.kind).toBe('image')
  if (encoded.kind === 'image') {
    const encodedUrl = new URL(encoded.url)
    expect(decodeURIComponent(encodedUrl.pathname.slice(1))).toBe('assets/my pic.png')
  }

  const backslash = imageDisplayFor('\\assets\\p.png', 'D:\\blog\\docs\\a.md', null)
  expect(backslash.kind).toBe('image')

  // 根相对路径不能逃出根目录；//host 仍是外链，未保存的文档没有文档目录。
  expect(imageDisplayFor('/../secret.png', 'D:\\blog\\docs\\a.md', null)).toEqual({
    kind: 'placeholder',
    text: '/../secret.png',
  })
  expect(imageDisplayFor('//cdn.example.com/a.png', 'D:\\blog\\docs\\a.md', null).kind).toBe('placeholder')
  expect(imageDisplayFor('/assets/p.png', null, null).kind).toBe('placeholder')
})

test('normalizeRootRelativeImagePath 规范化根相对路径并拒绝越界', () => {
  expect(normalizeRootRelativeImagePath('/assets/img/p.png')).toBe('assets/img/p.png')
  expect(normalizeRootRelativeImagePath('\\assets\\p.png')).toBe('assets/p.png')
  expect(normalizeRootRelativeImagePath('./assets/../assets/p.png')).toBe('assets/p.png')
  expect(normalizeRootRelativeImagePath('../secret.png')).toBeNull()
  expect(normalizeRootRelativeImagePath('/')).toBeNull()
})
