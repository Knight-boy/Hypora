import { expect, test } from 'vitest'
import { classifyLink, isAllowedExternalUrl } from '../../src/shared/links'

test('允许的外部协议大小写不敏感，其余拒绝', () => {
  expect(isAllowedExternalUrl('https://example.com/a?b=1')).toBe(true)
  expect(isAllowedExternalUrl('HTTP://example.com')).toBe(true)
  expect(isAllowedExternalUrl('mailto:a@b.com')).toBe(true)
  for (const bad of ['javascript:alert(1)', 'JavaScript:alert(1)', 'file:///C:/x', 'data:text/html,x', 'ftp://x', 'not a url']) {
    expect(isAllowedExternalUrl(bad)).toBe(false)
  }
})

test('外链分类与不支持的协议/锚点', () => {
  expect(classifyLink('https://example.com', 'D:\\n\\a.md')).toEqual({ kind: 'external', url: 'https://example.com' })
  expect(classifyLink('mailto:x@y.com', null)).toEqual({ kind: 'external', url: 'mailto:x@y.com' })
  expect(classifyLink('javascript:alert(1)', 'D:\\n\\a.md')).toEqual({ kind: 'unsupported' })
  expect(classifyLink('#标题', 'D:\\n\\a.md')).toEqual({ kind: 'unsupported' })
  expect(classifyLink('/abs/a.md', 'D:\\n\\a.md')).toEqual({ kind: 'unsupported' })
  expect(classifyLink('a.txt', 'D:\\n\\a.md')).toEqual({ kind: 'unsupported' })
  expect(classifyLink('a.md?x=1', 'D:\\n\\a.md')).toEqual({ kind: 'unsupported' })
  expect(classifyLink('a.md#s', 'D:\\n\\a.md')).toEqual({ kind: 'unsupported' })
  expect(classifyLink('a.md', null)).toEqual({ kind: 'unsupported' })
  expect(classifyLink('', 'D:\\n\\a.md')).toEqual({ kind: 'unsupported' })
  expect(classifyLink('%E0%A4%A.md', 'D:\\n\\a.md')).toEqual({ kind: 'unsupported' })
})

test('相对 Markdown 路径解析 Windows 与 POSIX', () => {
  expect(classifyLink('./a.md', 'D:\\notes\\doc.md')).toEqual({ kind: 'markdown', filePath: 'D:\\notes\\a.md' })
  expect(classifyLink('../目录/b%20c.MD', 'D:\\notes\\sub\\doc.md')).toEqual({
    kind: 'markdown',
    filePath: 'D:\\notes\\目录\\b c.MD',
  })
  expect(classifyLink('a/b.md', '/home/u/doc.md')).toEqual({ kind: 'markdown', filePath: '/home/u/a/b.md' })
  expect(classifyLink('../../../x.md', 'D:\\notes\\doc.md')).toEqual({ kind: 'unsupported' })
})
