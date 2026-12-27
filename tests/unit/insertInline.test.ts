import { expect, test } from 'vitest'
import { nextFootnoteLabel } from '../../src/renderer/src/editor/insertInline'

type FakeNode = { type: { name: string }; attrs?: { label?: unknown } }

function fakeDoc(nodes: FakeNode[]) {
  return {
    descendants(callback: (node: FakeNode) => boolean | void) {
      for (const node of nodes) callback(node)
    },
  }
}

test('新脚注标签选择未被引用了的最小正整数', () => {
  expect(nextFootnoteLabel(fakeDoc([]) as never)).toBe('1')
  expect(
    nextFootnoteLabel(
      fakeDoc([
        { type: { name: 'footnote_reference' }, attrs: { label: '1' } },
        { type: { name: 'footnote_definition' }, attrs: { label: 'foo' } },
      ]) as never,
    ),
  ).toBe('2')
  expect(
    nextFootnoteLabel(
      fakeDoc([
        { type: { name: 'footnote_reference' }, attrs: { label: 'a' } },
        { type: { name: 'footnote_definition' }, attrs: { label: '2' } },
      ]) as never,
    ),
  ).toBe('1')
  expect(
    nextFootnoteLabel(
      fakeDoc([
        { type: { name: 'footnote_reference' }, attrs: { label: '1' } },
        { type: { name: 'footnote_definition' }, attrs: { label: '2' } },
      ]) as never,
    ),
  ).toBe('3')
})
