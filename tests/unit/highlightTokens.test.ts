import { expect, test } from 'vitest'
import { collectHighlightSpans } from '../../src/renderer/src/editor/highlightTokens'

test('把 hast 语法树转换为文本偏移区间', () => {
  const tree = {
    type: 'root',
    children: [
      {
        type: 'element',
        properties: { className: ['hljs-keyword'] },
        children: [{ type: 'text', value: 'const' }],
      },
      { type: 'text', value: ' x = ' },
      {
        type: 'element',
        properties: { className: ['hljs-number'] },
        children: [{ type: 'text', value: '1' }],
      },
    ],
  }
  expect(collectHighlightSpans(tree)).toEqual([
    { start: 0, end: 5, className: 'hljs-keyword' },
    { start: 10, end: 11, className: 'hljs-number' },
  ])
})

test('嵌套元素与无 class 元素正确累计偏移', () => {
  const tree = {
    type: 'root',
    children: [
      { type: 'text', value: 'ab' },
      {
        type: 'element',
        properties: {},
        children: [
          { type: 'text', value: 'c' },
          {
            type: 'element',
            properties: { className: ['hljs-string', 'hljs-addition'] },
            children: [{ type: 'text', value: 'de' }],
          },
        ],
      },
      { type: 'text', value: 'f' },
    ],
  }
  expect(collectHighlightSpans(tree)).toEqual([
    { start: 3, end: 5, className: 'hljs-string hljs-addition' },
  ])
})

test('空树返回空数组', () => {
  expect(collectHighlightSpans({ type: 'root', children: [] })).toEqual([])
})
