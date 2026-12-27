import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef } from 'react'
import {
  defaultValueCtx,
  documentSerializerCtx,
  editorViewCtx,
  Editor,
  EditorStatus,
  rootCtx,
} from '@milkdown/kit/core'
import { commonmark, imageSchema } from '@milkdown/kit/preset/commonmark'
import { addRowWithAlignment, exitTable, gfm, insertTableCommand, taskCheckboxPlugin } from '@milkdown/kit/preset/gfm'
import { history } from '@milkdown/kit/plugin/history'
import { cursor } from '@milkdown/kit/plugin/cursor'
import { listener, listenerCtx } from '@milkdown/kit/plugin/listener'
import { clipboard } from '@milkdown/kit/plugin/clipboard'
import { $prose, $remark, $useKeymap, $view, callCommand, getMarkdown } from '@milkdown/kit/utils'
import { Plugin, PluginKey, TextSelection, type Transaction } from '@milkdown/kit/prose/state'
import { Decoration, DecorationSet } from '@milkdown/kit/prose/view'
import { addColumn, isInTable, selectedRect, TableMap } from '@milkdown/kit/prose/tables'
import {
  imageExtensionFromMime,
  normalizeImageExtension,
  rewritePendingImageSrc,
} from '../../../shared/images'
import { joinFrontMatter, splitFrontMatter } from '../frontMatter'
import { classifyLink, type LinkTarget } from '../../../shared/links'
import { imageDisplayFor } from './imageDisplay'
import { clampEditorSelection, type EditorSelection } from './selection'
import { selectionStats, type SelectionStats } from '../stats'
import { expandMergedTables } from './tables'
import {
  createEditorRuntime,
  stashEditorInstance,
  takeEditorInstance,
  type EditorRuntime,
} from './editorInstances'
import { remarkCjkFriendly } from './remark/cjkFriendly'
import { highlightInputRule, highlightSchema, remarkHighlightPlugin } from './plugins/highlight'
import {
  createMathNodeViews,
  latexBlockCloseInputRule,
  latexBlockInputRule,
  latexInlineInputRule,
  mathBlockCloseInputRule,
  mathBlockInputRule,
  mathBlockSchema,
  mathInlineInputRule,
  mathInlineSchema,
  mathPastePlugin,
  remarkMathPlugin,
} from './plugins/math'
import { createCodeBlockPlugins } from './plugins/codeBlock'
import { htmlDetailsSchema, htmlSummarySchema, remarkDetailsPlugin } from './plugins/details'
import { createFootnotePlugins } from './plugins/footnotes'
import { htmlBrSchema, htmlTagMarks, remarkInlineHtmlPlugin } from './plugins/htmlTags'
import { imageInputRule } from './plugins/image'
import { pasteTablePlugin } from './plugins/pasteTables'
import { insertBlockCommand, type InsertBlockKind } from './insertBlock'
import { insertFootnoteCommand, insertInlineMathCommand } from './insertInline'
import {
  clearFormatCommand,
  setLinkCommand,
  toggleFormatCommand,
  type FormatKind,
} from './format'
import {
  clearFind,
  createFindPlugin,
  EMPTY_FIND_STATUS,
  replaceAllMatches,
  replaceCurrentMatch,
  setFindQuery,
  stepFind,
  type FindStatus,
} from './find/plugin'
import {
  createRawHtmlNodeViews,
  htmlBlockSchema,
  htmlInlineElementSchema,
  remarkRawHtmlPlugin,
} from './plugins/rawHtml'
import { documentEdgeKeymapPlugin, tableResizePlugin } from './plugins/tableResize'
import { tableToolbarPlugin } from './plugins/tableToolbar'
import { sourceAtCursorPlugin } from './plugins/sourceAtCursor'
import { focusBlockPlugin } from './plugins/focusMode'
import { centerCaretInScrollContainer, createTypewriterPlugin } from './plugins/typewriter'
import '@milkdown/kit/prose/view/style/prosemirror.css'
import '@milkdown/kit/prose/tables/style/tables.css'
import '@milkdown/kit/prose/gapcursor/style/gapcursor.css'
import './index.css'

export const TABLE_DEFAULT_ROWS = 3
export const TABLE_DEFAULT_COLS = 3
export const TABLE_ROW_MIN = 1
export const TABLE_ROW_MAX = 50
export const TABLE_COL_MIN = 1
export const TABLE_COL_MAX = 50

export function clampTableSize(value: number | undefined, min: number, max: number): number {
  if (value === undefined || !Number.isFinite(value)) {
    return Math.min(max, Math.max(min, TABLE_DEFAULT_ROWS))
  }
  return Math.min(max, Math.max(min, Math.trunc(value)))
}

export type MarkdownEditorHandle = {
  getMarkdown(): string
  insertTable(row?: number, col?: number): void
  insertBlock(kind: InsertBlockKind): void
  insertInlineMath(): void
  insertFootnote(): void
  toggleFormat(kind: FormatKind): void
  clearFormat(): void
  applyLink(href: string, text?: string): void
  insertImage(relativePath: string, alt?: string): void
  rewritePendingImageRefs(fileNames: ReadonlySet<string>): void
  scrollToHeading(level: number, text: string, index: number): void
  getScrollTop(): number
  getSelection(): EditorSelection | null
  setFindQuery(query: string, caseSensitive: boolean): FindStatus
  stepFind(direction: 'next' | 'prev'): FindStatus
  clearFind(): void
  focus(): void
  replaceCurrentMatch(replacement: string): FindStatus
  replaceAllMatches(replacement: string): FindStatus
}
export type MarkdownEditorProps = {
  tabId: string // 所在标签，用于复用编辑器实例
  editorKey: number // 标签的编辑器版本；内容被替换时会变化
  markdown: string // 初始内容
  documentPath: string | null // 当前文档路径；未命名文档为 null
  initialScrollTop?: number // 重新挂载时恢复的滚动位置
  initialSelection?: EditorSelection | null // 重新挂载时恢复的正文选区
  initialFocus?: boolean // 切换/关闭/退出源码模式后把焦点放回编辑器
  typewriterMode?: boolean // 打字机模式：输入或移动光标时把光标行滚动到视口中部
  onChange: () => void // 用户的编辑导致内容变化时调用
  onOpenLink: (target: LinkTarget) => void
  onFindStatusChange?: (status: FindStatus) => void
  onSelectionStatsChange?: (stats: SelectionStats) => void
}

const placeholderKey = new PluginKey('hypora-placeholder')
const selectionStatsKey = new PluginKey('hypora-selection-stats')

function createSelectionStatsPlugin(onChange: (stats: SelectionStats) => void) {
  return $prose(
    () =>
      new Plugin({
        key: selectionStatsKey,
        view: (view) => {
          let lastFrom = -1
          let lastTo = -1
          let lastDoc: unknown = null
          const report = (): void => {
            const { from, to } = view.state.selection
            if (from === lastFrom && to === lastTo && view.state.doc === lastDoc) return
            lastFrom = from
            lastTo = to
            lastDoc = view.state.doc
            const prefix = view.state.doc.textBetween(0, from, '\n', ' ')
            const selected = from === to ? '' : view.state.doc.textBetween(from, to, '\n', ' ')
            onChange(selectionStats(prefix, selected))
          }
          report()
          return { update: () => report() }
        },
      }),
  )
}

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

type ImageViewContext = {
  getDocumentPath: () => string | null
  getPendingAssetsDir: () => string | null
  refreshers: Set<() => void>
}

function createImageViewPlugin(context: ImageViewContext) {
  return $view(imageSchema.node, () => (node) => {
    const dom = document.createElement('span')
    dom.className = 'hypora-image-node'
    dom.contentEditable = 'false'

    const render = (current: typeof node): void => {
      const src = typeof current.attrs.src === 'string' ? current.attrs.src : ''
      const alt = typeof current.attrs.alt === 'string' ? current.attrs.alt : ''
      const title = typeof current.attrs.title === 'string' ? current.attrs.title : ''
      const display = imageDisplayFor(src, context.getDocumentPath(), context.getPendingAssetsDir())
      if (display.kind === 'image') {
        dom.classList.remove('hypora-image-placeholder')
        const img = document.createElement('img')
        img.src = display.url
        img.alt = alt
        if (title !== '') img.title = title
        dom.replaceChildren(img)
        dom.title = alt
      } else {
        dom.classList.add('hypora-image-placeholder')
        dom.replaceChildren(document.createTextNode(display.text))
        dom.title = display.text
      }
    }

    let currentNode = node
    render(currentNode)
    const refresh = (): void => render(currentNode)
    context.refreshers.add(refresh)

    return {
      dom,
      update: (updatedNode) => {
        if (updatedNode.type !== currentNode.type) return false
        currentNode = updatedNode
        render(currentNode)
        return true
      },
      selectNode: () => {
        dom.classList.add('selected')
      },
      deselectNode: () => {
        dom.classList.remove('selected')
      },
      ignoreMutation: () => true,
      destroy: () => {
        context.refreshers.delete(refresh)
      },
    }
  })
}

function extensionOfPath(filePath: string): string | null {
  const lastSeparator = Math.max(filePath.lastIndexOf('\\'), filePath.lastIndexOf('/'))
  const name = filePath.slice(lastSeparator + 1)
  const dot = name.lastIndexOf('.')
  if (dot < 0) return null
  return normalizeImageExtension(name.slice(dot + 1))
}

function imageExtensionForFile(file: File): string {
  const fromName = extensionOfPath(file.name)
  if (fromName !== null) return fromName
  return imageExtensionFromMime(file.type) ?? 'png'
}

function isImageFile(file: File): boolean {
  return file.type.startsWith('image/') || extensionOfPath(file.name) !== null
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
        // 在任意表格行按 Enter：在当前行下方新增一行并把光标放到新行第一格
        if (!dispatch) return true
        const newRowIndex = rect.bottom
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
    ExitTableOnCtrlEnter: {
      priority: 100,
      shortcuts: 'Mod-Enter',
      command: (ctx) => () => callCommand(exitTable.key)(ctx),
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

function buildEditor(root: HTMLDivElement, runtime: EditorRuntime, initialBody: string): Editor {
  const mediaContext = {
    getDocumentPath: () => runtime.documentPathRef.current,
    getPendingAssetsDir: () => window.hypora.pendingAssetsDir,
    refreshers: runtime.imageRefreshers,
  }
  return Editor.make()
    .config((ctx) => {
      ctx.set(rootCtx, root)
      ctx.set(defaultValueCtx, initialBody)
    })
    .use(commonmark)
    .use(gfm)
    .use(taskCheckboxPlugin)
    .use($remark('remarkCjkFriendly', () => remarkCjkFriendly))
    .use(imageInputRule)
    .use(remarkMathPlugin)
    .use(mathInlineSchema)
    .use(mathBlockSchema)
    .use(mathInlineInputRule)
    .use(latexInlineInputRule)
    .use(mathBlockInputRule)
    .use(latexBlockInputRule)
    .use(mathBlockCloseInputRule)
    .use(latexBlockCloseInputRule)
    .use(mathPastePlugin)
    .use(createMathNodeViews())
    .use(clipboard)
    .use(pasteTablePlugin)
    .use(highlightSchema)
    .use(highlightInputRule)
    .use(remarkHighlightPlugin)
    .use(htmlTagMarks)
    .use(htmlBrSchema)
    .use(remarkInlineHtmlPlugin)
    .use(htmlSummarySchema)
    .use(htmlDetailsSchema)
    .use(remarkDetailsPlugin)
    .use(remarkRawHtmlPlugin)
    .use(htmlBlockSchema)
    .use(htmlInlineElementSchema)
    .use(createRawHtmlNodeViews(mediaContext))
    .use(createFootnotePlugins({ refreshers: runtime.footnoteRefreshers }))
    .use(
      createCodeBlockPlugins({
        refreshers: runtime.codeBlockRefreshers,
        diagramResetters: runtime.diagramResetters,
      }),
    )
    .use(history)
    .use(cursor)
    .use(listener)
    .use(createPlaceholderPlugin())
    .use(createSelectionStatsPlugin((stats) => runtime.callbacks.onSelectionStatsChange?.(stats)))
    .use(createFindPlugin((status) => runtime.callbacks.onFindStatusChange?.(status)))
    .use(createTableKeymap())
    .use(tableResizePlugin)
    .use(documentEdgeKeymapPlugin)
    .use(tableToolbarPlugin)
    .use(sourceAtCursorPlugin)
    .use(focusBlockPlugin)
    .use(createTypewriterPlugin(() => runtime.typewriterMode))
    .use(createImageViewPlugin(mediaContext))
}

export const MarkdownEditor = forwardRef<MarkdownEditorHandle, MarkdownEditorProps>(
  function MarkdownEditor(
    {
      tabId,
      editorKey,
      markdown,
      documentPath,
      initialScrollTop = 0,
      initialSelection = null,
      initialFocus = false,
      typewriterMode = false,
      onChange,
      onOpenLink,
      onFindStatusChange,
      onSelectionStatsChange,
    },
    ref,
  ) {
    const rootRef = useRef<HTMLDivElement>(null)
    const scrollRef = useRef<HTMLDivElement>(null)
    const initialScrollTopRef = useRef(initialScrollTop)
    const initialSelectionRef = useRef<EditorSelection | null>(initialSelection)
    const initialFocusRef = useRef(initialFocus)
    const initialSplit = useRef(splitFrontMatter(markdown)).current
    const initialBodyRef = useRef(initialSplit.body)
    const frontMatterRef = useRef(initialSplit.frontMatter)
    const onChangeRef = useRef(onChange)
    const onOpenLinkRef = useRef(onOpenLink)
    const runtimeRef = useRef<EditorRuntime | null>(null)
    const activeRuntime = runtimeRef.current
    if (activeRuntime !== null) {
      activeRuntime.callbacks.onChange = onChange
      activeRuntime.callbacks.onFindStatusChange = onFindStatusChange
      activeRuntime.callbacks.onSelectionStatsChange = onSelectionStatsChange
      activeRuntime.documentPathRef.current = documentPath
      activeRuntime.typewriterMode = typewriterMode
    }
    const editorRef = useRef<Editor | null>(null)
    const documentPathRef = useRef(documentPath)
    const pendingFindRef = useRef<{ query: string; caseSensitive: boolean } | null>(null)

    onChangeRef.current = onChange
    onOpenLinkRef.current = onOpenLink
    documentPathRef.current = documentPath

    useEffect(() => {
      const runtime = runtimeRef.current
      if (runtime === null) return
      runtime.documentPathRef.current = documentPath
      for (const refresh of runtime.imageRefreshers) refresh()
    }, [documentPath])

    const insertImageAtCaret = useCallback((relativePath: string, alt = ''): void => {
      const editor = editorRef.current
      if (!editor || editor.status !== EditorStatus.Created) return
      let inserted = false
      editor.action((ctx) => {
        const view = ctx.get(editorViewCtx)
        const imageType = view.state.schema.nodes.image
        if (!imageType) return
        const node = imageType.create({ src: relativePath, alt, title: '' })
        const tr = view.state.tr.replaceSelectionWith(node).scrollIntoView()
        view.dispatch(tr)
        view.focus()
        inserted = true
      })
      if (inserted) onChangeRef.current()
    }, [])

    useImperativeHandle(
      ref,
      () => ({
        getMarkdown: () => {
          const editor = editorRef.current
          if (!editor || editor.status !== EditorStatus.Created) {
            return joinFrontMatter(frontMatterRef.current, initialBodyRef.current)
          }
          return joinFrontMatter(frontMatterRef.current, editor.action(getMarkdown()))
        },
        insertTable: (row?: number, col?: number) => {
          const editor = editorRef.current
          if (!editor || editor.status !== EditorStatus.Created) return
          const rows = clampTableSize(row, TABLE_ROW_MIN, TABLE_ROW_MAX)
          const cols = clampTableSize(col, TABLE_COL_MIN, TABLE_COL_MAX)
          editor.action((ctx) => {
            if (callCommand(insertTableCommand.key, { row: rows, col: cols })(ctx)) {
              ctx.get(editorViewCtx).focus()
            }
          })
        },
        insertBlock: (kind: InsertBlockKind) => {
          const editor = editorRef.current
          if (!editor || editor.status !== EditorStatus.Created) return
          editor.action((ctx) => {
            const view = ctx.get(editorViewCtx)
            if (insertBlockCommand(kind)(view.state, view.dispatch)) view.focus()
          })
        },
        insertInlineMath: () => {
          const editor = editorRef.current
          if (!editor || editor.status !== EditorStatus.Created) return
          editor.action((ctx) => {
            const view = ctx.get(editorViewCtx)
            if (insertInlineMathCommand()(view.state, view.dispatch)) view.focus()
          })
        },
        insertFootnote: () => {
          const editor = editorRef.current
          if (!editor || editor.status !== EditorStatus.Created) return
          editor.action((ctx) => {
            const view = ctx.get(editorViewCtx)
            if (insertFootnoteCommand()(view.state, view.dispatch)) view.focus()
          })
        },
        toggleFormat: (kind: FormatKind) => {
          const editor = editorRef.current
          if (!editor || editor.status !== EditorStatus.Created) return
          editor.action((ctx) => {
            const view = ctx.get(editorViewCtx)
            if (toggleFormatCommand(kind)(view.state, view.dispatch)) view.focus()
          })
        },
        clearFormat: () => {
          const editor = editorRef.current
          if (!editor || editor.status !== EditorStatus.Created) return
          editor.action((ctx) => {
            const view = ctx.get(editorViewCtx)
            if (clearFormatCommand()(view.state, view.dispatch)) view.focus()
          })
        },
        applyLink: (href: string, text?: string) => {
          const editor = editorRef.current
          if (!editor || editor.status !== EditorStatus.Created) return
          editor.action((ctx) => {
            const view = ctx.get(editorViewCtx)
            if (setLinkCommand(href, text)(view.state, view.dispatch)) view.focus()
          })
        },
        insertImage: (relativePath: string, alt = '') => insertImageAtCaret(relativePath, alt),
        rewritePendingImageRefs: (fileNames: ReadonlySet<string>) => {
          const editor = editorRef.current
          if (!editor || editor.status !== EditorStatus.Created) return
          editor.action((ctx) => {
            const view = ctx.get(editorViewCtx)
            const tr = view.state.tr
            let changed = false
            view.state.doc.descendants((node, pos) => {
              if (node.type.name !== 'image') return
              const src = node.attrs.src
              if (typeof src !== 'string') return
              const nextSrc = rewritePendingImageSrc(src, fileNames)
              if (nextSrc === src) return
              tr.setNodeMarkup(pos, undefined, { ...node.attrs, src: nextSrc })
              changed = true
            })
            if (changed) {
              // 引用改写是保存流程的一部分，不应进入撤销历史，否则 Ctrl+Z 会把已迁移的图片退回待处理路径。
              tr.setMeta('addToHistory', false)
              view.dispatch(tr)
            }
          })
        },
        scrollToHeading: (level: number, text: string, index: number) => {
          const editor = editorRef.current
          if (!editor || editor.status !== EditorStatus.Created) return
          editor.action((ctx) => {
            const view = ctx.get(editorViewCtx)
            const headingType = view.state.schema.nodes.heading
            if (!headingType) return
            const match = { ordinalPos: null as number | null, textPos: null as number | null }
            let textCount = 0
            let levelCount = 0
            view.state.doc.descendants((node, pos) => {
              if (node.type !== headingType) return true
              if (Number(node.attrs.level) !== level) return true
              // 同级别出现顺序是主定位依据：即使原文含 **粗体**、`代码` 等行内标记也能命中。
              if (levelCount === index) match.ordinalPos = pos
              levelCount += 1
              // 精确文本仅作次级匹配，用于大纲与文档节点暂时不一致时的兜底。
              if (node.textContent === text) {
                if (textCount === index) match.textPos = pos
                textCount += 1
              }
              return false
            })
            const targetPos = match.ordinalPos ?? match.textPos
            if (targetPos === null) return
            const dom = view.nodeDOM(targetPos)
            if (dom instanceof HTMLElement) dom.scrollIntoView({ block: 'start' })
          })
        },
        getScrollTop: () => scrollRef.current?.scrollTop ?? 0,
        getSelection: (): EditorSelection | null => {
          const editor = editorRef.current
          if (!editor || editor.status !== EditorStatus.Created) return null
          let selection: EditorSelection | null = null
          editor.action((ctx) => {
            const current = ctx.get(editorViewCtx).state.selection
            selection = { anchor: current.anchor, head: current.head }
          })
          return selection
        },
        setFindQuery: (query: string, caseSensitive: boolean): FindStatus => {
          pendingFindRef.current = query.length > 0 ? { query, caseSensitive } : null
          const editor = editorRef.current
          if (!editor || editor.status !== EditorStatus.Created) return { ...EMPTY_FIND_STATUS }
          let status: FindStatus = { ...EMPTY_FIND_STATUS }
          editor.action((ctx) => {
            status = setFindQuery(ctx.get(editorViewCtx), query, caseSensitive)
          })
          return status
        },
        stepFind: (direction: 'next' | 'prev'): FindStatus => {
          const editor = editorRef.current
          if (!editor || editor.status !== EditorStatus.Created) return { ...EMPTY_FIND_STATUS }
          let status: FindStatus = { ...EMPTY_FIND_STATUS }
          editor.action((ctx) => {
            status = stepFind(ctx.get(editorViewCtx), direction)
          })
          return status
        },
        clearFind: () => {
          pendingFindRef.current = null
          const editor = editorRef.current
          if (!editor || editor.status !== EditorStatus.Created) return
          editor.action((ctx) => {
            clearFind(ctx.get(editorViewCtx))
          })
        },
        focus: () => {
          const editor = editorRef.current
          if (!editor || editor.status !== EditorStatus.Created) return
          editor.action((ctx) => {
            ctx.get(editorViewCtx).focus()
          })
        },
        replaceCurrentMatch: (replacement: string): FindStatus => {
          const editor = editorRef.current
          if (!editor || editor.status !== EditorStatus.Created) return { ...EMPTY_FIND_STATUS }
          let status: FindStatus = { ...EMPTY_FIND_STATUS }
          editor.action((ctx) => {
            status = replaceCurrentMatch(ctx.get(editorViewCtx), replacement)
          })
          return status
        },
        replaceAllMatches: (replacement: string): FindStatus => {
          const editor = editorRef.current
          if (!editor || editor.status !== EditorStatus.Created) return { ...EMPTY_FIND_STATUS }
          let status: FindStatus = { ...EMPTY_FIND_STATUS }
          editor.action((ctx) => {
            status = replaceAllMatches(ctx.get(editorViewCtx), replacement)
          })
          return status
        },
      }),
      [insertImageAtCaret],
    )

    useEffect(() => {
      const root = rootRef.current
      if (!root) return
      let disposed = false

      const candidate = takeEditorInstance(
        tabId,
        (item) => item.editorKey === editorKey && item.bodyMarkdown === initialBodyRef.current,
      )
      const reusable = candidate !== undefined

      let editor: Editor
      let runtime: EditorRuntime
      if (reusable && candidate !== undefined) {
        editor = candidate.editor
        runtime = candidate.runtime
        // 把上次摘下的编辑器 DOM 放回新容器。
        for (const node of candidate.nodes) root.appendChild(node)
        candidate.nodes = []
      } else {
        runtime = createEditorRuntime(documentPath)
        editor = buildEditor(root, runtime, initialBodyRef.current)
      }

      runtimeRef.current = runtime
      runtime.callbacks.onChange = onChange
      runtime.callbacks.onFindStatusChange = onFindStatusChange
      runtime.callbacks.onSelectionStatsChange = onSelectionStatsChange
      runtime.documentPathRef.current = documentPath
      editorRef.current = editor

      const createEditor = async (): Promise<void> => {
        try {
          await editor.create()
          if (disposed) {
            void editor.destroy()
            return
          }
          // 合并单元格在 GFM 中无法表达：序列化前展开，确保保存/导出不丢内容。
          editor.action((ctx) => {
            const serialize = ctx.get(documentSerializerCtx)
            ctx.set(documentSerializerCtx, (doc, sources) =>
              serialize(expandMergedTables(doc), sources),
            )
          })
          // listener 插件在初始化时读取监听器，创建完成后再注册回调
          editor.action((ctx) => {
            ctx.get(listenerCtx).markdownUpdated((_ctx, nextMarkdown, prevMarkdown) => {
              if (nextMarkdown !== prevMarkdown) runtime.callbacks.onChange()
            })
          })
          const restoredSelection = initialSelectionRef.current
          if (initialFocusRef.current || restoredSelection !== null) {
            editor.action((ctx) => {
              const view = ctx.get(editorViewCtx)
              if (restoredSelection !== null) {
                const { anchor, head } = clampEditorSelection(restoredSelection, view.state.doc.content.size)
                try {
                  const selection = TextSelection.between(
                    view.state.doc.resolve(anchor),
                    view.state.doc.resolve(head),
                  )
                  view.dispatch(view.state.tr.setSelection(selection).setMeta('addToHistory', false))
                } catch {
                  // 无法构造文本选区时保留默认选区，仍然聚焦编辑器。
                }
              }
              view.focus()
            })
          }
          if (scrollRef.current !== null && initialScrollTopRef.current > 0) {
            scrollRef.current.scrollTop = initialScrollTopRef.current
          }
          const pendingFind = pendingFindRef.current
          if (pendingFind !== null) {
            editor.action((ctx) => {
              setFindQuery(ctx.get(editorViewCtx), pendingFind.query, pendingFind.caseSensitive)
            })
          }
        } catch (error) {
          if (!disposed) console.error('[MarkdownEditor] 创建编辑器失败', error)
        }
      }

      if (reusable) {
        // 切回标签时重置图表的临时运行时失败状态，随后的刷新事务会重新调度渲染。
        for (const reset of runtime.diagramResetters) reset()
        for (const refresh of runtime.imageRefreshers) refresh()
        editor.action((ctx) => {
          const view = ctx.get(editorViewCtx)
          // 重新挂载后强制一次布局更新，避免沿用摘下时的尺寸缓存。
          view.dispatch(view.state.tr.setMeta('addToHistory', false))
          if (initialFocusRef.current) view.focus()
        })
        if (scrollRef.current !== null && initialScrollTopRef.current > 0) {
          scrollRef.current.scrollTop = initialScrollTopRef.current
        }
      } else {
        void createEditor()
      }

      const handlePaste = (event: ClipboardEvent): void => {
        const files = Array.from(event.clipboardData?.files ?? []).filter(isImageFile)
        if (files.length === 0) return
        event.preventDefault()
        void (async () => {
          for (const file of files) {
            try {
              const extension = imageExtensionForFile(file)
              const data = await file.arrayBuffer()
              const result = await window.hypora.saveImage(data, extension)
              if (result.ok) insertImageAtCaret(result.relativePath)
              else console.error('[Hypora] 保存粘贴图片失败', result.message)
            } catch (error) {
              console.error('[Hypora] 保存粘贴图片失败', error)
            }
          }
        })()
      }

      const handleDragOver = (event: DragEvent): void => {
        if (event.dataTransfer && Array.from(event.dataTransfer.types).includes('Files')) {
          event.preventDefault()
          event.dataTransfer.dropEffect = 'copy'
        }
      }

      const handleDrop = (event: DragEvent): void => {
        const files = Array.from(event.dataTransfer?.files ?? [])
        if (files.length === 0) return
        event.preventDefault()
        void (async () => {
          for (const file of files) {
            let filePath = ''
            try {
              filePath = window.hypora.getPathForFile(file)
            } catch (error) {
              console.error('[Hypora] 读取拖入文件路径失败', error)
              continue
            }
            if (extensionOfPath(filePath) === null) continue
            try {
              const result = await window.hypora.importImage(filePath)
              if (result.ok) insertImageAtCaret(result.relativePath)
              else console.error('[Hypora] 导入拖入图片失败', result.message)
            } catch (error) {
              console.error('[Hypora] 导入拖入图片失败', error)
            }
          }
        })()
      }

      const handleLinkClick = (event: MouseEvent): void => {
        if (!event.ctrlKey && !event.metaKey) return
        const anchor = (event.target as Element | null)?.closest('a[href]')
        if (!(anchor instanceof HTMLAnchorElement)) return
        event.preventDefault()
        event.stopPropagation()
        const href = anchor.getAttribute('href') ?? ''
        onOpenLinkRef.current(classifyLink(href, documentPathRef.current))
      }

      root.addEventListener('paste', handlePaste)
      root.addEventListener('dragover', handleDragOver)
      root.addEventListener('drop', handleDrop)
      root.addEventListener('click', handleLinkClick, true)

      return () => {
        disposed = true
        root.removeEventListener('paste', handlePaste)
        root.removeEventListener('dragover', handleDragOver)
        root.removeEventListener('drop', handleDrop)
        root.removeEventListener('click', handleLinkClick, true)
        if (editorRef.current === editor) editorRef.current = null
        if (editor.status !== EditorStatus.Created) {
          void editor.destroy().catch((error) => {
            console.error('[MarkdownEditor] 销毁编辑器失败', error)
          })
          return
        }
        // 保留实例（含撤销历史）：摘下 DOM 放入实例池，切回时重新挂载。
        let bodyMarkdown = ''
        try {
          bodyMarkdown = editor.action(getMarkdown())
        } catch (error) {
          console.error('[Hypora] 读取编辑器内容失败', error)
        }
        const nodes = Array.from(root.childNodes)
        root.replaceChildren()
        stashEditorInstance(tabId, { editor, nodes, runtime, editorKey, bodyMarkdown })
      }
    }, [insertImageAtCaret])

    useEffect(() => {
      const runtime = runtimeRef.current
      if (runtime === null) return
      runtime.typewriterMode = typewriterMode
      if (!typewriterMode) return
      const editor = editorRef.current
      if (!editor || editor.status !== EditorStatus.Created) return
      editor.action((ctx) => {
        centerCaretInScrollContainer(ctx.get(editorViewCtx))
      })
    }, [typewriterMode])

    return (
      <div ref={scrollRef} className="hypora-editor-scroll">
        {initialSplit.frontMatter !== null && (
          <textarea
            className="hypora-frontmatter"
            aria-label="文件头信息"
            spellCheck={false}
            defaultValue={initialSplit.frontMatter}
            onChange={(event) => {
              frontMatterRef.current = event.target.value
              onChangeRef.current()
            }}
          />
        )}
        <div ref={rootRef} className="markdown-editor" />
      </div>
    )
  },
)
