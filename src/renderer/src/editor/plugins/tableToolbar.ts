import { $prose } from '@milkdown/kit/utils'
import { Plugin, PluginKey, type Command } from '@milkdown/kit/prose/state'
import type { EditorView } from '@milkdown/kit/prose/view'
import {
  addColumnAfter,
  addColumnBefore,
  addRowAfter,
  addRowBefore,
  deleteColumn,
  deleteRow,
  deleteTable,
  isInTable,
  selectedRect,
  toggleHeaderRow,
} from '@milkdown/kit/prose/tables'

const toolbarKey = new PluginKey('hypora-table-toolbar')

type CellAlignment = 'left' | 'center' | 'right'

/**
 * 把当前列（或选区覆盖的列）的所有单元格设为同一对齐方式。
 * GFM 表格的对齐是按列序列化的，所以逐列设置才能写回 Markdown。
 */
const setColumnAlignment =
  (alignment: CellAlignment): Command =>
  (state, dispatch) => {
    if (!isInTable(state)) return false
    const rect = selectedRect(state)
    if (rect.map.width === 0 || rect.map.height === 0) return false
    const tr = state.tr
    for (let row = 0; row < rect.map.height; row += 1) {
      const cellPos = rect.map.positionAt(row, rect.left, rect.table)
      const cell = rect.table.nodeAt(cellPos)
      if (!cell) continue
      tr.setNodeMarkup(rect.tableStart + cellPos, undefined, { ...cell.attrs, alignment })
    }
    if (dispatch && tr.docChanged) dispatch(tr)
    return true
  }

type ToolbarAction = {
  id: string
  label: string
  title: string
  command: Command
  group: number
}

const ACTIONS: ToolbarAction[] = [
  { id: 'add-row-before', label: '↑行', title: '在上方插入行', command: addRowBefore, group: 0 },
  { id: 'add-row-after', label: '↓行', title: '在下方插入行', command: addRowAfter, group: 0 },
  {
    id: 'add-column-before',
    label: '←列',
    title: '在左侧插入列',
    command: addColumnBefore,
    group: 0,
  },
  {
    id: 'add-column-after',
    label: '→列',
    title: '在右侧插入列',
    command: addColumnAfter,
    group: 0,
  },
  { id: 'delete-row', label: '删行', title: '删除当前行', command: deleteRow, group: 1 },
  { id: 'delete-column', label: '删列', title: '删除当前列', command: deleteColumn, group: 1 },
  { id: 'delete-table', label: '删表', title: '删除表格', command: deleteTable, group: 1 },
  { id: 'toggle-header', label: '表头', title: '切换表头行', command: toggleHeaderRow, group: 1 },
  {
    id: 'align-left',
    label: '左',
    title: '整列左对齐',
    command: setColumnAlignment('left'),
    group: 2,
  },
  {
    id: 'align-center',
    label: '中',
    title: '整列居中',
    command: setColumnAlignment('center'),
    group: 2,
  },
  {
    id: 'align-right',
    label: '右',
    title: '整列右对齐',
    command: setColumnAlignment('right'),
    group: 2,
  },
]

function selectionCell(view: EditorView): HTMLElement | null {
  const { node } = view.domAtPos(view.state.selection.from)
  const element = node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement
  return (element?.closest('td, th') as HTMLElement | null) ?? null
}

function currentAlignment(view: EditorView): string | null {
  if (!isInTable(view.state)) return null
  const rect = selectedRect(view.state)
  const cell = rect.table.nodeAt(rect.map.positionAt(rect.top, rect.left, rect.table))
  const alignment = cell?.attrs.alignment
  return typeof alignment === 'string' ? alignment : null
}

function createToolbarElement(container: HTMLElement, view: EditorView): HTMLDivElement {
  const toolbar = document.createElement('div')
  toolbar.className = 'hypora-table-toolbar'
  toolbar.setAttribute('role', 'toolbar')
  toolbar.setAttribute('aria-label', '表格工具')
  toolbar.style.display = 'none'
  container.appendChild(toolbar)
  let group = -1
  for (const action of ACTIONS) {
    if (action.group !== group) {
      group = action.group
      const separator = document.createElement('span')
      separator.className = 'hypora-table-toolbar-separator'
      separator.setAttribute('aria-hidden', 'true')
      toolbar.appendChild(separator)
    }
    const button = document.createElement('button')
    button.type = 'button'
    button.dataset.action = action.id
    button.title = action.title
    button.setAttribute('aria-label', action.title)
    button.textContent = action.label
    // 按下按钮时保留编辑器选区，点击后再执行命令。
    button.addEventListener('mousedown', (event) => event.preventDefault())
    button.addEventListener('click', () => {
      action.command(view.state, view.dispatch)
      view.focus()
    })
    toolbar.appendChild(button)
  }
  return toolbar
}

export const tableToolbarPlugin = $prose(
  () =>
    new Plugin({
      key: toolbarKey,
      view: (view) => {
        const container =
          (view.dom.closest('.markdown-editor') as HTMLElement | null) ??
          view.dom.parentElement ??
          view.dom
        const toolbar = createToolbarElement(container, view)
        const position = (): void => {
          const cell = selectionCell(view)
          const table = cell?.closest('table') ?? null
          if (!isInTable(view.state) || !cell || !table) {
            toolbar.style.display = 'none'
            return
          }
          toolbar.style.display = 'flex'
          const containerRect = container.getBoundingClientRect()
          const tableRect = table.getBoundingClientRect()
          const height = toolbar.offsetHeight || 32
          let top = tableRect.top - containerRect.top - height - 6
          if (top < 0) top = tableRect.bottom - containerRect.top + 6
          toolbar.style.top = `${Math.max(0, Math.round(top))}px`
          toolbar.style.left = `${Math.max(0, Math.round(tableRect.left - containerRect.left))}px`
          const alignment = currentAlignment(view)
          for (const button of Array.from(toolbar.querySelectorAll('button'))) {
            const id = button.dataset.action ?? ''
            if (!id.startsWith('align-')) continue
            const active = id === `align-${alignment ?? ''}`
            button.classList.toggle('active', active)
            button.setAttribute('aria-pressed', String(active))
          }
        }
        const onResize = (): void => position()
        window.addEventListener('resize', onResize)
        position()
        return {
          update: () => position(),
          destroy: () => {
            window.removeEventListener('resize', onResize)
            toolbar.remove()
          },
        }
      },
    }),
)
