import { expect, test } from 'vitest'
import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import remarkStringify from 'remark-stringify'

function parse(markdown: string): any {
  return unified().use(remarkParse).use(remarkGfm).use(remarkMath).parse(markdown)
}

function roundtrip(markdown: string): string {
  return unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkMath)
    .use(remarkStringify)
    .processSync(markdown)
    .toString()
}

test('行内公式解析为 inlineMath 并写回 $...$', () => {
  const paragraph = parse('前文 $a^2 + b^2$ 后文\n').children[0]
  const types = paragraph.children.map((n: any) => n.type)
  expect(types).toContain('inlineMath')
  expect(roundtrip('前文 $a^2 + b^2$ 后文\n')).toBe('前文 $a^2 + b^2$ 后文\n')
})

test('块级公式解析为 math 并规范写回为多行 $$ 块', () => {
  const tree = parse('$$\nE = mc^2\n$$\n')
  expect(tree.children[0].type).toBe('math')
  expect(tree.children[0].value).toBe('E = mc^2')
  expect(roundtrip('$$\nE = mc^2\n$$\n')).toBe('$$\nE = mc^2\n$$\n')
  // 单行 $$...$$ 被 remark-math 当作行内公式，写回为单美元形式
  expect(roundtrip('$$E = mc^2$$\n')).toBe('$E = mc^2$\n')
})

test('孤立的单个 $ 保持普通文本', () => {
  const tree = parse('价格 $5 元。\n\n命令 $ echo 结束。\n\n公式 $x^2 未闭合。\n')
  expect(JSON.stringify(tree)).not.toContain('inlineMath')
  expect(JSON.stringify(tree)).not.toContain('"math"')
})
