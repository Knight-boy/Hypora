import { expect, test } from 'vitest'
import { joinFrontMatter, splitFrontMatter } from '../../src/renderer/src/frontMatter'

test('拆分与合并保持原文不变', () => {
  for (const source of [
    '',
    '普通正文\n',
    '---\ntitle: x\n---\n\n正文\n',
    '---\ntitle: x\n...\n正文',
    '---\n未闭合\n\n正文\n',
    '正文\n---\nkey: v\n---\n',
    '---\n---\n',
    '---\ntitle: x\n---',
  ]) {
    const split = splitFrontMatter(source)
    expect(joinFrontMatter(split.frontMatter, split.body)).toBe(source)
  }
})

test('识别开头的 YAML 文件头，整段保留分隔线', () => {
  const split = splitFrontMatter('---\ntitle: x\n---\n\n正文\n')
  expect(split.frontMatter).toBe('---\ntitle: x\n---\n')
  expect(split.body).toBe('\n正文\n')
})

test('以 ... 结束的文件头', () => {
  const split = splitFrontMatter('---\na: 1\n...\n正文')
  expect(split.frontMatter).toBe('---\na: 1\n...\n')
  expect(split.body).toBe('正文')
})

test('未闭合或不在开头时不当作文件头', () => {
  expect(splitFrontMatter('---\n未闭合\n').frontMatter).toBeNull()
  expect(splitFrontMatter('正文\n---\na: 1\n---\n').frontMatter).toBeNull()
  expect(splitFrontMatter('---\n').frontMatter).toBeNull()
})
