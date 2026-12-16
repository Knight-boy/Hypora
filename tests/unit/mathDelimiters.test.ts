import { expect, test } from 'vitest'
import { normalizeDelimitedMath } from '../../src/renderer/src/editor/plugins/mathDelimiters'

test('把粘贴文本中的 LaTeX 定界符规范为 Markdown 公式', () => {
  expect(normalizeDelimitedMath('其中 \\(c\\) 是光速')).toBe('其中 $c$ 是光速')
  expect(normalizeDelimitedMath('\\[a^2 + b^2 = c^2\\]')).toBe('$$\na^2 + b^2 = c^2\n$$')
  expect(normalizeDelimitedMath('\\[\nE = mc^2\n\\]')).toBe('$$\nE = mc^2\n$$')
  expect(normalizeDelimitedMath('前 \\(x\\) 与 **加粗** 后')).toBe('前 $x$ 与 **加粗** 后')
  expect(normalizeDelimitedMath('$$E = mc^2$$')).toBe('$$\nE = mc^2\n$$')
  expect(normalizeDelimitedMath('$$ a = b\r\nc = d $$')).toBe('$$\na = b\nc = d\n$$')
})

test('标准 Markdown 文本保持不变', () => {
  for (const source of [
    '**加粗**',
    '前文 $x^2$ 后文',
    '前文 $ a + b $ 后文',
    '$$ a + b $$ 文本',
    '$$\nE = mc^2\n$$',
    '价格 $5 元',
    '`\\(x\\)` 代码',
    '普通文本\n第二行',
  ]) {
    expect(normalizeDelimitedMath(source)).toBe(source)
  }
})

test('不转换代码片段和未闭合的定界符', () => {
  expect(normalizeDelimitedMath('`\\(x\\)` 与 \\(y\\)')).toBe('`\\(x\\)` 与 $y$')
  expect(normalizeDelimitedMath('未闭合 \\(x 保持')).toBe('未闭合 \\(x 保持')
})
