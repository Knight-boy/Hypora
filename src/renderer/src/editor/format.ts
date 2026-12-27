import { toggleMark } from '@milkdown/kit/prose/commands'
import type { Command } from '@milkdown/kit/prose/state'

export type FormatKind = 'bold' | 'italic' | 'strikethrough' | 'inlineCode' | 'highlight'

const MARK_NAMES: Record<FormatKind, string> = {
  bold: 'strong',
  italic: 'emphasis',
  strikethrough: 'strike_through',
  inlineCode: 'inlineCode',
  highlight: 'highlight',
}

export const toggleFormatCommand =
  (kind: FormatKind): Command =>
  (state, dispatch) => {
    const markType = state.schema.marks[MARK_NAMES[kind]]
    if (!markType) return false
    return toggleMark(markType)(state, dispatch)
  }

export const clearFormatCommand = (): Command => (state, dispatch) => {
  if (!dispatch) return true
  const { from, to, empty } = state.selection
  const tr = state.tr
  for (const markType of Object.values(state.schema.marks)) {
    if (empty) tr.removeStoredMark(markType)
    else tr.removeMark(from, to, markType)
  }
  dispatch(tr.scrollIntoView())
  return true
}

export const setLinkCommand =
  (href: string, text?: string): Command =>
  (state, dispatch) => {
    const linkType = state.schema.marks.link
    if (!linkType) return false
    const trimmedHref = href.trim()
    if (trimmedHref === '') return false
    if (!dispatch) return true
    const linkMark = linkType.create({ href: trimmedHref, title: null })
    const tr = state.tr
    if (state.selection.empty) {
      const label = text?.trim() ? text.trim() : trimmedHref
      tr.replaceSelectionWith(state.schema.text(label, [linkMark]), false)
      tr.removeStoredMark(linkType)
    } else {
      tr.removeMark(state.selection.from, state.selection.to, linkType)
      tr.addMark(state.selection.from, state.selection.to, linkMark)
    }
    dispatch(tr.scrollIntoView())
    return true
  }
