import { expect, test } from 'vitest'
import { extractHeadingEntries, extractHeadings } from '../../src/renderer/src/outline/extractHeadings'

test('提取标题及其层级', () => {
  expect(extractHeadings('# 一\n\n文字\n\n### 三\n')).toEqual([
    { level: 1, text: '一' },
    { level: 3, text: '三' },
  ])
})

test('代码块里的井号不算标题', () => {
  expect(extractHeadings('# 标题\n```bash\n# 注释\n```\n## 二级\n')).toEqual([
    { level: 1, text: '标题' },
    { level: 2, text: '二级' },
  ])
})

test('没有空格的井号不算标题', () => {
  expect(extractHeadings('#不是标题\n')).toEqual([])
})

test('文件头信息里的井号不算标题', () => {
  expect(extractHeadings('---\ntitle: 文档\n# 不是标题\n---\n# 正文\n')).toEqual([{ level: 1, text: '正文' }])
})

test('标题条目携带在源码中的起始偏移（含 CRLF）', () => {
  const markdown = '# 一\r\n\r\n正文\r\n\r\n## 二\r\n'
  const entries = extractHeadingEntries(markdown)
  expect(entries).toEqual([
    { level: 1, text: '一', offset: 0 },
    { level: 2, text: '二', offset: markdown.indexOf('## 二') },
  ])
})
