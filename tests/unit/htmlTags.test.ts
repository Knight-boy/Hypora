import { expect, test } from 'vitest'
import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkGfm from 'remark-gfm'
import remarkStringify from 'remark-stringify'
import { remarkInlineHtml } from '../../src/renderer/src/editor/remark/htmlTags'

function parse(markdown: string): any {
  const processor = unified().use(remarkParse).use(remarkGfm).use(remarkInlineHtml)
  return processor.runSync(processor.parse(markdown))
}

function roundtrip(markdown: string): string {
  return unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkInlineHtml)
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

test('允许的行内标签解析为对应节点并写回同样的标签', () => {
  const source = '这是<u>下划线</u>、H<sub>2</sub>O、x<sup>2</sup>、<kbd>Ctrl</kbd>、<mark>标记</mark>。\n'
  const types = parse(source).children[0].children.map((n: any) => n.type)
  for (const type of ['html_u', 'html_sub', 'html_sup', 'html_kbd', 'html_mark']) {
    expect(types).toContain(type)
  }
  expect(roundtrip(source)).toBe(source)
})

test('嵌套的允许标签按层配对', () => {
  const source = '<u><kbd>Ctrl</kbd></u>\n'
  expect(shape(parse(source).children[0])).toEqual({
    type: 'paragraph',
    children: [{ type: 'html_u', children: [{ type: 'html_kbd', children: [{ type: 'text', value: 'Ctrl' }] }] }],
  })
  expect(roundtrip(source)).toBe(source)
})

test('不支持的标签、带属性的标签和不成对的标签保持源码文字', () => {
  for (const source of [
    '<div>保留</div>\n',
    '<u class="x">a</u>\n',
    'a <u>b\n',
    'a </u>b\n',
    '<U>大写</U>\n',
  ]) {
    expect(JSON.stringify(parse(source))).not.toContain('html_u')
    expect(roundtrip(source)).toBe(source)
  }
})

test('<br> 解析为换行节点并写回 <br>，单独成段的 <br /> 保持不变', () => {
  const source = '第一行<br>第二行\n'
  expect(parse(source).children[0].children.map((n: any) => n.type)).toContain('html_br')
  expect(roundtrip(source)).toBe(source)
  expect(roundtrip('<br />\n')).toBe('<br />\n')
})
