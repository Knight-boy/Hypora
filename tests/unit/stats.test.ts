import { expect, test } from 'vitest'
import { countDocument } from '../../src/renderer/src/stats'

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
