import { setBlockType, wrapIn } from '@milkdown/kit/prose/commands'
import { wrapInList } from '@milkdown/kit/prose/schema-list'
import { TextSelection, type Command, type Transaction } from '@milkdown/kit/prose/state'

export type InsertBlockKind =
  | 'paragraph'
  | 'heading1'
  | 'heading2'
  | 'heading3'
  | 'heading4'
  | 'heading5'
  | 'heading6'
  | 'codeBlock'
  | 'blockquote'
  | 'bulletList'
  | 'orderedList'
  | 'taskList'
  | 'mathBlock'
  | 'details'
  | 'hr'

// 在光标所在顶层块之后插入一个新块，并把光标放到新块里。
function insertAfterBlock(state: Parameters<Command>[0], create: () => import('@milkdown/kit/prose/model').Node): Transaction | null {
  const { $from } = state.selection
  const pos = $from.after(1)
  const node = create()
  const tr = state.tr.insert(pos, node)
  tr.setSelection(TextSelection.near(tr.doc.resolve(pos + 1)))
  return tr.scrollIntoView()
}

const HEADING_LEVELS: Partial<Record<InsertBlockKind, number>> = {
  heading1: 1,
  heading2: 2,
  heading3: 3,
  heading4: 4,
  heading5: 5,
  heading6: 6,
}

export const insertBlockCommand =
  (kind: InsertBlockKind): Command =>
  (state, dispatch) => {
    const { schema } = state
    const headingLevel = HEADING_LEVELS[kind]
    if (headingLevel !== undefined) {
      return setBlockType(schema.nodes.heading, { level: headingLevel })(state, dispatch)
    }
    switch (kind) {
      case 'paragraph': {
        const tr = insertAfterBlock(state, () => schema.nodes.paragraph.create())
        if (tr && dispatch) dispatch(tr)
        return tr !== null
      }
      case 'codeBlock': {
        const { $from } = state.selection
        if (
          $from.depth === 1 &&
          $from.parent.type === schema.nodes.paragraph &&
          $from.parent.content.size === 0
        ) {
          return setBlockType(schema.nodes.code_block)(state, dispatch)
        }
        const tr = insertAfterBlock(state, () => schema.nodes.code_block.create())
        if (tr && dispatch) dispatch(tr)
        return tr !== null
      }
      case 'blockquote':
        return wrapIn(schema.nodes.blockquote)(state, dispatch)
      case 'bulletList':
        return wrapInList(schema.nodes.bullet_list)(state, dispatch)
      case 'orderedList':
        return wrapInList(schema.nodes.ordered_list)(state, dispatch)
      case 'taskList': {
        let wrapped: Transaction | undefined
        const ok = wrapInList(schema.nodes.bullet_list)(state, (tr) => {
          wrapped = tr
        })
        if (!ok || wrapped === undefined) return false
        const tr: Transaction = wrapped
        // 把刚包出来的列表项标记为任务项（checked=false）。
        const { $from } = tr.selection
        for (let depth = $from.depth; depth > 0; depth -= 1) {
          const node = $from.node(depth)
          if (node.type.name !== 'list_item') continue
          tr.setNodeMarkup($from.before(depth), undefined, { ...node.attrs, checked: false })
          break
        }
        if (dispatch) dispatch(tr)
        return true
      }
      case 'mathBlock': {
        const tr = insertAfterBlock(state, () => schema.nodes.math_block.create({ value: '' }))
        if (tr && dispatch) dispatch(tr)
        return tr !== null
      }
      case 'details': {
        const summaryType = schema.nodes.html_summary
        const detailsType = schema.nodes.html_details
        const paragraphType = schema.nodes.paragraph
        if (!summaryType || !detailsType || !paragraphType) return false
        const summary = summaryType.create(null, schema.text('折叠标题'))
        const body = paragraphType.create()
        const node = detailsType.create(null, [summary, body])
        const { $from } = state.selection
        const insertPos = $from.after(1)
        const tr = state.tr.insert(insertPos, node)
        const bodyTextPos = insertPos + 1 + summary.nodeSize + 1
        tr.setSelection(TextSelection.create(tr.doc, bodyTextPos))
        tr.scrollIntoView()
        if (dispatch) dispatch(tr)
        return true
      }
      case 'hr': {
        const tr = insertAfterBlock(state, () => schema.nodes.hr.create())
        if (tr && dispatch) dispatch(tr)
        return tr !== null
      }
      default:
        return false
    }
  }
