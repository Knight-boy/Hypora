import { expect, test } from 'vitest'
import { unified } from 'unified'
import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import remarkStringify from 'remark-stringify'
import { remarkRawHtml } from '../../src/renderer/src/editor/remark/rawHtml'

function parse(markdown: string): any {
  const processor = unified().use(remarkParse).use(remarkGfm).use(remarkRawHtml)
  return processor.runSync(processor.parse(markdown))
}

function roundtrip(markdown: string): string {
  return unified().use(remarkParse).use(remarkGfm).use(remarkRawHtml).use(remarkStringify).processSync(markdown).toString()
}

test('块级原生 HTML 解析为 html_block 并原样写回', () => {
  const source = '<div align="center">\n内容\n</div>\n'
  const tree = parse(source)
  expect(tree.children[0]).toMatchObject({ type: 'html_block', value: '<div align="center">\n内容\n</div>' })
  expect(roundtrip(source)).toBe(source)
})

test('成对行内标签连同属性解析为 html_inline_element 并保留内部 Markdown', () => {
  const source = '前 <span style="color:red">红字 **粗体**</span> 后\n'
  const tree = parse(source)
  const children = tree.children[0].children
  expect(children.map((node: any) => node.type)).toEqual(['text', 'html_inline_element', 'text'])
  expect(children[1]).toMatchObject({
    type: 'html_inline_element',
    open: '<span style="color:red">',
    close: '</span>',
  })
  expect(children[1].children.map((node: any) => node.type)).toEqual(['text', 'strong'])
  expect(roundtrip(source)).toBe(source)
})

test('嵌套标签、单行完整标签与列表项中的原生 HTML', () => {
  const nested = '<u><span class="x">a</span></u>\n'
  expect(roundtrip(nested)).toBe(nested)
  const singleLine = '<center>居中</center>\n'
  expect(parse(singleLine).children[0]).toMatchObject({ type: 'html_block', value: '<center>居中</center>' })
  expect(roundtrip(singleLine)).toBe(singleLine)
  const list = '* 项 <font color="red">红</font>\n'
  expect(roundtrip(list)).toBe(list)
})

test('空元素与自闭合标签保持在段落内为原生行内节点', () => {
  const source = '行内 <img src="a.png"> 结束\n'
  const tree = parse(source)
  const types = tree.children[0].children.map((node: any) => node.type)
  expect(types).toContain('html')
  expect(types).not.toContain('html_inline_element')
  expect(roundtrip(source)).toBe(source)
})
