import { $nodeSchema, $remark } from '@milkdown/kit/utils'
import { remarkDetails } from '../remark/details'

export const htmlSummarySchema = $nodeSchema('html_summary', () => ({
  content: 'inline*',
  parseDOM: [{ tag: 'summary' }],
  toDOM: () => ['summary', 0],
  parseMarkdown: {
    match: ({ type }) => type === 'html_summary',
    runner: (state, node, type) => {
      state.openNode(type).next(node.children).closeNode()
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === 'html_summary',
    runner: (state, node) => {
      state.openNode('html_summary').next(node.content).closeNode()
    },
  },
}))

export const htmlDetailsSchema = $nodeSchema('html_details', () => ({
  group: 'block',
  content: 'html_summary block*',
  parseDOM: [{ tag: 'details' }],
  toDOM: () => ['details', { open: '' }, 0],
  parseMarkdown: {
    match: ({ type }) => type === 'html_details',
    runner: (state, node, type) => {
      state.openNode(type).next(node.children).closeNode()
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === 'html_details',
    runner: (state, node) => {
      state.openNode('html_details').next(node.content).closeNode()
    },
  },
}))

export const remarkDetailsPlugin = $remark('remarkDetails', () => remarkDetails)
