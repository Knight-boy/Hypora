import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'
import { defaultValueCtx, editorViewCtx, Editor, EditorStatus, rootCtx } from '@milkdown/kit/core'
import { commonmark } from '@milkdown/kit/preset/commonmark'
import { addRowWithAlignment, gfm, insertTableCommand } from '@milkdown/kit/preset/gfm'
import { history } from '@milkdown/kit/plugin/history'
import { cursor } from '@milkdown/kit/plugin/cursor'
import { listener, listenerCtx } from '@milkdown/kit/plugin/listener'
import { $prose, $useKeymap, callCommand, getMarkdown } from '@milkdown/kit/utils'
import { Plugin, PluginKey, TextSelection, type Transaction } from '@milkdown/kit/prose/state'
import { Decoration, DecorationSet } from '@milkdown/kit/prose/view'
import { addColumn, isInTable, selectedRect, TableMap } from '@milkdown/kit/prose/tables'
import '@milkdown/kit/prose/view/style/prosemirror.css'
import '@milkdown/kit/prose/tables/style/tables.css'
import '@milkdown/kit/prose/gapcursor/style/gapcursor.css'
import './index.css'

export type MarkdownEditorHandle = { getMarkdown(): string; insertTable(): void }
export type MarkdownEditorProps = {
  markdown: string // 初始内容
  onChange: () => void // 用户的编辑导致内容变化时调用
}

const placeholderKey = new PluginKey('hypora-placeholder')

function createPlaceholderPlugin() {
  return $prose(
    () =>
      new Plugin({
        key: placeholderKey,
        props: {
          decorations(state) {
            if (state.doc.childCount !== 1) return null
            const first = state.doc.firstChild
            if (!first || first.type.name !== 'paragraph' || first.content.size > 0) return null
            return DecorationSet.create(state.doc, [
              Decoration.node(0, first.nodeSize, {
                class: 'hypora-placeholder',
                'data-placeholder': '开始输入 Markdown…',
              }),
            ])
          },
        },
      }),
  )
}

function placeCaretInCell(tr: Transaction, tableStart: number, cellPos: number): void {
  tr.setSelection(TextSelection.near(tr.doc.resolve(tableStart + cellPos + 2), 1)).scrollIntoView()
}

function createTableKeymap() {
  return $useKeymap('hyporaTableKeymap', {
    AddRowOnEnter: {
      priority: 100,
      shortcuts: 'Enter',
      command: (ctx) => (state, dispatch) => {
        if (!isInTable(state)) return false
        const rect = selectedRect(state)
        // 只在表格末行接管 Enter：新增一行并把光标放到新行第一格
        if (rect.bottom < rect.map.height) return false
        if (!dispatch) return true
        const newRowIndex = rect.map.height
        const tr = addRowWithAlignment(ctx, state.tr, rect, newRowIndex)
        // rect.tableStart 是表格内容的起始位置，表格节点本身在 tableStart - 1
        const nextTable = tr.doc.nodeAt(rect.tableStart - 1)
        if (!nextTable) return false
        const nextMap = TableMap.get(nextTable)
        placeCaretInCell(tr, rect.tableStart, nextMap.positionAt(newRowIndex, 0, nextTable))
        dispatch(tr)
        return true
      },
    },
    AddColumnOnTab: {
      priority: 101,
      shortcuts: 'Tab',
      command: () => (state, dispatch) => {
        if (!isInTable(state)) return false
        const rect = selectedRect(state)
        // 只在最后一行的最后一格接管 Tab：追加一列并把光标放到该行的新单元格
        if (rect.bottom < rect.map.height || rect.right < rect.map.width) return false
        if (!dispatch) return true
        const newColIndex = rect.map.width
        const tr = addColumn(state.tr, rect, newColIndex)
        const nextTable = tr.doc.nodeAt(rect.tableStart - 1)
        if (!nextTable) return false
        const nextMap = TableMap.get(nextTable)
        // addColumn 新建的单元格使用默认对齐，这里沿用左侧列的对齐方式
        for (let row = 0; row < nextMap.height; row++) {
          const prevCell = nextTable.nodeAt(nextMap.positionAt(row, newColIndex - 1, nextTable))
          const newCellPos = nextMap.positionAt(row, newColIndex, nextTable)
          const newCell = nextTable.nodeAt(newCellPos)
          if (!newCell) continue
          tr.setNodeMarkup(rect.tableStart + newCellPos, null, {
            ...newCell.attrs,
            alignment: prevCell ? prevCell.attrs.alignment : newCell.attrs.alignment,
          })
        }
        placeCaretInCell(tr, rect.tableStart, nextMap.positionAt(rect.top, newColIndex, nextTable))
        dispatch(tr)
        return true
      },
    },
  })
}

export const MarkdownEditor = forwardRef<MarkdownEditorHandle, MarkdownEditorProps>(
  function MarkdownEditor({ markdown, onChange }, ref) {
    const rootRef = useRef<HTMLDivElement>(null)
    const initialMarkdownRef = useRef(markdown)
    const onChangeRef = useRef(onChange)
    const editorRef = useRef<Editor | null>(null)

    onChangeRef.current = onChange

    useImperativeHandle(
      ref,
      () => ({
        getMarkdown: () => {
          const editor = editorRef.current
          if (!editor || editor.status !== EditorStatus.Created) return initialMarkdownRef.current
          return editor.action(getMarkdown())
        },
        insertTable: () => {
          const editor = editorRef.current
          if (!editor || editor.status !== EditorStatus.Created) return
          editor.action((ctx) => {
            if (callCommand(insertTableCommand.key, { row: 3, col: 3 })(ctx)) {
              ctx.get(editorViewCtx).focus()
            }
          })
        },
      }),
      [],
    )

    useEffect(() => {
      const root = rootRef.current
      if (!root) return
      let disposed = false

      const editor = Editor.make()
        .config((ctx) => {
          ctx.set(rootCtx, root)
          ctx.set(defaultValueCtx, initialMarkdownRef.current)
        })
        .use(commonmark)
        .use(gfm)
        .use(history)
        .use(cursor)
        .use(listener)
        .use(createPlaceholderPlugin())
        .use(createTableKeymap())

      editorRef.current = editor

      void editor
        .create()
        .then(() => {
          if (disposed) {
            void editor.destroy()
            return
          }
          // listener 插件在初始化时读取监听器，创建完成后再注册回调
          editor.action((ctx) => {
            ctx.get(listenerCtx).markdownUpdated((_ctx, nextMarkdown, prevMarkdown) => {
              if (nextMarkdown !== prevMarkdown) onChangeRef.current()
            })
          })
        })
        .catch((error) => {
          if (!disposed) console.error('[MarkdownEditor] 创建编辑器失败', error)
        })

      return () => {
        disposed = true
        if (editorRef.current === editor) editorRef.current = null
        void editor.destroy().catch((error) => {
          console.error('[MarkdownEditor] 销毁编辑器失败', error)
        })
      }
    }, [])

    return <div ref={rootRef} className="markdown-editor" />
  },
)
