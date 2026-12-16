import { expect, test } from 'vitest'
import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkGfm from 'remark-gfm'
import remarkStringify from 'remark-stringify'
import { remarkDetails } from '../../src/renderer/src/editor/remark/details'

function parse(markdown: string): any {
  const processor = unified().use(remarkParse).use(remarkGfm).use(remarkDetails)
  return processor.runSync(processor.parse(markdown))
}

function roundtrip(markdown: string): string {
  return unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkDetails)
    .use(remarkStringify)
    .processSync(markdown)
    .toString()
}

function shape(node: any): any {
  return {
    type: node.type,
    ...(node.value !== undefined ? { value: node.value } : {}),
    ...(node.children !== undefined ? { children: node.children.map(shape) } : {}),
  }
}

const source = '<details>\n<summary>点击展开</summary>\n\n隐藏的内容\n\n</details>\n'

test('规范形式的 details 解析为 html_details 并原样写回', () => {
  const node = parse(source).children[0]
  expect(node.type).toBe('html_details')
  expect(node.children[0].type).toBe('html_summary')
  expect(shape(node.children[0])).toEqual({ type: 'html_summary', children: [{ type: 'text', value: '点击展开' }] })
  expect(node.children[1].type).toBe('paragraph')
  expect(roundtrip(source)).toBe(source)
})

test('缺少 summary 时生成空的 summary 节点', () => {
  const input = '<details>\n\n内容\n\n</details>\n'
  const node = parse(input).children[0]
  expect(node.type).toBe('html_details')
  expect(shape(node.children[0])).toEqual({ type: 'html_summary', children: [] })
  expect(roundtrip(input)).toBe('<details>\n<summary></summary>\n\n内容\n\n</details>\n')
})

test('缺少结束标签时保持源码并保留后面的正文', () => {
  const input = '<details>\n<summary>x</summary>\n\n正文\n'
  const tree = parse(input)
  expect(JSON.stringify(tree)).not.toContain('html_details')
  expect(tree.children.some((n: any) => n.type === 'paragraph')).toBe(true)
  expect(roundtrip(input)).toBe(input)
})

test('details 后面的正文不受影响', () => {
  const input = source + '\n后面的正文\n'
  const tree = parse(input)
  expect(tree.children.map((n: any) => n.type)).toEqual(['html_details', 'paragraph'])
  expect(roundtrip(input)).toBe(input)
})
