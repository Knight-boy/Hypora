import { expect, test } from 'vitest'
import { countDocument, readingMinutes, selectionStats } from '../../src/renderer/src/stats'

test('统计中英文与混合文本的字数、字符、行与段落', () => {
  expect(countDocument('')).toEqual({ words: 0, characters: 0, lines: 0, paragraphs: 0 })
  expect(countDocument('中文测试')).toEqual({ words: 4, characters: 4, lines: 1, paragraphs: 1 })
  expect(countDocument('hello world')).toMatchObject({ words: 2, characters: 10, lines: 1 })
  expect(countDocument('你好 world 123')).toMatchObject({ words: 4 })
  expect(countDocument('a\n\nb\n')).toMatchObject({ lines: 4, paragraphs: 2 })
})

test('Markdown 表格、代码块与 CRLF 也按内容统计', () => {
  expect(
    countDocument('| 名称 | 数量 |\r\n| --- | --- |\r\n| 苹果 | 3 |'),
  ).toMatchObject({ words: 7, lines: 3, paragraphs: 1 })
  expect(countDocument('```js\nconst a = 1\n```')).toMatchObject({ words: 4 })
})

test('选区统计给出选中字数与当前行列', () => {
  expect(selectionStats('', '')).toEqual({ selectedChars: 0, selectedWords: 0, line: 1, column: 1 })
  expect(selectionStats('第一行\n第二', '中文')).toMatchObject({
    selectedChars: 2,
    selectedWords: 2,
    line: 2,
    column: 3,
  })
  expect(selectionStats('a\r\nbc', 'de f')).toMatchObject({
    selectedChars: 3,
    selectedWords: 2,
    line: 2,
    column: 3,
  })
})

test('阅读时间按每 300 字一分钟向上取整', () => {
  expect(readingMinutes(0)).toBe(0)
  expect(readingMinutes(1)).toBe(1)
  expect(readingMinutes(300)).toBe(1)
  expect(readingMinutes(301)).toBe(2)
})
