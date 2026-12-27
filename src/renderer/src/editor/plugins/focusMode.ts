import { $prose } from '@milkdown/kit/utils'
import { Plugin, PluginKey } from '@milkdown/kit/prose/state'
import { Decoration, DecorationSet } from '@milkdown/kit/prose/view'
import { findTopLevelBlockRange } from '../focusBlock'

const focusKey = new PluginKey('hypora-focus-block')

export const focusBlockPlugin = $prose(
  () =>
    new Plugin({
      key: focusKey,
      props: {
        decorations(state) {
          const range = findTopLevelBlockRange(state.doc, state.selection.from)
          if (!range) return null
          return DecorationSet.create(state.doc, [
            Decoration.node(range.from, range.to, { class: 'hypora-focus-active' }),
          ])
        },
      },
    }),
)
