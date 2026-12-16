import type { MilkdownPlugin } from '@milkdown/kit/ctx'
import { $markSchema, $nodeSchema, $remark } from '@milkdown/kit/utils'
import { INLINE_HTML_TAGS, remarkInlineHtml } from '../remark/htmlTags'

type TagName = keyof typeof INLINE_HTML_TAGS

const DOM_TAGS: Record<TagName, { tag: string; attrs: Record<string, string>; selector: string }> = {
  u: { tag: 'u', attrs: {}, selector: 'u' },
  sub: { tag: 'sub', attrs: {}, selector: 'sub' },
  sup: { tag: 'sup', attrs: {}, selector: 'sup' },
  kbd: { tag: 'kbd', attrs: {}, selector: 'kbd' },
  mark: { tag: 'mark', attrs: { 'data-type': 'html-mark' }, selector: 'mark[data-type="html-mark"]' },
}

function createTagMark<T extends TagName>(tag: T) {
  const mdastType = INLINE_HTML_TAGS[tag]
  const dom = DOM_TAGS[tag]
  return $markSchema(mdastType, () => ({
    parseDOM: [{ tag: dom.selector }],
    toDOM: () => [dom.tag, dom.attrs, 0],
    parseMarkdown: {
      match: ({ type }) => type === mdastType,
      runner: (state, node, markType) => {
        state.openMark(markType)
        state.next(node.children)
        state.closeMark(markType)
      },
    },
    toMarkdown: {
      match: (mark) => mark.type.name === mdastType,
      runner: (state, mark) => {
        state.withMark(mark, mdastType)
      },
    },
  }))
}

export const htmlUMark = createTagMark('u')
export const htmlSubMark = createTagMark('sub')
export const htmlSupMark = createTagMark('sup')
export const htmlKbdMark = createTagMark('kbd')
export const htmlMarkTagMark = createTagMark('mark')
export const htmlTagMarks = [
  htmlUMark,
  htmlSubMark,
  htmlSupMark,
  htmlKbdMark,
  htmlMarkTagMark,
] as unknown as MilkdownPlugin[]

export const htmlBrSchema = $nodeSchema('html_br', () => ({
  inline: true,
  atom: true,
  group: 'inline',
  parseDOM: [{ tag: 'br' }],
  toDOM: () => ['br'],
  parseMarkdown: {
    match: ({ type }) => type === 'html_br',
    runner: (state, _node, type) => {
      state.addNode(type)
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === 'html_br',
    runner: (state) => {
      state.addNode('html_br')
    },
  },
}))

export const remarkInlineHtmlPlugin = $remark('remarkInlineHtml', () => remarkInlineHtml)
