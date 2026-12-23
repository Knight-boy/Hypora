import { $prose } from '@milkdown/kit/utils'
import type { Mark } from '@milkdown/kit/prose/model'
import { Plugin, PluginKey, type EditorState } from '@milkdown/kit/prose/state'
import { Decoration, DecorationSet, type EditorView } from '@milkdown/kit/prose/view'

const sourceKey = new PluginKey('hypora-source-at-cursor')

type MarkRange = { mark: Mark; from: number; to: number }

const MARK_DELIMITERS: Record<string, { open: string; close: string }> = {
  emphasis: { open: '*', close: '*' },
  strong: { open: '**', close: '**' },
  inlineCode: { open: '`', close: '`' },
  strike_through: { open: '~~', close: '~~' },
  highlight: { open: '==', close: '==' },
  link: { open: '[', close: ']' },
}

function markKey(mark: Mark): string {
  return `${mark.type.name}:${JSON.stringify(mark.attrs)}`
}

// 收集当前文本块内每种标记的连续区间（标记不跨块）。
function collectMarkRanges(state: EditorState): MarkRange[] {
  const { $from } = state.selection
  const start = $from.start()
  const end = $from.end()
  const ranges: MarkRange[] = []
  state.doc.nodesBetween(start, end, (node, pos) => {
    if (!node.isInline) return true
    for (const mark of node.marks) {
      const key = markKey(mark)
      let last: MarkRange | undefined
      for (let index = ranges.length - 1; index >= 0; index -= 1) {
        if (markKey(ranges[index].mark) === key) {
          last = ranges[index]
          break
        }
      }
      if (last && last.to === pos) last.to = pos + node.nodeSize
      else ranges.push({ mark, from: pos, to: pos + node.nodeSize })
    }
    return true
  })
  return ranges
}

function sourceElement(text: string): HTMLElement {
  const span = document.createElement('span')
  span.className = 'hypora-markdown-source'
  // 文本放在 data 属性里、用 CSS ::before 显示：不会进入 textContent，复制和统计都不受影响。
  span.dataset.source = text
  span.contentEditable = 'false'
  span.setAttribute('aria-hidden', 'true')
  return span
}

function listMarker(state: EditorState, depth: number): string {
  const list = state.selection.$from.node(depth - 1)
  const index = state.selection.$from.index(depth - 1)
  if (list.type.name === 'ordered_list') {
    const start = typeof list.attrs.order === 'number' ? list.attrs.order : 1
    return `${start + index}. `
  }
  return '- '
}

function blockPrefix(state: EditorState): { pos: number; text: string } | null {
  const { $from } = state.selection
  let quotes = 0
  let marker = ''
  let heading = ''
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const node = $from.node(depth)
    const name = node.type.name
    if (name === 'blockquote') quotes += 1
    else if (name === 'list_item' && marker === '') marker = listMarker(state, depth)
    else if (name === 'heading') heading = `${'#'.repeat(Number(node.attrs.level) || 1)} `
  }
  const text = `${'> '.repeat(quotes)}${marker}${heading}`
  if (text === '') return null
  return { pos: $from.start(), text }
}

function buildDecorations(state: EditorState): DecorationSet {
  const { from, to } = state.selection
  const decorations: Decoration[] = []
  for (const range of collectMarkRanges(state)) {
    if (range.from > to || range.to < from) continue
    const spec = MARK_DELIMITERS[range.mark.type.name]
    if (!spec) continue
    const close =
      range.mark.type.name === 'link'
        ? `](${typeof range.mark.attrs.href === 'string' ? range.mark.attrs.href : ''})`
        : spec.close
    decorations.push(Decoration.widget(range.from, () => sourceElement(spec.open), { side: -1 }))
    decorations.push(Decoration.widget(range.to, () => sourceElement(close), { side: 1 }))
  }
  const prefix = blockPrefix(state)
  if (prefix) {
    decorations.push(
      Decoration.widget(prefix.pos, () => sourceElement(prefix.text), { side: -1 }),
    )
  }
  return decorations.length > 0
    ? DecorationSet.create(state.doc, decorations)
    : DecorationSet.empty
}

export const sourceAtCursorPlugin = $prose(() => {
  // 输入法组词期间不增删装饰，避免打断组合输入；未聚焦时不显示源码。
  let composing = false
  let focused = false
  const refresh = (view: EditorView): void => {
    if (!view.isDestroyed) view.dispatch(view.state.tr.setMeta(sourceKey, true))
  }
  return new Plugin({
    key: sourceKey,
    props: {
      handleDOMEvents: {
        compositionstart: () => {
          composing = true
          return false
        },
        compositionend: () => {
          composing = false
          return false
        },
        focus: (view) => {
          focused = true
          refresh(view)
          return false
        },
        blur: (view) => {
          focused = false
          refresh(view)
          return false
        },
      },
      decorations(state) {
        if (composing || !focused) return DecorationSet.empty
        return buildDecorations(state)
      },
    },
  })
})
