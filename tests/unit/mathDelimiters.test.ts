import { expect, test } from 'vitest'
import { parseInlineMath, parseMathPaste } from '../../src/renderer/src/editor/plugins/mathDelimiters'

test('行内公式解析支持美元与 LaTeX 括号形式并去掉内部首尾空白', () => {
  expect(parseInlineMath('前 $a + b$ 后')).toEqual([
    { type: 'text', value: '前 ' },
    { type: 'math_inline', value: 'a + b' },
    { type: 'text', value: ' 后' },
  ])
  expect(parseInlineMath('$ a + b $')).toEqual([{ type: 'math_inline', value: 'a + b' }])
  expect(parseInlineMath('公式 \\(x^2\\) 和 \\[y\\]')).toEqual([
    { type: 'text', value: '公式 ' },
    { type: 'math_inline', value: 'x^2' },
    { type: 'text', value: ' 和 ' },
    { type: 'math_inline', value: 'y' },
  ])
})

test('行内公式解析不误伤代码、转义美元、空分隔符和普通文本', () => {
  expect(parseInlineMath('价格 $5 元')).toEqual([{ type: 'text', value: '价格 $5 元' }])
  expect(parseInlineMath('`$x$` 和 `$y$`')).toEqual([{ type: 'text', value: '`$x$` 和 `$y$`' }])
  expect(parseInlineMath('\\$x\\$')).toEqual([{ type: 'text', value: '\\$x\\$' }])
  expect(parseInlineMath('空 $$ 符号')).toEqual([{ type: 'text', value: '空 $$ 符号' }])
  expect(parseInlineMath('空 $ $ 符号')).toEqual([{ type: 'text', value: '空 $ $ 符号' }])
})

test('粘贴的多行 $$ 与 \\[...\\] 块级公式解析为 math_block', () => {
  expect(parseMathPaste('$$\nE = mc^2\n$$')).toEqual({
    hasMath: true,
    blocks: [{ type: 'math_block', value: 'E = mc^2' }],
  })
  expect(parseMathPaste('$$E = mc^2$$')).toEqual({
    hasMath: true,
    blocks: [{ type: 'math_block', value: 'E = mc^2' }],
  })
  expect(parseMathPaste('\\[\nE = mc^2\n\\]')).toEqual({
    hasMath: true,
    blocks: [{ type: 'math_block', value: 'E = mc^2' }],
  })
  expect(parseMathPaste('\\[E = mc^2\\]')).toEqual({
    hasMath: true,
    blocks: [{ type: 'math_block', value: 'E = mc^2' }],
  })
  expect(parseMathPaste('$$ a = b\r\nc = d $$')).toEqual({
    hasMath: true,
    blocks: [{ type: 'math_block', value: 'a = b\nc = d' }],
  })
})

test('粘贴文本与块级公式混排时保留段落顺序与行内公式', () => {
  const parsed = parseMathPaste('公式如下：\n\n$$\nE = mc^2\n$$\n\n其中 $x$ 是质量，\\(c\\) 是光速。')
  expect(parsed.hasMath).toBe(true)
  expect(parsed.blocks.filter((block) => block.type === 'math_block')).toEqual([
    { type: 'math_block', value: 'E = mc^2' },
  ])
  const textBlocks = parsed.blocks.filter(
    (block): block is Extract<(typeof parsed.blocks)[number], { type: 'paragraph' }> => block.type === 'paragraph',
  )
  expect(textBlocks[0].tokens).toEqual([{ type: 'text', value: '公式如下：' }])
  expect(textBlocks[textBlocks.length - 1].tokens).toEqual([
    { type: 'text', value: '其中 ' },
    { type: 'math_inline', value: 'x' },
    { type: 'text', value: ' 是质量，' },
    { type: 'math_inline', value: 'c' },
    { type: 'text', value: ' 是光速。' },
  ])
})

test('粘贴没有公式的文本时不标记 hasMath', () => {
  expect(parseMathPaste('普通文本 $5 元\n第二行').hasMath).toBe(false)
  expect(parseMathPaste('').hasMath).toBe(false)
})
