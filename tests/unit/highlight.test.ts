import { describe, expect, test } from 'vitest'
import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkGfm from 'remark-gfm'
import remarkStringify from 'remark-stringify'
import { remarkHighlight } from '../../src/renderer/src/editor/remark/highlight'

function parse(markdown: string): any {
  return unified().use(remarkParse).use(remarkGfm).use(remarkHighlight).parse(markdown)
}

function roundtrip(markdown: string): string {
  return unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkHighlight)
    .use(remarkStringify)
    .processSync(markdown)
    .toString()
}

describe('highlight', () => {
  test('解析 ==文字== 为 highlight 节点', () => {
    const tree = parse('前文 ==重点== 后文\n')
    const paragraph = tree.children[0]
    expect(paragraph.type).toBe('paragraph')
    expect(paragraph.children.map((n: any) => n.type)).toEqual(['text', 'highlight', 'text'])
    expect(paragraph.children[1].children.map((n: any) => ({ type: n.type, value: n.value }))).toEqual([
      { type: 'text', value: '重点' },
    ])
  })

  test('写回为 ==文字==，并保留内部行内格式', () => {
    expect(roundtrip('前文 ==**重点**== 后文\n')).toBe('前文 ==**重点**== 后文\n')
  })

  test('不满足边界条件时不解析为高亮', () => {
    for (const markdown of ['== 重点 ==\n', 'a == b == c\n', '====\n', '\\==重点\\==\n']) {
      expect(JSON.stringify(parse(markdown))).not.toContain('"highlight"')
    }
  })

  test('行内代码和代码块里的等号不受影响', () => {
    expect(roundtrip('`==a==`\n\n```\n==b==\n```\n')).toBe('`==a==`\n\n```\n==b==\n```\n')
  })
})
