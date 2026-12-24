import { $prose } from '@milkdown/kit/utils'
import { columnResizing } from '@milkdown/kit/prose/tables'
import { GapCursor } from '@milkdown/kit/prose/gapcursor'
import { keymap } from '@milkdown/kit/prose/keymap'
import type { Node as ProseNode } from '@milkdown/kit/prose/model'
import { TextSelection, type Command } from '@milkdown/kit/prose/state'

export const TABLE_CELL_MIN_WIDTH = 40
export const TABLE_DEFAULT_CELL_MIN_WIDTH = 80

export const tableResizePlugin = $prose(() =>
  columnResizing({
    cellMinWidth: TABLE_CELL_MIN_WIDTH,
    defaultCellMinWidth: TABLE_DEFAULT_CELL_MIN_WIDTH,
  }),
)

// Mirrors ProseMirror's gap-cursor validity check at the document edges without
// relying on its internal GapCursor.valid helper.
function edgeAllowsGapCursor(doc: ProseNode, direction: 1 | -1): boolean {
  const edgeIndex = direction > 0 ? doc.childCount : 0
  if (!doc.contentMatchAt(edgeIndex).defaultType?.isTextblock) return false
  let node: ProseNode | null = direction > 0 ? doc.lastChild : doc.firstChild
  while (node) {
    if (node.isAtom || node.type.spec.isolating || node.type.spec.createGapCursor) return true
    if (node.inlineContent) return false
    if (node.childCount === 0) return true
    node = direction > 0 ? node.lastChild : node.firstChild
  }
  return false
}

function moveToDocumentEdge(direction: 1 | -1): Command {
  return (state, dispatch) => {
    const { doc } = state
    const $pos = doc.resolve(direction > 0 ? doc.content.size : 0)
    const selection = edgeAllowsGapCursor(doc, direction)
      ? new GapCursor($pos)
      : direction > 0
        ? TextSelection.atEnd(doc)
        : TextSelection.atStart(doc)
    if (dispatch) dispatch(state.tr.setSelection(selection).scrollIntoView())
    return true
  }
}

// TableView wraps tables in `.tableWrapper`, which Chromium may target with
// native Ctrl+End/Ctrl+Home when a table sits at the document edge. Text typed
// there lands outside the table's contentDOM and can be discarded, so handle
// both shortcuts explicitly and use the existing gap cursor at isolated edges.
export const documentEdgeKeymapPlugin = $prose(() =>
  keymap({
    'Mod-End': moveToDocumentEdge(1),
    'Mod-Home': moveToDocumentEdge(-1),
  }),
)
