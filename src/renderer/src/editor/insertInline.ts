import type { Node as ProseNode } from '@milkdown/kit/prose/model'
import type { Command } from '@milkdown/kit/prose/state'

type FootnoteDoc = {
  descendants(callback: (node: ProseNode) => boolean | void): void
}

export function nextFootnoteLabel(doc: FootnoteDoc): string {
  const used = new Set<string>()
  doc.descendants((node) => {
    if (node.type.name !== 'footnote_reference' && node.type.name !== 'footnote_definition') return
    const label = node.attrs.label
    if (typeof label === 'string' && label !== '') used.add(label)
  })
  let index = 1
  while (used.has(String(index))) index += 1
  return String(index)
}

export const insertInlineMathCommand = (): Command => (state, dispatch) => {
  const mathType = state.schema.nodes.math_inline
  if (!mathType) return false
  if (!dispatch) return true
  const { from, to, empty } = state.selection
  const selected = empty ? '' : state.doc.textBetween(from, to, ' ').trim()
  const node = mathType.create({ value: selected || 'x^2' })
  const tr = state.tr.replaceSelectionWith(node).scrollIntoView()
  dispatch(tr)
  return true
}

export const insertFootnoteCommand = (): Command => (state, dispatch) => {
  const referenceType = state.schema.nodes.footnote_reference
  const definitionType = state.schema.nodes.footnote_definition
  const paragraphType = state.schema.nodes.paragraph
  if (!referenceType || !definitionType || !paragraphType) return false
  if (!dispatch) return true
  const label = nextFootnoteLabel(state.doc)
  const reference = referenceType.create({ label })
  const definition = definitionType.create(
    { label },
    paragraphType.create(null, state.schema.text('脚注内容')),
  )
  const tr = state.tr.replaceSelectionWith(reference)
  tr.insert(tr.doc.content.size, definition)
  tr.scrollIntoView()
  dispatch(tr)
  return true
}
