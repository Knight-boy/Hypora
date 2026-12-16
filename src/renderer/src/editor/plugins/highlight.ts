import { $inputRule, $markSchema, $remark } from '@milkdown/kit/utils'
import { markRule } from '@milkdown/kit/prose'
import { remarkHighlight } from '../remark/highlight'

export const highlightSchema = $markSchema('highlight', () => ({
  parseDOM: [{ tag: 'mark[data-type="highlight"]' }],
  toDOM: () => ['mark', { 'data-type': 'highlight' }, 0],
  parseMarkdown: {
    match: ({ type }) => type === 'highlight',
    runner: (state, node, markType) => {
      state.openMark(markType)
      state.next(node.children)
      state.closeMark(markType)
    },
  },
  toMarkdown: {
    match: (mark) => mark.type.name === 'highlight',
    runner: (state, mark) => {
      state.withMark(mark, 'highlight')
    },
  },
}))

export const highlightInputRule = $inputRule((ctx) =>
  markRule(/(==)([^=\s](?:[^=]*?[^=\s])?)\1$/, highlightSchema.type(ctx)),
)

export const remarkHighlightPlugin = $remark('remarkHighlight', () => remarkHighlight)
